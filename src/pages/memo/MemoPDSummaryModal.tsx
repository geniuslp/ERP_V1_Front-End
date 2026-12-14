import React, { useEffect, useMemo, useState } from 'react'
import { Modal, Input, Button, Checkbox, Collapse, Empty, Spin, Tag, message } from 'antd'
import { PrinterOutlined, SearchOutlined } from '@ant-design/icons'
import axios from 'axios'
import dayjs from 'dayjs'
import { useAppSelector } from '@/store'
import { WORK_GROUPS } from './MemoPDItemsTab'
import MemoPDSummaryPrint, { type MemoPDSummaryData, type MemoPDSummaryRow } from './MemoPDSummaryPrint'

// Opened from the status page: pick whole approved Memo PDs or single items inside them, then print their lines merged by material + department (+ unit, so quantities of
// different units are never added together).

const BASE_URL = (import.meta as any).env?.VITE_API_URL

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

const buildSummary = (docs: any[], byMemo = false): MemoPDSummaryData => {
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
  // by-Memo layout: every picked item is its own line, in Memo order, numbered by Memo
  const memoRows: MemoPDSummaryRow[] = docs.flatMap((d, di) => {
    const sub = { fullWeight: new Map() as ByUnit, scrapPlan: new Map() as ByUnit, scrapQty: new Map() as ByUnit }
    const lines = (d.items ?? []).map((it: any) => {
    const fw: ByUnit = new Map(), sp: ByUnit = new Map(), sq: ByUnit = new Map()
    if (it.item_type !== 'SUPPORT_FITTING') {
      addTo(fw, it.full_weight, it.full_weight_unit ?? it.net_bom_unit)
      addTo(sp, it.scrap_qty_plan, it.scrap_qty_plan_unit ?? it.full_weight_unit ?? it.net_bom_unit)
      addTo(sq, it.scrap_qty, it.scrap_qty_unit ?? it.net_bom_unit)
      addTo(sub.fullWeight, it.full_weight, it.full_weight_unit ?? it.net_bom_unit)
      addTo(sub.scrapPlan, it.scrap_qty_plan, it.scrap_qty_plan_unit ?? it.full_weight_unit ?? it.net_bom_unit)
      addTo(sub.scrapQty, it.scrap_qty, it.scrap_qty_unit ?? it.net_bom_unit)
    }
    return {
      no: di + 1, memoNos: [d.memo_pd_no], desc: it.mat_name, qty: num(Number(it.qty) || 0), unit: it.unit ?? '',
      dept: WORK_GROUPS.find((w) => w.value === it.dept_code)?.label ?? '',
      fullWeight: showByUnit(fw), scrapPlan: showByUnit(sp), scrapQty: showByUnit(sq),
    } as MemoPDSummaryRow
    })
    // "รวม" of this Memo's weights sits on its last line, printed right after it, before the next Memo
    if (lines.length) lines[lines.length - 1].memoTotal = {
      fullWeight: showByUnit(sub.fullWeight), scrapPlan: showByUnit(sub.scrapPlan), scrapQty: showByUnit(sub.scrapQty),
    }
    return lines
  })
  const rows: MemoPDSummaryRow[] = byMemo ? memoRows : [...groups.values()]
    .sort((a, b) => a.order - b.order) // by department; first appearance within one
    .map((g, i) => ({
      no: i + 1, memoNos: [...g.memoNos], desc: g.desc, qty: num(g.qty), unit: g.unit, dept: g.dept,
      fullWeight: showByUnit(g.fullWeight), scrapPlan: showByUnit(g.scrapPlan), scrapQty: showByUnit(g.scrapQty),
    }))
  const projects = new Set(docs.map((d) => (d.project_name ? `${d.project_code} — ${d.project_name}` : d.project_code)))
  return { byMemo, projects: [...projects].join(', '), memoNos: docs.map((d) => d.memo_pd_no).join(', '), rows,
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

// Support fitting rows have no Step 3 at all: complete automatically, shown grey as Completed, never selectable
const isLocked = (it: any) => it.item_type === 'SUPPORT_FITTING'
// already on a printed ใบตรวจ Scrap: only a hint — it can be printed again until block 3 is filled in
const isPrinted = (it: any) => !!it.scrap_sheet_printed_at
// every METAL row has its block 3 (Step 3 finished, the document moved on to Step 4): the document no longer belongs here.
// A document with only support fittings has nothing to fill, so it is finished as well.
const isFinished = (d: any) =>
  (d.items ?? []).filter((it: any) => it.item_type === 'METAL').every((it: any) => it.used_qty != null && it.scrap_qty != null)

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
      setDocs(full.filter((d) => d && d.status === 'APPROVED' && !isFinished(d)))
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

  const print = (byMemo: boolean) => {
    const picked = [...docs]
      .sort((a, b) => a.id - b.id)
      .map((d) => ({ ...d, items: (d.items ?? []).filter((it) => selected.has(itemKey(d.id, it))) }))
      .filter((d) => d.items.length > 0)
    const ids = picked.flatMap((d) => d.items.map((it: any) => it.id))
    // remember the items as printed (the sheet itself does not wait for this)
    axios.put(`${BASE_URL}/memo-pd/scrap-sheet-printed`, { item_ids: ids }, { headers })
      .catch(() => message.warning('พิมพ์ได้ แต่บันทึกสถานะ "พิมพ์แล้ว" ไม่สำเร็จ'))
    onClose()
    setPrintData(buildSummary(picked, byMemo))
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
          <Button key="m" icon={<PrinterOutlined />} disabled={!selected.size} onClick={() => print(true)}>
            พิมพ์แยกตาม Memo ({selected.size} รายการ)
          </Button>,
          <Button key="p" type="primary" icon={<PrinterOutlined />} disabled={!selected.size} onClick={() => print(false)}>
            พิมพ์รวม Item ({selected.size} รายการ)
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
                  const keys = (d.items ?? []).filter((it) => !isLocked(it)).map((it) => itemKey(d.id, it)) // only the ones still pickable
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
                          <b>{d.memo_pd_no}</b> {d.project_code} {d.project_name ?? ''} ({count}/{keys.length} รายการ){keys.length < (d.items ?? []).length && (
                            <span style={{ color: '#9ca3af' }}> · พิมพ์แล้ว {(d.items ?? []).filter(isPrinted).length}</span>
                          )}
                        </Checkbox>
                      </span>
                    ),
                    children: (d.items ?? []).map((it) => {
                      const key = itemKey(d.id, it)
                      const dept = WORK_GROUPS.find((w) => w.value === it.dept_code)?.label
                      const locked = isLocked(it)
                      return (
                        <div
                          key={key}
                          style={{
                            padding: '2px 8px 2px 48px', // indented under its Memo PD's checkbox
                            background: locked ? '#f3f4f6' : undefined, color: locked ? '#9ca3af' : undefined,
                            display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8,
                          }}
                        >
                          <Checkbox disabled={locked} checked={!locked && selected.has(key)} onChange={(e) => toggle([key], e.target.checked)}>
                            <span style={{ color: locked ? '#9ca3af' : undefined }}>
                              {it.mat_name} — {num(Number(it.qty) || 0)} {it.unit}{dept ? ` · ${dept}` : ''}
                            </span>
                          </Checkbox>
                          {locked ? <Tag style={{ margin: 0 }}>Completed</Tag> : isPrinted(it) && <Tag color="blue" style={{ margin: 0 }}>พิมพ์แล้ว</Tag>}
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
          ติ๊กที่หัวใบเพื่อเลือกทั้งใบ หรือเปิดใบแล้วติ๊กเฉพาะรายการ · แบบรวม Item: วัสดุและแผนกเดียวกันรวมเป็นบรรทัดเดียว · แบบแยกตาม Memo: ไม่รวมข้ามใบ · พิมพ์ซ้ำได้จนกว่าจะกรอก block 3 ครบ · Support fitting เสร็จอัตโนมัติ เลือกไม่ได้ · ใบที่กรอก Scrap ครบแล้วจะไม่แสดงที่นี่
        </div>
      </Modal>
      {printData && <MemoPDSummaryPrint data={printData} onReady={() => { window.print(); setPrintData(null) }} />}
    </>
  )
}

export default MemoPDSummaryModal
