import React, { useEffect, useMemo, useState } from 'react'
import { Modal, Input, Button, Checkbox, Collapse, Empty, Spin, message } from 'antd'
import { PrinterOutlined, SearchOutlined } from '@ant-design/icons'
import axios from 'axios'
import dayjs from 'dayjs'
import { useAppSelector } from '@/store'
import { WORK_GROUPS } from './MemoPDItemsTab'
import MemoPDSummaryPrint, { type MemoPDSummaryData, type MemoPDSummaryRow } from './MemoPDSummaryPrint'

// Opened from the status page: pick whole approved Memo PDs or single items inside them, then print their lines merged by material + department (+ unit, so quantities of
// different units are never added together).

const BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8080/api/v1'

interface Doc { id: number; memo_pd_no: string; project_code: string; project_name?: string | null; job_code?: string | null }

const num = (n: number) => n.toLocaleString('th-TH', { maximumFractionDigits: 4 })

// quantities kept per unit (kg / m): "28.03 kg. + 6 m."
type ByUnit = Map<string, number>
const addTo = (m: ByUnit, n?: number | null, unit?: string | null) => {
  if (n != null) m.set(unit ?? '', (m.get(unit ?? '') ?? 0) + n)
}
const showByUnit = (m: ByUnit) => [...m].map(([u, n]) => `${num(n)}${u ? ` ${u}.` : ''}`).join(' + ')

const day = (v?: string | null) => (v ? dayjs(v).format('DD/MM/YYYY') : '')
// the value all picked documents agree on, otherwise blank
const shared = (docs: any[], pick: (d: any) => string | null | undefined) => {
  const values = new Set(docs.map((d) => pick(d) ?? ''))
  return values.size === 1 ? [...values][0] : ''
}

const buildSummary = (docs: any[]): MemoPDSummaryData => {
  const groups = new Map<string, {
    memoNos: Set<string>; desc: string; qty: number; unit: string; dept: string; order: number
    fullWeight: ByUnit; scrapPlan: ByUnit; scrapQty: ByUnit
  }>()
  const total = { fullWeight: new Map() as ByUnit, scrapPlan: new Map() as ByUnit, scrapQty: new Map() as ByUnit }
  docs.forEach((d) => (d.items ?? []).forEach((it: any) => {
    const key = JSON.stringify([it.mat_code || it.mat_name, it.dept_code ?? '', it.unit ?? ''])
    let g = groups.get(key)
    if (!g) {
      const idx = WORK_GROUPS.findIndex((w) => w.value === it.dept_code)
      g = {
        memoNos: new Set(), desc: it.mat_name, qty: 0, unit: it.unit ?? '', dept: WORK_GROUPS[idx]?.label ?? '',
        order: idx < 0 ? WORK_GROUPS.length : idx, fullWeight: new Map(), scrapPlan: new Map(), scrapQty: new Map(),
      }
      groups.set(key, g)
    }
    g.memoNos.add(d.memo_pd_no)
    g.qty += Number(it.qty) || 0
    if (it.item_type !== 'SUPPORT_FITTING') {
      for (const t of [g, total]) {
        addTo(t.fullWeight, it.full_weight, it.full_weight_unit ?? it.net_bom_unit)
        addTo(t.scrapPlan, it.scrap_qty_plan, it.scrap_qty_plan_unit ?? it.full_weight_unit ?? it.net_bom_unit)
        addTo(t.scrapQty, it.scrap_qty, it.scrap_qty_unit ?? it.net_bom_unit)
      }
    }
  }))
  const rows: MemoPDSummaryRow[] = [...groups.values()]
    .sort((a, b) => a.order - b.order) // by department; first appearance within one
    .map((g, i) => ({
      no: i + 1, memoNos: [...g.memoNos], desc: g.desc, qty: num(g.qty), unit: g.unit, dept: g.dept,
      fullWeight: showByUnit(g.fullWeight), scrapPlan: showByUnit(g.scrapPlan), scrapQty: showByUnit(g.scrapQty),
    }))
  const projects = new Set(docs.map((d) => (d.project_name ? `${d.project_code} — ${d.project_name}` : d.project_code)))
  return { projects: [...projects].join(', '), memoNos: docs.map((d) => d.memo_pd_no).join(', '), rows,
    sign: {
      requesterName: shared(docs, (d) => d.delivery_place), // delivery_place holds ผู้ขอผลิตชิ้นงาน
      preparedBy: shared(docs, (d) => d.requested_by_name),
      preparedById: shared(docs, (d) => d.requested_by_username),
      approverName: shared(docs, (d) => d.approver_name),
      approverId: shared(docs, (d) => d.approver_username),
      createdAt: shared(docs, (d) => day(d.created_at)),
      approvedAt: shared(docs, (d) => day(d.approved_at)),
    },
    totals: { fullWeight: showByUnit(total.fullWeight), scrapPlan: showByUnit(total.scrapPlan), scrapQty: showByUnit(total.scrapQty) },
  }
}

const itemKey = (docId: number, it: any) => `${docId}:${it.id}`

