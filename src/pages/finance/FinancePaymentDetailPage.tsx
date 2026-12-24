import { formatMoney } from '@/utils/formatMoney'
import FormattedNote from '@/components/common/FormattedNote'
import React, { useEffect, useRef, useState } from 'react'
import { Card, Table, Descriptions, Form, InputNumber, DatePicker, Select, Input, Button, Space, Alert, Modal, Tag, Tooltip, message } from 'antd'
import { SaveOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { useNavigate, useParams, useLocation } from 'react-router-dom'
import axios from 'axios'
import type { ColumnsType } from 'antd/es/table'
import PageHeader from '@/components/common/PageHeader'
import FinanceProjectsCell from '@/components/finance/FinanceProjectsCell'
import WOContractorLogPanel from '@/components/workOrder/WOContractorLogPanel'
import FinanceInstallmentsSection, { type SelectedInstallment, type InstallmentsSectionHandle } from '@/components/finance/FinanceInstallmentsSection'
import PermissionButton from '@/components/common/PermissionButton'
import { useAppSelector } from '@/store'
import { financeService, isRecordPaymentBlocked, RECORD_PAYMENT_BLOCKED_TIP } from '@/services/financeService'
import { poApprovalService } from '@/services/poApprovalService'
import { pettyCashService } from '@/services/pettyCashService'
import type { PettyCashRequisition, PettyCashLine } from '@/types/pettyCash'
import POStatusBadges from '@/components/po/POStatusBadge'
import WOStatusBadge from '@/components/workOrder/WOStatusBadge'
import { FINANCE_DOC_TYPE_LABEL, type FinanceDocType, type FinancePaymentListItem, type FinancePaymentLogEntry } from '@/types/finance'
import type { POStatus, PODetail, POLine } from '@/types/po'
import { formatCostCodeDisplay } from '@/utils/costCode'
import type { WOStatus } from '@/types/workOrder'
import { JOB_TYPES } from '@/constants/jobTypes'
import { ORDER_TYPE_LABEL } from '@/constants/orderTypes'

// "FS01101 — Stock": the Cost Code plus its name (subgroup name) when the API sent one — PO and PC lines.
const costCodeLabel = (r: { cost_code?: string | null; cost_name?: string | null; cost_subgroup_name?: string | null }) => {
  const code = r.cost_code ? formatCostCodeDisplay(r.cost_code) : ''
  const name = (r.cost_name || r.cost_subgroup_name || '').trim()
  return name ? `${code} — ${name}` : code
}

const BASE_URL = (import.meta as any).env?.VITE_API_URL

const cardStyle: React.CSSProperties = {
  borderRadius: 12,
  border: 'none',
  boxShadow: '0 2px 12px rgba(15,45,94,0.08)',
}

const thb = (n: number) => (n ?? 0).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

interface UserOption { value: number; label: string }

const FinancePaymentDetailPage: React.FC = () => {
  const navigate = useNavigate()
  const location = useLocation()
  const { docType, docId } = useParams<{ docType: FinanceDocType; docId: string }>()
  const accessToken = useAppSelector((s) => s.auth.tokens?.accessToken) ?? ''

  // Passed from FinancePaymentsPage's row click so the doc info renders
  // instantly without an extra round trip — GET /finance/payments has no
  // single-doc variant, only the paginated list, so a direct deep-link
  // (no nav state) falls back to re-fetching the whole list and locating
  // this id client-side (see fetchDoc below).
  const [docItem, setDocItem] = useState<FinancePaymentListItem | null>(
    (location.state as any)?.docItem ?? null,
  )
  const [docLoading, setDocLoading] = useState(false)

  const [log, setLog] = useState<FinancePaymentLogEntry[]>([])
  const [logLoading, setLogLoading] = useState(false)

  // Full PO detail (incl. line items) — only fetched/rendered when
  // docType === 'PO', via the same GET /po/:id call POApprovalDetailPage.tsx
  // already uses. Other doc types (WO, etc.) are untouched.
  const [poDetail, setPoDetail] = useState<PODetail | null>(null)
  const [poDetailLoading, setPoDetailLoading] = useState(false)

  // Full petty cash document (header + lines) — only fetched/rendered when docType === 'PC', same idea as poDetail.
  const [pcDetail, setPcDetail] = useState<PettyCashRequisition | null>(null)
  const [pcDetailLoading, setPcDetailLoading] = useState(false)

  const [users, setUsers] = useState<UserOption[]>([])
  const [usersLoading, setUsersLoading] = useState(false)

  const [submitting, setSubmitting] = useState(false)
  const [cancelTarget, setCancelTarget] = useState<FinancePaymentLogEntry | null>(null)
  const [cancelReason, setCancelReason] = useState('')
  const [cancelling, setCancelling] = useState(false)
  const [form] = Form.useForm()

  const [selectedInst, setSelectedInst] = useState<SelectedInstallment[]>([])
  const instRef = useRef<InstallmentsSectionHandle>(null)
  const [instReloadKey, setInstReloadKey] = useState(0)
  const selectedSum = Math.round(selectedInst.reduce((s, i) => s + i.amount, 0) * 100) / 100
  const hasSelection = selectedInst.length > 0

  const enteredAmount = Form.useWatch('amount_paid', form) as number | undefined
  // WO only: net payable of the contractor bills already SAVED (บันทึกงานของผู้รับเหมา), counted as paid.
  const [billPaid, setBillPaid] = useState(0)
  // WO: the contract value (ex VAT) is the base for "remaining"; the document's own net_amount can differ from it.
  const [woContractValue, setWoContractValue] = useState(0)
  // WO retention (เงินประกัน) — held back, so it is not part of what is still payable.
  const [woRetention, setWoRetention] = useState(0)
  // AP lock: a document paid in full cannot get new / changed bills. Only a Finance Manager may (canOverride), with a reason
  // that is sent with every save (override_reason) and kept by the backend.
  const [apLock, setApLock] = useState<{ closed: boolean; canOverride: boolean }>({ closed: false, canOverride: false })
  const [overrideReason, setOverrideReason] = useState('')
  const [overrideOpen, setOverrideOpen] = useState(false)
  const [overrideDraft, setOverrideDraft] = useState('')
  const lockKey = `${docType}-${docId}`
  useEffect(() => { setOverrideReason('') }, [lockKey])
  // Re-read after every bill change (the panel reports the paid / contract / retention figures after each save).
  useEffect(() => {
    if (!docType || !docId || !['WO', 'PO', 'PC'].includes(docType)) return
    let live = true
    axios
      .get(`${BASE_URL}/wo-contractor-log/lock/${docType.toLowerCase()}/${docId}`, { headers: { Authorization: `Bearer ${accessToken}` } })
      .then((res) => {
        const d = res.data?.data
        if (live && d) setApLock({ closed: !!d.closed, canOverride: !!d.can_override })
      })
      .catch(() => { /* leave the page as it is: the API still enforces the lock on save */ })
    return () => { live = false }
  }, [docType, docId, billPaid, woContractValue, woRetention, accessToken])
  const apLocked = apLock.closed && !overrideReason


  // Auto-fill with the selected sum (capped at the remaining balance) whenever the selection
  // or a selected row's amount changes; the user can still overtype until the next change.
  const selectionSig = selectedInst.map((i) => i.key).join('|')
  useEffect(() => {
    if (!hasSelection) return
    const cap = docItem ? remaining : undefined // the remaining shown on the card (WO: contract value - paid)
    const v = cap != null ? Math.min(selectedSum, cap) : selectedSum
    form.setFieldsValue({ amount_paid: Math.round(v * 100) / 100 })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectionSig, selectedSum])

  const fetchDoc = async () => {
    if (!docType || !docId) return
    setDocLoading(true)
    try {
      setDocItem(await financeService.getOne(accessToken, docType, docId))
    } catch (err: any) {
      message.error(err?.response?.data?.message || err?.message || 'โหลดข้อมูลเอกสารไม่สำเร็จ')
    } finally {
      setDocLoading(false)
    }
  }

  const fetchLog = async () => {
    if (!docType || !docId) return
    setLogLoading(true)
    try {
      const items = await financeService.getLog(accessToken, docType, docId)
      setLog(items)
    } catch (err: any) {
      message.error(err?.response?.data?.message || err?.message || 'โหลดประวัติการจ่ายเงินไม่สำเร็จ')
    } finally {
      setLogLoading(false)
    }
  }

  const fetchPoDetail = async () => {
    if (!docId || docType !== 'PO') return
    setPoDetailLoading(true)
    try {
      const res = await poApprovalService.getDetail(accessToken, docId)
      setPoDetail(res.data.data)
    } catch (err: any) {
      message.error(err?.response?.data?.message || err?.message || 'โหลดข้อมูล PO ไม่สำเร็จ')
    } finally {
      setPoDetailLoading(false)
    }
  }

  const fetchPcDetail = async () => {
    if (!docId || docType !== 'PC') return
    setPcDetailLoading(true)
    try {
      setPcDetail(await pettyCashService.get(accessToken, docId))
    } catch (err: any) {
      message.error(err?.response?.data?.message || err?.message || 'โหลดข้อมูลเงินสดย่อยไม่สำเร็จ')
    } finally {
      setPcDetailLoading(false)
    }
  }

  const fetchUsers = async () => {
    setUsersLoading(true)
    try {
      const res = await axios.get(`${BASE_URL}/users/allUser`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      })
      const list = Array.isArray(res.data) ? res.data : res.data?.data ?? []
      setUsers(list.map((u: any) => ({ value: u.id, label: u.full_name ?? u.fullName ?? u.username })))
    } catch {
      message.error('โหลดรายชื่อผู้ใช้ไม่สำเร็จ')
    } finally {
      setUsersLoading(false)
    }
  }

  useEffect(() => {
    if (!docItem) fetchDoc()
    fetchLog()
    fetchUsers()
    if (docType === 'PO') fetchPoDetail()
    if (docType === 'PC') fetchPcDetail()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docType, docId])

  // Same as the backend: sum of every row, reversal (negative) rows included.
  const loggedPaid = docItem?.paid_amount ?? log.reduce((s, l) => s + l.amount_paid, 0)
  const paidAmount = loggedPaid + billPaid
  // WO, PO and petty cash all record payments through the contractor-log bills (WOContractorLogPanel) instead of the payment form.
  const isLogDoc = docType === 'WO' || docType === 'PO' || docType === 'PC'
  const baseAmount = isLogDoc && woContractValue > 0 ? woContractValue : (docItem?.net_amount ?? 0)
  const remaining = isLogDoc && woContractValue > 0
    ? Math.max(baseAmount - woRetention - paidAmount, 0)
    // the API's remaining_to_pay already counts the saved bills
    : Math.max(docItem?.remaining_to_pay ?? Math.max(baseAmount - loggedPaid - billPaid, 0), 0)
  // Remaining is only trustworthy once the document itself has loaded.
  const fullyPaid = !!docItem && remaining <= 0
  const cancelledIds = new Set(log.filter((l) => l.reverses_id != null).map((l) => l.reverses_id as number))

  const handleSubmit = async () => {
    try {
      const plan = hasSelection ? instRef.current?.getPlan() : undefined
      if (plan?.hasEmptyRow) {
        message.warning('กรุณาระบุ % หรือจำนวนเงินให้ครบทุกงวด')
        return
      }
      const values = await form.validateFields()
      if (!docType || !docId) return
      setSubmitting(true)
      await financeService.recordPayment(accessToken, {
        doc_type: docType,
        doc_id: Number(docId),
        amount_paid: values.amount_paid,
        paid_date: values.paid_date ? values.paid_date.format('YYYY-MM-DD') : undefined,
        paid_by: values.paid_by,
        remark: values.remark || undefined,
        installments: plan?.installments,
        installment_numbers: plan?.selectedNumbers,
      })
      message.success('บันทึกการจ่ายเงินสำเร็จ')
      form.resetFields()
      setSelectedInst([])
      setInstReloadKey((k) => k + 1)
      fetchLog()
      fetchDoc()
    } catch (err: any) {
      if (err?.errorFields) return
      message.error(err?.response?.data?.message || err?.message || 'บันทึกการจ่ายเงินไม่สำเร็จ')
    } finally {
      setSubmitting(false)
    }
  }

  const handleCancel = async () => {
    if (!cancelTarget) return
    const reason = cancelReason.trim()
    if (!reason) {
      message.warning('กรุณาระบุเหตุผลการยกเลิก')
      return
    }
    setCancelling(true)
    try {
      await financeService.cancelPayment(accessToken, cancelTarget.id, reason)
      message.success('ยกเลิกการจ่ายสำเร็จ')
      setCancelTarget(null)
      setCancelReason('')
      fetchLog()
      fetchDoc()
    } catch (err: any) {
      message.error(err?.response?.data?.message || err?.response?.data?.error || 'ยกเลิกการจ่ายไม่สำเร็จ กรุณาลองใหม่อีกครั้ง')
    } finally {
      setCancelling(false)
    }
  }

  const logColumns: ColumnsType<FinancePaymentLogEntry> = [
    {
      title: 'วันที่จ่าย',
      dataIndex: 'paid_date',
      key: 'paid_date',
      render: (v: string) => (v ? dayjs(v).format('DD/MM/YYYY') : '—'),
    },
    {
      title: 'จำนวนเงิน',
      dataIndex: 'amount_paid',
      key: 'amount_paid',
      align: 'right',
      render: (v: number, r: FinancePaymentLogEntry) => (
        <span
          style={
            v < 0
              ? { color: '#dc2626', fontStyle: 'italic', fontWeight: 600 }
              : cancelledIds.has(r.id)
                ? { fontWeight: 600, textDecoration: 'line-through', color: '#9ca3af' }
                : { fontWeight: 600 }
          }
        >
          {v < 0 ? `(${thb(Math.abs(v))})` : thb(v)}
        </span>
      ),
    },
    { title: 'ผู้จ่ายเงิน', dataIndex: 'paid_by_name', key: 'paid_by_name', render: (v?: string) => v || '—' },
    { title: 'หมายเหตุ', dataIndex: 'remark', key: 'remark', render: (v?: string) => <FormattedNote value={v} empty="—" /> },
    {
      title: '',
      key: 'reversal-tag',
      render: (_: unknown, r: FinancePaymentLogEntry) =>
        r.amount_paid < 0 ? (
          <span style={{ color: '#dc2626', fontStyle: 'italic', fontSize: 12 }}>รายการยกเลิก (Reversal)</span>
        ) : cancelledIds.has(r.id) ? (
          <Tag>ยกเลิกแล้ว</Tag>
        ) : null,
    },
    {
      title: 'ยกเลิก',
      key: 'cancel',
      render: (_: unknown, r: FinancePaymentLogEntry) =>
        r.amount_paid > 0 && !cancelledIds.has(r.id) ? (
          <PermissionButton
            menuCode="MENU_FINANCE_PAYMENTS"
            action="write"
            danger
            size="small"
            onClick={() => {
              setCancelReason('')
              setCancelTarget(r)
            }}
          >
            ยกเลิกการจ่าย
          </PermissionButton>
        ) : null,
    },
  ]

  // Same columns as POApprovalDetailPage.tsx's lineColumns, reused verbatim
  // so the line-item shape/rendering stays consistent between the two pages.
  const poLineColumns: ColumnsType<POLine> = [
    {
      title: 'ลำดับ',
      dataIndex: 'line_no',
      key: 'line_no',
      width: 70,
    },
    {
      title: 'Cost Code',
      key: 'cost_code',
      render: (_: unknown, r: POLine) =>
        r.cost_code ? <span>{costCodeLabel(r)}</span> : <span style={{ color: '#9ca3af' }}>-</span>,
    },
    {
      title: 'รหัสวัสดุ',
      dataIndex: 'mat_code',
      key: 'mat_code',
      width: 130,
      render: (v: string) => <span style={{ fontFamily: 'monospace' }}>{v}</span>,
    },
    {
      title: 'ชื่อวัสดุ',
      key: 'mat_name',
      render: (_: unknown, r: POLine) => (
        <div>
          <div>{r.mat_name ?? '—'}</div>
          <div style={{ fontSize: 12, color: '#888' }}>
            {[r.group_name, r.subgroup_name].filter(Boolean).join(' › ')}
          </div>
        </div>
      ),
    },
    {
      title: 'Spec / Brand',
      key: 'spec_brand',
      render: (_: unknown, r: POLine) => (
        <div>
          <div>{r.spec ?? '—'}</div>
          <div style={{ fontSize: 12, color: '#888' }}>{r.brand ?? ''}</div>
        </div>
      ),
    },
    {
      title: 'จำนวนสั่ง',
      key: 'qty_ordered',
      width: 120,
      render: (_: unknown, r: POLine) =>
        `${r.qty_ordered.toLocaleString()} ${r.unit_name ?? ''}`,
    },
    {
      title: 'ราคา/หน่วย',
      dataIndex: 'unit_price',
      key: 'unit_price',
      width: 120,
      render: (v: number) => formatMoney(v),
    },
    {
      title: 'มูลค่า',
      dataIndex: 'amount',
      key: 'amount',
      width: 130,
      render: (v: number) => formatMoney(v),
    },
    {
      title: 'จำนวนที่รับของแล้ว',
      key: 'qty_received',
      width: 140,
      render: (_: unknown, r: POLine) =>
        `${Number(r.qty_received ?? 0).toLocaleString()} ${r.unit_name ?? ''}`,
    },
    {
      title: 'สถานะ',
      dataIndex: 'status',
      key: 'status',
      width: 110,
    },
    {
      title: 'หมายเหตุ',
      dataIndex: 'remarks',
      key: 'remarks',
      render: (v: string | undefined) => v ?? '—',
    },
  ]

  // Petty cash lines, laid out like the PO line table above.
  const pcLineColumns: ColumnsType<PettyCashLine> = [
    { title: 'ลำดับ', dataIndex: 'line_no', key: 'line_no', width: 70 },
    {
      title: 'โครงการ',
      key: 'project',
      render: (_: unknown, r: PettyCashLine) =>
        r.project_code ? `${r.project_code} ${r.project_name ?? ''}`.trim() : <span style={{ color: '#9ca3af' }}>-</span>,
    },
    {
      title: 'Cost Code',
      key: 'cost_code',
      render: (_: unknown, r: PettyCashLine) =>
        r.cost_code ? <span>{costCodeLabel(r)}</span> : <span style={{ color: '#9ca3af' }}>-</span>,
    },
    {
      title: 'รหัสวัสดุ',
      dataIndex: 'mat_code',
      key: 'mat_code',
      width: 130,
      render: (v: string) => <span style={{ fontFamily: 'monospace' }}>{v}</span>,
    },
    {
      title: 'ชื่อวัสดุ / รายละเอียด',
      key: 'mat_name',
      render: (_: unknown, r: PettyCashLine) => (
        <div>
          <div>{r.mat_name_th ?? r.item_name ?? '—'}</div>
          {r.description ? <div style={{ fontSize: 12, color: '#888' }}>{r.description}</div> : null}
        </div>
      ),
    },
    {
      title: 'จำนวน',
      key: 'qty',
      width: 110,
      render: (_: unknown, r: PettyCashLine) => `${Number(r.qty).toLocaleString()} ${r.unit ?? ''}`,
    },
    { title: 'ราคา/หน่วย', dataIndex: 'unit_price', key: 'unit_price', width: 120, align: 'right', render: (v: number) => formatMoney(v) },
    { title: 'มูลค่า', dataIndex: 'amount', key: 'amount', width: 130, align: 'right', render: (v: number) => formatMoney(v) },
    { title: 'หมายเหตุ', dataIndex: 'remarks', key: 'remarks', render: (v: string | null | undefined) => v ?? '—' },
  ]

  return (
    <div>
      <PageHeader
        title={`รายละเอียดการจ่ายเงิน — ${docItem?.doc_no ?? docId ?? ''}`}
        subtitle={docType ? FINANCE_DOC_TYPE_LABEL[docType] ?? docType : ''}
        breadcrumbs={[{ title: 'Home' }, { title: 'การเงิน' }, { title: 'การจ่ายเงิน' }, { title: docItem?.doc_no ?? '' }]}
      />

      <Card style={{ ...cardStyle, marginBottom: 20 }} loading={docLoading || (docType === 'PO' && poDetailLoading) || (docType === 'PC' && pcDetailLoading)}>
        <Descriptions column={4} bordered size="small">
          <Descriptions.Item label="เลขที่เอกสาร">
            {docType === 'WO' && docId && docItem?.doc_no
              ? <a onClick={() => navigate(`/work-order/${docId}`)}>{docItem.doc_no}</a>
              : (docItem?.doc_no ?? '—')}
            {docType === 'PC' && docItem && (
              <a style={{ marginLeft: 8 }} onClick={() => navigate(`/petty-cash/${docItem.id}`)}>เปิดเอกสาร</a>
            )}
          </Descriptions.Item>
          <Descriptions.Item label="โครงการ">{docItem ? <FinanceProjectsCell item={docItem} /> : '—'}</Descriptions.Item>
          <Descriptions.Item label="มูลค่าสุทธิ">{docItem ? thb(baseAmount) : '—'}</Descriptions.Item>
          <Descriptions.Item label="สถานะ">
            {docItem
              ? docType === 'PO'
                ? <POStatusBadges status={docItem.status as POStatus} />
                : docType === 'PC'
                  ? <Tag color="success">{docItem.status === 'APPROVED' ? 'อนุมัติแล้ว' : docItem.status}</Tag>
                  : <WOStatusBadge status={docItem.status as WOStatus} />
              : '—'}
          </Descriptions.Item>
          {/* PC: the same detail block as PO, filled from the petty cash document. */}
          {docType === 'PC' && (
            <>
              <Descriptions.Item label="ผู้ขอเบิก">{pcDetail?.requested_by_name ?? '—'}</Descriptions.Item>
              <Descriptions.Item label="ผู้รับเงิน">{pcDetail?.payee_name || pcDetail?.requested_by_name || '—'}</Descriptions.Item>
              <Descriptions.Item label="วันที่เอกสาร">{pcDetail?.pc_date ? dayjs(pcDetail.pc_date).format('DD/MM/YYYY') : '—'}</Descriptions.Item>
              <Descriptions.Item label="แผนก">{pcDetail?.dept_name ?? '—'}</Descriptions.Item>
              <Descriptions.Item label="วัตถุประสงค์" span={4}>{pcDetail?.purpose ?? '—'}</Descriptions.Item>
              <Descriptions.Item label="หมายเหตุ" span={4}>{pcDetail?.remarks ?? '—'}</Descriptions.Item>
            </>
          )}
          {/* PO: the document details that used to sit in their own card. */}
          {docType === 'PO' && (
            <>
              <Descriptions.Item label="Supplier">{poDetail?.supplier_name ?? '—'}</Descriptions.Item>
              <Descriptions.Item label="ประเภทการสั่งซื้อ">
                {poDetail?.order_type ? (ORDER_TYPE_LABEL[poDetail.order_type] ?? poDetail.order_type) : '—'}
              </Descriptions.Item>
              <Descriptions.Item label="ประเภท Job">
                {poDetail?.job_code ? (JOB_TYPES.find((jt) => jt.code === poDetail.job_code)?.label ?? poDetail.job_code) : '—'}
              </Descriptions.Item>
              <Descriptions.Item label="เงื่อนไขการชำระ">{poDetail?.payment_terms ?? '—'}</Descriptions.Item>
              <Descriptions.Item label="ภาษีมูลค่าเพิ่ม (VAT)">{poDetail ? thb(poDetail.vat_amount) : '—'}</Descriptions.Item>
              <Descriptions.Item label="ที่อยู่จัดส่ง" span={3}>{poDetail?.location_text ?? '—'}</Descriptions.Item>
              <Descriptions.Item label="หมายเหตุ" span={4}>{poDetail?.remarks ?? '—'}</Descriptions.Item>
            </>
          )}
        </Descriptions>

        {docItem?.is_advance_payment && (
          <div style={{ marginTop: 16, padding: 16, borderRadius: 10, background: '#eff6ff', border: '1px solid #1d4ed8' }}>
            <div style={{ color: '#1d4ed8', fontWeight: 600, marginBottom: 4 }}>Advance Payment</div>
            <div style={{ whiteSpace: 'pre-wrap' }}>{docItem.advance_payment_note || '—'}</div>
          </div>
        )}

        <div style={{ display: 'flex', gap: 24, marginTop: 20 }}>
          <div style={{ flex: 1, padding: 16, background: '#f0fdf4', borderRadius: 10 }}>
            <div style={{ fontSize: 12, color: '#64748b', marginBottom: 4 }}>จ่ายแล้ว</div>
            <div style={{ fontSize: 22, fontWeight: 700, color: '#16a34a' }}>{thb(paidAmount)} บาท</div>
          </div>
          <div style={{ flex: 1, padding: 16, background: remaining > 0 ? '#fffbeb' : '#f0fdf4', borderRadius: 10 }}>
            <div style={{ fontSize: 12, color: '#64748b', marginBottom: 4 }}>คงเหลือต้องจ่าย</div>
            <div style={{ fontSize: 22, fontWeight: 700, color: remaining > 0 ? '#d97706' : '#16a34a' }}>{thb(remaining)} บาท</div>
          </div>
          {/* WO / PO: the retention (เงินประกันผลงาน) held back from the bills; it is not part of "คงเหลือต้องจ่าย". */}
          {isLogDoc && (
            <div style={{ flex: 1, padding: 16, background: '#fff1f2', borderRadius: 10 }}>
              <div style={{ fontSize: 12, color: '#64748b', marginBottom: 4 }}>เงินประกันผลงาน</div>
              <div style={{ fontSize: 22, fontWeight: 700, color: '#e11d48' }}>{thb(woRetention)} บาท</div>
            </div>
          )}
        </div>
      </Card>

      {isLogDoc && docId && (
        <Card title={docType === 'PC' ? 'บันทึกการจ่ายเงินของเงินสดย่อย' : docType === 'PO' ? 'บันทึกการจ่ายเงินของใบสั่งซื้อ' : 'บันทึกงานของผู้รับเหมาตามใบสั่งจ้าง'} style={{ ...cardStyle, marginBottom: 20 }}>
          {apLock.closed && (
            <Alert
              style={{ marginBottom: 16 }}
              type={overrideReason ? 'info' : 'warning'}
              showIcon
              message={overrideReason ? 'กำลังแก้ไขด้วยสิทธิ์ Finance Manager' : 'จ่ายเงินครบแล้ว — ล็อกการแก้ไข'}
              description={overrideReason
                ? `เหตุผล: ${overrideReason} (บันทึกไว้ในประวัติการแก้ไข)`
                : apLock.canOverride
                  ? 'เอกสารนี้จ่ายครบ 100% แล้ว หากต้องแก้ไขต้องระบุเหตุผล'
                  : 'เอกสารนี้จ่ายครบ 100% แล้ว แก้ไขได้เฉพาะ Finance Manager'}
              action={apLock.canOverride && !overrideReason ? (
                <Button size="small" type="primary" onClick={() => { setOverrideDraft(''); setOverrideOpen(true) }}>แก้ไข (Finance Manager)</Button>
              ) : undefined}
            />
          )}
          <WOContractorLogPanel {...(docType === 'PC' ? { pcId: Number(docId) } : docType === 'PO' ? { poId: Number(docId) } : { woId: Number(docId) })} onBillsPaidChange={(paid, contract, retention) => { setBillPaid(paid); setWoContractValue(contract); setWoRetention(retention) }} locked={apLocked} overrideReason={overrideReason || undefined} />
        </Card>
      )}

      {docType === 'PC' && (
        <Card title="รายการเบิกเงินสดย่อย" style={{ ...cardStyle, marginBottom: 20 }}>
          <Table
            rowKey="id"
            loading={pcDetailLoading}
            dataSource={pcDetail?.lines ?? []}
            columns={pcLineColumns}
            pagination={false}
            size="small"
            locale={{ emptyText: 'ไม่มีรายการ' }}
          />
        </Card>
      )}

      {docType === 'PO' && (
        <Card title="รายการสินค้า / วัสดุ" style={{ ...cardStyle, marginBottom: 20 }}>
          <Table
            rowKey="id"
            loading={poDetailLoading}
            dataSource={poDetail?.lines ?? []}
            columns={poLineColumns}
            pagination={false}
            size="small"
            locale={{ emptyText: 'ไม่มีรายการสินค้า' }}
          />
        </Card>
      )}

      {/* WO / PO / PC: the contractor log card above replaces installments / new payment. */}
      {docType && !isLogDoc && docId && (
        <FinanceInstallmentsSection
          ref={instRef}
          accessToken={accessToken}
          docType={docType}
          docId={docId}
          reloadKey={instReloadKey}
          onSelectedChange={setSelectedInst}
        />
      )}

      {/* WO / PO: payments are recorded through the contractor-log bills above, so there is no separate history card. */}
      {!isLogDoc && (
      <Card title="ประวัติการจ่ายเงิน" style={{ ...cardStyle, marginBottom: 20 }}>
        <Table
          rowKey="id"
          loading={logLoading}
          columns={logColumns}
          dataSource={log}
          onRow={(r) => (cancelledIds.has(r.id) ? { style: { background: '#f5f5f5', color: '#9ca3af' } } : {})}
          pagination={false}
          locale={{ emptyText: 'ยังไม่มีประวัติการจ่ายเงิน' }}
        />
      </Card>
      )}

      {isLogDoc ? null : fullyPaid ? (
        <>
          <Alert
            type="info"
            showIcon
            message="เอกสารนี้จ่ายครบแล้ว หากต้องการจ่ายใหม่ให้ยกเลิกรายการจ่ายก่อน"
            style={{ marginBottom: 16 }}
          />
          <Button type="primary" onClick={() => navigate('/finance/payments')}>กลับไปรายการ</Button>
        </>
      ) : (
      <Card title="บันทึกการจ่ายเงินใหม่" style={cardStyle}>
        <Form autoComplete="off" form={form} layout="vertical" initialValues={{ paid_date: dayjs() }}>
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
            <Form.Item
              name="amount_paid"
              label="จำนวนเงิน"
              extra={
                <>
                  {docItem && <div>{`คงเหลือ ${thb(remaining)} บาท`}</div>}
                  {hasSelection && (
                    <div>{`ผลรวมงวดที่เลือก (งวดที่ ${selectedInst.map((i) => i.no).join(', ')}): ${thb(selectedSum)}`}</div>
                  )}
                  {hasSelection && enteredAmount != null && Math.abs(enteredAmount - selectedSum) > 0.01 && (
                    <div style={{ color: '#d97706' }}>{`ยอดที่กรอก ${thb(enteredAmount)} ไม่เท่ากับงวดที่เลือก ${thb(selectedSum)}`}</div>
                  )}
                </>
              }
              rules={[
                { required: true, message: 'กรุณากรอกจำนวนเงิน' },
                { type: 'number', min: 0.01, message: 'จำนวนเงินต้องมากกว่า 0' },
                ...(docItem ? [{ type: 'number' as const, max: remaining, message: `จำนวนเงินต้องไม่เกินยอดคงเหลือ ${thb(remaining)} บาท` }] : []),
              ]}
              style={{ width: 260 }}
            >
              <InputNumber step={0.01} precision={2} style={{ width: '100%' }} formatter={(v) => `${v}`} />
            </Form.Item>
            <Form.Item name="paid_date" label="วันที่จ่าย" style={{ width: 200 }}>
              <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" />
            </Form.Item>
            <Form.Item
              name="paid_by"
              label="ผู้จ่ายเงิน"
              rules={[{ required: true, message: 'กรุณาเลือกผู้จ่ายเงิน' }]}
              style={{ width: 240 }}
            >
              <Select
                loading={usersLoading}
                showSearch
                optionFilterProp="label"
                options={users}
                placeholder="เลือกผู้จ่ายเงิน"
              />
            </Form.Item>
            <Form.Item name="remark" label="หมายเหตุ" style={{ flex: 1, minWidth: 200 }}>
              <Input placeholder="หมายเหตุ (ถ้ามี)" />
            </Form.Item>
          </div>

          <Space>
            <Tooltip title={isRecordPaymentBlocked(docItem) ? RECORD_PAYMENT_BLOCKED_TIP : undefined}>
              <span style={{ display: 'inline-block' }}>
                <PermissionButton
                  menuCode="MENU_FINANCE_PAYMENTS"
                  action="write"
                  type="primary"
                  icon={<SaveOutlined />}
                  loading={submitting}
                  disabled={isRecordPaymentBlocked(docItem)}
                  onClick={handleSubmit}
                  style={{ background: 'linear-gradient(135deg, #2563eb, #1d4ed8)', border: 'none', boxShadow: '0 4px 16px rgba(37,99,235,0.4)' }}
                >
                  บันทึกการจ่ายเงิน
                </PermissionButton>
              </span>
            </Tooltip>
            <Button type="primary" onClick={() => navigate('/finance/payments')}>กลับไปรายการ</Button>
          </Space>
        </Form>
      </Card>
      )}

      <Modal
        open={overrideOpen}
        title="แก้ไขเอกสารที่จ่ายครบแล้ว"
        okText="ยืนยัน"
        cancelText="ยกเลิก"
        onCancel={() => setOverrideOpen(false)}
        onOk={() => {
          if (!overrideDraft.trim()) { message.warning('กรุณาระบุเหตุผล'); return }
          setOverrideReason(overrideDraft.trim())
          setOverrideOpen(false)
        }}
      >
        <div style={{ marginBottom: 8 }}>เอกสารนี้จ่ายครบ 100% แล้ว การแก้ไขจะถูกบันทึกพร้อมเหตุผลและชื่อผู้แก้ไข</div>
        <Input.TextArea rows={3} maxLength={500} value={overrideDraft} onChange={(e) => setOverrideDraft(e.target.value)} placeholder="เหตุผลในการแก้ไข (จำเป็น)" />
      </Modal>
      <Modal
        title="ยกเลิกการจ่ายเงิน"
        open={!!cancelTarget}
        onCancel={() => !cancelling && setCancelTarget(null)}
        maskClosable={false}
        footer={[
          <Button key="close" disabled={cancelling} onClick={() => setCancelTarget(null)}>ปิด</Button>,
          <Button key="ok" danger type="primary" loading={cancelling} disabled={!cancelReason.trim()} onClick={handleCancel}>
            ยืนยันยกเลิก
          </Button>,
        ]}
      >
        <Descriptions column={1} size="small" bordered style={{ marginBottom: 12 }}>
          <Descriptions.Item label="เลขที่เอกสาร">{docItem?.doc_no ?? cancelTarget?.doc_no ?? '—'}</Descriptions.Item>
          <Descriptions.Item label="จำนวนเงิน">{cancelTarget ? `${thb(cancelTarget.amount_paid)} บาท` : '—'}</Descriptions.Item>
          <Descriptions.Item label="วันที่จ่าย">{cancelTarget?.paid_date ? dayjs(cancelTarget.paid_date).format('DD/MM/YYYY') : '—'}</Descriptions.Item>
          <Descriptions.Item label="ผู้จ่ายเงิน">{cancelTarget?.paid_by_name || '—'}</Descriptions.Item>
        </Descriptions>
        <Input.TextArea
          rows={3}
          value={cancelReason}
          onChange={(e) => setCancelReason(e.target.value)}
          placeholder="ระบุเหตุผลการยกเลิก (จำเป็น)"
        />
      </Modal>
    </div>
  )
}

export default FinancePaymentDetailPage
