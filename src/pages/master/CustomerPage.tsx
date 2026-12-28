import React, { useState, useEffect, useRef, useCallback } from 'react'
import { Card, Table, Button, Modal, Form, Input, Select, Space, Popconfirm, message, Typography, Tag, Switch, Tooltip, Grid, Spin, Empty, Pagination } from 'antd'
import {
  PlusOutlined, EditOutlined, DeleteOutlined, SearchOutlined, UploadOutlined, DownloadOutlined,
} from '@ant-design/icons'
import * as XLSX from 'xlsx'
import dayjs from 'dayjs'
import { CUSTOMER_EXCEL_COLUMNS, CUSTOMER_EXCEL_HEADERS } from '@/constants/customerExcel'
import PageHeader from '@/components/common/PageHeader'
import PermissionButton from '@/components/common/PermissionButton'
import { usePermissionContext } from '@/contexts/PermissionContext'
import { customerService } from '@/services/customerService'
import type { Customer, CustomerPayload, CustomerStatusFilter } from '@/types/customer'
import CustomerImportModal from '@/components/customer/CustomerImportModal'
import { useAppSelector } from '@/store'

// Backend keys customers by cus_id (GET/PUT/DELETE /customer/:id) — key the table row on it.
type CustomerRecord = Customer & { key: number }

const { Text } = Typography

const MENU_CODE = 'MENU_MASTER_CUSTOMER'
const GENERIC_ERROR = 'ข้อมูลที่กรอกไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง'
const looksLikeRawDbError = (t: string) => /SQLSTATE|violates|foreign key constraint|duplicate key|null value in column|pq:/i.test(t)
// Backend messages are plain-language; only a leaked raw DB error is replaced.
const apiError = (err: any, fallback: string) => {
  const m = err?.response?.data?.message || err?.response?.data?.error
  if (typeof m === 'string' && m) return looksLikeRawDbError(m) ? GENERIC_ERROR : m
  return fallback
}
const orNull = (v?: string | null) => (v && v.trim() ? v.trim() : null)

const STATUS_OPTIONS: { value: CustomerStatusFilter; label: string }[] = [
  { value: 'all', label: 'ทั้งหมด' },
  { value: 'active', label: 'ใช้งาน' },
  { value: 'inactive', label: 'ไม่ใช้งาน' },
]

// Long text: single-line ellipsis + full text in a tooltip.
const EllipsisText: React.FC<{ value?: string | null }> = ({ value }) =>
  value ? (
    <Tooltip title={<span style={{ whiteSpace: 'pre-wrap' }}>{value}</span>}>
      <span style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{value}</span>
    </Tooltip>
  ) : <span style={{ color: '#9ca3af' }}>—</span>

