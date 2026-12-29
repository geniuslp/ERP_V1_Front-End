import React, { useState, useRef, useEffect, useMemo } from 'react'
import { useProjectOptions } from '@/hooks/useProjectOptions'
import { storageKey } from '@/config/env'
import { Card, Form, Input, Select, DatePicker, Button, Space, message, Row, Col, Tooltip, Modal, Alert, Spin } from 'antd'
import {
  SaveOutlined, SendOutlined, UploadOutlined, DeleteOutlined,
  CloseOutlined,
  WarningOutlined,
  PrinterOutlined, RollbackOutlined,
} from '@ant-design/icons'
import { useNavigate, useParams } from 'react-router-dom'
import dayjs from 'dayjs'
import PageHeader from '@/components/common/PageHeader'
import PermissionButton from '@/components/common/PermissionButton'
import PRItemsTable, { type PRItemsTableHandle } from '@/components/common/PRItemsTable'
import MemoSidebarPanel, { type MemoPDOption } from '@/pages/pr/components/MemoSidebarPanel'
import PRPrint, { type PRData } from '@/pages/pr/PRPrint'
import axios from 'axios'
import { formatApproverOption } from '@/utils/formatApproverOption'
import type { User, Memo, PROrderType, CreatePRRequest } from '@/types'
import { useAppSelector } from '@/store'
import { JOB_TYPES } from '@/constants/jobTypes'
import { isOhOrderType, OH_JOB_CODE } from '@/constants/orderTypes'
import OrderTypeSelect from '@/components/common/OrderTypeSelect'
import DepartmentSelect from '@/components/common/DepartmentSelect'
import {
  COST_CODE_REQUIRED_MESSAGE,
  findLinesMissingCostCode,
  scrollToFirstMissingCostCode,
} from '@/utils/validateCostCode'
import { resolveFileUrl } from '@/utils/fileUrl'
import { poLinkedTooltip, woLinkedTooltip } from '@/constants/prEdit'
import { LinkedPoList, mapLinkedPos, linkedPoNoText, type LinkedPo } from '@/components/pr/LinkedPoLinks'

const MENU_CODE = 'MENU_PR_CREATE'

// Edit mode (route /pr/:id/edit): the PR was already COMPLETED and has been
// reopened to DRAFT server-side (PUT /pr/:id/reopen, triggered from
// PRDetailPage before navigating here). This page then behaves like create,
// prefilled from GET /pr/:id, and saves via PUT /pr/:id instead of POST /pr.
// Saving always keeps status DRAFT — the user must re-submit separately.

interface AttachedFile {
  uid: string
  name: string
  size: number
  file: File
}

interface LineItem {
  mat_code: string
  qty_requested: number
  qty_to_order: number
  cost_subgroup_id: number | null
  deductStock: boolean
  remarks: string
  [key: string]: any
}

interface UploadedFile {
  file_path: string
  file_name: string
  file_size: number
  file_type: string
}

interface InitialLineItem {
  mat_code: string
  mat_name?: string
  unit_name?: string
  qty_requested: number
  qty_to_order: number
  cost_subgroup_id: number | null
  cost_code_label?: string | null
  deduct_stock?: boolean
  remarks?: string | null
  memo_line_id?: number | null
  memo_line_no?: number | null
  memo_line_description?: string | null
  memo_pd_item_id?: number | null
}

/* ── responsive styles injected once ─────────────────────────────── */
const responsiveStyle = `
  .pr-field-row {
    display: flex;
    align-items: center;
    margin-bottom: 14px;
  }
  .pr-field-label {
    width: 130px;
    min-width: 130px;
    text-align: right;
    padding-right: 8px;
    color: #374151;
    font-size: 13px;
    flex-shrink: 0;
  }
  .pr-field-control {
    flex: 1;
    min-width: 0;
  }
  .pr-action-bar {
    display: flex;
    justify-content: flex-end;
    flex-wrap: wrap;
    gap: 8px;
  }
  /* tablet */
  @media (max-width: 768px) {
    .pr-field-row {
      flex-direction: column;
      align-items: flex-start;
      margin-bottom: 12px;
    }
    .pr-field-label {
      width: 100%;
      text-align: left;
      padding-right: 0;
      margin-bottom: 4px;
      font-size: 12px;
    }
    .pr-field-control {
      width: 100%;
    }
    .pr-action-bar {
      justify-content: stretch;
    }
    .pr-action-bar .ant-btn {
      flex: 1;
      min-width: 0;
    }
  }
  /* mobile */
  @media (max-width: 480px) {
    .pr-action-bar {
      flex-direction: column;
    }
    .pr-action-bar .ant-btn {
      width: 100%;
    }
  }
`
const BASE_URL = (import.meta as any).env?.VITE_API_URL || 'http://localhost:8080/api/v1'

