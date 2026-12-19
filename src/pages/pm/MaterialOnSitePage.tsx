import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Button, Card, Col, DatePicker, Form, Input, Modal, Row, Select, Space, Table, Tag, message } from 'antd'
import { DeleteOutlined, EditOutlined, PlusOutlined, SearchOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import type { ColumnsType } from 'antd/es/table'
import { Resizable, type ResizeCallbackData } from 'react-resizable'
import 'react-resizable/css/styles.css'
import PageHeader from '@/components/common/PageHeader'
import api from '@/services/api'
import { useProjectOptions, projectSelectFilter } from '@/hooks/useProjectOptions'
import { useJobTypeNames } from '@/hooks/useJobTypeNames'
import { usePermissionContext } from '@/contexts/PermissionContext'

// PM > 2.1 Material on Site — "Material Delivery Tracking". Perspective 1 = table, 2 = calendar (Q1-Q4).
// Qty Order (PO) and Qty Shipped (IC) are read live from the PO line (qty_ordered / qty_received).

const MENU_CODE = 'MENU_PM_MATERIAL_ON_SITE'
const cardStyle: React.CSSProperties = { borderRadius: 12, border: 'none', boxShadow: '0 2px 12px rgba(15,45,94,0.08)' }

const TOPICS = [
  { value: 'MATERIAL_DELIVERY_TRACKING', label: 'Material Delivery Tracking' },
  { value: 'TEST_COMMISSIONING', label: 'Test & Commissioning' },
]
const STATUS_OPTIONS = [
  { value: 'IN_TRANSIT', label: 'In transit' },
  { value: 'DELIVERED', label: 'Delivered' },
]
const STATUS_COLOR: Record<string, string> = { IN_TRANSIT: 'orange', DELIVERED: 'green' }
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']

interface TrackRow {
  id: number
  topic: string
  project_code: string
  project_name: string | null
  job_code: string | null
  po_id: number
  po_no: string
  po_line_id: number
  mat_code: string
  description: string
  qty_ordered: number
  qty_shipped: number
  onsite_date: string | null
  delivery_status: string
}
interface POOption { id: number; po_no: string; job_code: string | null }
interface POLine {
  po_line_id: number; line_no: number | null; mat_code: string; description: string
  qty_ordered: number; qty_shipped: number; tracked: boolean
}


// Same local react-resizable pattern as POHistoryPage / PRHistoryPage: only columns that pass width + onResize via
// onHeaderCell get a drag handle.
interface ResizableTitleProps extends React.HTMLAttributes<HTMLElement> {
  onResize?: (e: React.SyntheticEvent, data: ResizeCallbackData) => void
  width?: number
}
const ResizableTitle: React.FC<ResizableTitleProps> = (props) => {
  const { onResize, width, ...restProps } = props
  if (!width || !onResize) return <th {...restProps} />
  return (
    <Resizable
      width={width} height={0} minConstraints={[50, 0]}
      handle={<span className="react-resizable-handle" onClick={(e) => e.stopPropagation()}
        style={{ position: 'absolute', right: -5, bottom: 0, top: 0, width: 10, cursor: 'col-resize', zIndex: 1 }} />}
      onResize={onResize} draggableOpts={{ enableUserSelectHack: false }}
    >
      <th {...restProps} style={{ ...restProps.style, position: 'relative' }} />
    </Resizable>
  )
}

const DEFAULT_COL_WIDTHS: Record<string, number> = {
  action: 84, job: 60, po: 140, project: 340, material: 260, ordered: 100, shipped: 110, onsite: 150, status: 140,
}

const qty = (n?: number) => (n ?? 0).toLocaleString('th-TH', { maximumFractionDigits: 4 })
const ymd = (v: string | null) => (v ? v.slice(0, 10) : null)

// ── Calendar (Perspective 2) ─────────────────────────────────────────────────────────────────────
// A day with deliveries is a filled pill: orange while anything is still in transit, green once all are delivered;
// a small badge shows the number of items. Weekends are muted, today has a ring.
const DAY_TONE = {
  transit: { bg: '#f97316', fg: '#ffffff', badge: '#c2410c' },
  done: { bg: '#16a34a', fg: '#ffffff', badge: '#166534' },
  mixed: { bg: 'linear-gradient(135deg, #f97316 50%, #16a34a 50%)', fg: '#ffffff', badge: '#1e3a8a' },
}
const dayTone = (items: TrackRow[]) => {
  const done = items.filter((x) => x.delivery_status === 'DELIVERED').length
  return done === items.length ? DAY_TONE.done : done === 0 ? DAY_TONE.transit : DAY_TONE.mixed
}
const MONTH_FULL = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม']
const QUARTER_TONE = ['#1d4ed8', '#0e7490', '#6d28d9', '#be185d']
const QUARTER_TINT = ['#eff6ff', '#ecfeff', '#f5f3ff', '#fdf2f8']

const MonthGrid: React.FC<{ year: number; month: number; byDay: Map<string, TrackRow[]>; onPick: (d: string) => void }> = ({ year, month, byDay, onPick }) => {
  const first = dayjs(new Date(year, month, 1))
  const lead = first.day()
  const days = first.daysInMonth()
  const todayKey = dayjs().format('YYYY-MM-DD')
  // always 6 week-rows (42 cells) so every month card has the same height
  const cells: (number | null)[] = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)]
  while (cells.length < 42) cells.push(null)
  return (
    <div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 3, fontSize: 14, textAlign: 'center', marginBottom: 6 }}>
        {['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'].map((d, i) => (
          <div key={d} style={{ color: i === 0 || i === 6 ? '#f87171' : '#94a3b8', fontWeight: 500 }}>{d}</div>
        ))}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 3 }}>
        {cells.map((d, i) => {
          if (d === null) return <div key={`b${i}`} style={{ padding: '8px 0', lineHeight: '22px' }}>&nbsp;</div>
          const key = dayjs(new Date(year, month, d)).format('YYYY-MM-DD')
          const items = byDay.get(key)
          const weekend = (lead + d - 1) % 7 === 0 || (lead + d - 1) % 7 === 6
          const tone = items ? dayTone(items) : null
          return (
            <div
              key={key}
              onClick={items ? () => onPick(key) : undefined}
              title={items ? `${items.length} รายการ — คลิกเพื่อดูรายละเอียด` : undefined}
              style={{
                position: 'relative', textAlign: 'center', padding: '8px 0', borderRadius: 8, fontSize: 16, lineHeight: '22px',
                cursor: items ? 'pointer' : 'default',
                background: tone?.bg,
                boxShadow: tone ? '0 2px 6px rgba(15,45,94,0.22)' : undefined,
                color: tone ? tone.fg : weekend ? '#cbd5e1' : '#334155',
                fontWeight: items ? 700 : 400,
                ...(tone ? {} : key === todayKey ? { boxShadow: 'inset 0 0 0 2px #2563eb', color: '#2563eb', fontWeight: 700 } : {}),
              }}
            >
              {d}
              {items && (
                <span style={{
                  position: 'absolute', top: -5, right: -3, minWidth: 17, height: 17, padding: '0 3px', borderRadius: 9,
                  background: '#fff', color: tone!.badge, border: `1.5px solid ${tone!.badge}`, fontSize: 11, fontWeight: 700, lineHeight: '14px',
                }}>{items.length}</span>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

const MaterialOnSitePage: React.FC = () => {
  const { options: projectOptions, projects } = useProjectOptions({ scope: 'related' })
  const jobNames = useJobTypeNames()
  const { can } = usePermissionContext()
  const canWrite = can(MENU_CODE, 'write')
  const canUpdate = can(MENU_CODE, 'update')
  const canDelete = can(MENU_CODE, 'delete')

  const [topic, setTopic] = useState<string>('MATERIAL_DELIVERY_TRACKING')
  const [project, setProject] = useState<string | undefined>()
  const [job, setJob] = useState<string | undefined>()
  const [perspective, setPerspective] = useState<1 | 2>(1)
  const [year, setYear] = useState<number>(dayjs().year())
  const [rows, setRows] = useState<TrackRow[]>([])
  const [loading, setLoading] = useState(false)
  const [dayModal, setDayModal] = useState<string | null>(null)
  const [editRow, setEditRow] = useState<TrackRow | null>(null)
  const [colW, setColW] = useState<Record<string, number>>(DEFAULT_COL_WIDTHS)

  const jobOptions = useMemo(() => {
    const codes = projects.find((p) => p.project_code === project)?.job_codes ?? []
    return codes.map((c) => ({ value: c, label: jobNames[c] ? `${c} - ${jobNames[c]}` : c }))
  }, [projects, project, jobNames])

  const load = useCallback(async () => {
    if (!project) { setRows([]); return }
    setLoading(true)
    try {
      const res = await api.get('/pm/material-on-site', {
        params: { topic, project_code: project, job_code: job || undefined, year: perspective === 2 ? year : undefined },
      })
      setRows(res.data?.data ?? [])
    } catch (e: any) {
      message.error(e?.response?.data?.message ?? 'โหลดข้อมูลไม่สำเร็จ')
    } finally {
      setLoading(false)
    }
  }, [project, job, topic, perspective, year])
  useEffect(() => { load() }, [load])

  const save = async (r: TrackRow, patch: Partial<Pick<TrackRow, 'onsite_date' | 'delivery_status'>>) => {
    const next = { onsite_date: ymd(r.onsite_date), delivery_status: r.delivery_status, ...patch }
    try {
      await api.put(`/pm/material-on-site/${r.id}`, next)
      setRows((prev) => prev.map((x) => (x.id === r.id ? { ...x, ...next } : x)))
    } catch (e: any) {
      message.error(e?.response?.data?.message ?? 'บันทึกไม่สำเร็จ')
    }
  }

  const remove = (r: TrackRow) => Modal.confirm({
    title: 'ลบรายการนี้?', content: `${r.po_no} · ${r.mat_code}`, okText: 'ลบ', okButtonProps: { danger: true }, cancelText: 'ยกเลิก',
    onOk: async () => {
      try { await api.delete(`/pm/material-on-site/${r.id}`); message.success('ลบแล้ว'); load() }
      catch (e: any) { message.error(e?.response?.data?.message ?? 'ลบไม่สำเร็จ') }
    },
  })

  const baseColumns: ColumnsType<TrackRow> = [
    {
      key: 'action', title: 'Action', width: 84, fixed: 'left' as const, align: 'center' as const,
      render: (_, r) => (
        <Space size={0}>
          {canUpdate && <Button type="text" size="small" icon={<EditOutlined />} title="แก้ไข" onClick={() => setEditRow(r)} />}
          {canDelete && <Button type="text" danger size="small" icon={<DeleteOutlined />} title="ลบ" onClick={() => remove(r)} />}
        </Space>
      ),
    },
    { key: 'job', title: 'Job', dataIndex: 'job_code', width: 60, render: (v) => v ?? '-' },
    { key: 'po', title: 'PO Doc', dataIndex: 'po_no', width: 140 },
    { key: 'project', title: 'Project', width: 340, ellipsis: true, render: (_, r) => { const t = r.project_name ? `${r.project_code} ${r.project_name}` : r.project_code; return <span title={t} style={{ whiteSpace: 'nowrap' }}>{t}</span> } },
    { key: 'material', title: 'Material', width: 260, ellipsis: true, render: (_, r) => <span title={r.description}>{r.description}</span> },
    { key: 'ordered', title: 'Qty. Order', dataIndex: 'qty_ordered', width: 100, align: 'right', render: qty },
    { key: 'shipped', title: 'Qty. Shipped', dataIndex: 'qty_shipped', width: 110, align: 'right', render: qty },
    {
      key: 'onsite', title: 'On site', width: 150,
      render: (_, r) => (
        <DatePicker
          size="small" format="DD/MM/YYYY" value={r.onsite_date ? dayjs(r.onsite_date) : null} disabled={!canUpdate}
          onChange={(d) => save(r, { onsite_date: d ? d.format('YYYY-MM-DD') : null })}
        />
      ),
    },
    {
      key: 'status', title: 'Delivery Status', width: 140,
      render: (_, r) => (
        <Select size="small" style={{ width: 120 }} className={`mos-status mos-status-${r.delivery_status}`} options={STATUS_OPTIONS} value={r.delivery_status} disabled={!canUpdate}
          onChange={(v) => save(r, { delivery_status: v })} />
      ),
    },
  ]

  const columns: ColumnsType<TrackRow> = baseColumns.map((col) => {
    const k = String(col.key)
    return {
      ...col,
      width: colW[k],
      onHeaderCell: () => ({
        width: colW[k],
        onResize: (_e: React.SyntheticEvent, d: ResizeCallbackData) => setColW((prev) => ({ ...prev, [k]: Math.max(50, d.size.width) })),
      }),
    } as ColumnsType<TrackRow>[number]
  })
  const tableWidth = Object.values(colW).reduce((a, b) => a + b, 0)

  const byDay = useMemo(() => {
    const m = new Map<string, TrackRow[]>()
    rows.forEach((r) => { const d = ymd(r.onsite_date); if (d) m.set(d, [...(m.get(d) ?? []), r]) })
    return m
  }, [rows])

  return (
    <div>
      <PageHeader title="Material on Site" subtitle="Material Delivery Tracking" breadcrumbs={[{ title: 'PM' }, { title: 'Project Material Management' }, { title: 'Material on Site' }]} />

      <Card style={{ ...cardStyle, marginBottom: 16 }}>
        <Row gutter={[16, 12]} align="bottom">
          <Col xs={24} md={6}>
            <div style={{ marginBottom: 4 }}>Topic <span style={{ color: '#dc2626' }}>*</span></div>
            <Select style={{ width: '100%' }} options={TOPICS} value={topic} onChange={setTopic} />
          </Col>
          <Col xs={24} md={8}>
            <div style={{ marginBottom: 4 }}>Project <span style={{ color: '#dc2626' }}>*</span></div>
            <Select
              showSearch allowClear style={{ width: '100%' }} placeholder="เลือกโครงการ" options={projectOptions}
              filterOption={projectSelectFilter} value={project}
              onChange={(v) => { setProject(v); setJob(undefined) }}
            />
          </Col>
          <Col xs={24} md={4}>
            <div style={{ marginBottom: 4 }}>Job</div>
            <Select allowClear style={{ width: '100%' }} placeholder="ทุก Part" options={jobOptions} value={job} onChange={setJob} disabled={!project} />
          </Col>
          <Col xs={24} md={4}>
            <div style={{ marginBottom: 4 }}>Perspective <span style={{ color: '#dc2626' }}>*</span></div>
            <Select
              style={{ width: '100%' }} value={perspective} onChange={setPerspective}
              options={[{ value: 1, label: '1 - Table' }, { value: 2, label: '2 - Calendar' }]}
            />
          </Col>
          <Col xs={24} md={2} style={{ textAlign: 'right' }}>
            {canWrite && (
              <AddItemButton topic={topic} project={project} job={job} projectOptions={projectOptions} jobOptions={jobOptions} onSaved={load} />
            )}
          </Col>
        </Row>
      </Card>

      {!project ? (
        <Card style={{ ...cardStyle, textAlign: 'center', color: '#94a3b8' }}>กรุณาเลือก Project เพื่อดูรายการ</Card>
      ) : perspective === 1 ? (
        <Card style={cardStyle} styles={{ body: { padding: 0 } }}>
          <Table rowKey="id" size="small" className="mos-table mos-day-table" loading={loading} columns={columns} dataSource={rows} scroll={{ x: tableWidth }} tableLayout="fixed" components={{ header: { cell: ResizableTitle } }} pagination={{ pageSize: 20, showSizeChanger: false }} />
        </Card>
      ) : (
        <Card style={cardStyle} loading={loading}
          styles={{ title: { overflow: 'visible', whiteSpace: 'normal' } }}
          // year picker and legend share a wrapping title (not `extra`), so the picker stays visible on phones
          title={
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '8px 0' }}>
              <Space wrap>
                <span style={{ fontSize: 18 }}>Calendar Q1–Q4</span>
                <Select value={year} onChange={setYear} style={{ width: 110 }}
                  options={Array.from({ length: 7 }, (_, i) => dayjs().year() - 2 + i).map((y) => ({ value: y, label: y }))} />
              </Space>
              <Space size={14} wrap style={{ fontSize: 14, fontWeight: 400, color: '#64748b' }}>
                  <span><span style={{ display: 'inline-block', width: 14, height: 14, borderRadius: 4, background: DAY_TONE.transit.bg, marginRight: 4, verticalAlign: -2 }} />In transit</span>
                  <span><span style={{ display: 'inline-block', width: 14, height: 14, borderRadius: 4, background: DAY_TONE.done.bg, marginRight: 4, verticalAlign: -2 }} />Delivered</span>
                  <span><span style={{ display: 'inline-block', width: 14, height: 14, borderRadius: 4, background: DAY_TONE.mixed.bg, marginRight: 4, verticalAlign: -2 }} />ทั้งสองสถานะ</span>
                  <span><span style={{ display: 'inline-block', width: 14, height: 14, borderRadius: 4, boxShadow: 'inset 0 0 0 2px #2563eb', marginRight: 4, verticalAlign: -2 }} />วันนี้</span>
              </Space>
            </div>
          }>
          {[0, 1, 2, 3].map((q) => {
            const color = QUARTER_TONE[q]
            const count = rows.filter((r) => { const d = ymd(r.onsite_date); return d && Math.floor(dayjs(d).month() / 3) === q }).length
            return (
              <div key={q} style={{ marginBottom: q === 3 ? 0 : 20, background: QUARTER_TINT[q], borderRadius: 14, padding: 14 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
                  <span style={{ background: color, color: '#fff', fontWeight: 700, fontSize: 16, padding: '2px 14px', borderRadius: 999 }}>Q{q + 1}</span>
                  <span style={{ fontSize: 14, color: '#64748b' }}>{MONTHS[q * 3]} – {MONTHS[q * 3 + 2]}</span>
                  {count > 0 && <span style={{ fontSize: 14, color }}>{count} รายการ</span>}
                  <div style={{ flex: 1, height: 1, background: `linear-gradient(90deg, ${color}55, transparent)` }} />
                </div>
                <Row gutter={[16, 16]}>
                  {[0, 1, 2].map((i) => {
                    const m = q * 3 + i
                    return (
                      <Col xs={24} md={8} key={m}>
                        <div style={{ background: '#fff', borderRadius: 12, overflow: 'hidden', boxShadow: '0 2px 12px rgba(15,45,94,0.12)', border: `1px solid ${color}33`, height: '100%' }}>
                          <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', padding: '8px 14px', background: color, color: '#fff' }}>
                            <span style={{ fontWeight: 700, fontFamily: 'Sarabun', fontSize: 18 }}>{MONTH_FULL[m]}</span>
                            <span style={{ fontSize: 13, opacity: 0.85 }}>{MONTHS[m]} {year}</span>
                          </div>
                          <div style={{ padding: '10px 12px 12px' }}>
                          <MonthGrid year={year} month={m} byDay={byDay} onPick={setDayModal} />
                          </div>
                        </div>
                      </Col>
                    )
                  })}
                </Row>
              </div>
            )
          })}
        </Card>
      )}

      <EditItemModal row={editRow} onClose={() => setEditRow(null)} onSave={async (patch) => { if (editRow) { await save(editRow, patch); setEditRow(null) } }} />

      <Modal open={!!dayModal} onCancel={() => setDayModal(null)} title={dayModal ? `ส่งของเข้าไซต์ ${dayjs(dayModal).format('DD/MM/YYYY')}` : ''}
        footer={<Button onClick={() => setDayModal(null)}>Close</Button>} width={760}>
        <Table rowKey="id" size="small" pagination={false} className="mos-day-table" dataSource={dayModal ? byDay.get(dayModal) ?? [] : []} columns={[
          { title: 'Material', render: (_: unknown, r: TrackRow) => r.description },
          { title: 'Qty. PO', dataIndex: 'qty_ordered', align: 'right' as const, width: 100, render: qty },
          { title: 'Qty IC', dataIndex: 'qty_shipped', align: 'right' as const, width: 100, render: qty },
          { title: 'Delivery S.', dataIndex: 'delivery_status', width: 120, render: (v: string) => <Tag color={STATUS_COLOR[v]}>{STATUS_OPTIONS.find((o) => o.value === v)?.label ?? v}</Tag> },
        ]} />
      </Modal>
    </div>
  )
}


// ── Edit (Action) ────────────────────────────────────────────────────────────────────────────────
const EditItemModal: React.FC<{
  row: TrackRow | null; onClose: () => void
  onSave: (patch: { onsite_date: string | null; delivery_status: string }) => Promise<void>
}> = ({ row, onClose, onSave }) => {
  const [date, setDate] = useState<dayjs.Dayjs | null>(null)
  const [status, setStatus] = useState('IN_TRANSIT')
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    if (row) { setDate(row.onsite_date ? dayjs(row.onsite_date) : null); setStatus(row.delivery_status) }
  }, [row])
  const ro = (v: string) => <Input readOnly value={v} style={roStyle} />
  return (
    <Modal open={!!row} onCancel={onClose} title="แก้ไขรายการ" width={640} destroyOnClose
      footer={<Space><Button onClick={onClose}>CANCEL</Button>
        <Button type="primary" loading={saving} onClick={async () => { setSaving(true); try { await onSave({ onsite_date: date ? date.format('YYYY-MM-DD') : null, delivery_status: status }) } finally { setSaving(false) } }}>SAVE</Button></Space>}>
      {row && (
        <Form layout="vertical">
          <Row gutter={16}>
            <Col span={8}><Form.Item label="Project">{ro(row.project_name ? `${row.project_code} ${row.project_name}` : row.project_code)}</Form.Item></Col>
            <Col span={8}><Form.Item label="Job">{ro(row.job_code ?? '-')}</Form.Item></Col>
            <Col span={8}><Form.Item label="Ref. PO">{ro(row.po_no)}</Form.Item></Col>
            <Col span={8}><Form.Item label="Mat C.">{ro(row.mat_code)}</Form.Item></Col>
            <Col span={16}><Form.Item label="Description">{ro(row.description)}</Form.Item></Col>
            <Col span={8}><Form.Item label="Qty. Order (PO)">{ro(qty(row.qty_ordered))}</Form.Item></Col>
            <Col span={8}><Form.Item label="Qty. Shipped (IC)">{ro(qty(row.qty_shipped))}</Form.Item></Col>
            <Col span={8} />
            <Col span={8}><Form.Item label="On site" style={{ marginBottom: 0 }}><DatePicker format="DD/MM/YYYY" style={{ width: '100%' }} value={date} onChange={setDate} /></Form.Item></Col>
            <Col span={8}><Form.Item label="Delivery Status" style={{ marginBottom: 0 }}><Select options={STATUS_OPTIONS} value={status} onChange={setStatus} /></Form.Item></Col>
          </Row>
        </Form>
      )}
    </Modal>
  )
}

// ── Add Item ─────────────────────────────────────────────────────────────────────────────────────
// Ref. PO is picked in a dialog (like PO create picking a PR): choose the PO, tick the items, and every ticked item
// becomes one row (Mat Code / Description / Qty. Order / Qty. Shipped) in the Add Item dialog.
interface AddProps {
  topic: string; project?: string; job?: string
  projectOptions: { value: string; label: string; name: string }[]
  jobOptions: { value: string; label: string }[]
  onSaved: () => void
}

const PoLinePickerModal: React.FC<{
  open: boolean; topic: string; project?: string; job?: string; currentPoId?: number; currentIds: number[]
  onClose: () => void; onConfirm: (po: POOption, lines: POLine[]) => void
}> = ({ open, topic, project, job, currentPoId, currentIds, onClose, onConfirm }) => {
  const [pos, setPos] = useState<POOption[]>([])
  const [poId, setPoId] = useState<number | undefined>()
  const [lines, setLines] = useState<POLine[]>([])
  const [picked, setPicked] = useState<number[]>([])
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!open) return
    setPoId(currentPoId); setPicked(currentIds)
    if (!project) { setPos([]); return }
    api.get('/pm/material-on-site/pos', { params: { project_code: project, job_code: job || undefined } })
      .then((r) => setPos(r.data?.data ?? [])).catch(() => setPos([]))
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open || !poId) { setLines([]); return }
    setLoading(true)
    api.get(`/pm/material-on-site/pos/${poId}/lines`, { params: { topic } })
      .then((r) => setLines(r.data?.data ?? [])).catch(() => setLines([])).finally(() => setLoading(false))
  }, [open, poId, topic])

  const free = lines.filter((l) => !l.tracked)
  const confirm = () => {
    const po = pos.find((p) => p.id === poId)
    if (po) onConfirm(po, lines.filter((l) => picked.includes(l.po_line_id)))
  }

  return (
    <Modal open={open} onCancel={onClose} title="เลือกรายการจาก PO" width={860} destroyOnClose
      footer={<Space>
        <Button onClick={onClose}>ยกเลิก</Button>
        <Button type="primary" disabled={!poId || picked.length === 0} onClick={confirm}>เลือก ({picked.length})</Button>
      </Space>}>
      <div style={{ marginBottom: 12 }}>
        <span style={{ marginRight: 8 }}>Ref. PO</span>
        <Select showSearch optionFilterProp="label" style={{ width: 280 }} placeholder="เลือก PO" value={poId}
          options={pos.map((p) => ({ value: p.id, label: p.po_no }))}
          onChange={(v) => { setPoId(v); setPicked([]) }} />
      </div>
      <Table<POLine> rowKey="po_line_id" size="small" loading={loading} pagination={false} scroll={{ y: 360 }}
        dataSource={lines}
        rowSelection={{
          selectedRowKeys: picked,
          onChange: (keys) => setPicked(keys as number[]),
          getCheckboxProps: (l) => ({ disabled: l.tracked }),
          columnTitle: free.length === 0 ? '' : undefined,
        }}
        columns={[
          { title: 'ลำดับ', dataIndex: 'line_no', width: 70 },
          { title: 'Mat Code', dataIndex: 'mat_code', width: 150, render: (v: string) => <b style={{ color: '#1d4ed8' }}>{v}</b> },
          { title: 'Description', dataIndex: 'description' },
          { title: 'Qty. Order (PO)', dataIndex: 'qty_ordered', align: 'right' as const, width: 130, render: qty },
          { title: 'Qty. Shipped (IC)', dataIndex: 'qty_shipped', align: 'right' as const, width: 140, render: qty },
          { title: '', dataIndex: 'tracked', width: 90, render: (t: boolean) => (t ? <Tag>เพิ่มแล้ว</Tag> : null) },
        ]}
        locale={{ emptyText: poId ? 'ไม่มีรายการ' : 'กรุณาเลือก PO' }} />
    </Modal>
  )
}

