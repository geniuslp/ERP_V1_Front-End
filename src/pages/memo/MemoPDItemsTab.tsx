import React, { useMemo, useState } from 'react'
import { Button, Card, Col, ConfigProvider, Form, Grid, Input, InputNumber, Modal, Row, Select, Space, Switch, Table, Tag, Tooltip } from 'antd'
import { DeleteOutlined, EditOutlined, EyeOutlined, PlusOutlined, SearchOutlined } from '@ant-design/icons'
import { Resizable, type ResizeCallbackData } from 'react-resizable'
import 'react-resizable/css/styles.css'
import MaterialPickerModal from '@/components/common/MaterialPickerModal'

// DRAFT 1 of tab "รายละเอียดสินค้า" of Memo PD (1.2), built from the owner's sketch. UI only (no API yet).
// Formulas (owner's numbering: 3 = ปริมาณตามแบบ Net Bom, 5 = % เผื่อ Qty. + Scrap):
//   Scrap Qty. (7)    = น้ำหนักเต็ม - 3                  (auto-filled, can be typed over)
//   % เผื่อ (5)       = (น้ำหนักเต็ม - 3) / 3 x 100   (auto)
//   F (% Scrap จริง)  = A / B, A = Qty ที่เบิกใช้, B = Scrap Qty ที่เกิดจริง (filled later by IC)  (auto, not x 100)

export type PDItemType = 'METAL' | 'SUPPORT_FITTING'

export interface PDItem {
  id?: number // server id of a saved item (needed to set the department at approval)
  key: string
  item_type: PDItemType // METAL needs blocks 2 + 3; SUPPORT_FITTING has neither
  mat_code: string
  mat_name: string
  qty: number
  unit: string
  net_bom?: number
  net_bom_unit?: string
  scrap_qty_plan?: number // 7 — Scrap Qty., filled with full_weight - 3, editable
  scrap_qty_plan_unit?: string
  full_weight?: number // น้ำหนักเต็ม
  full_weight_unit?: string
  scrap_pct?: number // 5 — computed = (full_weight - 3) / 3 x 100
  dept_code?: string // แผนกที่รับผิดชอบ
  // filled later by IC (bottom box of the sketch)
  used_qty?: number // A
  used_qty_unit?: string
  scrap_qty?: number // B
  scrap_qty_unit?: string
  scrap_actual_unit?: string // unit picked next to % Scrap จริง
  scrap_note?: string
  rejected_at?: string | null // rejected from the PR page: waits for the manager to remove it
  reject_reason?: string | null
  received?: boolean // this row's goods are in (server-computed): its block 3 can be recorded without waiting for the other rows
}

// "แผนกที่รับผิดชอบ": fixed list of production work groups (stored in dept_code, see migration 087)
export const WORK_GROUPS = [
  { value: 'CUT_BEND_PUNCH', label: 'งานตัด พับ พันช์' },
  { value: 'TURN_SAW_DRILL', label: 'งานกลึง เลื่อย เจาะ' },
  { value: 'ASSEMBLE_WELD_GRIND', label: 'งานประกอบ เชื่อม เจียร์' },
  { value: 'PAINT', label: 'งานทำสี' },
  { value: 'ASSEMBLE_TEST', label: 'งานประกอบ ทดสอบ' },
]
const NET_BOM_UNITS = [{ value: 'kg', label: 'KG (กิโลกรัม)' }, { value: 'm', label: 'M (เมตร)' }]
const SHORT_UNITS = [{ value: 'kg', label: 'KG' }, { value: 'm', label: 'M' }]
const money = (n: number) => n.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

// rows saved before น้ำหนักเต็ม existed have no full_weight: keep showing their stored scrap_pct
export const calcScrapPct = (r: Pick<PDItem, 'net_bom' | 'full_weight' | 'scrap_pct'>): number => {
  if (r.full_weight == null) return r.scrap_pct ?? 0
  return (r.net_bom ?? 0) > 0 ? ((r.full_weight - (r.net_bom ?? 0)) / (r.net_bom ?? 0)) * 100 : 0
}
// scrap_qty / used_qty x 100 (actual scrap over qty issued, owner 2026-12-09)
export const calcScrapPctActual = (r: Pick<PDItem, 'used_qty' | 'scrap_qty'>): number | null =>
  r.used_qty != null && r.scrap_qty != null && r.used_qty > 0 ? (r.scrap_qty / r.used_qty) * 100 : null