const PRCreatePage: React.FC = () => {
  const navigate = useNavigate()
  const { id } = useParams<{ id: string }>()
  const isEdit = Boolean(id)
  // The PR's id once it exists server-side — null only for a brand-new,
  // never-yet-saved PR. Initialized from the route param in edit mode (the
  // PR already exists), and set from the create response's `id` the first
  // time a not-yet-existing PR is saved as DRAFT from this page. Any submit
  // after that (draft or full submit, edit mode or not) branches on this to
  // PUT the existing record instead of POSTing a duplicate.
  const [prId, setPrId] = useState<number | null>(isEdit && id ? Number(id) : null)
  const accessToken = useAppSelector((s) => s.auth.tokens?.accessToken)
  const currentUser = useAppSelector((s) => s.auth.user)
  // Saved requester of the PR being edited (may not be in the role-filtered users list).
  const [savedRequester, setSavedRequester] = useState<{ value: number; label: string } | null>(null)
  const [form] = Form.useForm()
  const attachmentsRef = useRef<AttachedFile[]>([])
  const [attachedFiles, setAttachedFiles] = useState<AttachedFile[]>([])
  const [existingAttachments, setExistingAttachments] = useState<UploadedFile[]>([])
  // Status of the PR as loaded in edit mode. Existing attachments may only be removed
  // before approval (DRAFT / PENDING_APPROVAL / REJECTED); once approved they are locked.
  const [loadedStatus, setLoadedStatus] = useState('')
  const canRemoveExistingAttachments = ['DRAFT', 'PENDING_APPROVAL', 'REJECTED'].includes(loadedStatus)
  // Files attached to the linked Memo (read-only here — owned by the Memo,
  // never resubmitted as part of this PR's own `attachments` on save).
  const [memoAttachments, setMemoAttachments] = useState<UploadedFile[]>([])
  const [isDragging, setIsDragging] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const itemsTableRef = useRef<PRItemsTableHandle>(null)
  const [users, setUsers] = useState<User[]>([])
  const [usersLoading, setUsersLoading] = useState(false)
  // dept_name of the saved PR (GET /pr/:id joins it) — names a dept_code that is no longer active.
  const [savedDeptName, setSavedDeptName] = useState<string | undefined>()
  const [prNumber, setPrNumber] = useState('')
  const [lineItems, setLineItems] = useState<LineItem[]>([])
  const [initialLineItems, setInitialLineItems] = useState<InitialLineItem[] | undefined>(undefined)
  const [submitting, setSubmitting] = useState(false)
  // Red-highlights lines with no cost code after a blocked submit.
  const [highlightMissingCost, setHighlightMissingCost] = useState(false)
  // Edit mode only: Thai reason this PR can't be saved/submitted (active PO
  // link or CANCELLED), set from GET /pr/:id. Enforced on direct-URL visits
  // too; the backend 409 remains the source of truth.
  const [editBlockedMessage, setEditBlockedMessage] = useState<string | null>(null)
  const [linkedPos, setLinkedPos] = useState<LinkedPo[]>([])
  const [memoOpen, setMemoOpen] = useState(false)
  const [selectedMemo, setSelectedMemo] = useState<Memo | null>(null)
  // Edit mode: the saved PR's own memo (its memo_id can't be changed after create)
  const [linkedMemoId, setLinkedMemoId] = useState<number | null>(null)
  // Edit mode: the saved PR was opened from a Memo PD
  const [savedFromPd, setSavedFromPd] = useState(false)
  // Bumped on a 409 (Memo line already taken) so the open Memo panel refetches.
  const [panelRefreshKey, setPanelRefreshKey] = useState(0)
  const [loadingExisting, setLoadingExisting] = useState(isEdit)
  const [overOrderedLines, setOverOrderedLines] = useState<string[]>([])
  // Remarks near the line items table — lifted up from PRItemsTable so it can
  // be included in the submit payload.
  const [remark, setRemark] = useState('')
  const orderType: PROrderType | undefined = Form.useWatch('order_type', form)
  const isOh = isOhOrderType(orderType)
  const jobTypeCode: string | undefined = Form.useWatch('job_code', form)
  // Mutually exclusive with selectedMemo — see the "แผนก" Field (disabled by
  // selectedMemo) and the Memo Reference trigger below (disabled by this).
  const deptCode: string | undefined = Form.useWatch('dept_code', form)
  const [printData, setPrintData] = useState<PRData | null>(null)

  // Drives job_code's option filtering below — watching the form value (rather
  // than a Select onChange) means this reacts uniformly whether project_code
  // changes from direct user selection, from picking a Memo (which sets
  // project_code — see MemoSidebarPanel onSelect below), or from loading an
  // existing PR into edit mode (fetchExisting's form.setFieldsValue).
  const projectCode: string | undefined = Form.useWatch('project_code', form)

  // Memo PD reference (create only), picked on the "Production" tab of the Memo Reference panel. A PO made from this PR is
  // tied to it; when every such PO is received the Memo PD's approver is asked to record Qty ที่เบิกใช้ / Scrap Qty.
  const [selectedPd, setSelectedPd] = useState<MemoPDOption | null>(null)

  // "โครงการ" and "ประเภทการสั่งซื้อ" are fully independent fields — no
  // filtering in either direction. Any project can be selected regardless of
  // order_type (previously filtered to a hardcoded warehouse-project
  // allowlist for order_type='stock', which coupled the two fields and, via
  // an AntD Select value/options-mismatch, was implicated in a project
  // dropdown rendering as a raw unlabeled code after a failed save).
  // Project dropdown: GET /master/projects/options (all ACTIVE projects); the document's own project is merged in when it is CLOSED/INACTIVE.
  const { options: projects, projects: projectRows, loading: projectsLoading } = useProjectOptions({}, projectCode)
  const projectOptions = projects

  // A Memo / Memo PD that carries a job fixes "ประเภท Job"; one without a job leaves the field open.
  const memoJobLocked = Boolean(jobTypeCode) && (selectedMemo
    ? Boolean((selectedMemo as any).job_code ?? selectedMemo.jobCode)
    : selectedPd ? Boolean(selectedPd.job_code) : Boolean(linkedMemoId || savedFromPd))

  // job_code options restricted to the selected project's allowed job_codes[].
  // Falls back to the full JOB_TYPES list when no project is selected, the
  // project isn't found yet (projects still loading), or the project has no
  // job_codes data — "no restriction data" is treated as "no restriction",
  // never as "lock the user out".
  const jobOptions = useMemo(() => {
    const allOptions = JOB_TYPES.map((jt) => ({ value: jt.code, label: jt.label }))
    // OH order types always use job_code 'G' regardless of project.
    if (isOh || !projectCode) return allOptions
    const project = projects.find((p) => p.value === projectCode)
    if (!project || !project.jobCodes || project.jobCodes.length === 0) return allOptions
    const filtered = allOptions.filter((o) => project.jobCodes.includes(o.value))
    return filtered.length > 0 ? filtered : allOptions
  }, [projectCode, projects, isOh])

  // OH order types: job_code is fixed to 'G' (the field is read-only). When
  // switching back to stock/cost, drop the auto-set 'G' so the user picks a
  // real job type again. Declared before the jobOptions effect below so the
  // reset lands first and doesn't trigger its "ประเภทงานเดิมไม่ตรง" toast.
  const prevIsOh = useRef(false)
  useEffect(() => {
    if (isOh) {
      if (form.getFieldValue('job_code') !== OH_JOB_CODE) form.setFieldValue('job_code', OH_JOB_CODE)
    } else if (prevIsOh.current && form.getFieldValue('job_code') === OH_JOB_CODE) {
      form.setFieldValue('job_code', undefined)
    }
    prevIsOh.current = isOh
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOh])

  // Keep job_code valid against the (possibly newly restricted) jobOptions —
  // clear a now-invalid selection, or auto-select the sole remaining option.
  useEffect(() => {
    const validCodes = jobOptions.map((o) => o.value)
    const currentJobCode = form.getFieldValue('job_code')
    if (jobOptions.length === 1) {
      if (currentJobCode !== jobOptions[0].value) {
        form.setFieldValue('job_code', jobOptions[0].value)
      }
    } else if (currentJobCode && !validCodes.includes(currentJobCode)) {
      form.setFieldValue('job_code', undefined)
      message.info('ประเภทงานเดิมไม่ตรงกับโครงการนี้ กรุณาเลือกใหม่')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobOptions])

  // The requester is locked to the logged-in user on a new PR (an existing PR keeps its saved requester).
  useEffect(() => {
    if (!isEdit && currentUser?.id) {
      form.setFieldValue('requested_by', Number(currentUser.id))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isEdit, currentUser])

  useEffect(() => {
    const fetchUsers = async () => {
      setUsersLoading(true)
      try {
        const res = await axios.get(`${BASE_URL}/users/allUser`, {
          headers: { Authorization: `Bearer ${accessToken}` },
          params: { role: 'requester' },
        })
        const raw = Array.isArray(res.data)
          ? res.data
          : res.data?.data?.data ?? res.data?.data ?? []
        const list = Array.isArray(raw) ? raw : []
        setUsers(list.map((u: any) => ({
          id: String(u.id),
          username: u.username,
          fullName: u.full_name ?? u.fullName ?? u.username,
          email: u.email,
          role: u.role ?? '-',
          department: u.department ?? '-',
        })))
      } catch {
        message.error('โหลดรายชื่อผู้ขอซื้อไม่สำเร็จ')
      } finally {
        setUsersLoading(false)
      }
    }
    fetchUsers()
  }, [])



  // The backend now generates pr_no on save (GET /pr/reserve-number is
  // deprecated and no longer called). Drop any reservation cached by an older
  // build so stale values in open tabs don't linger.
  useEffect(() => {
    if (isEdit) return
    try { sessionStorage.removeItem(storageKey('pr_reserved_number')) } catch { /* ignore */ }
  }, [isEdit])

  // Eligible approvers for a PR (same endpoint/shape as WO / PO, doc_type 'PR'); required only when sending for approval.
  const [approvers, setApprovers] = useState<{ value: number; label: string; dept?: string }[]>([])
  const [approversLoading, setApproversLoading] = useState(false)
  useEffect(() => {
    if (!accessToken) return
    const fetchApprovers = async () => {
      setApproversLoading(true)
      try {
        const res = await axios.get(`${BASE_URL}/master/eligible-approvers`, {
          headers: { Authorization: `Bearer ${accessToken}` },
          params: { doc_type: 'PR' },
        })
        const raw = Array.isArray(res.data) ? res.data : res.data?.data?.data ?? res.data?.data ?? []
        const list = Array.isArray(raw) ? raw : []
        // Number(): the form value is a Number and Select matches option values with ===.
        setApprovers(list.map((u: any) => ({
          value: Number(u.value ?? u.id),
          label: formatApproverOption(u.username, u.value ?? u.id),
          dept: u.dept ?? u.department,
        })))
      } catch (err: any) {
        message.error(err?.response?.data?.message || err?.response?.data?.error || 'โหลดรายชื่อผู้อนุมัติไม่สำเร็จ')
      } finally {
        setApproversLoading(false)
      }
    }
    fetchApprovers()
  }, [accessToken])

  // Edit mode: load the reopened PR's header/lines and check for lines whose
  // qty_requested was lowered below qty already ordered on an existing PO.
  useEffect(() => {
    if (!isEdit || !id) return
    // React.StrictMode (see main.tsx) double-invokes effects in dev, firing
    // this effect's mount → cleanup → mount cycle — without this guard both
    // invocations fire GET /pr/:id concurrently, and the first (now-stale)
    // one's error handler can still show a toast after the second has
    // already resolved and rendered the page correctly. `ignore` makes the
    // cleanup from the first invocation suppress its own state updates.
    let ignore = false
    const fetchExisting = async () => {
      setLoadingExisting(true)
      try {
        const res = await axios.get(`${BASE_URL}/pr/${id}`, {
          headers: { Authorization: `Bearer ${accessToken}` },
        })
        if (ignore) return
        const raw = res.data?.data ?? res.data
        setPrNumber(raw.pr_no ?? '')
        setLoadedStatus(raw.status ?? raw.pr?.status ?? '')
        const pos = mapLinkedPos(raw.linked_pos ?? raw.pr?.linked_pos)
        setLinkedPos(pos)
        setEditBlockedMessage(
          raw.status === 'CANCELLED'
            ? 'ใบขอซื้อที่ยกเลิกแล้วไม่สามารถแก้ไขได้'
            : (raw.has_active_po_link ?? raw.pr?.has_active_po_link) || pos.length > 0
              ? poLinkedTooltip(linkedPoNoText(pos))
              : Array.isArray(raw.linked_wos ?? raw.pr?.linked_wos) && (raw.linked_wos ?? raw.pr?.linked_wos).length > 0
                ? woLinkedTooltip((raw.linked_wos ?? raw.pr?.linked_wos).join(', '))
                : null,
        )
        {
          const rid = raw.requester_id ?? raw.requested_by
          if (rid != null && !Number.isNaN(Number(rid))) {
            setSavedRequester({ value: Number(rid), label: raw.requester_username || raw.requested_by_username || String(raw.requested_by ?? rid) })
          }
        }
        form.setFieldsValue({
          pr_date: raw.pr_date ? dayjs(raw.pr_date).format('YYYY-MM-DD') : dayjs().format('YYYY-MM-DD'),
          location_text: raw.location_text,
          required_date: raw.required_date ? dayjs(raw.required_date) : undefined,
          project_code: raw.project_code || undefined,
          order_type: raw.order_type || undefined,
          pr_type: raw.pr_type || 'PO_WO',
          job_code: raw.job_code || undefined,
          requested_by: raw.requester_id ?? raw.requested_by,
          dept_code: raw.dept_code || undefined,
          approver_id: raw.approver_id != null ? Number(raw.approver_id) : undefined,
        })
        setSavedDeptName(raw.dept_name ?? undefined)
        setRemark(raw.remarks ?? '')
        setLinkedMemoId(raw.memo_id != null ? Number(raw.memo_id) : null)
        setSavedFromPd(raw.memo_pd_id != null)
        setInitialLineItems(
          (raw.lines ?? []).map((l: any) => ({
            mat_code: l.mat_code,
            mat_name: l.mat_name,
            unit_name: l.unit_name,
            spec_name: l.spec_name,
            brand_name: l.brand_name,
            qty_requested: l.qty_requested,
            qty_to_order: l.qty_to_order,
            cost_subgroup_id: l.cost_subgroup_id ?? null,
            cost_code_label: l.cost_code
              ? `${l.cost_code}${l.cost_subgroup_name ? ` — ${l.cost_subgroup_name}` : ''}`
              : null,
            deduct_stock: l.deduct_stock ?? true,
            remarks: l.remarks ?? undefined,
            memo_line_id: l.memo_line_id ?? null,
            memo_line_no: l.memo_line_no ?? null,
            memo_line_description: l.memo_line_description ?? null,
            memo_pd_item_id: l.memo_pd_item_id ?? null,
          }))
        )
        // attachments is { pr: [...], memo: [...] } — pr = files uploaded
        // directly to this PR (editable/removable, resubmitted on save),
        // memo = files carried over from the linked Memo (display-only).
        // Not a flat array — see backend confirmation on GET /pr/:id.
        setExistingAttachments(
          (raw.attachments?.pr ?? []).map((a: any) => ({
            file_path: a.file_path,
            file_name: a.file_name,
            file_size: a.file_size,
            file_type: a.file_type,
          }))
        )
        setMemoAttachments(
          (raw.attachments?.memo ?? []).map((a: any) => ({
            file_path: a.file_path,
            file_name: a.file_name,
            file_size: a.file_size,
            file_type: a.file_type,
          }))
        )
      } catch (err: any) {
        if (ignore) return
        console.error('fetchExisting error:', err)  // เพิ่มบรรทัดนี้ชั่วคราว
        message.error(err?.response?.data?.message || 'โหลดข้อมูล PR ไม่สำเร็จ')
      } finally {
        if (!ignore) setLoadingExisting(false)
      }
    }
    const fetchOverOrdered = async () => {
      try {
        const res = await axios.get(`${BASE_URL}/pr/${id}/lines-with-po-status`, {
          headers: { Authorization: `Bearer ${accessToken}` },
        })
        if (ignore) return
        const raw = res.data?.data ?? res.data
        const lines = raw?.lines ?? []
        const overs = lines
          .filter((l: any) => (l.qty_remaining ?? 0) < 0)
          .map((l: any) => l.mat_code)
        setOverOrderedLines(overs)
      } catch {
        // non-critical — skip the warning banner if this fails
      }
    }
    fetchExisting()
    fetchOverOrdered()
    return () => {
      ignore = true
    }
  }, [isEdit, id])

  const resolveCreatedPrNo = async (raw: any): Promise<string> => {
    if (raw?.pr_no) return String(raw.pr_no)
    if (raw?.id == null) return ''
    try {
      const res = await axios.get(`${BASE_URL}/pr/${raw.id}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      })
      const d = res.data?.data ?? res.data
      return d?.pr_no ? String(d.pr_no) : ''
    } catch {
      return ''
    }
  }

  // Changing/clearing the linked Memo invalidates Memo-derived lines (they point
  // at the old Memo's lines). Ask first, then drop only those; manual lines stay.
  const applyMemoSelection = (memo: Memo) => {
    form.setFieldValue('memo_id', memo.id)
    form.setFieldValue('memo_no_ref', memo.memoNo)
    form.setFieldValue('project_code', (memo as any).projectCode ?? (memo as any).project_code)
    // Job follows the Memo's job (stays user-editable; OH types keep their fixed 'G').
    const memoJob = (memo as any).job_code ?? memo.jobCode
    if (memoJob && !isOhOrderType(form.getFieldValue('order_type'))) {
      form.setFieldValue('job_code', memoJob)
    }
    if (memo.deliveryLocation) {
      form.setFieldValue('location_text', memo.deliveryLocation)
    }
    // Never auto-filled from the Memo — just disabled+cleared while a
    // Memo is linked (see the "แผนก" Field above).
    form.setFieldValue('dept_code', undefined)
    setSelectedMemo(memo)
    setSelectedPd(null) // a PR links either a project Memo or a Memo PD
  }

  const confirmDropMemoLines = (proceed: () => void) => {
    if (!itemsTableRef.current?.hasMemoLines()) { proceed(); return }
    Modal.confirm({
      title: 'เปลี่ยน Memo Reference',
      content: 'รายการที่เลือกมาจาก Memo เดิมจะถูกลบออกจาก PR (รายการที่เพิ่มเองจะไม่ถูกลบ) ต้องการดำเนินการต่อหรือไม่',
      okText: 'ยืนยัน',
      cancelText: 'ยกเลิก',
      onOk: () => { itemsTableRef.current?.removeMemoLines(); proceed() },
    })
  }

  // 'SUBMIT' = send for approval (status PENDING_APPROVAL + approver_id); nothing is reserved until it is approved.
  const handleSubmit = async (status: 'DRAFT' | 'SUBMIT') => {
    if (submitting) return
    if (isEdit && editBlockedMessage) {
      message.error(editBlockedMessage)
      return
    }
    setSubmitting(true)
    try {
      const { location_text, required_date, project_code, order_type, pr_type, job_code, requested_by, dept_code } =
        await form.validateFields()

      // Cost code is required on every line for any submit. Edit mode always
      // submits (PUT then POST /submit) even though it passes 'DRAFT', so it
      // must be checked here, before the PUT. Plain draft saves skip this.
      const isSending = isEdit || status === 'SUBMIT'
      if (isSending) {
        if (findLinesMissingCostCode(lineItems).length > 0) {
          setHighlightMissingCost(true)
          message.error(COST_CODE_REQUIRED_MESSAGE)
          scrollToFirstMissingCostCode()
          setSubmitting(false)
          return
        }
      }
      setHighlightMissingCost(false)

      // An approver must be picked for anything that is sent for approval (plain draft saves skip this).
      const approverId = form.getFieldValue('approver_id')
      if (isSending && !approverId) {
        form.setFields([{ name: 'approver_id', errors: ['กรุณาเลือกผู้อนุมัติ'] }])
        message.error('กรุณาเลือกผู้อนุมัติก่อนส่งใบขอซื้อ')
        form.scrollToField('approver_id', { behavior: 'smooth', block: 'center' })
        setSubmitting(false)
        return
      }

      // Memo-derived lines must have their material picked before saving.
      if (lineItems.some((item) => item.memo_line_id != null && !item.mat_code)) {
        message.error('กรุณาเลือกวัสดุให้ครบทุกรายการที่มาจาก Memo')
        setSubmitting(false)
        return
      }

      // A new line may be empty (0) while being typed, but cannot be saved that way.
      const zeroQty = lineItems.findIndex((item) => !item.isExisting && !(item.qty_requested > 0))
      if (zeroQty >= 0) {
        message.error(`กรุณากรอกจำนวนของรายการที่ ${zeroQty + 1}`)
        setSubmitting(false)
        return
      }

      // 1. Upload newly-added files.
      const uploadedFiles: UploadedFile[] = []
      for (const f of attachmentsRef.current) {
        const formData = new FormData()
        formData.append('file', f.file)
        const res = await axios.post(`${BASE_URL}/upload/pr`, formData, {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'multipart/form-data',
          },
        })
        const d = res.data.data ?? res.data
        uploadedFiles.push({
          file_path: d.file_path,
          file_name: d.file_name,
          file_size: d.file_size,
          file_type: d.file_type,
        })
      }

      const payload: CreatePRRequest = {
        pr_date: dayjs().format('YYYY-MM-DD'),
        requested_by,
        created_by: requested_by,
        location_text,
        // warehouse_code is no longer collected from the user — the backend
        // derives it server-side from project.warehouse_code (populated only
        // for the 4 dedicated warehouse-projects) and rejects a client-sent
        // value, so it's never included here.
        required_date: required_date ? required_date.format('YYYY-MM-DD') : undefined,
        project_code,
        order_type,
        pr_type,
        job_code,
        // undefined (not sent) while a Memo is linked — the field is disabled
        // and cleared in that state, never required, never submitted.
        dept_code: selectedMemo ? undefined : (dept_code || undefined),
        remarks: remark,
        status: isEdit ? 'DRAFT' : (status === 'SUBMIT' ? 'PENDING_APPROVAL' : 'DRAFT'),
        ...(isSending ? { approver_id: Number(approverId) } : {}),
        memo_id: selectedMemo?.id ? Number(selectedMemo.id) : null,
        ...(!isEdit && selectedPd ? { memo_pd_id: selectedPd.id } : {}),
        lines: lineItems.map((item, i) => ({
          line_no: i + 1,
          mat_code: item.mat_code,
          qty_requested: item.qty_requested,
          qty_to_order: item.qty_to_order,
          cost_subgroup_id: item.cost_subgroup_id,
          deduct_stock: item.deductStock,
          remarks: item.remarks || undefined,
          // Only Memo-derived lines carry memo_line_id; omitted otherwise.
          ...(item.memo_line_id != null ? { memo_line_id: item.memo_line_id } : {}),
          ...(item.memo_pd_item_id != null ? { memo_pd_item_id: item.memo_pd_item_id } : {}),
        })),
        attachments: [...existingAttachments, ...uploadedFiles],
      }

      if (isEdit) {
        // Reopened-PR edit flow: PUT never touches status (backend-confirmed)
        // — the reopened PR stays DRAFT until explicitly submitted. Do that
        // here so saving an edit always finishes by sending it for approval
        // instead of stranding it as a draft.
        await axios.put(`${BASE_URL}/pr/${prId}`, payload, {
          headers: { Authorization: `Bearer ${accessToken}` },
        })
        await axios.post(`${BASE_URL}/pr/${prId}/submit`, { approver_id: Number(approverId) }, {
          headers: { Authorization: `Bearer ${accessToken}` },
        })
        Modal.success({
          title: 'บันทึกและส่งใบขอซื้อสำเร็จ',
          content: `PR ${prNumber} ส่งให้ผู้อนุมัติแล้ว สถานะ "รออนุมัติ" (ระบบจะตัดสต็อกเมื่ออนุมัติ)`,
        })
        navigate(`/pr/${prId}`)
      } else if (prId != null) {
        // Already created earlier in this session (or opened from an
        // "edit draft" link) — PUT to update it in place instead of
        // POSTing a duplicate. prId stays set afterward either way, so any
        // further click (draft or submit) keeps using PUT.
        await axios.put(`${BASE_URL}/pr/${prId}`, payload, {
          headers: { Authorization: `Bearer ${accessToken}` },
        })
        if (status === 'DRAFT') {
          message.success('บันทึกร่าง PR สำเร็จ')
          setPanelRefreshKey((k) => k + 1)
          // No navigation — stay on this page so the user can keep editing.
        } else {
          message.success('ส่งใบขอซื้อเพื่ออนุมัติสำเร็จ — สถานะ "รออนุมัติ"', 5)
          navigate('/pr/history')
        }
      } else {
        const res = await axios.post(`${BASE_URL}/pr`, payload, {
          headers: { Authorization: `Bearer ${accessToken}` },
        })
        const raw = res.data?.data ?? res.data
        if (raw?.id != null) setPrId(Number(raw.id))
        // pr_no comes back on the create response next to id; if it's missing,
        // load it from GET /pr/:id rather than show an empty/stale number.
        const createdNo = await resolveCreatedPrNo(raw)
        if (createdNo) setPrNumber(createdNo)
        const noText = createdNo ? ` (เลขที่ ${createdNo})` : ''
        if (status === 'DRAFT') {
          message.success(`บันทึกร่าง PR สำเร็จ${noText}`)
          setPanelRefreshKey((k) => k + 1)
          // No navigation — stay on this page so the user can keep editing.
        } else {
          message.success(`ส่งใบขอซื้อเพื่ออนุมัติสำเร็จ${noText} — สถานะ "รออนุมัติ"`, 5)
          navigate('/pr/history')
        }
      }
    } catch (err: any) {
      // 409 on a Memo line already taken: refresh the panel data; the form stays intact.
      if (err?.response?.status === 409) setPanelRefreshKey((k) => k + 1)
      const shortages = err?.response?.data?.shortages
      if (Array.isArray(shortages) && shortages.length > 0) {
        const lines = shortages.map((s: any) =>
          `${s.mat_code}: ขอ ${s.requested} เหลือ ${s.available}`
        ).join('\n')
        Modal.error({
          title: 'สต็อกไม่เพียงพอ',
          content: <pre style={{ whiteSpace: 'pre-wrap', fontFamily: 'inherit' }}>{lines}</pre>,
        })
      } else {
        message.error(
          err?.response?.data?.message || err?.response?.data?.error || err?.message || 'บันทึก PR ไม่สำเร็จ'
        )
      }
    } finally {
      setSubmitting(false)
    }
  }

  // Print the form's current (possibly unsaved) state — items come from
  // PRItemsTable itself (see PRItemsTable's onPrint), since this page's own
  // `lineItems` state only carries the submit-payload fields, not the
  // display-only ones (description/unit/cost code label/per-line remark).
  const handlePrintCurrent = (
    items: { mat_code: string; description: string; unit: string; qty_requested: number; cost_code_label: string | null; remark: string }[],
  ) => {
    const values = form.getFieldsValue()
    setPrintData({
      prNo: prNumber,
      prDate: dayjs().format('DD/MM/YYYY'),
      projectDept: (values.project_code && ((() => { const r = projectRows.find((p) => p.project_code === values.project_code); return r ? `${r.project_code} — ${r.project_name}` : undefined })() ?? values.project_code)) || '',
      vendor: '',
      deliveryDate: values.required_date ? values.required_date.format('DD/MM/YYYY') : '',
      deliveryTo: values.location_text ?? '',
      remark,
      orderType: values.order_type ?? '',
      requesterName: (() => { const u = users.find((x) => String(x.id) === String(values.requested_by)); return u?.username || u?.fullName })(),
      // This page's print button always previews the current unsaved/editing
      // state — and saving from here always resets the record to DRAFT (see
      // handleSubmit above), so the printed doc is DRAFT whenever this fires.
      status: 'DRAFT',
      items: items.map((it, i) => ({
        no: String(i + 1),
        costCode: it.cost_code_label ?? '',
        matCode: it.mat_code,
        desc: it.description,
        qty: it.qty_requested,
        unit: it.unit,
        remark: it.remark,
      })),
    })
  }

  const addFiles = (files: FileList | null) => {
    if (!files) return
    const next: AttachedFile[] = Array.from(files).map((f) => ({
      uid: `${Date.now()}-${Math.random()}`,
      name: f.name,
      size: f.size,
      file: f,
    }))
    attachmentsRef.current = [...attachmentsRef.current, ...next]
    setAttachedFiles([...attachmentsRef.current])
  }

  const formatSize = (b: number) =>
    b < 1024 ? `${b} B` : b < 1048576 ? `${(b / 1024).toFixed(1)} KB` : `${(b / 1048576).toFixed(1)} MB`

  const cardStyle: React.CSSProperties = {
    borderRadius: 12,
    border: 'none',
    boxShadow: '0 2px 12px rgba(15,45,94,0.08)',
  }

  /* ── Field helper ─────────────────────────────────────────────── */
  const Field = ({
    label,
    required,
    redLabel,
    alignTop,
    children,
  }: {
    label: string
    required?: boolean
    redLabel?: boolean
    alignTop?: boolean
    children: React.ReactNode
  }) => (
    <div className="pr-field-row" style={alignTop ? { alignItems: 'flex-start' } : {}}>
      <div className="pr-field-label" style={alignTop ? { paddingTop: 6 } : {}}>
        {required && <span style={{ color: '#ff4d4f', marginRight: 2 }}>*</span>}
        <span style={{ color: redLabel ? '#cc0000' : '#374151', fontWeight: redLabel ? 600 : 400 }}>
          {label} :
        </span>
      </div>
      <div className="pr-field-control">{children}</div>
    </div>
  )

  return (
    <div style={{ display: 'flex', height: 'calc(100vh - 64px)', overflow: 'hidden' }}>
      <style>{responsiveStyle}</style>

      {/* ── Left: PR Form ── */}
      <div style={{ flex: 1, overflow: 'auto', padding: 24, minWidth: 0, transition: 'all .25s ease' }}>

      <PageHeader
        title={isEdit ? `แก้ไขใบขอซื้อ ${prNumber}` : 'สร้างใบขอซื้อ'}
        subtitle={isEdit ? 'แก้ไขใบขอซื้อที่ถูกเปิดกลับเป็นร่างชั่วคราว' : 'สร้างใบขอซื้อสินค้า/บริการเพื่อส่งอนุมัติ'}
        breadcrumbs={[{ title: 'หน้าหลัก' }, { title: 'ใบขอซื้อ' }, { title: isEdit ? 'แก้ไขใบขอซื้อ' : 'สร้างใบขอซื้อ' }]}
      />

      {prNumber && (
        <div style={{ marginBottom: 16 }}>
          <span style={{ color: '#999' }}>เลขที่ PR : </span>
          <span style={{ color: 'red', fontWeight: 'bold', fontSize: 18 }}>{prNumber}</span>
        </div>
      )}

      {isEdit && (
        <Alert
          style={{ marginBottom: 16, borderRadius: 8 }}
          type="info"
          showIcon
          message="ใบขอซื้อนี้ถูกเปิดกลับเป็นสถานะ ร่าง (DRAFT) ชั่วคราวเพื่อแก้ไข"
          description='แก้ไขข้อมูลด้านล่างแล้วกด "บันทึกการแก้ไข" — ระบบจะบันทึกและส่งใบขอซื้อนี้ให้กลับสู่สถานะ "เสร็จสมบูรณ์" ให้ทันที'
        />
      )}

      {isEdit && overOrderedLines.length > 0 && (
        <Alert
          style={{ marginBottom: 16, borderRadius: 8 }}
          type="warning"
          showIcon
          icon={<WarningOutlined />}
          message="รายการนี้สั่งซื้อไปแล้วเกินจำนวนที่ขอใหม่ กรุณาแก้ไข PO ที่เกี่ยวข้องด้วย"
          description={`รหัสวัสดุที่ได้รับผลกระทบ: ${overOrderedLines.join(', ')}`}
        />
      )}

      {isEdit && editBlockedMessage && (
        <Alert
          type="warning"
          showIcon
          message={
            linkedPos.length > 0 ? (
              <span>
                ไม่สามารถแก้ไขได้ มี PO ผูกอยู่: <LinkedPoList pos={linkedPos} />
              </span>
            ) : (
              editBlockedMessage
            )
          }
          style={{ marginBottom: 16, borderRadius: 12 }}
        />
      )}

      {loadingExisting ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: 80 }}>
          <Spin size="large" />
        </div>
      ) : (
      <Form autoComplete="off" form={form} layout="horizontal" initialValues={{ pr_date: dayjs().format('YYYY-MM-DD'), pr_type: 'PO_WO' }}>
        <Card
          title={
            <div style={{ textAlign: 'center', color: '#1e3a8a', fontWeight: 700, fontSize: 15 }}>
              ออกใบขอซื้อ (PR)
            </div>
          }
          style={cardStyle}
        >
          <Row gutter={[40, 0]}>
            {/* ── Left column ── */}
            <Col xs={24} lg={12}>
              {/* Hidden only while creating a new PR before its first save — the
                  number doesn't exist yet. Shown in edit mode and once saved. */}
              {(isEdit || prNumber) && (
                <div className="pr-field-row">
                  <div className="pr-field-label">
                    <span style={{ color: '#cc0000', fontWeight: 600 }}>หมายเลข PR :</span>
                  </div>
                  <div className="pr-field-control">
                    <Input disabled value={prNumber} placeholder="จะออกเลขอัตโนมัติเมื่อบันทึก" style={{ color: '#cc0000', fontWeight: 700 }} />
                  </div>
                </div>
              )}

              <Field label="โครงการ" required={orderType === 'stock' && !selectedMemo}>
                <Form.Item
                  name="project_code"
                  noStyle
                  rules={orderType === 'stock' ? [{ required: true, message: 'กรุณาเลือกโครงการ (จำเป็นสำหรับประเภทการสั่งซื้อคลังสินค้า)' }] : []}
                >
                  <Select
                    placeholder={orderType === 'stock' ? '- เลือกคลังสินค้า (โครงการ) -' : '- เลือกรายการ -'}
                    style={{ width: '100%' }}
                    loading={projectsLoading}
                    showSearch
                    allowClear
                    disabled={!!selectedMemo}
                    filterOption={(input, option) =>
                      String(option?.label ?? '').toLowerCase().includes(input.toLowerCase())
                    }
                    options={projectOptions}
                  />
                </Form.Item>
                {selectedMemo && (
                  <div style={{ fontSize: 11, color: '#60a5fa', marginTop: 4 }}>
                    ล็อกตามโครงการของ Memo ที่เลือก — ล้าง Memo Reference เพื่อแก้ไข
                  </div>
                )}
                {orderType === 'stock' && !selectedMemo && (
                  <div style={{ fontSize: 11, color: '#9ca3af', marginTop: 4 }}>
                    ระบบจะกำหนดคลังสินค้าให้อัตโนมัติตามโครงการที่เลือก
                  </div>
                )}
              </Field>

              <Field label="ประเภท Job" required>
                <Form.Item name="job_code" noStyle rules={[{ required: true, message: 'กรุณาเลือกประเภท Job' }]}>
                  <Select
                    placeholder={isOh || projectCode ? '- เลือกรายการ -' : 'กรุณาเลือกโครงการก่อน'}
                    style={{ width: '100%' }}
                    showSearch
                    disabled={isOh || !projectCode || memoJobLocked}
                    filterOption={(input, option) =>
                      String(option?.label ?? '').toLowerCase().includes(input.toLowerCase())
                    }
                    options={jobOptions}
                  />
                </Form.Item>
                {memoJobLocked && !isOh && (
                  <div style={{ fontSize: 11, color: '#60a5fa', marginTop: 4 }}>
                    ล็อกตามประเภทงานของ Memo ที่เลือก
                  </div>
                )}
              </Field>

              <Field label="ผู้ขอซื้อ" required>
                <Form.Item
                  name="requested_by"
                  noStyle
                  rules={[{ required: true, message: 'กรุณาเลือกผู้ขอซื้อ' }]}
                >
                  <Select
                    disabled
                    placeholder="- เลือกรายการ -"
                    style={{ width: '100%' }}
                    loading={usersLoading}
                    showSearch
                    filterOption={(input, option) =>
                      String(option?.searchLabel ?? '').toLowerCase().includes(input.toLowerCase())
                    }
                    optionRender={(option) => (
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <span>{option.data.name}</span>
                        {option.data.dept && (
                          <span style={{ color: '#9ca3af', fontSize: 12, flexShrink: 0 }}>{option.data.dept}</span>
                        )}
                      </div>
                    )}
                    options={[
                      ...users.map((u) => ({
                        value: Number(u.id),
                        label: formatApproverOption(u.username, u.id),
                        searchLabel: `${u.username ?? ''} ${u.fullName ?? ''} ${u.department ?? ''}`,
                        name: formatApproverOption(u.username, u.id),
                        dept: u.department as string | undefined,
                      })),
                      ...[
                        savedRequester,
                        !isEdit && currentUser?.id
                          ? { value: Number(currentUser.id), label: formatApproverOption(currentUser.username, currentUser.id) }
                          : null,
                      ]
                        .filter((o): o is { value: number; label: string } => !!o && !users.some((u) => Number(u.id) === o.value))
                        .map((o) => ({ value: o.value, label: o.label, searchLabel: o.label, name: o.label, dept: undefined as string | undefined })),
                    ]}
                  />
                </Form.Item>
              </Field>

              <Field label="ประเภทการสั่งซื้อ">
                <Form.Item name="order_type" noStyle>
                  <OrderTypeSelect
                    placeholder="- เลือกประเภท -"
                    allowClear
                    hasCostCodes={lineItems.some((l) => l.cost_subgroup_id != null)}
                    onClearCostCodes={() => itemsTableRef.current?.clearCostCodes()}
                  />
                </Form.Item>
              </Field>

              <Field label="ประเภทใบขอซื้อ">
                <Form.Item name="pr_type" noStyle>
                  <Select
                    placeholder="- เลือกประเภท -"
                    style={{ width: '100%' }}
                    options={[
                      { value: 'PO_WO', label: 'PO/WO' },
                      { value: 'PO_ONLY', label: 'PO Only' },
                      { value: 'WO_ONLY', label: 'WO Only' },
                    ]}
                  />
                </Form.Item>
              </Field>

              <Field label="สถานที่ส่งของ" required>
                <Form.Item name="location_text" noStyle rules={[{ required: true, message: 'กรุณากรอกสถานที่ส่งของ' }]}>
                  <Input
                    placeholder="ระบุสถานที่ส่งของ"
                    style={{ width: '100%' }}
                    disabled={!!selectedMemo}
                  />
                </Form.Item>
                {selectedMemo && (
                  <div style={{ fontSize: 11, color: '#60a5fa', marginTop: 4 }}>
                    ล็อกตามสถานที่ส่งของของ Memo ที่เลือก — ล้าง Memo Reference เพื่อแก้ไข
                  </div>
                )}
              </Field>

              <Field label="กำหนดส่งของ">
                <Form.Item name="required_date" noStyle>
                  <DatePicker style={{ width: '100%' }} />
                </Form.Item>
              </Field>
            </Col>

            {/* ── Right column ── */}
            <Col xs={24} lg={12}>
              <Field label="วันที่">
                <Form.Item name="pr_date" noStyle>
                  <Input disabled style={{ color: '#374151' }} />
                </Form.Item>
              </Field>

              {/* Required only when no Memo is linked — a linked Memo already
                  carries its own department context, so this is disabled and
                  cleared (never auto-filled) the moment a Memo is selected,
                  and re-enabled/re-required the moment it's cleared. */}
              <Field label="แผนก">
                <Form.Item
                  name="dept_code"
                  noStyle
                >
                  <DepartmentSelect
                    placeholder="- เลือกแผนก -"
                    style={{ width: '100%' }}
                    allowClear
                    disabled={!!selectedMemo}
                    fallbackName={savedDeptName}
                    onChange={(v) => {
                      // Defensive: department can only be enabled/changeable
                      // while selectedMemo is already null, so this should
                      // never actually find a Memo set — but clear it anyway
                      // if it somehow is, matching the reverse direction's
                      // own defensive clear in the Memo picker's onSelect.
                      if (v && selectedMemo) {
                        setSelectedMemo(null)
                        form.setFieldValue('memo_id', undefined)
                        form.setFieldValue('memo_no_ref', undefined)
                      }
                    }}
                  />
                </Form.Item>
                {selectedMemo && (
                  <div style={{ fontSize: 11, color: '#60a5fa', marginTop: 4 }}>
                    ปิดใช้งานเนื่องจากเลือก Memo แล้ว — ล้าง Memo Reference เพื่อเลือกแผนก
                  </div>
                )}
              </Field>

              {/* PR approval: one person from the eligible pool (Approval Matrix roles); required only when sending for approval. */}
              <Field label="ผู้อนุมัติ">
                <Form.Item name="approver_id" noStyle>
                  <Select
                    allowClear
                    showSearch
                    style={{ width: '100%' }}
                    placeholder="- เลือกผู้อนุมัติ -"
                    loading={approversLoading}
                    optionFilterProp="label"
                    options={approvers}
                    optionRender={(option) => (
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <span>{option.data.label}</span>
                        {option.data.dept && <span style={{ color: '#9ca3af', fontSize: 12, flexShrink: 0 }}>{option.data.dept}</span>}
                      </div>
                    )}
                  />
                </Form.Item>
                <div style={{ fontSize: 11, color: '#9ca3af', marginTop: 4 }}>
                  เลือกเมื่อกด ส่งใบขอซื้อ (บันทึกร่างไม่ต้องเลือก)
                </div>
              </Field>

              {/* Mutually exclusive with dept_code — locked (and never
                  openable) the moment a department is picked, the same way
                  the "แผนก" field locks the moment a Memo is picked. */}
              <Field label="Memo Reference" alignTop>
                <div
                  onClick={() => { if (!deptCode) setMemoOpen(true) }}
                  title={deptCode ? 'ปิดใช้งานเนื่องจากเลือกแผนกแล้ว' : 'คลิกเพื่อเลือก Memo'}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    cursor: deptCode ? 'not-allowed' : 'pointer',
                    border: `1.5px dashed ${selectedMemo ? '#bfdbfe' : '#93c5fd'}`,
                    borderRadius: 8,
                    padding: '6px 10px',
                    background: deptCode ? '#f3f4f6' : (selectedMemo ? '#f8faff' : '#eff6ff'),
                    opacity: deptCode ? 0.6 : 1,
                    transition: 'all 0.15s',
                  }}
                >
                  <span
                    style={{
                      flex: 1,
                      color: selectedMemo ? '#2563eb' : '#60a5fa',
                      fontWeight: selectedMemo ? 500 : 400,
                      fontSize: 13,
                    }}
                  >
                    {selectedMemo?.memoNo ?? selectedPd?.memo_pd_no ?? 'คลิกเพื่อเลือก Memo'}
                  </span>
                  <Tooltip title="Clear">
                    <Button
                      size="small"
                      icon={<CloseOutlined />}
                      disabled={!selectedMemo && !selectedPd}
                      onClick={(e) => {
                        e.stopPropagation()
                        if (!selectedMemo && selectedPd) { setSelectedPd(null); return }
                        confirmDropMemoLines(() => {
                          setSelectedMemo(null)
                          form.setFieldValue('memo_id', undefined)
                          form.setFieldValue('memo_no_ref', undefined)
                        })
                      }}
                    />
                  </Tooltip>
                </div>
                {deptCode && (
                  <div style={{ fontSize: 11, color: '#60a5fa', marginTop: 4 }}>
                    ปิดใช้งานเนื่องจากเลือกแผนกแล้ว — ล้างแผนกเพื่อเลือก Memo
                  </div>
                )}

                {selectedMemo && selectedMemo.attachments && selectedMemo.attachments.length > 0 && (
                  <div style={{ marginTop: 8 }}>
                    <div style={{ fontSize: 11, color: '#60a5fa', marginBottom: 4 }}>
                      ไฟล์แนบจาก Memo
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {selectedMemo.attachments.map((f) => (
                        <a
                          key={f.filePath}
                          href={resolveFileUrl(f.filePath)}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 5,
                            background: '#f0f5ff',
                            border: '0.5px solid #bfdbfe',
                            borderRadius: 6,
                            padding: '3px 8px',
                            fontSize: 12,
                            color: '#1e40af',
                            maxWidth: 240,
                            textDecoration: 'none',
                          }}
                        >
                          <span
                            style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 200 }}
                            title={f.fileName}
                          >
                            {f.fileName}
                          </span>
                        </a>
                      ))}
                    </div>
                  </div>
                )}
              </Field>

              {/* File upload */}
              <Field label="แนบไฟล์" alignTop>
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept="image/*,.pdf,.doc,.docx,.xls,.xlsx"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    addFiles(e.target.files)
                    ;(e.target as HTMLInputElement).value = ''
                  }}
                />

                {/* Drop zone */}
                <div
                  onClick={() => fileInputRef.current?.click()}
                  onDragOver={(e) => { e.preventDefault(); setIsDragging(true) }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={(e) => { e.preventDefault(); setIsDragging(false); addFiles(e.dataTransfer.files) }}
                  style={{
                    border: `1.5px dashed ${isDragging ? '#2563eb' : '#bfdbfe'}`,
                    borderRadius: 8,
                    padding: '8px 14px',
                    cursor: 'pointer',
                    background: isDragging ? '#eff6ff' : '#f8faff',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    transition: 'all 0.15s',
                  }}
                >
                  <UploadOutlined style={{ color: '#2563eb', fontSize: 16, flexShrink: 0 }} />
                  <div>
                    <div style={{ fontSize: 13, color: '#1e40af' }}>
                      คลิกเลือกไฟล์ หรือลากไฟล์มาวางที่นี่
                    </div>
                    <div style={{ fontSize: 11, color: '#9ca3af', marginTop: 1 }}>
                      รองรับ JPG, PDF, DOC, XLS — เลือกได้หลายไฟล์พร้อมกัน
                    </div>
                  </div>
                </div>

                {/* Existing attachments (edit mode) */}
                {existingAttachments.length > 0 && (
                  <div style={{ marginTop: 8, display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {existingAttachments.map((f) => (
                      <a
                        key={f.file_path}
                        href={resolveFileUrl(f.file_path)}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 5,
                          background: '#f0f5ff',
                          border: '0.5px solid #bfdbfe',
                          borderRadius: 6,
                          padding: '3px 8px',
                          fontSize: 12,
                          color: '#1e40af',
                          maxWidth: 240,
                          textDecoration: 'none',
                        }}
                      >
                        <span
                          style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 200 }}
                          title={f.file_name}
                        >
                          {f.file_name}
                        </span>
                        {canRemoveExistingAttachments && (
                          <DeleteOutlined
                            style={{ color: '#93c5fd', cursor: 'pointer', flexShrink: 0 }}
                            onClick={(e) => {
                              e.preventDefault()
                              e.stopPropagation()
                              setExistingAttachments((prev) => prev.filter((x) => x.file_path !== f.file_path))
                            }}
                          />
                        )}
                      </a>
                    ))}
                  </div>
                )}

                {/* Memo attachments (read-only — owned by the linked Memo, not this PR) */}
                {memoAttachments.length > 0 && (
                  <div style={{ marginTop: 8 }}>
                    <div style={{ fontSize: 11, color: '#60a5fa', marginBottom: 4 }}>
                      ไฟล์แนบจาก Memo
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {memoAttachments.map((f) => (
                        <a
                          key={f.file_path}
                          href={resolveFileUrl(f.file_path)}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 5,
                            background: '#f0f5ff',
                            border: '0.5px solid #bfdbfe',
                            borderRadius: 6,
                            padding: '3px 8px',
                            fontSize: 12,
                            color: '#1e40af',
                            maxWidth: 240,
                            textDecoration: 'none',
                          }}
                        >
                          <span
                            style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 200 }}
                            title={f.file_name}
                          >
                            {f.file_name}
                          </span>
                        </a>
                      ))}
                    </div>
                  </div>
                )}

                {/* File pills */}
                {attachedFiles.length > 0 && (
                  <div style={{ marginTop: 8, display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {attachedFiles.map((f) => (
                      <div
                        key={f.uid}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 5,
                          background: '#eff6ff',
                          border: '0.5px solid #bfdbfe',
                          borderRadius: 6,
                          padding: '3px 8px',
                          fontSize: 12,
                          color: '#1e40af',
                          maxWidth: 240,
                        }}
                      >
                        <span
                          style={{
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                            maxWidth: 160,
                          }}
                          title={f.name}
                        >
                          {f.name}
                        </span>
                        <span style={{ color: '#9ca3af', flexShrink: 0 }}>{formatSize(f.size)}</span>
                        <DeleteOutlined
                          style={{ color: '#93c5fd', cursor: 'pointer', flexShrink: 0 }}
                          onClick={() => {
                            attachmentsRef.current = attachmentsRef.current.filter((x) => x.uid !== f.uid)
                            setAttachedFiles([...attachmentsRef.current])
                          }}
                        />
                      </div>
                    ))}
                  </div>
                )}
              </Field>
            </Col>
          </Row>
        </Card>

        <PRItemsTable
          ref={itemsTableRef}
          onItemsChange={setLineItems}
          initialItems={initialLineItems}
          remark={remark}
          onRemarkChange={setRemark}
          jobTypeCode={jobTypeCode}
          projectCode={projectCode}
          orderType={orderType}
          highlightMissingCost={highlightMissingCost}
        />

        {/* ── Action bar — merged row: พิมพ์/กลับหน้าหลัก on the left,
            บันทึกร่าง/ส่งใบขอซื้อ on the right (previously two separate rows,
            print/back rendered inside PRItemsTable) ── */}
        <Card style={{ ...cardStyle, marginTop: 16 }}>
          <div
            className="pr-action-bar"
            style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}
          >
            <Space wrap>
              <Tooltip title={prNumber ? undefined : 'บันทึกก่อนจึงจะพิมพ์ได้'}>
                <Button
                  icon={<PrinterOutlined />}
                  disabled={!prNumber}
                  onClick={() => handlePrintCurrent(itemsTableRef.current?.getPrintItems() ?? [])}
                >
                  พิมพ์
                </Button>
              </Tooltip>
              <Button type="primary"
                icon={<RollbackOutlined />}
                onClick={() => {
                  navigate(isEdit ? `/pr/${id}` : '/pr/history')
                }}
              >
                กลับหน้าหลัก
              </Button>
            </Space>
            <Space wrap>
              {isEdit ? (
                <PermissionButton
                  menuCode={MENU_CODE}
                  action="write"
                  type="primary"
                  icon={<SaveOutlined />}
                  loading={submitting}
                  disabled={submitting || !!editBlockedMessage}
                  onClick={() => handleSubmit('DRAFT')}
                >
                  บันทึกและส่งขออนุมัติ
                </PermissionButton>
              ) : (
                <>
                  <PermissionButton
                    menuCode={MENU_CODE}
                    action="write"
                    icon={<SaveOutlined />}
                    loading={submitting}
                    disabled={submitting}
                    onClick={() => handleSubmit('DRAFT')}
                    style={{ background: '#6b7280', borderColor: '#6b7280', color: '#fff' }}
                  >
                    บันทึกร่าง
                  </PermissionButton>
                  <PermissionButton
                    menuCode={MENU_CODE}
                    action="write"
                    type="primary"
                    icon={<SendOutlined />}
                    loading={submitting}
                    disabled={submitting}
                    onClick={() => handleSubmit('SUBMIT')}
                  >
                    ส่งใบขอซื้อ
                  </PermissionButton>
                </>
              )}
            </Space>
          </div>
        </Card>
      </Form>
      )}
      </div>

      {/* ── Right: Memo Sidebar ── */}
      <MemoSidebarPanel
        open={memoOpen}
        onClose={() => setMemoOpen(false)}
        selectedMemoId={selectedMemo?.id}
        // Once the PR is saved its memo_id is fixed (backend rule): open straight into it.
        lockedMemoId={prId != null ? (selectedMemo?.id ? Number(selectedMemo.id) : linkedMemoId) : null}
        // A saved PR's own lines must not be reported as "taken" (taken = another saved PR).
        excludePrId={prId}
        formMemoLineIds={lineItems.filter((l) => l.memo_line_id != null).map((l) => Number(l.memo_line_id))}
        refreshKey={panelRefreshKey}
        selectedPdId={selectedPd?.id ?? null}
        onSelectPD={isEdit || prId != null ? undefined : (pd, pdLines) => {
          const apply = () => {
            // like picking a Memo: the PR follows the Memo PD's project (and job)
            setSelectedMemo(null)
            form.setFieldValue('memo_id', undefined)
            form.setFieldValue('memo_no_ref', undefined)
            setSelectedPd(pd)
            form.setFieldValue('project_code', pd.project_code)
            if (pd.job_code && !isOhOrderType(form.getFieldValue('order_type'))) form.setFieldValue('job_code', pd.job_code)
            // the lines ticked in the panel become PR lines (replaces earlier Memo PD lines)
            itemsTableRef.current?.addPdLines(pdLines.map((l) => ({ id: l.id, mat_code: l.mat_code, mat_name: l.mat_name, qty: l.qty, unit: l.unit })))
          }
          if (selectedMemo) confirmDropMemoLines(apply); else apply()
        }}
        onApply={(memo, memoLines, removeIds) => {
          // Memo-derived lines the user unticked (confirms first if a material/qty was set).
          if (removeIds.length > 0) itemsTableRef.current?.removeMemoLinesByIds(removeIds)
          if (memoLines.length === 0) return
          const addLines = () => itemsTableRef.current?.addMemoLines(memoLines)
          // A saved PR cannot change its memo_id (backend rule) — just add lines.
          if (isEdit || prId != null) { addLines(); return }
          // Switching to a different Memo drops Memo-derived lines (after confirm).
          if (!selectedMemo || String(selectedMemo.id) !== String(memo.id)) {
            confirmDropMemoLines(() => { applyMemoSelection(memo); addLines() })
          } else {
            addLines()
          }
        }}
      />

      {printData && (
        <PRPrint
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

export default PRCreatePage
