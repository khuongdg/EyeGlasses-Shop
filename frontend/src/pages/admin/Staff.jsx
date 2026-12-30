import { useState, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
    Table,
    Button,
    Input,
    Modal,
    Form,
    message,
    Tag,
    Space,
    Select,
    Grid,
    Popconfirm
} from 'antd';
import { SearchOutlined } from '@ant-design/icons';
import debounce from 'lodash/debounce';

import {
    getStaffs,
    searchStaffs,
    createStaff,
    updateStaff,
    deleteStaff,
    restoreStaff
} from '../../services/staffService';
import VietnamAddressInput from '../../components/VietnamAddressInput';
import { getTenantSlug } from '../../utils/cacheUtils';

const Staff = () => {
    const tenantSlug = getTenantSlug();
    const queryClient = useQueryClient();

    const [openModal, setOpenModal] = useState(false);
    const [editing, setEditing] = useState(null);

    const [searchKeyword, setSearchKeyword] = useState('');
    const [statusFilter, setStatusFilter] = useState('ALL');
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(10);

    const [form] = Form.useForm();

    const { useBreakpoint } = Grid;
    const screens = useBreakpoint();

    /* ================= TANSTACK QUERY ================= */
    const { data: staffsRes, isLoading: loading } = useQuery({
        queryKey: ['staffs', tenantSlug, page, pageSize, statusFilter, searchKeyword],
        queryFn: async () => {
            const isActiveVal = statusFilter === 'ACTIVE' ? true : (statusFilter === 'INACTIVE' ? false : undefined);
            const res = searchKeyword
                ? await searchStaffs({ keyword: searchKeyword, page, limit: pageSize, isActive: isActiveVal })
                : await getStaffs({ page, limit: pageSize, isActive: isActiveVal });
            return res.data;
        },
        staleTime: 1000 * 60 * 5,
        placeholderData: (prev) => prev
    });

    const staffs = staffsRes?.data || [];
    const pagination = {
        current: page,
        pageSize,
        total: staffsRes?.total || 0
    };

    const fetchStaffs = (opts) => {
        if (opts) {
            if (opts.keyword !== undefined) setSearchKeyword(opts.keyword);
            if (opts.page !== undefined) setPage(opts.page);
            if (opts.pageSize !== undefined) setPageSize(opts.pageSize);
            if (opts.status !== undefined) setStatusFilter(opts.status);
        }
        queryClient.invalidateQueries({ queryKey: ['staffs', tenantSlug] });
        queryClient.invalidateQueries({ queryKey: ['catalog-staffs', tenantSlug] });
    };

    /* ================= DEBOUNCE SEARCH ================= */
    const debounceSearch = useRef(
        debounce((value) => {
            const keyword = value.trim();
            setSearchKeyword(keyword);
            fetchStaffs({
                keyword,
                page: 1,
                pageSize: pagination.pageSize
            });
        }, 400)
    ).current;

    /* ================= CREATE / UPDATE ================= */
    const handleSubmit = async () => {
        try {
            const values = await form.validateFields();

            if (editing) {
                await updateStaff(editing._id, values);
                message.success('Cập nhật nhân viên thành công');
            } else {
                await createStaff(values);
                message.success('Tạo nhân viên thành công');
            }

            setOpenModal(false);
            setEditing(null);
            form.resetFields();
            fetchStaffs(searchKeyword, pagination.current, pagination.pageSize);
        } catch (err) {
            message.error(err.response?.data?.message || 'Thao tác thất bại');
        }
    };

    /* ================= DELETE / RESTORE ================= */
    const handleDelete = async (id) => {
        await deleteStaff(id);
        message.success('Đã xoá nhân viên');
        fetchStaffs(searchKeyword, pagination.current, pagination.pageSize);
    };

    const handleRestore = async (id) => {
        await restoreStaff(id);
        message.success('Đã khôi phục nhân viên');
        fetchStaffs(searchKeyword, pagination.current, pagination.pageSize);
    };



    /* ================= TABLE ================= */
    const columns = [
        {
            title: 'Mã NV',
            dataIndex: 'staffCode'
        },
        {
            title: 'Tên nhân viên',
            dataIndex: 'name'
        },
        {
            title: 'SĐT',
            dataIndex: 'phone'
        },
        {
            title: 'Email',
            dataIndex: 'email'
        },
        {
            title: 'Địa chỉ',
            dataIndex: 'address'
        },
        {
            title: 'Trạng thái',
            dataIndex: 'isActive',
            render: (val) =>
                val ? (
                    <Tag color="green">Hoạt động</Tag>
                ) : (
                    <Tag color="red">Không hoạt động</Tag>
                )
        },
        {
            title: 'Hành động',
            render: (_, record) => (
                <Space wrap>
                    {record.isActive && (
                        <Button
                            size="small"
                            onClick={() => {
                                setEditing(record);
                                form.setFieldsValue(record);
                                setOpenModal(true);
                            }}
                        >
                            Sửa
                        </Button>
                    )}

                    {record.isActive ? (
                        <Button
                            danger
                            size="small"
                            onClick={() => handleDelete(record._id)}
                        >
                            Huỷ
                        </Button>
                    ) : (
                        <Space size="small">
                            <Button
                                size="small"
                                type="dashed"
                                onClick={() => handleRestore(record._id)}
                            >
                                Khôi phục
                            </Button>
                            <Popconfirm
                                title="Bạn có chắc chắn muốn xoá vĩnh viễn nhân viên này khỏi hệ thống?"
                                onConfirm={() => handleDelete(record._id)}
                                okButtonProps={{ danger: true }}
                                okText="Xoá"
                                cancelText="Huỷ"
                            >
                                <Button danger size="small">
                                    Xoá
                                </Button>
                            </Popconfirm>
                        </Space>
                    )}
                </Space>
            )
        }
    ];

    return (
        <div className="space-y-4">
            {/* HEADER */}
            <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3">
                <div className="flex flex-1 flex-col sm:flex-row gap-3">
                    <Input
                        placeholder="Tìm theo tên / SĐT / Mã NV"
                        prefix={<SearchOutlined />}
                        allowClear
                        className="flex-1"
                        style={{ borderRadius: '20px' }}
                        onChange={(e) => {
                            const val = e.target.value;
                            setSearchKeyword(val);
                            debounceSearch(val);
                        }}
                    />

                    <Select
                        className="w-full sm:w-44"
                        style={{ borderRadius: '20px' }}
                        value={statusFilter}
                        onChange={(val) => setStatusFilter(val)}
                        options={[
                            { value: 'ALL', label: 'Tất cả trạng thái' },
                            { value: 'ACTIVE', label: 'Hoạt động' },
                            { value: 'INACTIVE', label: 'Không hoạt động' }
                        ]}
                    />
                </div>

                <Button
                    type="primary"
                    onClick={() => {
                        setEditing(null);
                        form.resetFields();
                        setOpenModal(true);
                    }}
                >
                    Thêm nhân viên
                </Button>
            </div>

            {/* TABLE */}
            {screens.sm ? (
                <Table
                    rowKey="_id"
                    columns={columns}
                    dataSource={staffs}
                    loading={loading}
                    scroll={{ x: 'max-content' }}
                    pagination={{
                        current: pagination.current,
                        pageSize: pagination.pageSize,
                        total: pagination.total,
                        showSizeChanger: true
                    }}
                    onChange={(tablePagination, filters) => {
                        fetchStaffs({
                            keyword: searchKeyword,
                            page: tablePagination.current,
                            pageSize: tablePagination.pageSize,
                            isActive: filters.isActive?.[0]
                        });
                    }}
                />
            ) : (
                <div className="space-y-3">
                    {staffs.map((staff) => (
                        <div
                            key={staff._id}
                            className="border rounded-lg p-4 shadow-sm bg-white"
                        >
                            <div className="flex justify-between items-start">
                                <div>
                                    <div className="font-semibold text-base">
                                        {staff.name}
                                    </div>
                                    <div className="text-sm text-gray-600">
                                        Mã NV: {staff.staffCode}
                                    </div>
                                    <div className="text-sm text-gray-600">
                                        {staff.phone}
                                    </div>
                                </div>

                                <Tag color={staff.isActive ? 'green' : 'red'}>
                                    {staff.isActive ? 'Hoạt động' : 'Không hoạt động'}
                                </Tag>
                            </div>

                            <div className="mt-2 text-sm text-gray-600 space-y-1">
                                {staff.email && <div>Email: {staff.email}</div>}
                                {staff.address && <div>Địa chỉ: {staff.address}</div>}
                            </div>

                            <div className="mt-3 flex gap-2 flex-wrap">
                                <Button
                                    size="small"
                                    disabled={!staff.isActive}
                                    onClick={() => {
                                        setEditing(staff);
                                        form.setFieldsValue(staff);
                                        setOpenModal(true);
                                    }}
                                >
                                    Sửa
                                </Button>

                                {staff.isActive ? (
                                    <Button
                                        danger
                                        size="small"
                                        onClick={() => handleDelete(staff._id)}
                                    >
                                        Xoá
                                    </Button>
                                ) : (
                                    <Button
                                        size="small"
                                        type="dashed"
                                        onClick={() => handleRestore(staff._id)}
                                    >
                                        Khôi phục
                                    </Button>
                                )}
                            </div>
                        </div>
                    ))}

                    {/* Mobile Pagination */}
                    <div className="flex justify-center gap-3 pt-2">
                        <Button
                            disabled={pagination.current === 1}
                            onClick={() =>
                                fetchStaffs({
                                    keyword: searchKeyword,
                                    page: pagination.current - 1,
                                    pageSize: pagination.pageSize
                                })
                            }
                        >
                            Trước
                        </Button>

                        <span className="self-center text-sm">
                            Trang {pagination.current}
                        </span>

                        <Button
                            disabled={
                                pagination.current * pagination.pageSize >= pagination.total
                            }
                            onClick={() =>
                                fetchStaffs({
                                    keyword: searchKeyword,
                                    page: pagination.current + 1,
                                    pageSize: pagination.pageSize
                                })
                            }
                        >
                            Sau
                        </Button>
                    </div>
                </div>
            )}


            {/* MODAL */}
            <Modal
                title={editing ? 'Cập nhật nhân viên' : 'Tạo nhân viên'}
                open={openModal}
                onOk={handleSubmit}
                onCancel={() => {
                    setOpenModal(false);
                    setEditing(null);
                    form.resetFields();
                }}
                okText="Lưu"
                cancelText="Huỷ"
                width="90%"
                style={{ maxWidth: 640 }}
                destroyOnClose
            >
                <Form layout="vertical" form={form}>
                    <Form.Item
                        label="Tên nhân viên"
                        name="name"
                        rules={[{ required: true }]}
                    >
                        <Input />
                    </Form.Item>

                    <Form.Item
                        label="Số điện thoại"
                        name="phone"
                        rules={[
                            { required: true },
                            {
                                pattern: /^0\d{9}$/,
                                message: 'SĐT phải gồm 10 chữ số và bắt đầu bằng 0'
                            }
                        ]}
                    >
                        <Input maxLength={10} />
                    </Form.Item>

                    <Form.Item
                        label="Email"
                        name="email"
                        rules={[{ type: 'email' }]}
                    >
                        <Input />
                    </Form.Item>

                    <Form.Item
                        label="Địa chỉ"
                        name="address"
                    >
                        <VietnamAddressInput placeholder="Số nhà, tên đường, khu dân cư..." />
                    </Form.Item>
                </Form>
            </Modal>
        </div>
    );
};

export default Staff;
