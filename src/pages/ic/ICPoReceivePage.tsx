import React, { useEffect, useState } from 'react'
import { Card, Spin, Select, Switch, Table, Space, Typography, Input, Button, Empty, Tooltip, message } from 'antd'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import axios from 'axios'
import { CheckCircleFilled, CheckCircleOutlined } from '@ant-design/icons'
import './ICPoReceivePage.css'
import { icActionButtonProps } from '@/pages/ic/utils/actionButtonStyle'
import PageHeader from '@/components/common/PageHeader'
import { useAppSelector } from '@/store'
import ICPoReceiveModal from '@/pages/ic/components/ICPoReceiveModal'
import ICPoReturnModal from '@/pages/ic/components/ICPoReturnModal'

const BASE_URL = (import.meta as any).env?.VITE_API_URL

const cardStyle: React.CSSProperties = {
  borderRadius: 12,
  border: 'none',
  boxShadow: '0 2px 12px rgba(15,45,94,0.08)',
}

interface ICProjectInfo {
  id: number
  project_code: string
  project_name: string
}

interface ICPoRow {
  po_id: number
  project_name: string
  po_no: string
  po_date?: string | null
  pr_no?: string | null
  supplier_name?: string | null
  expected_date?: string | null
}

type SearchOption = { value: string; label: string }