const CustomerPage: React.FC = () => {
  const screens = Grid.useBreakpoint()
  const isMobile = screens.md === false
  const accessToken = useAppSelector((s) => s.auth.tokens?.accessToken)
  const [data, setData] = useState<CustomerRecord[]>([])
  const [loading, setLoading] = useState(false)
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<CustomerRecord | null>(null)
  const [saving, setSaving] = useState(false)
  const [form] = Form.useForm()
  const { can } = usePermissionContext()
  const [statusFilter, setStatusFilter] = useState<CustomerStatusFilter>('active')
  const [currentPage, setCurrentPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [total, setTotal] = useState(0)

  // `search` is the debounced value actually sent to the API; `searchInput`
  // tracks the raw keystrokes so the box stays responsive while typing.
  const [search, setSearch] = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [searching, setSearching] = useState(false)
  const searchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const [importOpen, setImportOpen] = useState(false)
  const [exporting, setExporting] = useState(false)

  // Export needs Read, Write and Update together.
  const canExport = can(MENU_CODE, 'read') && can(MENU_CODE, 'write') && can(MENU_CODE, 'edit')

  // Every customer matching the current search / status (not just the page on screen), with the same columns as
  // the import template so the file can be imported again.
  const handleExport = async () => {
    setExporting(true)
    try {
      const all: Customer[] = []
      for (let page = 1; ; page++) {
        const { items, total: t } = await customerService.list(accessToken ?? '', {
          page, page_size: 500, search: search || undefined, status: statusFilter,
        })
        all.push(...items)
        if (items.length === 0 || all.length >= t) break
      }
      if (all.length === 0) {
        message.warning('ไม่มีข้อมูลลูกค้าให้ส่งออก')
        return
      }
      const rows = all.map((r) => CUSTOMER_EXCEL_COLUMNS.map((c) =>
        (c.field === 'contact_phone' ? r.contact_phone ?? r.tel : r[c.field]) ?? ''))
      const ws = XLSX.utils.aoa_to_sheet([CUSTOMER_EXCEL_HEADERS, ...rows])
      ws['!cols'] = CUSTOMER_EXCEL_COLUMNS.map((c) => ({ wch: c.width }))
      const wb = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(wb, ws, 'Customers')
      XLSX.writeFile(wb, `customers_${dayjs().format('YYYYMMDD')}.xlsx`)
    } catch (err: any) {
      message.error(apiError(err, 'ส่งออกข้อมูลไม่สำเร็จ'))
    } finally {
      setExporting(false)
    }
  }

  const fetchCustomers = useCallback(async () => {
    setLoading(true)
    try {
      const { items, total: t } = await customerService.list(accessToken ?? '', {
        page: currentPage, page_size: pageSize, search: search || undefined, status: statusFilter,
      })
      setData(items.map((r) => ({ ...r, key: r.cus_id })))
      setTotal(t)
    } catch (err: any) {
      message.error(apiError(err, 'โหลดข้อมูลไม่สำเร็จ'))
    } finally {
      setLoading(false)
      setSearching(false)
    }
  }, [accessToken, currentPage, pageSize, search, statusFilter])

  // debounce the search box: wait 400ms after typing stops before hitting the
  // API, and jump back to page 1 since the result set changes.
  const handleSearchInputChange = (value: string) => {
    setSearchInput(value)
    setSearching(true)
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current)
    searchDebounceRef.current = setTimeout(() => {
      setCurrentPage(1)
      setSearch(value)
    }, 400)
  }

  useEffect(() => () => {
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current)
  }, [])

  useEffect(() => {
    fetchCustomers()
  }, [fetchCustomers])

  const openCreate = () => {
    setEditing(null)
    form.resetFields()
    form.setFieldsValue({ is_active: true })
    setOpen(true)
  }

  const openEdit = (record: CustomerRecord) => {
    setEditing(record)
    form.resetFields()
    // เบอร์โทร is contact_phone now; legacy rows only have the old `tel` value, so
    // prefill from it — saving then writes contact_phone (tel itself is left as is).
    form.setFieldsValue({ ...record, contact_phone: record.contact_phone ?? record.tel })
    setOpen(true)
  }

  const closeModal = () => {
    setOpen(false)
  }

  const handleSave = async () => {
    const values = await form.validateFields()
    const payload: CustomerPayload = {
      customer_code: String(values.customer_code).trim(),
      customer_name: String(values.customer_name).trim(),
      tax_id: orNull(values.tax_id),
      contact: orNull(values.contact),
      contact_phone: orNull(values.contact_phone),
      address: orNull(values.address),
      remarks: orNull(values.remarks),
      credit_term: orNull(values.credit_term),
      ...(editing ? { is_active: !!values.is_active } : {}),
    }
    setSaving(true)
    try {
      if (editing) {
        await customerService.update(accessToken ?? '', editing.cus_id, payload)
        message.success('แก้ไขข้อมูลลูกค้าสำเร็จ')
      } else {
        const created = await customerService.create(accessToken ?? '', payload)
        message.success(`สร้างลูกค้าสำเร็จ รหัส: ${created.customer_code}`)
      }
      closeModal()
      fetchCustomers()
    } catch (err: any) {
      if (err?.response?.status === 409) {
        form.setFields([{ name: 'customer_code', errors: ['รหัสลูกค้านี้ถูกใช้งานแล้ว กรุณาใช้รหัสอื่น'] }])
      } else {
        message.error(apiError(err, 'บันทึกไม่สำเร็จ'))
      }
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (id: number) => {
    try {
      await customerService.remove(accessToken ?? '', id)
      message.success('ลบลูกค้าเรียบร้อยแล้ว')
      fetchCustomers()
    } catch (err: any) {
      message.error(apiError(err, 'ลบลูกค้าไม่สำเร็จ'))
    }
  }

  const columns = [
    {
      title: 'ลำดับ',
      key: 'no',
      width: 70,
      align: 'center' as const,
      render: (_: unknown, __: CustomerRecord, index: number) =>
        (currentPage - 1) * pageSize + index + 1,
    },
    {
      title: 'รหัสลูกค้า',
      dataIndex: 'customer_code',
      width: 130,
      render: (v: string) => <Text style={{ fontFamily: 'Sarabun, IBM Plex Sans Thai, sans-serif' }}>{v}</Text>,
    },
    {
      title: 'ชื่อลูกค้า',
      dataIndex: 'customer_name',
      width: 220,
      render: (v: string) => <Text strong style={{ fontSize: 14, color: '#1e3a8a' }}>{v}</Text>,
    },
    {
      title: 'เลขประจำตัวผู้เสียภาษี', dataIndex: 'tax_id', width: 160,
      render: (v?: string | null) => <EllipsisText value={v} />,
    },
    {
      title: 'ผู้ติดต่อ', dataIndex: 'contact', width: 180,
      render: (v?: string | null) => <EllipsisText value={v} />,
    },
    {
      title: 'เบอร์โทร', dataIndex: 'contact_phone', width: 130,
      render: (_: unknown, r: CustomerRecord) => <EllipsisText value={r.contact_phone ?? r.tel} />,
    },
    {
      title: 'ที่อยู่', dataIndex: 'address', width: 220,
      render: (v?: string | null) => <EllipsisText value={v} />,
    },
    {
      title: 'เครดิต', dataIndex: 'credit_term', width: 110, align: 'center' as const,
      render: (v?: string | null) => (v ? v : <span style={{ color: '#9ca3af' }}>—</span>),
    },
    {
      title: 'หมายเหตุ', dataIndex: 'remarks', width: 200,
      render: (v?: string | null) => <EllipsisText value={v} />,
    },
    {
      title: 'สถานะ', dataIndex: 'is_active', width: 100, align: 'center' as const,
      render: (v: boolean) => <Tag color={v ? 'success' : 'default'}>{v ? 'ใช้งาน' : 'ไม่ใช้งาน'}</Tag>,
    },
    {
      title: '',
      width: 100,
      align: 'center' as const,
      fixed: 'right' as const,
      render: (_: unknown, r: CustomerRecord) => (
        <Space>
          <PermissionButton menuCode={MENU_CODE} action="edit" size="small" icon={<EditOutlined />} onClick={() => openEdit(r)} />
          {r.is_active && can(MENU_CODE, 'delete') && (
            <Popconfirm title="ยืนยันการลบลูกค้านี้?" onConfirm={() => handleDelete(r.cus_id)}>
              <Button size="small" danger icon={<DeleteOutlined />} />
            </Popconfirm>
          )}
        </Space>
      ),
    },
  ]

  return (
    <div>
      <PageHeader
        title="ลูกค้า (Customer)"
        subtitle="จัดการข้อมูลลูกค้า"
        breadcrumbs={[{ title: 'หน้าหลัก' }, { title: 'ข้อมูลหลัก' }, { title: 'ลูกค้า' }]}
        extra={
          <Space>
            <PermissionButton menuCode={MENU_CODE} action="write" icon={<UploadOutlined />} onClick={() => setImportOpen(true)} style={{ borderRadius: 8 }}>
              นำเข้า Excel
            </PermissionButton>
            <PermissionButton menuCode={MENU_CODE} action="write" type="primary" icon={<PlusOutlined />} onClick={openCreate} style={{ borderRadius: 8 }}>
            สร้างลูกค้า
            </PermissionButton>
          </Space>
        }
      />

      <Card style={{ borderRadius: 12, border: 'none', boxShadow: '0 2px 12px rgba(15,45,94,0.08)' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'space-between', marginBottom: 16 }}>
        <Space wrap>
          <Input
            placeholder="ค้นหาชื่อ / รหัส / ผู้ติดต่อ / หมายเหตุลูกค้า"
            allowClear
            prefix={<SearchOutlined style={{ color: '#9ca3af' }} />}
            value={searchInput}
            onChange={(e) => handleSearchInputChange(e.target.value)}
            style={{ width: 280, borderRadius: 8 }}
          />
          <Select
            value={statusFilter}
            options={STATUS_OPTIONS}
            onChange={(v) => { setStatusFilter(v); setCurrentPage(1) }}
            style={{ width: 130 }}
          />
          <Button
            onClick={() => {
              setStatusFilter('active')
              setSearchInput('')
              setSearching(true)
              setCurrentPage(1)
              setSearch('')
            }}
            style={{ borderRadius: 8 }}
          >
            ล้างค้นหา
          </Button>
        </Space>
        <Tooltip title={canExport ? '' : 'ต้องมีสิทธิ์ Read, Write และ Update จึงจะส่งออกได้'}>
          <Button icon={<DownloadOutlined />} disabled={!canExport} loading={exporting} onClick={handleExport} style={{ borderRadius: 8 }}>
            Export Excel
          </Button>
        </Tooltip>
        </div>

        {isMobile ? (
          <Spin spinning={loading || searching}>
            {data.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="ไม่พบข้อมูลลูกค้า" />
            ) : (
              <>
                <div style={{ fontSize: 12, color: '#6b7280', marginBottom: 8 }}>ทั้งหมด {total} รายการ</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {data.map((r, i) => (
                    <div key={r.key} style={{ background: '#fff', border: '1px solid #e5e9f2', borderLeft: '3px solid #2563eb', borderRadius: 10, padding: '12px 12px 10px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: 12, color: '#9ca3af' }}>#{(currentPage - 1) * pageSize + i + 1} · {r.customer_code}</div>
                          <Text strong style={{ fontSize: 15, color: '#1e3a8a', wordBreak: 'break-word' }}>{r.customer_name}</Text>
                        </div>
                        <Space size={6} style={{ flexShrink: 0 }}>
                          <PermissionButton menuCode={MENU_CODE} action="edit" size="small" icon={<EditOutlined />} onClick={() => openEdit(r)} aria-label="แก้ไข" />
                          {r.is_active && can(MENU_CODE, 'delete') && (
                            <Popconfirm title="ยืนยันการลบลูกค้านี้?" onConfirm={() => handleDelete(r.cus_id)}>
                              <Button size="small" danger icon={<DeleteOutlined />} aria-label="ลบ" />
                            </Popconfirm>
                          )}
                        </Space>
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'auto minmax(0, 1fr)', columnGap: 12, rowGap: 4, marginTop: 10, paddingTop: 8, borderTop: '1px solid #eef1f7', fontSize: 13 }}>
                        <span style={{ color: '#6b7280' }}>สถานะ</span>
                        <span><Tag color={r.is_active ? 'success' : 'default'} style={{ margin: 0 }}>{r.is_active ? 'ใช้งาน' : 'ไม่ใช้งาน'}</Tag></span>
                        <span style={{ color: '#6b7280' }}>เลขผู้เสียภาษี</span>
                        <span style={{ wordBreak: 'break-word' }}>{r.tax_id || '-'}</span>
                        <span style={{ color: '#6b7280' }}>ผู้ติดต่อ</span>
                        <span style={{ wordBreak: 'break-word' }}>{r.contact || '-'}</span>
                        <span style={{ color: '#6b7280' }}>เบอร์โทร</span>
                        <span>{(r.contact_phone ?? r.tel) ? <a href={`tel:${r.contact_phone ?? r.tel}`}>{r.contact_phone ?? r.tel}</a> : '-'}</span>
                        <span style={{ color: '#6b7280' }}>เครดิต</span>
                        <span>{r.credit_term || '-'}</span>
                        <span style={{ color: '#6b7280' }}>ที่อยู่</span>
                        <span style={{ wordBreak: 'break-word', whiteSpace: 'pre-wrap' }}>{r.address || '-'}</span>
                        {r.remarks ? (
                          <>
                            <span style={{ color: '#6b7280' }}>หมายเหตุ</span>
                            <span style={{ color: '#6b7280', wordBreak: 'break-word', whiteSpace: 'pre-wrap' }}>{r.remarks}</span>
                          </>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
                <div style={{ display: 'flex', justifyContent: 'center', marginTop: 14 }}>
                  <Pagination simple current={currentPage} pageSize={pageSize} total={total} showSizeChanger={false} onChange={(page) => setCurrentPage(page)} />
                </div>
              </>
            )}
          </Spin>
        ) : (
        <Table
          rowKey="key"
          loading={loading || searching}
          dataSource={data}
          columns={columns}
          size="small"
          scroll={{ x: 1460 }}
          pagination={{
            pageSizeOptions: ['10', '20', '50'],
            current: currentPage,
            pageSize,
            total,
            showTotal: (t) => `ทั้งหมด ${t} รายการ`,
            showSizeChanger: true,
            onChange: (page, size) => { setCurrentPage(page); setPageSize(size) },
          }}
        />
        )}
      </Card>

      <CustomerImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onDone={() => { setCurrentPage(1); fetchCustomers() }}
      />

      <Modal
        title={<span style={{ fontFamily: 'Sarabun, sans-serif', fontWeight: 700, color: '#1e3a8a' }}>{editing ? 'แก้ไขลูกค้า' : 'สร้างลูกค้า'}</span>}
        open={open}
        onCancel={closeModal}
        destroyOnClose
        width={560}
        footer={[
          <Button key="cancel" onClick={closeModal} style={{ borderRadius: 8 }}>ยกเลิก</Button>,
          <Button key="save" type="primary" loading={saving} onClick={handleSave} style={{ borderRadius: 8 }}>บันทึก</Button>,
        ]}
      >
        <Form autoComplete="off" form={form} layout="vertical" style={{ marginTop: 8 }}>
          <Form.Item
            name="customer_code"
            label="รหัสลูกค้า"
            rules={[{ required: true, whitespace: true, message: 'กรุณากรอกรหัสลูกค้า' }, { max: 20, message: 'รหัสลูกค้ายาวเกิน 20 ตัวอักษร' }]}
            extra="รหัสลูกค้าต้องไม่ซ้ำกับที่มีอยู่ในระบบ"
          >
            <Input placeholder="เช่น CUS-000001" maxLength={20} style={{ borderRadius: 8 }} />
          </Form.Item>
          <Form.Item
            name="customer_name"
            label="ชื่อลูกค้า"
            rules={[{ required: true, whitespace: true, message: 'กรุณากรอกชื่อลูกค้า' }, { max: 255, message: 'ชื่อลูกค้ายาวเกิน 255 ตัวอักษร' }]}
          >
            <Input placeholder="ชื่อบริษัท / ลูกค้า" maxLength={255} style={{ borderRadius: 8 }} />
          </Form.Item>
          <Form.Item name="tax_id" label="เลขประจำตัวผู้เสียภาษี" rules={[{ max: 20, message: 'เลขประจำตัวผู้เสียภาษียาวเกิน 20 ตัวอักษร' }]}>
            <Input placeholder="เลขประจำตัวผู้เสียภาษี" maxLength={20} style={{ borderRadius: 8 }} />
          </Form.Item>
          <Form.Item name="contact" label="ผู้ติดต่อ">
            <Input.TextArea rows={2} placeholder="ชื่อผู้ติดต่อ" style={{ borderRadius: 8 }} />
          </Form.Item>
          <Form.Item name="contact_phone" label="เบอร์โทร" rules={[{ max: 50, message: 'เบอร์โทรยาวเกิน 50 ตัวอักษร' }]}>
            <Input placeholder="เบอร์โทร" maxLength={50} style={{ borderRadius: 8 }} />
          </Form.Item>
          <Form.Item name="address" label="ที่อยู่">
            <Input.TextArea rows={3} placeholder="ที่อยู่" style={{ borderRadius: 8 }} />
          </Form.Item>
          <Form.Item name="remarks" label="หมายเหตุ">
            <Input.TextArea rows={3} placeholder="หมายเหตุ" style={{ borderRadius: 8 }} />
          </Form.Item>
          <Form.Item name="credit_term" label="เครดิต" rules={[{ max: 50, message: 'เครดิตยาวเกิน 50 ตัวอักษร' }]}>
            <Input placeholder="เช่น 30 วัน, เงินสด" maxLength={50} style={{ borderRadius: 8 }} />
          </Form.Item>
          {editing && (
            <Form.Item name="is_active" label="สถานะการใช้งาน" valuePropName="checked">
              <Switch checkedChildren="ใช้งาน" unCheckedChildren="ปิดใช้งาน" />
            </Form.Item>
          )}
        </Form>
      </Modal>
    </div>
  )
}

export default CustomerPage
