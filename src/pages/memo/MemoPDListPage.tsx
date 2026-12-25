import TableScrollEnd from '@/components/common/TableScrollEnd'
import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, Card, DatePicker, Input, Popconfirm, Select, Space, Tag, Tooltip, message } from 'antd'
import { DeleteOutlined, EditOutlined, EyeOutlined, ReloadOutlined, SearchOutlined, PrinterOutlined } from '@ant-design/icons'
import axios from 'axios'
import dayjs from 'dayjs'
import { Resizable, type ResizeCallbackData } from 'react-resizable'
import 'react-resizable/css/styles.css'
import PageHeader from '@/components/common/PageHeader'
import DateTimeText from '@/components/common/DateTimeText'
import ResponsiveTable from '@/components/common/ResponsiveTable'
import RowTintLegend from '@/components/common/RowTintLegend'
import { ROW_TINT_CLASS, ROW_TINT_SWATCH } from '@/constants/rowTint'
import { useAppSelector } from '@/store'
import MemoPDSummaryModal from './MemoPDSummaryModal'
import { WORK_GROUPS } from './MemoPDItemsTab'

// Memo > 2. ตรวจสอบสถานะ > 2.2 (Production) — menu MENU_MEMO_PD_LIST, API GET/DELETE /memo-pd (+ GET/PUT /memo-pd/:id).
// Modelled on MemoListPage (same filters, resizable columns, scroll, pagination). First column = จัดการ (ดู / แก้ไข / ลบ), then No.
// Edit and delete are for the creator's own DRAFT only (the server enforces it too). Approve By / Approve Date will be added
// together with the approval flow (not wired yet).

const BASE_URL = (import.meta as any).env?.VITE_API_URL
const cardStyle: React.CSSProperties = { borderRadius: 12, border: 'none', boxShadow: '0 2px 12px rgba(15,45,94,0.08)' }

interface Row {
  id: number
  memo_pd_no: string
  project_code: string
  project_name: string | null
  job_code: string | null
  requested_by_name: string | null
  approver_name: string | null
  status: string
  progress?: 'APPROVED' | 'RECEIVED' | 'DONE'
  created_at: string
  approved_at: string | null
  remark: string | null
  can_edit: boolean
  can_edit_items: boolean
  can_edit_bom: boolean
  rejected_items: number
  can_delete: boolean
}

const STATUS_LABEL: Record<string, { text: string; color: string }> = {
  DRAFT: { text: 'ร่าง', color: 'default' },
  PENDING_DETAIL: { text: 'รอ Section Head กรอก', color: 'purple' },
  PENDING_APPROVAL: { text: 'รออนุมัติ', color: 'orange' },
  APPROVED: { text: 'อนุมัติแล้ว', color: 'green' },
  REJECTED: { text: 'ถูกปฏิเสธ', color: 'red' },
  CANCELLED: { text: 'ยกเลิก', color: 'default' },
}

// Row tint (status page only): draft / cancelled plain, waiting approval gray, approved blue, goods received by IC
// orange, everything recorded green, rejected red. `progress` comes from GET /memo-pd for APPROVED rows.
const PROGRESS_TINT = { APPROVED: ROW_TINT_CLASS.blue, RECEIVED: ROW_TINT_CLASS.orange, DONE: ROW_TINT_CLASS.green }
const rowTint = (r: Row): string => {
  if (r.status === 'PENDING_DETAIL') return ROW_TINT_CLASS.purple
  if (r.status === 'PENDING_APPROVAL') return ROW_TINT_CLASS.gray
  if (r.status === 'REJECTED') return ROW_TINT_CLASS.red
  if (r.status === 'APPROVED') return PROGRESS_TINT[r.progress ?? 'APPROVED']
  return ''
}

