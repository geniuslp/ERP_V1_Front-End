// Tooltip text for the disabled Edit button; lists PO numbers when known and
// falls back to the generic message when the API sent none.
export const poLinkedTooltip = (poNos: string) =>
  poNos ? `ไม่สามารถแก้ไขได้ มี PO ผูกอยู่: ${poNos}` : PO_LINKED_EDIT_BLOCKED_MESSAGE

export const PO_LINKED_EDIT_BLOCKED_MESSAGE =
  'มี PO ผูกกับ PR นี้อยู่ ไม่สามารถแก้ไขได้ กรุณายกเลิกหรือปลด PO ก่อน'

// Same for a PR that a live work order took: the backend 409s every edit / reopen / delete until the WO is cancelled.
export const woLinkedTooltip = (woNos: string) =>
  woNos ? `ไม่สามารถแก้ไขได้ มี WO ผูกอยู่: ${woNos} กรุณายกเลิก WO ก่อน` : 'มี WO ผูกกับ PR นี้อยู่ ไม่สามารถแก้ไขได้ กรุณายกเลิก WO ก่อน'
