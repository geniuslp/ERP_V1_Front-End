import axios from 'axios'
import type { POListResponse, PODetailResponse, POLineItemsResponse } from '@/types/po'
import type { POData } from '@/pages/po/PurchaseOrderPrint'

const BASE_URL = (import.meta as any).env?.VITE_API_URL

const authHeader = (token: string) => ({
  Authorization: `Bearer ${token}`,
  'Cache-Control': 'no-cache',
})

export const poApprovalService = {
  
  getList: (
    token: string,
    params: {
      status?: string
      page?: number
      // Matches the backend's actual pagination param name — confirmed by
      // POListResponse.data.page_size, which is what GET /po echoes back in
      // its response. The previous "limit" name was silently ignored (the
      // backend defaulted its own page size instead), masking any UI page-
      // size-changer as fully broken.
      page_size?: number
      my?: boolean
      // Approval list only: restrict to documents assigned to the current approver.
      my_approvals?: boolean
      po_no?: string
      flagged?: boolean // only flagged POs
      supplier?: string
      // Part of the project code or name.
      project?: string
      created_by_name?: string
      order_type?: string
      // Matches po_no or the pr_no of any linked PR (ILIKE).
      search?: string
    } = {},
  ) =>
    axios.get<POListResponse>(`${BASE_URL}/po`, {
      headers: authHeader(token),
      params,
    }),

  // forApproval: only the approval detail page sets it (backend 403s non-assigned approvers).
  getDetail: (token: string, id: number | string, opts: { forApproval?: boolean } = {}) =>
    axios.get<PODetailResponse>(`${BASE_URL}/po/${id}`, {
      headers: authHeader(token),
      params: opts.forApproval ? { for_approval: true } : undefined,
    }),

  approve: (token: string, id: number | string) =>
    // Generic engine: also writes po_status_log + approval_request (the legacy PUT /po/:id/approve only flipped the status).
    axios.put(`${BASE_URL}/approval/PO/${id}/approve`, {}, {
      headers: authHeader(token),
    }),

  reject: (token: string, id: number | string, reason: string) =>
    axios.put(`${BASE_URL}/po/${id}/reject`, { reason }, {
      headers: authHeader(token),
    }),

  cancel: (token: string, id: number | string) =>
    axios.put(`${BASE_URL}/po/${id}/cancel`, {}, {
      headers: authHeader(token),
    }),

  getPrintData: (token: string, id: number | string) =>
    axios.get<{ data: POData }>(`${BASE_URL}/po/${id}/print-data`, {
      headers: authHeader(token),
    }),

  getLineItems: (
    token: string,
    params: {
      date_from?: string
      date_to?: string
      po_no?: string
      mat_code?: string
      requested_by?: number
      job_code?: string
      project_code?: string
      receiving_status?: string
      head_subgroup_id?: number
      cost_subgroup_id?: number
      page?: number
      page_size?: number
    } = {},
  ) =>
    axios.get<POLineItemsResponse>(`${BASE_URL}/po/line-items`, {
      headers: authHeader(token),
      params,
    }),
}
