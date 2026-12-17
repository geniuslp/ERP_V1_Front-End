import React, { useEffect, useState, useRef } from 'react'
import { useProjectOptions } from '@/hooks/useProjectOptions'
import { useNavigate, useParams } from 'react-router-dom'
import {
  Card, Form, Input, Row, Col, Button, Table, InputNumber, Space, message, Alert, Select, DatePicker,
} from 'antd'
import dayjs from 'dayjs'
import {
  PlusOutlined, DeleteOutlined, SaveOutlined, SendOutlined, CloseOutlined,
  UploadOutlined, FileOutlined, FileImageOutlined, FileExcelOutlined,
  FilePdfOutlined, CloseCircleFilled, PrinterOutlined,
} from '@ant-design/icons'
import axios from 'axios'
import { formatApproverOption } from '@/utils/formatApproverOption'
import PageHeader from '@/components/common/PageHeader'
import ConfirmDeleteButton from '@/components/common/ConfirmDeleteButton'
import PermissionButton from '@/components/common/PermissionButton'
import { ROUTES } from '@/config/routes'
import { useAppSelector } from '@/store'
import MemoPrint, { type MemoData } from './MemoPrint'

const MENU_CODE = 'MENU_MEMO_CREATE'

const BASE_URL = (import.meta as any).env?.VITE_API_URL

const LOCKED_STATUSES = ['APPROVED', 'CANCELLED']

// memo.department is a plain varchar(100) with no backing lookup table — the
// short code is stored (matching the code/name display pattern used elsewhere
// in this codebase, e.g. job_code), not the full Thai label.
const DEPARTMENT_OPTIONS = [
  { value: 'HO', label: 'HO — สำนักงานใหญ่ (บางแค)' },
  { value: 'FAC-S', label: 'FAC-S — ศาลายา' },
  { value: 'FAC-P', label: 'FAC-P — ปราจีนบุรี' },
  { value: 'FAC-B', label: 'FAC-B — บางบ่อ' },
]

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

interface EditableItem {
  key: string
  // memo_line id from GET /memo/:id — present only on lines that already exist
  // in the DB; new rows never have one (backend syncs lines in place by id).
  id?: number
  description: string
  unit: string
  quantity: number
  remark?: string
}

const emptyItem = (): EditableItem => ({
  key: `item-${Date.now()}-${Math.random()}`,
  description: '',
  unit: '',
  quantity: 1,
  remark: '',
})

interface AttachedFile {
  uid: string
  name: string
  size: number
  file: File | null
  type: string
  isExisting?: boolean
  filePath?: string
}

const ACCEPTED_FILE_TYPES = '.jpg,.jpeg,.png,.gif,.webp,.xlsx,.xls,.csv,.pdf'
const MAX_FILE_SIZE = 10 * 1024 * 1024 // 10MB
const ALLOWED_FILE_EXTS = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'xlsx', 'xls', 'csv', 'pdf']

const getFileIcon = (fileName: string) => {
  const ext = fileName.split('.').pop()?.toLowerCase() ?? ''
  if (['jpg', 'jpeg', 'png', 'gif', 'webp'].includes(ext)) return <FileImageOutlined style={{ color: '#2563eb' }} />
  if (['xlsx', 'xls', 'csv'].includes(ext)) return <FileExcelOutlined style={{ color: '#16a34a' }} />
  if (ext === 'pdf') return <FilePdfOutlined style={{ color: '#dc2626' }} />
  return <FileOutlined style={{ color: '#64748b' }} />
}