const MemoPDSummaryModal: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  const accessToken = useAppSelector((s) => s.auth.tokens?.accessToken)
  const [docs, setDocs] = useState<(Doc & { items?: any[] })[]>([]) // approved Memo PDs with their items
  const [selected, setSelected] = useState<Set<string>>(new Set()) // item keys
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(false)
  const [printData, setPrintData] = useState<MemoPDSummaryData | null>(null)

  const headers = useMemo(() => ({ Authorization: `Bearer ${accessToken}` }), [accessToken])

  useEffect(() => {
    if (!open) return
    let cancelled = false
    setSelected(new Set())
    setSearch('')
    setLoading(true)
    const load = async () => {
      const list: Doc[] = (await axios.get(`${BASE_URL}/memo-pd`, { headers, params: { status: 'APPROVED', limit: 200 } })).data?.data ?? []
      const full: any[] = []
      for (let i = 0; i < list.length; i += 10) { // the list has no items: read the documents, 10 at a time
        full.push(...await Promise.all(list.slice(i, i + 10).map((d) => axios.get(`${BASE_URL}/memo-pd/${d.id}`, { headers }).then((res) => res.data?.data))))
        if (cancelled) return
      }
      setDocs(full.filter((d) => d && d.status === 'APPROVED'))
    }
    load()
      .catch((err) => { if (!cancelled) { setDocs([]); message.error(err?.response?.data?.message || 'โหลดรายการ Memo PD ไม่สำเร็จ') } })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [open, headers])

  const filtered = docs.filter((d) => `${d.memo_pd_no} ${d.project_code} ${d.project_name ?? ''}`.toLowerCase().includes(search.trim().toLowerCase()))

  const toggle = (keys: string[], on: boolean) => setSelected((prev) => {
    const next = new Set(prev)
    keys.forEach((k) => (on ? next.add(k) : next.delete(k)))
    return next
  })

  const print = () => {
    const picked = [...docs]
      .sort((a, b) => a.id - b.id)
      .map((d) => ({ ...d, items: (d.items ?? []).filter((it) => selected.has(itemKey(d.id, it))) }))
      .filter((d) => d.items.length > 0)
    onClose()
    setPrintData(buildSummary(picked))
  }

  return (
    <>
      <Modal
        open={open}
        title="ใบตรวจ Scrap — เลือก Memo PD หรือรายการที่ต้องการ"
        width={760}
        onCancel={onClose}
        footer={[
          <Button key="c" onClick={onClose}>ปิด</Button>,
          <Button key="p" type="primary" icon={<PrinterOutlined />} disabled={!selected.size} onClick={print}>
            พิมพ์ ({selected.size} รายการ)
          </Button>,
        ]}
      >
        <Input allowClear prefix={<SearchOutlined />} placeholder="ค้นหาเลขที่ Memo PD / โครงการ" value={search}
          onChange={(e) => setSearch(e.target.value)} style={{ marginBottom: 8 }} />
        <Spin spinning={loading}>
          <div style={{ maxHeight: 420, overflowY: 'auto' }}>
            {filtered.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={loading ? 'กำลังโหลด' : 'ไม่มีใบที่อนุมัติแล้ว'} />
            ) : (
              <Collapse
                size="small"
                style={{ background: '#e6f4ff', borderColor: '#91caff' }} // light blue header per Memo PD; its items stay white
                items={filtered.map((d) => {
                  const keys = (d.items ?? []).map((it) => itemKey(d.id, it))
                  const count = keys.filter((k) => selected.has(k)).length
                  return {
                    key: String(d.id),
                    label: (
                      <span onClick={(e) => e.stopPropagation()}>
                        <Checkbox
                          disabled={!keys.length}
                          checked={keys.length > 0 && count === keys.length}
                          indeterminate={count > 0 && count < keys.length}
                          onChange={(e) => toggle(keys, e.target.checked)}
                        >
                          <b>{d.memo_pd_no}</b> {d.project_code} {d.project_name ?? ''} ({count}/{keys.length} รายการ)
                        </Checkbox>
                      </span>
                    ),
                    children: (d.items ?? []).map((it) => {
                      const key = itemKey(d.id, it)
                      const dept = WORK_GROUPS.find((w) => w.value === it.dept_code)?.label
                      return (
                        <div key={key} style={{ padding: '2px 0 2px 48px' }}> {/* indented under its Memo PD's checkbox */}
                          <Checkbox checked={selected.has(key)} onChange={(e) => toggle([key], e.target.checked)}>
                            {it.mat_name} — {num(Number(it.qty) || 0)} {it.unit}{dept ? ` · ${dept}` : ''}
                          </Checkbox>
                        </div>
                      )
                    }),
                  }
                })}
              />
            )}
          </div>
        </Spin>
        <div style={{ fontSize: 12, color: '#6b7280', marginTop: 8 }}>
          ติ๊กที่หัวใบเพื่อเลือกทั้งใบ หรือเปิดใบแล้วติ๊กเฉพาะรายการ · วัสดุและแผนกเดียวกันจะถูกรวมเป็นบรรทัดเดียว
        </div>
      </Modal>
      {printData && <MemoPDSummaryPrint data={printData} onReady={() => { window.print(); setPrintData(null) }} />}
    </>
  )
}

export default MemoPDSummaryModal
