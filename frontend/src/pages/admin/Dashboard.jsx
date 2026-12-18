import React, { useState, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Row, Col, DatePicker, Skeleton, Typography,
  Space, Button, Modal, Table, Tag, Segmented, Tooltip, Grid
} from 'antd';
import {
  ArrowUpOutlined, ArrowDownOutlined, ShoppingCartOutlined,
  DollarOutlined, FallOutlined, WarningOutlined,
  CalendarOutlined, LeftOutlined, RightOutlined,
  TrophyOutlined, ClockCircleOutlined, BarChartOutlined
} from '@ant-design/icons';
import { Pie, Column } from '@ant-design/plots';
import dayjs from 'dayjs';
import { getDashboardStats } from '../../services/dashboardService';

const { RangePicker } = DatePicker;
const { Title, Text } = Typography;
const { useBreakpoint } = Grid;

const formatVND = (value) => `${Math.round(value || 0).toLocaleString('vi-VN')} ₫`;

const formatCompactVND = (value) => {
  const num = Number(value) || 0;
  const abs = Math.abs(num);
  if (abs >= 1_000_000_000) return `${(num / 1_000_000_000).toFixed(1).replace(/\.0$/, '')} tỷ`;
  if (abs >= 1_000_000) return `${(num / 1_000_000).toFixed(1).replace(/\.0$/, '')} tr`;
  if (abs >= 1_000) return `${(num / 1_000).toFixed(0)}k`;
  return `${num}`;
};

const SERIES_COLORS = {
  'Doanh thu': '#10b981',
  'Tiền vốn': '#f43f5e',
  'Lợi nhuận': '#3b82f6'
};

