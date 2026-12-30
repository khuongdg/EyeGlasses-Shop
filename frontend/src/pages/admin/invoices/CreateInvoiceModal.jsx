import React, { useState, useMemo, useEffect, useCallback } from 'react';
import {
    Modal,
    Form,
    Input,
    Select,
    InputNumber,
    Row,
    Col,
    Divider,
    Typography,
    Checkbox,
    Button,
    Space,
    Tooltip,
    Segmented,
    message
} from 'antd';
import {
    InboxOutlined,
    CameraOutlined,
    DeleteOutlined,
    CheckOutlined
} from '@ant-design/icons';
import VietnamAddressInput from '../../../components/VietnamAddressInput';

const { Text, Title } = Typography;

const CreateInvoiceModal = ({
    openModal,
    handleCreate,
    submitLoading,
    handleCancelCreate,
    form,
    customers,
    staffs,
    bulkDiscount,
    setBulkDiscount,
    selectedItemIndexes,
    setSelectedItemIndexes,
    variants,
    handleProductChange,
    calculateRowTotal,
    calculateTotals,
    updateActiveDraft,
    setIsFormModified,
    setIsSkuModalOpen,
    setIsQrModalOpen,
    watchItems,
    watchTotalQty,
    watchSubTotal,
    watchTotalDiscount,
    watchTotalAmount
}) => {
    // State chọn mức giá niêm yết áp dụng hàng loạt & đơn giá mới
    const [bulkTargetPrice, setBulkTargetPrice] = useState(null);
    const [bulkNewPrice, setBulkNewPrice] = useState(null);

    const watchCustomerTaxCode = Form.useWatch('customerTaxCode', form);
    const watchCustomerAddress = Form.useWatch('customerAddress', form);
    const watchStaffCode = Form.useWatch('staffCode', form);
    const watchCustomerMode = Form.useWatch('customerMode', form) || 'DEFAULT';

    // Helper lấy giá niêm yết của 1 dòng sản phẩm (hỗ trợ cả bản nháp cũ chưa lưu listedPrice)
    const getItemListedPrice = useCallback((item) => {
        if (!item) return null;
        if (item.listedPrice != null) return Number(item.listedPrice) || 0;
        const matchedVariant = (variants || []).find(v => v._id === item.variantId);
        if (matchedVariant?.price != null) return Number(matchedVariant.price) || 0;
        return item.price != null ? Number(item.price) || 0 : null;
    }, [variants]);

    // Tính danh sách các mức giá niêm yết duy nhất trong danh sách sản phẩm
    const uniquePrices = useMemo(() => {
        const map = new Map();
        (watchItems || []).forEach((item, index) => {
            const p = getItemListedPrice(item);
            if (p == null) return;
            if (!map.has(p)) {
                map.set(p, []);
            }
            map.get(p).push(index);
        });
        return Array.from(map.entries()).map(([price, indexes]) => ({
            price,
            count: indexes.length,
            indexes
        }));
    }, [watchItems, getItemListedPrice]);

    // Danh sách options cho Select chọn mức giá niêm yết áp dụng
    const priceOptions = useMemo(() => {
        const opts = [];

        // Tùy chọn áp dụng tất cả nếu có nhiều sản phẩm
        if ((watchItems || []).length > 1) {
            opts.push({
                value: 'ALL',
                label: `Tất cả sản phẩm (${(watchItems || []).length})`
            });
        }

        // Từng mức giá niêm yết cụ thể
        uniquePrices.forEach(up => {
            opts.push({
                value: up.price,
                label: `Giá niêm yết ${up.price.toLocaleString('vi-VN')} ₫ (${up.count})`
            });
        });

        return opts;
    }, [uniquePrices, watchItems]);

    // Tự động đồng bộ bulkTargetPrice
    useEffect(() => {
        if (uniquePrices.length > 0) {
            const hasCurrent = bulkTargetPrice === 'ALL' || uniquePrices.some(up => up.price === bulkTargetPrice);
            if (!hasCurrent) {
                setBulkTargetPrice(uniquePrices[0].price);
            }
        } else {
            setBulkTargetPrice(null);
        }
    }, [uniquePrices, bulkTargetPrice]);

    // Số lượng sản phẩm khớp với lựa chọn áp dụng hiện tại
    const matchedCount = useMemo(() => {
        if (bulkTargetPrice === 'ALL') return (watchItems || []).length;
        if (bulkTargetPrice == null) return 0;
        return (watchItems || []).filter(item => {
            const p = getItemListedPrice(item);
            return p != null && p === Number(bulkTargetPrice);
        }).length;
    }, [watchItems, bulkTargetPrice, getItemListedPrice]);

    const hasBulkPrice = bulkNewPrice !== null && bulkNewPrice !== undefined && bulkNewPrice !== '';
    const hasBulkDiscount = bulkDiscount !== null && bulkDiscount !== undefined && bulkDiscount !== '';

    // Hàm áp dụng nhanh đơn giá mới và/hoặc chiết khấu hàng loạt theo nhóm giá niêm yết
    const handleApplyBulkUpdate = () => {
        if (!hasBulkPrice && !hasBulkDiscount) {
            message.warning('Vui lòng nhập đơn giá mới hoặc phần trăm chiết khấu');
            return;
        }
        if (hasBulkPrice && Number(bulkNewPrice) < 0) {
            message.warning('Đơn giá mới không được nhỏ hơn 0');
            return;
        }
        if (hasBulkDiscount && (Number(bulkDiscount) < 0 || Number(bulkDiscount) > 100)) {
            message.warning('Vui lòng nhập phần trăm chiết khấu hợp lệ (0 - 100%)');
            return;
        }

        const currentItems = form.getFieldValue('items') || [];
        if (currentItems.length === 0) {
            message.warning('Chưa có sản phẩm nào trong danh sách');
            return;
        }

        let updatedCount = 0;
        const updatedItems = currentItems.map((item) => {
            if (!item) return item;
            const itemListedPrice = getItemListedPrice(item);

            const shouldUpdate = bulkTargetPrice === 'ALL'
                || (bulkTargetPrice != null && itemListedPrice != null && itemListedPrice === Number(bulkTargetPrice));

            if (shouldUpdate) {
                updatedCount++;
                return {
                    ...item,
                    ...(hasBulkPrice ? { price: Number(bulkNewPrice) } : {}),
                    ...(hasBulkDiscount ? { discountPercent: Number(bulkDiscount) } : {})
                };
            }
            return item;
        });

        if (updatedCount === 0) {
            message.warning('Không có sản phẩm nào khớp với mức giá niêm yết đã chọn');
            return;
        }

        form.setFieldsValue({ items: updatedItems });
        calculateTotals();
        updateActiveDraft();
        setIsFormModified(true);

        const changes = [];
        if (hasBulkPrice) changes.push(`đơn giá ${Number(bulkNewPrice).toLocaleString('vi-VN')} ₫`);
        if (hasBulkDiscount) changes.push(`chiết khấu ${bulkDiscount}%`);

        const desc = bulkTargetPrice === 'ALL'
            ? `tất cả ${updatedCount} sản phẩm`
            : `${updatedCount} sản phẩm có giá niêm yết ${Number(bulkTargetPrice).toLocaleString('vi-VN')} ₫`;

        message.success(`Đã áp dụng ${changes.join(' và ')} cho ${desc}`);
    };

    return (
        <Modal
            title="Tạo phiếu xuất kho"
            open={openModal}
            onOk={handleCreate}
            confirmLoading={submitLoading}
            onCancel={handleCancelCreate}
            okText="Tạo phiếu"
            cancelText="Huỷ"
            width={1100}
            centered
            styles={{
                body: {
                    height: 'calc(100dvh - 150px)',
                    overflowY: 'auto'
                }
            }}
        >
            <Form
                layout="vertical"
                form={form}
                initialValues={{ items: [] }}
                onValuesChange={() => {
                    calculateTotals();
                    setIsFormModified(true);
                }}
            >
                {/* THÔNG TIN KHÁCH HÀNG & XUẤT KHO */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 mb-3">
                    {/* Card Khách hàng */}
                    <div className="lg:col-span-7 rounded-xl border border-slate-200/90 bg-slate-50/70 p-3 sm:p-3.5">
                        <div className="mb-2 flex min-h-[28px] flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                                <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                                    Thông tin khách hàng
                                </span>
                                <Form.Item name="customerMode" initialValue="DEFAULT" hidden>
                                    <Input />
                                </Form.Item>
                                <Segmented
                                    size="small"
                                    shape="round"
                                    className="!rounded-full border border-slate-200/80"
                                    value={watchCustomerMode}
                                    onChange={(mode) => {
                                        form.setFieldsValue({
                                            customerMode: mode,
                                            customerId: undefined,
                                            customerName: '',
                                            customerPhone: '',
                                            customerTaxCode: '',
                                            customerAddress: '',
                                            saveCustomer: false
                                        });
                                        updateActiveDraft();
                                        setIsFormModified(true);
                                    }}
                                    options={[
                                        { label: 'Mặc định', value: 'DEFAULT' },
                                        { label: 'Khách lẻ', value: 'RETAIL' }
                                    ]}
                                />
                            </div>
                        </div>

                        {watchCustomerMode === 'RETAIL' ? (
                            <>
                                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                                    <div className="sm:col-span-5">
                                        <Form.Item
                                            label="Tên khách hàng"
                                            name="customerName"
                                            rules={[{ required: true, message: 'Nhập tên khách hàng' }]}
                                            style={{ marginBottom: 0 }}
                                        >
                                            <Input
                                                placeholder="Nhập tên khách hàng"
                                                onChange={() => updateActiveDraft()}
                                            />
                                        </Form.Item>
                                    </div>

                                    <div className="sm:col-span-4">
                                        <Form.Item
                                            label="Số điện thoại"
                                            name="customerPhone"
                                            rules={[{ required: true, message: 'Nhập số điện thoại' }]}
                                            style={{ marginBottom: 0 }}
                                        >
                                            <Input
                                                placeholder="Nhập SĐT"
                                                onChange={() => updateActiveDraft()}
                                            />
                                        </Form.Item>
                                    </div>

                                    <div className="sm:col-span-3">
                                        <Form.Item
                                            label="Mã số thuế"
                                            name="customerTaxCode"
                                            style={{ marginBottom: 0 }}
                                        >
                                            <Input
                                                placeholder="MST (tuỳ chọn)"
                                                onChange={() => updateActiveDraft()}
                                            />
                                        </Form.Item>
                                    </div>
                                </div>

                                <div className="mt-2.5">
                                    <Form.Item
                                        label="Địa chỉ"
                                        name="customerAddress"
                                        style={{ marginBottom: 0 }}
                                    >
                                        <VietnamAddressInput placeholder="Số nhà, tên đường, khu phố..." />
                                    </Form.Item>
                                </div>

                                <div className="mt-2.5">
                                    <Form.Item
                                        name="saveCustomer"
                                        valuePropName="checked"
                                        initialValue={false}
                                        style={{ marginBottom: 0 }}
                                    >
                                        <Checkbox>Lưu khách vào Danh mục khách hàng</Checkbox>
                                    </Form.Item>
                                </div>
                            </>
                        ) : (
                            <>
                                <Form.Item name="customerName" hidden>
                                    <Input />
                                </Form.Item>
                                <Form.Item name="customerPhone" hidden>
                                    <Input />
                                </Form.Item>
                                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                                    <div className="sm:col-span-8">
                                        <Form.Item
                                            label="Khách hàng"
                                            name="customerId"
                                            rules={[{ required: true, message: 'Vui lòng chọn khách hàng' }]}
                                            style={{ marginBottom: 0 }}
                                        >
                                            <Select
                                                showSearch
                                                allowClear
                                                className="w-full"
                                                placeholder="Tìm theo tên hoặc SĐT"
                                                optionFilterProp="children"
                                                onChange={(val) => {
                                                    const cus = customers.find((c) => c._id === val);
                                                    if (cus) {
                                                        form.setFieldsValue({
                                                            customerName: cus.name,
                                                            customerPhone: cus.phone,
                                                            customerAddress: cus.address,
                                                            customerTaxCode: cus.taxCode
                                                        });
                                                    } else {
                                                        form.setFieldsValue({
                                                            customerName: '',
                                                            customerPhone: '',
                                                            customerAddress: '',
                                                            customerTaxCode: ''
                                                        });
                                                    }
                                                    updateActiveDraft();
                                                }}
                                            >
                                                {customers.map((c) => (
                                                    <Select.Option key={c._id} value={c._id}>
                                                        {c.name} - {c.phone}
                                                    </Select.Option>
                                                ))}
                                            </Select>
                                        </Form.Item>
                                    </div>

                                    <div className="sm:col-span-4">
                                        <Form.Item name="customerTaxCode" hidden>
                                            <Input />
                                        </Form.Item>
                                        <Form.Item label="Mã số thuế" style={{ marginBottom: 0 }}>
                                            <div className="h-[34px] w-full rounded-md border border-slate-200 bg-white px-3 flex items-center text-base text-slate-700 select-none cursor-default truncate">
                                                {watchCustomerTaxCode || <span className="text-slate-400">MST</span>}
                                            </div>
                                        </Form.Item>
                                    </div>
                                </div>

                                <div className="mt-2.5">
                                    <Form.Item name="customerAddress" hidden>
                                        <Input />
                                    </Form.Item>
                                    <Form.Item label="Địa chỉ" style={{ marginBottom: 0 }}>
                                        <div className="min-h-[34px] w-full rounded-md border border-slate-200 bg-white px-3 py-1 flex items-center text-base text-slate-700 select-none cursor-default">
                                            {watchCustomerAddress || <span className="text-slate-400">Địa chỉ chi tiết của khách hàng</span>}
                                        </div>
                                    </Form.Item>
                                </div>
                            </>
                        )}
                    </div>

                    {/* Card Nhân viên & Thanh toán */}
                    <div className="lg:col-span-5 rounded-xl border border-slate-200/90 bg-slate-50/70 p-3 sm:p-3.5">
                        <div className="mb-2 flex min-h-[28px] items-center text-xs font-semibold uppercase tracking-wide text-slate-500">
                            Nhân viên & Thanh toán
                        </div>
                        <Form.Item name="staffName" hidden>
                            <Input />
                        </Form.Item>
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                            <div className="sm:col-span-8">
                                <Form.Item
                                    label="Nhân viên xuất kho"
                                    name="staffId"
                                    rules={[{ required: true, message: 'Vui lòng chọn nhân viên' }]}
                                    style={{ marginBottom: 0 }}
                                >
                                    <Select
                                        showSearch
                                        allowClear
                                        className="w-full"
                                        placeholder="Tìm tên hoặc mã NV"
                                        optionFilterProp="children"
                                        filterOption={(input, option) =>
                                            (option?.label ?? '').toLowerCase().includes(input.toLowerCase())
                                        }
                                        onChange={(val) => {
                                            const staff = staffs.find((s) => s._id === val);
                                            if (staff) {
                                                form.setFieldsValue({
                                                    staffCode: staff.staffCode,
                                                    staffName: staff.name
                                                });
                                            } else {
                                                form.setFieldsValue({ staffCode: '', staffName: '' });
                                            }
                                            updateActiveDraft();
                                        }}
                                        options={staffs.map((s) => ({
                                            value: s._id,
                                            label: `${s.staffCode ? s.staffCode + ' - ' : ''}${s.name}`,
                                        }))}
                                    />
                                </Form.Item>
                            </div>

                            <div className="sm:col-span-4">
                                <Form.Item name="staffCode" hidden>
                                    <Input />
                                </Form.Item>
                                <Form.Item label="Mã nhân viên" style={{ marginBottom: 0 }}>
                                    <div className="h-[34px] w-full rounded-md border border-slate-200 bg-white px-3 flex items-center text-base font-medium text-slate-700 select-none cursor-default truncate">
                                        {watchStaffCode || <span className="text-slate-400 font-normal">Mã NV</span>}
                                    </div>
                                </Form.Item>
                            </div>
                        </div>

                        <div className="mt-2.5">
                            <Form.Item label="Hình thức thanh toán" name="paymentMethod" initialValue="DEBT" style={{ marginBottom: 0 }}>
                                <Select className="w-full">
                                    <Select.Option value="DEBT">Công nợ</Select.Option>
                                    <Select.Option value="CASH">Tiền mặt</Select.Option>
                                    <Select.Option value="TRANSFER">Chuyển khoản</Select.Option>
                                </Select>
                            </Form.Item>
                        </div>
                    </div>
                </div>

                <Divider style={{ marginTop: '4px', marginBottom: '12px' }}><Text strong className="text-blue-500">Danh sách sản phẩm</Text></Divider>

                <div style={{ maxHeight: '42vh', overflowY: 'auto', paddingRight: '12px', paddingLeft: '4px' }} className="mb-4">
                    <Form.List name="items">
                        {(fields, { remove }) => {
                            const hasFields = fields.length > 0;
                            return (
                                <>
                                     {!hasFields ? (
                                         <Row gutter={[16, 16]}>
                                             <Col xs={24} sm={12}>
                                                 <div 
                                                     onClick={() => setIsSkuModalOpen(true)}
                                                     className="flex flex-col items-center justify-center p-6 border-2 border-dashed border-gray-300 hover:border-blue-500 rounded-xl bg-gray-50 hover:bg-blue-50/20 transition-all cursor-pointer group min-h-[140px] text-center"
                                                 >
                                                     <InboxOutlined className="text-3xl text-gray-400 group-hover:text-blue-500 transition-colors mb-2" />
                                                     <span className="text-sm font-semibold text-gray-600 group-hover:text-blue-600 transition-colors">Chọn SKU thủ công</span>
                                                     <span className="text-xs text-gray-400 mt-1">Tìm kiếm và chọn một hoặc nhiều sản phẩm</span>
                                                 </div>
                                             </Col>
                                             <Col xs={24} sm={12}>
                                                 <div 
                                                     onClick={() => setIsQrModalOpen(true)}
                                                     className="flex flex-col items-center justify-center p-6 border-2 border-dashed border-gray-300 hover:border-blue-500 rounded-xl bg-gray-50 hover:bg-blue-50/20 transition-all cursor-pointer group min-h-[140px] text-center"
                                                 >
                                                     <CameraOutlined className="text-3xl text-gray-400 group-hover:text-blue-500 transition-colors mb-2" />
                                                     <span className="text-sm font-semibold text-gray-600 group-hover:text-blue-600 transition-colors">Quét mã bằng Camera</span>
                                                     <span className="text-xs text-gray-400 mt-1">Sử dụng Camera điện thoại để quét mã QR/Barcode</span>
                                                 </div>
                                             </Col>
                                         </Row>
                                     ) : (
                                        <>
                                            {/* Bulk Update Bar (Đơn giá & Chiết khấu theo nhóm Giá niêm yết) */}
                                            <div className="flex flex-col md:flex-row md:flex-wrap md:items-center md:justify-between gap-2.5 p-2.5 sm:p-3 bg-blue-50/80 rounded-lg border border-blue-100 mb-3">
                                                <div className="flex items-center gap-2">
                                                    <span className="text-xs font-semibold text-gray-700 whitespace-nowrap">Cập nhật nhanh theo giá niêm yết:</span>
                                                </div>
                                                <div className="grid grid-cols-2 gap-2 md:flex md:items-center md:gap-2 md:flex-wrap">
                                                    <div className="col-span-2 md:w-auto">
                                                        <Select
                                                            size="middle"
                                                            value={bulkTargetPrice}
                                                            onChange={(val) => setBulkTargetPrice(val)}
                                                            options={priceOptions}
                                                            placeholder="Chọn mức giá niêm yết"
                                                            className="w-full md:min-w-[220px]"
                                                            showSearch
                                                            optionFilterProp="label"
                                                        />
                                                    </div>

                                                    <div className="col-span-1 flex flex-col md:flex-row md:items-center gap-1 md:gap-1.5">
                                                        <span className="text-[11px] md:text-xs font-semibold text-gray-700 whitespace-nowrap">Đơn giá mới:</span>
                                                        <InputNumber
                                                            min={0}
                                                            placeholder="Giữ nguyên"
                                                            value={bulkNewPrice}
                                                            onChange={(val) => setBulkNewPrice(val)}
                                                            onPressEnter={handleApplyBulkUpdate}
                                                            formatter={v => (v != null && v !== '' ? `${v}`.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : '')}
                                                            parser={v => (v ? v.replace(/\$\s?|(,*)/g, '') : '')}
                                                            className="!w-full md:!w-36"
                                                            addonAfter="₫"
                                                        />
                                                    </div>

                                                    <div className="col-span-1 flex flex-col md:flex-row md:items-center gap-1 md:gap-1.5">
                                                        <span className="text-[11px] md:text-xs font-semibold text-gray-700 whitespace-nowrap">Chiết khấu:</span>
                                                        <InputNumber
                                                            min={0}
                                                            max={100}
                                                            placeholder="%"
                                                            value={bulkDiscount}
                                                            onChange={(val) => setBulkDiscount(val)}
                                                            onPressEnter={handleApplyBulkUpdate}
                                                            className="!w-full md:!w-24 text-center"
                                                            addonAfter="%"
                                                        />
                                                    </div>

                                                    <div className="col-span-2 md:w-auto">
                                                        <Button
                                                            type="primary"
                                                            icon={<CheckOutlined />}
                                                            onClick={handleApplyBulkUpdate}
                                                            disabled={bulkTargetPrice == null || (!hasBulkPrice && !hasBulkDiscount)}
                                                            className="w-full md:w-auto font-medium whitespace-nowrap bg-blue-600 hover:bg-blue-500"
                                                        >
                                                            {matchedCount > 0 ? `Áp dụng (${matchedCount})` : `Áp dụng`}
                                                        </Button>
                                                    </div>
                                                </div>
                                            </div>

                                            {/* Table Header (desktop only) */}
                                            <div className="hidden md:flex gap-3 px-4 py-2.5 bg-gray-100 font-semibold text-gray-600 border rounded-t-lg items-center text-sm">
                                                <div className="flex-[2] min-w-0">Sản phẩm (SKU)</div>
                                                <div className="w-[125px] text-center">Giá niêm yết</div>
                                                <div className="w-[135px] text-center">Đơn giá</div>
                                                <div className="w-[90px] text-center">Số lượng</div>
                                                <div className="w-[100px] text-center">Chiết khấu (%)</div>
                                                <div className="w-[115px] text-right">Thành tiền</div>
                                                <div className="w-[40px]"></div>
                                            </div>

                                            <div className="border md:border-t-0 rounded-lg md:rounded-t-none divide-y bg-white">
                                                {fields.map(({ key, name, ...restField }) => {
                                                    const currentItem = watchItems?.[name];
                                                    const listedPriceValue = getItemListedPrice(currentItem);
                                                    const isPriceMatched = bulkTargetPrice !== 'ALL' && bulkTargetPrice !== null && listedPriceValue !== null && Number(bulkTargetPrice) === listedPriceValue;

                                                    return (
                                                        <div
                                                            key={key}
                                                            className={`grid grid-cols-6 gap-2 md:flex md:flex-row md:gap-3 items-start md:items-center px-3 py-2.5 md:px-4 md:py-3 hover:bg-gray-50/50 transition-colors ${
                                                                isPriceMatched ? 'bg-blue-50/25' : ''
                                                            }`}
                                                        >
                                                        {/* Cột 1: Sản phẩm (SKU) */}
                                                        <div className="col-span-5 md:flex-[2] min-w-0">
                                                            <span className="block md:hidden text-[11px] font-semibold text-gray-500 mb-0.5">Sản phẩm (SKU)</span>
                                                            <Form.Item
                                                                {...restField}
                                                                name={[name, 'variantId']}
                                                                rules={[{ required: true, message: 'Chọn SKU' }]}
                                                                style={{ margin: 0 }}
                                                            >
                                                                <Select
                                                                    showSearch
                                                                    placeholder="Chọn SKU"
                                                                    onChange={(val) => handleProductChange(val, name)}
                                                                    filterOption={(input, option) =>
                                                                        (option?.label ?? '').toLowerCase().includes(input.toLowerCase())
                                                                    }
                                                                    options={variants.map(v => ({
                                                                        value: v._id,
                                                                        label: `${v.sku} - Tồn: ${v.inventory || 0}`
                                                                    }))}
                                                                    className="w-full"
                                                                />
                                                            </Form.Item>
                                                            <Form.Item name={[name, 'sku']} hidden><Input /></Form.Item>
                                                            <Form.Item name={[name, 'brand']} hidden><Input /></Form.Item>
                                                            <Form.Item name={[name, 'unit']} hidden><Input /></Form.Item>
                                                            <Form.Item name={[name, 'originCountry']} hidden><Input /></Form.Item>
                                                        </div>

                                                        {/* Hành động xóa (hàng 1 bên phải trên mobile, cuối hàng trên desktop) */}
                                                        <div className="col-span-1 flex justify-end items-center md:order-last md:w-[40px]">
                                                            <Button
                                                                danger
                                                                type="text"
                                                                icon={<DeleteOutlined />}
                                                                onClick={() => {
                                                                    remove(name);
                                                                    calculateTotals();
                                                                    updateActiveDraft();
                                                                }}
                                                            />
                                                        </div>

                                                        {/* Cột 2: Giá niêm yết */}
                                                        <div className="col-span-3 md:w-[125px]">
                                                            <span className="block md:hidden text-[11px] font-semibold text-gray-500 mb-0.5">Giá niêm yết</span>
                                                            <Tooltip title="Nhấp để chọn cập nhật nhanh cho tất cả sản phẩm cùng giá niêm yết này">
                                                                <button
                                                                    type="button"
                                                                    onClick={() => {
                                                                        if (listedPriceValue != null) {
                                                                            setBulkTargetPrice(listedPriceValue);
                                                                        }
                                                                    }}
                                                                    className={`w-full h-9 flex items-center justify-start md:justify-center rounded-md border px-2.5 text-sm cursor-pointer select-none transition-colors ${
                                                                        isPriceMatched
                                                                            ? 'bg-blue-100 text-blue-700 border-blue-300 font-bold'
                                                                            : 'bg-gray-50 text-gray-600 border-gray-200 font-medium hover:border-gray-400'
                                                                    }`}
                                                                >
                                                                    {listedPriceValue != null ? Number(listedPriceValue).toLocaleString('en-US') : '0'}
                                                                </button>
                                                            </Tooltip>
                                                            <Form.Item name={[name, 'listedPrice']} hidden><Input /></Form.Item>
                                                        </div>

                                                        {/* Cột 3: Đơn giá (mặc định bằng giá niêm yết, có thể chỉnh sửa) */}
                                                        <div className="col-span-3 md:w-[135px]">
                                                            <span className="block md:hidden text-[11px] font-semibold text-gray-500 mb-0.5">Đơn giá</span>
                                                            <Form.Item
                                                                name={[name, 'price']}
                                                                rules={[{ required: true, message: 'Nhập đơn giá' }]}
                                                                style={{ margin: 0 }}
                                                            >
                                                                <InputNumber
                                                                    min={0}
                                                                    className="w-full !h-9 flex items-center"
                                                                    formatter={v => (v != null && v !== '' ? `${v}`.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : '')}
                                                                    parser={v => (v ? v.replace(/\$\s?|(,*)/g, '') : '')}
                                                                    onChange={() => {
                                                                        calculateTotals();
                                                                        updateActiveDraft();
                                                                        setIsFormModified(true);
                                                                    }}
                                                                />
                                                            </Form.Item>
                                                        </div>

                                                        {/* Cột 4: Số lượng */}
                                                        <div className="col-span-2 md:w-[90px]">
                                                            <span className="block md:hidden text-[11px] font-semibold text-gray-500 mb-0.5">Số lượng</span>
                                                            <Form.Item
                                                                name={[name, 'quantity']}
                                                                style={{ margin: 0 }}
                                                            >
                                                                <InputNumber min={1} className="w-full !h-9 flex items-center text-center" onChange={() => calculateTotals()} />
                                                            </Form.Item>
                                                        </div>

                                                        {/* Cột 5: Chiết khấu (%) */}
                                                        <div className="col-span-2 md:w-[100px]">
                                                            <span className="block md:hidden text-[11px] font-semibold text-gray-500 mb-0.5">Chiết khấu (%)</span>
                                                            <Form.Item
                                                                name={[name, 'discountPercent']}
                                                                style={{ margin: 0 }}
                                                            >
                                                                <InputNumber min={0} max={100} className="w-full !h-9 flex items-center text-center" onChange={() => calculateTotals()} />
                                                            </Form.Item>
                                                        </div>

                                                        {/* Cột 6: Thành tiền */}
                                                        <div className="col-span-2 md:w-[115px] flex flex-col justify-center">
                                                            <span className="block md:hidden text-[11px] font-semibold text-gray-500 mb-0.5 text-right">Thành tiền</span>
                                                            <div className="h-9 flex items-center justify-end font-semibold text-red-500 text-sm">
                                                                {calculateRowTotal(name).toLocaleString()}₫
                                                            </div>
                                                        </div>
                                                    </div>
                                                );
                                                })}
                                            </div>

                                        </>
                                    )}
                                </>
                            );
                        }}
                    </Form.List>
                </div>

                {watchItems && watchItems.length > 0 && (
                    <div className="mt-3 grid grid-cols-2 gap-2 mb-4">
                        <Button 
                            type="dashed"
                            icon={<InboxOutlined />}
                            onClick={() => setIsSkuModalOpen(true)}
                            className="w-full"
                        >
                            Chọn SKU
                        </Button>
                        <Button 
                            type="dashed"
                            icon={<CameraOutlined />}
                            onClick={() => setIsQrModalOpen(true)}
                            className="w-full"
                        >
                            Quét mã QR
                        </Button>
                    </div>
                )}

                {/* SUMMARY SECTION */}
                <div className="mt-3 rounded-xl border border-slate-200/90 bg-slate-50/70 p-3 sm:p-4">
                    <div className="grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-start">
                        {/* Bên trái: Ghi chú */}
                        <div className="md:col-span-6">
                            <Form.Item
                                label={<Text strong className="text-sm">Ghi chú phiếu xuất</Text>}
                                name="note"
                                style={{ marginBottom: 0 }}
                            >
                                <Input.TextArea
                                    rows={2}
                                    placeholder="Nhập nội dung tặng khách, trừ tiền hộp, hoặc các điều khoản khác..."
                                />
                            </Form.Item>
                        </div>

                        {/* Bên phải: Tổng hợp chi phí */}
                        <div className="md:col-span-6 flex flex-col justify-between space-y-1.5 text-sm">
                            <div className="flex items-center justify-between gap-2">
                                <Text type="secondary">Tổng số lượng:</Text>
                                <span style={{ fontVariantNumeric: 'tabular-nums' }}>
                                    <Text strong>{Number(watchTotalQty || 0).toLocaleString()}</Text>
                                    <Text type="secondary" className="ml-1">sản phẩm</Text>
                                </span>
                            </div>

                            <div className="flex items-center justify-between gap-2">
                                <Text type="secondary">Tạm tính:</Text>
                                <Text strong style={{ fontVariantNumeric: 'tabular-nums' }}>
                                    {Number(watchSubTotal || 0).toLocaleString()}₫
                                </Text>
                            </div>

                            <div className="flex items-center justify-between gap-2">
                                <Text type="secondary">Tổng chiết khấu:</Text>
                                <Text type="danger" style={{ fontVariantNumeric: 'tabular-nums' }}>
                                    - {Number(watchTotalDiscount || 0).toLocaleString()}₫
                                </Text>
                            </div>

                            <div className="flex items-center justify-between gap-2 border-t border-slate-200 pt-2 mt-1">
                                <span className="text-sm sm:text-base font-bold text-slate-800 whitespace-nowrap">
                                    TỔNG THANH TOÁN:
                                </span>
                                <span
                                    className="text-lg sm:text-xl font-bold text-red-500 whitespace-nowrap"
                                    style={{ fontVariantNumeric: 'tabular-nums' }}
                                >
                                    {Number(watchTotalAmount || 0).toLocaleString()}₫
                                </span>
                            </div>
                        </div>
                    </div>
                </div>
                 <Form.Item name="totalQuantity" hidden><Input /></Form.Item>
                 <Form.Item name="subTotal" hidden><Input /></Form.Item>
                 <Form.Item name="totalDiscount" hidden><Input /></Form.Item>
                 <Form.Item name="totalAmount" hidden><Input /></Form.Item>
             </Form>
        </Modal>
    );
};

export default CreateInvoiceModal;
