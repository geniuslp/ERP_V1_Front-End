import TableScrollEnd from '@/components/common/TableScrollEnd'
import React, { useEffect, useState } from 'react'
import { Card, Table, Input, Select, DatePicker, Button, Space, Tooltip, Popconfirm, message } from 'antd'
import {
  SearchOutlined, ReloadOutlined, EyeOutlined,
  EditOutlined, FileAddOutlined, DeleteOutlined, FlagFilled, FlagOutlined,
} from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import axios from 'axios'
import dayjs from 'dayjs'
import { Resizable, type ResizeCallbackData } from 'react-resizable'
import 'react-resizable/css/styles.css'
import PageHeader from '@/components/common/PageHeader'
import { ROUTES } from '@/config/routes'
import { useAppSelector } from '@/store'
import type { Memo, MemoStatus } from '@/types'
import { ROW_TINT_CLASS, ROW_TINT_SWATCH } from '@/constants/rowTint'
import RowTintLegend from '@/components/common/RowTintLegend'
import DateTimeText, { formatDate } from '@/components/common/DateTimeText'
import ResponsiveTable from '@/components/common/ResponsiveTable'

const BASE_URL = (import.meta as any).env?.VITE_API_URL

const cardStyle: React.CSSProperties = {
  borderRadius: 12,
  border: 'none',
  boxShadow: '0 2px 12px rgba(15,45,94,0.08)',
}

// Row tint (palette: src/index.css's .row-tint-* classes, see src/constants/rowTint.ts).
// An APPROVED memo is tinted by how many of its lines have been pulled into a live PR (GET /memo?include_used=true gives
// total_lines / taken_lines): none → gray, some → orange, all → green. REJECTED stays red; every other status
// (DRAFT / PENDING_APPROVAL / CANCELLED) is left plain.
const getRowClassName = (record: Memo): string => {
  const status = String(record.status ?? '').toUpperCase()
  if (status === 'REJECTED') return ROW_TINT_CLASS.red
  if (status !== 'APPROVED') return ''
  const total = Number((record as any).total_lines ?? 0)
  const taken = Number((record as any).taken_lines ?? 0)
  if (total > 0 && taken >= total) return ROW_TINT_CLASS.green
  if (taken > 0) return ROW_TINT_CLASS.orange
  return ROW_TINT_CLASS.gray
}

const MEMO_NO_COLUMN_DEFAULT_WIDTH = 180
const PROJECT_COLUMN_DEFAULT_WIDTH = 240
const JOB_COLUMN_DEFAULT_WIDTH = 100
const FLAG_COLUMN_DEFAULT_WIDTH = 80
const REMARK_COLUMN_DEFAULT_WIDTH = 220
const REQUESTED_BY_COLUMN_DEFAULT_WIDTH = 140
const APPROVER_COLUMN_DEFAULT_WIDTH = 140
const APPROVED_AT_COLUMN_DEFAULT_WIDTH = 150
const CREATED_AT_COLUMN_DEFAULT_WIDTH = 120
const DELIVERY_DATE_COLUMN_DEFAULT_WIDTH = 130
const ACTIONS_COLUMN_DEFAULT_WIDTH = 140

// Same react-resizable pattern as POStatusPage.tsx / PRStatusPage.tsx — only
// columns that pass width/onResize via onHeaderCell get a drag handle; every
// other column's th renders through untouched.
interface ResizableTitleProps extends React.HTMLAttributes<HTMLElement> {
  onResize?: (e: React.SyntheticEvent, data: ResizeCallbackData) => void
  width?: number
}

const ResizableTitle: React.FC<ResizableTitleProps> = (props) => {
  const { onResize, width, ...restProps } = props
  if (!width || !onResize) {
    return <th {...restProps} />
  }
  return (
    <Resizable
      width={width}
      height={0}
      minConstraints={[60, 0]}
      handle={
        <span
          className="react-resizable-handle"
          onClick={(e) => e.stopPropagation()}
          style={{
            position: 'absolute',
            right: -5,
            bottom: 0,
            top: 0,
            width: 10,
            cursor: 'col-resize',
            zIndex: 1,
          }}
        />
      }
      onResize={onResize}
      draggableOpts={{ enableUserSelectHack: false }}
    >
      <th {...restProps} style={{ ...restProps.style, position: 'relative' }} />
    </Resizable>
  )
}

