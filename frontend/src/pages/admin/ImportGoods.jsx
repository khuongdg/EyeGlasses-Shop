import { useEffect, useState, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import debounce from 'lodash/debounce';
import {
    Table, Button, Modal, Form, Input, Select, InputNumber, Grid,
    message, Space, Row, Col, Divider, Typography, DatePicker, Card, Tag, Upload
} from 'antd';
import {
    PlusOutlined, DeleteOutlined, PrinterOutlined, SearchOutlined,
    ImportOutlined, FileExcelOutlined
} from '@ant-design/icons';
import { useReactToPrint } from 'react-to-print';
import * as XLSX from 'xlsx';
import ExcelJS from 'exceljs';
import { saveAs } from 'file-saver';

import { getAllImports, createImport, cancelImport } from '../../services/importService';
import { getStaffs } from '../../services/staffService';
import { getVariants } from '../../services/variantService';
import ImportDetails from './ImportDetails';
import ImportPrintTemplate from '../../components/ImportPrintTemplate';
import { getTenantSlug } from '../../utils/cacheUtils';

const { Text, Title } = Typography;
const { RangePicker } = DatePicker;
const { useBreakpoint } = Grid;

// Helper tạo danh sách số lô gồm tháng và năm (VD: T06-2026)
const generateBatchOptions = () => {
    const options = [];
    const currentYear = new Date().getFullYear();
    for (let y = currentYear; y >= currentYear - 2; y--) {
        for (let m = 12; m >= 1; m--) {
            const mm = String(m).padStart(2, '0');
            const code = `T${mm}-${y}`;
            options.push({
                value: code,
                label: `${code} (Tháng ${mm}/${y})`
            });
        }
    }
    return options;
};

const getCurrentBatchCode = () => {
    const now = new Date();
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const yyyy = now.getFullYear();
    return `T${mm}-${yyyy}`;
};

const batchOptions = generateBatchOptions();

const ImportGoods = () => {
    const tenantSlug = getTenantSlug();
    const queryClient = useQueryClient();
    const [openModal, setOpenModal] = useState(false);
    const [submitLoading, setSubmitLoading] = useState(false);
    const [exportLoading, setExportLoading] = useState(false);
    const [form] = Form.useForm();

    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(10);
    const [queryParams, setQueryParams] = useState({ keyword: '', dateFrom: null, dateTo: null });
    const [keyword, setKeyword] = useState('');

    /* ================= TANSTACK QUERY ================= */
    const { data: importsRes, isLoading: loading } = useQuery({
        queryKey: ['imports', tenantSlug, page, pageSize, queryParams],
        queryFn: async () => (await getAllImports({ ...queryParams, page, limit: pageSize })).data,
        staleTime: 1000 * 60 * 5,
        placeholderData: (prev) => prev
    });

    const imports = importsRes?.data || [];
    const pagination = {
        current: page,
        pageSize,
        total: importsRes?.total || 0
    };

    const { data: variants = [] } = useQuery({
        queryKey: ['catalog-variants', tenantSlug],
        queryFn: async () => (await getVariants({ limit: 1000 })).data.data || [],
        staleTime: 1000 * 60 * 5
    });

    const { data: staffs = [] } = useQuery({
        queryKey: ['catalog-staffs', tenantSlug],
        queryFn: async () => (await getStaffs({ limit: 1000, isActive: true })).data.data || [],
        staleTime: 1000 * 60 * 5
    });

    const watchItems = Form.useWatch('items', form);

    const [openDetail, setOpenDetail] = useState(false);
    const [viewingImport, setViewingImport] = useState(null);

    const [printData, setPrintData] = useState(null);
    const printRef = useRef();

    const screens = useBreakpoint();
    const isMobile = !screens.md;

    /* ================= LOGIC IMPORT EXCEL CHO PHIẾU NHẬP ================= */
    const handleExcelImportForForm = (file) => {
        const reader = new FileReader();
        reader.onload = (e) => {
            try {
                const data = new Uint8Array(e.target.result);
                const workbook = XLSX.read(data, { type: 'array' });
                const rawData = XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]]);

                console.log("Dữ liệu thô từ file mẫu dùng chung:", rawData);

                const formItems = [];
                const notFoundSkus = [];
                let lastProductCode = '';

                rawData.forEach(item => {
                    // 1. Tự động kết hợp [Mã hàng] và [Mã màu] thành SKU hệ thống giống bên Products
                    // Hỗ trợ tự động nhận diện kế thừa giá trị khi ô Mã hàng được gộp ô (Merge cells)
                    let rawProductCode = String(item['Mã hàng'] || '').trim();
                    if (rawProductCode) {
                        lastProductCode = rawProductCode;
                    } else if (lastProductCode) {
                        rawProductCode = lastProductCode;
                    }

                    const rawColorCode = String(item['Mã màu'] || item['Màu'] || '').trim().toUpperCase();

                    // Trường hợp file có sẵn cột SKU thì lấy luôn, nếu không có thì tự động nối chuỗi dạng BIEN_THE
                    const generatedSku = item['SKU']
                        ? String(item['SKU']).trim().toUpperCase()
                        : `${rawProductCode}_${rawColorCode}`.toUpperCase();

                    // Lấy thông tin Giá vốn và Số lượng từ file mẫu
                    const excelPrice = Number(item['Giá vốn'] || item['Giá nhập'] || 0);
                    const excelQty = Number(item['Số lượng'] || item['SL'] || 0);

                    // Nếu dòng trống hoặc không có số lượng thực nhập thì bỏ qua
                    if ((!rawProductCode && !item['SKU']) || excelQty <= 0) return;

                    // 2. Định vị sản phẩm trong hệ thống để lấy _id liên kết khóa ngoại
                    const targetVariant = variants.find(v => v.sku.toUpperCase() === generatedSku);

                    if (targetVariant) {
                        formItems.push({
                            variantId: targetVariant._id,
                            sku: targetVariant.sku,
                            originCountry: targetVariant.productId?.originCountry || 'N/A',
                            importPrice: excelPrice,
                            quantity: excelQty
                        });
                    } else {
                        notFoundSkus.push(generatedSku);
                    }
                });

                if (formItems.length === 0) {
                    throw new Error("Không tìm thấy sản phẩm nào khớp trong hệ thống. Hãy chắc chắn bạn đã thực hiện bước Import tạo sản phẩm ở trang Sản phẩm trước.");
                }

                // 3. Đẩy toàn bộ dữ liệu sạch thu thập được trực tiếp lên form giao diện (Nối tiếp dòng thủ công đã có)
                const currentItems = form.getFieldValue('items') || [];
                const existingItems = currentItems.filter(item => item && item.variantId);
                const mergedItems = [...existingItems, ...formItems];

                form.setFieldsValue({ items: mergedItems });
                message.success(`Đã thêm thành công ${formItems.length} sản phẩm từ file Excel!`);

                // Nếu phát hiện SKU nối chuỗi bị lệch danh mục thì báo cáo ngay
                if (notFoundSkus.length > 0) {
                    Modal.warning({
                        title: 'Lưu ý: SKU chưa được khởi tạo',
                        content: `Hệ thống phát hiện mã SKU [ ${notFoundSkus.join(', ')} ] chưa được tạo ở trang sản phẩm nên không thể thực hiện nhập kho cho dòng này.`
                    });
                }

            } catch (err) {
                message.error(err.message || "Lỗi đọc cấu trúc file Excel dùng chung");
            }
        };
        reader.readAsArrayBuffer(file);
        return false;
    };

    // Khởi tạo hàm in
    const handlePrint = useReactToPrint({
        contentRef: printRef,
        documentTitle: printData ? `Phieu_Nhap_Kho_${printData.importCode}` : 'Phieu_Nhap_Kho',
        onAfterPrint: () => setPrintData(null),
    });

    const onActionPrint = (record) => {
        setPrintData(record);
        setTimeout(() => { handlePrint(); }, 100);
    };

    /* ================= XUẤT EXCEL THỐNG KÊ NHẬP HÀNG THEO SỐ LÔ ================= */
    const exportImportReportToExcel = async () => {
        setExportLoading(true);
        try {
            // Lấy toàn bộ phiếu nhập kho hợp lệ
            const res = await getAllImports({ limit: 100000 });
            const importList = res.data.data || [];

            if (importList.length === 0) {
                message.warning('Chưa có dữ liệu phiếu nhập kho để xuất báo cáo!');
                return;
            }

            // 1. Phân loại và gom dữ liệu theo từng Số lô -> theo Mã hàng -> theo Mã màu
            const batchMap = new Map();

            importList.forEach(receipt => {
                const receiptBatch = (receipt.batchCode || '').trim() || 'Chưa phân lô';
                const receiptItems = receipt.items || [];

                receiptItems.forEach(item => {
                    const rawSku = (item.sku || item.variantId?.sku || '').trim().toUpperCase();
                    if (!rawSku) return;

                    // Tách Mã hàng và Mã màu từ SKU
                    let productCode = '';
                    let colorCode = '';

                    if (item.variantId?.productId?.name) {
                        productCode = item.variantId.productId.name.trim();
                        colorCode = item.variantId.colorCode || '';
                    } else if (rawSku.includes('_')) {
                        const parts = rawSku.split('_');
                        productCode = parts[0];
                        colorCode = parts.slice(1).join('_');
                    } else {
                        productCode = rawSku;
                        colorCode = '-';
                    }

                    const brand = item.variantId?.productId?.brand || 'Christian DG';
                    const originCountry = item.originCountry || item.variantId?.productId?.originCountry || 'PRC';
                    const unit = item.variantId?.unit || 'Cây';
                    const batchCode = (item.batchCode || '').trim() || receiptBatch;
                    const importPrice = Number(item.importPrice) || 0;
                    const quantity = Number(item.quantity) || 0;
                    const totalItemAmount = quantity * importPrice;

                    if (!batchMap.has(batchCode)) {
                        batchMap.set(batchCode, new Map());
                    }

                    const productMap = batchMap.get(batchCode);
                    if (!productMap.has(productCode)) {
                        productMap.set(productCode, {
                            productCode,
                            brand,
                            originCountry,
                            unit,
                            colors: new Map()
                        });
                    }

                    const prod = productMap.get(productCode);
                    if (!prod.colors.has(colorCode)) {
                        prod.colors.set(colorCode, {
                            colorCode,
                            importPrice,
                            quantity: 0,
                            totalAmount: 0
                        });
                    }

                    const color = prod.colors.get(colorCode);
                    color.quantity += quantity;
                    color.totalAmount += totalItemAmount;
                });
            });

            if (batchMap.size === 0) {
                message.warning('Không tìm thấy danh sách sản phẩm nhập hợp lệ!');
                return;
            }

            // Sắp xếp các Số lô theo thứ tự (các lô có mã như T06-2026 sẽ được xếp tuần tự)
            const sortedBatchCodes = Array.from(batchMap.keys()).sort((a, b) => a.localeCompare(b));

            // 2. Khởi tạo Workbook ExcelJS
            const workbook = new ExcelJS.Workbook();
            const worksheet = workbook.addWorksheet('Thong_Ke_Nhap_Hang');

            // Cấu hình các cột (Đã bỏ cột Tên sản phẩm, Mã hàng đứng cạnh Mã màu)
            worksheet.columns = [
                { header: 'STT', key: 'stt', width: 8 },
                { header: 'Số lô', key: 'batchCode', width: 16 },
                { header: 'Mã hàng', key: 'productCode', width: 16 },
                { header: 'Mã màu', key: 'colorCode', width: 12 },
                { header: 'Thương hiệu', key: 'brand', width: 18 },
                { header: 'Xuất xứ', key: 'originCountry', width: 14 },
                { header: 'ĐVT', key: 'unit', width: 10 },
                { header: 'Giá vốn (₫)', key: 'importPrice', width: 16 },
                { header: 'Số lượng nhập', key: 'quantity', width: 16 },
                { header: 'Thành tiền (₫)', key: 'totalAmount', width: 20 },
            ];

            // Tiêu đề Báo Cáo
            worksheet.spliceRows(1, 1);
            const titleRow = worksheet.addRow(['BÁO CÁO THỐNG KÊ CHI TIẾT NHẬP HÀNG THEO SỐ LÔ']);
            worksheet.mergeCells('A1:J1');
            titleRow.font = { name: 'Arial', size: 15, bold: true, color: { argb: 'FF1D6F42' } };
            titleRow.alignment = { horizontal: 'center', vertical: 'middle' };
            titleRow.height = 36;

            const subTitleRow = worksheet.addRow([`Ngày xuất báo cáo: ${new Date().toLocaleDateString('vi-VN')} | Đơn vị: Hệ thống quản trị kho`]);
            worksheet.mergeCells('A2:J2');
            subTitleRow.font = { name: 'Arial', italic: true, size: 10, color: { argb: 'FF555555' } };
            subTitleRow.alignment = { horizontal: 'center', vertical: 'middle' };
            subTitleRow.height = 20;

            worksheet.addRow([]);

            // Header bảng
            const headerRow = worksheet.addRow([
                'STT',
                'Số lô',
                'Mã hàng',
                'Mã màu',
                'Thương hiệu',
                'Xuất xứ',
                'ĐVT',
                'Giá vốn',
                'Số lượng nhập',
                'Thành tiền'
            ]);
            headerRow.height = 26;
            headerRow.eachCell((cell) => {
                cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1D6F42' } };
                cell.font = { name: 'Arial', bold: true, color: { argb: 'FFFFFFFF' } };
                cell.alignment = { horizontal: 'center', vertical: 'middle' };
                cell.border = {
                    top: { style: 'thin' },
                    left: { style: 'thin' },
                    bottom: { style: 'thin' },
                    right: { style: 'thin' }
                };
            });

            // 3. Đổ dữ liệu từng Số lô: Cùng mã hàng gộp 1 ô, mã màu hiển thị theo mã hàng, mỗi số lô tính tổng riêng
            let sttCounter = 1;
            let grandTotalQty = 0;
            let grandTotalAmount = 0;

            sortedBatchCodes.forEach(batchCode => {
                const productMap = batchMap.get(batchCode);
                // Sắp xếp mã hàng theo bảng chữ cái
                const sortedProducts = Array.from(productMap.values()).sort((a, b) => a.productCode.localeCompare(b.productCode));

                let batchTotalQty = 0;
                let batchTotalAmount = 0;
                const batchStartRow = worksheet.lastRow.number + 1;

                sortedProducts.forEach(prod => {
                    // Sắp xếp các màu theo mã màu
                    const colorList = Array.from(prod.colors.values()).sort((a, b) => a.colorCode.localeCompare(b.colorCode));
                    const prodStartRow = worksheet.lastRow.number + 1;

                    colorList.forEach(color => {
                        const avgPrice = color.quantity > 0 ? Math.round(color.totalAmount / color.quantity) : color.importPrice;

                        const row = worksheet.addRow([
                            sttCounter,
                            batchCode,
                            prod.productCode,
                            color.colorCode,
                            prod.brand,
                            prod.originCountry,
                            prod.unit,
                            avgPrice,
                            color.quantity,
                            color.totalAmount
                        ]);

                        row.height = 24;

                        // Căn chỉnh nội dung
                        row.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };
                        row.getCell(2).alignment = { horizontal: 'center', vertical: 'middle' };
                        row.getCell(2).font = { name: 'Arial', bold: true, color: { argb: 'FF1677FF' } };

                        row.getCell(3).alignment = { horizontal: 'center', vertical: 'middle' };
                        row.getCell(3).font = { name: 'Arial', bold: true };

                        row.getCell(4).alignment = { horizontal: 'center', vertical: 'middle' };
                        row.getCell(5).alignment = { horizontal: 'center', vertical: 'middle' };
                        row.getCell(6).alignment = { horizontal: 'center', vertical: 'middle' };
                        row.getCell(7).alignment = { horizontal: 'center', vertical: 'middle' };

                        // Giá vốn
                        row.getCell(8).alignment = { horizontal: 'right', vertical: 'middle' };
                        row.getCell(8).numFmt = '#,##0';

                        // Số lượng
                        row.getCell(9).alignment = { horizontal: 'center', vertical: 'middle' };
                        row.getCell(9).font = { name: 'Arial', bold: true };
                        row.getCell(9).numFmt = '#,##0';

                        // Thành tiền
                        row.getCell(10).alignment = { horizontal: 'right', vertical: 'middle' };
                        row.getCell(10).font = { name: 'Arial', bold: true };
                        row.getCell(10).numFmt = '#,##0';

                        row.eachCell((cell) => {
                            cell.border = {
                                top: { style: 'thin' },
                                left: { style: 'thin' },
                                bottom: { style: 'thin' },
                                right: { style: 'thin' }
                            };
                        });

                        batchTotalQty += color.quantity;
                        batchTotalAmount += color.totalAmount;
                    });

                    const prodEndRow = worksheet.lastRow.number;

                    // GỘP Ô CHO CÙNG MÃ HÀNG: Cùng mã hàng sẽ gộp lại thành 1 ô trên cột, mã màu hiển thị theo mã hàng đã gộp
                    if (prodEndRow > prodStartRow) {
                        worksheet.mergeCells(`C${prodStartRow}:C${prodEndRow}`); // Mã hàng
                        worksheet.mergeCells(`E${prodStartRow}:E${prodEndRow}`); // Thương hiệu
                        worksheet.mergeCells(`F${prodStartRow}:F${prodEndRow}`); // Xuất xứ
                        worksheet.mergeCells(`G${prodStartRow}:G${prodEndRow}`); // ĐVT
                    }

                    sttCounter++;
                });

                const batchEndRow = worksheet.lastRow.number;

                // Gộp ô cột Số lô cho toàn bộ khối của lô đó
                if (batchEndRow > batchStartRow) {
                    worksheet.mergeCells(`B${batchStartRow}:B${batchEndRow}`);
                }

                // DÒNG TÍNH TỔNG RIÊNG CHO TỪNG SỐ LÔ (Tổng vốn, tiền, tổng số lượng riêng tương ứng với lô)
                const batchSummaryRow = worksheet.addRow([
                    `TỔNG SỐ LÔ [ ${batchCode} ]`,
                    '', '', '', '', '', '', '',
                    batchTotalQty,
                    batchTotalAmount
                ]);
                const bIdx = batchSummaryRow.number;
                worksheet.mergeCells(`A${bIdx}:H${bIdx}`);

                batchSummaryRow.height = 26;
                batchSummaryRow.eachCell((cell) => {
                    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE6F4FF' } }; // Màu xanh băng dịu mắt
                    cell.font = { name: 'Arial', bold: true, color: { argb: 'FF0958D9' } };
                    cell.border = {
                        top: { style: 'thin' },
                        left: { style: 'thin' },
                        bottom: { style: 'thin' },
                        right: { style: 'thin' }
                    };
                });
                batchSummaryRow.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };
                batchSummaryRow.getCell(9).alignment = { horizontal: 'center', vertical: 'middle' };
                batchSummaryRow.getCell(9).numFmt = '#,##0';
                batchSummaryRow.getCell(10).alignment = { horizontal: 'right', vertical: 'middle' };
                batchSummaryRow.getCell(10).numFmt = '#,##0';

                // Cộng dồn vào tổng toàn bộ
                grandTotalQty += batchTotalQty;
                grandTotalAmount += batchTotalAmount;
            });

            // 4. Dòng Tổng Cộng toàn bộ các lô (Grand Total)
            const summaryRow = worksheet.addRow([
                'TỔNG CỘNG TOÀN BỘ CÁC LÔ',
                '', '', '', '', '', '', '',
                grandTotalQty,
                grandTotalAmount
            ]);
            const summaryRowIdx = summaryRow.number;
            worksheet.mergeCells(`A${summaryRowIdx}:H${summaryRowIdx}`);

            summaryRow.height = 28;
            summaryRow.eachCell((cell) => {
                cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD1E7DD' } }; // Nền xanh lá nổi bật
                cell.font = { name: 'Arial', bold: true, color: { argb: 'FF0F5132' } };
                cell.border = {
                    top: { style: 'medium' },
                    left: { style: 'thin' },
                    bottom: { style: 'double' },
                    right: { style: 'thin' }
                };
            });
            summaryRow.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };
            summaryRow.getCell(9).alignment = { horizontal: 'center', vertical: 'middle' };
            summaryRow.getCell(9).numFmt = '#,##0';
            summaryRow.getCell(10).alignment = { horizontal: 'right', vertical: 'middle' };
            summaryRow.getCell(10).numFmt = '#,##0';

            // Xuất file
            const buffer = await workbook.xlsx.writeBuffer();
            saveAs(new Blob([buffer]), `Thong_Ke_Nhap_Hang_Theo_So_Lo_${new Date().toISOString().slice(0, 10)}.xlsx`);
            message.success('Xuất file Excel thống kê nhập hàng thành công!');
        } catch (err) {
            console.error('Lỗi xuất Excel nhập hàng:', err);
            message.error('Không thể xuất file Excel thống kê: ' + (err.message || 'Lỗi không xác định'));
        } finally {
            setExportLoading(false);
        }
    };

    /* ================= FETCH DATA ================= */
    const fetchInitialData = () => {
        queryClient.invalidateQueries({ queryKey: ['catalog-variants', tenantSlug] });
        queryClient.invalidateQueries({ queryKey: ['catalog-staffs', tenantSlug] });
    };

    const fetchImports = (nextPage = 1, nextPageSize = 10, params = queryParams) => {
        if (nextPage !== page) setPage(nextPage);
        if (nextPageSize !== pageSize) setPageSize(nextPageSize);
        if (params !== queryParams) setQueryParams(params);
        queryClient.invalidateQueries({ queryKey: ['imports', tenantSlug] });
        queryClient.invalidateQueries({ queryKey: ['catalog-variants', tenantSlug] });
    };

    const debounceSearch = useRef(
        debounce((val) => {
            setPage(1);
            setQueryParams((prev) => ({
                ...prev,
                keyword: val.trim()
            }));
        }, 400)
    ).current;

    /* ================= LOGIC TÍNH TOÁN REAL-TIME ================= */
    useEffect(() => {
        if (watchItems) {
            const totalQty = watchItems.reduce((sum, item) => sum + (item?.quantity || 0), 0);
            const totalAmount = watchItems.reduce((sum, item) => sum + ((item?.quantity || 0) * (item?.importPrice || 0)), 0);
            form.setFieldsValue({ totalQuantity: totalQty, totalAmount: totalAmount });
        }
    }, [watchItems, form]);

    /* ================= HÀNH ĐỘNG ================= */
    const handleCreateImport = async () => {
        try {
            setSubmitLoading(true);
            const values = await form.validateFields();
            await createImport(values);
            message.success('Nhập kho thành công, tồn kho đã tăng');
            setOpenModal(false);
            form.resetFields();
            fetchImports(1);
        } catch (err) {
            if (err.errorFields) return; // Lỗi validate form
            message.error(err.response?.data?.message || 'Lỗi tạo phiếu nhập');
        } finally {
            setSubmitLoading(false);
        }
    };

    const handleCancel = async (id) => {
        Modal.confirm({
            title: 'Xác nhận hủy phiếu nhập?',
            content: 'Hệ thống sẽ trừ lại số lượng tồn kho tương ứng của các mã hàng này.',
            okText: 'Xác nhận hủy',
            okType: 'danger',
            onOk: async () => {
                try {
                    await cancelImport(id);
                    message.success('Đã hủy phiếu và hoàn tồn kho');
                    fetchImports();
                    fetchInitialData();
                } catch (err) {
                    message.error(err.response?.data?.message || 'Không thể hủy phiếu');
                }
            }
        });
    };

    const handleImportProductChange = (val, name) => {
        const v = variants.find((x) => x._id === val);
        if (v) {
            form.setFieldValue(['items', name, 'sku'], v.sku);
            form.setFieldValue(['items', name, 'originCountry'], v.productId?.originCountry || 'N/A');
        }
    };

    const columns = [
        { title: 'Mã phiếu', dataIndex: 'importCode' },
        { title: 'Số lô', dataIndex: 'batchCode', align: 'center', render: (v) => v ? <Tag color="blue">{v}</Tag> : '-' },
        // { title: 'Ngày nhập', dataIndex: 'createdAt', render: (v) => new Date(v).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' }) },
        { title: 'Nhân viên', dataIndex: 'staffName' },
        { title: 'Nhà cung cấp', dataIndex: 'supplier', render: (v) => v || '-' },
        { title: 'Tổng SL', dataIndex: 'totalQuantity', align: 'center' },
        { title: 'Tổng vốn', dataIndex: 'totalAmount', render: (v) => <Text strong>{v?.toLocaleString()}₫</Text> },
        { title: 'Trạng thái', dataIndex: 'isActive', render: (v) => v ? <Tag color="green">Hợp lệ</Tag> : <Tag color="red">Đã hủy</Tag> },
        {
            title: 'Thao tác',
            render: (_, record) => (
                <Space>
                    <Button size="small" icon={<PrinterOutlined />} title="In phiếu nhập" onClick={(e) => { e.stopPropagation(); onActionPrint(record); }} />
                    {record.isActive && (
                        <Button size="small" danger icon={<DeleteOutlined />} onClick={(e) => { e.stopPropagation(); handleCancel(record._id); }} />
                    )}
                </Space>
            )
        }
    ];

    return (
        <div style={{ padding: '20px' }}>
            {/* ... Bảng quản lý và bộ lọc giữ nguyên ... */}
            <Row justify="space-between" align="middle" gutter={[16, 16]} style={{ marginBottom: 20 }}>
                <Col flex="auto"><Title level={3} style={{ margin: 0 }}>Quản lý Nhập kho</Title></Col>
                <Col>
                    <Space wrap>
                        <Button
                            loading={exportLoading}
                            onClick={exportImportReportToExcel}
                            className="text-white bg-[#1D6F42] border-[#1D6F42] 
                                       hover:!bg-[#278950] hover:!text-white hover:!border-[#278950] 
                                       focus:!bg-[#1D6F42] focus:!text-white focus:!border-[#1D6F42]
                                       active:!bg-[#155231] 
                                       transition-all duration-200"
                        >
                            Xuất Excel nhập hàng
                        </Button>
                        <Button
                            type="primary"
                            onClick={() => {
                                form.resetFields();
                                form.setFieldsValue({
                                    items: [{}],
                                    batchCode: getCurrentBatchCode()
                                });
                                setOpenModal(true);
                            }}
                        >
                            Nhập hàng vào kho
                        </Button>
                    </Space>
                </Col>
            </Row>

            <Card style={{ marginTop: 0, marginBottom: 16 }} size="small">
                <Row gutter={[16, 16]} align="bottom">
                    {/* SEARCH */}
                    <Col xs={24} sm={12} md={10} lg={12}>
                        <Text strong className="block mb-1">Tìm kiếm</Text>
                        <Input
                            placeholder="Mã phiếu nhập..."
                            prefix={<SearchOutlined />}
                            allowClear
                            value={keyword}
                            style={{ borderRadius: '20px' }}
                            onChange={(e) => {
                                const val = e.target.value;
                                setKeyword(val);
                                debounceSearch(val);
                            }}
                        />
                    </Col>

                    {/* DATE RANGE */}
                    <Col xs={12} sm={6} md={8} lg={8}>
                        <Text strong className="block mb-1">Khoảng thời gian</Text>
                        <RangePicker
                            style={{ width: '100%', borderRadius: '20px' }}
                            format="DD/MM/YYYY"
                            onChange={(dates, strings) => {
                                const newParams = {
                                    ...queryParams,
                                    dateFrom: strings[0] || null,
                                    dateTo: strings[1] || null
                                };
                                setQueryParams(newParams);
                                fetchImports(1, pagination.pageSize, newParams);
                            }}
                        />
                    </Col>

                    {/* TRẠNG THÁI */}
                    <Col xs={12} sm={6} md={6} lg={4}>
                        <Text strong className="block mb-1">Trạng thái</Text>
                        <Select
                            className="w-full"
                            style={{ borderRadius: '20px' }}
                            value={queryParams.isActive === true ? 'ACTIVE' : queryParams.isActive === false ? 'INACTIVE' : 'ALL'}
                            onChange={(val) => {
                                const newStatus = val === 'ACTIVE' ? true : (val === 'INACTIVE' ? false : null);
                                const newParams = {
                                    ...queryParams,
                                    isActive: newStatus
                                };
                                setQueryParams(newParams);
                                fetchImports(1, pagination.pageSize, newParams);
                            }}
                            options={[
                                { value: 'ALL', label: 'Tất cả' },
                                { value: 'ACTIVE', label: 'Hợp lệ' },
                                { value: 'INACTIVE', label: 'Đã hủy' }
                            ]}
                        />
                    </Col>
                    
                </Row>
            </Card>

            {!isMobile ? (
                <Table dataSource={imports} columns={columns} rowKey="_id" loading={loading} scroll={{ x: 'max-content' }} pagination={{ ...pagination, showSizeChanger: true, pageSizeOptions: ['10', '20', '50'] }} onChange={(p) => fetchImports(p.current, p.pageSize)} onRow={(record) => ({ onClick: () => { setViewingImport(record); setOpenDetail(true); }, style: { cursor: 'pointer' } })} />
            ) : (
                <div className="space-y-3">
                    {imports.map((record) => (
                        <Card key={record._id} size="small" className="shadow-sm" onClick={() => { setViewingImport(record); setOpenDetail(true); }}>
                            <div className="flex justify-between mb-2">
                                <Text strong>{record.importCode}</Text>
                                {record.isActive ? <Tag color="green">Hợp lệ</Tag> : <Tag color="red">Đã hủy</Tag>}
                            </div>
                            <div className="text-sm mb-2">
                                <div>Ngày nhập: {new Date(record.createdAt).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' })}</div>
                                <div>Số lô: {record.batchCode ? <Tag color="blue">{record.batchCode}</Tag> : '-'}</div>
                                <div>Nhân viên: {record.staffName}</div>
                                <div>Nhà cung cấp: {record.supplier || '-'}</div>
                            </div>
                            <div className="flex justify-between mb-2">
                                <div><Text type="secondary">Tổng SL</Text><br /><Text strong>{record.totalQuantity}</Text></div>
                                <div><Text type="secondary">Tổng vốn</Text><br /><Text strong>{record.totalAmount?.toLocaleString()}₫</Text></div>
                            </div>
                            <div className="flex gap-2">
                                <Button size="small" block icon={<PrinterOutlined />} onClick={(e) => { e.stopPropagation(); onActionPrint(record); }}>In phiếu</Button>
                                {record.isActive && <Button size="small" danger block icon={<DeleteOutlined />} onClick={(e) => { e.stopPropagation(); handleCancel(record._id); }}>Hủy </Button>}
                            </div>
                        </Card>
                    ))}
                </div>
            )}

            {/* MODAL NHẬP HÀNG */}
            <Modal
                title={<Title level={4}><ImportOutlined /> Tạo phiếu nhập kho mới</Title>}
                open={openModal}
                onCancel={() => setOpenModal(false)}
                onOk={handleCreateImport}
                confirmLoading={submitLoading}
                width={isMobile ? '100%' : 1100}
                centered
                styles={{
                    body: {
                        height: 'calc(100dvh - 150px)',
                        overflowY: 'auto'
                    }
                }}
                maskClosable={false}
            >
                <Form form={form} layout="vertical" initialValues={{ items: [{}], batchCode: getCurrentBatchCode() }}>
                    <Row gutter={16}>
                        <Col xs={24} md={7}>
                            <Form.Item label="Nhân viên nhập" name="staffId" rules={[{ required: true, message: 'Chọn nhân viên' }]}>
                                <Select
                                    showSearch
                                    placeholder="Chọn nhân viên thực hiện"
                                    optionFilterProp="label"
                                    onChange={(val, obj) => form.setFieldValue('staffName', obj.label)}
                                    options={staffs.map(s => ({ value: s._id, label: s.name }))}
                                />
                            </Form.Item>
                            <Form.Item name="staffName" hidden><Input /></Form.Item>
                        </Col>
                        <Col xs={24} md={10}>
                            <Form.Item label="Nhà cung cấp / Ghi chú nguồn hàng" name="supplier">
                                <Input placeholder="Nhập tên nhà cung cấp hoặc địa điểm nhập hàng" />
                            </Form.Item>
                        </Col>
                        <Col xs={24} md={7}>
                            <Form.Item
                                label="Số lô"
                                name="batchCode"
                                rules={[{ required: true, message: 'Vui lòng chọn số lô' }]}
                            >
                                <Select
                                    showSearch
                                    placeholder="Chọn số lô (VD: T06-2026)"
                                    options={batchOptions}
                                    filterOption={(input, option) =>
                                        (option?.label ?? '').toLowerCase().includes(input.toLowerCase()) ||
                                        (option?.value ?? '').toLowerCase().includes(input.toLowerCase())
                                    }
                                />
                            </Form.Item>
                        </Col>
                    </Row>

                    <Divider orientation="left" plain>Danh sách sản phẩm nhập</Divider>

                    <Form.List name="items">
                        {(fields, { add, remove }) => (
                            <>
                                {fields.map(({ key, name, ...restField }) => (
                                    <Row key={key} gutter={[12, 12]} align="middle" className="mb-3 p-3 bg-gray-50/70 rounded-lg border border-gray-200/80 md:bg-transparent md:p-0 md:border-0 md:mb-2">
                                        <Col xs={24} sm={24} md={8}>
                                            <Form.Item name={[name, 'sku']} hidden><Input /></Form.Item>
                                            <Form.Item name={[name, 'originCountry']} hidden><Input /></Form.Item>

                                            <Form.Item {...restField} name={[name, 'variantId']} label={name === 0 || isMobile ? "Chọn sản phẩm (SKU)" : ""} rules={[{ required: true, message: 'Chọn sản phẩm' }]} style={{ marginBottom: 0 }}>
                                                <Select
                                                    showSearch
                                                    placeholder="Tìm mã SKU hoặc tên"
                                                    filterOption={(input, option) => option.label.toLowerCase().includes(input.toLowerCase())}
                                                    onChange={(val) => handleImportProductChange(val, name)}
                                                    options={variants.map(v => ({ value: v._id, label: `${v.sku} - ${v.productId?.name} - Tồn: ${v.inventory}` }))}
                                                    className="w-full"
                                                />
                                            </Form.Item>
                                        </Col>
                                        <Col xs={24} sm={12} md={6}>
                                            <Form.Item {...restField} name={[name, 'importPrice']} label={name === 0 || isMobile ? "Giá vốn (VND)" : ""} rules={[{ required: true, message: 'Nhập giá' }]} style={{ marginBottom: 0 }}>
                                                <InputNumber
                                                    className="w-full"
                                                    min={0}
                                                    placeholder="Giá vốn"
                                                    formatter={v => `${v}`.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}
                                                    parser={v => v.replace(/\$\s?|(,*)/g, '')}
                                                    addonAfter="₫"
                                                />
                                            </Form.Item>
                                        </Col>
                                        <Col xs={12} sm={6} md={4}>
                                            <Form.Item {...restField} name={[name, 'quantity']} label={name === 0 || isMobile ? "Số lượng" : ""} rules={[{ required: true, message: 'Nhập SL' }]} style={{ marginBottom: 0 }}>
                                                <InputNumber min={1} className="w-full" placeholder="SL" />
                                            </Form.Item>
                                        </Col>
                                        <Col xs={12} sm={6} md={6}>
                                            <Form.Item label={name === 0 || isMobile ? "Thành tiền" : ""} style={{ marginBottom: 0 }}>
                                                <div className="flex items-center justify-between gap-1">
                                                    <Text strong className="text-blue-600 text-sm md:text-base flex-1 truncate">
                                                        {((watchItems?.[name]?.quantity || 0) * (watchItems?.[name]?.importPrice || 0)).toLocaleString()}₫
                                                    </Text>
                                                    <Button type="text" danger icon={<DeleteOutlined />} onClick={() => remove(name)} disabled={fields.length === 1} />
                                                </div>
                                            </Form.Item>
                                        </Col>
                                    </Row>
                                ))}

                                {/* KHU VỰC THAO TÁC CỦA FORM LIST */}
                                <Row gutter={12} style={{ marginTop: 10 }}>
                                    <Col xs={24} md={12}>
                                        <Button type="dashed" onClick={() => add()} block icon={<PlusOutlined />}>
                                            Thêm dòng sản phẩm
                                        </Button>
                                    </Col>
                                    <Col xs={24} md={12}>
                                        {/* Nút Import tự động bằng file Excel */}
                                        <Upload
                                            accept=".xlsx, .xls"
                                            showUploadList={false}
                                            beforeUpload={handleExcelImportForForm}
                                        >
                                            <Button
                                                block
                                                icon={<FileExcelOutlined />}
                                                className="text-white bg-[#1D6F42] border-[#1D6F42] 
                                                        hover:!bg-[#278950] hover:!text-white hover:!border-[#278950] 
                                                        focus:!bg-[#1D6F42] focus:!text-white focus:!border-[#1D6F42]
                                                        active:!bg-[#155231] 
                                                        transition-all duration-200"
                                            >
                                                Import by Excel
                                            </Button>
                                        </Upload>
                                    </Col>
                                </Row>
                            </>
                        )}
                    </Form.List>

                    {/* ... Khối tổng kết ghi chú phía dưới giữ nguyên ... */}
                    <div style={{ marginTop: 24, padding: '20px', background: '#f5f5f5', borderRadius: '8px' }}>
                        <Row justify="end" gutter={[24, 24]}>
                            <Col xs={24} md={12}>
                                <Form.Item label={<Text strong>Ghi chú phiếu nhập</Text>} name="note">
                                    <Input.TextArea rows={3} placeholder="Nhập nội dung mua..." />
                                </Form.Item>
                            </Col>
                            <Col xs={24} md={12}>
                                <Space direction="vertical" size="middle" className="w-full">
                                    <Row justify="space-around" align="middle">
                                        <Col>
                                            <Text type="secondary">Tổng số lượng nhập:</Text>
                                            <Title level={4} style={{ margin: 0, display: 'flex', justifyContent: 'center' }}>{Form.useWatch('totalQuantity', form) || 0}</Title>
                                        </Col>
                                        <Col>
                                            <Text type="secondary">Tổng vốn đầu tư:</Text>
                                            <Title level={4} style={{ margin: 0, color: '#1677ff' }}>
                                                {Form.useWatch('totalAmount', form)?.toLocaleString() || 0}₫
                                            </Title>
                                        </Col>
                                    </Row>
                                </Space>
                            </Col>
                        </Row>
                        <Form.Item name="totalQuantity" hidden><Input /></Form.Item>
                        <Form.Item name="totalAmount" hidden><Input /></Form.Item>
                    </div>
                </Form>
            </Modal>

            <ImportDetails open={openDetail} onClose={() => setOpenDetail(false)} data={viewingImport} />
            <div style={{ display: 'none' }}><ImportPrintTemplate ref={printRef} data={printData} /></div>
        </div>
    );
};

export default ImportGoods;