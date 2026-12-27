import React, { useEffect, useState } from 'react'
import { Card, Table, Input, Select, AutoComplete, Button, Space, message } from 'antd'
import { PlusOutlined, SearchOutlined, ReloadOutlined, EyeOutlined, EditOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { useNavigate } from 'react-router-dom'
import type { ColumnsType } from 'antd/es/table'
import PageHeader from '@/components/common/PageHeader'
import PermissionButton from '@/components/common/PermissionButton'
import { useAppSelector } from '@/store'
import { workOrderService } from '@/services/workOrderService'
import WOStatusBadge from '@/components/workOrder/WOStatusBadge'
import { formatPoNoWithRevision } from '@/utils/poNo'
import WorkOrderPrintTrigger from '@/components/workOrder/WorkOrderPrintTrigger'
import WOEditApprovedButton from '@/components/workOrder/WOEditApprovedButton'
import { formatWOProject, type WOListItem } from '@/types/workOrder'
import { useProjectOptions } from '@/hooks/useProjectOptions'
import { useJobTypes } from '@/hooks/useJobTypeNames'
import { isWorkOrderSystemCode } from '@/constants/jobTypes'
import { formatMoney } from '@/utils/formatMoney'
import ResponsiveTable from '@/components/common/ResponsiveTable'
import TableScrollEnd from '@/components/common/TableScrollEnd'
import { Resizable, type ResizeCallbackData } from 'react-resizable'
import 'react-resizable/css/styles.css'

const MENU_CODE = 'MENU_WO_CREATE'

const cardStyle: React.CSSProperties = {
  borderRadius: 12,
  border: 'none',
  boxShadow: '0 2px 12px rgba(15,45,94,0.08)',
}

const formatDate = (v?: string | null) => (v ? dayjs(v).format('DD/MM/YYYY') : '—')

// Users are shown by user ID, not full name: "pondsnara.s" -> "Pondsnara.S" (same as the Budget Cost popup).
const formatUserId = (v?: string | null) => v?.replace(/(^|\.)([a-z])/g, (_m, dot: string, c: string) => dot + c.toUpperCase()) || '—'

const statusOptions = [
  { value: '', label: 'ทุกสถานะ' },
  { value: 'DRAFT', label: 'แบบร่าง' },
  { value: 'PENDING_APPROVAL', label: 'รออนุมัติ' },
  { value: 'PENDING_REAPPROVAL', label: 'รออนุมัติใหม่' },
  { value: 'APPROVED', label: 'อนุมัติแล้ว' },
  { value: 'REJECTED', label: 'ไม่อนุมัติ' },
  { value: 'CANCELLED', label: 'ยกเลิก' },
]

// Same react-resizable pattern as the other list pages (no shared component exists).
interface ResizableTitleProps extends React.HTMLAttributes<HTMLElement> {
  onResize?: (e: React.SyntheticEvent, data: ResizeCallbackData) => void
  width?: number
}
const ResizableTitle: React.FC<ResizableTitleProps> = ({ onResize, width, ...restProps }) => {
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

const WorkOrderListPage: React.FC = () => {
  const navigate = useNavigate()
  const accessToken = useAppSelector((s) => s.auth.tokens?.accessToken) ?? ''

  const [data, setData] = useState<WOListItem[]>([])
  const [loading, setLoading] = useState(false)
  const [page, setPage] = useState(1)
  const [pageSize] = useState(20)
  const [total, setTotal] = useState(0)

  const [woNo, setWoNo] = useState('')
  const [project, setProject] = useState('')
  const [jobCode, setJobCode] = useState('')
  const [supplier, setSupplier] = useState('')
  const [status, setStatus] = useState('')
  // Closed / inactive projects are listed too: old WOs belong to them. Scope 'related' matches what the list itself shows.
  const { options: projects, loading: projectsLoading } = useProjectOptions({ scope: 'related', include_closed: true, include_inactive: true })
  // The value is "code name" (what GET /work-order?project= matches), so picking and typing go through the same filter.
  const projectOptions = projects.map((p) => ({ value: [p.value, p.name].filter(Boolean).join(' ') }))
  const jobTypes = useJobTypes()
  const jobOptions = [
    { value: '', label: 'ทุก Job' },
    ...jobTypes
      .filter((j) => isWorkOrderSystemCode(j.job_code))
      .map((j) => ({ value: j.job_code, label: `${j.job_code} - ${j.job_name}` })),
  ]

  const fetchList = async (nextPage = page) => {
    setLoading(true)
    try {
      const result = await workOrderService.list(accessToken, {
        wo_no: woNo || undefined,
        project: project || undefined,
        job_code: jobCode || undefined,
        supplier: supplier || undefined,
        status: status || undefined,
        page: nextPage,
        page_size: pageSize,
      })
      setData(result.items)
      setTotal(result.total)
      setPage(nextPage)
    } catch (err: any) {
      message.error(err?.response?.data?.message || err?.message || 'โหลดข้อมูลไม่สำเร็จ')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { fetchList(1) }, [])

  const handleReset = () => {
    setWoNo('')
    setProject('')
    setJobCode('')
    setSupplier('')
    setStatus('')
    // The state above is not applied yet here, so request the unfiltered list directly.
    setLoading(true)
    workOrderService.list(accessToken, { page: 1, page_size: pageSize })
      .then((r) => { setData(r.items); setTotal(r.total); setPage(1) })
      .catch((err) => message.error(err?.response?.data?.message || err?.message || 'โหลดข้อมูลไม่สำเร็จ'))
      .finally(() => setLoading(false))
  }

  const columns: ColumnsType<WOListItem> = [
    {
      title: 'เลขที่ WO',
      dataIndex: 'wo_no',
      key: 'wo_no',
      width: 150,
      render: (v: string, r) => (
        <a style={{ color: '#2563eb', fontWeight: 600 }} onClick={() => navigate(`/work-order/${r.id}`)}>
          {formatPoNoWithRevision(v, r.revision_round)}
        </a>
      ),
    },
    { title: 'โครงการ', key: 'project', width: 180, render: (_: unknown, r) => formatWOProject(r) || '—' },
    { title: 'Job', key: 'job', width: 60, render: (_: unknown, r) => r.work_system?.join(', ') || '—' },
    { title: 'ผู้รับเหมา', dataIndex: 'supplier_name', key: 'supplier_name', width: 170, render: (v?: string) => v || '—' },
    {
      title: 'มูลค่า (Ex. VAT)',
      dataIndex: 'contract_amount',
      key: 'contract_amount',
      width: 120,
      align: 'right',
      render: (v: number) => formatMoney(v),
    },
    { title: 'ระยะเวลา (วัน)', dataIndex: 'duration_days', key: 'duration_days', width: 80, align: 'right', render: (v?: number) => v || '—' },
    { title: 'Edit Date', dataIndex: 'updated_at', key: 'updated_at', width: 95, render: formatDate },
    { title: 'Created By', dataIndex: 'created_by_name', key: 'created_by_name', width: 110, render: formatUserId },
    { title: 'App Date', dataIndex: 'approved_at', key: 'approved_at', width: 95, render: formatDate },
    { title: 'Approved By', dataIndex: 'approved_by_username', key: 'approved_by_username', width: 110, render: formatUserId },
    {
      title: 'Status',
      dataIndex: 'status',
      key: 'status',
      width: 110,
      render: (s: WOListItem['status']) => <WOStatusBadge status={s} />,
    },
    {
      title: '',
      key: 'action',
      width: 112,
      fixed: 'right', // the buttons stay on screen without scrolling
      render: (_: unknown, r: WOListItem) => (
        <Space size={4}>
          <Button size="small" icon={<EyeOutlined />} title="ดู" onClick={() => navigate(`/work-order/${r.id}`)} />
          {['DRAFT', 'REJECTED', 'PENDING_APPROVAL'].includes(r.status) && (
            <Button size="small" icon={<EditOutlined />} title="แก้ไข" onClick={() => navigate(`/work-order/${r.id}/edit`)} />
          )}
          {(r.status === 'APPROVED' || r.status === 'PENDING_REAPPROVAL') && (
            <WOEditApprovedButton woId={r.id} woNo={r.wo_no} size="small" iconOnly />
          )}
          <WorkOrderPrintTrigger id={r.id} buttonProps={{ size: 'small', title: 'พิมพ์' }} label="" />
        </Space>
      ),
    },
  ]

  // Every column can be dragged wider / narrower; the dragged width replaces the default above.
  const [widths, setWidths] = useState<Record<string, number>>({})
  const sizedColumns = columns.map((c) => {
    const key = String(c.key)
    const width = widths[key] ?? (c.width as number)
    // The pinned button column is not resizable: the resize header would override its sticky position.
    if (key === 'action') return { ...c, width }
    return {
      ...c,
      width,
      onHeaderCell: () => ({
        width,
        onResize: (_e: React.SyntheticEvent, d: ResizeCallbackData) => setWidths((w) => ({ ...w, [key]: d.size.width })),
      }),
    }
  })

  return (
    <div>
      <PageHeader
        title="หนังสือสั่งจ้าง (Work Order)"
        subtitle="รายการหนังสือสั่งจ้างทั้งหมด"
        breadcrumbs={[{ title: 'Home' }, { title: 'Work Order' }, { title: 'รายการ' }]}
        extra={
          <PermissionButton
            menuCode={MENU_CODE}
            action="write"
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => navigate('/work-order/create')}
            style={{ background: 'linear-gradient(135deg, #2563eb, #1d4ed8)', border: 'none', boxShadow: '0 4px 16px rgba(37,99,235,0.4)' }}
          >
            สร้างใหม่
          </PermissionButton>
        }
      />

      <Card style={cardStyle}>
        <Space style={{ marginBottom: 16, flexWrap: 'wrap' }}>
          <Input
            placeholder="เลขที่ WO"
            value={woNo}
            onChange={(e) => setWoNo(e.target.value)}
            onPressEnter={() => fetchList(1)}
            style={{ width: 160 }}
            allowClear
          />
          <AutoComplete
            value={project}
            onChange={(v) => setProject(v ?? '')}
            options={projectOptions}
            filterOption={(input, option) => String(option?.value ?? '').toLowerCase().includes(input.trim().toLowerCase())}
            defaultActiveFirstOption={false}
            popupMatchSelectWidth={420}
            notFoundContent={projectsLoading ? 'กำลังโหลด…' : null}
            style={{ width: 260 }}
            allowClear
          >
            <Input placeholder="โครงการ (เลือกหรือพิมพ์)" onPressEnter={() => fetchList(1)} />
          </AutoComplete>
          <Select
            value={jobCode}
            onChange={setJobCode}
            style={{ width: 200 }}
            options={jobOptions}
          />
          <Input
            placeholder="ผู้รับเหมา"
            value={supplier}
            onChange={(e) => setSupplier(e.target.value)}
            onPressEnter={() => fetchList(1)}
            style={{ width: 160 }}
            allowClear
          />
          <Select
            value={status}
            onChange={setStatus}
            style={{ width: 160 }}
            options={statusOptions}
          />
          <Button type="primary" icon={<SearchOutlined />} onClick={() => fetchList(1)}>ค้นหา</Button>
          <Button icon={<ReloadOutlined />} onClick={handleReset}>ล้างตัวกรอง</Button>
        </Space>

        <TableScrollEnd>
          <ResponsiveTable
            rowKey="id"
            loading={loading}
            columns={sizedColumns}
          size="small"
            components={{ header: { cell: ResizableTitle } }}
            scroll={{ x: sizedColumns.reduce((sum, c) => sum + c.width, 0) }}
            dataSource={data}
            pagination={{
              current: page,
              pageSize,
              total,
              showSizeChanger: false,
              onChange: (p) => fetchList(p),
            }}
            locale={{ emptyText: 'ไม่พบรายการ' }}
          />
        </TableScrollEnd>
      </Card>
    </div>
  )
}

export default WorkOrderListPage
