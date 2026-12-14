import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Card, Form, Input, Row, Col, Button, Space, message, Select, DatePicker, ConfigProvider, Alert, Modal } from 'antd'
import {
  SaveOutlined, CloseOutlined, CheckOutlined, UploadOutlined, SendOutlined, CloseCircleFilled, EditOutlined,
  FileOutlined, FileImageOutlined, FileExcelOutlined, FilePdfOutlined, PrinterOutlined,
} from '@ant-design/icons'
import axios from 'axios'
import dayjs, { type Dayjs } from 'dayjs'
import PageHeader from '@/components/common/PageHeader'
import PanelTabs from '@/components/common/PanelTabs'
import MemoPDItemsTab, { type PDItem, WORK_GROUPS, calcScrapPct } from './MemoPDItemsTab'
import MemoPrint, { type MemoData } from './MemoPrint'
import MemoPDCheckPrint, { type MemoPDCheckData } from './MemoPDCheckPrint'
import { useProjectOptions } from '@/hooks/useProjectOptions'
import { formatApproverOption } from '@/utils/formatApproverOption'
import { useAppSelector } from '@/store'

// Memo > 1. สร้างใบบันทึก > 1.2 (Production) — menu MENU_MEMO_PD_CREATE, API POST/PUT /memo-pd (migration 086).
// Status for now: DRAFT -> PENDING_APPROVAL (รออนุมัติ). The approver is stored, the approval flow itself is not wired yet.
// Requester = the logged-in user (the server stamps it). A saved draft is edited with PUT; a submitted one is final.

const BASE_URL = (import.meta as any).env?.VITE_API_URL
const MAX_REMARK = 200
const MAX_FILES = 10
const ACCEPTED_FILE_TYPES = '.jpg,.jpeg,.png,.gif,.webp,.xlsx,.xls,.csv,.pdf'
const ALLOWED_FILE_EXTS = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'xlsx', 'xls', 'csv', 'pdf']
const MAX_FILE_SIZE = 10 * 1024 * 1024 // 10MB

interface ExistingFile { id: number; file_name: string; file_path: string; file_size: number | null }
interface AttachedFile { uid: string; name: string; size: number; file: File }

