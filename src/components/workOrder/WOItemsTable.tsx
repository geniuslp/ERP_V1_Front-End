import { formatMoney, blankZero, blankZeroGrouped } from '@/utils/formatMoney'
import React, { useState } from 'react'
import { Table, Button, InputNumber, Input, Space, Select, Tooltip, Badge } from 'antd'
import { DeleteOutlined, PlusOutlined, CalculatorOutlined, LeftOutlined, RightOutlined, SearchOutlined, FileTextOutlined } from '@ant-design/icons'
import ConfirmDeleteButton from '@/components/common/ConfirmDeleteButton'
import CostCodeTreeModal from '@/components/common/CostCodeTreeModal'
import type { CostCodeItem } from '@/components/common/CostCodeSelectionModal'
import MaterialPickerModal from '@/components/common/MaterialPickerModal'
import { formatItemLabel } from '@/utils/itemLabel'
import type { Material } from '@/types'
import { calcDisc } from '@/utils/poCalc'
import { formatCostCodeDisplay } from '@/utils/costCode'

// Row shape while editing — key/no/cost_code_label are frontend-only display
// concerns, stripped down to WorkOrderLine's submit shape by the caller.
export interface WOLineItem {
  key: string
  no: number
  cost_code: string
  cost_code_label?: string | null
  description?: string
  // Per-line รายละเอียด (free text, max 1000) — same as PR's row detail; edited in the row expanded by the 📄 icon.
  remark?: string
  qty: number
  // Per-line หน่วย, picked from WO_UNIT_OPTIONS (null/absent = not chosen).
  unit?: string | null
  unit_price: number
  disc?: number
  disc_type?: 'pct' | 'amt'
  wht_rate?: 1 | 3 | 5 | null
}

// หน่วย choices for a WO line. Stored as the text itself in work_order_line.unit.
export const WO_UNIT_OPTIONS = ['เหมา', 'งาน', 'รอบ', 'ครั้ง', 'ตรม', 'เครื่อง'].map((u) => ({ value: u, label: u }))

// Maps a unit coming from a material or a PR line onto one of the WO dropdown choices when it is the same unit,
// ignoring spaces and dots ("ตร.ม." -> "ตรม"). Returns null when it is not one of the choices.
const matchWoUnit = (raw?: string | null): string | null => {
  const norm = (s: string) => s.replace(/[\s.]/g, '')
  const key = raw ? norm(raw) : ''
  if (!key) return null
  return WO_UNIT_OPTIONS.find((o) => norm(o.value) === key)?.value ?? null
}

// The unit a line gets automatically: the WO choice when it is the same unit, otherwise the source's own unit
// ("เส้น", "ตัว" …; the dropdown shows any saved value). work_order_line.unit is varchar(20).
export const woUnitFrom = (raw?: string | null): string | null => matchWoUnit(raw) ?? (raw?.trim().slice(0, 20) || null)

interface WOItemsTableProps {
  // For the cost code picker (same as PR / PO): the document's project and, when it has one job only, that job.
  projectCode?: string
  jobTypeCode?: string
  items: WOLineItem[]
  onChange: (items: WOLineItem[]) => void
  taxOpen?: boolean
  onTaxToggle?: () => void
  useDisc?: boolean
  discType?: 'pct' | 'amt'
  useVat?: boolean
  useWht?: boolean
  // Rate shown/used for lines whose wht_rate the user never set (from GET /work-order/wht-defaults by contract_type).
  defaultWhtRate?: number
  // Flat baht off the whole document, before VAT / WHT (the footer input).
  specialDisc?: number
  onSpecialDiscChange?: (value: number) => void
}