// Same react-resizable pattern as MemoListPage.tsx (no shared component exists).
interface ResizableTitleProps extends React.HTMLAttributes<HTMLElement> {
  onResize?: (e: React.SyntheticEvent, data: ResizeCallbackData) => void
  width?: number
}
const ResizableTitle: React.FC<ResizableTitleProps> = (props) => {
  const { onResize, width, ...restProps } = props
  if (!width || !onResize) return <th {...restProps} />
  return (
    <Resizable
      width={width}
      height={0}
      minConstraints={[60, 0]}
      handle={
        <span
          className="react-resizable-handle"
          onClick={(e) => e.stopPropagation()}
          style={{ position: 'absolute', right: -5, bottom: 0, top: 0, width: 10, cursor: 'col-resize', zIndex: 1 }}
        />
      }
      onResize={onResize}
      draggableOpts={{ enableUserSelectHack: false }}
    >
      <th {...restProps} style={{ ...restProps.style, position: 'relative' }} />
    </Resizable>
  )
}

const DEFAULT_WIDTHS = { actions: 120, no: 160, project: 260, job: 80, remark: 200, created: 120, by: 140, approver: 140, approvedAt: 130, status: 180 }
type WidthKey = keyof typeof DEFAULT_WIDTHS

const MemoPDListPage: React.FC<{ approval?: boolean }> = ({ approval }) => {
  const navigate = useNavigate()
  const accessToken = useAppSelector((s) => s.auth.tokens?.accessToken)
  const headers = useMemo(() => ({ Authorization: `Bearer ${accessToken}` }), [accessToken])
  const [rows, setRows] = useState<Row[]>([])
  const [loading, setLoading] = useState(false)
  const [summaryOpen, setSummaryOpen] = useState(false)
  const [search, setSearch] = useState('')
  // 3.2 (approval): only documents assigned to me, defaulting to the ones still waiting
  const [status, setStatus] = useState<string | undefined>(approval ? 'PENDING_APPROVAL' : undefined)
  const [range, setRange] = useState<[dayjs.Dayjs | null, dayjs.Dayjs | null] | null>(null)
  const [widths, setWidths] = useState(DEFAULT_WIDTHS)

  const fetchData = useCallback(async () => {
    if (!accessToken) return
    setLoading(true)
    try {
      const res = await axios.get(`${BASE_URL}/memo-pd${approval ? '/approval' : ''}`, {
        headers,
        params: {
          limit: 200,
          search: search || undefined,
          status: status || undefined,
          date_from: range?.[0] ? range[0].format('YYYY-MM-DD') : undefined,
          date_to: range?.[1] ? range[1].format('YYYY-MM-DD') : undefined,
        },
      })
      setRows(res.data?.data ?? [])
    } catch (err: any) {
      message.error(err?.response?.data?.error || err?.response?.data?.message || 'โหลดข้อมูล Memo PD ไม่สำเร็จ')
    } finally {
      setLoading(false)
    }
  }, [accessToken, headers, search, status, range])

  useEffect(() => { fetchData() }, [fetchData])

  const handleDelete = async (id: number) => {
    try {
      await axios.delete(`${BASE_URL}/memo-pd/${id}`, { headers })
      message.success('ลบใบบันทึก Memo PD สำเร็จ')
      fetchData()
    } catch (err: any) {
      message.error(err?.response?.data?.error || err?.response?.data?.message || 'ลบไม่สำเร็จ')
    }
  }

  const handleReset = () => { setSearch(''); setStatus(approval ? 'PENDING_APPROVAL' : undefined); setRange(null) }
  const openUrl = (id: number) => (approval ? `/memo-pd/${id}?for_approval=true` : `/memo-pd/${id}`)

  // one resizable column = width + header resize handler
  const rz = (key: WidthKey) => ({
    width: widths[key],
    onHeaderCell: () => ({
      width: widths[key],
      onResize: (_e: React.SyntheticEvent, d: ResizeCallbackData) => setWidths((w) => ({ ...w, [key]: d.size.width })),
    }),
  })
  const dash = <span style={{ color: '#9ca3af' }}>—</span>

  const columns = [
    {
      title: 'จัดการ', key: 'actions', fixed: 'left' as const, ...rz('actions'),
      render: (_: unknown, r: Row) => (
        <Space>
          <Tooltip title="ดู"><Button size="small" icon={<EyeOutlined />} onClick={() => navigate(openUrl(r.id))} /></Tooltip>
          {!approval && (r.can_edit || r.can_edit_items || r.can_edit_bom) && <Tooltip title="แก้ไข"><Button size="small" icon={<EditOutlined />} onClick={() => navigate(`/memo-pd/${r.id}/edit`)} /></Tooltip>}
          {!approval && r.can_delete && (
            <Popconfirm title="ยืนยันการลบใบบันทึก Memo PD นี้?" okText="ลบ" cancelText="ยกเลิก" onConfirm={() => handleDelete(r.id)}>
              <Tooltip title="ลบ"><Button size="small" danger icon={<DeleteOutlined />} /></Tooltip>
            </Popconfirm>
          )}
        </Space>
      ),
    },
    {
      title: 'Memo PD No.', dataIndex: 'memo_pd_no', key: 'memo_pd_no', ...rz('no'),
      render: (v: string, r: Row) => <a style={{ color: '#2563eb', fontWeight: 600 }} onClick={() => navigate(openUrl(r.id))}>{v}</a>,
    },
    {
      title: 'Project', key: 'project', ellipsis: true, ...rz('project'),
      // on-screen convention: "{code} {name}", single space
      render: (_: unknown, r: Row) => [r.project_code, r.project_name].filter(Boolean).join(' ') || dash,
    },
    { title: 'Job', dataIndex: 'job_code', key: 'job_code', ...rz('job'), render: (v: string | null) => v || '-' },
    { title: '(Memo PD) Remark', dataIndex: 'remark', key: 'remark', ellipsis: true, ...rz('remark'), render: (v: string | null) => v || dash },
    { title: 'Created Date', dataIndex: 'created_at', key: 'created_at', ...rz('created'), render: (v: string) => <DateTimeText value={v} /> },
    { title: 'Create By', dataIndex: 'requested_by_name', key: 'requested_by_name', ...rz('by'), render: (v: string | null) => v || '-' },
    { title: 'Approve By', dataIndex: 'approver_name', key: 'approver_name', ...rz('approver'), render: (v: string | null) => v || dash },
    { title: 'Approve Date', dataIndex: 'approved_at', key: 'approved_at', ...rz('approvedAt'), render: (v: string | null) => <DateTimeText value={v} /> },
    {
      title: 'สถานะ', dataIndex: 'status', key: 'status', ...rz('status'),
      render: (v: string, r: Row) => {
        const s = STATUS_LABEL[v] ?? { text: v, color: 'default' }
        return <Space direction="vertical" size={2}><Tag color={s.color}>{s.text}</Tag>{r.rejected_items > 0 && <Tag color="red">ถูก Reject {r.rejected_items} รายการ</Tag>}</Space>
      },
    },
  ]

  return (
    <div>
      <PageHeader
        title={approval ? 'อนุมัติใบบันทึก Memo PD' : 'ตรวจสอบสถานะ Memo PD'}
        subtitle={approval ? 'ใบบันทึกขอซื้อ (Memo PD) ที่รอคุณอนุมัติ' : 'ติดตามสถานะใบบันทึกขอซื้อ (Memo PD) ทั้งหมด'}
        breadcrumbs={[{ title: 'หน้าหลัก' }, { title: 'ใบบันทึกขอซื้อ (Memo)' }, { title: approval ? 'อนุมัติใบบันทึก (Production)' : 'ตรวจสอบสถานะ (Production)' }]}
      />
      <Card style={cardStyle}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 16 }}>
        <Space style={{ flexWrap: 'wrap' }}>
          <Input
            placeholder="ค้นหาเลขที่ Memo PD / รหัสโครงการ" value={search} onChange={(e) => setSearch(e.target.value)}
            onPressEnter={fetchData} style={{ width: 240 }} allowClear
          />
          <Select
            placeholder="สถานะ" value={status} onChange={setStatus} allowClear style={{ width: 180 }}
            options={Object.entries(STATUS_LABEL).map(([value, s]) => ({ value, label: s.text }))}
          />
          <DatePicker.RangePicker value={range as any} onChange={(v) => setRange(v as any)} format="DD/MM/YYYY" />
          <Button type="primary" icon={<SearchOutlined />} onClick={fetchData}>ค้นหา</Button>
          <Button icon={<ReloadOutlined />} onClick={handleReset}>รีเซต</Button>
        </Space>
        {!approval && <Button icon={<PrinterOutlined />} style={{ marginLeft: 'auto' }} onClick={() => setSummaryOpen(true)}>ใบตรวจ Scrap (Step 3)</Button>}
        </div>

        {!approval && (
          <RowTintLegend
            items={[
              { color: '#ffffff', borderColor: '#d9d9d9', label: 'ร่าง' },
              { ...ROW_TINT_SWATCH.purple, label: 'ผู้จัดการส่งแล้ว รอ Section Head กรอก' },
              { ...ROW_TINT_SWATCH.gray, label: 'รออนุมัติ' },
              { ...ROW_TINT_SWATCH.blue, label: 'อนุมัติแล้ว' },
              { ...ROW_TINT_SWATCH.orange, label: 'IC รับของครบแล้ว' },
              { ...ROW_TINT_SWATCH.green, label: 'เสร็จทั้งหมด' },
              { ...ROW_TINT_SWATCH.red, label: 'ถูกปฏิเสธ' },
            ]}
          />
        )}

        <TableScrollEnd>
          <ResponsiveTable
            rowKey="id"
            loading={loading}
            columns={columns}
            components={{ header: { cell: ResizableTitle } }}
            dataSource={rows}
            rowClassName={(r: Row) => (approval ? '' : rowTint(r))}
            size="small"
            scroll={{ x: 1530 }}
            pagination={{ pageSizeOptions: ['10', '20', '50'], defaultPageSize: 10, showSizeChanger: true, showTotal: (total: number) => `ทั้งหมด ${total} รายการ` }}
            locale={{ emptyText: 'ไม่พบข้อมูลใบบันทึกขอซื้อ (Memo PD)' }}
          />
        </TableScrollEnd>
      </Card>
      {!approval && <MemoPDSummaryModal open={summaryOpen} onClose={() => setSummaryOpen(false)} />}
    </div>
  )
}

