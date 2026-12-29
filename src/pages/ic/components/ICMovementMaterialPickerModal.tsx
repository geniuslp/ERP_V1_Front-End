import React, { useEffect, useMemo, useState } from 'react'
import { Modal, Table, Input, Select, Row, Col, message } from 'antd'
import axios from 'axios'
import { useNavigate } from 'react-router-dom'
import {
  showMovementError,
  LINKED_WAREHOUSE_ISSUE_NOT_SUPPORTED,
  REDIRECT_DELAY_MS,
} from '@/pages/ic/utils/movementErrors'
import { useAppSelector } from '@/store'
import { useResizableColumns } from '@/components/common/MaterialPickerModal'
import { formatCostCodeDisplay } from '@/utils/costCode'

const BASE_URL = (import.meta as any).env?.VITE_API_URL

export interface ICMovementMaterialOption {
  mat_code: string
  mat_name: string
  spec_name?: string
  cost_code: string
  cost_name: string
  cost_subgroup_id: number
  unit: string
  qty_on_hand: number
  /** Material subgroup (material master), the "กลุ่มย่อย" filter — same list as the PO/PR picker. */
  mat_subgroup_id?: number | null
  mat_subgroup_code?: string | null
  mat_subgroup_name?: string | null
}

interface SelectOption {
  value: string
  label: string
}

interface SubgroupOption {
  value: number
  label: string
}

interface Props {
  open: boolean
  projectCode: string
  /** Absent in the single-save create flow (no document exists yet). */
  movementId?: string
  jobCode?: string
  /** Sent as doc_type to the no-movement-id route. */
  docType?: 'ISSUE' | 'TRANSFER'
  onClose: () => void
  /** Called when the backend rejects ISSUE for a warehouse-linked project (parent should close too). */
  onIssueBlocked?: () => void
  onSelect: (material: ICMovementMaterialOption) => void
  /**
   * Opt-in (IC issue / ตัดเบิก only): 1.4x wider (860 -> 1204, capped to the viewport) and a 30% taller
   * table body (320 -> 416, capped so the modal stays on screen). Extra width goes to the name column.
   */
  size?: 'large'
}

