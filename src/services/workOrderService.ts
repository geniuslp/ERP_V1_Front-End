import axios from 'axios'
import type {
  WOListItem, WOListParams, WOListResult, WorkOrder, WorkOrderPayload, WOPaymentConditions,
  WOAvailablePR, WOPRSource,
} from '@/types/workOrder'

const BASE_URL = (import.meta as any).env?.VITE_API_URL

const authHeader = (token: string) => ({ Authorization: `Bearer ${token}` })

// Backend wraps list responses in a pagination envelope: { success, data: { data: [...], total, page, page_size } }
// — same convention as /po, /requisition, etc. Falls back to a bare array for safety.
const unwrapListEnvelope = (resData: any): any[] => {
  if (Array.isArray(resData)) return resData
  const payload = resData?.data
  if (Array.isArray(payload)) return payload
  if (Array.isArray(payload?.data)) return payload.data
  return []
}

const unwrapPaginationMeta = (resData: any, fallbackPage: number, fallbackPageSize: number) => {
  const payload = resData?.data
  const total = Number(payload?.total ?? unwrapListEnvelope(resData).length)
  const page = Number(payload?.page ?? fallbackPage)
  const pageSize = Number(payload?.page_size ?? fallbackPageSize)
  const totalPages = Number(payload?.total_pages ?? Math.max(1, Math.ceil(total / pageSize)))
  return { total, page, pageSize, totalPages }
}

export const workOrderService = {
  list: async (token: string, params: WOListParams): Promise<WOListResult> => {
    const page = params.page ?? 1
    const pageSize = params.page_size ?? 20
    const res = await axios.get(`${BASE_URL}/work-order`, {
      headers: authHeader(token),
      params: {
        wo_no: params.wo_no || undefined,
        project: params.project || undefined,
        job_code: params.job_code || undefined,
        employer_name: params.employer_name || undefined,
        supplier: params.supplier || undefined,
        status: params.status || undefined,
        my_approvals: params.my_approvals ? true : undefined,
        date_from: params.date_from || undefined,
        date_to: params.date_to || undefined,
        page,
        page_size: pageSize,
      },
    })
    const meta = unwrapPaginationMeta(res.data, page, pageSize)
    return { items: unwrapListEnvelope(res.data) as WOListItem[], ...meta }
  },

  // forApproval: only the approval detail view sets it (backend 403s non-assigned approvers).
  get: async (token: string, id: string | number, opts: { forApproval?: boolean } = {}): Promise<WorkOrder> => {
    const res = await axios.get(`${BASE_URL}/work-order/${id}`, {
      headers: authHeader(token),
      params: opts.forApproval ? { for_approval: true } : undefined,
    })
    return res.data?.data ?? res.data
  },

  create: async (token: string, payload: WorkOrderPayload): Promise<WorkOrder> => {
    const res = await axios.post(`${BASE_URL}/work-order`, payload, { headers: authHeader(token) })
    return res.data?.data ?? res.data
  },

  update: async (token: string, id: string | number, payload: WorkOrderPayload): Promise<WorkOrder> => {
    const res = await axios.put(`${BASE_URL}/work-order/${id}`, payload, { headers: authHeader(token) })
    return res.data?.data ?? res.data
  },

  // Edit after approval: reason is mandatory; backend moves the WO to PENDING_REAPPROVAL.
  editApproved: async (token: string, id: string | number, payload: Partial<WorkOrderPayload>, reason: string): Promise<WorkOrder> => {
    const res = await axios.put(`${BASE_URL}/work-order/${id}/edit-approved`, { ...payload, reason }, { headers: authHeader(token) })
    return res.data?.data ?? res.data
  },

  // WO has no approve/reject route of its own: both go through the generic, config-driven engine
  // (PUT /approval/WO/:id/approve|reject — approver scope + approval_request, see generic_approval.go).
  // The reject reason is sent as `comments` and kept in work_order_status_log.remarks.
  approve: async (token: string, id: string | number): Promise<void> => {
    await axios.put(`${BASE_URL}/approval/WO/${id}/approve`, {}, { headers: authHeader(token) })
  },

  reject: async (token: string, id: string | number, reason: string): Promise<void> => {
    await axios.put(`${BASE_URL}/approval/WO/${id}/reject`, { comments: reason }, { headers: authHeader(token) })
  },

  // Approved PRs (COMPLETED) of type PO/WO or WO that no live work order uses yet. woId keeps the PR
  // already linked to the WO being edited in the list.
  getAvailablePRs: async (token: string, woId?: string | number): Promise<WOAvailablePR[]> => {
    const res = await axios.get(`${BASE_URL}/work-order/available-prs`, {
      headers: authHeader(token),
      params: woId ? { wo_id: woId } : undefined,
    })
    const payload = res.data?.data ?? res.data
    return Array.isArray(payload) ? payload : []
  },

  // PR header + lines (GET /pr/:id) — the pieces a WO pulls from it.
  getPRSource: async (token: string, prId: number): Promise<WOPRSource> => {
    const res = await axios.get(`${BASE_URL}/pr/${prId}`, { headers: authHeader(token) })
    const raw = res.data?.data ?? res.data
    return {
      pr_id: Number(raw.id ?? prId),
      pr_no: raw.pr_no,
      project_code: raw.project_code ?? null,
      job_code: raw.job_code ?? null,
      files: Array.isArray(raw.attachments?.pr) ? raw.attachments.pr : [],
      lines: (Array.isArray(raw.lines) ? raw.lines : []).map((l: any) => ({
        cost_code: l.cost_code ?? null,
        mat_name: l.mat_name ?? null,
        spec_name: l.spec_name ?? null,
        unit_name: l.unit_name ?? null,
        qty_requested: Number(l.qty_requested) || 0,
        remarks: l.remarks ?? null,
      })),
    }
  },

  getPaymentConditions: async (token: string, woId: string | number): Promise<WOPaymentConditions> => {
    const res = await axios.get(`${BASE_URL}/work-order/${woId}/payment-conditions`, { headers: authHeader(token) })
    const payload = res.data?.data ?? res.data
    return {
      installments: payload?.installments ?? [],
      retentions: payload?.retentions ?? [],
      penalties: payload?.penalties ?? [],
    }
  },

  updatePaymentConditions: async (token: string, woId: string | number, payload: WOPaymentConditions): Promise<void> => {
    await axios.post(`${BASE_URL}/work-order/${woId}/payment-conditions`, payload, { headers: authHeader(token) })
  },
}
