import React, { useEffect, useMemo, useState } from 'react'
import { Modal, Table, Input, Select, Button, Checkbox, Tag, Typography, Row, Col, Empty, Spin, message } from 'antd'
import { ArrowLeftOutlined, SearchOutlined } from '@ant-design/icons'
import axios from 'axios'
import PanelTabs from '@/components/common/PanelTabs'
import type { CostCodeItem } from '@/components/common/CostCodeSelectionModal'
import { useAppSelector } from '@/store'
import { useProjectOptions } from '@/hooks/useProjectOptions'
import { JOB_TYPES, type JobTypeOption } from '@/constants/jobTypes'
import { formatCostCodeDisplay } from '@/utils/costCode'

// Cost Code picker of the PR / PO lines, laid out like Master > Group Cost Code: Subject tab > Group > tick a
// Subgroup, for the document's job. A category step (the project's jobs) shows only when no job is chosen yet. Read only. WO and petty cash keep CostCodeSelectionModal.

const BASE_URL = (import.meta as any).env?.VITE_API_URL || 'http://localhost:8080/api/v1'

const { Text } = Typography

interface Props {
  open: boolean
  onClose: () => void
  onSelect: (item: CostCodeItem) => void
  // The document's "ประเภท Job": only its cost codes are shown.
  jobTypeCode?: string
  // The document's project: only the job categories registered on it are offered.
  projectCode?: string
  // OH order types: the list is already OH only, so there is no category step.
  ohOnly?: boolean
}

interface GroupRow {
  key: string
  groupCode: string
  groupName: string
  items: CostCodeItem[]
}

interface Major { code: string; name: string }

const rowsOfJob = (data: CostCodeItem[], jt: JobTypeOption) =>
  jt.filterJobCode
    ? data.filter((d) => (!jt.filterSubjectCodes || jt.filterSubjectCodes.includes(d.subjectCode)) && d.jobCode === jt.filterJobCode)
    : []

const listOf = (res: any): any[] => {
  const list = Array.isArray(res.data) ? res.data : res.data?.data
  return Array.isArray(list) ? list : []
}