// Memo > Product Status (menu MENU_MEMO_PD_STATUS, GET /memo-pd/product-status): production progress per Memo PD.
interface StatusRow {
  id: number
  memo_pd_no: string
  project_code: string
  project_name: string | null
  job_ref: string | null
  requester: string | null
  dept_codes: string[]
  created_date: string
  start_date: string | null
  due_date: string | null
  finished_date: string | null
  remark: string | null
}

const STATUS_WIDTHS = { project: 160, jobNo: 140, requester: 170, dept: 200, created: 130, start: 120, due: 120, finished: 120, days: 110, rev: 100, remark: 240 }

export const ProductStatusPage: React.FC = () => {
  const accessToken = useAppSelector((s) => s.auth.tokens?.accessToken)
  const [rows, setRows] = useState<StatusRow[]>([])
  const [loading, setLoading] = useState(false)
  const [search, setSearch] = useState('')
  const [widths, setWidths] = useState(STATUS_WIDTHS)

  const fetchData = useCallback(async () => {
    if (!accessToken) return
    setLoading(true)
    try {
      const res = await axios.get(`${BASE_URL}/memo-pd/product-status`, { headers: { Authorization: `Bearer ${accessToken}` } })
      setRows(res.data?.data ?? [])
    } catch (err: any) {
      message.error(err?.response?.data?.error || err?.response?.data?.message || 'โหลดข้อมูล Product Status ไม่สำเร็จ')
    } finally {
      setLoading(false)
    }
  }, [accessToken])

  useEffect(() => { fetchData() }, [fetchData])

  const q = search.trim().toLowerCase()
  const shown = q
    ? rows.filter((r) => [r.project_code, r.project_name, r.job_ref, r.requester, r.memo_pd_no, r.remark].join(' ').toLowerCase().includes(q))
    : rows

  const rz = (key: keyof typeof STATUS_WIDTHS) => ({
    width: widths[key],
    onHeaderCell: () => ({
      width: widths[key],
      onResize: (_e: React.SyntheticEvent, d: ResizeCallbackData) => setWidths((w) => ({ ...w, [key]: d.size.width })),
    }),
  })
  const text = (v: string | null) => v || <span style={{ color: '#9ca3af' }}>—</span>
  const date = (v: string | null) => (v ? dayjs(v).format('DD/MM/YYYY') : text(null))

  const columns = [
    { title: 'รหัสโครงการ', dataIndex: 'project_code', key: 'project_code', ...rz('project') },
    { title: 'Job No', dataIndex: 'job_ref', key: 'job_ref', ...rz('jobNo'), render: text },
    { title: 'ผู้ขอผลิต', dataIndex: 'requester', key: 'requester', ...rz('requester'), render: text },
    {
      title: 'แผนก', dataIndex: 'dept_codes', key: 'dept_codes', ...rz('dept'),
      render: (v: string[]) => text(v.map((c) => WORK_GROUPS.find((w) => w.value === c)?.label ?? c).join(', ')),
    },
    { title: 'วันที่สร้างเอกสาร', dataIndex: 'created_date', key: 'created_date', ...rz('created'), render: date },
    { title: 'วันที่เริ่ม', dataIndex: 'start_date', key: 'start_date', ...rz('start'), render: date },
    { title: 'กำหนดเสร็จ', dataIndex: 'due_date', key: 'due_date', ...rz('due'), render: date },
    { title: 'วันที่เสร็จ', dataIndex: 'finished_date', key: 'finished_date', ...rz('finished'), render: date },
    {
      title: 'จำนวนวัน', key: 'days', align: 'right' as const, ...rz('days'),
      render: (_: unknown, r: StatusRow) => (r.start_date && r.finished_date ? dayjs(r.finished_date).diff(dayjs(r.start_date), 'day') : text(null)),
    },
    // revision number: not decided yet (waiting on whether Memo PD edits get a #R number)
    { title: 'MemoRev', key: 'rev', ...rz('rev'), render: () => text(null) },
    { title: 'หมายเหตุ', dataIndex: 'remark', key: 'remark', ellipsis: true, ...rz('remark'), render: text },
  ]

  return (
    <div>
      <PageHeader title="Product Status" subtitle="สถานะงานผลิตตามใบบันทึกขอซื้อ (Memo PD)"
        breadcrumbs={[{ title: 'หน้าหลัก' }, { title: 'ใบบันทึกขอซื้อ (Memo)' }, { title: 'Product Status' }]} />
      <Card style={cardStyle}>
        <Space style={{ flexWrap: 'wrap', marginBottom: 16 }}>
          <Input allowClear prefix={<SearchOutlined />} placeholder="ค้นหารหัสโครงการ / Job No / ผู้ขอผลิต" value={search}
            onChange={(e) => setSearch(e.target.value)} style={{ width: 320 }} />
          <Button icon={<ReloadOutlined />} onClick={fetchData}>โหลดใหม่</Button>
        </Space>
        <TableScrollEnd>
          <ResponsiveTable
            rowKey="id"
            loading={loading}
            columns={columns}
            components={{ header: { cell: ResizableTitle } }}
            dataSource={shown}
            size="small"
            scroll={{ x: 1600 }}
            pagination={{ pageSizeOptions: ['10', '20', '50'], defaultPageSize: 20, showSizeChanger: true, showTotal: (total: number) => `ทั้งหมด ${total} รายการ` }}
            locale={{ emptyText: 'ไม่พบข้อมูล' }}
          />
        </TableScrollEnd>
      </Card>
    </div>
  )
}

export default MemoPDListPage
