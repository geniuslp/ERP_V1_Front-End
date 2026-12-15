import React, { useEffect, useMemo, useState } from 'react'
import { Card, Descriptions, Table, Form, InputNumber, DatePicker, Select, Input, Button, Space, Alert, Modal, Tag, message } from 'antd'
import { SaveOutlined } from '@ant-design/icons'
import { useNavigate, useParams } from 'react-router-dom'
import axios from 'axios'
import dayjs, { type Dayjs } from 'dayjs'
import type { ColumnsType } from 'antd/es/table'
import PageHeader from '@/components/common/PageHeader'
import PermissionButton from '@/components/common/PermissionButton'
import { useAppSelector } from '@/store'
import { pettyCashService, type CoverPaymentRow } from '@/services/pettyCashService'
import { financeService } from '@/services/financeService'
import type { PettyCashRequisition, PettyCashLine } from '@/types/pettyCash'
import { formatCostCodeDisplay } from '@/utils/costCode'
import { formatMoney } from '@/utils/formatMoney'

// Pay one printed petty cash cover (ใบปะหน้า) as ONE payment. Laid out like the single-document payment page
// (FinancePaymentDetailPage): document block + paid / remaining tiles, the payment card, and the line table at the
// bottom — here listing the lines of EVERY document on the cover, grouped by document so it is clear which line
// belongs to which one. The payment is ONE payment of the cover (the cover's total remaining), saved by
// POST /finance/pc-covers/:id/pay in a single transaction: one petty_cash_cover_payment row, plus one payment_log row
// per document linked to it, so the group is known to have been paid together (see "ประวัติการจ่ายเงินของใบปะหน้า").

const BASE_URL = (import.meta as any).env?.VITE_API_URL
const cardStyle: React.CSSProperties = { borderRadius: 12, border: 'none', boxShadow: '0 2px 12px rgba(15,45,94,0.08)' }
const num = (v: unknown) => Number(v ?? 0) || 0
const thb = (n: number) => formatMoney(n)

const costCodeLabel = (r: { cost_code?: string | null; cost_name?: string | null; cost_subgroup_name?: string | null }) => {
  const code = r.cost_code ? formatCostCodeDisplay(r.cost_code) : ''
  const name = (r.cost_name || r.cost_subgroup_name || '').trim()
  return name ? `${code} — ${name}` : code
}

interface CoverRow {
  id: number
  printed_at: string
  pc_nos: string[]
  pc_ids: number[]
  requester_names: string[]
  data: { projects?: string; project?: string; totalAmount?: number }
}

interface DocInfo {
  id: number
  pcNo: string
  doc: PettyCashRequisition
  total: number // net value of the document (sum of its lines)
  remaining: number // still unpaid (live, counts saved AP bills too)
}

interface LineRow extends PettyCashLine {
  rowKey: string
  pcNo: string
  groupSpan: number // rowSpan of the document cell (>0 on the first line of a document, 0 on the others)
  remaining: number
}

