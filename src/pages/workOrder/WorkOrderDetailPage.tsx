import FormattedNote from '@/components/common/FormattedNote'
import React, { useEffect, useState } from 'react'
import { Card, Descriptions, Button, Modal, Form, Input, Space, message, Spin, Table, Grid } from 'antd'
import { EditOutlined, CheckCircleOutlined, CloseCircleOutlined } from '@ant-design/icons'
import { useNavigate, useParams, useLocation } from 'react-router-dom'
import { handleApprovalForbidden } from '@/utils/approvalAccess'
import dayjs from 'dayjs'
import PageHeader from '@/components/common/PageHeader'
import PermissionButton from '@/components/common/PermissionButton'
import { useAppSelector } from '@/store'
import { workOrderService } from '@/services/workOrderService'
import WOStatusBadge from '@/components/workOrder/WOStatusBadge'
import WOEditApprovedButton from '@/components/workOrder/WOEditApprovedButton'
import WorkOrderPrintTrigger from '@/components/workOrder/WorkOrderPrintTrigger'
import { formatPoNoWithRevision } from '@/utils/poNo'
import { WO_CONTRACT_TYPE_LABEL, WO_CONTRACT_DESCRIPTION_LABEL, formatWorkSystem, formatWOProject, formatWOPenaltyPct, formatWOWarranty } from '@/types/workOrder'
import { useJobTypeNames } from '@/hooks/useJobTypeNames'
import type { WorkOrder, WorkOrderLine } from '@/types/workOrder'
import { calcDisc } from '@/utils/poCalc'
import { formatCostCodeDisplay } from '@/utils/costCode'
import DateTimeText from '@/components/common/DateTimeText'

const { useBreakpoint } = Grid

const MENU_CODE = 'MENU_WO_APPROVAL'

const cardStyle: React.CSSProperties = {
  borderRadius: 12,
  border: 'none',
  boxShadow: '0 2px 12px rgba(15,45,94,0.08)',
  marginBottom: 16,
}

const money = (v?: number) => (v ?? 0).toLocaleString('th-TH', { minimumFractionDigits: 2 })
const dateFmt = (v?: string) => (v ? dayjs(v).format('DD/MM/YYYY') : '—')

const WorkOrderDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  // Same breakpoint rule as PageHeader / AppLayout: below 768px is the phone layout.
  const isMobile = useBreakpoint().md === false
  const cols = isMobile ? 1 : 2
  const descProps = {
    labelStyle: isMobile ? { fontWeight: 600, width: 104, padding: '6px 8px', fontSize: 13 } : undefined,
    contentStyle: { overflowWrap: 'anywhere' as const },
  }
  const pageCard: React.CSSProperties = isMobile ? { ...cardStyle, marginBottom: 12 } : cardStyle
  const cardBody = isMobile ? { body: { padding: 12 } } : undefined
  // Set only by the approval list's links; other entry points open this page without it.
  const forApproval = new URLSearchParams(useLocation().search).get('for_approval') === 'true'
  const accessToken = useAppSelector((s) => s.auth.tokens?.accessToken) ?? ''

  const [loading, setLoading] = useState(false)
  const [wo, setWo] = useState<WorkOrder | null>(null)
  const [actionLoading, setActionLoading] = useState(false)
  const [rejectOpen, setRejectOpen] = useState(false)
  const [rejectForm] = Form.useForm()
  const jobNames = useJobTypeNames()

  const fetchDetail = async () => {
    if (!id) return
    setLoading(true)
    try {
      const result = await workOrderService.get(accessToken, id, { forApproval })
      setWo(result)
    } catch (err: any) {
      if (forApproval && handleApprovalForbidden(err)) {
        navigate('/work-order/approval', { replace: true })
        return
      }
      message.error(err?.response?.data?.message || err?.message || 'โหลดข้อมูลไม่สำเร็จ')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { fetchDetail() }, [id])

  const handleApprove = async () => {
    if (!id) return
    setActionLoading(true)
    try {
      await workOrderService.approve(accessToken, id)
      message.success('อนุมัติหนังสือสั่งจ้างสำเร็จ')
      fetchDetail()
    } catch (err: any) {
      message.error(err?.response?.data?.message || err?.message || 'อนุมัติไม่สำเร็จ')
    } finally {
      setActionLoading(false)
    }
  }

  const handleReject = async () => {
    try {
      const values = await rejectForm.validateFields()
      if (!id) return
      setActionLoading(true)
      try {
        await workOrderService.reject(accessToken, id, values.reason)
        message.success('ไม่อนุมัติหนังสือสั่งจ้างเรียบร้อย')
        setRejectOpen(false)
        rejectForm.resetFields()
        fetchDetail()
      } catch (err: any) {
        message.error(err?.response?.data?.message || err?.message || 'ดำเนินการไม่สำเร็จ')
      } finally {
        setActionLoading(false)
      }
    } catch {
      // form validation failed — antd shows inline errors
    }
  }

  const calcTotals = (w: WorkOrder) => {
    let subtotal = 0, totalDisc = 0, totalVat = 0, totalWht = 0
    ;(w.lines ?? []).forEach((r) => {
      const rowDiscType = r.disc_type ?? 'pct'
      const lineAmt = r.qty * r.unit_price
      subtotal += lineAmt
      const d = w.use_discount ? calcDisc(lineAmt, r.disc ?? 0, rowDiscType) : 0
      const af = lineAmt - d
      totalDisc += d
      totalVat += w.use_vat ? af * 0.07 : 0
      totalWht += w.use_wht ? af * ((r.wht_rate ?? 3) / 100) : 0
    })
    const special = Number(w.special_discount_amount ?? 0)
    const linesNet = subtotal - totalDisc
    const factor = special > 0 && linesNet > 0 ? Math.max(linesNet - special, 0) / linesNet : 1
    totalVat *= factor
    totalWht *= factor
    return { subtotal, totalDisc, special, totalVat, totalWht, net: linesNet - special + totalVat - totalWht }
  }

  const renderTotals = (w: WorkOrder) => {
    const { subtotal, totalDisc, special, totalVat, totalWht, net } = calcTotals(w)
    const rowStyle: React.CSSProperties = { display: 'flex', justifyContent: 'space-between', width: '100%', gap: isMobile ? 16 : 48 }
    return (
      <div style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4, minWidth: isMobile ? 0 : 240, width: isMobile ? '100%' : undefined }}>
        <div style={rowStyle}>
          <span style={{ fontSize: 12, color: '#64748b' }}>ยอดรวมก่อนลด</span>
          <span style={{ fontSize: 12 }}>฿ {money(subtotal)}</span>
        </div>
        {w.use_discount && (
          <div style={rowStyle}>
            <span style={{ fontSize: 12, color: '#64748b' }}>ส่วนลด</span>
            <span style={{ fontSize: 12, color: '#22c55e' }}>- ฿ {money(totalDisc)}</span>
          </div>
        )}
        {special > 0 && (
          <div style={rowStyle}>
            <span style={{ fontSize: 12, color: '#64748b' }}>ส่วนลดพิเศษ</span>
            <span style={{ fontSize: 12, color: '#22c55e' }}>- ฿ {money(special)}</span>
          </div>
        )}
        {w.use_vat && (
          <div style={rowStyle}>
            <span style={{ fontSize: 12, color: '#64748b' }}>VAT 7%</span>
            <span style={{ fontSize: 12, color: '#ca8a04' }}>+ ฿ {money(totalVat)}</span>
          </div>
        )}
        {w.use_wht && (
          <div style={rowStyle}>
            <span style={{ fontSize: 12, color: '#64748b' }}>WHT</span>
            <span style={{ fontSize: 12, color: '#dc2626' }}>- ฿ {money(totalWht)}</span>
          </div>
        )}
        <div style={{ borderTop: '0.5px solid #dbeafe', width: '100%', marginTop: 4, paddingTop: 6, display: 'flex', justifyContent: 'space-between', gap: isMobile ? 16 : 48 }}>
          <span style={{ fontSize: 13, fontWeight: 500 }}>ยอดรวมสุทธิ</span>
          <span style={{ fontSize: 15, fontWeight: 500, color: '#1e40af' }}>฿ {money(net)}</span>
        </div>
      </div>
    )
  }

  if (loading || !wo) {
    return (
      <Card style={cardStyle}>
        <div style={{ textAlign: 'center', padding: 40 }}><Spin /></div>
      </Card>
    )
  }

  return (
    <div>
      <PageHeader
        title={formatPoNoWithRevision(wo.wo_no, wo.revision_round)}
        subtitle="รายละเอียดหนังสือสั่งจ้าง"
        breadcrumbs={[{ title: 'Home' }, { title: 'Work Order' }, { title: formatPoNoWithRevision(wo.wo_no, wo.revision_round) }]}
        extra={
          <div className="wo-detail-actions">
            <Button type="primary" onClick={() => navigate('/work-order/list')}>กลับ</Button>
            <WorkOrderPrintTrigger id={wo.id} fixedTemplate="WO_STANDARD" label="แบบฟอร์มสัญญาสั่งจ้าง" buttonProps={{ className: 'wo-span-2' }} />
            <WorkOrderPrintTrigger id={wo.id} fixedTemplate="PO_HEADER" label="แบบฟอร์มรายละเอียดสัญญาจ้าง" buttonProps={{ className: 'wo-span-2' }} />
            {['DRAFT', 'REJECTED', 'PENDING_APPROVAL'].includes(wo.status) && (
              <PermissionButton menuCode="MENU_WO_CREATE" action="write" icon={<EditOutlined />} onClick={() => navigate(`/work-order/${wo.id}/edit`)}>
                แก้ไข
              </PermissionButton>
            )}
            {(wo.status === 'APPROVED' || wo.status === 'PENDING_REAPPROVAL') && (
              <WOEditApprovedButton woId={wo.id} woNo={wo.wo_no} />
            )}
            {/* Approve / reject only when this page was opened from the approval list (?for_approval=true).
                Opened from the general WO list it is view-only. */}
            {forApproval && (wo.status === 'PENDING_APPROVAL' || wo.status === 'PENDING_REAPPROVAL') && (
              <>
                <PermissionButton
                  menuCode={MENU_CODE}
                  action="write"
                  type="primary"
                  icon={<CheckCircleOutlined />}
                  loading={actionLoading}
                  onClick={handleApprove}
                  style={{ background: 'linear-gradient(135deg, #16a34a, #15803d)', border: 'none' }}
                >
                  อนุมัติ
                </PermissionButton>
                <PermissionButton
                  menuCode={MENU_CODE}
                  action="write"
                  danger
                  icon={<CloseCircleOutlined />}
                  loading={actionLoading}
                  onClick={() => setRejectOpen(true)}
                >
                  ไม่อนุมัติ
                </PermissionButton>
              </>
            )}
          </div>
        }
      />

      <Card title="สถานะ" style={pageCard} styles={cardBody}>
        <Descriptions bordered column={cols} size="small" {...descProps}>
          <Descriptions.Item label="สถานะ"><WOStatusBadge status={wo.status} /></Descriptions.Item>
          <Descriptions.Item label="ผู้สร้าง">{wo.created_by_name || '—'}</Descriptions.Item>
          {wo.status !== 'DRAFT' && (
            <>
              <Descriptions.Item label="ผู้อนุมัติ">{wo.approver_name || '—'}</Descriptions.Item>
              <Descriptions.Item label="วันที่อนุมัติ"><DateTimeText value={wo.approved_at} /></Descriptions.Item>
              {wo.status === 'REJECTED' && (
                <Descriptions.Item label="เหตุผลที่ไม่อนุมัติ" span={cols}>{wo.rejected_reason || '—'}</Descriptions.Item>
              )}
            </>
          )}
        </Descriptions>
      </Card>

      <Card title="เอกสาร / ผู้ว่าจ้าง / ผู้รับจ้าง" style={pageCard} styles={cardBody}>
        <Descriptions bordered column={cols} size="small" {...descProps}>
          <Descriptions.Item label="เลขที่ WO">{formatPoNoWithRevision(wo.wo_no, wo.revision_round)}</Descriptions.Item>
          <Descriptions.Item label="วันที่">{dateFmt(wo.wo_date)}</Descriptions.Item>
          <Descriptions.Item label="เลขที่อ้างอิง">{wo.ref_no || '—'}</Descriptions.Item>
          <Descriptions.Item label="ผู้ว่าจ้าง">{wo.employer_name}</Descriptions.Item>
          <Descriptions.Item label="ขอบเขตงาน / โครงการ" span={cols}>{formatWOProject(wo) || '—'}</Descriptions.Item>
          <Descriptions.Item label="ผู้รับจ้าง">{wo.supplier_name || wo.supplier_code}</Descriptions.Item>
          <Descriptions.Item label="ผู้ควบคุมงาน">{wo.contact_person || '—'}</Descriptions.Item>
          <Descriptions.Item label="ที่อยู่ผู้รับจ้าง">{wo.supplier_address || '—'}</Descriptions.Item>
          <Descriptions.Item label="โทรศัพท์">{wo.supplier_phone || '—'}</Descriptions.Item>
        </Descriptions>
      </Card>

      <Card title="ประเภทสัญญา / มูลค่า" style={pageCard} styles={cardBody}>
        <Descriptions bordered column={cols} size="small" {...descProps}>
          <Descriptions.Item label="ลักษณะสัญญา">{WO_CONTRACT_TYPE_LABEL[wo.contract_type] ?? wo.contract_type}</Descriptions.Item>
          <Descriptions.Item label="งานระบบ">{formatWorkSystem(wo.work_system, jobNames) || '—'}</Descriptions.Item>
          <Descriptions.Item label="รายละเอียดสัญญา" span={cols}>{wo.contract_description ? (WO_CONTRACT_DESCRIPTION_LABEL[wo.contract_description as keyof typeof WO_CONTRACT_DESCRIPTION_LABEL] ?? wo.contract_description) : '—'}</Descriptions.Item>
          <Descriptions.Item label="มูลค่าสัญญา">{money(wo.contract_amount)} บาท</Descriptions.Item>
          <Descriptions.Item label="VAT / หัก ณ ที่จ่าย">{wo.vat_rate}% / {wo.wht_rate}%</Descriptions.Item>
        </Descriptions>
      </Card>

      <Card title="เงื่อนไขการจ่ายเงิน" style={pageCard} styles={cardBody}>
        <Descriptions bordered column={cols} size="small" {...descProps}>
          <Descriptions.Item label="เงินล่วงหน้า">{wo.advance_pct != null ? `${wo.advance_pct}%` : '—'}</Descriptions.Item>
          <Descriptions.Item label="จำนวนเงินล่วงหน้า">{wo.advance_amount != null ? money(wo.advance_amount) : '—'}</Descriptions.Item>
          <Descriptions.Item label="เงินประกันผลงาน">{wo.retention_pct ? `${wo.retention_pct}%` : 'ไม่มี'}</Descriptions.Item>
          <Descriptions.Item label="หักเงินคืนล่วงหน้า">{(wo.advance_return_pct ?? 0) > 0 ? `${wo.advance_return_pct}%` : 'ไม่มี'}</Descriptions.Item>
          <Descriptions.Item label="หมายเหตุการจ่ายตามความคืบหน้า" span={cols}>{wo.progress_payment_note || '—'}</Descriptions.Item>
          <Descriptions.Item label="รายการหักอื่นๆ" span={cols}>{wo.other_deduction_note || '—'}</Descriptions.Item>
        </Descriptions>
      </Card>

      <Card title="ระยะเวลาสัญญา" style={pageCard} styles={cardBody}>
        <Descriptions bordered column={cols} size="small" {...descProps}>
          <Descriptions.Item label="วันที่เริ่มงาน">{dateFmt(wo.start_date)}</Descriptions.Item>
          <Descriptions.Item label="ระยะเวลา">{wo.duration_days != null ? `${wo.duration_days} วัน` : '—'}</Descriptions.Item>
          <Descriptions.Item label="วันที่สิ้นสุด">{dateFmt(wo.end_date)}</Descriptions.Item>
          <Descriptions.Item label="ค่าปรับ">{`ปรับวันละ ${formatWOPenaltyPct(wo.has_penalty, wo.penalty_pct_per_day)}% ของมูลค่างาน`}</Descriptions.Item>
          <Descriptions.Item label="ประกันผลงาน">{formatWOWarranty(wo.warranty_years, wo.warranty_months)}</Descriptions.Item>
        </Descriptions>
      </Card>

      <Card title="รายการ Cost Code" style={pageCard} styles={cardBody}>
        {isMobile ? (
          // Phone: one card per line instead of a wide table, totals underneath.
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {(wo.lines ?? []).length === 0 && <div style={{ color: '#9ca3af', fontSize: 13 }}>—</div>}
            {(wo.lines ?? []).map((r, i) => (
              <div key={i} style={{ border: '1px solid #e5e7eb', borderRadius: 10, padding: 10 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 12, color: '#64748b' }}>
                  <span>ลำดับ {i + 1}</span>
                  <span style={{ fontFamily: 'monospace' }}>{formatCostCodeDisplay(r.cost_code)}</span>
                </div>
                <div style={{ fontWeight: 600, marginTop: 4, overflowWrap: 'anywhere' }}>{r.description || '—'}</div>
                {r.remarks ? <div style={{ color: '#6b7280', fontSize: 12, whiteSpace: 'pre-line' }}>{r.remarks}</div> : null}
                <div style={{ marginTop: 6, fontSize: 13 }}>{r.qty} × {money(r.unit_price)}</div>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginTop: 2, fontWeight: 600 }}>
                  <span style={{ color: '#64748b', fontWeight: 400 }}>มูลค่า</span>
                  <span>{money(r.qty * r.unit_price)}</span>
                </div>
              </div>
            ))}
            <div style={{ marginTop: 4 }}>{renderTotals(wo)}</div>
          </div>
        ) : (
        <Table
          rowKey={(_, i) => String(i)}
          dataSource={wo.lines ?? []}
          pagination={false}
          size="small"
          locale={{ emptyText: '—' }}
          columns={[
            { title: 'ลำดับ', key: 'no', width: 70, render: (_: unknown, __: WorkOrderLine, i: number) => i + 1 },
            { title: 'Cost Code', dataIndex: 'cost_code', width: 150, render: (v: string) => <span style={{ fontFamily: 'monospace' }}>{formatCostCodeDisplay(v)}</span> },
            {
              title: 'รายละเอียด', dataIndex: 'description',
              render: (v: string | undefined, r: WorkOrderLine) => (
                <div>
                  <div>{v || '—'}</div>
                  {r.remarks ? <div style={{ color: '#6b7280', fontSize: 12, whiteSpace: 'pre-line' }}>{r.remarks}</div> : null}
                </div>
              ),
            },
            { title: 'จำนวน', dataIndex: 'qty', width: 90, align: 'center' as const },
            { title: 'ราคา/หน่วย', dataIndex: 'unit_price', width: 110, align: 'right' as const, render: (v: number) => money(v) },
            { title: 'มูลค่า', key: 'amount', width: 120, align: 'right' as const, render: (_: unknown, r: WorkOrderLine) => money(r.qty * r.unit_price) },
          ]}
          summary={() => (
            <Table.Summary fixed="bottom">
              <Table.Summary.Row>
                <Table.Summary.Cell index={0} colSpan={6} align="right">
                  {renderTotals(wo)}
                </Table.Summary.Cell>
              </Table.Summary.Row>
            </Table.Summary>
          )}
        />
        )}
      </Card>

      <Card title="อื่นๆ" style={pageCard} styles={cardBody}>
        <Descriptions bordered column={cols} size="small" {...descProps}>
          <Descriptions.Item label="เงื่อนไขอื่นๆ" span={cols}><FormattedNote value={wo.other_terms} empty="—" /></Descriptions.Item>
        </Descriptions>
      </Card>

      <Modal
        title="ไม่อนุมัติหนังสือสั่งจ้าง"
        open={rejectOpen}
        onCancel={() => setRejectOpen(false)}
        onOk={handleReject}
        confirmLoading={actionLoading}
        okText="ยืนยันไม่อนุมัติ"
        okButtonProps={{ danger: true }}
        cancelText="ยกเลิก"
      >
        <Form autoComplete="off" form={rejectForm} layout="vertical">
          <Form.Item label="เหตุผล" name="reason" rules={[{ required: true, message: 'กรุณาระบุเหตุผล' }]}>
            <Input.TextArea rows={3} />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  )
}

export default WorkOrderDetailPage
