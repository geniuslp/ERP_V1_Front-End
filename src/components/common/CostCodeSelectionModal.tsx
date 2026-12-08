import React, { useEffect, useMemo, useState } from 'react'
import { Modal, Table, Input, Select, Button, Typography, message } from 'antd'
import axios from 'axios'
import { useAppSelector } from '@/store'
import { JOB_TYPES } from '@/constants/jobTypes'
import { formatCostCodeDisplay } from '@/utils/costCode'

const BASE_URL = (import.meta as any).env?.VITE_API_URL || 'http://localhost:8080/api/v1'

const { Text } = Typography

export interface CostCodeItem {
  subgroupId: number
  costCode: string
  subjectCode: string
  subjectName: string
  jobCode: string
  jobName: string
  groupCode: string
  groupName: string
  subgroupCode: string
  subgroupName: string
}

interface SelectOption {
  value: string
  label: string
}

interface Props {
  open: boolean
  onClose: () => void
  onSelect: (item: CostCodeItem) => void
  // Document-level PR "ประเภท Job" value (e.g. 'MS', 'G'). Resolved via
  // JOB_TYPES to a job_code to filter CostCode rows by — see constants/jobTypes.ts.
  jobTypeCode?: string
  // OH order types (asset_machine/asset_office_equipment/asset_tools): load only
  // GET /master/cost-code/full?scope=oh. Same row shape as the unscoped list
  // (`subgroup_id` is the value to send as cost_subgroup_id). Job-type
  // filtering is skipped — the list is already OH-only.
  ohOnly?: boolean
}

