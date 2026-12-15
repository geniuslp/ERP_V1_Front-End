import React, { useEffect, useMemo, useState } from 'react'
import { Table, Button, Space, Select, Segmented, DatePicker, Tag, message } from 'antd'
import { DollarOutlined, ReloadOutlined } from '@ant-design/icons'
import type { ColumnsType } from 'antd/es/table'
import { useNavigate } from 'react-router-dom'
import dayjs, { type Dayjs } from 'dayjs'
import PermissionButton from '@/components/common/PermissionButton'
import { useAppSelector } from '@/store'
import { useProjectOptions } from '@/hooks/useProjectOptions'
import { pettyCashService } from '@/services/pettyCashService'
import { formatMoney } from '@/utils/formatMoney'

// Petty cash tab of the finance payment list: one row per printed cover page (ใบปะหน้า). The last-column
// "จ่ายเงิน" button opens the cover's payment page (FinancePCCoverPaymentPage), where the whole cover is paid
// as one amount.

const { RangePicker } = DatePicker
const num = (v: unknown) => Number(v ?? 0) || 0

type PayFilter = 'UNPAID' | 'PAID' | 'ALL'

interface CoverRow {
  id: number
  printed_at: string
  pc_nos: string[]
  requester_names: string[]
  all_paid: boolean
  data: { projects?: string; project?: string; totalAmount?: number }
}

const PettyCashPayPanel: React.FC = () => {
  const navigate = useNavigate()
  const accessToken = useAppSelector((s) => s.auth.tokens?.accessToken) ?? ''

  const [covers, setCovers] = useState<CoverRow[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [loading, setLoading] = useState(false)
  const [projectFilter, setProjectFilter] = useState<string | undefined>()
  const [payFilter, setPayFilter] = useState<PayFilter>('UNPAID')
  const [dateRange, setDateRange] = useState<[Dayjs, Dayjs] | null>(null)

  const { projects: projectRows } = useProjectOptions({ include_closed: true, include_inactive: true })
  const projectOptions = useMemo(
    () => projectRows.map((p) => ({ value: p.project_code, label: `${p.project_code} ${p.project_name ?? ''}` })),
    [projectRows],
  )

  const fetchData = async () => {
    setLoading(true)
    try {
      const res = await pettyCashService.listCoversForFinance<CoverRow>(accessToken, {
        project_code: projectFilter || undefined,
        date_from: dateRange ? dateRange[0].format('YYYY-MM-DD') : undefined,
        date_to: dateRange ? dateRange[1].format('YYYY-MM-DD') : undefined,
        payment_status: payFilter === 'ALL' ? undefined : payFilter,
        page,
        page_size: pageSize,
      })
      setCovers(res.data)
      setTotal(res.total)
    } catch (err: any) {
      message.error(err?.response?.data?.message || err?.response?.data?.error || err?.message || 'โหลดข้อมูลไม่สำเร็จ')
    } finally {
      setLoading(false)
    }
  }

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { fetchData() }, [page, pageSize, projectFilter, payFilter, dateRange])

  const columns: ColumnsType<CoverRow> = [
    { title: 'No.', key: 'no', width: 60, align: 'center', render: (_v, _r, i) => (page - 1) * pageSize + i + 1 },
    { title: 'พิมพ์เมื่อ', dataIndex: 'printed_at', key: 'printed_at', width: 150, align: 'center', render: (v) => dayjs(v).format('DD/MM/YYYY HH:mm') },
    { title: 'ผู้ขอเบิก', key: 'requester', width: 180, render: (_v, r) => r.requester_names?.join(', ') || '-' },
    { title: 'No Petty Cash', dataIndex: 'pc_nos', key: 'pc_nos', width: 320, render: (v: string[]) => v.join(', ') || '-' },
    { title: 'จำนวนใบ', key: 'count', width: 90, align: 'center', render: (_v, r) => r.pc_nos.length },
    { title: 'สาขา', key: 'branch', width: 110, align: 'center', render: (_v, r) => r.data?.project || '-' },
    { title: 'Project', key: 'project', width: 220, render: (_v, r) => r.data?.projects || '-' },
    { title: 'Amount', key: 'amount', width: 130, align: 'right', render: (_v, r) => formatMoney(num(r.data?.totalAmount)) },
    {
      title: 'จัดการ', key: 'action', width: 130, align: 'center', fixed: 'right',
      render: (_v, r) => (r.all_paid ? (
        <Tag color="success">จ่ายแล้ว</Tag>
      ) : (
        <PermissionButton
          menuCode="MENU_FINANCE_PAYMENTS" action="write"
          size="small" type="primary" icon={<DollarOutlined />}
          onClick={() => navigate(`/finance/payments/cover/${r.id}`)}
        >
          จ่ายเงิน
        </PermissionButton>
      )),
    },
  ]

  return (
    <>
      <Space wrap size={12} style={{ marginBottom: 16 }}>
        <Select
          allowClear showSearch placeholder="ทุกโครงการ" style={{ width: 320 }}
          value={projectFilter} options={projectOptions} optionFilterProp="label"
          onChange={(v) => { setProjectFilter(v); setPage(1) }}
        />
        <Segmented<PayFilter>
          value={payFilter}
          options={[{ label: 'ยังไม่จ่าย', value: 'UNPAID' }, { label: 'จ่ายแล้ว', value: 'PAID' }, { label: 'ทั้งหมด', value: 'ALL' }]}
          onChange={(v) => { setPayFilter(v); setPage(1) }}
        />
        <RangePicker
          format="DD/MM/YYYY" value={dateRange} placeholder={['พิมพ์ตั้งแต่', 'ถึงวันที่']}
          onChange={(v) => { setDateRange(v && v[0] && v[1] ? [v[0], v[1]] : null); setPage(1) }}
        />
        <Button icon={<ReloadOutlined />} onClick={fetchData}>รีเฟรช</Button>
      </Space>

      <Table<CoverRow>
        rowKey="id"
        size="small"
        loading={loading}
        dataSource={covers}
        columns={columns}
        scroll={{ x: 1380 }}
        locale={{ emptyText: 'ไม่พบใบปะหน้า' }}
        pagination={{
          current: page, pageSize, total, showSizeChanger: true,
          onChange: (p, ps) => { setPage(p); setPageSize(ps) },
        }}
      />
    </>
  )
}

export default PettyCashPayPanel
