import React from 'react'
import { Tag } from 'antd'

export type ICDocType = 'RECEIVE' | 'RETURN' | 'ISSUE' | 'TRANSFER' | 'PETTY_CASH'

// Prefer the API's doc_type; otherwise derive from the stock transaction's ref_doc_type.
// Never derive from the document-number prefix.
export const resolveICDocType = (docType?: string | null, refDocType?: string | null): ICDocType | null => {
  if (docType === 'RECEIVE' || docType === 'RETURN' || docType === 'ISSUE' || docType === 'TRANSFER') return docType
  if (refDocType === 'PO') return 'RECEIVE'
  if (refDocType === 'PO_RETURN') return 'RETURN'
  if (refDocType === 'PETTY_CASH') return 'PETTY_CASH' // ใบเบิกเงินสดย่อย line marked เข้าคลัง
  return null
}

export const IC_DOC_TYPE_STYLE: Record<ICDocType, { label: string; color: string; bg: string; border: string }> = {
  RECEIVE: { label: 'PO Receive', color: '#2563eb', bg: '#eff6ff', border: '#bfdbfe' },
  RETURN: { label: 'PO Return', color: '#d97706', bg: '#fffbeb', border: '#fde68a' },
  ISSUE: { label: 'Issue', color: '#0e7490', bg: '#ecfeff', border: '#a5f3fc' },
  TRANSFER: { label: 'Transfer', color: '#7c3aed', bg: '#f5f3ff', border: '#ddd6fe' },
  PETTY_CASH: { label: 'เบิกเงินสดย่อย', color: '#16a34a', bg: '#f0fdf4', border: '#bbf7d0' },
}

interface Props {
  docType?: string | null
  refDocType?: string | null
  style?: React.CSSProperties
}

const ICDocTypeTag: React.FC<Props> = ({ docType, refDocType, style }) => {
  const type = resolveICDocType(docType, refDocType)
  if (!type) return null
  const s = IC_DOC_TYPE_STYLE[type]
  return (
    <Tag style={{ margin: 0, color: s.color, background: s.bg, borderColor: s.border, ...style }}>{s.label}</Tag>
  )
}

export default ICDocTypeTag
