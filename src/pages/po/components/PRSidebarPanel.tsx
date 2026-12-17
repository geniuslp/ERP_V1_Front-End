import React, { useEffect, useState } from 'react'
import { Input, Table, Button, Descriptions, Empty, Spin, Space, Tag, Tooltip, Checkbox, Popover, message } from 'antd'
import { CloseOutlined, ArrowLeftOutlined, CheckOutlined, SearchOutlined, DownOutlined } from '@ant-design/icons'
import axios from 'axios'
import dayjs from 'dayjs'
import { useNavigate } from 'react-router-dom'
import { useAppSelector } from '@/store'
import { useReferenceVisibility } from '@/hooks/useReferenceVisibility'
import type { PRListItem, PRLineWithPOStatus, PRPriceHistoryEntry } from '@/types/pr'
import { ORDER_TYPE_LABEL } from '@/constants/orderTypes'
import { formatCostCodeDisplay } from '@/utils/costCode'
import { Resizable, type ResizeCallbackData } from 'react-resizable'
import 'react-resizable/css/styles.css'

const BASE_URL = (import.meta as any).env?.VITE_API_URL || 'http://localhost:8080/api/v1'

const LIST_WIDTH = 340
const DETAIL_WIDTH = 'min(1700px, 98vw)'

// Same react-resizable header-cell pattern as PRHistoryPage.tsx (no shared component exists in this codebase).
interface ResizableTitleProps extends React.HTMLAttributes<HTMLElement> {
  onResize?: (e: React.SyntheticEvent, data: ResizeCallbackData) => void
  width?: number
}
const ResizableTitle: React.FC<ResizableTitleProps> = (props) => {
  const { onResize, width, ...restProps } = props
  if (!width || !onResize) return <th {...restProps} />
  return (
    <Resizable
      width={width}
      height={0}
      minConstraints={[60, 0]}
      handle={
        <span
          className="react-resizable-handle"
          onClick={(e) => e.stopPropagation()}
          style={{ position: 'absolute', right: -5, bottom: 0, top: 0, width: 10, cursor: 'col-resize', zIndex: 1 }}
        />
      }
      onResize={onResize}
      draggableOpts={{ enableUserSelectHack: false }}
    >
      <th {...restProps} style={{ ...restProps.style, position: 'relative' }} />
    </Resizable>
  )
}

interface PRSidebarPanelProps {
  open: boolean
  onClose: () => void
  // Reuses POCreatePage's existing prOptions data source (from
  // getAvailablePRs) — same fields already fetched: pr_no, pr_date, status,
  // requested_by.
  prOptions: PRListItem[]
  prOptionsLoading: boolean
  selectedPrId: number | null
  existingPrLineIds: number[]
  // Fired when the user confirms "ใช้ PR นี้" with at least one line checked
  // — the parent (POCreatePage) both runs the same auto-fill it always did
  // on PR selection AND imports the checked lines, in one step.
  onUsePr: (prId: number, checkedLines: PRLineWithPOStatus[]) => void
}

// ── Merged from PRItemSelectionModal.tsx (the line-item table this sidebar's
// detail view now embeds directly, per the merge requirement) — column defs,
// status logic, and price-history popover reused as-is, adapted to local
// component scope. ──────────────────────────────────────────────────────
// GET /po/pr-lines/:id only returns lines with remaining > 0, so every listed row is either
// untouched ('available') or partly ordered already ('partial') — there is no 'taken' state.
type RowState = 'available' | 'partial'

const getRowState = (line: PRLineWithPOStatus): RowState =>
  line.qty_ordered > 0 ? 'partial' : 'available'

// Semantic tone per DESIGN.md: warning `#d97706` family for partial.
const rowBg: Record<RowState, string | undefined> = {
  available: undefined,
  partial: '#fffbeb',
}

const HISTORY_DISPLAY_LIMIT = 8