// Mirrors POItemsTable.tsx's structure/behavior (same editable-table +
// per-row tax columns + Table.Summary totals footer), with cost_code as the
// row identifier instead of mat_code. Differences from PO's table, both
// deliberate given cost codes have no stock/PR-link/bulk-material-picker
// concept: cost_code is picked per-row via the same CostCodeSelectionModal
// used elsewhere on this page (not a bulk multi-picker), and "add row" adds
// one blank row at a time rather than opening a bulk picker.
const WOItemsTable: React.FC<WOItemsTableProps> = ({
  items, onChange,
  projectCode, jobTypeCode,
  taxOpen, onTaxToggle,
  useDisc = false, discType = 'pct',
  useVat = false,
  useWht = false,
  defaultWhtRate = 3,
  specialDisc = 0, onSpecialDiscChange,
}) => {
  const [costCodeModalRowKey, setCostCodeModalRowKey] = useState<string | null>(null)
  // Row whose รายละเอียด is being filled from the material list (the text stays typeable).
  const [materialRowKey, setMaterialRowKey] = useState<string | null>(null)

  // Rows whose รายละเอียด textarea is open — same expandable-row pattern as PRItemsTable.
  const [expandedKeys, setExpandedKeys] = useState<string[]>([])
  const toggleExpand = (key: string) =>
    setExpandedKeys((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]))

  const renumber = (rows: WOLineItem[]) => rows.map((r, idx) => ({ ...r, no: idx + 1 }))

  const updateItem = (key: string, field: keyof WOLineItem, value: string | number | null) => {
    onChange(items.map((i) => (i.key === key ? { ...i, [field]: value } : i)))
  }

  // The first picked material fills this row's รายละเอียด (name + spec + brand); any further ones become new rows
  // right below it with the same Cost Code. Typing in the field stays possible.
  const handleMaterialConfirm = (materials: Material[]) => {
    const rowKey = materialRowKey
    setMaterialRowKey(null)
    if (!rowKey || materials.length === 0) return
    const label = (m: Material) => formatItemLabel(m.mat_name_th, m.spec_description, m.brand_name)
    const idx = items.findIndex((i) => i.key === rowKey)
    if (idx < 0) return
    const base = items[idx]
    const next = items.map((i) => (i.key === rowKey ? { ...i, description: label(materials[0]), unit: woUnitFrom(materials[0].unit_name) ?? i.unit } : i))
    const extra: WOLineItem[] = materials.slice(1).map((m) => ({
      key: `new-${Date.now()}-${m.mat_code}-${Math.random().toString(36).slice(2)}`,
      no: 0,
      cost_code: base.cost_code,
      cost_code_label: base.cost_code_label,
      description: label(m),
      unit: woUnitFrom(m.unit_name),
      qty: 1,
      unit_price: 0,
    }))
    next.splice(idx + 1, 0, ...extra)
    onChange(renumber(next))
  }

  const removeItem = (key: string) => {
    onChange(renumber(items.filter((i) => i.key !== key)))
  }

  const addRow = () => {
    const newRow: WOLineItem = {
      key: `new-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      no: 0,
      cost_code: '',
      cost_code_label: null,
      description: '',
      qty: 1,
      unit_price: 0,
      disc_type: discType,
    }
    onChange(renumber([...items, newRow]))
  }

  const handleCostCodeSelect = (item: CostCodeItem) => {
    if (!costCodeModalRowKey) return
    onChange(items.map((i) => (
      i.key === costCodeModalRowKey
        ? { ...i, cost_code: item.costCode, cost_code_label: `${item.costCode} — ${item.subgroupName}` }
        : i
    )))
    setCostCodeModalRowKey(null)
  }

  const taxColumns: any[] = []

  if (useDisc) {
    taxColumns.push({
      title: 'ส่วนลด',
      key: 'disc',
      width: 140,
      align: 'center' as const,
      onHeaderCell: () => ({ style: { background: '#f0fdf4', color: '#166534' } }),
      onCell: () => ({ style: { background: '#f0fdf4' } }),
      render: (_: unknown, r: WOLineItem) => {
        const rowDiscType: 'pct' | 'amt' = r.disc_type ?? discType
        return (
          <Space.Compact style={{ width: '100%' }}>
            <InputNumber
              size="small"
              min={0}
              max={rowDiscType === 'pct' ? 100 : undefined}
              value={r.disc ?? 0}
              formatter={blankZero}
              placeholder="0"
              style={{ width: '60%' }}
              onChange={(v) => updateItem(r.key, 'disc', v ?? 0)}
            />
            <Select
              size="small"
              value={rowDiscType}
              style={{ width: '40%' }}
              options={[
                { label: '%', value: 'pct' },
                { label: '฿', value: 'amt' },
              ]}
              onChange={(v) =>
                onChange(items.map((i) => (i.key === r.key ? { ...i, disc_type: v, disc: 0 } : i)))
              }
            />
          </Space.Compact>
        )
      },
    })
  }

  if (useVat) {
    taxColumns.push({
      title: 'VAT 7%',
      key: 'vat',
      width: 84,
      align: 'right' as const,
      onHeaderCell: () => ({ style: { background: '#fefce8', color: '#854d0e' } }),
      render: (_: unknown, r: WOLineItem) => {
        const rowDiscType: 'pct' | 'amt' = r.disc_type ?? discType
        const lineAmt = r.qty * r.unit_price
        const discAmt = useDisc ? calcDisc(lineAmt, r.disc ?? 0, rowDiscType) : 0
        const vat = (lineAmt - discAmt) * 0.07
        return <span style={{ color: '#ca8a04', fontSize: 12 }}>+{vat.toLocaleString('th-TH', { minimumFractionDigits: 2 })}</span>
      },
    })
  }

  if (useWht) {
    taxColumns.push({
      title: 'WHT %',
      key: 'wht_rate',
      width: 80,
      align: 'center' as const,
      onHeaderCell: () => ({ style: { background: '#fef2f2', color: '#991b1b' } }),
      render: (_: unknown, r: WOLineItem) => (
        <Select
          size="small"
          style={{ width: '100%' }}
          value={r.wht_rate ?? defaultWhtRate}
          options={[
            { label: '1%', value: 1 },
            { label: '3%', value: 3 },
            { label: '5%', value: 5 },
          ]}
          onChange={(v) => updateItem(r.key, 'wht_rate', v as number)}
        />
      ),
    })

    taxColumns.push({
      title: 'WHT (฿)',
      key: 'wht_amt',
      width: 84,
      align: 'right' as const,
      onHeaderCell: () => ({ style: { background: '#fef2f2', color: '#991b1b' } }),
      render: (_: unknown, r: WOLineItem) => {
        const rowDiscType: 'pct' | 'amt' = r.disc_type ?? discType
        const lineAmt = r.qty * r.unit_price
        const discAmt = useDisc ? calcDisc(lineAmt, r.disc ?? 0, rowDiscType) : 0
        const rate = (r.wht_rate ?? defaultWhtRate) / 100
        const wht = (lineAmt - discAmt) * rate
        return <span style={{ color: '#dc2626', fontSize: 12 }}>-{wht.toLocaleString('th-TH', { minimumFractionDigits: 2 })}</span>
      },
    })
  }

  if (useDisc || useVat || useWht) {
    taxColumns.push({
      title: 'สุทธิ/แถว',
      key: 'net',
      width: 96,
      align: 'right' as const,
      render: (_: unknown, r: WOLineItem) => {
        const rowDiscType: 'pct' | 'amt' = r.disc_type ?? discType
        const lineAmt = r.qty * r.unit_price
        const discAmt = useDisc ? calcDisc(lineAmt, r.disc ?? 0, rowDiscType) : 0
        const afterDisc = lineAmt - discAmt
        const vat = useVat ? afterDisc * 0.07 : 0
        const wht = useWht ? afterDisc * ((r.wht_rate ?? defaultWhtRate) / 100) : 0
        const net = afterDisc + vat - wht
        return <span style={{ fontWeight: 500, color: '#1e40af' }}>{net.toLocaleString('th-TH', { minimumFractionDigits: 2 })}</span>
      },
    })
  }

  const columns = [
    {
      title: 'No.',
      dataIndex: 'no',
      width: 52,
      align: 'center' as const,
      render: (v: number) => <span style={{ fontSize: 13, color: '#374151' }}>{v}</span>,
    },
    {
      title: 'Cost Code',
      key: 'cost_code',
      width: 220,
      render: (_: unknown, r: WOLineItem) => (
        <Button
          size="small"
          onClick={() => setCostCodeModalRowKey(r.key)}
          title={r.cost_code_label ? formatCostCodeDisplay(r.cost_code_label) : undefined}
          style={{ width: '100%', textAlign: 'left' }}
        >
          {r.cost_code_label ? formatCostCodeDisplay(r.cost_code_label) : 'เลือก Cost Code'}
        </Button>
      ),
    },
    {
      title: 'รายละเอียด',
      key: 'description',
      // No fixed width: this column absorbs the spare table width; min 240px, then the table scrolls.
      onHeaderCell: () => ({ style: { minWidth: 240, textAlign: 'left' as const } }),
      onCell: () => ({ style: { minWidth: 240 } }),
      render: (_: unknown, r: WOLineItem) => (
        <Input
          size="small"
          style={{ width: '100%', textOverflow: 'ellipsis' }}
          value={r.description ?? ''}
          title={r.description || undefined}
          placeholder="พิมพ์รายละเอียด หรือกดค้นหาเพื่อเลือกจากวัสดุ"
          onChange={(e) => updateItem(r.key, 'description', e.target.value)}
          addonAfter={
            <SearchOutlined
              style={{ cursor: 'pointer' }}
              title="เลือกจากรายการวัสดุ"
              onClick={() => setMaterialRowKey(r.key)}
            />
          }
        />
      ),
    },
    {
      title: 'จำนวน',
      dataIndex: 'qty',
      width: 110,
      align: 'center' as const,
      render: (_: unknown, r: WOLineItem) => (
        <InputNumber
          size="small"
          min={0}
          status={r.qty > 0 ? undefined : 'error'}
          value={r.qty}
          formatter={blankZero}
          placeholder="0"
          style={{ width: '100%' }}
          onChange={(v) => updateItem(r.key, 'qty', v ?? 0)}
        />
      ),
    },
    {
      title: 'หน่วย',
      key: 'unit',
      width: 110,
      align: 'center' as const,
      render: (_: unknown, r: WOLineItem) => (
        <Select
          size="small"
          allowClear
          placeholder="เลือกหน่วย"
          style={{ width: '100%' }}
          value={r.unit || undefined}
          // A saved unit outside the list (older / imported data) stays selectable instead of vanishing.
          options={r.unit && !WO_UNIT_OPTIONS.some((o) => o.value === r.unit)
            ? [...WO_UNIT_OPTIONS, { value: r.unit, label: r.unit }]
            : WO_UNIT_OPTIONS}
          onChange={(v) => updateItem(r.key, 'unit', v ?? null)}
        />
      ),
    },
    {
      title: 'ราคา/หน่วย',
      dataIndex: 'unit_price',
      width: 130,
      align: 'center' as const,
      render: (_: unknown, r: WOLineItem) => (
        <InputNumber
          size="small"
          min={0}
          status={r.unit_price > 0 ? undefined : 'error'}
          value={r.unit_price}
          style={{ width: '100%' }}
          formatter={blankZeroGrouped}
          placeholder="0"
          onChange={(v) => updateItem(r.key, 'unit_price', v ?? 0)}
        />
      ),
    },
    {
      title: 'มูลค่า',
      key: 'amount',
      width: 120,
      align: 'right' as const,
      render: (_: unknown, r: WOLineItem) => (
        <span style={{ fontSize: 13 }}>{formatMoney(r.qty * r.unit_price)}</span>
      ),
    },
    ...taxColumns,
    {
      title: '',
      key: 'action',
      width: 72,
      align: 'center' as const,
      render: (_: unknown, r: WOLineItem) => {
        const hasRemark = !!(r.remark && r.remark.trim())
        return (
          <Space size={0}>
            <Tooltip title={hasRemark ? 'มีรายละเอียด — คลิกเพื่อดู/แก้ไข' : 'เพิ่มรายละเอียด'}>
              <Badge dot={hasRemark} offset={[-2, 2]}>
                <Button
                  type="text"
                  size="small"
                  aria-expanded={expandedKeys.includes(r.key)}
                  aria-controls={`wo-item-desc-${r.key}`}
                  icon={<FileTextOutlined />}
                  style={{ color: hasRemark ? '#2563eb' : undefined }}
                  onClick={() => toggleExpand(r.key)}
                />
              </Badge>
            </Tooltip>
            <ConfirmDeleteButton type="text" size="small" onConfirm={() => removeItem(r.key)} />
          </Space>
        )
      },
    },
  ]

  const baseColCount = columns.length - taxColumns.length - 1

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 8 }}>
        <Button icon={<CalculatorOutlined />} className="btn-gray-light" onClick={onTaxToggle} size="small">
          ภาษี / ส่วนลด {taxOpen ? <LeftOutlined /> : <RightOutlined />}
        </Button>
      </div>

      <Table
        rowKey="key"
        dataSource={items}
        columns={columns}
        pagination={false}
        size="small"
        locale={{ emptyText: 'ยังไม่มีรายการ — กด "เพิ่มแถว" เพื่อเริ่มต้น' }}
        scroll={{ x: 700 }}
        expandable={{
          expandedRowKeys: expandedKeys,
          showExpandColumn: false,
          expandedRowRender: (r: WOLineItem) => (
            <div id={`wo-item-desc-${r.key}`} style={{ padding: '4px 8px' }}>
              <div style={{ fontSize: 12, color: '#6b7280', marginBottom: 4 }}>รายละเอียด / Description</div>
              <Input.TextArea
                autoFocus
                value={r.remark ?? ''}
                placeholder="เพิ่มรายละเอียดสำหรับรายการนี้..."
                autoSize={{ minRows: 2 }}
                maxLength={3000}
                showCount
                onChange={(e) => updateItem(r.key, 'remark', e.target.value)}
              />
            </div>
          ),
        }}
        summary={() => {
          let subtotal = 0, totalDisc = 0, totalVat = 0, totalWht = 0
          items.forEach((r) => {
            const rowDiscType: 'pct' | 'amt' = r.disc_type ?? discType
            const lineAmt = r.qty * r.unit_price
            subtotal += lineAmt
            const d = useDisc ? calcDisc(lineAmt, r.disc ?? 0, rowDiscType) : 0
            const af = lineAmt - d
            totalDisc += d
            totalVat += useVat ? af * 0.07 : 0
            totalWht += useWht ? af * ((r.wht_rate ?? defaultWhtRate) / 100) : 0
          })
          // the special discount reduces the VAT / WHT base, spread over the lines by value
          const linesNet = subtotal - totalDisc
          const factor = specialDisc > 0 && linesNet > 0 ? Math.max(linesNet - specialDisc, 0) / linesNet : 1
          totalVat *= factor
          totalWht *= factor
          const net = linesNet - specialDisc + totalVat - totalWht
          const totalColSpan = baseColCount + 1 + taxColumns.length + 1

          return (
            <Table.Summary fixed="bottom">
              <Table.Summary.Row>
                <Table.Summary.Cell index={0} colSpan={totalColSpan} align="right">
                  <div style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4, minWidth: 260 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', gap: 48 }}>
                      <span style={{ fontSize: 12, color: '#64748b' }}>ยอดรวมก่อนลด</span>
                      <span style={{ fontSize: 12, fontWeight: 500 }}>฿ {subtotal.toLocaleString('th-TH', { minimumFractionDigits: 2 })}</span>
                    </div>
                    {useDisc && (
                      <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', gap: 48 }}>
                        <span style={{ fontSize: 12, color: '#64748b' }}>ส่วนลด</span>
                        <span style={{ fontSize: 12, fontWeight: 500, color: '#22c55e' }}>- ฿ {totalDisc.toLocaleString('th-TH', { minimumFractionDigits: 2 })}</span>
                      </div>
                    )}
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', gap: 48 }}>
                      <span style={{ fontSize: 12, color: '#64748b' }}>ส่วนลดพิเศษ (บาท)</span>
                      <InputNumber
                        size="small"
                        min={0}
                        precision={2}
                        placeholder="0.00"
                        value={specialDisc || null}
                        status={specialDisc > linesNet + 0.005 ? 'error' : undefined}
                        style={{ width: 140 }}
                        formatter={(v) => `${v ?? ''}`.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}
                        parser={(v) => Number((v ?? '').replace(/,/g, ''))}
                        onChange={(v) => onSpecialDiscChange?.(Number(v ?? 0))}
                      />
                    </div>
                    {useVat && (
                      <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', gap: 48 }}>
                        <span style={{ fontSize: 12, color: '#64748b' }}>VAT 7%</span>
                        <span style={{ fontSize: 12, fontWeight: 500, color: '#ca8a04' }}>+ ฿ {totalVat.toLocaleString('th-TH', { minimumFractionDigits: 2 })}</span>
                      </div>
                    )}
                    {useWht && (
                      <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', gap: 48 }}>
                        <span style={{ fontSize: 12, color: '#64748b' }}>WHT</span>
                        <span style={{ fontSize: 12, fontWeight: 500, color: '#dc2626' }}>- ฿ {totalWht.toLocaleString('th-TH', { minimumFractionDigits: 2 })}</span>
                      </div>
                    )}
                    <div style={{ borderTop: '0.5px solid #dbeafe', width: '100%', marginTop: 4, paddingTop: 6, display: 'flex', justifyContent: 'space-between', gap: 48 }}>
                      <span style={{ fontSize: 13, fontWeight: 500 }}>ยอดรวมสุทธิ</span>
                      <span style={{ fontSize: 15, fontWeight: 500, color: '#1e40af' }}>฿ {net.toLocaleString('th-TH', { minimumFractionDigits: 2 })}</span>
                    </div>
                  </div>
                </Table.Summary.Cell>
              </Table.Summary.Row>
            </Table.Summary>
          )
        }}
      />

      <div style={{ marginTop: 12 }}>
        <Button type="primary" icon={<PlusOutlined />} size="small" onClick={addRow} style={{ background: 'linear-gradient(135deg, #2563eb, #1d4ed8)', border: 'none' }}>
          เพิ่มแถว
        </Button>
      </div>

      <MaterialPickerModal
        open={materialRowKey !== null}
        onClose={() => setMaterialRowKey(null)}
        onConfirm={handleMaterialConfirm}
        compact
      />

      <CostCodeTreeModal
        open={costCodeModalRowKey !== null}
        onClose={() => setCostCodeModalRowKey(null)}
        onSelect={handleCostCodeSelect}
        projectCode={projectCode}
        jobTypeCode={jobTypeCode}
      />
    </div>
  )
}

export default WOItemsTable