const mapMemo = (m: any): Memo => ({
  ...m,
  id:           String(m.id),
  memoNo:       m.memo_no         ?? m.memoNo        ?? '',
  // The list shows user IDs (username), not full names.
  // Edit By = last editor via the edit form; empty (shown as "-") when the memo was never edited.
  requestedBy:  m.edited_by_username ?? '',
  requestedById: m.requested_by ?? m.requestedById ?? null,
  approverName: m.approver_username ?? m.approverName ?? undefined,
  isFlagged:    !!(m.is_flagged ?? m.isFlagged),
  note:         m.note            ?? undefined,
  projectCode:  m.project_code    ?? m.projectCode    ?? undefined,
  projectName:  m.project_name    ?? m.projectName    ?? undefined,
  jobCode:      m.job_code        ?? m.jobCode        ?? null,
  supplierName: m.supplier_code   ?? m.supplier_name ?? m.supplierName  ?? undefined,
  status:       m.status          ?? 'DRAFT',
  createdAt:    m.created_at      ?? m.createdAt     ?? '',
  updatedAt:    m.updated_at      ?? m.updatedAt     ?? '',
  approvedAt:   m.approved_at     ?? m.approvedAt    ?? null,
  siteDeliveryDate: m.site_delivery_date ?? m.siteDeliveryDate ?? null,
})

