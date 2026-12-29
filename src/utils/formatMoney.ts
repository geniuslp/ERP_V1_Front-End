// Money for list tables: 2 decimals + thousands separators. Accepts numbers or numeric strings
// (some endpoints serialize NUMERIC columns as strings); null/undefined/NaN → '-'.
export const formatMoney = (v?: number | string | null): string => {
  if (v == null || v === '') return '-'
  const n = Number(v)
  return Number.isNaN(n) ? '-' : n.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

// InputNumber formatters for line fields that start at 0: a 0 shows as an empty box (placeholder "0"), so clearing a
// field does not put the 0 back under the cursor; while typing, exactly what was typed is kept ("0.", "3.50").
type TypingInfo = { userTyping: boolean; input: string }
export const blankZero = (v: number | string | undefined, info: TypingInfo): string => {
  if (info.userTyping) return info.input
  return Number(v) === 0 ? '' : `${v ?? ''}`
}
// same, with thousand separators on the integer part
export const blankZeroGrouped = (v: number | string | undefined, info: TypingInfo): string => {
  const [int, ...rest] = blankZero(v, info).replace(/,/g, '').split('.')
  return [int.replace(/\B(?=(\d{3})+(?!\d))/g, ','), ...rest].join('.')
}