const isMetalRow = (r: Pick<PDItem, 'item_type'>) => r.item_type !== 'SUPPORT_FITTING'
const METAL_ONLY_FIELDS = ['net_bom', 'net_bom_unit', 'scrap_qty_plan', 'scrap_qty_plan_unit', 'full_weight', 'full_weight_unit', 'scrap_pct', 'dept_code', 'used_qty', 'used_qty_unit', 'scrap_qty', 'scrap_qty_unit', 'scrap_actual_unit', 'scrap_note'] as const

// Switch like the PR "ตัดสต็อก" one (green / red) with a label on each side: Metal (on, green) | Support Fitting (off, red).
const TypeToggle: React.FC<{ value?: PDItemType; onChange?: (v: PDItemType) => void; disabled?: boolean }> = ({ value, onChange, disabled }) => {
  const metal = value !== 'SUPPORT_FITTING'
  const label = (active: boolean, color: string): React.CSSProperties => ({
    fontSize: 14, fontWeight: active ? 700 : 400, color: active ? color : '#9ca3af', transition: 'color .2s',
  })
  return (
    <Space size={12} align="center">
      <span style={label(metal, '#16a34a')}>Metal</span>
      <Switch
        checked={metal}
        disabled={disabled}
        onChange={(c) => onChange?.(c ? 'METAL' : 'SUPPORT_FITTING')}
        style={{ backgroundColor: metal ? '#16a34a' : '#dc2626' }}
      />
      <span style={label(!metal, '#dc2626')}>Support Fitting</span>
    </Space>
  )
}

const cardStyle: React.CSSProperties = { borderRadius: 12, border: 'none', boxShadow: '0 2px 12px rgba(15,45,94,0.08)' }
// 3 blocks in the add-item modal, each with its own coloured left edge
const blockStyle = (color: string): React.CSSProperties => ({
  borderRadius: 10, border: '1px solid #e5e7eb', borderLeft: `5px solid ${color}`, boxShadow: 'none', marginBottom: 12,
})
const BLOCK_MATERIAL = '#2563eb'
const BLOCK_CALC = '#d97706'
const BLOCK_IC = '#16a34a'
// title bar of a block: light tint of the block colour + coloured text
const blockHead = (color: string, tint: string) => ({ header: { background: tint, color, fontWeight: 600 } })
const HEAD_MATERIAL = blockHead(BLOCK_MATERIAL, '#dbeafe')
const HEAD_CALC = blockHead(BLOCK_CALC, '#fef3c7')
const HEAD_IC = blockHead(BLOCK_IC, '#dcfce7')

// Local react-resizable header cell, same pattern as the other tables (no shared component).
const ResizableTitle: React.FC<React.HTMLAttributes<HTMLElement> & { width?: number; onResize?: (e: React.SyntheticEvent, data: ResizeCallbackData) => void }> = ({ onResize, width, ...rest }) => {
  if (!width || !onResize) return <th {...rest} />
  return (
    <Resizable width={width} height={0} minConstraints={[50, 0]} onResize={onResize} draggableOpts={{ enableUserSelectHack: false }}
      handle={<span className="react-resizable-handle" onClick={(e) => e.stopPropagation()}
        style={{ position: 'absolute', right: -5, bottom: 0, top: 0, width: 10, cursor: 'col-resize', zIndex: 1 }} />}>
      <th {...rest} style={{ ...rest.style, ...(rest.style?.position === 'sticky' ? {} : { position: 'relative' }) }} />
    </Resizable>
  )
}

interface Props {
  items: PDItem[]
  onChange: (items: PDItem[]) => void
  readOnly?: boolean // document opened for viewing: no add / edit / delete, rows can still be opened
  onRemoveRejected?: (item: PDItem) => void // the manager removes a rejected row
  bomOnly?: boolean // approved document: only block 2 (Net Bom / Scrap) of the Metal rows can be changed
  deptEditable?: boolean // the approver picks แผนกที่รับผิดชอบ for each Metal row (page 3.2)
  icEditable?: boolean // the approver records Qty ที่เบิกใช้ / Scrap Qty / note per Metal row once the goods are received
}