const getFileIcon = (fileName: string) => {
  const ext = fileName.split('.').pop()?.toLowerCase() ?? ''
  if (['jpg', 'jpeg', 'png', 'gif', 'webp'].includes(ext)) return <FileImageOutlined style={{ color: '#2563eb' }} />
  if (['xlsx', 'xls', 'csv'].includes(ext)) return <FileExcelOutlined style={{ color: '#16a34a' }} />
  if (ext === 'pdf') return <FilePdfOutlined style={{ color: '#dc2626' }} />
  return <FileOutlined style={{ color: '#64748b' }} />
}
const formatSize = (bytes: number) => {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

const cardStyle: React.CSSProperties = { borderRadius: 12, border: 'none', boxShadow: '0 2px 12px rgba(15,45,94,0.08)' }
const toDate = (d?: Dayjs | null) => (d ? d.format('YYYY-MM-DD') : null)

// Same page for create (no id), edit (/memo-pd/:id/edit) and view (/memo-pd/:id). Edit rule is the Memo one: the creator while
// DRAFT / PENDING_APPROVAL / REJECTED, the assigned approver while PENDING_APPROVAL; APPROVED / CANCELLED are locked.
const MemoPDCreatePage: React.FC<{ mode?: 'view' | 'edit' }> = ({ mode }) => {
  const navigate = useNavigate()
  const { id: routeId } = useParams<{ id: string }>()
  const viewOnly = mode === 'view'
  const [searchParams] = useSearchParams()
  const fromApproval = searchParams.get('for_approval') === 'true' // opened from 3.2 (kept through แก้ไข)
  const forApproval = viewOnly && fromApproval
  const [canEditDoc, setCanEditDoc] = useState(false)
  const [canApprove, setCanApprove] = useState(false)
  const [canFillIc, setCanFillIc] = useState(false) // approver of an APPROVED document: records block 3 after the goods are received
  const [rejectReason, setRejectReason] = useState<string | null>(null) // reason shown on a REJECTED document
  const [rejectOpen, setRejectOpen] = useState(false)
  const [rejectText, setRejectText] = useState('')
  const backUrl = forApproval ? '/memo-pd/approval' : '/memo-pd'
  // leaving the edit page: an approver goes back to the document they were deciding on
  const afterEditUrl = fromApproval ? `/memo-pd/${routeId}?for_approval=true` : '/memo-pd'
  const [loading, setLoading] = useState(false)
  const [existing, setExisting] = useState<ExistingFile[]>([])
  const [removeIds, setRemoveIds] = useState<number[]>([])
  const [docStatus, setDocStatus] = useState<string>('') // '' = not saved yet
  const [form] = Form.useForm()
  const accessToken = useAppSelector((s) => s.auth.tokens?.accessToken)
  const currentUser = useAppSelector((s) => s.auth.user)
  const [tab, setTab] = useState('general')
  const [items, setItems] = useState<PDItem[]>([])
  const [savedItems, setSavedItems] = useState<PDItem[]>([]) // as stored on the server: source of the check print
  const [files, setFiles] = useState<AttachedFile[]>([])
  const [isDragging, setIsDragging] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const addFiles = (list: FileList | null) => {
    if (!list) return
    const next: AttachedFile[] = []
    const rejected: string[] = []
    Array.from(list).forEach((f) => {
      const ext = f.name.split('.').pop()?.toLowerCase() ?? ''
      if (!ALLOWED_FILE_EXTS.includes(ext)) { rejected.push(`${f.name} (ไม่รองรับไฟล์ประเภทนี้)`); return }
      if (f.size > MAX_FILE_SIZE) { rejected.push(`${f.name} (ไฟล์ใหญ่เกิน 10MB)`); return }
      next.push({ uid: `${Date.now()}-${Math.random()}`, name: f.name, size: f.size, file: f })
    })
    if (rejected.length > 0) message.warning(`ไม่สามารถแนบไฟล์: ${rejected.join(', ')}`)
    setFiles((prev) => {
      if (prev.length + next.length > MAX_FILES) message.warning(`แนบได้สูงสุด ${MAX_FILES} ไฟล์`)
      return [...prev, ...next].slice(0, MAX_FILES)
    })
  }
  const [approvers, setApprovers] = useState<{ value: number; label: string }[]>([])
  const [jobNames, setJobNames] = useState<Record<string, string>>({})
  const [docId, setDocId] = useState<number | null>(null) // set after the first save: later saves are PUT
  const [docNo, setDocNo] = useState('')
  const [saving, setSaving] = useState(false)
  const [printMeta, setPrintMeta] = useState({ preparedBy: '', preparedById: '', approverName: '', approverId: '', createdAt: '', approvedAt: '' })
  const [printData, setPrintData] = useState<MemoData | null>(null)
  const [printPickOpen, setPrintPickOpen] = useState(false)
  const [checkPrintData, setCheckPrintData] = useState<MemoPDCheckData | null>(null)

  const watchedProject: string | undefined = Form.useWatch('project_code', form)
  const { options: projects, projects: projectRows, loading: projectsLoading } = useProjectOptions({ scope: 'related' }, watchedProject)
  const remark: string = Form.useWatch('remark', form) ?? ''
  const requesterName = currentUser?.full_name_th || currentUser?.fullName || currentUser?.full_name || currentUser?.username || ''
  const headers = useMemo(() => ({ Authorization: `Bearer ${accessToken}` }), [accessToken])

  useEffect(() => {
    if (!accessToken) return
    axios.get(`${BASE_URL}/master/eligible-approvers`, { headers, params: { doc_type: 'MEMO_PD' } })
      .then((res) => {
        const raw = Array.isArray(res.data) ? res.data : res.data?.data?.data ?? res.data?.data ?? []
        setApprovers((Array.isArray(raw) ? raw : []).map((u: any) => ({
          value: u.value ?? Number(u.id),
          label: formatApproverOption(u.username, u.value ?? u.id),
        })))
      })
      .catch(() => setApprovers([]))
    axios.get(`${BASE_URL}/master/job-types`, { headers })
      .then((res) => {
        const body = res.data?.data ?? res.data
        const list: { job_code: string; job_name: string }[] = Array.isArray(body) ? body : []
        setJobNames(Object.fromEntries(list.map((j) => [j.job_code, j.job_name])))
      })
      .catch(() => { /* job options fall back to the bare code */ })
  }, [accessToken, headers])

  // Job options = the selected project's job_codes (cleared when the project changes)
  const jobOptions = useMemo(() => {
    const row = projectRows.find((r) => r.project_code === watchedProject)
    return (row?.job_codes ?? []).map((c) => ({ value: c, label: jobNames[c] ? `${c} ${jobNames[c]}` : c }))
  }, [projectRows, watchedProject, jobNames])

  // edit / view: load the saved document
  useEffect(() => {
    if (!routeId || !accessToken) return
    setLoading(true)
    axios.get(`${BASE_URL}/memo-pd/${routeId}`, { headers })
      .then((res) => {
        const d = res.data?.data
        if (!d) return
        if (mode === 'edit' && !d.can_edit) {
          message.warning('ใบบันทึกนี้แก้ไขไม่ได้')
          navigate(`/memo-pd/${routeId}`, { replace: true })
          return
        }
        setDocId(d.id)
        setDocNo(d.memo_pd_no ?? '')
        setDocStatus(d.status ?? '')
        setCanApprove(!!d.can_approve)
        setCanEditDoc(!!d.can_edit)
        setCanFillIc(viewOnly && !!d.can_fill_ic)
        setRejectReason(d.reject_reason ?? null)
        setPrintMeta({
          preparedBy: d.requested_by_name ?? '', approverName: d.approver_name ?? '',
          preparedById: d.requested_by_username ?? '', approverId: d.approver_username ?? '',
          createdAt: d.created_at ? dayjs(d.created_at).format('DD/MM/YYYY') : '',
          approvedAt: d.status === 'APPROVED' && d.approved_at ? dayjs(d.approved_at).format('DD/MM/YYYY') : '',
        })
        form.setFieldsValue({
          project_code: d.project_code, job_code: d.job_code ?? undefined, delivery_place: d.delivery_place ?? undefined, job_ref: d.job_ref ?? undefined,
          received_drawing_date: d.received_drawing_date ? dayjs(d.received_drawing_date) : undefined,
          need_date: d.need_date ? dayjs(d.need_date) : undefined,
          site_delivery_date: d.site_delivery_date ? dayjs(d.site_delivery_date) : undefined,
          approver_id: d.approver_id ?? undefined, remark: d.remark ?? undefined,
        })
        const loaded: PDItem[] = (d.items ?? []).map((r: any, i: number) => ({
          id: r.id, key: `pdi-${r.id ?? i}`, item_type: r.item_type, mat_code: r.mat_code, mat_name: r.mat_name, qty: r.qty, unit: r.unit,
          net_bom: r.net_bom ?? undefined, net_bom_unit: r.net_bom_unit ?? undefined, scrap_qty_plan: r.scrap_qty_plan ?? undefined, scrap_qty_plan_unit: r.scrap_qty_plan_unit ?? undefined,
          full_weight: r.full_weight ?? undefined, full_weight_unit: r.full_weight_unit ?? undefined, scrap_pct: r.scrap_pct ?? undefined, dept_code: r.dept_code ?? undefined, used_qty: r.used_qty ?? undefined,
          scrap_qty: r.scrap_qty ?? undefined, scrap_note: r.scrap_note ?? undefined,
          used_qty_unit: r.used_qty_unit ?? undefined, scrap_qty_unit: r.scrap_qty_unit ?? undefined,
          scrap_actual_unit: r.scrap_actual_unit ?? undefined,
          received: !!r.received,
        }))
        setItems(loaded)
        setSavedItems(loaded)
        setExisting(d.attachments ?? [])
        setRemoveIds([])
      })
      .catch((err) => message.error(err?.response?.data?.error || err?.response?.data?.message || 'โหลดข้อมูลไม่สำเร็จ'))
      .finally(() => setLoading(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeId, accessToken])

  const buildPayload = (action: 'draft' | 'submit') => {
    const v = form.getFieldsValue()
    return {
      action,
      project_code: v.project_code,
      job_code: v.job_code ?? null,
      delivery_place: v.delivery_place ?? null,
      job_ref: v.job_ref ?? null,
      received_drawing_date: toDate(v.received_drawing_date),
      need_date: toDate(v.need_date),
      site_delivery_date: toDate(v.site_delivery_date),
      approver_id: v.approver_id ?? null,
      remark: v.remark ?? null,
      remove_attachment_ids: removeIds,
      items: items.map((r) => ({
        item_type: r.item_type, mat_code: r.mat_code, mat_name: r.mat_name, qty: r.qty, unit: r.unit,
        net_bom: r.net_bom ?? null, net_bom_unit: r.net_bom_unit ?? null, scrap_qty_plan: r.scrap_qty_plan ?? null, scrap_qty_plan_unit: r.scrap_qty_plan_unit ?? null,
        full_weight: r.full_weight ?? null, full_weight_unit: r.full_weight_unit ?? null,
        dept_code: r.dept_code ?? null, used_qty: r.used_qty ?? null, scrap_qty: r.scrap_qty ?? null, scrap_note: r.scrap_note ?? null,
      })),
    }
  }

  const handleSave = async (action: 'draft' | 'submit') => {
    try {
      // draft only needs a project; the server checks the full rules on submit
      await form.validateFields(action === 'submit' ? undefined : ['project_code'])
    } catch {
      setTab('general')
      return
    }
    if (action === 'submit' && items.length === 0) {
      message.warning('กรุณาเพิ่มรายการอย่างน้อย 1 รายการ')
      return
    }
    // blank rows (added but not filled in) cannot be saved, not even as a draft
    const blank = items.findIndex((r) => !r.mat_code || !r.unit)
    if (blank >= 0) {
      setTab('items')
      message.warning(`รายการที่ ${blank + 1} ยังไม่ได้กรอก กรุณากดแก้ไขเพื่อกรอกข้อมูล หรือลบออก`)
      return
    }
    const fd = new FormData()
    fd.append('data', JSON.stringify(buildPayload(action)))
    files.forEach((f) => fd.append('files', f.file))
    setSaving(true)
    try {
      const res = docId
        ? await axios.put(`${BASE_URL}/memo-pd/${docId}`, fd, { headers })
        : await axios.post(`${BASE_URL}/memo-pd`, fd, { headers })
      const saved = res.data?.data
      message.success(`${res.data?.message ?? 'บันทึกเรียบร้อย'}${saved?.memo_pd_no ? ` (เลขที่ ${saved.memo_pd_no})` : ''}`)
      if (action === 'draft') {
        setDocId(saved?.id ?? docId)
        setDocNo(saved?.memo_pd_no ?? docNo)
        setDocStatus(saved?.status ?? docStatus)
        setFiles([])
        setExisting(saved?.attachments ?? [])
        setRemoveIds([])
      } else if (routeId) {
        navigate(afterEditUrl)
      } else {
        // submitted: start a fresh form for the next document
        form.resetFields()
        setItems([])
        setFiles([])
        setDocId(null)
        setDocNo('')
        setDocStatus('')
        setTab('general')
      }
    } catch (err: any) {
      message.error(err?.response?.data?.error || err?.response?.data?.message || err?.message || 'บันทึกไม่สำเร็จ')
    } finally {
      setSaving(false)
    }
  }

  const generalTab = (
    <Card style={cardStyle}>
      <Row gutter={16}>
        <Col xs={24} md={8}>
          <Form.Item name="project_code" label="โครงการ" rules={[{ required: true, message: 'กรุณาเลือกโครงการ' }]}>
            <Select showSearch allowClear loading={projectsLoading} options={projects} placeholder="เลือกโครงการ"
              optionFilterProp="label" onChange={() => form.setFieldValue('job_code', undefined)} />
          </Form.Item>
        </Col>
        <Col xs={24} md={8}>
          <Form.Item name="job_code" label="ประเภทงาน (Job)" rules={[{ required: true, message: 'กรุณาเลือกประเภทงาน' }]}>
            <Select allowClear disabled={!watchedProject} placeholder="เลือกประเภทงาน" options={jobOptions} />
          </Form.Item>
        </Col>
        <Col xs={24} md={8}>
          <Form.Item name="job_ref" label="Job">
            <Input placeholder="ระบุ Job" maxLength={100} />
          </Form.Item>
        </Col>
        <Col xs={24} md={8}>
          <Form.Item name="delivery_place" label="ผู้ขอผลิตชิ้นงาน">
            <Input placeholder="ระบุชื่อ" maxLength={255} />
          </Form.Item>
        </Col>
        <Col xs={24} md={8}>
          <Form.Item name="received_drawing_date" label="วันที่ได้รับแบบ">
            <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" />
          </Form.Item>
        </Col>
        <Col xs={24} md={8}>
          <Form.Item name="need_date" label="วันที่ต้องการวัตถุดิบ">
            <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" />
          </Form.Item>
        </Col>
        <Col xs={24} md={8}>
          <Form.Item name="site_delivery_date" label="วันที่ต้องส่งชิ้นงาน" rules={[{ required: true, message: 'กรุณาเลือกวันที่ต้องส่งชิ้นงาน' }]}>
            <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" disabledDate={(d) => d.isBefore(dayjs(), 'day')} />
          </Form.Item>
        </Col>
        <Col xs={24} md={8}>
          {/* requester = the logged-in user, filled automatically and not editable (the server stamps it) */}
          <Form.Item label="ผู้จัดทำ MEMO PD">
            <Input disabled value={printMeta.preparedBy || requesterName} />
          </Form.Item>
        </Col>
        <Col xs={24} md={8}>
          <Form.Item name="approver_id" label="ผู้อนุมัติ MEMO PD" rules={[{ required: true, message: 'กรุณาเลือกผู้อนุมัติ' }]}>
            <Select allowClear showSearch optionFilterProp="label" options={approvers} placeholder="เลือกผู้อนุมัติ" />
          </Form.Item>
        </Col>
      </Row>
      <Form.Item name="remark" label={<span>หมายเหตุ <span style={{ color: '#9ca3af' }}>({remark.length}/{MAX_REMARK})</span></span>}>
        <Input.TextArea rows={3} maxLength={MAX_REMARK} placeholder="- งานควรเป็นไปตามแบบ" />
      </Form.Item>
    </Card>
  )

  // Attachment card: same look and rules as the Memo create page (dashed drop zone, chips, 10MB per file, same file types)
  const attachCard = (
    <Card title={<span style={{ fontWeight: 600, color: '#0f2d5e' }}>แนบไฟล์</span>} style={{ ...cardStyle, marginTop: 16 }}>
      {!viewOnly && <input
        ref={fileInputRef} type="file" multiple accept={ACCEPTED_FILE_TYPES} style={{ display: 'none' }}
        onChange={(e) => { addFiles(e.target.files); (e.target as HTMLInputElement).value = '' }}
      />}
      {!viewOnly && <div
        onClick={() => fileInputRef.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setIsDragging(true) }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => { e.preventDefault(); setIsDragging(false); addFiles(e.dataTransfer.files) }}
        style={{
          border: `1.5px dashed ${isDragging ? '#2563eb' : '#bfdbfe'}`, borderRadius: 10, padding: '20px 24px', cursor: 'pointer',
          background: isDragging ? '#eff6ff' : '#f8faff', transition: 'all 0.15s', display: 'flex', alignItems: 'center', gap: 12,
        }}
      >
        <UploadOutlined style={{ fontSize: 22, color: '#2563eb' }} />
        <div>
          <div style={{ fontSize: 14, color: '#1e40af', fontWeight: 500 }}>คลิกเพื่อเลือกไฟล์ หรือลากไฟล์มาวางที่นี่</div>
          <div style={{ fontSize: 12, color: '#6b7280', marginTop: 2 }}>
            รองรับไฟล์รูปภาพ (JPG, PNG, GIF), Excel, CSV และ PDF — สูงสุด 10MB ต่อไฟล์
          </div>
        </div>
      </div>}
      {existing.length > 0 && (
        <div style={{ marginTop: viewOnly ? 0 : 14, display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {existing.map((f) => (
            <div key={f.id} style={{
              display: 'inline-flex', alignItems: 'center', gap: 8, background: '#f8faff', border: '0.5px solid #bfdbfe',
              borderRadius: 8, padding: '6px 10px', fontSize: 13, color: '#1e40af', maxWidth: 280,
            }}>
              {getFileIcon(f.file_name)}
              <a href={f.file_path} target="_blank" rel="noreferrer" title={f.file_name}
                style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 160 }}>{f.file_name}</a>
              {f.file_size != null && <span style={{ fontSize: 11, color: '#6b7280', flexShrink: 0 }}>({formatSize(f.file_size)})</span>}
              {!viewOnly && (
                <CloseCircleFilled
                  onClick={() => { setRemoveIds((p) => [...p, f.id]); setExisting((p) => p.filter((x) => x.id !== f.id)) }}
                  style={{ fontSize: 14, color: '#93c5fd', cursor: 'pointer', flexShrink: 0 }}
                />
              )}
            </div>
          ))}
        </div>
      )}
      {viewOnly && existing.length === 0 && <span style={{ color: '#9ca3af' }}>ไม่มีไฟล์แนบ</span>}
      {files.length > 0 && (
        <>
          <div style={{ marginTop: 14, display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {files.map((f) => (
              <div key={f.uid} style={{
                display: 'inline-flex', alignItems: 'center', gap: 8, background: '#f8faff', border: '0.5px solid #bfdbfe',
                borderRadius: 8, padding: '6px 10px', fontSize: 13, color: '#1e40af', maxWidth: 280,
              }}>
                {getFileIcon(f.name)}
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 160 }} title={f.name}>{f.name}</span>
                <span style={{ fontSize: 11, color: '#6b7280', flexShrink: 0 }}>({formatSize(f.size)})</span>
                <CloseCircleFilled
                  onClick={(e) => { e.stopPropagation(); setFiles((prev) => prev.filter((x) => x.uid !== f.uid)) }}
                  style={{ fontSize: 14, color: '#93c5fd', cursor: 'pointer', flexShrink: 0 }}
                />
              </div>
            ))}
          </div>
          <div style={{ marginTop: 8, fontSize: 12, color: '#6b7280' }}>{files.length} ไฟล์ที่แนบ</div>
        </>
      )}
    </Card>
  )

  // Print: the same document as the normal Memo (MemoPrint), filled from the current form + items so it matches what is on
  // screen (a saved document is needed for the number). Memo PD has no สถานที่ส่งของ / หน่วยงาน, so those stay blank.
  const handlePrint = () => {
    const v = form.getFieldsValue()
    const fmtDate = (d?: Dayjs | null) => (d ? d.format('DD/MM/YYYY') : '')
    const prow = projectRows.find((r) => r.project_code === v.project_code)
    const projectName = v.project_code ? (prow?.project_name ? `${v.project_code} — ${prow.project_name}` : v.project_code) : ''
    const jobCode: string | undefined = v.job_code
    const approved = !!printMeta.approvedAt
    const approverName = approved ? printMeta.approverName || approvers.find((a) => a.value === v.approver_id)?.label || '' : ''
    setPrintData({
      memoNo: docNo,
      department: '',
      projectName,
      jobLabel: jobCode ? (jobNames[jobCode] ? `${jobCode} — ${jobNames[jobCode]}` : jobCode) : '',
      requestedBy: v.delivery_place || printMeta.preparedById || currentUser?.username || '', // delivery_place holds ผู้ขอผลิตชิ้นงาน
      note: v.remark ?? '',
      siteDeliveryDate: fmtDate(v.site_delivery_date),
      deliveryLocation: '',
      createdAt: printMeta.createdAt || dayjs().format('DD/MM/YYYY'),
      approverName: approved ? printMeta.approverId || approverName : '',
      approvalSignature: approved ? { fullName: approverName, signatureDataUrl: '', approvedAt: printMeta.approvedAt } : null,
      status: docStatus || 'DRAFT',
      items: items.map((r, i) => ({ no: String(i + 1), desc: r.mat_name, qty: r.qty, unit: r.unit })),
    })
  }
  // second print "สำหรับตรวจสอบ" (A4 landscape): adds the Net Bom / department / IC columns. Allowed only once block 3 is
  // SAVED for every Metal row (Qty ที่เบิกใช้ + Scrap Qty; the note is optional; Support Fitting has no block 3).
  const icComplete = docStatus === 'APPROVED'
    && savedItems.filter((r) => r.item_type !== 'SUPPORT_FITTING').every((r) => r.used_qty != null && r.scrap_qty != null)
  const handleCheckPrint = (sheet?: 'PD') => {
    const v = form.getFieldsValue()
    const fmtDate = (d?: Dayjs | null) => (d ? d.format('DD/MM/YYYY') : '')
    const num = (n?: number | null, min = 0) => (n == null ? '' : n.toLocaleString('th-TH', { minimumFractionDigits: min, maximumFractionDigits: 4 }))
    const prow = projectRows.find((r) => r.project_code === v.project_code)
    const jobCode: string | undefined = v.job_code
    const approved = !!printMeta.approvedAt
    // "รวม" of one column over the Metal rows, kept per unit: "55 kg." or "28 kg. + 6 m."
    const sumByUnit = (pick: (r: PDItem) => [number | null | undefined, string | null | undefined]) => {
      const m = new Map<string, number>()
      savedItems.filter((r) => r.item_type !== 'SUPPORT_FITTING').forEach((r) => {
        const [n, u] = pick(r)
        if (n != null) m.set(u ?? '', (m.get(u ?? '') ?? 0) + n)
      })
      return [...m].map(([u, n]) => `${num(n)}${u ? ` ${u}.` : ''}`).join(' + ')
    }
    setCheckPrintData({
      totals: sheet === 'PD' ? undefined : {
        fullWeight: sumByUnit((r) => [r.full_weight, r.full_weight_unit ?? r.net_bom_unit]),
        netBom: sumByUnit((r) => [r.net_bom, r.net_bom_unit]),
        scrapPlan: sumByUnit((r) => [r.scrap_qty_plan, r.scrap_qty_plan_unit ?? r.full_weight_unit ?? r.net_bom_unit]),
        scrapActual: sumByUnit((r) => [r.scrap_qty, r.scrap_qty_unit ?? r.net_bom_unit]),
      },
      sheet,
      jobRef: v.job_ref ?? '',
      memoNo: docNo,
      projectName: v.project_code ? (prow?.project_name ? `${v.project_code} — ${prow.project_name}` : v.project_code) : '',
      jobLabel: jobCode ? (jobNames[jobCode] ? `${jobCode} — ${jobNames[jobCode]}` : jobCode) : '',
      needDate: fmtDate(v.need_date),
      siteDeliveryDate: fmtDate(v.site_delivery_date),
      note: v.remark ?? '',
      requesterName: v.delivery_place ?? '', // delivery_place holds ผู้ขอผลิตชิ้นงาน
      preparedBy: printMeta.preparedBy || requesterName,
      preparedById: printMeta.preparedById || currentUser?.username || '',
      approverName: approved ? printMeta.approverName || approvers.find((a) => a.value === v.approver_id)?.label || '' : '',
      approverId: approved ? printMeta.approverId : '',
      createdAt: printMeta.createdAt || dayjs().format('DD/MM/YYYY'),
      approvedAt: printMeta.approvedAt,
      status: docStatus || 'DRAFT',
      items: savedItems.map((r, i) => {
        const metal = r.item_type !== 'SUPPORT_FITTING'
        // number + unit in one cell, e.g. "28.03 kg."
        const withUnit = (n?: number | null, u?: string | null) => (metal && n != null ? `${num(n)}${u ? ` ${u}.` : ''}` : '')
        return {
          no: i + 1,
          desc: r.mat_name,
          qty: num(r.qty),
          unit: r.unit,
          fullWeight: withUnit(r.full_weight, r.full_weight_unit ?? r.net_bom_unit),
          netBom: withUnit(r.net_bom, r.net_bom_unit),
          scrapPlan: withUnit(r.scrap_qty_plan, r.scrap_qty_plan_unit ?? r.full_weight_unit ?? r.net_bom_unit),
          dept: WORK_GROUPS.find((g) => g.value === r.dept_code)?.label ?? '',
          scrapPct: metal ? `${calcScrapPct(r).toFixed(2)}%` : '',
          scrapQty: withUnit(r.scrap_qty, r.scrap_qty_unit ?? r.net_bom_unit),
        }
      }),
    })
  }
  // one "พิมพ์" button on the tab row (right); the sheet is picked in a popup
  const printButton = docId ? <Button icon={<PrinterOutlined />} onClick={() => setPrintPickOpen(true)}>พิมพ์</Button> : null
  const pickPrint = (print: () => void) => { setPrintPickOpen(false); print() }
  // Action bar lives on tab 2 only (same look/size/labels as the Memo create page: white bar, default-size buttons).
  const actionBar = (
    <div style={{
      display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 12, marginTop: 24, padding: '16px 24px',
      background: '#fff', borderRadius: 12, boxShadow: '0 2px 12px rgba(15,45,94,0.08)', border: 'none',
    }}>
      <Space>
        <Button icon={<CloseOutlined />} onClick={() => (routeId ? navigate(afterEditUrl) : navigate(-1))}>ยกเลิก</Button>
        {/* once it has left DRAFT (pending / rejected) there is no draft to save: only the normal save, status is kept */}
        {(!docStatus || docStatus === 'DRAFT') && (
          <Button icon={<SaveOutlined />} loading={saving} onClick={() => handleSave('draft')}>บันทึกร่าง</Button>
        )}
        <Button
          type="primary" icon={<SendOutlined />} loading={saving} onClick={() => handleSave('submit')}
          style={{ background: 'linear-gradient(135deg, #2563eb, #1d4ed8)', border: 'none', boxShadow: '0 4px 16px rgba(37,99,235,0.4)' }}
        >
          บันทึก
        </Button>
      </Space>
    </div>
  )
  // approver (page 3.2): picks แผนกที่รับผิดชอบ per Metal row in the items tab, then approves / rejects
  const showDecision = forApproval && canApprove && docStatus === 'PENDING_APPROVAL'
  const decide = async (kind: 'approve' | 'reject') => {
    if (kind === 'approve') {
      const missing = items.filter((r) => r.item_type !== 'SUPPORT_FITTING' && !r.dept_code).length
      if (missing > 0) {
        setTab('items')
        message.warning(`กรุณาเลือกแผนกที่รับผิดชอบให้ครบทุกรายการ Metal (ยังขาด ${missing} รายการ)`)
        return
      }
    } else if (!rejectText.trim()) {
      message.warning('กรุณาระบุเหตุผลที่ไม่อนุมัติ')
      return
    }
    setSaving(true)
    try {
      const res = kind === 'approve'
        ? await axios.put(`${BASE_URL}/memo-pd/${routeId}/approve`, {
            items: items.filter((r) => r.id && r.item_type !== 'SUPPORT_FITTING').map((r) => ({ id: r.id, dept_code: r.dept_code })),
          }, { headers })
        : await axios.put(`${BASE_URL}/memo-pd/${routeId}/reject`, { reason: rejectText.trim() }, { headers })
      message.success(res.data?.message ?? 'บันทึกเรียบร้อย')
      navigate(backUrl)
    } catch (err: any) {
      message.error(err?.response?.data?.error || err?.response?.data?.message || err?.message || 'ดำเนินการไม่สำเร็จ')
    } finally {
      setSaving(false)
    }
  }
  const saveIc = async () => {
    setSaving(true)
    try {
      const res = await axios.put(`${BASE_URL}/memo-pd/${routeId}/ic-record`, {
        items: items.filter((r) => r.id && r.item_type !== 'SUPPORT_FITTING').map((r) => ({
          id: r.id, used_qty: r.used_qty ?? null, scrap_qty: r.scrap_qty ?? null, scrap_note: r.scrap_note ?? null,
          used_qty_unit: r.used_qty_unit ?? r.net_bom_unit ?? null, scrap_qty_unit: r.scrap_qty_unit ?? r.net_bom_unit ?? null,
          scrap_actual_unit: r.scrap_actual_unit ?? r.net_bom_unit ?? null,
        })),
      }, { headers })
      const saved = items.map((r) => ({ ...r, used_qty_unit: r.used_qty_unit ?? r.net_bom_unit, scrap_qty_unit: r.scrap_qty_unit ?? r.net_bom_unit }))
      setItems(saved)
      setSavedItems(saved)
      setCanFillIc(!!res.data?.data?.can_fill_ic) // false once every Metal row is filled: block 3 locks
      message.success(res.data?.message ?? 'บันทึกเรียบร้อย')
    } catch (err: any) {
      message.error(err?.response?.data?.error || err?.response?.data?.message || err?.message || 'บันทึกไม่สำเร็จ')
    } finally {
      setSaving(false)
    }
  }
  const viewBar = (
    <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 24, padding: '16px 24px', background: '#fff', borderRadius: 12, boxShadow: '0 2px 12px rgba(15,45,94,0.08)' }}>
      <Space>
        <Button icon={<CloseOutlined />} onClick={() => navigate(backUrl)}>ปิด</Button>
        {canEditDoc && (
          <Button icon={<EditOutlined />} onClick={() => navigate(`/memo-pd/${routeId}/edit${forApproval ? '?for_approval=true' : ''}`)}>แก้ไข</Button>
        )}
        {canFillIc && (
          <Button type="primary" icon={<SaveOutlined />} loading={saving} onClick={saveIc}>บันทึกข้อมูลการเบิกใช้</Button>
        )}
        {showDecision && <Button danger loading={saving} onClick={() => { setRejectText(''); setRejectOpen(true) }}>ไม่อนุมัติ</Button>}
        {showDecision && (
          <Button type="primary" icon={<CheckOutlined />} loading={saving} onClick={() => decide('approve')}
            style={{ background: '#16a34a', borderColor: '#16a34a' }}>อนุมัติ</Button>
        )}
      </Space>
    </div>
  )
  // the items tab keeps its own buttons usable in view mode (rows can still be opened), so it ignores the form-level disable
  const itemsTab = (
    <ConfigProvider componentDisabled={false}>
      <MemoPDItemsTab items={items} onChange={setItems} readOnly={viewOnly} deptEditable={showDecision} icEditable={canFillIc} />{viewOnly ? viewBar : actionBar}
    </ConfigProvider>
  )

  return (
    <div>
      <PageHeader title={viewOnly ? `${forApproval ? '3.2' : '2.2'} ใบบันทึกขอซื้อ MEMO (PD) ${docNo}` : docNo ? `1.2 สร้างใบบันทึกขอซื้อ MEMO (PD) ${docNo}` : '1.2 สร้างใบบันทึกขอซื้อ MEMO (PD)'} />
      {docStatus === 'PENDING_APPROVAL' && viewOnly && (
        <Alert type="info" showIcon style={{ marginBottom: 12 }} message="เอกสารนี้รออนุมัติ" />
      )}
      {canFillIc && (
        <Alert type="warning" showIcon style={{ marginBottom: 12 }} message={'กรุณากรอก Qty ที่เบิกใช้ / Scrap Qty ในแท็บ "รายละเอียดสินค้า" ของรายการที่รับของแล้ว แล้วกด "บันทึกข้อมูลการเบิกใช้" (รายการที่ยังไม่รับของจะขึ้น "รอรับของ")'} />
      )}
      {docStatus === 'REJECTED' && (
        <Alert type="error" showIcon style={{ marginBottom: 12 }} message="เอกสารนี้ไม่ได้รับการอนุมัติ" description={rejectReason ? `เหตุผล: ${rejectReason}` : undefined} />
      )}
      <Form form={form} layout="vertical" disabled={viewOnly || loading}>
        <PanelTabs activeKey={tab} onChange={setTab}
          // usable in view mode too, so it ignores the form-level disable
          tabBarExtraContent={printButton ? { right: <ConfigProvider componentDisabled={false}><div style={{ paddingBottom: 6, marginRight: 36 }}>{printButton}</div></ConfigProvider> } : undefined}
          items={[
          { key: 'general', label: 'ข้อมูลทั่วไป', children: <>{generalTab}{attachCard}</>, forceRender: true },
          { key: 'items', label: 'รายละเอียดสินค้า', children: itemsTab, forceRender: true },
        ]} />
      </Form>
      {printData && <MemoPrint data={printData} onReady={() => { window.print(); setPrintData(null) }} />}
      {checkPrintData && <MemoPDCheckPrint data={checkPrintData} onReady={() => { window.print(); setCheckPrintData(null) }} />}
      <Modal open={printPickOpen} title="เลือกใบที่ต้องการพิมพ์" footer={null} width={420} onCancel={() => setPrintPickOpen(false)}>
        <Space direction="vertical" size={12} style={{ width: '100%', marginTop: 8 }}>
          <Button block size="large" icon={<PrinterOutlined />} onClick={() => pickPrint(handlePrint)}>ใบ Memo PD (สำหรับ Supply Chain)</Button>
          <Button block size="large" icon={<PrinterOutlined />} disabled={docStatus !== 'APPROVED'} onClick={() => pickPrint(() => handleCheckPrint('PD'))}>ใบรายการผลิต (Step 2)</Button>
          {docStatus !== 'APPROVED' && <span style={{ fontSize: 12, color: '#6b7280' }}>Step 2 พิมพ์ได้เมื่อใบนี้อนุมัติแล้ว</span>}
          <Button block size="large" icon={<PrinterOutlined />} disabled={!icComplete} onClick={() => pickPrint(() => handleCheckPrint())}>ใบสำหรับตรวจสอบ (Final Step)</Button>
          {!icComplete && <span style={{ fontSize: 12, color: '#6b7280' }}>ใบสำหรับตรวจสอบพิมพ์ได้เมื่อบันทึกส่วนที่ 3 (IC) ครบแล้ว</span>}
        </Space>
      </Modal>
      <Modal open={rejectOpen} title="ไม่อนุมัติใบบันทึก Memo PD" okText="ยืนยันไม่อนุมัติ" cancelText="ยกเลิก" okButtonProps={{ danger: true }}
        confirmLoading={saving} onCancel={() => setRejectOpen(false)} onOk={() => decide('reject')}>
        <Input.TextArea rows={4} maxLength={500} showCount value={rejectText} onChange={(e) => setRejectText(e.target.value)} placeholder="ระบุเหตุผลที่ไม่อนุมัติ (จำเป็น)" />
      </Modal>
    </div>
  )
}

export default MemoPDCreatePage