// Scoped to this project's ic_project_cost_item (qty_on_hand > 0) for the movement's
// job_code — a small list (materials actually received into one project/job code), so
// Subgroup/MatName filter options are derived client-side from the fetched set rather
// than a separate /master lookup, and no server-side pagination is needed.
const ICMovementMaterialPickerModal: React.FC<Props> = ({
  open,
  projectCode,
  movementId,
  jobCode,
  docType,
  onClose,
  onSelect,
  onIssueBlocked,
  size,
}) => {
  const navigate = useNavigate()
  const accessToken = useAppSelector((s) => s.auth.tokens?.accessToken)
  const authHeader = { Authorization: `Bearer ${accessToken}` }

  const [materials, setMaterials] = useState<ICMovementMaterialOption[]>([])
  const [loading, setLoading] = useState(false)

  const [selectedSubgroup, setSelectedSubgroup] = useState<number | undefined>(undefined)
  const [selectedMatName, setSelectedMatName] = useState<string | undefined>(undefined)
  const [search, setSearch] = useState('')

  useEffect(() => {
    // With a movement id: the per-document route. Without one (single-save create flow): the
    // no-movement-id route, which needs both doc_type and job_code.
    if (!open || !projectCode || (!movementId && (!docType || !jobCode))) return
    setSelectedSubgroup(undefined)
    setSelectedMatName(undefined)
    setSearch('')

    let cancelled = false
    const fetchMaterials = async () => {
      setLoading(true)
      try {
        const res = await axios.get(
          movementId
            ? `${BASE_URL}/ic/projects/${projectCode}/movements/${movementId}/available-materials`
            : `${BASE_URL}/ic/projects/${projectCode}/movements/available-materials`,
          { headers: authHeader, params: movementId ? { job_code: jobCode } : { doc_type: docType, job_code: jobCode } }
        )
        const raw = res.data?.data ?? res.data
        const list = Array.isArray(raw) ? raw : []
        if (!cancelled) {
          setMaterials(
            list.map((m: any) => ({
              mat_code: m.mat_code,
              mat_name: m.mat_name,
              spec_name: m.spec_name,
              cost_code: m.cost_code,
              cost_name: m.cost_name,
              cost_subgroup_id: m.cost_subgroup_id,
              unit: m.unit,
              qty_on_hand: Number(m.qty_on_hand ?? 0),
              mat_subgroup_id: m.mat_subgroup_id ?? null,
              mat_subgroup_code: m.mat_subgroup_code ?? null,
              mat_subgroup_name: m.mat_subgroup_name ?? null,
            }))
          )
        }
      } catch (err: any) {
        if (cancelled) return
        const code = showMovementError(err)
        if (code === LINKED_WAREHOUSE_ISSUE_NOT_SUPPORTED) {
          onClose()
          onIssueBlocked?.()
          setTimeout(() => navigate('/ic/projects'), REDIRECT_DELAY_MS)
        } else if (!code) {
          message.error(err?.response?.data?.message || err?.message || 'โหลดรายการวัสดุไม่สำเร็จ')
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    fetchMaterials()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, projectCode, movementId, jobCode, docType])

  // Subgroup options — the material subgroups (material master, e.g. "A02 — เหล็กรูปพรรณ") present in this scoped
  // list, labelled like the PO/PR picker's "กลุ่มย่อย (Subgroup)".
  const subgroupOptions: SubgroupOption[] = useMemo(() => {
    const seen = new Map<number, SubgroupOption>()
    materials.forEach((m) => {
      if (m.mat_subgroup_id == null || seen.has(m.mat_subgroup_id)) return
      const code = m.mat_subgroup_code ?? ''
      const name = m.mat_subgroup_name ?? ''
      seen.set(m.mat_subgroup_id, { value: m.mat_subgroup_id, label: code ? `${code} — ${name}` : name })
    })
    return Array.from(seen.values()).sort((a, b) => a.label.localeCompare(b.label, 'th'))
  }, [materials])

  // MatName options, narrowed by the selected Subgroup if any.
  const matNameOptions: SelectOption[] = useMemo(() => {
    const scoped = selectedSubgroup != null ? materials.filter((m) => m.mat_subgroup_id === selectedSubgroup) : materials
    const seen = new Set<string>()
    scoped.forEach((m) => {
      if (m.mat_name) seen.add(m.mat_name)
    })
    return Array.from(seen).map((name) => ({ value: name, label: name }))
  }, [materials, selectedSubgroup])

  const filteredMaterials = useMemo(() => {
    // same rules as the server's material search: every word, any order, spaces ignored, numbers as whole numbers
    const kg = (t: string) => t.toLowerCase().replace(/([0-9])\s*(?:กก\.?|กิโลกรัม|กิโล|kgs?\.?)/g, '$1kg')
    const words = kg(search).replace(/([ก-๙])([0-9])/g, '$1 $2').split(/\s+/).filter((w) => w && w !== 'ขนาด' && w !== 'size')
    return materials.filter((m) => {
      if (selectedSubgroup != null && m.mat_subgroup_id !== selectedSubgroup) return false
      if (selectedMatName && m.mat_name !== selectedMatName) return false
      if (words.length > 0) {
        const haystack = kg(`${m.mat_code} ${m.mat_name} ${m.spec_name ?? ''} ${m.cost_code}`)
        const squashed = haystack.replace(/ /g, '')
        const found = words.every((w) => {
          if (!/^[0-9]+(\.[0-9]+)?(kg)?$/.test(w)) return squashed.includes(w)
          const n = w.replace('.', '\\.') + (w.endsWith('kg') ? '' : '([^0-9]|$)')
          return new RegExp(`(^|[^0-9.]|(^|[^0-9])\\.)${n}`).test(haystack) || (w.length >= 4 && m.mat_code.toLowerCase().includes(w))
        })
        if (!found) return false
      }
      return true
    })
  }, [materials, selectedSubgroup, selectedMatName, search])

  const handleRowClick = (record: ICMovementMaterialOption) => {
    onSelect(record)
    onClose()
  }

  const columns = [
    { title: 'รหัสวัสดุ', dataIndex: 'mat_code', width: 120 },
    { title: 'CostCode', dataIndex: 'cost_code', width: 120, render: (v?: string) => formatCostCodeDisplay(v) },
    {
      title: 'ชื่อวัสดุ',
      dataIndex: 'mat_name',
      width: size === 'large' ? 970 : 550,
      ellipsis: true,
      render: (v: string, r: ICMovementMaterialOption) => (
        <div>
          <div style={{ fontWeight: 400, fontSize: 13 }}>{v}</div>
          {r.spec_name && (
            <div style={{ fontWeight: 700, fontSize: 13, color: '#1f2937' }}>{r.spec_name}</div>
          )}
        </div>
      ),
    },
    {
      title: 'คงเหลือ',
      dataIndex: 'qty_on_hand',
      width: 90,
      align: 'right' as const,
    },
    { title: 'หน่วย', dataIndex: 'unit', width: 70, align: 'center' as const },
  ]
  const table = useResizableColumns(columns)

  return (
    <Modal
      title={<span style={{ color: '#1e3a8a', fontWeight: 700 }}>เลือกรายการวัสดุ</span>}
      open={open}
      onCancel={onClose}
      width={size === 'large' ? 'min(1445px, 96vw)' : 'min(1032px, 96vw)'}
      destroyOnClose
      footer={null}
    >
      <Row gutter={[8, 8]} style={{ marginBottom: 8 }}>
        <Col xs={24} sm={12}>
          <div style={{ fontSize: 12, color: '#6b7280', marginBottom: 4 }}>กลุ่มย่อย (Subgroup)</div>
          <Select
            placeholder="เลือก Subgroup"
            allowClear
            showSearch
            style={{ width: '100%' }}
            options={subgroupOptions}
            value={selectedSubgroup}
            filterOption={(input, option) =>
              String(option?.label ?? '').toLowerCase().includes(input.toLowerCase())
            }
            onChange={(val) => {
              setSelectedSubgroup(val ?? undefined)
              setSelectedMatName(undefined)
            }}
          />
        </Col>
        <Col xs={24} sm={12}>
          <div style={{ fontSize: 12, color: '#6b7280', marginBottom: 4 }}>ชื่อวัสดุ (Mat Name)</div>
          <Select
            placeholder="เลือกชื่อวัสดุ"
            allowClear
            showSearch
            style={{ width: '100%' }}
            options={matNameOptions}
            value={selectedMatName}
            filterOption={(input, option) =>
              String(option?.label ?? '').toLowerCase().includes(input.toLowerCase())
            }
            onChange={(val) => setSelectedMatName(val ?? undefined)}
          />
        </Col>
      </Row>

      <div style={{ fontSize: 12, color: '#6b7280', marginBottom: 4 }}>ค้นหาอิสระ (รหัส / ชื่อ / Spec)</div>
      <Input
        placeholder="ค้นหารหัส, ชื่อ, Spec..."
        allowClear
        style={{ marginBottom: 12 }}
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />

      <Table
        rowKey="mat_code"
        loading={loading}
        dataSource={filteredMaterials}
        columns={table.columns}
        components={table.components}
        size="small"
        scroll={{ x: table.scrollX - 48, y: size === 'large' ? 'min(416px, calc(100vh - 421px))' : 320 }}
        pagination={filteredMaterials.length > 10 ? { pageSize: 10, showSizeChanger: false } : false}
        onRow={(record) => ({
          onClick: () => handleRowClick(record),
          style: { cursor: 'pointer' },
        })}
        locale={{ emptyText: 'ไม่พบรายการวัสดุ' }}
      />
    </Modal>
  )
}

export default ICMovementMaterialPickerModal
