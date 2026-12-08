import React, { useEffect, useState } from 'react'
import { Card, Table, Space, Select, Empty, Modal, Input, message } from 'antd'
import { InboxOutlined, SwapOutlined } from '@ant-design/icons'
import { useNavigate, useSearchParams } from 'react-router-dom'
import axios from 'axios'
import PageHeader from '@/components/common/PageHeader'
import OptionCard from '@/components/common/OptionCard'
import { useAppSelector } from '@/store'
import { formatApproverOption } from '@/utils/formatApproverOption'
import { icService } from '@/services/icService'
import { canPickICPreparer } from '@/utils/icPreparer'
import ResponsiveTable from '@/components/common/ResponsiveTable'

const BASE_URL = (import.meta as any).env?.VITE_API_URL

const cardStyle: React.CSSProperties = {
  borderRadius: 12,
  border: 'none',
  boxShadow: '0 2px 12px rgba(15,45,94,0.08)',
}

// Thai subtitle under each action button's English label.
const CAPTION_STYLE: React.CSSProperties = {
  fontSize: 12,
  opacity: 0.8,
  fontFamily: "'IBM Plex Sans Thai', sans-serif",
}

interface ICProject {
  id: number
  project_code: string
  project_name: string
  customer_name?: string | null
}

const ICProjectListPage: React.FC = () => {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const accessToken = useAppSelector((s) => s.auth.tokens?.accessToken)
  const currentUser = useAppSelector((s) => s.auth.user) as any
  const authHeader = { Authorization: `Bearer ${accessToken}` }

  const [data, setData] = useState<ICProject[]>([])
  const [loading, setLoading] = useState(false)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [total, setTotal] = useState(0)
  const [selected, setSelected] = useState<ICProject | null>(null)

  const [projectOptions, setProjectOptions] = useState<{ value: string; label: string }[]>([])
  const [projectCode, setProjectCode] = useState<string | undefined>(undefined)
  // ผู้จัดทำ is locked to the logged-in user, except for the users in canPickICPreparer (they pick from the list).
  const canPick = canPickICPreparer(currentUser?.username)
  const ownId: string | undefined = currentUser?.id != null ? String(currentUser.id) : undefined
  const [pickedBy, setPickedBy] = useState<string | undefined>(undefined)
  const [userOptions, setUserOptions] = useState<{ value: string; label: string; username?: string; name?: string }[]>([])
  const preparedBy: string | undefined = canPick ? pickedBy ?? ownId : ownId
  const preparedByLabel = formatApproverOption(currentUser?.username, currentUser?.id)

  // Options for the "ผู้จัดทำ" Select (only loaded for a user who may pick): GET /ic/preparers.
  useEffect(() => {
    if (!canPick) return
    const load = async () => {
      try {
        const list = await icService.getPreparers(accessToken ?? '')
        setUserOptions(
          list.map((u) => ({
            value: String(u.id),
            label: formatApproverOption(u.username, u.id),
            username: u.username,
            name: u.full_name,
          }))
        )
      } catch {
        message.error('โหลดรายชื่อผู้จัดทำไม่สำเร็จ')
      }
    }
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canPick])

  // Options for the "ชื่อโครงการ" Select: all projects.
  useEffect(() => {
    const load = async () => {
      try {
        const res = await axios.get(`${BASE_URL}/ic/projects`, {
          headers: authHeader,
          params: { page: 1, page_size: 1000 },
        })
        const payload = res.data?.data ?? res.data
        const rows = Array.isArray(payload) ? payload : payload?.data ?? []
        setProjectOptions(
          (Array.isArray(rows) ? rows : []).map((p: ICProject) => ({
            value: p.project_code,
            label: `${p.project_code} - ${p.project_name}`,
          }))
        )
      } catch {
        message.error('โหลดรายชื่อโครงการไม่สำเร็จ')
      }
    }
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const fetchData = async () => {
    if (!projectCode) {
      setData([])
      setTotal(0)
      return
    }
    setLoading(true)
    try {
      const res = await axios.get(`${BASE_URL}/ic/projects`, {
        headers: authHeader,
        params: { search: projectCode, page: 1, page_size: 50 },
      })
      const payload = res.data?.data ?? res.data
      const rows = Array.isArray(payload) ? payload : payload?.data ?? []
      const exact = (Array.isArray(rows) ? rows : []).filter((r: ICProject) => r.project_code === projectCode)
      setData(exact)
      setTotal(exact.length)
    } catch (err: any) {
      message.error(err?.response?.data?.message || err?.message || 'โหลดข้อมูลไม่สำเร็จ')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    setPage(1)
    fetchData()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectCode])

  const columns = [
    {
      title: 'ลำดับ',
      key: 'index',
      width: 70,
      render: (_: unknown, __: ICProject, index: number) => (page - 1) * pageSize + index + 1,
    },
    {
      title: 'Project Code',
      dataIndex: 'project_code',
      key: 'project_code',
      render: (code: string) => <span style={{ color: '#2563eb', fontWeight: 600 }}>{code}</span>,
    },
    {
      title: 'Project Name',
      dataIndex: 'project_name',
      key: 'project_name',
    },
    {
      title: 'Customer',
      dataIndex: 'customer_name',
      key: 'customer_name',
      render: (value: string | null | undefined) => value || '-',
    },
  ]

  // Return target (see utils/icNavigation.ts): ?project=<code>[&open=1][&prepared_by=<id>].
  // Pre-selects the project once the options are loaded, then reopens the tile modal after the
  // table has loaded that project. `open` is stripped from the URL so a refresh doesn't reopen it.
  const [pendingOpen, setPendingOpen] = useState<string | null>(null)

  useEffect(() => {
    const code = searchParams.get('project')
    if (!code || projectOptions.length === 0) return
    if (!projectOptions.some((o) => o.value === code)) return // unknown code: ignore silently
    setProjectCode(code)
    const pb = searchParams.get('prepared_by')
    if (pb && canPick) setPickedBy(pb)
    if (searchParams.get('open') === '1') {
      setPendingOpen(code)
      const next = new URLSearchParams(searchParams)
      next.delete('open')
      setSearchParams(next, { replace: true })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, projectOptions])

  useEffect(() => {
    if (!pendingOpen || loading) return
    const row = data.find((r) => r.project_code === pendingOpen)
    if (row) {
      setSelected(row)
      setPendingOpen(null)
    }
  }, [pendingOpen, data, loading])

  const goTo = (path: string) => {
    setSelected(null)
    navigate(preparedBy ? `${path}?prepared_by=${encodeURIComponent(preparedBy)}` : path)
  }

  return (
    <div>
      <PageHeader
        title="ข้อมูลโครงการสำหรับ IC"
        subtitle="เลือกโครงการเพื่อดำเนินการ PO Receive / PO Return"
        breadcrumbs={[{ title: 'หน้าหลัก' }, { title: 'Inventory Control' }, { title: 'ข้อมูลโครงการ' }]}
      />
      <Card style={cardStyle}>
        <Space direction="vertical" size={12} style={{ width: '100%', marginBottom: 16 }}>
          <div>
            <div style={{ marginBottom: 4, fontWeight: 500 }}>
              <span style={{ color: '#dc2626' }}>* </span>ชื่อโครงการ
            </div>
            <Select
              showSearch
              allowClear
              placeholder="เลือกโครงการ"
              options={projectOptions}
              value={projectCode}
              onChange={setProjectCode}
              filterOption={(input, option) => String(option?.label ?? '').toLowerCase().includes(input.toLowerCase())}
              style={{ width: '100%', maxWidth: 560 }}
            />
          </div>
          <div>
            <div style={{ marginBottom: 4, fontWeight: 500 }}>
              <span style={{ color: '#dc2626' }}>* </span>ผู้จัดทำ
            </div>
            {canPick ? (
              <Select
                showSearch
                placeholder="เลือกผู้จัดทำ"
                options={userOptions}
                value={preparedBy}
                onChange={setPickedBy}
                notFoundContent={<Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="ไม่พบรายชื่อผู้จัดทำ" />}
                filterOption={(input, option) => {
                  const q = input.toLowerCase()
                  const o = option as { label?: unknown; username?: string; name?: string } | undefined
                  return [o?.label, o?.username, o?.name].some((t) => String(t ?? '').toLowerCase().includes(q))
                }}
                style={{ width: '100%', maxWidth: 560 }}
              />
            ) : (
              <Input disabled value={preparedByLabel} style={{ width: '100%', maxWidth: 560 }} />
            )}
          </div>
        </Space>
        {!projectCode ? (
          <Empty description="กรุณาเลือกโครงการ" />
        ) : (
        <ResponsiveTable
          rowKey="id"
          loading={loading}
          columns={columns}
          dataSource={data}
          onRow={(record) => ({
            onClick: () => {
              if (!preparedBy) {
                message.warning('กรุณาเลือกผู้จัดทำก่อน')
                return
              }
              setSelected(record)
            },
            style: { cursor: 'pointer' },
          })}
          pagination={{
            pageSizeOptions: ['10', '20', '50'],
            current: page,
            pageSize,
            total,
            showTotal: (t) => `ทั้งหมด ${t} โครงการ`,
            onChange: (p, ps) => {
              setPage(p)
              setPageSize(ps)
            },
          }}
          locale={{ emptyText: 'ไม่พบข้อมูลโครงการ' }}
        />
        )}
      </Card>
      <Modal
        open={!!selected}
        onCancel={() => setSelected(null)}
        footer={null}
        centered
        width={760}
        title={selected ? `${selected.project_code} — ${selected.project_name}` : ''}
      >
        {selected && (
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', paddingTop: 8 }}>
            <OptionCard
              icon={<InboxOutlined style={{ fontSize: 40 }} />}
              label="PO Receive / PO Return"
              caption="รับสินค้า / คืนสินค้า"
              captionStyle={CAPTION_STYLE}
              base="#2563eb"
              hover="#1d4ed8"
              onClick={() => goTo(`/ic/projects/${selected.id}/po-receive`)}
            />
            <OptionCard
              icon={<SwapOutlined style={{ fontSize: 40 }} />}
              label="Issue / Transfer"
              caption="ตัดเบิกสินค้า / โอนสินค้า"
              captionStyle={CAPTION_STYLE}
              base="#0ea5e9"
              hover="#0284c7"
              onClick={() => goTo(`/ic/projects/${selected.project_code}/movements`)}
            />
          </div>
        )}
      </Modal>
    </div>
  )
}

export default ICProjectListPage