type Mode = 'edit' | 'view'

const MemoPDItemsTab: React.FC<Props> = ({ items, onChange, readOnly: docReadOnly, onRemoveRejected, bomOnly, deptEditable, icEditable }) => {
  const [form] = Form.useForm<PDItem>()
  const [modal, setModal] = useState<{ mode: Mode; key?: string } | null>(null)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [colWidths, setColWidths] = useState<Record<string, number>>({})
  const isMobile = Grid.useBreakpoint().md === false

  const w = Form.useWatch([], form) as Partial<PDItem> | undefined
  const storedPct = items.find((x) => x.key === modal?.key)?.scrap_pct
  const planPct = calcScrapPct({ net_bom: w?.net_bom, full_weight: w?.full_weight, scrap_pct: modal?.mode === 'view' ? storedPct : undefined })
  const isMetal = (w?.item_type ?? 'METAL') === 'METAL'
  const fPct = calcScrapPctActual({ used_qty: w?.used_qty, scrap_qty: w?.scrap_qty })
  const scrapNoteLen = (w?.scrap_note ?? '').length
  const readOnly = modal?.mode === 'view'
  const materialLocked = readOnly || !!bomOnly

  // "เพิ่มรายการ" appends a blank row; it is filled in with the row's แก้ไข button (the page refuses to save a blank row)
  const addRow = () => onChange([...items, {
    key: `pdi-${Date.now()}-${Math.random()}`, item_type: 'METAL', mat_code: '', mat_name: '', qty: 1, unit: '',
    net_bom_unit: 'kg', full_weight_unit: 'kg', scrap_qty_plan_unit: 'kg',
  }])

  const open = (mode: Mode, row: PDItem) => {
    setPickerOpen(false)
    form.resetFields()
    form.setFieldsValue(row)
    // rows saved before the unit existed: start from the Net Bom unit
    if (mode === 'edit' && !row.full_weight_unit) form.setFieldsValue({ full_weight_unit: row.net_bom_unit ?? 'kg' })
    if (mode === 'edit' && !row.scrap_qty_plan_unit) form.setFieldsValue({ scrap_qty_plan_unit: row.full_weight_unit ?? row.net_bom_unit ?? 'kg' })
    // block 3 units start from the Net Bom unit
    if (!row.used_qty_unit) form.setFieldsValue({ used_qty_unit: row.net_bom_unit ?? 'kg' })
    if (!row.scrap_qty_unit) form.setFieldsValue({ scrap_qty_unit: row.net_bom_unit ?? 'kg' })
    if (!row.scrap_actual_unit) form.setFieldsValue({ scrap_actual_unit: row.net_bom_unit ?? 'kg' })
    setModal({ mode, key: row.key })
  }

  // IC fill (block 3) from the view dialog: only the IC fields of this row change; the page's own save button persists them
  const rowReceived = !!items.find((x) => x.key === modal?.key)?.received
  const icOpen = !!icEditable && isMetal && rowReceived // block 3 of the open row
  const icFillable = icOpen && readOnly
  const submitIc = () => {
    const v = form.getFieldsValue(['used_qty', 'used_qty_unit', 'scrap_qty', 'scrap_qty_unit', 'scrap_actual_unit', 'scrap_note'])
    onChange(items.map((x) => (x.key === modal?.key ? { ...x, used_qty: v.used_qty, used_qty_unit: v.used_qty_unit, scrap_qty: v.scrap_qty, scrap_qty_unit: v.scrap_qty_unit, scrap_actual_unit: v.scrap_actual_unit, scrap_note: v.scrap_note } : x)))
    setModal(null)
  }
  // approver: แผนกที่รับผิดชอบ can be picked in the table or here in the view dialog; the page's อนุมัติ button persists it
  const deptFillable = !!deptEditable && readOnly && isMetal
  const submitDept = () => {
    const dept = form.getFieldValue('dept_code')
    onChange(items.map((x) => (x.key === modal?.key ? { ...x, dept_code: dept } : x)))
    setModal(null)
  }

  const submit = async () => {
    const v = await form.validateFields()
    // keep what the dialog has no field for (server id, received): approved rows are updated by id
    const row: PDItem = { ...items.find((x) => x.key === modal?.key), ...v, key: modal?.key ?? `pdi-${Date.now()}-${Math.random()}` }
    if (row.item_type === 'SUPPORT_FITTING') {
      // blocks 2 and 3 do not apply: drop whatever was typed before switching the type
      METAL_ONLY_FIELDS.forEach((f) => { (row as unknown as Record<string, unknown>)[f] = undefined })
    } else {
      row.scrap_pct = calcScrapPct({ net_bom: row.net_bom, full_weight: row.full_weight })
    }
    onChange(items.map((x) => (x.key === row.key ? row : x)))
    setModal(null)
  }

  // Same item picker as PR (MaterialPickerModal). One row = one material: the picker runs in single-select mode.
  const handlePick = (materials: any[]) => {
    setPickerOpen(false)
    const m = materials[0]
    if (!m) return
    const name = [m.mat_name_th, m.spec_description].filter(Boolean).join(' ')
    form.setFieldsValue({ mat_code: m.mat_code, mat_name: name, unit: m.unit_name ?? form.getFieldValue('unit') ?? '' })
    form.validateFields(['mat_code']).catch(() => undefined)
  }

  const columns = useMemo(() => [
    {
      title: 'Action', width: 120, fixed: 'left' as const,
      render: (_: unknown, r: PDItem) => (
        <Space size={4}>
          <Tooltip title="ดู"><Button type="text" icon={<EyeOutlined />} onClick={() => open('view', r)} /></Tooltip>
          {r.rejected_at && onRemoveRejected && <Button size="small" danger onClick={() => onRemoveRejected(r)}>นำออก</Button>}
          {!docReadOnly && (!bomOnly || isMetalRow(r)) && <Tooltip title="แก้ไข"><Button type="text" icon={<EditOutlined />} onClick={() => open('edit', r)} /></Tooltip>}
          {!docReadOnly && !bomOnly && <Tooltip title="ลบ"><Button type="text" danger icon={<DeleteOutlined />} onClick={() => onChange(items.filter((x) => x.key !== r.key))} /></Tooltip>}
        </Space>
      ),
    },
    { title: 'No.', width: 80, align: 'center' as const, render: (_: unknown, __: PDItem, i: number) => i + 1 },
    {
      title: 'ประเภท', dataIndex: 'item_type', width: 130,
      render: (v: PDItemType, r: PDItem) => (
        <Space direction="vertical" size={2}>
          {v === 'SUPPORT_FITTING' ? <Tag color="purple">Support Fitting</Tag> : <Tag color="blue">Metal</Tag>}
          {r.rejected_at && <Tooltip title={r.reject_reason}><Tag color="red">ถูก Reject</Tag></Tooltip>}
        </Space>
      ),
    },
    { title: 'MatCode', dataIndex: 'mat_code', width: 130, render: (v: string) => v || <span style={{ color: '#dc2626' }}>ยังไม่ได้กรอก</span> },
    { title: 'Description', dataIndex: 'mat_name', width: 280, ellipsis: true },
    { title: 'Qty.', dataIndex: 'qty', width: 80, align: 'right' as const, render: (v: number) => v },
    { title: 'Unit', dataIndex: 'unit', width: 70 },
    {
      title: 'Net Bom', width: 110, align: 'right' as const,
      render: (_: unknown, r: PDItem) => (isMetalRow(r) ? `${r.net_bom ?? 0} ${r.net_bom_unit ?? ''}` : '-'),
    },
    {
      title: 'Scrap Qty.', width: 110, align: 'right' as const,
      onHeaderCell: () => ({ style: { background: '#bfdbfe' } }),
      onCell: () => ({ style: { background: '#dbeafe', fontWeight: 600 } }),
      render: (_: unknown, r: PDItem) => (isMetalRow(r) ? `${money(r.scrap_qty_plan ?? 0)} ${r.scrap_qty_plan_unit ?? ''}` : '-'),
    },
    { title: 'น้ำหนักเต็ม/ความยาวเต็ม', width: 110, align: 'right' as const, render: (_: unknown, r: PDItem) => (isMetalRow(r) && r.full_weight != null ? `${money(r.full_weight)} ${r.full_weight_unit ?? ''}` : '-') },
    { title: '% เผื่อ', dataIndex: 'scrap_pct', width: 80, align: 'right' as const, render: (v: number | undefined, r: PDItem) => (isMetalRow(r) ? `${(v ?? 0).toFixed(2)}%` : '-') },
    {
      title: 'Qty ที่เบิกใช้', width: 170, align: 'right' as const,
      render: (_: unknown, r: PDItem) => (icEditable && isMetalRow(r) && !r.received
        ? <span style={{ color: '#9ca3af' }}>รอรับของ</span>
        : icEditable && isMetalRow(r)
        ? (
          <Space.Compact style={{ width: '100%' }}>
            <InputNumber size="small" min={0} precision={2} style={{ width: '62%' }} placeholder="0.00" value={r.used_qty}
              onChange={(v) => onChange(items.map((x) => (x.key === r.key ? { ...x, used_qty: v ?? undefined } : x)))} />
            <Select size="small" style={{ width: '38%' }} options={SHORT_UNITS} value={r.used_qty_unit ?? r.net_bom_unit ?? 'kg'}
              onChange={(v) => onChange(items.map((x) => (x.key === r.key ? { ...x, used_qty_unit: v, scrap_qty_unit: v, scrap_actual_unit: v } : x)))} />
          </Space.Compact>
        )
        : (r.used_qty != null ? `${money(r.used_qty)} ${r.used_qty_unit ?? ''}` : '-')),
    },
    {
      title: 'Scrap Qty', width: 170, align: 'right' as const,
      render: (_: unknown, r: PDItem) => (icEditable && isMetalRow(r) && !r.received
        ? <span style={{ color: '#9ca3af' }}>รอรับของ</span>
        : icEditable && isMetalRow(r)
        ? (
          <Space.Compact style={{ width: '100%' }}>
            <InputNumber size="small" min={0} precision={2} style={{ width: '62%' }} placeholder="0.00" value={r.scrap_qty}
              onChange={(v) => onChange(items.map((x) => (x.key === r.key ? { ...x, scrap_qty: v ?? undefined } : x)))} />
            <Select size="small" style={{ width: '38%' }} options={SHORT_UNITS} value={r.scrap_qty_unit ?? r.net_bom_unit ?? 'kg'}
              onChange={(v) => onChange(items.map((x) => (x.key === r.key ? { ...x, scrap_qty_unit: v } : x)))} />
          </Space.Compact>
        )
        : (r.scrap_qty != null ? `${money(r.scrap_qty)} ${r.scrap_qty_unit ?? ''}` : '-')),
    },
    {
      title: '% Scrap จริง', width: 110, align: 'right' as const,
      render: (_: unknown, r: PDItem) => { const f = calcScrapPctActual(r); return f == null ? '-' : `${f.toFixed(2)}%` },
    },
    ...(icEditable ? [{
      title: 'หมายเหตุ Scrap', width: 200,
      render: (_: unknown, r: PDItem) => (isMetalRow(r) && r.received
        ? <Input size="small" maxLength={500} placeholder="หมายเหตุ" value={r.scrap_note}
            onChange={(e) => onChange(items.map((x) => (x.key === r.key ? { ...x, scrap_note: e.target.value } : x)))} />
        : '-'),
    }] : []),
    {
      title: 'แผนกที่รับผิดชอบ', dataIndex: 'dept_code', width: 190, ellipsis: true,
      render: (v: string | undefined, r: PDItem) => {
        if (deptEditable && isMetalRow(r)) {
          return (
            <Select size="small" style={{ width: '100%' }} placeholder="เลือกแผนก" value={v} options={WORK_GROUPS}
              onChange={(val) => onChange(items.map((x) => (x.key === r.key ? { ...x, dept_code: val } : x)))} />
          )
        }
        return WORK_GROUPS.find((g) => g.value === v)?.label ?? '-'
      },
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [items, docReadOnly, onRemoveRejected, bomOnly, deptEditable, icEditable])

  // every column can be dragged wider / narrower; widths are kept by column title
  const sizedColumns = columns.map((c: any) => {
    const width: number = colWidths[c.title] ?? c.width
    return {
      ...c,
      width,
      onHeaderCell: () => ({
        ...c.onHeaderCell?.(),
        width,
        onResize: (_: React.SyntheticEvent, { size }: ResizeCallbackData) => setColWidths((p) => ({ ...p, [c.title]: size.width })),
      }),
    }
  })

  // Phones: one card per item instead of the wide table, with the same cell contents (and inputs)
  const cell = (c: any, r: PDItem, i: number): React.ReactNode => {
    const value = c.dataIndex ? (r as unknown as Record<string, unknown>)[c.dataIndex] : undefined
    return c.render ? c.render(value, r, i) : (value as React.ReactNode) ?? '-'
  }
  const byTitle = (t: string) => columns.find((c: any) => c.title === t) as any
  const mobileList = items.length === 0
    ? <div style={{ textAlign: 'center', color: '#9ca3af', padding: 16 }}>ยังไม่มีรายการ</div>
    : items.map((r, i) => (
      <div key={r.key} style={{ border: '1px solid #dbeafe', borderRadius: 10, padding: 10, marginBottom: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
          <Space size={8}><strong>{i + 1}.</strong>{cell(byTitle('ประเภท'), r, i)}</Space>
          {cell(byTitle('Action'), r, i)}
        </div>
        {columns.filter((c: any) => !['Action', 'No.', 'ประเภท'].includes(c.title)).map((c: any) => (
          <div key={c.title} style={{ display: 'flex', gap: 8, padding: '4px 0', borderTop: '1px solid #f1f5f9', fontSize: 13 }}>
            <div style={{ flex: '0 0 40%', color: '#64748b' }}>{c.title}</div>
            <div style={{ flex: 1, minWidth: 0, textAlign: 'right', wordBreak: 'break-word' }}>{cell(c, r, i)}</div>
          </div>
        ))}
      </div>
    ))

  return (
    <Card style={cardStyle} styles={isMobile ? { body: { padding: 10 } } : undefined}>
      {!docReadOnly && !bomOnly && (
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 12 }}>
          <Button type="primary" icon={<PlusOutlined />} onClick={addRow}>เพิ่มรายการ</Button>
        </div>
      )}
      {isMobile ? mobileList : (
        <Table size="small" rowKey="key" pagination={false} dataSource={items} columns={sizedColumns}
          components={{ header: { cell: ResizableTitle } }}
          scroll={{ x: sizedColumns.reduce((sum, c) => sum + c.width, 0) }}
          locale={{ emptyText: 'ยังไม่มีรายการ — กด "เพิ่มรายการ"' }} />
      )}

      <Modal
        open={modal !== null}
        width={1686}
        style={{ maxWidth: "95vw" }}
        destroyOnClose
        title={modal?.mode === 'view' ? 'ดูรายการ' : 'แก้ไขรายการ'}
        onCancel={() => setModal(null)}
        footer={readOnly
          ? (icFillable || deptFillable
            ? <Space><Button type="primary" onClick={icFillable ? submitIc : submitDept}>ตกลง</Button><Button onClick={() => setModal(null)}>ปิด</Button></Space>
            : <Button onClick={() => setModal(null)}>ปิด</Button>)
          : <Space><Button type="primary" onClick={submit}>บันทึก</Button><Button onClick={() => setModal(null)}>ยกเลิก</Button></Space>}
      >
        <Form form={form} layout="vertical" disabled={readOnly}
          onValuesChange={(changed, all) => {
            // Scrap Qty. = น้ำหนักเต็ม - Net Bom, refilled when either changes; typing over it afterwards is kept
            if (('net_bom' in changed || 'full_weight' in changed) && all.net_bom != null && all.full_weight != null) {
              form.setFieldsValue({ scrap_qty_plan: Math.round((all.full_weight - all.net_bom) * 10000) / 10000 })
            }
            // Scrap Qty. is derived from น้ำหนักเต็ม: its unit follows (can still be changed afterwards)
            if (changed.full_weight_unit) form.setFieldsValue({ scrap_qty_plan_unit: changed.full_weight_unit })
            // block 3: the other two units follow Qty. ที่เบิกใช้
            if (changed.used_qty_unit) form.setFieldsValue({ scrap_qty_unit: changed.used_qty_unit, scrap_actual_unit: changed.used_qty_unit })
            // switching to Support Fitting: whatever was typed in block 2 is dropped
            if (changed.item_type === 'SUPPORT_FITTING') {
              form.setFieldsValue({ net_bom: undefined, scrap_qty_plan: undefined, full_weight: undefined, dept_code: undefined })
              form.setFields([{ name: 'net_bom', errors: [] }, { name: 'scrap_qty_plan', errors: [] }, { name: 'full_weight', errors: [] }, { name: 'dept_code', errors: [] }])
            }
          }}>
          {/* Metal needs blocks 2 and 3; Support Fitting does not */}
          <Form.Item name="item_type" label="ประเภทรายการ" style={{ marginBottom: 12 }}>
            <TypeToggle disabled={bomOnly ? true : undefined} />
          </Form.Item>
          {/* Step: Manual / Search */}
          <ConfigProvider componentDisabled={materialLocked}>
          <Card size="small" style={blockStyle(BLOCK_MATERIAL)} styles={HEAD_MATERIAL} title="1. ข้อมูลวัสดุ">
            <Row gutter={12}>
              <Col xs={24} md={6}>
                {/* same as the IC add-line dialog: the search lives on MatCode, MatName is filled from the pick */}
                <Form.Item name="mat_code" label="MatCode" rules={[{ required: true, message: 'กรุณาเลือกวัสดุ' }]}>
                  <Input readOnly allowClear={!materialLocked} placeholder="- เลือกวัสดุ -" style={{ cursor: materialLocked ? 'default' : 'pointer' }}
                    // the icon needs its own handler: the input's onClick does not fire for clicks on the suffix
                    suffix={<SearchOutlined style={{ color: '#2563eb', cursor: materialLocked ? 'default' : 'pointer' }} onClick={() => !materialLocked && setPickerOpen(true)} />}
                    onClick={() => !materialLocked && setPickerOpen(true)}
                    onChange={(e) => { if (!e.target.value) form.setFieldsValue({ mat_code: '', mat_name: '' }) }} />
                </Form.Item>
              </Col>
              <Col xs={24} md={10}>
                <Form.Item name="mat_name" label="MatName">
                  {/* readOnly (not disabled) keeps the box white; it is filled from the MatCode pick */}
                  <Input readOnly />
                </Form.Item>
              </Col>
              <Col xs={24} md={4}>
                <Form.Item name="qty" label="Qty." rules={[{ required: true, message: 'ระบุจำนวน' }]}>
                  <InputNumber min={0} precision={2} style={{ width: '100%' }} />
                </Form.Item>
              </Col>
              <Col xs={24} md={4}>
                <Form.Item name="unit" label="Unit" rules={[{ required: true, message: 'ระบุหน่วย' }]}>
                  <Input />
                </Form.Item>
              </Col>
            </Row>
          </Card>
          </ConfigProvider>

          {/* Net Bom + auto calc */}
          {/* Support Fitting: block 2 stays visible but disabled */}
          <ConfigProvider componentDisabled={!isMetal || readOnly}>
          <Card size="small" style={{ ...blockStyle(BLOCK_CALC), opacity: isMetal ? 1 : 0.55 }} styles={HEAD_CALC} title="2. Net Bom / Scrap">
          <Row gutter={12} align="bottom">
            <Col xs={24} md={5}>
              <Form.Item label="ปริมาณตามแบบ Net Bom">
                <Space.Compact style={{ width: '100%' }}>
                  <Form.Item name="net_bom" noStyle rules={[{ required: isMetal, type: 'number', min: 0.0001, message: 'ระบุปริมาณ Net Bom' }]}>
                    <InputNumber min={0} precision={2} style={{ width: '60%' }} />
                  </Form.Item>
                  <Form.Item name="net_bom_unit" noStyle>
                    <Select style={{ width: '40%' }} options={NET_BOM_UNITS} />
                  </Form.Item>
                </Space.Compact>
              </Form.Item>
            </Col>
            <Col xs={24} md={5}>
              <Form.Item label="น้ำหนักเต็ม/ความยาวเต็ม" required={isMetal}>
                <Space.Compact style={{ width: '100%' }}>
                  <Form.Item name="full_weight" noStyle rules={[{ required: isMetal, message: 'ระบุน้ำหนักเต็ม' }]}>
                    <InputNumber min={0} precision={2} style={{ width: '60%' }} />
                  </Form.Item>
                  <Form.Item name="full_weight_unit" noStyle>
                    <Select style={{ width: '40%' }} options={NET_BOM_UNITS} />
                  </Form.Item>
                </Space.Compact>
              </Form.Item>
            </Col>
            <Col xs={24} md={5}>
              <Form.Item label="Scrap Qty." required={isMetal}>
                <Space.Compact style={{ width: '100%' }}>
                  <Form.Item name="scrap_qty_plan" noStyle rules={[{ required: isMetal, message: 'ระบุ Scrap Qty.' }]}>
                    <InputNumber precision={2} style={{ width: '60%' }} />
                  </Form.Item>
                  <Form.Item name="scrap_qty_plan_unit" noStyle rules={[{ required: isMetal, message: 'เลือกหน่วย Scrap Qty.' }]}>
                    <Select style={{ width: '40%' }} options={NET_BOM_UNITS} />
                  </Form.Item>
                </Space.Compact>
              </Form.Item>
            </Col>
            <Col xs={24} md={5}>
              <Form.Item label="% เผื่อ Qty. + Scrap">
                <Input disabled value={`${planPct.toFixed(2)} %`} style={{ background: '#fef9c3', color: '#111827', fontWeight: 600 }} />
              </Form.Item>
            </Col>
            <Col xs={24} md={4}>
              <Form.Item name="dept_code" label="แผนกที่รับผิดชอบ">
                {/* enabled only for the approver: the department is chosen when the document is approved */}
                <Select disabled={!deptFillable} style={{ width: '100%' }} placeholder={deptFillable ? 'เลือกแผนก' : 'เลือกตอนอนุมัติ'} options={WORK_GROUPS} />
              </Form.Item>
            </Col>
          </Row>
          </Card>
          </ConfigProvider>

          {/* Block 3 is recorded only after the goods are received: editable only when the approver is filling it in (icEditable) */}
          <ConfigProvider componentDisabled={!icOpen}>
          <Card size="small" style={{ ...blockStyle(BLOCK_IC), opacity: icOpen ? 1 : 0.55 }} styles={HEAD_IC} title="3. บันทึกโดย IC ภายหลัง (บันทึกได้เมื่อรับของเรียบร้อยแล้ว)">
            <Row gutter={12}>
              <Col xs={24} md={8}>
                <Form.Item label="Qty. ที่เบิกใช้">
                  <Space.Compact style={{ width: '100%' }}>
                    <Form.Item name="used_qty" noStyle>
                      <InputNumber min={0} precision={2} style={{ width: '60%' }} />
                    </Form.Item>
                    <Form.Item name="used_qty_unit" noStyle>
                      <Select style={{ width: '40%' }} options={NET_BOM_UNITS} />
                    </Form.Item>
                  </Space.Compact>
                </Form.Item>
              </Col>
              <Col xs={24} md={8}>
                <Form.Item label="Scrap Qty. ที่เกิดจริง">
                  <Space.Compact style={{ width: '100%' }}>
                    <Form.Item name="scrap_qty" noStyle>
                      <InputNumber min={0} precision={2} style={{ width: '60%' }} />
                    </Form.Item>
                    <Form.Item name="scrap_qty_unit" noStyle>
                      <Select style={{ width: '40%' }} options={NET_BOM_UNITS} />
                    </Form.Item>
                  </Space.Compact>
                </Form.Item>
              </Col>
              <Col xs={24} md={8}>
                <Form.Item label="% Scrap จริง">
                  <Input disabled value={fPct == null ? '-' : `${fPct.toFixed(2)} %`} style={{ background: '#fef9c3', color: '#111827', fontWeight: 600 }} />
                </Form.Item>
              </Col>
            </Row>
            <Form.Item name="scrap_note" label={<span>หมายเหตุ Scrap <span style={{ color: '#9ca3af' }}>({scrapNoteLen}/500)</span></span>}
              style={{ marginBottom: 0 }}>
              <Input.TextArea rows={2} maxLength={500} />
            </Form.Item>
          </Card>
          </ConfigProvider>
        </Form>
        {/* nested inside this dialog so antd always stacks it on top (as a sibling it could open hidden behind it) */}
        <ConfigProvider componentDisabled={false}>
          <MaterialPickerModal singleSelect open={pickerOpen} onClose={() => setPickerOpen(false)} onConfirm={handlePick} />
        </ConfigProvider>
      </Modal>

    </Card>
  )
}

export default MemoPDItemsTab