const formatCurrency = (v: number) =>
  `฿${v.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

const formatShortDate = (d?: string | null) => (d ? dayjs(d).format('DD MMM YYYY') : '-')

const truncate = (s: string, max: number) => (s.length > max ? `${s.slice(0, max)}…` : s)

const sectionTitleStyle: React.CSSProperties = {
  fontSize: 11,
  fontWeight: 500,
  color: '#60a5fa',
  textTransform: 'uppercase',
  letterSpacing: '.04em',
}

// Header info shown in the detail view's Descriptions block — a defensive
// subset read straight off GET /pr/:id's raw response (project_name isn't
// on the typed PRDetail yet, same as POCreatePage's own fetchPrDetail effect
// reading raw.project_name directly).
interface PrDetailHeader {
  pr_no: string
  status: string
  requested_by: string
  project_name?: string | null
  project_code?: string | null
  pr_date?: string
}

const PRSidebarPanel: React.FC<PRSidebarPanelProps> = ({
  open, onClose, prOptions, prOptionsLoading, selectedPrId, existingPrLineIds, onUsePr,
}) => {
  const accessToken = useAppSelector((s) => s.auth.tokens?.accessToken)
  const navigate = useNavigate()

  const [view, setView] = useState<'list' | 'detail'>('list')
  const [search, setSearch] = useState('')
  // which kind of Memo the PR came from: project Memo (blue) or Memo PD of Production (orange)
  const [memoKind, setMemoKind] = useState<'PROJECT' | 'PD'>('PROJECT')
  // Per-user ticks (Users page, Supply Chain only): which of the Project / Production tabs this user may see.
  const { showProject, showProduction } = useReferenceVisibility()
  const firstKind: 'PROJECT' | 'PD' = showProject ? 'PROJECT' : 'PD'
  const noTabs = !showProject && !showProduction

  const [detailLoading, setDetailLoading] = useState(false)
  const [detailPr, setDetailPr] = useState<PrDetailHeader | null>(null)
  const [detailPrId, setDetailPrId] = useState<number | null>(null)
  const [lines, setLines] = useState<PRLineWithPOStatus[]>([])
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set())
  const [openHistoryId, setOpenHistoryId] = useState<number | null>(null)
  const [selectedPrices, setSelectedPrices] = useState<Record<number, number>>({})

  // Detail view width: the user can drag the panel's left edge to widen/narrow it (null = default width).
  const [colWidths, setColWidths] = useState<Record<string, number>>({})
  const [detailW, setDetailW] = useState<number | null>(null)
  const [dragging, setDragging] = useState(false)
  const detailWidth = detailW != null ? `${detailW}px` : DETAIL_WIDTH
  const startResize = (e: React.MouseEvent) => {
    e.preventDefault()
    setDragging(true)
    const onMove = (ev: MouseEvent) => {
      const w = window.innerWidth - ev.clientX
      setDetailW(Math.max(700, Math.min(window.innerWidth, w)))
    }
    const onUp = () => {
      setDragging(false)
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }

  // Always reopen to the list view (same as MemoSidebarPanel's list→detail
  // flow starting fresh each time the panel opens).
  useEffect(() => {
    if (open) {
      setView('list')
      setSearch('')
      setMemoKind(firstKind)
    }
  }, [open, firstKind])

  const filteredOptions = prOptions.filter((pr) => {
    if (noTabs) return false
    if (memoKind === 'PD' && !pr.memo_pd_no) return false
    if (memoKind === 'PROJECT' && pr.memo_pd_no) return false
    if (!search.trim()) return true
    const haystack = `${pr.pr_no} ${pr.status} ${pr.requested_by} ${pr.project_code ?? ''} ${pr.project_name ?? ''} ${pr.memo_no ?? ''} ${pr.memo_pd_no ?? ''}`.toLowerCase()
    return haystack.includes(search.toLowerCase())
  })

  const handleCardClick = async (pr: PRListItem) => {
    setView('detail')
    setDetailLoading(true)
    setDetailPrId(pr.id)
    setSelectedIds(new Set())
    setSelectedPrices({})
    setOpenHistoryId(null)
    try {
      const headers = { Authorization: `Bearer ${accessToken}` }
      const [prRes, linesRes, orderableRes] = await Promise.all([
        axios.get(`${BASE_URL}/pr/${pr.id}`, { headers }),
        // Display data (unit, cost code, price history, referenced POs) — returns ALL lines.
        axios.get(`${BASE_URL}/pr/${pr.id}/lines-with-po-status`, { headers }),
        // Source of truth for WHICH lines are listed and their `remaining`.
        axios.get(`${BASE_URL}/po/pr-lines/${pr.id}`, { headers }),
      ])
      const rawPr = prRes.data?.data ?? prRes.data
      const rawLinesData = linesRes.data?.data ?? linesRes.data
      setDetailPr({
        pr_no: rawPr?.pr_no ?? pr.pr_no,
        status: rawPr?.status ?? pr.status,
        requested_by: rawPr?.requested_by ?? pr.requested_by,
        project_name: rawPr?.project_name ?? null,
        project_code: rawPr?.project_code ?? pr.project_code,
        pr_date: rawPr?.pr_date ?? pr.pr_date,
      })
      const rawLineList = Array.isArray(rawLinesData?.lines) ? rawLinesData.lines : []
      const rawOrderable = orderableRes.data?.data ?? orderableRes.data
      const remainingById = new Map<number, number>(
        (Array.isArray(rawOrderable) ? rawOrderable : []).map((o: any) => [Number(o.id), Number(o.remaining)]),
      )
      // Join on line id: only lines the backend returned from /po/pr-lines are shown, and
      // qty_remaining is overwritten with its `remaining` (qty_to_order - qty_ordered), which is
      // also the PO line's default qty and max.
      setLines(
        rawLineList
          .map((l: any) => ({ ...l, id: l.id ?? l.pr_line_id ?? l.line_no }))
          .filter((l: any) => remainingById.has(Number(l.id)))
          .map((l: any) => ({ ...l, qty_remaining: remainingById.get(Number(l.id)) as number })),
      )
    } catch (err: any) {
      const errMsg =
        err?.response?.data?.message || err?.response?.data?.error || err?.message || 'โหลดรายละเอียด PR ไม่สำเร็จ'
      message.error(errMsg)
      setDetailPr({
        pr_no: pr.pr_no, status: pr.status, requested_by: pr.requested_by,
        project_code: pr.project_code, pr_date: pr.pr_date,
      })
      setLines([])
    } finally {
      setDetailLoading(false)
    }
  }

  const toggleSelect = (id: number, checked: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (checked) next.add(id)
      else next.delete(id)
      return next
    })
  }

  const handleUsePrice = (lineId: number, price: number) => {
    setSelectedPrices((prev) => ({ ...prev, [lineId]: price }))
    setOpenHistoryId(null)
    message.success(`เลือกใช้ราคา ${formatCurrency(price)} สำหรับรายการนี้`)
  }

  const handleConfirm = () => {
    if (!detailPrId) return
    const checked = lines
      .filter((l) => selectedIds.has(l.id))
      .map((l) => ({ ...l, selected_unit_price: selectedPrices[l.id] }))
    onUsePr(detailPrId, checked)
  }

  const availableCount = lines.filter((l) => getRowState(l) === 'available').length
  const partialCount = lines.filter((l) => getRowState(l) === 'partial').length

  const renderPriceHistoryContent = (r: PRLineWithPOStatus) => {
    const history = r.price_history ?? []
    const visible = history.slice(0, HISTORY_DISPLAY_LIMIT)
    const moreCount = history.length - visible.length

    return (
      <div style={{ width: 580, maxWidth: '90vw', overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12, minWidth: 560 }}>
          <thead>
            <tr style={{ textAlign: 'left', color: '#6b7280', borderBottom: '1px solid #e5e7eb' }}>
              <th style={{ padding: '4px 6px' }}>Date</th>
              <th style={{ padding: '4px 6px' }}>Price/Unit</th>
              <th style={{ padding: '4px 6px', textAlign: 'center' }}>Qty</th>
              <th style={{ padding: '4px 6px' }}>Supplier</th>
              <th style={{ padding: '4px 6px' }}>Project</th>
              <th style={{ padding: '4px 6px' }}>PO No.</th>
              <th style={{ padding: '4px 6px' }} />
            </tr>
          </thead>
          <tbody>
            {visible.map((h: PRPriceHistoryEntry, idx: number) => (
              <tr key={idx} style={{ borderBottom: '1px solid #f3f4f6' }}>
                <td style={{ padding: '4px 6px', whiteSpace: 'nowrap' }}>{formatShortDate(h.date)}</td>
                <td style={{ padding: '4px 6px', fontWeight: 600, whiteSpace: 'nowrap' }}>{formatCurrency(h.price)}</td>
                <td style={{ padding: '4px 6px', textAlign: 'center' }}>{h.qty}</td>
                <td style={{ padding: '4px 6px' }}>{h.supplier_name}</td>
                <td style={{ padding: '4px 6px' }}>
                  {h.project_name ? (
                    <div>
                      <div>{h.project_name}</div>
                      {h.project_code && (
                        <div style={{ fontSize: 10, color: '#9ca3af' }}>{h.project_code}</div>
                      )}
                    </div>
                  ) : (
                    <span style={{ color: '#9ca3af', fontStyle: 'italic' }}>—</span>
                  )}
                </td>
                <td style={{ padding: '4px 6px', whiteSpace: 'nowrap' }}>{h.po_no}</td>
                <td style={{ padding: '4px 6px', whiteSpace: 'nowrap' }}>
                  <a onClick={() => handleUsePrice(r.id, h.price)}>Use this price</a>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {moreCount > 0 && (
          <div style={{ marginTop: 6, fontSize: 11, color: '#9ca3af', textAlign: 'center' }}>
            +{moreCount} more record(s)
          </div>
        )}
      </div>
    )
  }

  const baseColumns = [
    {
      title: '',
      key: 'select',
      width: 44,
      align: 'center' as const,
      render: (_: unknown, r: PRLineWithPOStatus) => {
        const alreadyInPo = existingPrLineIds.includes(r.id)
        const disabled = alreadyInPo
        const checkbox = (
          <Checkbox
            checked={selectedIds.has(r.id)}
            disabled={disabled}
            onChange={(e) => toggleSelect(r.id, e.target.checked)}
          />
        )
        if (!disabled) return checkbox
        const tooltipMsg = 'รายการนี้ถูกเลือกไว้ใน PO นี้แล้ว'
        return (
          <Tooltip title={tooltipMsg}>
            <span style={{ cursor: 'not-allowed' }}>{checkbox}</span>
          </Tooltip>
        )
      },
    },
    {
      title: 'Item',
      dataIndex: 'line_no',
      width: 50,
      align: 'center' as const,
    },
    {
      title: 'รหัสต้นทุน',
      key: 'cost_code',
      width: 120,
      render: (_: unknown, r: PRLineWithPOStatus) =>
        r.cost_code ? (
          <Tooltip title={r.cost_subgroup_name ?? ''}>
            <span style={{ fontFamily: 'monospace', fontSize: 12, whiteSpace: 'nowrap' }}>
              {formatCostCodeDisplay(r.cost_code)}
            </span>
          </Tooltip>
        ) : (
          <span style={{ color: '#9ca3af', fontSize: 12 }}>-</span>
        ),
    },
    {
      title: 'รหัสวัสดุ',
      dataIndex: 'mat_code',
      width: 190,
      render: (v: string) => <span style={{ whiteSpace: 'nowrap' }}>{v}</span>,
    },
    {
      title: 'รายละเอียด',
      dataIndex: 'mat_name',
      width: 460,
      render: (_: unknown, r: PRLineWithPOStatus) => {
        const text = `${r.mat_name ?? ''}${r.spec_name ? ' ' + r.spec_name : ''}`
        return (
          <span title={text} style={{ display: 'block', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {text}
          </span>
        )
      },
    },
    {
      title: 'จำนวน',
      dataIndex: 'qty_requested',
      width: 90,
      align: 'center' as const,
    },
    {
      title: 'หน่วย',
      dataIndex: 'unit',
      width: 70,
      align: 'center' as const,
    },
    {
      title: 'คงเหลือ',
      dataIndex: 'qty_remaining',
      width: 140,
      align: 'center' as const,
      render: (v: number, r: PRLineWithPOStatus) => (
        <div>
          <div style={{ color: '#16a34a', fontWeight: 600 }}>{v}</div>
          {getRowState(r) === 'partial' && (
            <div style={{ fontSize: 11, color: '#d97706' }}>
              สั่งไปแล้ว {r.qty_ordered}/{r.qty_requested}
            </div>
          )}
        </div>
      ),
    },
    {
      title: 'ราคาล่าสุด',
      key: 'last_price',
      width: 160,
      render: (_: unknown, r: PRLineWithPOStatus) => {
        if (r.last_price == null) {
          return <span style={{ color: '#9ca3af', fontStyle: 'italic', fontSize: 13 }}>No history</span>
        }

        const history = r.price_history ?? []
        const prevPrice = history[1]?.price
        const dealBg =
          prevPrice == null
            ? undefined
            : r.last_price < prevPrice
              ? '#f0fdf4'
              : r.last_price > prevPrice
                ? '#fef2f2'
                : undefined

        const isOpen = openHistoryId === r.id
        const usedPrice = selectedPrices[r.id]
        const lastProjectName = history[0]?.project_name

        return (
          <Popover
            open={isOpen}
            onOpenChange={(visible) => setOpenHistoryId(visible ? r.id : null)}
            trigger="click"
            placement="rightTop"
            content={renderPriceHistoryContent(r)}
          >
            <div style={{ display: 'inline-block', cursor: 'pointer' }}>
              <Space
                size={6}
                style={{ backgroundColor: dealBg, padding: '4px 8px', borderRadius: 4 }}
              >
                <span>
                  <div style={{ fontWeight: 600, fontSize: 13 }}>{formatCurrency(r.last_price)}</div>
                  <div style={{ fontSize: 11, color: '#9ca3af' }}>{formatShortDate(r.last_price_date)}</div>
                  {lastProjectName && (
                    <div style={{ fontSize: 11, color: '#2563eb', maxWidth: 150 }}>
                      📁 {truncate(lastProjectName, 30)}
                    </div>
                  )}
                </span>
                <DownOutlined
                  style={{
                    fontSize: 10,
                    color: '#6b7280',
                    transform: isOpen ? 'rotate(180deg)' : undefined,
                    transition: 'transform 0.15s',
                  }}
                />
              </Space>
              {usedPrice != null && (
                <div style={{ fontSize: 11, color: '#15803d', marginTop: 2 }}>
                  Using {formatCurrency(usedPrice)}
                </div>
              )}
            </div>
          </Popover>
        )
      },
    },
    {
      title: 'PO Ref.',
      dataIndex: 'referenced_pos',
      width: 200,
      render: (_: unknown, r: PRLineWithPOStatus) => {
        const state = getRowState(r)
        const pos = r.referenced_pos ?? []
        return (
          <Space direction="vertical" size={2}>
            {pos.length > 0 ? (
              <Space size={[4, 4]} wrap>
                {pos.map((p) => (
                  <Tag
                    key={p.po_id}
                    color="blue"
                    style={{ margin: 0, cursor: 'pointer' }}
                    onClick={() => navigate(`/po/approval/${p.po_id}`)}
                  >
                    {p.po_no}
                  </Tag>
                ))}
              </Space>
            ) : !r.price_history?.[0]?.po_no ? (
              <span style={{ fontSize: 13 }}>-</span>
            ) : null}
            {r.price_history?.[0]?.po_no && (
              <Tooltip title="PO ล่าสุดที่ซื้อวัสดุนี้">
                <a
                  style={{ fontSize: 11, whiteSpace: 'nowrap' }}
                  onClick={() => {
                    const id = r.price_history?.[0]?.po_id
                    if (id) navigate(`/po/approval/${id}`)
                  }}
                >
                  ล่าสุด: {r.price_history[0].po_no}
                </a>
              </Tooltip>
            )}
            {state === 'partial' && (
              <Tag color="orange" style={{ margin: 0 }}>สั่งบางส่วน</Tag>
            )}
          </Space>
        )
      },
    },
  ]

  // Every column except the checkbox one is drag-resizable; widths live in colWidths (falls back to the default above).
  const columns = (baseColumns as any[]).map((c) => {
    const k = String(c.key ?? c.dataIndex)
    if (k === 'select') return c
    const w: number = colWidths[k] ?? c.width ?? 120
    return {
      ...c,
      width: w,
      onHeaderCell: () => ({
        width: w,
        onResize: (_e: React.SyntheticEvent, d: ResizeCallbackData) =>
          setColWidths((prev) => ({ ...prev, [k]: Math.max(60, d.size.width) })),
      }),
    }
  })
  const tableScrollX = columns.reduce((sum, c) => sum + (c.width as number), 0)

  return (
    <>
      {open && (
        <div
          onClick={onClose}
          style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.35)', zIndex: 999 }}
        />
      )}
      <div
        style={{
          position: 'fixed',
          top: 0,
          right: 0,
          height: '100vh',
          width: open ? (view === 'detail' ? detailWidth : LIST_WIDTH) : 0,
          minWidth: open ? (view === 'detail' ? detailWidth : LIST_WIDTH) : 0,
          overflow: 'hidden',
          background: '#ffffff',
          zIndex: 1000,
          boxShadow: open ? '-4px 0 20px rgba(15,45,94,0.15)' : 'none',
          transition: dragging ? 'none' : 'width .25s cubic-bezier(.4,0,.2,1), min-width .25s cubic-bezier(.4,0,.2,1)',
          userSelect: dragging ? 'none' : undefined,
        }}
      >
        {open && view === 'detail' && (
          <div
            onMouseDown={startResize}
            title="ลากเพื่อปรับขนาด"
            style={{ position: 'absolute', top: 0, bottom: 0, left: 0, width: 8, cursor: 'ew-resize', zIndex: 5 }}
          />
        )}
        <div style={{ width: view === 'detail' ? detailWidth : LIST_WIDTH, height: '100%', position: 'relative' }}>

          {/* ── LIST VIEW ── */}
          <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 16px 8px' }}>
              <span style={sectionTitleStyle}>PR Order</span>
              <Button size="small" type="text" icon={<CloseOutlined />} onClick={onClose} />
            </div>

            <div style={{ padding: '0 16px 12px' }}>
              <Input
                prefix={<SearchOutlined style={{ color: '#9ca3af' }} />}
                placeholder="ค้นหา PR"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                allowClear
              />
              <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                {([
                  { value: 'PROJECT', label: 'Project', color: '#1d4ed8', bg: '#eff6ff', count: prOptions.filter((p) => !p.memo_pd_no).length },
                  { value: 'PD', label: 'Production', color: '#d97706', bg: '#fffbeb', count: prOptions.filter((p) => p.memo_pd_no).length },
                ] as const).filter((t) => (t.value === 'PROJECT' ? showProject : showProduction)).map((t) => {
                  const active = memoKind === t.value
                  return (
                    <div
                      key={t.value}
                      onClick={() => setMemoKind(t.value)}
                      style={{
                        flex: 1, textAlign: 'center', padding: '6px 0', borderRadius: 8, cursor: 'pointer',
                        fontWeight: 600, fontSize: 13, userSelect: 'none',
                        color: active ? '#fff' : t.color,
                        background: active ? t.color : t.bg,
                        border: `1px solid ${t.color}`,
                        boxShadow: active ? '0 2px 8px rgba(15,45,94,0.18)' : 'none',
                      }}
                    >
                      {t.label} ({t.count})
                    </div>
                  )
                })}
              </div>
            </div>

            <div style={{ flex: 1, overflow: 'auto', padding: '0 16px 16px' }}>
              {prOptionsLoading ? (
                <div style={{ textAlign: 'center', padding: 24 }}>
                  <Spin />
                </div>
              ) : filteredOptions.length === 0 ? (
                <Empty description={noTabs ? 'บัญชีนี้ไม่ได้รับสิทธิ์ดู Reference' : prOptions.length === 0 ? 'ไม่มี PR ที่ยังดึงได้' : 'ไม่พบ PR ที่ค้นหา'} />
              ) : (
                filteredOptions.map((pr) => (
                  <div
                    key={pr.id}
                    onClick={() => handleCardClick(pr)}
                    style={{
                      border: `0.5px solid ${pr.id === selectedPrId ? '#2563eb' : '#dbeafe'}`,
                      borderRadius: 8,
                      padding: '10px 12px',
                      marginBottom: 8,
                      cursor: 'pointer',
                      background: pr.id === selectedPrId ? '#eff6ff' : 'transparent',
                      transition: 'border-color .15s',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                      <span style={{ color: '#2563eb', fontWeight: 600, fontSize: 12 }}>{pr.pr_no}</span>
                      <Tag style={{ margin: 0, fontSize: 11 }}>{pr.status}</Tag>
                    </div>
                    {(() => {
                      const projectText = [pr.project_code, pr.project_name].filter(Boolean).join(' ')
                      return (
                        <div
                          title={projectText || undefined}
                          style={{
                            fontSize: 13, marginBottom: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                            color: projectText ? undefined : '#9ca3af',
                          }}
                        >
                          {projectText || '-'}
                        </div>
                      )
                    })()}
                    {(pr.memo_pd_no || pr.memo_no) && (
                      <div style={{ fontSize: 12, marginBottom: 2 }}>
                        <span style={{ color: '#6b7280' }}>Ref. MEMO </span>
                        <span style={{ color: pr.memo_pd_no ? '#d97706' : '#2563eb', fontWeight: 600 }}>{pr.memo_pd_no ?? pr.memo_no}</span>
                      </div>
                    )}
                    {pr.order_type && (
                      <Tag color="blue" style={{ margin: '0 0 2px', fontSize: 11 }}>
                        {ORDER_TYPE_LABEL[pr.order_type] ?? pr.order_type}
                      </Tag>
                    )}
                    <div style={{ fontSize: 11, color: '#60a5fa' }}>
                      {pr.pr_date ? dayjs(pr.pr_date).format('DD/MM/YYYY') : '—'}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* ── DETAIL VIEW (slides in via translateX) ── */}
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background: '#ffffff',
              display: 'flex',
              flexDirection: 'column',
              transform: view === 'detail' ? 'translateX(0)' : 'translateX(100%)',
              transition: 'transform .25s cubic-bezier(.4,0,.2,1)',
              zIndex: 2,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 16px 8px' }}>
              <Space size={8}>
                <Button size="small" type="text" icon={<ArrowLeftOutlined />} onClick={() => setView('list')} />
                <span style={{ color: '#2563eb', fontWeight: 600, fontSize: 13 }}>{detailPr?.pr_no}</span>
                {detailPr && <Tag style={{ margin: 0 }}>{detailPr.status}</Tag>}
              </Space>
              <Button size="small" type="text" icon={<CloseOutlined />} onClick={onClose} />
            </div>

            <div style={{ flex: 1, overflow: 'auto', padding: '0 16px 16px' }}>
              <Descriptions column={4} size="small" style={{ marginBottom: 12 }}>
                <Descriptions.Item label="Requester">{detailPr?.requested_by || '—'}</Descriptions.Item>
                <Descriptions.Item label="Project">{detailPr?.project_name || detailPr?.project_code || '—'}</Descriptions.Item>
                <Descriptions.Item label="Date">
                  {detailPr?.pr_date ? dayjs(detailPr.pr_date).format('DD/MM/YYYY') : '—'}
                </Descriptions.Item>
                <Descriptions.Item label="Status">{detailPr?.status || '—'}</Descriptions.Item>
              </Descriptions>

              <div style={{ marginBottom: 8, fontSize: 13, color: '#374151' }}>
                รายการคงเหลือให้ดึง {lines.length} รายการ — ยังไม่เคยสั่ง {availableCount} / สั่งบางส่วน {partialCount}
              </div>

              <Table
                rowKey="id"
                loading={detailLoading}
                dataSource={lines}
                columns={columns}
                pagination={false}
                size="small"
                components={{ header: { cell: ResizableTitle } }}
                scroll={{ x: tableScrollX, y: 480 }}
                onRow={(record) => ({ style: { backgroundColor: rowBg[getRowState(record)] } })}
                locale={{ emptyText: <Empty description="ไม่มีรายการคงเหลือให้ดึง" /> }}
              />
            </div>

            <div style={{ padding: 16, borderTop: '0.5px solid #dbeafe', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
              <span style={{ color: '#6b7280', fontSize: 13 }}>เลือกแล้ว {selectedIds.size} รายการ</span>
              <Button
                type="primary"
                icon={<CheckOutlined />}
                disabled={selectedIds.size === 0 || !detailPrId}
                onClick={handleConfirm}
                style={{
                  background: 'linear-gradient(135deg, #2563eb, #1d4ed8)',
                  border: 'none',
                  boxShadow: '0 4px 16px rgba(37,99,235,0.4)',
                }}
              >
                ใช้ PR นี้
              </Button>
            </div>
          </div>

        </div>
      </div>
    </>
  )
}

export default PRSidebarPanel
