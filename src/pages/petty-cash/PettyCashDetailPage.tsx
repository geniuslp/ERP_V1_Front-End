import FormattedNote from '@/components/common/FormattedNote'
import React, { useEffect, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Card, Descriptions, Table, Button, Space, Alert, Empty, message, Modal, Input, Tag } from 'antd'
import { ArrowLeftOutlined, PrinterOutlined, EditOutlined, StopOutlined, CheckOutlined, CloseOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import PageHeader from '@/components/common/PageHeader'
import StatusBadge from '@/components/common/StatusBadge'
import PermissionButton from '@/components/common/PermissionButton'
import { useAppSelector } from '@/store'
import { usePermissionContext } from '@/contexts/PermissionContext'
import { useApprovalPermission } from '@/hooks/useApprovalPermission'
import { pettyCashService } from '@/services/pettyCashService'
import { PC_STOCK_MODE_LABEL, type PettyCashRequisition, type PettyCashStockMode } from '@/types/pettyCash'
import PettyCashStagedAttachments from '@/components/pettyCash/PettyCashStagedAttachments'
import { validateAttachmentFile } from '@/components/pettyCash/attachmentUtils'
import type { PettyCashAttachment } from '@/types/pettyCash'
import PettyCashPrint, { buildPettyCashPrintData, buildPettyCashPrintLines } from './PettyCashPrint'
import { formatPoNoWithRevision } from '@/utils/poNo'

const cardStyle: React.CSSProperties = {
  borderRadius: 12,
  border: 'none',
  boxShadow: '0 2px 12px rgba(15,45,94,0.08)',
}

const cardTitleStyle: React.CSSProperties = {
  fontSize: 13,
  fontWeight: 600,
  color: '#1e40af',
  textTransform: 'uppercase',
  letterSpacing: '0.04em',
}

const APPROVAL_MENU_CODE = 'MENU_PETTY_CASH_APPROVAL'

const fmt = (n: number) => n.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

const PettyCashDetailPage: React.FC = () => {
  const navigate = useNavigate()
  const { id } = useParams<{ id: string }>()
  const accessToken = useAppSelector((s) => s.auth.tokens?.accessToken) ?? ''
  const user = useAppSelector((s) => s.auth.user)
  const { can } = usePermissionContext()

  const [pc, setPc] = useState<PettyCashRequisition | null>(null)
  const [loading, setLoading] = useState(false)
  const [acting, setActing] = useState(false)
  const [rejectModal, setRejectModal] = useState(false)
  const [printing, setPrinting] = useState(false)
  const [searchParams] = useSearchParams()
  // "แก้ไข" of an approved row in the list comes here with ?reopen=1: open the reason box straight away
  const [reopenModal, setReopenModal] = useState(searchParams.get('reopen') === '1')
  const [reopenReason, setReopenReason] = useState('')
  const [rejectReason, setRejectReason] = useState('')

  // Assigned-approver check is identity-based (mirrors PO/Memo) — the
  // MENU_PETTY_CASH_APPROVAL.can_write permission check below is ADDITIVE to
  // this, not a substitute: both must pass before Approve/Reject render.
  const { isAssignedApprover, loading: approvalStatusLoading } = useApprovalPermission('PETTY_CASH', pc?.status === 'PENDING_APPROVAL' ? id : undefined)

  // Silent re-fetch (no page-level loading flash) after an attachment upload/delete.
  const refreshPc = async () => {
    if (!id) return
    try {
      setPc(await pettyCashService.get(accessToken, id))
    } catch (err: any) {
      message.error(err?.response?.data?.message || err?.response?.data?.error || err?.message || 'โหลดข้อมูลใบเบิกเงินสดย่อยไม่สำเร็จ')
    }
  }

  const [attUploading, setAttUploading] = useState(false)

  // Detail page: files are uploaded immediately (DRAFT documents only), then the list is re-fetched.
  const handleAttachUpload = async (file: File) => {
    const invalid = validateAttachmentFile(file)
    if (invalid) {
      message.error(invalid)
      return
    }
    if ((pc?.attachments ?? []).some((a) => a.file_name === file.name && a.file_size === file.size)) {
      message.error(`ไฟล์ "${file.name}" ถูกเลือกไว้แล้ว`)
      return
    }
    if (!id) return
    setAttUploading(true)
    try {
      await pettyCashService.uploadAttachment(accessToken, id, file)
      message.success('แนบไฟล์เรียบร้อย')
      await refreshPc()
    } catch (err: any) {
      message.error(err?.response?.data?.message || err?.response?.data?.error || err?.message || 'แนบไฟล์ไม่สำเร็จ')
    } finally {
      setAttUploading(false)
    }
  }

  const handleAttachDelete = async (att: PettyCashAttachment) => {
    if (!id) return
    try {
      await pettyCashService.deleteAttachment(accessToken, id, att.id)
      message.success('ลบไฟล์แนบเรียบร้อย')
      await refreshPc()
    } catch (err: any) {
      message.error(err?.response?.data?.message || err?.response?.data?.error || err?.message || 'ลบไฟล์แนบไม่สำเร็จ')
    }
  }

  const fetchPc = async () => {
    if (!id) return
    setLoading(true)
    try {
      const data = await pettyCashService.get(accessToken, id)
      setPc(data)
    } catch (err: any) {
      message.error(err?.response?.data?.message || err?.response?.data?.error || err?.message || 'โหลดข้อมูลใบเบิกเงินสดย่อยไม่สำเร็จ')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { fetchPc() }, [id])

  const isOwner = pc && user && String(pc.requested_by) === String(user.id)
  // Edit rule: the "edit" permission on the create menu (Permission Matrix) AND the document check — only the creator,
  // and never once the document is APPROVED (or CANCELLED).
  const canEditDoc = isOwner && (pc?.status === 'DRAFT' || pc?.status === 'PENDING_APPROVAL' || pc?.status === 'REJECTED') && can('MENU_PETTY_CASH_CREATE', 'edit')
  const canDeleteDoc = isOwner && pc?.status === 'DRAFT'
  const canApproveHere = isAssignedApprover && can(APPROVAL_MENU_CODE, 'write')

  const handleDelete = () => {
    if (!pc) return
    Modal.confirm({
      title: 'ยืนยันการลบใบเบิกเงินสดย่อย',
      content: `ต้องการลบใบเบิกเงินสดย่อย ${pc.pc_no} ใช่หรือไม่`,
      okText: 'ยืนยันลบ',
      okButtonProps: { danger: true },
      cancelText: 'ปิด',
      onOk: async () => {
        try {
          await pettyCashService.remove(accessToken, pc.id)
          message.success('ลบใบเบิกเงินสดย่อยสำเร็จ')
          navigate('/petty-cash')
        } catch (err: any) {
          message.error(err?.response?.data?.message || err?.message || 'ลบไม่สำเร็จ')
        }
      },
    })
  }

  const handleSubmit = () => {
    if (!pc) return
    Modal.confirm({
      title: 'ยืนยันการส่งอนุมัติ',
      content: `ต้องการส่งใบเบิกเงินสดย่อย ${pc.pc_no} เพื่อขออนุมัติใช่หรือไม่`,
      okText: 'ส่งอนุมัติ',
      cancelText: 'ปิด',
      onOk: async () => {
        try {
          await pettyCashService.submit(accessToken, pc.id, pc.approver_id)
          message.success('ส่งอนุมัติเรียบร้อย')
          fetchPc()
        } catch (err: any) {
          message.error(err?.response?.data?.message || err?.message || 'ส่งอนุมัติไม่สำเร็จ')
        }
      },
    })
  }

  const handleApprove = async () => {
    if (!pc) return
    setActing(true)
    try {
      await pettyCashService.approve(accessToken, pc.id, 'Approved')
      message.success('อนุมัติเรียบร้อย')
      fetchPc()
    } catch (err: any) {
      message.error(err?.response?.data?.message || err?.message || 'อนุมัติไม่สำเร็จ')
    } finally {
      setActing(false)
    }
  }

  const handleReject = async () => {
    if (!pc) return
    if (!rejectReason.trim()) {
      message.error('กรุณาระบุเหตุผลในการปฏิเสธ')
      return
    }
    setActing(true)
    try {
      await pettyCashService.reject(accessToken, pc.id, rejectReason)
      message.success('ปฏิเสธเรียบร้อย')
      setRejectModal(false)
      setRejectReason('')
      fetchPc()
    } catch (err: any) {
      message.error(err?.response?.data?.message || err?.message || 'ปฏิเสธไม่สำเร็จ')
    } finally {
      setActing(false)
    }
  }

  // APPROVED → DRAFT, then straight to the edit page; the document has to be approved again.
  const handleReopen = async () => {
    if (!pc) return
    if (!reopenReason.trim()) {
      message.error('กรุณาระบุเหตุผลที่ขอแก้ไข')
      return
    }
    setActing(true)
    try {
      await pettyCashService.reopen(accessToken, pc.id, reopenReason.trim())
      message.success('เปิดแก้ไขเอกสารแล้ว กรุณาส่งอนุมัติใหม่หลังแก้ไข')
      navigate(`/petty-cash/${pc.id}/edit`)
    } catch (err: any) {
      message.error(err?.response?.data?.message || err?.response?.data?.error || err?.message || 'เปิดแก้ไขไม่สำเร็จ')
    } finally {
      setActing(false)
    }
  }

  const columns = [
    { title: '#', key: 'no', width: 48, align: 'center' as const, render: (_: any, __: any, idx: number) => idx + 1 },
    {
      title: 'โครงการ',
      key: 'project',
      width: 150,
      render: (_: unknown, r: any) => [r.project_code, r.project_name].filter(Boolean).join(' ') || '-',
    },
    {
      title: 'รหัสวัสดุ / รายการ',
      key: 'mat',
      // No material code: the typed item name lives in description (mat_code is null).
      render: (_: unknown, r: any) => (
        <>
          {r.mat_code ? (
            <div>
              <span style={{ fontFamily: 'monospace', fontSize: 13 }}>{r.mat_code}</span>
              <div style={{ fontSize: 13 }}>{r.item_name}</div>
            </div>
          ) : (
            <div style={{ fontSize: 13 }}>{r.description || r.item_name || '—'}</div>
          )}
          {r.from_po && <Tag color="blue" style={{ margin: 0 }}>เบิกจาก PO</Tag>}
        </>
      ),
    },
    {
      title: 'รายละเอียดเพิ่มเติม',
      dataIndex: 'remarks',
      key: 'remarks',
      width: 220,
      // Line breaks are kept as typed.
      render: (v?: string) => (v ? <div style={{ fontSize: 13, whiteSpace: 'pre-wrap' }}>{v}</div> : '—'),
    },
    {
      title: 'Stock อ้างอิง',
      dataIndex: 'stock_on_hand',
      key: 'stock_on_hand',
      width: 110,
      align: 'right' as const,
      render: (v: number, r: any) =>
        r.mat_code ? <span style={{ fontSize: 12, color: '#93c5fd' }}>{v?.toLocaleString('th-TH') ?? 0}</span> : '—',
    },
    { title: 'จำนวน', dataIndex: 'qty', key: 'qty', width: 90, align: 'right' as const },
    { title: 'หน่วย', dataIndex: 'unit', key: 'unit', width: 80, align: 'center' as const },
    {
      title: 'ประเภท',
      dataIndex: 'stock_mode',
      key: 'stock_mode',
      width: 90,
      align: 'center' as const,
      render: (v?: PettyCashStockMode) => {
        const m: PettyCashStockMode = v ?? 'ISSUE'
        return <Tag color={m === 'STOCK_IN' ? 'green' : 'default'} style={{ margin: 0 }}>{PC_STOCK_MODE_LABEL[m]}</Tag>
      },
    },
    { title: 'ราคา/หน่วย', dataIndex: 'unit_price', key: 'unit_price', width: 110, align: 'right' as const, render: (v: number) => fmt(v) },
    { title: 'มูลค่าสุทธิ/แถว', dataIndex: 'line_net', key: 'line_net', width: 120, align: 'right' as const, render: (v: number) => fmt(v) },
    {
      title: 'ใบแจ้งหนี้',
      key: 'invoice',
      width: 150,
      render: (_: unknown, r: any) => (
        <div style={{ fontSize: 13 }}>
          <div>เลขที่: {r.invoice_no || '-'}</div>
          <div>วันที่: {r.invoice_date ? dayjs(r.invoice_date).format('DD/MM/YYYY') : '-'}</div>
        </div>
      ),
    },
    {
      // Reads `description`; for a line without mat_code the item cell already shows it.
      title: 'รายละเอียด',
      dataIndex: 'description',
      key: 'description',
      render: (v: string | undefined, r: any) => (r.mat_code ? v || '—' : '—'),
    },
  ]

  if (!pc && !loading) {
    return (
      <div>
        <PageHeader title="เบิกเงินสดย่อย" breadcrumbs={[{ title: 'หน้าหลัก' }, { title: 'เบิกเงินสดย่อย' }]} />
        <Card style={cardStyle}><Empty description="ไม่พบใบเบิกเงินสดย่อย" /></Card>
      </div>
    )
  }

  return (
    <div>
      <PageHeader
        title={pc ? formatPoNoWithRevision(pc.pc_no, pc.revision_round) : '...'}
        subtitle={pc?.purpose ?? undefined}
        breadcrumbs={[{ title: 'หน้าหลัก' }, { title: 'เบิกเงินสดย่อย' }, { title: pc ? formatPoNoWithRevision(pc.pc_no, pc.revision_round) : '' }]}
        extra={
          <Space>
            <Button type="primary" icon={<ArrowLeftOutlined />} onClick={() => navigate('/petty-cash')}>กลับ</Button>
            <Button icon={<PrinterOutlined />} disabled={!pc} onClick={() => setPrinting(true)}>พิมพ์</Button>
            {canEditDoc && (
              <Button icon={<EditOutlined />} onClick={() => navigate(`/petty-cash/${pc!.id}/edit`)}>แก้ไข</Button>
            )}
          </Space>
        }
      />

      {printing && pc && (
        <PettyCashPrint
          data={buildPettyCashPrintData(pc)}
          lines={buildPettyCashPrintLines(pc.lines ?? [])}
          onReady={() => {
            window.print()
            setPrinting(false)
          }}
        />
      )}

      {pc?.status === 'DRAFT' && <Alert type="info" showIcon message="ร่าง — ยังไม่ได้ส่งขออนุมัติ" style={{ marginBottom: 16, borderRadius: 8 }} />}
      {pc?.status === 'PENDING_APPROVAL' && <Alert type="warning" showIcon message="รอการอนุมัติ" style={{ marginBottom: 16, borderRadius: 8 }} />}
      {pc?.status === 'APPROVED' && <Alert type="success" showIcon message="อนุมัติแล้ว" style={{ marginBottom: 16, borderRadius: 8 }} />}
      {pc?.status === 'REJECTED' && <Alert type="error" showIcon message="ถูกปฏิเสธ — กรุณาแก้ไขแล้วส่งใหม่" style={{ marginBottom: 16, borderRadius: 8 }} />}
      {pc?.status === 'CANCELLED' && <Alert type="error" showIcon message="ยกเลิกแล้ว" style={{ marginBottom: 16, borderRadius: 8 }} />}

      <Card title={<span style={cardTitleStyle}>ข้อมูลทั่วไป</span>} style={{ ...cardStyle, marginBottom: 16 }} loading={loading}>
        <Descriptions column={2} size="small">
          <Descriptions.Item label="เลขที่"><strong style={{ color: '#2563eb' }}>{pc && formatPoNoWithRevision(pc.pc_no, pc.revision_round)}</strong></Descriptions.Item>
          <Descriptions.Item label="วันที่">{pc?.pc_date ? dayjs(pc.pc_date).format('DD/MM/YYYY') : '—'}</Descriptions.Item>
          <Descriptions.Item label="โครงการ">
            {pc?.project_codes && pc.project_codes.length > 0
              ? pc.project_codes.join(', ')
              : [pc?.project_code, pc?.project_name].filter(Boolean).join(' ') || '-'}
          </Descriptions.Item>
          <Descriptions.Item label="แผนก">{[pc?.dept_code, pc?.dept_name].filter(Boolean).join(' ') || '-'}</Descriptions.Item>
          <Descriptions.Item label="สถานะ">{pc && <StatusBadge status={pc.status} />}</Descriptions.Item>
          <Descriptions.Item label="ผู้ขอเบิก">{pc?.requested_by_name || '—'}</Descriptions.Item>
          <Descriptions.Item label="ผู้อนุมัติ">{pc?.approver_name || '—'}</Descriptions.Item>
          <Descriptions.Item label="วัตถุประสงค์" span={2}>{pc?.purpose || '—'}</Descriptions.Item>
          <Descriptions.Item label="แนบไฟล์" span={2}>
            <PettyCashStagedAttachments
              saved={pc?.attachments ?? []}
              canStage={pc?.status === 'DRAFT' && !attUploading}
              canDeleteSaved={pc?.status === 'DRAFT'}
              busy={attUploading}
              onStage={handleAttachUpload}
              onDeleteSaved={handleAttachDelete}
            />
          </Descriptions.Item>
          <Descriptions.Item label="หมายเหตุ" span={2}><FormattedNote value={pc?.remarks} empty="—" /></Descriptions.Item>
        </Descriptions>
      </Card>

      <Card title={<span style={cardTitleStyle}>รายการ</span>} style={{ ...cardStyle, marginBottom: 16 }} loading={loading}>
        <Table rowKey="id" columns={columns} dataSource={pc?.lines ?? []} pagination={false} size="small" scroll={{ x: 1120 }} />
      </Card>

      <Card title={<span style={cardTitleStyle}>สรุปยอด</span>} style={{ ...cardStyle, marginBottom: 16 }} loading={loading}>
        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <div style={{ minWidth: 280 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
              <span style={{ fontSize: 12, color: '#64748b' }}>ยอดรวมก่อนลด</span>
              <span style={{ fontSize: 12, fontWeight: 500 }}>฿ {fmt(pc?.total_amount ?? 0)}</span>
            </div>
            {pc?.use_discount && (
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                <span style={{ fontSize: 12, color: '#64748b' }}>ส่วนลด</span>
                <span style={{ fontSize: 12, fontWeight: 500, color: '#22c55e' }}>- ฿ {fmt(pc.discount_amount)}</span>
              </div>
            )}
            {pc?.use_vat && (
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                <span style={{ fontSize: 12, color: '#64748b' }}>VAT</span>
                <span style={{ fontSize: 12, fontWeight: 500, color: '#ca8a04' }}>+ ฿ {fmt(pc.vat_amount)}</span>
              </div>
            )}
            {pc?.use_wht && (
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                <span style={{ fontSize: 12, color: '#64748b' }}>WHT</span>
                <span style={{ fontSize: 12, fontWeight: 500, color: '#dc2626' }}>- ฿ {fmt(pc.wht_amount)}</span>
              </div>
            )}
            <div style={{ borderTop: '0.5px solid #dbeafe', marginTop: 4, paddingTop: 8, display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 14, fontWeight: 600 }}>ยอดรวมสุทธิ</span>
              <span style={{ fontSize: 18, fontWeight: 700, color: '#1e40af' }}>฿ {fmt(pc?.net_amount ?? 0)}</span>
            </div>
          </div>
        </div>

        {/* TODO(backend gap): petty_cash_status_log has no dedicated GET endpoint yet
            (unlike GRN/requisition/stock-transfer's /history routes) — an approval
            history timeline can be added here once one exists. */}

        <div style={{ marginTop: 16, display: 'flex', justifyContent: 'flex-end' }}>
          <Space>
            {pc?.status === 'APPROVED' && isOwner && (
              <PermissionButton menuCode="MENU_PETTY_CASH_CREATE" action="edit" icon={<EditOutlined />} onClick={() => setReopenModal(true)}>
                ขอแก้ไขใบที่อนุมัติแล้ว
              </PermissionButton>
            )}
            {canDeleteDoc && (
              <Button danger icon={<StopOutlined />} onClick={handleDelete}>ลบ</Button>
            )}
            {(pc?.status === 'DRAFT' || pc?.status === 'REJECTED') && isOwner && (
              <PermissionButton menuCode="MENU_PETTY_CASH_CREATE" action={pc.status === 'DRAFT' ? 'write' : 'edit'} type="primary" onClick={handleSubmit}>
                ส่งอนุมัติ
              </PermissionButton>
            )}
            {pc?.status === 'PENDING_APPROVAL' && canApproveHere && (
              <>
                <Button danger icon={<CloseOutlined />} loading={acting} onClick={() => setRejectModal(true)}>ปฏิเสธ</Button>
                <Button type="primary" icon={<CheckOutlined />} loading={acting} onClick={handleApprove} style={{ background: '#22c55e', borderColor: '#22c55e' }}>
                  อนุมัติ
                </Button>
              </>
            )}
            {pc?.status === 'PENDING_APPROVAL' && !canApproveHere && !approvalStatusLoading && isAssignedApprover && (
              <span style={{ fontSize: 12, color: '#9ca3af' }}>คุณไม่มีสิทธิ์ (permission matrix) ในการอนุมัติเอกสารนี้</span>
            )}
          </Space>
        </div>
      </Card>

      <Modal
        title="ขอแก้ไขใบที่อนุมัติแล้ว"
        open={reopenModal && pc?.status === 'APPROVED' && !!isOwner}
        onOk={handleReopen}
        onCancel={() => { setReopenModal(false); setReopenReason('') }}
        okText="ยืนยันเปิดแก้ไข"
        cancelText="ยกเลิก"
        okButtonProps={{ loading: acting }}
      >
        <Alert type="warning" showIcon style={{ marginBottom: 12 }}
          message="เอกสารจะกลับเป็นร่าง ของที่รับเข้าคลังจากใบนี้จะถูกตัดออก และต้องส่งอนุมัติใหม่" />
        <div style={{ marginBottom: 8, fontSize: 13, color: '#374151' }}>
          เหตุผลที่ขอแก้ไข <span style={{ color: '#ef4444' }}>*</span>
        </div>
        <Input.TextArea rows={4} value={reopenReason} onChange={(e) => setReopenReason(e.target.value)} maxLength={500} showCount />
      </Modal>

      <Modal
        title="ปฏิเสธใบเบิกเงินสดย่อย"
        open={rejectModal}
        onOk={handleReject}
        onCancel={() => { setRejectModal(false); setRejectReason('') }}
        okText="ยืนยันปฏิเสธ"
        cancelText="ยกเลิก"
        okButtonProps={{ danger: true, loading: acting }}
      >
        <div style={{ marginBottom: 8, fontSize: 13, color: '#374151' }}>
          เหตุผลในการปฏิเสธ <span style={{ color: '#ef4444' }}>*</span>
        </div>
        <Input.TextArea rows={4} value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} maxLength={500} showCount />
      </Modal>
    </div>
  )
}

export default PettyCashDetailPage