const Dashboard = () => {
  const [filterMode, setFilterMode] = useState('year'); // 'year' | 'custom'
  const [selectedYear, setSelectedYear] = useState(() => dayjs());
  const [customDates, setCustomDates] = useState(() => [dayjs().startOf('year'), dayjs().endOf('year')]);
  const [chartView, setChartView] = useState('revenue'); // 'revenue' | 'cashflow' | 'table' | 'summary'
  const [openLowStockModal, setOpenLowStockModal] = useState(false);

  const screens = useBreakpoint();
  const isMobile = !screens.md;

  const activeRange = useMemo(() => {
    if (filterMode === 'year') {
      const yr = selectedYear || dayjs();
      return [yr.startOf('year'), yr.endOf('year')];
    }
    return customDates;
  }, [filterMode, selectedYear, customDates]);

  const startDate = activeRange?.[0]?.format('YYYY-MM-DD');
  const endDate = activeRange?.[1]?.format('YYYY-MM-DD');
  const tenantSlug = localStorage.getItem('tenantSlug') || 'default';

  const { data: stats = null, isLoading: loading } = useQuery({
    queryKey: ['dashboard-stats', tenantSlug, startDate, endDate],
    queryFn: async () => {
      const res = await getDashboardStats({ startDate, endDate });
      return res.data.data;
    },
    enabled: Boolean(startDate && endDate),
    staleTime: 1000 * 60 * 5,
    placeholderData: (prev) => prev
  });

  const revenue = stats?.revenue || 0;
  const importCost = stats?.importCost || 0;
  const profit = stats?.profit || 0;
  const totalSalesCount = stats?.totalSalesCount || 0;
  const pendingDebtAmount = stats?.pendingDebtAmount || 0;
  const pendingDebtCount = stats?.pendingDebtCount || 0;
  const activeMonthsCount = stats?.activeMonthsCount || 0;

  const avgOrderValue = totalSalesCount > 0 ? revenue / totalSalesCount : 0;
  const profitMargin = revenue > 0 ? ((profit / revenue) * 100).toFixed(1) : null;
  const hasFinancialData = revenue !== 0 || importCost !== 0 || profit !== 0;

  // Dữ liệu biểu đồ doanh thu theo tháng (tránh bị lệch tỷ lệ bởi các đợt nhập hàng lớn)
  const revenueChartData = useMemo(() => {
    const breakdown = stats?.monthlyBreakdown || [];
    return breakdown.map((m) => ({
      label: m.label,
      value: m.revenue || 0,
      salesCount: m.salesCount || 0
    }));
  }, [stats?.monthlyBreakdown]);

  // Dữ liệu biểu đồ cột nhóm Thu - Chi theo tháng
  const cashflowChartData = useMemo(() => {
    const breakdown = stats?.monthlyBreakdown || [];
    const rows = [];
    breakdown.forEach((m) => {
      rows.push({ label: m.label, series: 'Doanh thu', value: m.revenue || 0 });
      rows.push({ label: m.label, series: 'Tiền vốn', value: m.importCost || 0 });
      rows.push({ label: m.label, series: 'Lợi nhuận', value: m.profit || 0 });
    });
    return rows;
  }, [stats?.monthlyBreakdown]);

  // Danh sách các tháng có phát sinh giao dịch cho chế độ bảng
  const activeMonthlyRows = useMemo(() => {
    const breakdown = stats?.monthlyBreakdown || [];
    return breakdown.filter((m) => m.salesCount > 0 || m.revenue !== 0 || m.importCost !== 0);
  }, [stats?.monthlyBreakdown]);

  // Dữ liệu biểu đồ tổng hợp 3 chỉ số
  const summaryChartData = useMemo(() => ([
    { label: 'Doanh thu', series: 'Doanh thu', value: revenue },
    { label: 'Tiền vốn', series: 'Tiền vốn', value: importCost },
    { label: 'Lợi nhuận', series: 'Lợi nhuận', value: profit }
  ]), [revenue, importCost, profit]);

  const revenueColumnConfig = {
    data: revenueChartData,
    xField: 'label',
    yField: 'value',
    colorField: () => 'Doanh thu',
    scale: {
      color: {
        domain: ['Doanh thu'],
        range: [SERIES_COLORS['Doanh thu']]
      }
    },
    style: {
      radiusTopLeft: 8,
      radiusTopRight: 8,
      maxWidth: 32
    },
    label: {
      text: (d) => (d.value > 0 ? formatCompactVND(d.value) : ''),
      position: 'top',
      style: {
        fill: '#059669',
        fontSize: 11,
        fontWeight: 600
      }
    },
    axis: {
      x: { title: false, labelAutoRotate: false },
      y: { title: false, labelFormatter: (v) => formatCompactVND(v) }
    },
    legend: false,
    tooltip: {
      items: [
        {
          channel: 'y',
          name: 'Doanh thu',
          valueFormatter: (v) => formatVND(v)
        }
      ]
    }
  };

  const columnConfig = {
    data: chartView === 'cashflow' ? cashflowChartData : summaryChartData,
    xField: 'label',
    yField: 'value',
    colorField: 'series',
    group: chartView === 'cashflow',
    scale: {
      color: {
        domain: ['Doanh thu', 'Tiền vốn', 'Lợi nhuận'],
        range: [SERIES_COLORS['Doanh thu'], SERIES_COLORS['Tiền vốn'], SERIES_COLORS['Lợi nhuận']]
      }
    },
    style: {
      radiusTopLeft: 6,
      radiusTopRight: 6,
      maxWidth: chartView === 'cashflow' ? 22 : 56
    },
    axis: {
      x: {
        title: false,
        labelAutoRotate: false
      },
      y: {
        title: false,
        labelFormatter: (v) => formatCompactVND(v)
      }
    },
    legend: {
      color: {
        position: 'top',
        layout: { justifyContent: 'flex-start' }
      }
    },
    tooltip: {
      items: [
        {
          channel: 'y',
          valueFormatter: (v) => formatVND(v)
        }
      ]
    }
  };

  const pieConfig = {
    data: stats?.topProducts || [],
    angleField: 'value',
    colorField: 'name',
    radius: 0.88,
    innerRadius: 0.62,
    label: {
      text: 'value',
      style: { fontWeight: 600, fontSize: 12 }
    },
    legend: {
      color: {
        position: 'bottom',
        layout: { justifyContent: 'center' }
      }
    },
    tooltip: {
      items: [
        {
          channel: 'y',
          name: 'Đã bán',
          valueFormatter: (v) => `${v} sp`
        }
      ]
    }
  };

  const periodSubtitle = useMemo(() => {
    if (filterMode === 'year') {
      const yearText = (selectedYear || dayjs()).format('YYYY');
      return `Thống kê năm ${yearText} • ${activeMonthsCount}/12 tháng có giao dịch`;
    }
    return `Từ ${activeRange[0]?.format('DD/MM/YYYY')} đến ${activeRange[1]?.format('DD/MM/YYYY')}`;
  }, [filterMode, selectedYear, activeRange, activeMonthsCount]);

  const kpiCards = [
    {
      key: 'orders',
      title: 'Số phiếu bán hàng',
      value: totalSalesCount.toLocaleString('vi-VN'),
      subText: totalSalesCount > 0 ? `TB ${formatVND(avgOrderValue)} / phiếu` : 'Chưa có đơn phát sinh',
      icon: <ShoppingCartOutlined className="text-lg text-indigo-600" />,
      iconBg: 'bg-indigo-50 border border-indigo-100',
      valueColor: 'text-slate-900',
      accentBar: 'bg-indigo-500'
    },
    {
      key: 'revenue',
      title: 'Doanh thu thực thu',
      value: formatVND(revenue),
      subText: pendingDebtCount > 0
        ? `Chờ thu nợ: ${formatVND(pendingDebtAmount)} (${pendingDebtCount})`
        : 'Đã ghi nhận tiền mặt, CK & nợ xong',
      icon: <DollarOutlined className="text-lg text-emerald-600" />,
      iconBg: 'bg-emerald-50 border border-emerald-100',
      valueColor: 'text-emerald-600',
      accentBar: 'bg-emerald-500'
    },
    {
      key: 'importCost',
      title: 'Vốn nhập hàng đã chi',
      value: formatVND(importCost),
      subText: 'Tổng giá trị phiếu nhập kho trong kỳ',
      icon: <FallOutlined className="text-lg text-rose-600" />,
      iconBg: 'bg-rose-50 border border-rose-100',
      valueColor: 'text-rose-600',
      accentBar: 'bg-rose-500'
    },
    {
      key: 'profit',
      title: 'Lợi nhuận gộp',
      value: formatVND(profit),
      subText: profitMargin !== null
        ? `Biên lợi nhuận gộp: ${profitMargin}%`
        : 'Doanh thu thực thu trừ vốn nhập',
      icon: profit >= 0
        ? <ArrowUpOutlined className="text-lg text-blue-600" />
        : <ArrowDownOutlined className="text-lg text-rose-600" />,
      iconBg: profit >= 0
        ? 'bg-blue-50 border border-blue-100'
        : 'bg-rose-50 border border-rose-100',
      valueColor: profit >= 0 ? 'text-blue-600' : 'text-rose-600',
      accentBar: profit >= 0 ? 'bg-blue-500' : 'bg-rose-500'
    }
  ];

  return (
    <div className="min-h-full rounded-xl bg-slate-50/70 p-2.5 sm:p-4 md:p-6">
      {/* Header & Bộ lọc thời gian theo năm */}
      <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <Title level={isMobile ? 4 : 2} className="!mb-1 !text-slate-900">
            Tổng quan kinh doanh
          </Title>
          <div className="flex items-center gap-2 text-sm text-slate-500">
            <ClockCircleOutlined className="text-slate-400" />
            <span>{periodSubtitle}</span>
          </div>
        </div>

        <div className="flex w-full flex-col items-center gap-2 rounded-2xl border border-slate-200/80 bg-white p-2 shadow-xs lg:w-auto lg:flex-row">
          <div className="flex w-full justify-center lg:w-auto">
            <Segmented
              value={filterMode}
              onChange={(val) => setFilterMode(val)}
              options={[
                { label: 'Theo năm', value: 'year' },
                { label: 'Tùy chọn', value: 'custom' }
              ]}
            />
          </div>

          {filterMode === 'year' ? (
            <div className="flex w-full items-center gap-1.5 lg:w-auto">
              <Tooltip title="Năm trước">
                <Button
                  icon={<LeftOutlined />}
                  size="middle"
                  className="shrink-0"
                  onClick={() => setSelectedYear((prev) => (prev || dayjs()).subtract(1, 'year'))}
                />
              </Tooltip>
              <DatePicker
                picker="year"
                allowClear={false}
                value={selectedYear}
                onChange={(val) => val && setSelectedYear(val)}
                format="[Năm] YYYY"
                className="flex-1 font-medium lg:w-36 lg:flex-none"
                suffixIcon={<CalendarOutlined className="text-slate-400" />}
              />
              <Tooltip title="Năm sau">
                <Button
                  icon={<RightOutlined />}
                  size="middle"
                  className="shrink-0"
                  onClick={() => setSelectedYear((prev) => (prev || dayjs()).add(1, 'year'))}
                />
              </Tooltip>
            </div>
          ) : (
            <RangePicker
              value={customDates}
              onChange={(vals) => vals && setCustomDates(vals)}
              allowClear={false}
              format="DD/MM/YYYY"
              className="w-full lg:w-auto"
            />
          )}
        </div>
      </div>

      <Skeleton loading={loading && !stats} active paragraph={{ rows: 8 }}>
        {/* Cảnh báo tồn kho (gọn) */}
        {stats?.lowStockList?.length > 0 && (
          <div className="mb-4 flex items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/90 px-3 py-2">
            <div className="flex min-w-0 items-center gap-2">
              <WarningOutlined className="shrink-0 text-amber-600" />
              <span className="truncate text-sm text-amber-900">
                <span className="font-semibold">{stats.lowStockList.length}</span> sản phẩm sắp hết hàng (&lt; 5)
              </span>
            </div>
            <Button
              type="link"
              size="small"
              onClick={() => setOpenLowStockModal(true)}
              className="!px-1 shrink-0 font-medium"
            >
              Xem chi tiết
            </Button>
          </div>
        )}

        {/* Hàng 4 KPI Bento Cards */}
        <Row gutter={[16, 16]} className="mb-6">
          {kpiCards.map((card) => (
            <Col xs={24} sm={12} xl={6} key={card.key}>
              <div className="group relative flex h-full flex-col justify-between overflow-hidden rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md">
                <div className={`absolute inset-x-0 top-0 h-1 ${card.accentBar} opacity-80`} />
                <div className="mb-3 flex items-start justify-between gap-3">
                  <span className="text-sm font-medium text-slate-500">{card.title}</span>
                  <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${card.iconBg}`}>
                    {card.icon}
                  </div>
                </div>
                <div
                  className={`mb-2 break-words text-xl font-bold tracking-tight sm:text-2xl ${card.valueColor}`}
                  style={{ fontVariantNumeric: 'tabular-nums' }}
                >
                  {card.value}
                </div>
                <div className="text-xs text-slate-400">{card.subText}</div>
              </div>
            </Col>
          ))}
        </Row>

        {/* Hàng biểu đồ chính */}
        <Row gutter={[16, 16]}>
          <Col xs={24} lg={15}>
            <div className="flex h-full flex-col rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
              <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <Title level={5} className="!mb-0.5 !text-slate-900">
                    Phân tích Tài chính
                  </Title>
                  <Text className="text-xs text-slate-400">
                    {chartView === 'revenue' && 'Biểu đồ doanh thu bán hàng theo tháng'}
                    {chartView === 'cashflow' && 'So sánh doanh thu, vốn nhập và lợi nhuận từng tháng'}
                    {chartView === 'table' && 'Chi tiết số liệu các tháng có phát sinh giao dịch'}
                    {chartView === 'summary' && 'Tổng hợp doanh thu, vốn nhập và lợi nhuận cả kỳ'}
                  </Text>
                </div>
                <div className="max-w-full overflow-x-auto">
                  <Segmented
                    size="small"
                    value={chartView}
                    onChange={setChartView}
                    options={[
                      { label: 'Doanh thu', value: 'revenue' },
                      { label: 'Thu – Chi', value: 'cashflow' },
                      { label: 'Bảng tháng', value: 'table' },
                      { label: 'Tổng hợp', value: 'summary' }
                    ]}
                  />
                </div>
              </div>

              {hasFinancialData ? (
                <div className="flex-1">
                  {chartView === 'revenue' && (
                    revenue > 0 ? (
                      <Column {...revenueColumnConfig} height={isMobile ? 280 : 360} />
                    ) : (
                      <div
                        className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-200 bg-slate-50/60 text-center"
                        style={{ height: isMobile ? 280 : 360 }}
                      >
                        <BarChartOutlined className="text-3xl text-slate-300" />
                        <Text strong className="text-slate-600">Chưa có doanh thu bán hàng trong kỳ</Text>
                        <Text className="text-xs text-slate-400">Chuyển sang tab Thu – Chi hoặc Bảng tháng để xem chi phí nhập hàng.</Text>
                      </div>
                    )
                  )}
                  {(chartView === 'cashflow' || chartView === 'summary') && (
                    <Column {...columnConfig} height={isMobile ? 280 : 360} />
                  )}
                  {chartView === 'table' && (
                    <Table
                      dataSource={activeMonthlyRows}
                      rowKey="key"
                      size="small"
                      pagination={false}
                      scroll={{ x: 480, y: isMobile ? 250 : 320 }}
                      columns={[
                        {
                          title: 'Tháng',
                          dataIndex: 'label',
                          key: 'label',
                          width: 80,
                          render: (val) => <Text strong>{val}</Text>
                        },
                        {
                          title: 'Số phiếu',
                          dataIndex: 'salesCount',
                          key: 'salesCount',
                          align: 'center',
                          width: 90
                        },
                        {
                          title: 'Doanh thu',
                          dataIndex: 'revenue',
                          key: 'revenue',
                          align: 'right',
                          render: (val) => <Text className="text-emerald-600 font-medium">{formatVND(val)}</Text>
                        },
                        {
                          title: 'Vốn nhập',
                          dataIndex: 'importCost',
                          key: 'importCost',
                          align: 'right',
                          render: (val) => <Text className="text-rose-600">{formatVND(val)}</Text>
                        },
                        {
                          title: 'Lợi nhuận',
                          dataIndex: 'profit',
                          key: 'profit',
                          align: 'right',
                          render: (val) => (
                            <Text strong className={val >= 0 ? 'text-blue-600' : 'text-rose-600'}>
                              {formatVND(val)}
                            </Text>
                          )
                        }
                      ]}
                    />
                  )}
                </div>
              ) : (
                <div
                  className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-200 bg-slate-50/60 text-center"
                  style={{ height: isMobile ? 280 : 360 }}
                >
                  <BarChartOutlined className="text-3xl text-slate-300" />
                  <Text strong className="text-slate-600">
                    Chưa có dữ liệu tài chính trong kỳ
                  </Text>
                  <Text className="max-w-xs text-xs text-slate-400">
                    Thử chọn năm khác hoặc kiểm tra lại các phiếu bán hàng và nhập kho.
                  </Text>
                </div>
              )}
            </div>
          </Col>

          <Col xs={24} lg={9}>
            <div className="flex h-full flex-col rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <Title level={5} className="!mb-0.5 !text-slate-900">
                    Top 5 sản phẩm bán chạy
                  </Title>
                  <Text className="text-xs text-slate-400">
                    Xếp hạng theo số lượng bán ra
                  </Text>
                </div>
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-50 text-amber-500">
                  <TrophyOutlined className="text-base" />
                </div>
              </div>

              {stats?.topProducts?.length > 0 ? (
                <div className="flex flex-1 flex-col justify-between gap-4">
                  <Pie {...pieConfig} height={isMobile ? 220 : 230} />
                  <div className="divide-y divide-slate-100 rounded-xl border border-slate-100 bg-slate-50/50 px-3">
                    {stats.topProducts.map((item, idx) => (
                      <div key={item.name} className="flex items-center justify-between gap-2 py-2 text-sm">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span
                            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                              idx === 0
                                ? 'bg-amber-100 text-amber-700'
                                : 'bg-slate-200/70 text-slate-600'
                            }`}
                          >
                            {idx + 1}
                          </span>
                          <span className="truncate font-medium text-slate-700" title={item.name}>
                            {item.name}
                          </span>
                        </div>
                        <div className="shrink-0 text-right" style={{ fontVariantNumeric: 'tabular-nums' }}>
                          <span className="font-semibold text-slate-900">{item.value}</span>
                          <span className="ml-1 text-xs text-slate-400">sp</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div
                  className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-200 bg-slate-50/60 text-center"
                  style={{ height: isMobile ? 280 : 360 }}
                >
                  <ShoppingCartOutlined className="text-3xl text-slate-300" />
                  <Text strong className="text-slate-600">
                    Không có dữ liệu bán hàng trong kỳ
                  </Text>
                  <Text className="max-w-xs text-xs text-slate-400">
                    Sản phẩm bán chạy sẽ tự động hiển thị khi có hóa đơn bán hàng.
                  </Text>
                </div>
              )}
            </div>
          </Col>
        </Row>

        {/* Modal chi tiết sản phẩm sắp hết hàng */}
        <Modal
          title={
            <Space>
              <WarningOutlined style={{ color: '#faad14' }} />
              <span>Danh sách sản phẩm sắp hết hàng ({stats?.lowStockList?.length || 0})</span>
            </Space>
          }
          open={openLowStockModal}
          onCancel={() => setOpenLowStockModal(false)}
          footer={[
            <Button key="close" onClick={() => setOpenLowStockModal(false)}>
              Đóng
            </Button>
          ]}
          width={isMobile ? '100%' : 800}
        >
          <Table
            dataSource={stats?.lowStockList}
            scroll={{ x: 600 }}
            rowKey="sku"
            columns={[
              { title: 'Tên sản phẩm', dataIndex: 'name', key: 'name' },
              {
                title: 'Mã SKU',
                dataIndex: 'sku',
                key: 'sku',
                render: (text) => <Tag>{text}</Tag>
              },
              {
                title: 'Tồn kho hiện tại',
                dataIndex: 'inventory',
                key: 'inventory',
                align: 'center',
                render: (val) => (
                  <Tag color={val <= 0 ? 'error' : 'warning'} className="font-semibold">
                    {val}
                  </Tag>
                ),
                sorter: (a, b) => a.inventory - b.inventory,
                defaultSortOrder: 'ascend'
              },
              { title: 'Đơn vị', dataIndex: 'unit', key: 'unit' }
            ]}
            pagination={{ pageSize: 8 }}
            size="middle"
          />
        </Modal>
      </Skeleton>
    </div>
  );
};

export default Dashboard;
