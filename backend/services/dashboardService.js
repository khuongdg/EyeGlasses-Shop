// services/dashboardService.js
const Invoice = require('../models/Invoice');
const ImportReceipt = require('../models/ImportReceipt');
const Variant = require('../models/Variant');
const Debt = require('../models/Debt');

// Helper: Lấy chuỗi YYYY-MM theo múi giờ Việt Nam (UTC+7)
const getVietnamMonthKey = (date) => {
    const vnDate = new Date(new Date(date).getTime() + 7 * 60 * 60 * 1000);
    const year = vnDate.getUTCFullYear();
    const month = String(vnDate.getUTCMonth() + 1).padStart(2, '0');
    return `${year}-${month}`;
};

// Tạo khung các tháng liên tục trong khoảng thời gian để biểu đồ không bị đứt quãng
const buildMonthBuckets = (startDate, endDate) => {
    const [startY, startM] = startDate.split('-').map(Number);
    const [endY, endM] = endDate.split('-').map(Number);
    const buckets = new Map();

    let y = startY;
    let m = startM;
    while (y < endY || (y === endY && m <= endM)) {
        const key = `${y}-${String(m).padStart(2, '0')}`;
        buckets.set(key, {
            key,
            label: startY === endY ? `T${m}` : `${String(m).padStart(2, '0')}/${y}`,
            revenue: 0,
            importCost: 0,
            profit: 0,
            salesCount: 0
        });
        m += 1;
        if (m > 12) {
            m = 1;
            y += 1;
        }
        // Bảo vệ vòng lặp nếu khoảng thời gian quá lớn (> 120 tháng)
        if (buckets.size >= 120) break;
    }
    return buckets;
};

exports.getStats = async ({ startDate, endDate }) => {
    const start = new Date(`${startDate}T00:00:00.000+07:00`);
    const end = new Date(`${endDate}T23:59:59.999+07:00`);

    const invoiceQuery = {
        createdAt: { $gte: start, $lte: end },
        isActive: true,
        isSample: { $ne: true }, // Không tính doanh thu từ phiếu in tem mẫu
        isDraft: { $ne: true }   // Không tính bản nháp
    };

    const importQuery = {
        createdAt: { $gte: start, $lte: end },
        isActive: true
    };

    // 1. Lấy hóa đơn, phiếu nhập và công nợ song song
    const invoices = await Invoice.find(invoiceQuery).lean();
    const invoiceIds = invoices.map(i => i._id);
    const [debts, imports, lowStockVariants] = await Promise.all([
        Debt.find({ invoiceId: { $in: invoiceIds } }).lean(),
        ImportReceipt.find(importQuery).lean(),
        Variant.find({ inventory: { $lt: 5 }, isActive: true })
            .populate('productId', 'name')
            .lean()
    ]);

    const debtByInvoiceId = new Map(debts.map(d => [d.invoiceId.toString(), d]));
    const monthBuckets = buildMonthBuckets(startDate, endDate);

    // 2. Tính Doanh thu (Cash + Transfer + Completed Debts) & Công nợ chưa thu
    let revenue = 0;
    let pendingDebtAmount = 0;
    let pendingDebtCount = 0;

    invoices.forEach(inv => {
        let invRevenue = 0;
        if (inv.paymentMethod === 'CASH' || inv.paymentMethod === 'TRANSFER') {
            invRevenue = inv.totalAmount || 0;
        } else if (inv.paymentMethod === 'DEBT') {
            const debt = debtByInvoiceId.get(inv._id.toString());
            if (debt && debt.status === 'COMPLETED') {
                invRevenue = inv.totalAmount || 0;
            } else if (debt && (debt.status === 'UNPAID' || debt.status === 'PARTIAL')) {
                pendingDebtAmount += debt.remainingAmount || 0;
                pendingDebtCount += 1;
            }
        }
        revenue += invRevenue;

        const monthKey = getVietnamMonthKey(inv.createdAt);
        const bucket = monthBuckets.get(monthKey);
        if (bucket) {
            bucket.revenue += invRevenue;
            bucket.salesCount += 1;
        }
    });

    // 3. Tính Tiền vốn nhập hàng
    let totalImportCost = 0;
    imports.forEach(item => {
        const cost = item.totalAmount || 0;
        totalImportCost += cost;

        const monthKey = getVietnamMonthKey(item.createdAt);
        const bucket = monthBuckets.get(monthKey);
        if (bucket) {
            bucket.importCost += cost;
        }
    });

    const monthlyBreakdown = Array.from(monthBuckets.values()).map(b => ({
        ...b,
        profit: b.revenue - b.importCost
    }));

    const activeMonthsCount = monthlyBreakdown.filter(
        b => b.salesCount > 0 || b.importCost > 0
    ).length;

    // 4. Sản phẩm bán được (Top 5 sản phẩm)
    const productSales = {};
    invoices.forEach(inv => {
        (inv.items || []).forEach(item => {
            const key = item.productName || item.sku;
            if (!productSales[key]) {
                productSales[key] = { name: key, value: 0, revenue: 0 };
            }
            productSales[key].value += item.quantity || 0;
            productSales[key].revenue += item.rowTotal || ((item.price || 0) * (item.quantity || 0));
        });
    });

    const topProducts = Object.values(productSales)
        .sort((a, b) => b.value - a.value)
        .slice(0, 5);

    // 5. Danh sách sản phẩm sắp hết hàng (inventory < 5)
    const lowStockList = lowStockVariants.map(v => ({
        name: v.productId?.name || 'N/A',
        sku: v.sku,
        inventory: v.inventory,
        unit: v.unit
    }));

    return {
        revenue,
        importCost: totalImportCost,
        profit: revenue - totalImportCost,
        pendingDebtAmount,
        pendingDebtCount,
        activeMonthsCount,
        monthlyBreakdown,
        topProducts,
        totalSalesCount: invoices.length,
        lowStockList
    };
};