const MemoCreateEditPage: React.FC = () => {
  const navigate = useNavigate()
  const { id } = useParams<{ id: string }>()
  const isEdit = Boolean(id)
  const [form] = Form.useForm()
  const accessToken = useAppSelector((s) => s.auth.tokens?.accessToken)
  const currentUser = useAppSelector((s) => s.auth.user)
  const [items, setItems] = useState<EditableItem[]>([emptyItem()])
  const [loading, setLoading] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [canEdit, setCanEdit] = useState(true)
  const [memoStatus, setMemoStatus] = useState('')
  // GET /master/job-types -> job_code -> job_name (labels only; options come from the project's job_codes).
  const [jobNames, setJobNames] = useState<Record<string, string>>({})
  const watchedProject: string | undefined = Form.useWatch('project_code', form)
  // Project dropdown: GET /master/projects/options (all ACTIVE projects); the memo's own project is merged in when it is CLOSED/INACTIVE.
  const { options: projects, projects: projectRows, loading: projectsLoading } = useProjectOptions({ scope: 'related' }, watchedProject)
  const [approvers, setApprovers] = useState<{ value: number; label: string; dept?: string; username?: string; name?: string }[]>([])
  const [approversLoading, setApproversLoading] = useState(false)
  const [requesters, setRequesters] = useState<{ value: number; label: string; dept?: string; username?: string; name?: string }[]>([])
  const [requestersLoading, setRequestersLoading] = useState(false)
  // The saved requester of the document being edited (may not be in the role-filtered list below).
  const [savedRequester, setSavedRequester] = useState<{ value: number; label: string } | null>(null)
  const [attachedFiles, setAttachedFiles] = useState<AttachedFile[]>([])
  const [isDragging, setIsDragging] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  // Printing is manual-only (the "พิมพ์" button below) — no auto-print on
  // save. Same off-screen-portal mechanism as POCreatePage.tsx, just never
  // triggered automatically from handleSave.
  const [printData, setPrintData] = useState<MemoData | null>(null)

  const buildAndShowPrint = async (memoId: string | number) => {
    try {
      const res = await axios.get(`${BASE_URL}/memo/${memoId}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      })
      const raw = res.data?.data ?? res.data
      const lines = raw.lines ?? raw.items ?? []
      const projectRow = projectRows.find((p) => p.project_code === raw.project_code)
      const projectLabel = projectRow ? `${projectRow.project_code} — ${projectRow.project_name}` : (raw.project_code ?? '')
      const departmentLabel = DEPARTMENT_OPTIONS.find((d) => d.value === raw.department)?.label ?? raw.department ?? ''
      const jobLabel = raw.job_code ? (jobNames[raw.job_code] ? `${raw.job_code} — ${jobNames[raw.job_code]}` : raw.job_code) : ''
      setPrintData({
        memoNo: raw.memo_no ?? '',
        department: departmentLabel,
        projectName: projectLabel,
        jobLabel,
        requestedBy: raw.requested_by_name ?? '',
        note: raw.note ?? '',
        siteDeliveryDate: raw.site_delivery_date ? dayjs(raw.site_delivery_date).format('DD/MM/YYYY') : '',
        deliveryLocation: raw.delivery_location ?? '',
        createdAt: raw.created_at ? dayjs(raw.created_at).format('DD/MM/YYYY') : '',
        approverName: raw.approver_name ?? '',
        status: raw.status,
        items: lines.map((l: any) => ({
          no: String(l.line_no ?? ''),
          desc: l.description ?? '',
          qty: l.quantity ?? 0,
          unit: l.unit ?? '',
          remark: l.remark ?? '',
        })),
      })
    } catch (err: any) {
      message.error(err?.response?.data?.message || err?.message || 'โหลดข้อมูลสำหรับพิมพ์ไม่สำเร็จ')
    }
  }

  // Manual "พิมพ์" button — prints the already-saved Memo on demand, no
  // save required first — the only way print triggers on this page now.
  const handleManualPrint = () => {
    if (!isEdit || !id) {
      message.warning('กรุณาบันทึกร่างก่อนพิมพ์')
      return
    }
    buildAndShowPrint(id)
  }


  useEffect(() => {
    axios.get(`${BASE_URL}/master/job-types`, { headers: { Authorization: `Bearer ${accessToken}` } })
      .then((res) => {
        const body = res.data?.data ?? res.data
        const list: { job_code: string; job_name: string }[] = Array.isArray(body) ? body : []
        setJobNames(Object.fromEntries(list.map((j) => [j.job_code, j.job_name])))
      })
      .catch(() => { /* options fall back to the bare job code */ })
  }, [])

  useEffect(() => {
    const fetchApprovers = async () => {
      setApproversLoading(true)
      try {
        const res = await axios.get(`${BASE_URL}/master/eligible-approvers`, {
          headers: { Authorization: `Bearer ${accessToken}` },
          params: { doc_type: 'MEMO' },
        })
        const raw = Array.isArray(res.data)
          ? res.data
          : res.data?.data?.data ?? res.data?.data ?? []
        const list = Array.isArray(raw) ? raw : []
        // Endpoint is expected to already return { value, label, dept } — pass
        // through as-is, with a fallback in case a raw user shape slips through
        // (e.g. { id, full_name, department }) until the real response is confirmed.
        setApprovers(list.map((u: any) => ({
          value: u.value ?? Number(u.id),
          label: formatApproverOption(u.username, u.value ?? u.id),
          dept: u.dept ?? u.department,
          username: u.username,
          name: u.full_name ?? u.label ?? u.fullName,
        })))
      } catch (err: any) {
        message.error(err?.response?.data?.message || err?.message || 'Failed to load approvers')
      } finally {
        setApproversLoading(false)
      }
    }
    fetchApprovers()
  }, [])

  useEffect(() => {
    const fetchRequesters = async () => {
      setRequestersLoading(true)
      try {
        const res = await axios.get(`${BASE_URL}/users/allUser`, {
          headers: { Authorization: `Bearer ${accessToken}` },
          params: { role: 'requester' },
        })
        const raw = Array.isArray(res.data)
          ? res.data
          : res.data?.data?.data ?? res.data?.data ?? []
        const list = Array.isArray(raw) ? raw : []
        setRequesters(list.map((u: any) => ({
          value: Number(u.id),
          label: formatApproverOption(u.username, u.id),
          username: u.username,
          name: u.full_name ?? u.fullName,
          dept: u.department,
        })))
      } catch (err: any) {
        message.error(err?.response?.data?.message || err?.message || 'Failed to load requesters')
      } finally {
        setRequestersLoading(false)
      }
    }
    fetchRequesters()
  }, [])

  useEffect(() => {
    if (!isEdit && currentUser?.id) {
      form.setFieldValue('requested_by', Number(currentUser.id))
    }
  }, [isEdit, currentUser])

  // silent=true skips the card loading spinner — used to re-sync state after
  // a save-draft without disrupting the form the user is still looking at.
  const fetchMemo = async (silent = false) => {
    if (!silent) setLoading(true)
    try {
      const res = await axios.get(`${BASE_URL}/memo/${id}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      })
      const memo = res.data?.data ?? res.data

      const status = memo.status ?? ''
      setMemoStatus(status)
      if (LOCKED_STATUSES.includes(status.toUpperCase())) {
        message.warning('Memo นี้ไม่สามารถแก้ไขได้ในสถานะปัจจุบัน')
        navigate(ROUTES.MEMO.DETAIL.replace(':id', String(id)), { replace: true })
        return
      }
      setCanEdit(true)

      const siteDeliveryDate = memo.site_delivery_date ?? memo.siteDeliveryDate
      setSavedRequester({
        value: Number(memo.requested_by ?? memo.requestedBy),
        label: memo.requested_by_username || memo.requested_by_name || String(memo.requested_by ?? memo.requestedBy ?? ''),
      })
      form.setFieldsValue({
        requested_by: memo.requested_by ?? memo.requestedBy,
        project_code: memo.project_code ?? memo.projectCode,
        job_code:     memo.job_code ?? memo.jobCode ?? undefined,
        approver_id:  memo.approver_id ?? memo.approverId,
        department:   memo.department,
        delivery_location: memo.delivery_location ?? memo.deliveryLocation,
        site_delivery_date: siteDeliveryDate ? dayjs(siteDeliveryDate) : undefined,
        note:         memo.note,
      })

      const lines = memo.lines ?? memo.items ?? []
      setItems(
        lines.map((it: any) => ({
          key:         String(it.id ?? `${Date.now()}-${Math.random()}`),
          id:          typeof it.id === 'number' ? it.id : undefined,
          description: it.description ?? '',
          unit:        it.unit        ?? '',
          quantity:    it.quantity    ?? 1,
          remark:      it.remark      ?? '',
        }))
      )

      // Load existing attachments (edit mode)
      const existingFiles = memo.attachments ?? []
      setAttachedFiles(
        existingFiles.map((f: any) => ({
          uid: String(f.id ?? `${Date.now()}-${Math.random()}`),
          name: f.file_name ?? f.fileName ?? 'file',
          size: f.file_size ?? f.fileSize ?? 0,
          file: null,
          type: (f.file_name ?? '').split('.').pop()?.toLowerCase() ?? '',
          isExisting: true,
          filePath: f.file_path ?? f.filePath,
        }))
      )
    } catch (err: any) {
      message.error(
        err?.response?.data?.message ||
        err?.response?.data?.error ||
        err?.message ||
        'โหลดข้อมูลใบบันทึกขอซื้อ (Memo) ไม่สำเร็จ'
      )
    } finally {
      if (!silent) setLoading(false)
    }
  }

  useEffect(() => {
    if (!isEdit) return
    fetchMemo()
  }, [id])

  const updateItem = (key: string, field: keyof EditableItem, value: any) => {
    setItems((prev) => prev.map((it) => (it.key === key ? { ...it, [field]: value } : it)))
  }

  const addItem = () => setItems((prev) => [...prev, emptyItem()])
  const removeItem = (key: string) => setItems((prev) => prev.filter((it) => it.key !== key))

  const validateItems = () => {
    const invalid = items.some((it) => !it.description.trim() || !it.unit.trim())
    if (invalid) {
      message.warning('กรุณากรอกรายการและหน่วยให้ครบทุกแถว')
      return false
    }
    return true
  }

  const addFiles = (files: FileList | null) => {
    if (!files) return
    const next: AttachedFile[] = []
    const rejected: string[] = []

    Array.from(files).forEach((f) => {
      const ext = f.name.split('.').pop()?.toLowerCase() ?? ''
      if (!ALLOWED_FILE_EXTS.includes(ext)) {
        rejected.push(`${f.name} (ไม่รองรับไฟล์ประเภทนี้)`)
        return
      }
      if (f.size > MAX_FILE_SIZE) {
        rejected.push(`${f.name} (ไฟล์ใหญ่เกิน 10MB)`)
        return
      }
      next.push({
        uid: `${Date.now()}-${Math.random()}`,
        name: f.name,
        size: f.size,
        file: f,
        type: ext,
      })
    })

    if (rejected.length > 0) {
      message.warning(`ไม่สามารถแนบไฟล์: ${rejected.join(', ')}`)
    }
    setAttachedFiles((prev) => [...prev, ...next])
  }

  const removeFile = (uid: string) => {
    setAttachedFiles((prev) => prev.filter((f) => f.uid !== uid))
  }

  const formatSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  }

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault()
    setIsDragging(true)
  }
  const handleDragLeave = () => setIsDragging(false)
  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault()
    setIsDragging(false)
    addFiles(e.dataTransfer.files)
  }

  const handleSave = async (status?: 'DRAFT' | 'PENDING_APPROVAL') => {
    if (isEdit && !canEdit) {
      message.warning('ไม่สามารถแก้ไขใบบันทึกขอซื้อ (Memo) นี้ได้')
      return
    }

    let values
    try {
      values = await form.validateFields()
    } catch {
      return
    }
    if (!validateItems()) return

    setSubmitting(true)
    try {
      // 1. Upload new files (skip existing ones already on server)
      const uploadedAttachments: { file_path: string; file_name: string; file_size: number; file_type: string }[] = []
      const existingAttachments: { file_path: string; file_name: string; file_size: number; file_type: string }[] = []

      for (const f of attachedFiles) {
        if (f.isExisting) {
          existingAttachments.push({
            file_path: f.filePath ?? '',
            file_name: f.name,
            file_size: f.size,
            file_type: f.type,
          })
          continue
        }
        const formData = new FormData()
        formData.append('file', f.file as File)
        const uploadRes = await axios.post(`${BASE_URL}/upload/memo`, formData, {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'multipart/form-data',
          },
        })
        const d = uploadRes.data?.data ?? uploadRes.data
        uploadedAttachments.push({
          file_path: d.file_path,
          file_name: d.file_name,
          file_size: d.file_size,
          file_type: d.file_type,
        })
      }

      const payload: any = {
        requested_by: values.requested_by,
        project_code: values.project_code ?? undefined,
        job_code:     values.job_code ?? undefined,
        approver_id:  values.approver_id,
        department:   values.department   ?? undefined,
        delivery_location: values.delivery_location ?? undefined,
        site_delivery_date: values.site_delivery_date ? values.site_delivery_date.format('YYYY-MM-DD') : undefined,
        note:         values.note         ?? undefined,
        lines: items.map((item, i) => ({
          ...(item.id !== undefined ? { id: item.id } : {}),
          line_no:     i + 1,
          description: item.description,
          unit:        item.unit,
          quantity:    item.quantity,
          remark:      item.remark || undefined,
        })),
        attachments: [...existingAttachments, ...uploadedAttachments],
      }

      if (!isEdit && status) {
        payload.status = status
      }

      let res
      let stayOnForm = false
      if (isEdit) {
        res = await axios.put(`${BASE_URL}/memo/${id}`, payload, {
          headers: { Authorization: `Bearer ${accessToken}` },
        })

        // REJECTED always resubmits on save (there's only one "บันทึก" button
        // for it, and the alert text tells the user saving resubmits it).
        // DRAFT only resubmits when the user explicitly clicked "ส่งอนุมัติ"
        // (status === 'PENDING_APPROVAL') — clicking "บันทึกร่าง" must leave
        // it as DRAFT so the draft-editable button set stays visible.
        const shouldSubmit =
          memoStatus === 'REJECTED' ||
          (memoStatus === 'DRAFT' && status === 'PENDING_APPROVAL')

        if (shouldSubmit) {
          try {
            await axios.post(
              `${BASE_URL}/memo/${id}/submit`,
              {},
              { headers: { Authorization: `Bearer ${accessToken}` } }
            )
            message.success('แก้ไขและส่งขออนุมัติสำเร็จ')
          } catch (err: any) {
            message.warning(
              'บันทึกข้อมูลสำเร็จ แต่ส่งขออนุมัติไม่สำเร็จ: ' +
              (err?.response?.data?.message || err?.message || 'unknown error')
            )
          }
        } else {
          message.success(
            memoStatus === 'DRAFT' ? 'บันทึกร่างสำเร็จ' : 'แก้ไขใบบันทึกขอซื้อ (Memo) สำเร็จ'
          )
          // Only the DRAFT "บันทึกร่าง" path stays on the form — editing a
          // PENDING_APPROVAL memo still uses the single "บันทึก" button and
          // keeps its existing navigate-away-after-save behavior.
          if (memoStatus === 'DRAFT') stayOnForm = true
        }
      } else {
        res = await axios.post(`${BASE_URL}/memo`, payload, {
          headers: { Authorization: `Bearer ${accessToken}` },
        })
        const createdMemoNo = res.data?.data?.memo_no ?? res.data?.memo_no
        message.success(
          `${status === 'DRAFT' ? 'บันทึกร่างสำเร็จ' : 'ส่งขออนุมัติสำเร็จ — รอผู้อนุมัติดำเนินการ'}${createdMemoNo ? ` (เลขที่ ${createdMemoNo})` : ''}`
        )
      }

      if (stayOnForm) {
        // Re-sync local state (items/attachments/status) from the saved
        // record so a subsequent save doesn't act on stale data, without a
        // full page remount — the button-set logic re-derives from the
        // refreshed memoStatus automatically.
        await fetchMemo(true)
      } else {
        const memoId = res.data?.data?.id ?? res.data?.id ?? id
        // Brand-new memo saved as DRAFT (create-mode "บันทึกร่าง") — route to
        // the EDIT form of the memo that was just created, not the read-only
        // DETAIL page, so the user lands back on a form with the
        // บันทึกร่าง/ส่งอนุมัติ pair instead of Edit/Cancel-only actions.
        // (This branch previously always went to DETAIL — that was the bug:
        // the earlier stayOnForm fix only covered the isEdit branch and never
        // touched this create-mode path.)
        if (!isEdit && status === 'DRAFT') {
          navigate(ROUTES.MEMO.EDIT.replace(':id', String(memoId)))
        } else {
          navigate(ROUTES.MEMO.DETAIL.replace(':id', String(memoId)))
        }
      }
    } catch (err: any) {
      message.error(
        err?.response?.data?.message ||
        err?.response?.data?.error ||
        err?.message ||
        'บันทึกไม่สำเร็จ'
      )
    } finally {
      setSubmitting(false)
    }
  }

  const columns = [
    { title: '#', key: 'no', width: 40, render: (_: any, __: any, idx: number) => idx + 1 },
    {
      title: 'รายการ/รายละเอียด *',
      key: 'description',
      render: (_: any, record: EditableItem) => (
        <Input
          value={record.description}
          status={!record.description.trim() ? 'error' : undefined}
          onChange={(e) => updateItem(record.key, 'description', e.target.value)}
        />
      ),
    },
    {
      title: 'จำนวน *',
      key: 'quantity',
      width: 110,
      render: (_: any, record: EditableItem) => (
        <InputNumber
          min={0.01}
          style={{ width: '100%' }}
          value={record.quantity}
          onChange={(val) => updateItem(record.key, 'quantity', val ?? 0)}
        />
      ),
    },
    {
      title: 'หน่วย *',
      key: 'unit',
      width: 100,
      render: (_: any, record: EditableItem) => (
        <Input
          value={record.unit}
          status={!record.unit.trim() ? 'error' : undefined}
          onChange={(e) => updateItem(record.key, 'unit', e.target.value)}
        />
      ),
    },
    {
      title: 'หมายเหตุ',
      key: 'remark',
      render: (_: any, record: EditableItem) => (
        <Input
          placeholder="(optional)"
          value={record.remark}
          onChange={(e) => updateItem(record.key, 'remark', e.target.value)}
        />
      ),
    },
    {
      title: 'ลบ',
      key: 'delete',
      width: 60,
      render: (_: any, record: EditableItem) => (
        <ConfirmDeleteButton size="small" disabled={items.length === 1} onConfirm={() => removeItem(record.key)} />
      ),
    },
  ]

  const lockedMessage = memoStatus === 'APPROVED'
    ? 'ใบบันทึกขอซื้อ (Memo) นี้อนุมัติแล้ว — ไม่สามารถแก้ไขได้'
    : 'ใบบันทึกขอซื้อ (Memo) นี้ถูกยกเลิกแล้ว — ไม่สามารถแก้ไขได้'

  return (
    <div>
      <PageHeader
        title={isEdit ? 'แก้ไขใบบันทึกขอซื้อ (Memo)' : 'สร้างใบบันทึกขอซื้อ (Memo)'}
        subtitle="บันทึกความต้องการจัดซื้อ"
        breadcrumbs={[{ title: 'หน้าหลัก' }, { title: 'ใบบันทึกขอซื้อ (Memo)' }, { title: isEdit ? 'แก้ไข' : 'สร้าง' }]}
        extra={null}
      />

      {isEdit && !canEdit && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 16, borderRadius: 8 }}
          message={lockedMessage}
        />
      )}

      {isEdit && memoStatus === 'REJECTED' && canEdit && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 16, borderRadius: 8 }}
          message="ใบบันทึกขอซื้อ (Memo) นี้ถูกตีกลับ — แก้ไขแล้วกดบันทึกเพื่อส่งขออนุมัติใหม่"
        />
      )}

      <Form autoComplete="off" form={form} layout="vertical" disabled={isEdit && !canEdit}>
        <Card
          title={<span style={cardTitleStyle}>ข้อมูลทั่วไป</span>}
          style={{ ...cardStyle, marginBottom: 16 }}
          loading={loading}
        >
          <Row gutter={16}>
            <Col md={12} xs={24}>
              <Form.Item label="โครงการ" name="project_code" rules={[{ required: true, message: 'กรุณาเลือกโครงการ' }]}>
                <Select
                  placeholder="— เลือกโครงการ —"
                  loading={projectsLoading}
                  showSearch
                  allowClear
                  filterOption={(input, option) =>
                    String(option?.label ?? '').toLowerCase().includes(input.toLowerCase())
                  }
                  options={projects}
                  onChange={() => form.setFieldValue('job_code', undefined)}
                />
              </Form.Item>
            </Col>
            <Col md={12} xs={24}>
              <Form.Item label="ประเภทงาน (Job)" name="job_code" rules={[{ required: true, message: 'กรุณาเลือกประเภทงาน (Job)' }]}>
                <Select
                  placeholder="— เลือกประเภทงาน —"
                  disabled={!watchedProject}
                  showSearch
                  optionFilterProp="label"
                  options={(projects.find((p) => p.value === watchedProject)?.jobCodes ?? []).map((code) => ({
                    value: code,
                    label: jobNames[code] ? `${code} - ${jobNames[code]}` : code,
                  }))}
                />
              </Form.Item>
            </Col>
            <Col md={12} xs={24}>
              <Form.Item
                label="ผู้ขอ"
                name="requested_by"
                rules={[{ required: true, message: 'กรุณาเลือกผู้ขอ' }]}
              >
                {/* Locked: a new document takes the logged-in user, an existing one keeps its saved requester. */}
                <Select
                  disabled
                  placeholder="— เลือกผู้ขอ —"
                  loading={requestersLoading}
                  showSearch
                  filterOption={(input, option) => {
                    const q = input.toLowerCase()
                    const o = option as { label?: unknown; username?: string; name?: string } | undefined
                    return [o?.label, o?.username, o?.name].some((t) => String(t ?? '').toLowerCase().includes(q))
                  }}
                  optionRender={(option) => (
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <span>{option.data.label}</span>
                      {option.data.dept && (
                        <span style={{ color: '#9ca3af', fontSize: 12, flexShrink: 0 }}>{option.data.dept}</span>
                      )}
                    </div>
                  )}
                  options={[
                    ...requesters,
                    ...[
                      savedRequester,
                      !isEdit && currentUser?.id
                        ? { value: Number(currentUser.id), label: formatApproverOption(currentUser.username, currentUser.id) }
                        : null,
                    ]
                      .filter((o): o is { value: number; label: string } => !!o && !requesters.some((r) => r.value === o.value))
                      .map((o) => ({ ...o, dept: undefined as string | undefined })),
                  ]}
                />
              </Form.Item>
            </Col>
            <Col md={12} xs={24}>
              <Form.Item
                label="ผู้อนุมัติ"
                name="approver_id"
                rules={[{ required: true, message: 'กรุณาเลือกผู้อนุมัติ' }]}
              >
                <Select
                  placeholder="— เลือกผู้อนุมัติ —"
                  loading={approversLoading}
                  showSearch
                  filterOption={(input, option) => {
                    const q = input.toLowerCase()
                    const o = option as { label?: unknown; username?: string; name?: string } | undefined
                    return [o?.label, o?.username, o?.name].some((t) => String(t ?? '').toLowerCase().includes(q))
                  }}
                  optionRender={(option) => (
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <span>{option.data.label}</span>
                      {option.data.dept && (
                        <span style={{ color: '#9ca3af', fontSize: 12, flexShrink: 0 }}>{option.data.dept}</span>
                      )}
                    </div>
                  )}
                  options={approvers}
                />
              </Form.Item>
            </Col>
            <Col md={12} xs={24}>
              <Form.Item label="หน่วยงานที่รับผิดชอบ" name="department" rules={[{ required: true, message: 'กรุณาเลือกหน่วยงาน' }]}>
                <Select
                  placeholder="เลือกหน่วยงาน"
                  allowClear
                  options={DEPARTMENT_OPTIONS}
                />
              </Form.Item>
            </Col>
            <Col md={12} xs={24}>
              <Form.Item label="สถานที่ส่งชิ้นงาน" name="delivery_location" rules={[{ required: true, message: 'กรุณากรอกสถานที่ส่งชิ้นงาน' }]}>
                <Input placeholder="ระบุสถานที่ส่งของ" maxLength={255} />
              </Form.Item>
            </Col>
            <Col md={12} xs={24}>
              <Form.Item label="กำหนดส่งของหน้างาน" name="site_delivery_date" rules={[{ required: true, message: 'กรุณาเลือกวันที่กำหนดส่งของหน้างาน' }]}>
                <DatePicker style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            <Col xs={24}>
              <Form.Item label="หมายเหตุ" name="note">
                <Input.TextArea rows={3} maxLength={100} showCount />
              </Form.Item>
            </Col>
          </Row>
        </Card>

        <Card
          title={<span style={cardTitleStyle}>รายการวัสดุ/บริการ</span>}
          extra={
            !isEdit || canEdit ? (
              <Button
                type="primary"
                icon={<PlusOutlined />}
                onClick={addItem}
                style={{
                  background: 'linear-gradient(135deg, #2563eb, #1d4ed8)',
                  boxShadow: '0 4px 16px rgba(37,99,235,0.4)',
                  borderRadius: 8,
                  border: 'none',
                  color: '#fff',
                }}
              >
                เพิ่มรายการ
              </Button>
            ) : null
          }
          style={cardStyle}
        >
          <Table
            rowKey="key"
            columns={columns}
            dataSource={items}
            pagination={false}
            scroll={{ x: 900 }}
          />
        </Card>

        <Card
          title={<span style={cardTitleStyle}>แนบไฟล์</span>}
          style={{ ...cardStyle, marginTop: 16 }}
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept={ACCEPTED_FILE_TYPES}
            style={{ display: 'none' }}
            onChange={(e) => {
              addFiles(e.target.files)
              ;(e.target as HTMLInputElement).value = ''
            }}
          />

          {(!isEdit || canEdit) && (
            <div
              onClick={() => fileInputRef.current?.click()}
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              style={{
                border: `1.5px dashed ${isDragging ? '#2563eb' : '#bfdbfe'}`,
                borderRadius: 10,
                padding: '20px 24px',
                cursor: 'pointer',
                background: isDragging ? '#eff6ff' : '#f8faff',
                transition: 'all 0.15s',
                display: 'flex',
                alignItems: 'center',
                gap: 12,
              }}
            >
              <UploadOutlined style={{ fontSize: 22, color: '#2563eb' }} />
              <div>
                <div style={{ fontSize: 14, color: '#1e40af', fontWeight: 500 }}>
                  คลิกเพื่อเลือกไฟล์ หรือลากไฟล์มาวางที่นี่
                </div>
                <div style={{ fontSize: 12, color: '#6b7280', marginTop: 2 }}>
                  รองรับไฟล์รูปภาพ (JPG, PNG, GIF), Excel, CSV และ PDF — สูงสุด 10MB ต่อไฟล์
                </div>
              </div>
            </div>
          )}

          {attachedFiles.length > 0 && (
            <div style={{ marginTop: 14, display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {attachedFiles.map((f) => (
                <div
                  key={f.uid}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 8,
                    background: '#f8faff',
                    border: '0.5px solid #bfdbfe',
                    borderRadius: 8,
                    padding: '6px 10px',
                    fontSize: 13,
                    color: '#1e40af',
                    maxWidth: 280,
                  }}
                >
                  {getFileIcon(f.name)}
                  <span
                    style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 160 }}
                    title={f.name}
                  >
                    {f.name}
                  </span>
                  <span style={{ fontSize: 11, color: '#6b7280', flexShrink: 0 }}>
                    ({formatSize(f.size)})
                  </span>
                  {(!isEdit || canEdit) && (
                    <CloseCircleFilled
                      onClick={(e) => { e.stopPropagation(); removeFile(f.uid) }}
                      style={{ fontSize: 14, color: '#93c5fd', cursor: 'pointer', flexShrink: 0 }}
                    />
                  )}
                </div>
              ))}
            </div>
          )}

          {attachedFiles.length > 0 && (
            <div style={{ marginTop: 8, fontSize: 12, color: '#6b7280' }}>
              {attachedFiles.length} ไฟล์ที่แนบ
            </div>
          )}
        </Card>
      </Form>

      {/* Bottom action bar */}
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        gap: 12,
        marginTop: 24,
        padding: '16px 24px',
        background: '#fff',
        borderRadius: 12,
        boxShadow: '0 2px 12px rgba(15,45,94,0.08)',
        border: 'none',
      }}>
        {/* Left: พิมพ์ — same position/pattern as POCreatePage.tsx's print
            button. Always rendered (matching PO's own behavior, confirmed:
            it doesn't hide the button in create mode either), guarded
            internally instead — clicking it before the Memo has ever been
            saved just warns instead of printing. */}
        <Button icon={<PrinterOutlined />} onClick={handleManualPrint}>พิมพ์</Button>

        <Space>
        <Button icon={<CloseOutlined />} onClick={() => navigate(ROUTES.MEMO.LIST)}>
          ยกเลิก
        </Button>
        {isEdit && memoStatus === 'DRAFT' ? (
          <>
            <PermissionButton
              menuCode={MENU_CODE}
              action="edit"
              icon={<SaveOutlined />}
              loading={submitting}
              disabled={!canEdit}
              onClick={() => handleSave('DRAFT')}
              style={canEdit ? { background: '#6b7280', borderColor: '#6b7280', color: '#fff' } : undefined}
            >
              บันทึกร่าง
            </PermissionButton>
            <PermissionButton
              menuCode={MENU_CODE}
              action="edit"
              type="primary"
              icon={<SendOutlined />}
              loading={submitting}
              disabled={!canEdit}
              onClick={() => handleSave('PENDING_APPROVAL')}
              style={{
                background: canEdit ? 'linear-gradient(135deg, #2563eb, #1d4ed8)' : undefined,
                border: 'none',
                boxShadow: canEdit ? '0 4px 16px rgba(37,99,235,0.4)' : undefined,
              }}
            >
              ส่งอนุมัติ
            </PermissionButton>
          </>
        ) : isEdit ? (
          <PermissionButton
            menuCode={MENU_CODE}
            action="edit"
            type="primary"
            icon={<SaveOutlined />}
            loading={submitting}
            disabled={!canEdit}
            onClick={() => handleSave()}
            style={{
              background: canEdit ? 'linear-gradient(135deg, #2563eb, #1d4ed8)' : undefined,
              border: 'none',
            }}
          >
            บันทึก
          </PermissionButton>
        ) : (
          <>
            <PermissionButton menuCode={MENU_CODE} action="write" icon={<SaveOutlined />} loading={submitting} onClick={() => handleSave('DRAFT')} style={{ background: '#6b7280', borderColor: '#6b7280', color: '#fff' }}>
              บันทึกร่าง
            </PermissionButton>
            <PermissionButton
              menuCode={MENU_CODE}
              action="write"
              type="primary"
              icon={<SendOutlined />}
              loading={submitting}
              onClick={() => handleSave('PENDING_APPROVAL')}
              style={{
                background: 'linear-gradient(135deg, #2563eb, #1d4ed8)',
                border: 'none',
                boxShadow: '0 4px 16px rgba(37,99,235,0.4)',
              }}
            >
              บันทึก
            </PermissionButton>
          </>
        )}
        </Space>
      </div>

      {printData && (
        <MemoPrint
          data={printData}
          onReady={() => {
            window.print()
            setPrintData(null)
          }}
        />
      )}
    </div>
  )
}


export default MemoCreateEditPage