const MemoListPage: React.FC = () => {
  const navigate = useNavigate()
  const accessToken = useAppSelector((s) => s.auth.tokens?.accessToken)
  const authUser = useAppSelector((s) => s.auth.user)
  const isAdmin = !!authUser?.roles?.includes('ADMIN_CENTER')
  // The status page lists every memo; only the owner (or an admin) may edit / delete one.
  const canManage = (m: Memo) => isAdmin || (authUser != null && String((m as any).requestedById ?? '') === String(authUser.id))
  const [data, setData] = useState<Memo[]>([])
  const [loading, setLoading] = useState(false)
  const [canFlag, setCanFlag] = useState(false) // from GET /memo → can_flag (Supply Chain / admin)
  const [flaggedOnly, setFlaggedOnly] = useState(false) // header flag icon toggles: red = only flagged memos
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<MemoStatus | undefined>(undefined)
  const [range, setRange] = useState<[dayjs.Dayjs | null, dayjs.Dayjs | null] | null>(null)

  // Resizable widths for "เลขที่ Memo" / "โครงการ" — same
  // pattern as POStatusPage.tsx / PRStatusPage.tsx, not persisted (resets on refresh).
  const [memoNoColWidth, setMemoNoColWidth] = useState(MEMO_NO_COLUMN_DEFAULT_WIDTH)
  const [projectColWidth, setProjectColWidth] = useState(PROJECT_COLUMN_DEFAULT_WIDTH)
  const [jobColWidth, setJobColWidth] = useState(JOB_COLUMN_DEFAULT_WIDTH)
  const [flagColWidth, setFlagColWidth] = useState(FLAG_COLUMN_DEFAULT_WIDTH)
  const [remarkColWidth, setRemarkColWidth] = useState(REMARK_COLUMN_DEFAULT_WIDTH)
  const handleFlagColResize = (_e: React.SyntheticEvent, data: ResizeCallbackData) => {
    setFlagColWidth(data.size.width)
  }
  const handleRemarkColResize = (_e: React.SyntheticEvent, data: ResizeCallbackData) => {
    setRemarkColWidth(data.size.width)
  }
  const handleJobColResize = (_e: React.SyntheticEvent, data: ResizeCallbackData) => {
    setJobColWidth(data.size.width)
  }
  const [requestedByColWidth, setRequestedByColWidth] = useState(REQUESTED_BY_COLUMN_DEFAULT_WIDTH)
  const [approverColWidth, setApproverColWidth] = useState(APPROVER_COLUMN_DEFAULT_WIDTH)
  const [approvedAtColWidth, setApprovedAtColWidth] = useState(APPROVED_AT_COLUMN_DEFAULT_WIDTH)
  const [createdAtColWidth, setCreatedAtColWidth] = useState(CREATED_AT_COLUMN_DEFAULT_WIDTH)
  const [actionsColWidth, setActionsColWidth] = useState(ACTIONS_COLUMN_DEFAULT_WIDTH)
  const handleMemoNoColResize = (_e: React.SyntheticEvent, data: ResizeCallbackData) => {
    setMemoNoColWidth(data.size.width)
  }
  const handleProjectColResize = (_e: React.SyntheticEvent, data: ResizeCallbackData) => {
    setProjectColWidth(data.size.width)
  }
  const handleRequestedByColResize = (_e: React.SyntheticEvent, data: ResizeCallbackData) => {
    setRequestedByColWidth(data.size.width)
  }
  const handleApproverColResize = (_e: React.SyntheticEvent, data: ResizeCallbackData) => {
    setApproverColWidth(data.size.width)
  }
  const handleApprovedAtColResize = (_e: React.SyntheticEvent, data: ResizeCallbackData) => {
    setApprovedAtColWidth(data.size.width)
  }
  const handleCreatedAtColResize = (_e: React.SyntheticEvent, data: ResizeCallbackData) => {
    setCreatedAtColWidth(data.size.width)
  }
  const [deliveryDateColWidth, setDeliveryDateColWidth] = useState(DELIVERY_DATE_COLUMN_DEFAULT_WIDTH)
  const handleDeliveryDateColResize = (_e: React.SyntheticEvent, data: ResizeCallbackData) => {
    setDeliveryDateColWidth(data.size.width)
  }
  const handleActionsColResize = (_e: React.SyntheticEvent, data: ResizeCallbackData) => {
    setActionsColWidth(data.size.width)
  }

  const fetchData = async () => {
    setLoading(true)
    try {
      const res = await axios.get(`${BASE_URL}/memo`, {
        headers: { Authorization: `Bearer ${accessToken}` },
        params: {
          all_users: 'true', // status check shows everyone's memos (approval page stays limited to the assigned approver)
          search: search || undefined,
          status:  status  || undefined,
          include_used: 'true', // adds total_lines / taken_lines per memo (row tint = how much has been pulled into PRs)
          hide_reduced: 'true', // memos reduced to nothing (รายการลดยอด MEMO) leave this page
          date_from: range?.[0] ? range[0].format('YYYY-MM-DD') : undefined,
          date_to:   range?.[1] ? range[1].format('YYYY-MM-DD') : undefined,
        },
      })
      // backend returns { success, data: { data: [...], total, page, ... } }
      const raw = Array.isArray(res.data)
        ? res.data
        : res.data?.data?.data ?? res.data?.data ?? []
      const list = Array.isArray(raw) ? raw : []
      setData(list.map(mapMemo))
      setCanFlag(!!res.data?.can_flag)
    } catch (err: any) {
      message.error(
        err?.response?.data?.message ||
        err?.response?.data?.error ||
        err?.message ||
        'โหลดข้อมูลใบบันทึกขอซื้อ (Memo) ไม่สำเร็จ'
      )
    } finally {
      setLoading(false)
    }
  }

  const handleDelete = async (id: string) => {
    try {
      await axios.delete(`${BASE_URL}/memo/${id}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      })
      message.success('ลบใบบันทึกขอซื้อ (Memo) สำเร็จ')
      fetchData()
    } catch (err: any) {
      message.error(
        err?.response?.data?.message ||
        err?.response?.data?.error ||
        err?.message ||
        'ลบใบบันทึกขอซื้อ (Memo) ไม่สำเร็จ'
      )
    }
  }

  // Red flag = "important". Shared by all users; updated optimistically and rolled back if the call fails.
  const toggleFlag = async (record: Memo) => {
    const next = !(record as any).isFlagged
    const apply = (v: boolean) =>
      setData((prev) => prev.map((m) => (m.id === record.id ? ({ ...m, isFlagged: v } as Memo) : m)))
    apply(next)
    try {
      await axios.patch(`${BASE_URL}/memo/${record.id}/flag`, { is_flagged: next }, {
        headers: { Authorization: `Bearer ${accessToken}` },
      })
    } catch (err: any) {
      apply(!next)
      message.error(err?.response?.data?.message || err?.response?.data?.error || 'บันทึกธงไม่สำเร็จ')
    }
  }

  const handleReset = () => {
    setSearch('')
    setStatus(undefined)
    setRange(null)
  }

  useEffect(() => {
    fetchData()
  }, [search, status, range])

  const columns = [
    {
      title: 'Memo No.',
      dataIndex: 'memoNo',
      key: 'memoNo',
      width: memoNoColWidth,
      onHeaderCell: () => ({
        width: memoNoColWidth,
        onResize: handleMemoNoColResize,
      }),
      render: (memoNo: string, record: Memo) => (
        <a
          style={{ color: '#2563eb', fontWeight: 600 }}
          onClick={() => navigate(ROUTES.MEMO.DETAIL.replace(':id', record.id))}
        >
          {memoNo}
        </a>
      ),
    },
    {
      title: 'Project',
      key: 'projectName',
      width: projectColWidth,
      ellipsis: true,
      onHeaderCell: () => ({
        width: projectColWidth,
        onResize: handleProjectColResize,
      }),
      // On-screen display convention (per PR/PO/Memo consistency pass): "{code} {name}",
      // a single space, no dash — the dash format is reserved for print pages only.
      render: (_: unknown, record: Memo) => {
        const label = [record.projectCode, record.projectName].filter(Boolean).join(' ')
        return label || <span style={{ color: '#9ca3af' }}>—</span>
      },
    },
    {
      title: 'Job',
      dataIndex: 'jobCode',
      key: 'jobCode',
      width: jobColWidth,
      onHeaderCell: () => ({
        width: jobColWidth,
        onResize: handleJobColResize,
      }),
      render: (val?: string | null) => val || '-',
    },
    {
      title: '(Memo) Remark',
      dataIndex: 'note',
      key: 'note',
      width: remarkColWidth,
      ellipsis: true,
      onHeaderCell: () => ({
        width: remarkColWidth,
        onResize: handleRemarkColResize,
      }),
      render: (val?: string | null) => val || <span style={{ color: '#9ca3af' }}>—</span>,
    },
    {
      title: 'Created Date',
      dataIndex: 'createdAt',
      key: 'createdAt',
      width: createdAtColWidth,
      onHeaderCell: () => ({
        width: createdAtColWidth,
        onResize: handleCreatedAtColResize,
      }),
      render: (val: string) => <DateTimeText value={val} />,
    },
    {
      title: 'Delivery Date',
      dataIndex: 'siteDeliveryDate',
      key: 'siteDeliveryDate',
      width: deliveryDateColWidth,
      onHeaderCell: () => ({
        width: deliveryDateColWidth,
        onResize: handleDeliveryDateColResize,
      }),
      render: (val?: string | null) => formatDate(val) || <span style={{ color: '#9ca3af' }}>—</span>,
    },
    {
      title: 'Edit By',
      dataIndex: 'requestedBy',
      key: 'requestedBy',
      width: requestedByColWidth,
      onHeaderCell: () => ({
        width: requestedByColWidth,
        onResize: handleRequestedByColResize,
      }),
      render: (val?: string) => val || '-',
    },
    {
      title: 'Approve By',
      dataIndex: 'approverName',
      key: 'approverName',
      width: approverColWidth,
      onHeaderCell: () => ({
        width: approverColWidth,
        onResize: handleApproverColResize,
      }),
      render: (val?: string) => val || <span style={{ color: '#9ca3af' }}>—</span>,
    },
    {
      title: 'Approve Date',
      dataIndex: 'approvedAt',
      key: 'approvedAt',
      width: approvedAtColWidth,
      onHeaderCell: () => ({
        width: approvedAtColWidth,
        onResize: handleApprovedAtColResize,
      }),
      render: (val?: string | null) => <DateTimeText value={val} />,
    },
    {
      title: 'จัดการ',
      key: 'actions',
      width: actionsColWidth,
      onHeaderCell: () => ({
        width: actionsColWidth,
        onResize: handleActionsColResize,
      }),
      render: (_: any, record: Memo) => (
        <Space>
          <Tooltip title="ดู">
            <Button
              size="small"
              icon={<EyeOutlined />}
              onClick={() => navigate(ROUTES.MEMO.DETAIL.replace(':id', record.id))}
            />
          </Tooltip>
          {canManage(record) && !['APPROVED', 'CANCELLED'].includes(String(record.status ?? '').toUpperCase()) && (
            <Tooltip title="แก้ไข">
              <Button
                size="small"
                icon={<EditOutlined />}
                onClick={() => navigate(ROUTES.MEMO.EDIT.replace(':id', record.id))}
              />
            </Tooltip>
          )}
          {(record.status === 'PENDING_PO' || record.status === 'pending_po') && (
            <Tooltip title="สร้าง PO">
              <Button
                size="small"
                icon={<FileAddOutlined />}
                onClick={() =>
                  navigate(ROUTES.PO.CREATE, { state: { fromMemoId: record.id, memo: record } })
                }
              />
            </Tooltip>
          )}
          {canManage(record) && (
          <Popconfirm
            title="ยืนยันการลบใบบันทึกขอซื้อ (Memo) นี้?"
            okText="ลบ"
            cancelText="ยกเลิก"
            disabled={record.status === 'PO_CREATED' || record.status === 'po_created'}
            onConfirm={() => handleDelete(record.id)}
          >
            <Tooltip
              title={
                record.status === 'PO_CREATED' || record.status === 'po_created'
                  ? 'สร้าง PO แล้ว ไม่สามารถลบได้'
                  : 'ลบ'
              }
            >
              <Button
                size="small"
                danger
                icon={<DeleteOutlined />}
                disabled={record.status === 'PO_CREATED' || record.status === 'po_created'}
              />
            </Tooltip>
          </Popconfirm>
          )}
        </Space>
      ),
    },
    {
      title: (
        <Tooltip title={flaggedOnly ? 'แสดงทั้งหมด' : 'แสดงเฉพาะธงแดง'}>
          <span
            role="button"
            onClick={() => setFlaggedOnly((v) => !v)}
            style={{ cursor: 'pointer', fontSize: 18, lineHeight: 1 }}
          >
            {flaggedOnly ? <FlagFilled style={{ color: '#dc2626' }} /> : <FlagOutlined style={{ color: '#9ca3af' }} />}
          </span>
        </Tooltip>
      ),
      key: 'flag',
      width: flagColWidth,
      align: 'center' as const,
      onHeaderCell: () => ({
        width: flagColWidth,
        onResize: handleFlagColResize,
      }),
      render: (_: unknown, record: Memo) => (
        <Tooltip title={(record as any).isFlagged ? 'เอาธงออก' : 'ติดธงแดง'}>
          <Button
            type="text"
            size="small"
            aria-label="flag"
            icon={(record as any).isFlagged
              ? <FlagFilled style={{ color: '#dc2626', fontSize: 18 }} />
              : <FlagOutlined style={{ color: '#9ca3af', fontSize: 18 }} />}
            onClick={() => toggleFlag(record)}
          />
        </Tooltip>
      ),
    },
  ].filter((c) => canFlag || c.key !== 'flag') // red flag column: Supply Chain + admin only (server decides via can_flag)

  return (
    <div>
      <PageHeader
        title="ตรวจสอบสถานะ Memo"
        subtitle="ติดตามสถานะใบบันทึกขอซื้อ (Memo) ทั้งหมด"
        breadcrumbs={[{ title: 'หน้าหลัก' }, { title: 'ใบบันทึกขอซื้อ (Memo)' }, { title: 'ตรวจสอบสถานะ' }]}
      />

      <Card style={cardStyle}>
        <Space style={{ marginBottom: 16, width: '100%', flexWrap: 'wrap' }}>
          <Input
            placeholder="ค้นหาเลขที่ Memo / รหัสโครงการ"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onPressEnter={fetchData}
            style={{ width: 220 }}
            allowClear
          />
          <Select
            placeholder="สถานะ"
            value={status}
            onChange={setStatus}
            allowClear
            style={{ width: 180 }}
            options={[
              { value: 'DRAFT',            label: 'ร่าง' },
              { value: 'PENDING_APPROVAL', label: 'รอการอนุมัติ' },
              { value: 'APPROVED',         label: 'อนุมัติแล้ว' },
              { value: 'REJECTED',         label: 'ถูกปฏิเสธ' },
              { value: 'CANCELLED',        label: 'ยกเลิก' },
            ]}
          />
          <DatePicker.RangePicker
            value={range as any}
            onChange={(v) => setRange(v as any)}
            format="DD/MM/YYYY"
          />
          <Button type="primary" icon={<SearchOutlined />} onClick={fetchData}>
            ค้นหา
          </Button>
          <Button icon={<ReloadOutlined />} onClick={handleReset}>
            รีเซต
          </Button>
        </Space>

        <RowTintLegend
          items={[
            { ...ROW_TINT_SWATCH.gray, label: 'อนุมัติแล้ว ยังไม่ถูกนำไปเปิด PR' },
            { ...ROW_TINT_SWATCH.orange, label: 'เปิด PR ไม่ครบทุกรายการ' },
            { ...ROW_TINT_SWATCH.green, label: 'เปิด PR ครบทุกรายการ' },
            { ...ROW_TINT_SWATCH.red, label: 'ถูกปฏิเสธ' },
          ]}
        />

        <TableScrollEnd>
        <ResponsiveTable
          rowKey="id"
          loading={loading}
          columns={columns}
          components={{ header: { cell: ResizableTitle } }}
          dataSource={canFlag && flaggedOnly ? data.filter((m) => (m as any).isFlagged) : data}
          size="small"
          scroll={{ x: 1830 }}
          rowClassName={(record) => getRowClassName(record)}
          pagination={{
            pageSizeOptions: ['10', '20', '50'],
            defaultPageSize: 10,
            showSizeChanger: true,
            showTotal: (total) => `ทั้งหมด ${total} รายการ`,
          }}
          locale={{ emptyText: 'ไม่พบข้อมูลใบบันทึกขอซื้อ (Memo)' }}
        />
        </TableScrollEnd>
      </Card>
    </div>
  )
}

export default MemoListPage