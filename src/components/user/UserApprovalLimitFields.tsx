import React from 'react'
import { Checkbox, Form, InputNumber } from 'antd'

// Approval limit per user (before VAT and WHT). 0 = cannot approve; "ไม่จำกัด" is stored as null.
// The user must also be an approver in the Approval Matrix.
export const APPROVAL_LIMIT_FIELDS = [
  { docType: 'PO', label: 'วงเงินอนุมัติ PO', amount: 'poLimit', unlimited: 'poUnlimited' },
  { docType: 'PETTY_CASH', label: 'วงเงินอนุมัติ Petty Cash', amount: 'pcLimit', unlimited: 'pcUnlimited' },
  { docType: 'WO', label: 'วงเงินอนุมัติ WO', amount: 'woLimit', unlimited: 'woUnlimited' },
] as const

type Row = { doc_type: string; max_amount: number | null }

/** API rows -> form values; a doc type with no row is 0. */
export const limitsToForm = (rows: Row[]): Record<string, number | boolean> =>
  Object.fromEntries(APPROVAL_LIMIT_FIELDS.flatMap((f) => {
    const row = rows.find((r) => r.doc_type === f.docType)
    return [[f.amount, row?.max_amount ?? 0], [f.unlimited, row ? row.max_amount === null : false]]
  }))

export const formToLimits = (values: any): Row[] =>
  APPROVAL_LIMIT_FIELDS.map((f) => ({ doc_type: f.docType, max_amount: values[f.unlimited] ? null : values[f.amount] ?? 0 }))

const LimitRow: React.FC<{ field: (typeof APPROVAL_LIMIT_FIELDS)[number] }> = ({ field }) => {
  const unlimited = Form.useWatch(field.unlimited)

  return (
    <Form.Item label={`${field.label} (ก่อน VAT และหัก ณ ที่จ่าย)`} style={{ marginBottom: 12 }}>
      <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
        <Form.Item name={field.amount} initialValue={0} noStyle>
          <InputNumber<number>
            min={0}
            precision={2}
            placeholder="0.00"
            disabled={unlimited}
            style={{ flex: 1 }}
            formatter={(v, info) => {
              if (info.userTyping) return info.input
              if (v === undefined || `${v}` === '') return ''
              return Number(v).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
            }}
            parser={(v) => Number((v ?? '').replace(/,/g, ''))}
          />
        </Form.Item>
        <Form.Item name={field.unlimited} valuePropName="checked" initialValue={false} noStyle>
          <Checkbox>ไม่จำกัด</Checkbox>
        </Form.Item>
      </div>
    </Form.Item>
  )
}

const UserApprovalLimitFields: React.FC = () => (
  <>
    {APPROVAL_LIMIT_FIELDS.map((f) => <LimitRow key={f.docType} field={f} />)}
  </>
)

export default UserApprovalLimitFields