const ICPoReceivePage: React.FC = () => {
  const { projectId } = useParams<{ projectId: string }>()
  const navigate = useNavigate()
  const preparedBy = useSearchParams()[0].get('prepared_by')
  const accessToken = useAppSelector((s) => s.auth.tokens?.accessToken)
  const authHeader = { Authorization: `Bearer ${accessToken}` }

  const [project, setProject] = useState<ICProjectInfo | null>(null)
  const [loading, setLoading] = useState(true)

  const [prOptions, setPrOptions] = useState<SearchOption[]>([])
  const [poOptions, setPoOptions] = useState<SearchOption[]>([])
  const [mode, setMode] = useState<'PO' | 'PR'>('PO')
  const [pickedNo, setPickedNo] = useState<string | undefined>(undefined)
  const [searchText, setSearchText] = useState('')
  // Dropdown pick (exact number) wins over free text; empty = table stays hidden.
  const search = (pickedNo || searchText.trim()) || undefined
  const [selectedRow, setSelectedRow] = useState<ICPoRow | null>(null)
  const [returnOpen, setReturnOpen] = useState(false)
  const [onlyCompleted, setOnlyCompleted] = useState(false)

  const [rows, setRows] = useState<ICPoRow[]>([])
  const [tableLoading, setTableLoading] = useState(false)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [total, setTotal] = useState(0)

  const [refreshKey, setRefreshKey] = useState(0)
  const [selectedPoId, setSelectedPoId] = useState<number | null>(null)
  const [modalOpen, setModalOpen] = useState(false)

  // Step 1: validate :projectId and load the project context header.
  useEffect(() => {
    const numericId = Number(projectId)
    if (!projectId || Number.isNaN(numericId)) {
      navigate('/ic/projects', { replace: true })
      return
    }

    let cancelled = false
    const fetchProject = async () => {
      setLoading(true)
      try {
        const res = await axios.get(`${BASE_URL}/ic/projects/${numericId}`, { headers: authHeader })
        const proj = res.data?.data ?? res.data
        if (!proj || !proj.id) {
          throw new Error('not found')
        }
        if (!cancelled) setProject(proj)
      } catch {
        if (!cancelled) navigate('/ic/projects', { replace: true })
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    fetchProject()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId])

  // Step 2: once the project is confirmed valid, load PR/PO search options.
  useEffect(() => {
    if (!project) return
    let cancelled = false
    const fetchOptions = async () => {
      try {
        const res = await axios.get(`${BASE_URL}/ic/projects/${project.id}/po-search-options`, {
          headers: authHeader,
          // Fully received POs / PRs drop out of the pending list; the completed toggle lists them instead.
          params: { receive_status: onlyCompleted ? 'completed' : 'pending' },
        })
        const payload = res.data?.data ?? res.data
        // Shape: flat [{id, no, type}] where type is 'PO' | 'PR'. Older shape ({pr_list, po_list}) still tolerated.
        const flat: any[] = Array.isArray(payload) ? payload : []
        const byType = (t: 'PO' | 'PR') =>
          flat.filter((i) => String(i?.type ?? '').toUpperCase() === t)
        const prList = flat.length ? byType('PR') : payload?.pr_list ?? payload?.pr_numbers ?? []
        const poList = flat.length ? byType('PO') : payload?.po_list ?? payload?.po_numbers ?? []
        const toOptions = (list: any[]): SearchOption[] =>
          (Array.isArray(list) ? list : []).map((item) => {
            const value = typeof item === 'string' ? item : item?.no ?? item?.pr_no ?? item?.po_no ?? item?.value ?? String(item)
            return { value, label: value }
          })
        if (!cancelled) {
          setPrOptions(toOptions(prList))
          setPoOptions(toOptions(poList))
        }
      } catch (err: any) {
        message.error(err?.response?.data?.message || err?.message || 'โหลดตัวเลือกค้นหาไม่สำเร็จ')
      }
    }
    fetchOptions()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project, onlyCompleted, refreshKey])

  // Step 3: fetch PO list, refetching on search/toggle/pagination change.
  useEffect(() => {
    if (!project) return
    if (!search) {
      setRows([])
      setTotal(0)
      return
    }
    let cancelled = false
    const fetchRows = async () => {
      setTableLoading(true)
      try {
        const res = await axios.get(`${BASE_URL}/ic/projects/${project.id}/pos`, {
          headers: authHeader,
          params: {
            search,
            search_type: mode.toLowerCase(),
            receive_status: onlyCompleted ? 'completed' : 'pending',
            page,
            page_size: pageSize,
          },
        })
        const payload = res.data?.data ?? res.data
        const raw = Array.isArray(payload) ? payload : payload?.data ?? []
        const list: ICPoRow[] = Array.isArray(raw) ? raw : []
        // The server decides what matches (APPROVED, not deleted; a PR search also matches PRs linked
        // through PO lines), so the rows are shown as returned.
        if (!cancelled) {
          setRows(list)
          // Reload: drop the selection if that PO is no longer in the list.
          setSelectedRow((prev) => (prev && list.some((r) => r.po_id === prev.po_id) ? prev : null))
          setTotal(payload?.total ?? list.length)
        }
      } catch (err: any) {
        if (!cancelled) message.error(err?.response?.data?.message || err?.message || 'โหลดข้อมูลไม่สำเร็จ')
      } finally {
        if (!cancelled) setTableLoading(false)
      }
    }
    fetchRows()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project, mode, search, onlyCompleted, page, pageSize, refreshKey])

  const resetSelection = () => {
    setPage(1)
    setSelectedRow(null)
  }

  const handleModeChange = (value: 'PO' | 'PR') => {
    setMode(value)
    setPickedNo(undefined)
    setSearchText('')
    resetSelection()
  }

  const handlePickedChange = (value: string | undefined) => {
    setPickedNo(value)
    resetSelection()
  }

  const handleTextChange = (value: string) => {
    setSearchText(value)
    resetSelection()
  }

  // Two-state toggle per row; selectedRow is the single source of truth.
  const toggleRow = (r: ICPoRow) =>
    setSelectedRow((prev) => (prev?.po_id === r.po_id ? null : r))

  const handleToggleChange = (checked: boolean) => {
    setOnlyCompleted(checked)
    setSelectedRow(null)
    setPage(1)
  }

  const handleReceive = () => {
    if (!selectedRow) return
    setSelectedPoId(selectedRow.po_id)
    setModalOpen(true)
  }

  const handleReturn = () => {
    if (!selectedRow) return
    setSelectedPoId(selectedRow.po_id)
    setReturnOpen(true)
  }

  const handleModalClose = () => {
    setModalOpen(false)
    setReturnOpen(false)
    setSelectedPoId(null)
    // Reload the list: a save changes receive status, and a PO that is no longer APPROVED (the
    // backend's 400 guard) drops out of it.
    setRefreshKey((k) => k + 1)
  }

  const actionsDisabled = !selectedRow

  const columns = [
    {
      // Single-select (radio semantics) check-mark, first column — replaces antd rowSelection.
      title: '',
      key: 'select',
      width: 56,
      fixed: 'left' as const,
      align: 'center' as const,
      render: (_: unknown, r: ICPoRow) => {
        const checked = selectedRow?.po_id === r.po_id
        return (
          <span
            role="checkbox"
            aria-checked={checked}
            tabIndex={0}
            onClick={() => toggleRow(r)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                toggleRow(r)
              }
            }}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: 44,
              height: 44,
              cursor: 'pointer',
              fontSize: 30,
            }}
          >
            {checked ? (
              <Tooltip title="คลิกอีกครั้งเพื่อยกเลิก">
                <CheckCircleFilled className="ic-select-icon ic-select-icon--checked" />
              </Tooltip>
            ) : (
              <Tooltip title="เลือก PO นี้">
                <CheckCircleOutlined
                  className={`ic-select-icon${selectedRow ? '' : ' ic-select-icon--idle-pulse'}`}
                />
              </Tooltip>
            )}
          </span>
        )
      },
    },
    {
      title: 'ลำดับ',
      key: 'index',
      width: 70,
      render: (_: unknown, __: ICPoRow, index: number) => (page - 1) * pageSize + index + 1,
    },
    {
      title: 'โครงการ',
      dataIndex: 'project_name',
      key: 'project_name',
    },
    {
      title: 'เลขที่ PO',
      dataIndex: 'po_no',
      key: 'po_no',
      render: (value: string | null | undefined) => value || '-',
    },
    {
      title: 'วันที่สร้าง PO',
      dataIndex: 'po_date',
      key: 'po_date',
      render: (value: string | null | undefined) => value || '-',
    },
    {
      title: 'เลขที่ PR',
      dataIndex: 'pr_no',
      key: 'pr_no',
      render: (value: string | null | undefined) => value || '-',
    },
    {
      title: 'บริษัท/ร้านค้า',
      dataIndex: 'supplier_name',
      key: 'supplier_name',
      render: (value: string | null | undefined) => value || '-',
    },
    {
      title: 'วันที่ส่งของ',
      dataIndex: 'expected_date',
      key: 'expected_date',
      render: (value: string | null | undefined) => value || '-',
    },
  ]

  if (loading) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', padding: 80 }}>
        <Spin size="large" />
      </div>
    )
  }

  if (!project) return null

  return (
    <div>
      <PageHeader
        title="PO Receive"
        subtitle={`${project.project_code} — ${project.project_name}`}
        breadcrumbs={[
          { title: 'หน้าหลัก' },
          { title: 'Inventory Control' },
          { title: 'ข้อมูลโครงการ' },
          { title: 'PO Receive' },
        ]}
      />
      <Card style={cardStyle}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 12,
            marginBottom: 16,
          }}
        >
          <Space wrap size="middle">
            <Select
              value={mode}
              onChange={handleModeChange}
              style={{ width: 160 }}
              options={[
                { value: 'PO', label: 'ค้นหาจาก PO' },
                { value: 'PR', label: 'ค้นหาจาก PR' },
              ]}
            />
            <Select
              allowClear
              showSearch
              placeholder={mode === 'PO' ? 'เลือกเลขที่ PO' : 'เลือกเลขที่ PR'}
              value={pickedNo}
              onChange={handlePickedChange}
              options={mode === 'PO' ? poOptions : prOptions}
              notFoundContent={
                (mode === 'PO' ? poOptions : prOptions).length === 0
                  ? mode === 'PO'
                    ? 'ไม่มีใบสั่งซื้อที่อนุมัติแล้วในโครงการนี้'
                    : 'ไม่มี PR ที่ถูกสร้างเป็น PO ครบแล้วในโครงการนี้'
                  : 'ไม่พบข้อมูล'
              }
              style={{ width: 240 }}
              filterOption={(input, option) =>
                String(option?.label ?? '').toLowerCase().includes(input.toLowerCase())
              }
            />
            <Input
              allowClear
              placeholder={mode === 'PO' ? 'ค้นหา PO' : 'ค้นหา PR'}
              value={searchText}
              onChange={(e) => handleTextChange(e.target.value)}
              disabled={!!pickedNo}
              style={{ width: 220 }}
            />
            <Space align="center">
              <Switch checked={onlyCompleted} onChange={handleToggleChange} />
              <Typography.Text style={{ color: '#374151' }}>แสดงเฉพาะรับครบแล้ว</Typography.Text>
            </Space>
          </Space>
          <Space>
            <Button disabled={actionsDisabled} onClick={handleReceive} {...icActionButtonProps('receive', actionsDisabled)}>
              PO Receive
            </Button>
            <Button disabled={actionsDisabled} onClick={handleReturn} {...icActionButtonProps('return', actionsDisabled)}>
              PO Return
            </Button>
          </Space>
        </div>

        <Typography.Text type="secondary" style={{ display: 'block', fontSize: 12, marginTop: -8, marginBottom: 16 }}>
          แสดงเฉพาะ PO ที่อนุมัติแล้ว / PR ที่สร้าง PO ครบแล้ว
        </Typography.Text>

        {!search ? (
          <Empty description="กรุณาเลือกหรือกรอกเลขที่ PO / PR เพื่อค้นหา" />
        ) : (
        <Table
          rowKey="po_id"
          loading={tableLoading}
          columns={columns}
          dataSource={rows}
          scroll={{ x: 'max-content' }}
          pagination={{
            pageSizeOptions: ['10', '20', '50'],
            current: page,
            pageSize,
            total,
            showTotal: (t) => `ทั้งหมด ${t} รายการ`,
            onChange: (p, ps) => {
              setSelectedRow(null)
              setPage(p)
              setPageSize(ps)
            },
          }}
          locale={{ emptyText: 'ไม่พบข้อมูล PO' }}
        />
        )}
      </Card>

      <ICPoReceiveModal open={modalOpen} poId={selectedPoId} onClose={handleModalClose} projectCode={project.project_code} preparedBy={preparedBy} />
      <ICPoReturnModal open={returnOpen} poId={selectedPoId} onClose={handleModalClose} projectCode={project.project_code} preparedBy={preparedBy} />
    </div>
  )
}

export default ICPoReceivePage