const CostCodeTreeModal: React.FC<Props> = ({ open, onClose, onSelect, jobTypeCode, projectCode, ohOnly = false }) => {
  const accessToken = useAppSelector((s) => s.auth.tokens?.accessToken)

  const [data, setData] = useState<CostCodeItem[]>([])
  const [loading, setLoading] = useState(false)
  const [pickedJob, setJob] = useState<JobTypeOption | null>(null)
  const [subject, setSubject] = useState<string | null>(null)
  const [groupCode, setGroupCode] = useState<string | null>(null)
  const [subgroupId, setSubgroupId] = useState<number | null>(null)
  const [search, setSearch] = useState('')
  const [expanded, setExpanded] = useState<React.Key[]>([])
  const [major, setMajor] = useState<Major | null>(null)

  const headerJob = JOB_TYPES.find((jt) => jt.code === jobTypeCode && jt.filterJobCode)
  const job = headerJob ?? pickedJob

  const resetFilters = () => { setGroupCode(null); setSubgroupId(null); setSearch(''); setExpanded([]) }

  useEffect(() => {
    if (!open) return
    setJob(null)
    setSubject(null)
    resetFilters()
    setLoading(true)
    axios.get(`${BASE_URL}/master/cost-code/full`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      params: ohOnly ? { scope: 'oh' } : undefined,
    })
      .then((res) => setData(listOf(res).map((c: any) => ({
        subgroupId: c.subgroup_id ?? c.id,
        costCode: c.cost_code,
        subjectCode: c.subject_code,
        subjectName: c.subject_name,
        jobCode: c.job_code,
        jobName: c.job_name,
        groupCode: c.group_code,
        groupName: c.group_name,
        subgroupCode: c.subgroup_code,
        subgroupName: c.subgroup_name,
      }))))
      .catch((err: any) => {
        message.error(err?.response?.data?.message || err?.response?.data?.error || 'โหลดข้อมูล Cost Code ไม่สำเร็จ')
        setData([])
      })
      .finally(() => setLoading(false))
  }, [open, accessToken, ohOnly])

  const { options: projects, loading: projectsLoading } = useProjectOptions({}, projectCode)
  // Same rule as the "ประเภท Job" field: no project, or a project with no job types on it, means no restriction.
  const jobs = useMemo(() => {
    const codes = projects.find((p) => p.value === projectCode)?.jobCodes ?? []
    const own = JOB_TYPES.filter((jt) => codes.includes(jt.code))
    return (own.length > 0 ? own : JOB_TYPES).filter((jt) => rowsOfJob(data, jt).length > 0)
  }, [data, projects, projectCode])
  const jobRows = useMemo(() => (ohOnly ? data : job ? rowsOfJob(data, job) : []), [data, job, ohOnly])

  const subjects = useMemo(() => {
    const seen = new Map<string, string>()
    jobRows.forEach((d) => { if (!seen.has(d.subjectCode)) seen.set(d.subjectCode, d.subjectName) })
    const order = job?.filterSubjectCodes ?? []
    return Array.from(seen, ([code, name]) => ({ code, name })).sort((a, b) => order.indexOf(a.code) - order.indexOf(b.code))
  }, [jobRows, job])
  const activeSubject = subject && subjects.some((s) => s.code === subject) ? subject : subjects[0]?.code ?? null

  const groups = useMemo(() => {
    const map = new Map<string, GroupRow>()
    jobRows.filter((d) => d.subjectCode === activeSubject).forEach((d) => {
      const g = map.get(d.groupCode) ?? { key: d.groupCode, groupCode: d.groupCode, groupName: d.groupName, items: [] }
      g.items.push(d)
      map.set(d.groupCode, g)
    })
    const list = Array.from(map.values()).sort((a, b) => a.groupCode.localeCompare(b.groupCode))
    list.forEach((g) => g.items.sort((a, b) => a.subgroupCode.localeCompare(b.subgroupCode)))
    return list
  }, [jobRows, activeSubject])

  // The Major line (display only). /full leaves Major rows out, so it is read the way the master page reads it.
  useEffect(() => {
    setMajor(null)
    if (!open || ohOnly || !job?.filterJobCode || !activeSubject) return
    let stale = false
    const headers = { Authorization: `Bearer ${accessToken}` }
    const get = (path: string, params?: object) => axios.get(`${BASE_URL}/master/cost-code/${path}`, { headers, params }).then(listOf)
    const load = async () => {
      const subj = (await get('subjects')).find((s) => s.subject_code === activeSubject)
      if (!subj) return
      const j = (await get('jobs', { subject_id: subj.id })).find((x) => x.job_code === job.filterJobCode)
      if (!j) return
      const g00 = (await get('groups', { job_id: j.id })).find((g) => g.group_code === '00')
      if (!g00) return
      const row = (await get('subgroups', { group_id: g00.id, include_head: true })).find((r) => r.is_major)
      if (row && !stale) setMajor({ code: `${activeSubject}${job.filterJobCode}${g00.group_code}${row.subgroup_code}`, name: row.subgroup_name })
    }
    load().catch(() => {})
    return () => { stale = true }
  }, [open, ohOnly, job, activeSubject, accessToken])

  const q = search.trim().toLowerCase()
  const has = (...vals: (string | undefined)[]) => vals.some((v) => (v ?? '').toLowerCase().includes(q))
  const groupMatches = (g: GroupRow) => has(g.groupCode, g.groupName)
  const itemMatches = (d: CostCodeItem) => has(d.subgroupCode, d.subgroupName, d.costCode, formatCostCodeDisplay(d.costCode))
  const shownGroups = groups.filter((g) => (!groupCode || g.groupCode === groupCode) && (!q || groupMatches(g) || g.items.some(itemMatches)))
  const itemsToShow = (g: GroupRow) =>
    g.items.filter((d) => (!subgroupId || d.subgroupId === subgroupId) && (!q || groupMatches(g) || itemMatches(d)))
  const openKeys = q || groupCode ? Array.from(new Set<React.Key>([...expanded, ...shownGroups.map((g) => g.key)])) : expanded

  const pick = (item: CostCodeItem) => {
    onSelect(item)
    onClose()
  }

  const showCategories = !ohOnly && !job

  return (
    <Modal
      title={<span style={{ color: '#1e3a8a', fontWeight: 700 }}>เลือก Cost Code{job ? ` — ${job.label}` : ''}</span>}
      open={open}
      onCancel={onClose}
      width={900}
      destroyOnClose
      footer={<Button onClick={onClose}>ปิด</Button>}
    >
      {showCategories ? (
        <Spin spinning={loading || projectsLoading}>
          <div style={{ fontSize: 13, color: '#6b7280', margin: '4px 0 10px' }}>เลือกหมวดงาน</div>
          {loading || projectsLoading ? <div style={{ minHeight: 80 }} /> : jobs.length === 0 ? <Empty description="ไม่พบ Cost Code" /> : (
            <Row gutter={[12, 12]} style={{ minHeight: 80 }}>
              {jobs.map((jt) => (
                <Col xs={12} md={8} key={jt.code}>
                  <Button block onClick={() => { setJob(jt); setSubject(null); resetFilters() }}
                    style={{ height: 'auto', padding: '12px 14px', textAlign: 'left', borderColor: '#e5e7eb' }}>
                    <Tag color="blue" style={{ margin: 0, fontWeight: 700 }}>{jt.code}</Tag>
                    <div style={{ marginTop: 6, fontSize: 13, whiteSpace: 'normal' }}>{jt.label}</div>
                  </Button>
                </Col>
              ))}
            </Row>
          )}
        </Spin>
      ) : (
        <>
          {!ohOnly && !headerJob && (
            <Button type="link" icon={<ArrowLeftOutlined />} onClick={() => { setJob(null); resetFilters() }} style={{ paddingLeft: 0 }}>
              เปลี่ยนหมวด
            </Button>
          )}
          {subjects.length > 1 && (
            <PanelTabs className="panel-tabs-nav-only"
              activeKey={activeSubject ?? undefined}
              onChange={(key) => { setSubject(key); resetFilters() }}
              items={subjects.map((s) => ({ key: s.code, label: s.name ? `${s.code} - ${s.name}` : s.code }))}
              style={{ marginBottom: 4 }}
            />
          )}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
            <Select
              allowClear showSearch placeholder="Group" style={{ width: 200 }} optionFilterProp="label"
              value={groupCode ?? undefined}
              onChange={(v) => { setGroupCode(v ?? null); setSubgroupId(null) }}
              options={groups.map((g) => ({ value: g.groupCode, label: `${g.groupCode} - ${g.groupName}` }))}
            />
            <Select
              allowClear showSearch placeholder="Subgroup" style={{ width: 220 }} optionFilterProp="label"
              disabled={!groupCode}
              value={subgroupId ?? undefined}
              onChange={(v) => setSubgroupId(v ?? null)}
              options={(groups.find((g) => g.groupCode === groupCode)?.items ?? [])
                .map((d) => ({ value: d.subgroupId, label: `${d.subgroupCode} - ${d.subgroupName}` }))}
            />
            <Input
              allowClear prefix={<SearchOutlined />} placeholder="ค้นหา รหัส / ชื่อ Group หรือ Subgroup"
              style={{ width: 280 }} value={search} onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          {major && (
            <div style={{
              display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12, padding: '10px 16px',
              background: '#fff', borderRadius: 12, boxShadow: '0 2px 12px rgba(15,45,94,0.08)',
            }}>
              <Tag color="#7c3aed" style={{ margin: 0, fontWeight: 600 }}>Major</Tag>
              <Text strong style={{ color: '#1e3a8a' }}>{major.code}</Text>
              <Text>{major.name}</Text>
            </div>
          )}
          <Table<GroupRow>
            rowKey="key" size="small" pagination={false} loading={loading} scroll={{ y: 380 }}
            dataSource={shownGroups}
            locale={{ emptyText: 'ไม่พบ Cost Code' }}
            columns={[
              { title: 'รหัส Group', dataIndex: 'groupCode', width: 120 },
              { title: 'ชื่อ Group', dataIndex: 'groupName' },
            ]}
            onRow={(g) => ({
              style: { cursor: 'pointer' },
              onClick: () => setExpanded((p) => (p.includes(g.key) ? p.filter((k) => k !== g.key) : [...p, g.key])),
            })}
            expandable={{
              expandedRowKeys: openKeys,
              onExpand: (isOpen, g) => setExpanded((p) => (isOpen ? [...p, g.key] : p.filter((k) => k !== g.key))),
              expandedRowRender: (g) => (
                <Table<CostCodeItem>
                  rowKey="subgroupId" size="small" pagination={false}
                  dataSource={itemsToShow(g)}
                  onRow={(d) => ({ style: { cursor: 'pointer' }, onClick: () => pick(d) })}
                  columns={[
                    {
                      title: '', key: 'pick', width: 48, align: 'center' as const,
                      render: (_: unknown, d: CostCodeItem) => (
                        <Checkbox checked={false} aria-label={`เลือก ${d.subgroupName}`}
                          onClick={(e) => e.stopPropagation()} onChange={() => pick(d)} />
                      ),
                    },
                    { title: 'รหัส Subgroup', dataIndex: 'subgroupCode', width: 130 },
                    { title: 'ชื่อ Subgroup', dataIndex: 'subgroupName' },
                    {
                      title: 'รหัสรวม', dataIndex: 'costCode', width: 130,
                      render: (v: string) => <Text code style={{ fontSize: 13 }}>{formatCostCodeDisplay(v)}</Text>,
                    },
                  ]}
                />
              ),
            }}
          />
        </>
      )}
    </Modal>
  )
}

export default CostCodeTreeModal