const CostCodeSelectionModal: React.FC<Props> = ({ open, onClose, onSelect, jobTypeCode, ohOnly = false }) => {
  const accessToken = useAppSelector((s) => s.auth.tokens?.accessToken)

  const [data, setData] = useState<CostCodeItem[]>([])
  const [loading, setLoading] = useState(false)
  const [search, setSearch] = useState('')

  /* ── filter state ──────────────────────────────────────────────
     The /cost-code/full response is already flat with job_code/group_code on every
     row. Job is now a document-level field (PR's own "ประเภท Job" dropdown) rather
     than a per-line selection, so there's no Job Type filter here anymore — Group
     is filtered directly against the whole dataset instead of cascading from a
     job selection. jobCode/jobName are still fetched/kept on each row (free-text
     search still matches against them) — only the selectable Job level is gone. */
  const [selectedGroup, setSelectedGroup] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return

    setSearch('')
    setSelectedGroup(null)

    const fetchCostCodes = async () => {
      setLoading(true)
      try {
        const res = await axios.get(`${BASE_URL}/master/cost-code/full`, {
          headers: { Authorization: `Bearer ${accessToken}` },
          params: ohOnly ? { scope: 'oh' } : undefined,
        })
        const list = Array.isArray(res.data) ? res.data : res.data?.data ?? []
        setData(
          (Array.isArray(list) ? list : []).map((c: any) => ({
            // scope=oh rows come from the same struct as the unscoped list, so
            // the id key is `subgroup_id` in both cases (`id` kept as fallback).
            subgroupId:   c.subgroup_id ?? c.id,
            costCode:     c.cost_code,
            subjectCode:  c.subject_code,
            subjectName:  c.subject_name,
            jobCode:      c.job_code,
            jobName:      c.job_name,
            groupCode:    c.group_code,
            groupName:    c.group_name,
            subgroupCode: c.subgroup_code,
            subgroupName: c.subgroup_name,
          })),
        )
      } catch (err: any) {
        const errMsg =
          err?.response?.data?.message ||
          err?.response?.data?.error ||
          err?.message ||
          'โหลดข้อมูล Cost Code ไม่สำเร็จ'
        message.error(errMsg)
        setData([])
      } finally {
        setLoading(false)
      }
    }

    fetchCostCodes()
  }, [open, accessToken, ohOnly])

  // Resolve the document-level job type (e.g. 'MS') to the subject_codes +
  // job_code it should filter CostCode rows by (e.g. ['M','S'] + 'P'). job_code
  // alone is not unique — the same job_code repeats under multiple subjects
  // (M/S/L) — so both must match together. filterSubjectCodes is an array
  // because M (Material) and S (Subcontract) share the same job_code letters
  // but have different cost_group/cost_subgroup data underneath — 'MS' must
  // surface BOTH subjects' rows for job P together, not just Material's.
  // Unrecognized/unset jobTypeCode, or a job type whose filterJobCode is null
  // (e.g. 'G' — General Code), means "show all, unfiltered" — same as today's
  // default behavior.
  const matchedJobType = useMemo(
    () => (ohOnly ? undefined : JOB_TYPES.find((jt) => jt.code === jobTypeCode)),
    [jobTypeCode, ohOnly],
  )
  const filterSubjectCodes = matchedJobType?.filterSubjectCodes ?? null
  const filterJobCode = matchedJobType?.filterJobCode ?? null

  const jobFilteredData = useMemo(
    () =>
      filterJobCode
        ? data.filter((d) => (!filterSubjectCodes || filterSubjectCodes.includes(d.subjectCode)) && d.jobCode === filterJobCode)
        : data,
    [data, filterSubjectCodes, filterJobCode],
  )

  // Group filter options — distinct group_code across the job-type-filtered
  // hierarchy (previously cascaded from a Job Type selection; Job is no
  // longer a *selectable* filter level here, see note above — it's now
  // driven by the PR header's job type instead).
  const groupOptions: SelectOption[] = useMemo(() => {
    const seen = new Map<string, string>()
    jobFilteredData.forEach((d) => {
      if (!seen.has(d.groupCode)) seen.set(d.groupCode, d.groupName)
    })
    return Array.from(seen.entries())
      .map(([code, name]) => ({ value: code, label: name ? `${code} — ${name}` : code }))
      .sort((a, b) => a.value.localeCompare(b.value))
  }, [jobFilteredData])

  const filteredData = useMemo(() => {
    const q = search.trim().toLowerCase()
    return jobFilteredData.filter((d) => {
      if (selectedGroup && d.groupCode !== selectedGroup) return false
      if (!q) return true
      return (
        d.costCode.toLowerCase().includes(q) ||
        d.subjectName?.toLowerCase().includes(q) ||
        d.jobName?.toLowerCase().includes(q) ||
        d.groupName?.toLowerCase().includes(q) ||
        d.subgroupName?.toLowerCase().includes(q) ||
        d.subgroupCode?.toLowerCase().includes(q)
      )
    })
  }, [jobFilteredData, search, selectedGroup])

  const handleSelect = (item: CostCodeItem) => {
    onSelect(item)
    onClose()
  }

  const columns = [
    ...(ohOnly ? [] : [
      { title: 'Subject', key: 'subject', width: 140, render: (_: unknown, r: CostCodeItem) => `${r.subjectCode} — ${r.subjectName}` },
      { title: 'Group', key: 'group', width: 140, render: (_: unknown, r: CostCodeItem) => `${r.groupCode} — ${r.groupName}` },
    ]),
    { title: 'รหัสกลุ่มย่อย', dataIndex: 'subgroupCode', key: 'subgroupCode', width: 110 },
    { title: 'ชื่อกลุ่มย่อย', dataIndex: 'subgroupName', key: 'subgroupName', ellipsis: true },
    {
      title: 'รหัสรวม',
      dataIndex: 'costCode',
      key: 'costCode',
      width: 120,
      render: (v: string) => <Text code style={{ fontSize: 13 }}>{formatCostCodeDisplay(v)}</Text>,
    },
    {
      title: '',
      key: 'action',
      width: 80,
      render: (_: unknown, r: CostCodeItem) => (
        <Button
          size="small"
          type="primary"
          onClick={(e) => { e.stopPropagation(); handleSelect(r) }}
        >
          เลือก
        </Button>
      ),
    },
  ]

  return (
    <Modal
      title={<span style={{ color: '#1e3a8a', fontWeight: 700 }}>เลือก Cost Code</span>}
      open={open}
      onCancel={onClose}
      width={900}
      destroyOnClose
      footer={
        <Button onClick={onClose}>ยกเลิก</Button>
      }
    >
      {/* ── filters ── */}
      {!ohOnly && <div style={{ display: 'flex', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
        <div style={{ flex: '1 1 220px' }}>
          <div style={{ fontSize: 12, color: '#6b7280', marginBottom: 4 }}>Group</div>
          <Select
            placeholder="เลือก Group"
            allowClear
            showSearch
            style={{ width: '100%' }}
            options={groupOptions}
            value={selectedGroup ?? undefined}
            filterOption={(input, option) =>
              String(option?.label ?? '').toLowerCase().includes(input.toLowerCase())
            }
            onChange={(v) => setSelectedGroup(v ?? null)}
          />
        </div>
      </div>}

      {/* ── search ── */}
      <div style={{ fontSize: 12, color: '#6b7280', marginBottom: 4 }}>ค้นหาอิสระ (รหัสรวม / Subject / Job / Group / Subgroup)</div>
      <Input
        placeholder="ค้นหา เช่น LE30300, ชื่อ Subject/Job/Group/Subgroup..."
        allowClear
        style={{ marginBottom: 12 }}
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />

      <Table
        rowKey="subgroupId"
        loading={loading}
        dataSource={filteredData}
        columns={columns}
        size="small"
        scroll={{ x: 800, y: 340 }}
        pagination={{ pageSizeOptions: ['10', '20', '50'], defaultPageSize: 10, showTotal: (t) => `ทั้งหมด ${t} รายการ` }}
        onRow={(record) => ({
          style: { cursor: 'pointer' },
          onClick: () => handleSelect(record),
        })}
        locale={{ emptyText: 'ไม่พบ Cost Code' }}
      />
    </Modal>
  )
}

export default CostCodeSelectionModal