const FinancePCCoverPaymentPage: React.FC = () => {
  const { coverId } = useParams<{ coverId: string }>()
  const navigate = useNavigate()
  const accessToken = useAppSelector((s) => s.auth.tokens?.accessToken) ?? ''
  const currentUserId = useAppSelector((s) => s.auth.user?.id)

  const [cover, setCover] = useState<CoverRow | null>(null)
  const [docs, setDocs] = useState<DocInfo[]>([])
  const [payments, setPayments] = useState<CoverPaymentRow[]>([])
  const [loading, setLoading] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [users, setUsers] = useState<{ value: number; label: string }[]>([])
  const [usersLoading, setUsersLoading] = useState(false)
  const [form] = Form.useForm()

  const load = async () => {
    if (!coverId) return
    setLoading(true)
    try {
      const res = await pettyCashService.listCoversForFinance<CoverRow>(accessToken, { id: Number(coverId), page: 1, page_size: 1 })
      const c = res.data[0]
      if (!c) {
        message.error('ไม่พบใบปะหน้า')
        setCover(null)
        setDocs([])
        return
      }
      const rows: DocInfo[] = await Promise.all(
        c.pc_ids.map(async (id, i) => {
          const [doc, fin] = await Promise.all([pettyCashService.get(accessToken, id), financeService.getOne(accessToken, 'PC', id)])
          return {
            id,
            pcNo: c.pc_nos[i] ?? doc.pc_no,
            doc,
            total: num(fin.net_amount),
            remaining: Math.max(num(fin.remaining_to_pay), 0),
          }
        }),
      )
      setCover(c)
      setDocs(rows)
      setPayments(await pettyCashService.listCoverPayments(accessToken, c.id))
    } catch (err: any) {
      message.error(err?.response?.data?.message || err?.message || 'โหลดข้อมูลไม่สำเร็จ')
    } finally {
      setLoading(false)
    }
  }

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load() }, [coverId])

  useEffect(() => {
    ;(async () => {
      setUsersLoading(true)
      try {
        const res = await axios.get(`${BASE_URL}/users/allUser`, { headers: { Authorization: `Bearer ${accessToken}` } })
        const list = Array.isArray(res.data) ? res.data : res.data?.data ?? []
        const opts = list.map((u: any) => ({ value: u.id, label: u.full_name ?? u.fullName ?? u.username }))
        setUsers(opts)
        if (opts.some((u: { value: number }) => String(u.value) === String(currentUserId))) form.setFieldsValue({ paid_by: Number(currentUserId) })
      } catch {
        message.error('โหลดรายชื่อผู้ใช้ไม่สำเร็จ')
      } finally {
        setUsersLoading(false)
      }
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken])

  const totalAmount = useMemo(() => docs.reduce((s, d) => s + d.total, 0), [docs])
  const totalRemaining = useMemo(() => docs.reduce((s, d) => s + d.remaining, 0), [docs])
  const totalPaid = Math.max(totalAmount - totalRemaining, 0)
  const fullyPaid = docs.length > 0 && totalRemaining <= 0.005
  const payeeNames = useMemo(
    () => [...new Set(docs.map((d) => d.doc.payee_name || d.doc.requested_by_name).filter(Boolean))].join(', '),
    [docs],
  )

  useEffect(() => { form.setFieldsValue({ amount_paid: Math.round(totalRemaining * 100) / 100 }) }, [totalRemaining, form])

  // Every document's lines in one table, document by document.
  const lineRows = useMemo<LineRow[]>(
    () =>
      docs.flatMap((d) => {
        const lines = d.doc.lines ?? []
        return lines.map((l, i) => ({
          ...l,
          rowKey: `${d.id}-${l.id}`,
          pcNo: d.pcNo,
          groupSpan: i === 0 ? lines.length : 0,
          remaining: d.remaining,
        }))
      }),
    [docs],
  )

  const handleSubmit = async () => {
    let values: { paid_date?: Dayjs; paid_by: number; ap_voucher_no: string; remark?: string }
    try {
      values = await form.validateFields()
    } catch {
      return
    }
    if (!cover || docs.every((d) => d.remaining <= 0.005)) {
      message.warning('ใบปะหน้านี้จ่ายครบแล้ว')
      return
    }
    setSubmitting(true)
    try {
      // One request, one transaction: the whole cover is paid as one payment (all documents or none).
      await pettyCashService.payCover(accessToken, cover.id, {
        paid_date: values.paid_date ? values.paid_date.format('YYYY-MM-DD') : undefined,
        paid_by: values.paid_by,
        ap_voucher_no: values.ap_voucher_no.trim(),
        remark: values.remark || undefined,
      })
      message.success('บันทึกการจ่ายเงินสำเร็จ')
      navigate('/finance/payments')
    } catch (err: any) {
      Modal.error({
        title: 'บันทึกการจ่ายเงินไม่สำเร็จ (ยังไม่มีใบใดถูกบันทึกการจ่าย)',
        content: err?.response?.data?.message || err?.response?.data?.error || err?.message || 'กรุณาลองใหม่อีกครั้ง',
      })
      load()
    } finally {
      setSubmitting(false)
    }
  }

  const paymentColumns: ColumnsType<CoverPaymentRow> = [
    { title: 'วันที่จ่าย', dataIndex: 'paid_date', key: 'paid_date', width: 120, align: 'center', render: (v: string) => dayjs(v).format('DD/MM/YYYY') },
    { title: 'บันทึกเมื่อ', dataIndex: 'created_at', key: 'created_at', width: 150, align: 'center', render: (v: string) => dayjs(v).format('DD/MM/YYYY HH:mm') },
    { title: 'ผู้จ่ายเงิน', dataIndex: 'paid_by_name', key: 'paid_by_name', width: 180, render: (v: string | null) => v || '-' },
    { title: 'Voucher Number', dataIndex: 'ap_voucher_no', key: 'ap_voucher_no', width: 160, render: (v: string | null) => v || '—' },
    { title: 'ยอดที่จ่าย (ครั้งเดียว)', dataIndex: 'amount', key: 'amount', width: 160, align: 'right', render: (v: number) => <b>{thb(v)}</b> },
    {
      title: 'จ่ายให้ใบเบิก', key: 'items',
      render: (_v, r) => (
        <div>
          {r.items.map((it) => (
            <div key={it.pc_no} style={it.cancelled ? { color: '#9ca3af', textDecoration: 'line-through' } : undefined}>
              {it.pc_no} — {thb(num(it.amount))}{it.cancelled ? ' (ยกเลิกแล้ว)' : ''}
            </div>
          ))}
        </div>
      ),
    },
    { title: 'หมายเหตุ', dataIndex: 'remark', key: 'remark', render: (v: string | null) => v || '—' },
  ]

  const lineColumns: ColumnsType<LineRow> = [
    {
      title: 'เลขที่ใบเบิก', key: 'pcNo', width: 170,
      onCell: (r) => ({ rowSpan: r.groupSpan }),
      render: (_v, r) => (
        <div>
          <div style={{ fontWeight: 600 }}>{r.pcNo}</div>
          <div style={{ fontSize: 12, color: r.remaining > 0.005 ? '#d97706' : '#16a34a' }}>
            {r.remaining > 0.005 ? `คงเหลือ ${thb(r.remaining)}` : 'จ่ายครบแล้ว'}
          </div>
        </div>
      ),
    },
    { title: 'ลำดับ', dataIndex: 'line_no', key: 'line_no', width: 70 },
    {
      title: 'โครงการ', key: 'project',
      render: (_v, r) => (r.project_code ? `${r.project_code} ${r.project_name ?? ''}`.trim() : <span style={{ color: '#9ca3af' }}>-</span>),
    },
    {
      title: 'Cost Code', key: 'cost_code',
      render: (_v, r) => (r.cost_code ? <span>{costCodeLabel(r)}</span> : <span style={{ color: '#9ca3af' }}>-</span>),
    },
    { title: 'รหัสวัสดุ', dataIndex: 'mat_code', key: 'mat_code', width: 130, render: (v: string) => <span style={{ fontFamily: 'monospace' }}>{v}</span> },
    {
      title: 'ชื่อวัสดุ / รายละเอียด', key: 'mat_name',
      render: (_v, r) => (
        <div>
          <div>{r.mat_name_th ?? r.item_name ?? '—'}</div>
          {r.description ? <div style={{ fontSize: 12, color: '#888' }}>{r.description}</div> : null}
        </div>
      ),
    },
    { title: 'จำนวน', key: 'qty', width: 110, render: (_v, r) => `${Number(r.qty).toLocaleString()} ${r.unit ?? ''}` },
    { title: 'ราคา/หน่วย', dataIndex: 'unit_price', key: 'unit_price', width: 120, align: 'right', render: (v: number) => thb(v) },
    { title: 'มูลค่า', dataIndex: 'amount', key: 'amount', width: 130, align: 'right', render: (v: number) => thb(v) },
    { title: 'หมายเหตุ', dataIndex: 'remarks', key: 'remarks', render: (v: string | null | undefined) => v ?? '—' },
  ]

  return (
    <div>
      <PageHeader
        title={`รายละเอียดการจ่ายเงิน — ใบปะหน้าเงินสดย่อย (${cover?.pc_nos.length ?? 0} ใบ)`}
        subtitle="เงินสดย่อย"
        breadcrumbs={[{ title: 'Home' }, { title: 'การเงิน' }, { title: 'การจ่ายเงิน' }, { title: 'ใบปะหน้าเงินสดย่อย' }]}
      />

      <Card style={{ ...cardStyle, marginBottom: 20 }} loading={loading && !cover}>
        <Descriptions column={4} bordered size="small">
          <Descriptions.Item label="ใบปะหน้า">{cover ? `พิมพ์เมื่อ ${dayjs(cover.printed_at).format('DD/MM/YYYY HH:mm')}` : '—'}</Descriptions.Item>
          <Descriptions.Item label="โครงการ">{cover?.data?.projects || '—'}</Descriptions.Item>
          <Descriptions.Item label="มูลค่าสุทธิ">{cover ? thb(totalAmount) : '—'}</Descriptions.Item>
          <Descriptions.Item label="สถานะ">{cover ? <Tag color="success">อนุมัติแล้ว</Tag> : '—'}</Descriptions.Item>
          <Descriptions.Item label="ผู้ขอเบิก">{cover?.requester_names?.join(', ') || '—'}</Descriptions.Item>
          <Descriptions.Item label="ผู้รับเงิน">{payeeNames || '—'}</Descriptions.Item>
          <Descriptions.Item label="สาขา">{cover?.data?.project || '—'}</Descriptions.Item>
          <Descriptions.Item label="จำนวนใบเบิก">{cover ? `${cover.pc_nos.length} ใบ` : '—'}</Descriptions.Item>
          <Descriptions.Item label="เลขที่ใบเบิก" span={4}>{cover?.pc_nos.join(', ') || '—'}</Descriptions.Item>
        </Descriptions>

        <div style={{ display: 'flex', gap: 24, marginTop: 20 }}>
          <div style={{ flex: 1, padding: 16, background: '#f0fdf4', borderRadius: 10 }}>
            <div style={{ fontSize: 12, color: '#64748b', marginBottom: 4 }}>จ่ายแล้ว</div>
            <div style={{ fontSize: 22, fontWeight: 700, color: '#16a34a' }}>{thb(totalPaid)} บาท</div>
          </div>
          <div style={{ flex: 1, padding: 16, background: totalRemaining > 0.005 ? '#fffbeb' : '#f0fdf4', borderRadius: 10 }}>
            <div style={{ fontSize: 12, color: '#64748b', marginBottom: 4 }}>คงเหลือต้องจ่าย</div>
            <div style={{ fontSize: 22, fontWeight: 700, color: totalRemaining > 0.005 ? '#d97706' : '#16a34a' }}>{thb(totalRemaining)} บาท</div>
          </div>
        </div>
      </Card>

      {fullyPaid ? (
        <Card style={{ ...cardStyle, marginBottom: 20 }}>
          <Alert type="info" showIcon message="ใบปะหน้านี้จ่ายครบแล้ว" style={{ marginBottom: 16 }} />
          <Button type="primary" onClick={() => navigate('/finance/payments')}>กลับไปรายการ</Button>
        </Card>
      ) : (
        <Card title="บันทึกการจ่ายเงินของเงินสดย่อย" style={{ ...cardStyle, marginBottom: 20 }}>
          <Form autoComplete="off" form={form} layout="vertical" initialValues={{ paid_date: dayjs() }}>
            <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
              <Form.Item
                name="amount_paid" label="จำนวนเงิน" style={{ width: 260 }}
                extra={`จ่ายเต็มยอดคงเหลือของใบปะหน้า (${docs.filter((d) => d.remaining > 0.005).length} ใบ)`}
              >
                <InputNumber precision={2} style={{ width: '100%' }} disabled />
              </Form.Item>
              <Form.Item name="paid_date" label="วันที่จ่าย" style={{ width: 200 }}>
                <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" />
              </Form.Item>
              <Form.Item
                name="paid_by" label="ผู้จ่ายเงิน" style={{ width: 240 }}
                rules={[{ required: true, message: 'กรุณาเลือกผู้จ่ายเงิน' }]}
              >
                <Select loading={usersLoading} showSearch optionFilterProp="label" options={users} placeholder="เลือกผู้จ่ายเงิน" />
              </Form.Item>
              <Form.Item
                name="ap_voucher_no" label="Voucher Number" style={{ width: 220 }}
                rules={[{ required: true, whitespace: true, message: 'กรุณากรอก Voucher Number ก่อนจ่ายเงิน' }, { max: 100, message: 'ไม่เกิน 100 ตัวอักษร' }]}
              >
                <Input placeholder="AP Voucher No." maxLength={100} />
              </Form.Item>
              <Form.Item name="remark" label="หมายเหตุ" style={{ flex: 1, minWidth: 200 }}>
                <Input placeholder="หมายเหตุ (ถ้ามี)" />
              </Form.Item>
            </div>
            <Space>
              <PermissionButton
                menuCode="MENU_FINANCE_PAYMENTS" action="write"
                type="primary" icon={<SaveOutlined />} loading={submitting}
                disabled={loading || docs.length === 0} onClick={handleSubmit}
                style={{ background: 'linear-gradient(135deg, #2563eb, #1d4ed8)', border: 'none', boxShadow: '0 4px 16px rgba(37,99,235,0.4)' }}
              >
                บันทึกการจ่ายเงิน
              </PermissionButton>
              <Button type="primary" onClick={() => navigate('/finance/payments')}>กลับไปรายการ</Button>
            </Space>
          </Form>
        </Card>
      )}

      <Card title="ประวัติการจ่ายเงินของใบปะหน้า" style={{ ...cardStyle, marginBottom: 20 }}>
        <Table<CoverPaymentRow>
          rowKey="id" size="small" dataSource={payments} columns={paymentColumns} pagination={false}
          locale={{ emptyText: 'ยังไม่มีการจ่ายเงิน' }}
        />
      </Card>

      <Card title="รายการเบิกเงินสดย่อย" style={{ ...cardStyle, marginBottom: 20 }}>
        <Table<LineRow>
          rowKey="rowKey"
          loading={loading}
          dataSource={lineRows}
          columns={lineColumns}
          pagination={false}
          size="small"
          bordered
          locale={{ emptyText: 'ไม่มีรายการ' }}
        />
      </Card>
    </div>
  )
}

export default FinancePCCoverPaymentPage