const AddItemButton: React.FC<AddProps> = ({ topic, project, job, projectOptions, jobOptions, onSaved }) => {
  const [open, setOpen] = useState(false)
  const [pick, setPick] = useState(false)
  const [form] = Form.useForm()
  const [po, setPo] = useState<POOption | null>(null)
  const [lines, setLines] = useState<POLine[]>([])
  const [saving, setSaving] = useState(false)
  const fProject = Form.useWatch('project_code', form)
  const fJob = Form.useWatch('job_code', form)

  useEffect(() => {
    if (!open) return
    form.resetFields()
    form.setFieldsValue({ project_code: project, job_code: job })
    setPo(null); setLines([])
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  const clearPo = () => { setPo(null); setLines([]) }

  const submit = async () => {
    await form.validateFields()
    if (lines.length === 0) { message.warning('กรุณาเลือก Ref. PO และรายการวัสดุ'); return }
    setSaving(true)
    try {
      await api.post('/pm/material-on-site', { topic, po_line_ids: lines.map((l) => l.po_line_id), onsite_date: null, delivery_status: 'IN_TRANSIT' })
      message.success(`เพิ่ม ${lines.length} รายการแล้ว`)
      setOpen(false)
      onSaved()
    } catch (e: any) {
      message.error(e?.response?.data?.message ?? 'บันทึกไม่สำเร็จ')
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <Button type="primary" icon={<PlusOutlined />} onClick={() => setOpen(true)} disabled={!project}>Add Item</Button>
      <Modal open={open} onCancel={() => setOpen(false)} title="Add Item" width={820} destroyOnClose
        footer={<Space><Button onClick={() => setOpen(false)}>CANCEL</Button><Button type="primary" loading={saving} onClick={submit}>SAVE</Button></Space>}>
        <Form form={form} layout="vertical">
          <Row gutter={16}>
            <Col span={8}>
              <Form.Item name="project_code" label="Project" rules={[{ required: true, message: 'เลือกโครงการ' }]}>
                <Select showSearch options={projectOptions} filterOption={projectSelectFilter} onChange={() => { form.setFieldsValue({ job_code: undefined }); clearPo() }} />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="job_code" label="Job">
                <Select allowClear options={jobOptions} placeholder="ทุก Part" onChange={clearPo} />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item label="Ref. PO">
                <Input readOnly value={po?.po_no ?? ''} placeholder="คลิกเพื่อเลือก PO และรายการ" style={{ ...roStyle, cursor: 'pointer' }}
                  suffix={<SearchOutlined />} onClick={() => fProject && setPick(true)} />
              </Form.Item>
            </Col>
          </Row>
          {lines.length === 0 && (
            <div style={{ color: '#94a3b8', textAlign: 'center', padding: 16 }}>ยังไม่ได้เลือกรายการ — คลิกช่อง Ref. PO เพื่อเลือก PO และรายการวัสดุ</div>
          )}
          {lines.map((l, i) => (
            <div key={l.po_line_id} style={{ borderTop: i === 0 ? undefined : '1px dashed #cbd5e1', paddingTop: i === 0 ? 0 : 12, marginTop: i === 0 ? 0 : 12, position: 'relative' }}>
              {lines.length > 1 && (
                <Button type="text" danger size="small" icon={<DeleteOutlined />} title="เอารายการนี้ออก"
                  style={{ position: 'absolute', right: 0, top: i === 0 ? -4 : 8 }}
                  onClick={() => setLines((p) => p.filter((x) => x.po_line_id !== l.po_line_id))} />
              )}
              <Row gutter={16}>
                <Col span={8}><Form.Item label="Mat C."><Input readOnly value={l.mat_code} style={roStyle} /></Form.Item></Col>
                <Col span={16}><Form.Item label="Description"><Input readOnly value={l.description} style={roStyle} /></Form.Item></Col>
              </Row>
              <Row gutter={16}>
                <Col span={8}><Form.Item label="Qty. Order (PO)" style={{ marginBottom: 0 }}><Input readOnly value={qty(l.qty_ordered)} style={roStyle} /></Form.Item></Col>
                <Col span={8}><Form.Item label="Qty. Shipped (IC)" style={{ marginBottom: 0 }}><Input readOnly value={qty(l.qty_shipped)} style={roStyle} /></Form.Item></Col>
              </Row>
            </div>
          ))}
        </Form>
      </Modal>
      <PoLinePickerModal open={pick} topic={topic} project={fProject} job={fJob} currentPoId={po?.id} currentIds={lines.map((l) => l.po_line_id)}
        onClose={() => setPick(false)} onConfirm={(p, ls) => { setPo(p); setLines(ls); setPick(false) }} />
    </>
  )
}
const roStyle: React.CSSProperties = { background: '#e6f7f7' }

export default MaterialOnSitePage
