import React from 'react'
import type { PermField } from '@/types/permission.types'

type AnyPerm = {
  can_read: boolean | null
  can_write: boolean | null
  can_update: boolean | null
  can_delete: boolean | null
}

interface PermissionCellProps {
  perm: AnyPerm
  changed?: boolean   // kept for backward compat — no longer drives background
  readonly?: boolean
  highlight?: boolean
  lockedFields?: Partial<Record<PermField, boolean>>
  overriddenOffFields?: Partial<Record<PermField, boolean>>
  onToggle?: (field: PermField, value: boolean) => void
  // Stable-callback variant for big grids: pass the same `onToggleAt` function to every cell plus the
  // cell's own ids, so React.memo can skip cells whose data did not change (an inline
  // `(f, v) => handle(role.id, menu.id, f, v)` closure is a new function on every render).
  onToggleAt?: (rowId: number, colId: number, field: PermField, value: boolean) => void
  rowId?: number
  colId?: number
  // Dept/Role columns keep the "W/U/D require R" rule; the Custom/User tab
  // sets this to false so admins can grant an override independently of
  // read, relying on handleToggle's auto-enable-read cascade instead.
  enforceReadDependency?: boolean
}

const FIELD_META: { field: PermField; key: keyof AnyPerm; tooltip: string }[] = [
  { field: 'read',   key: 'can_read',   tooltip: 'Read (อ่าน)' },
  { field: 'write',  key: 'can_write',  tooltip: 'Write (สร้าง)' },
  { field: 'update', key: 'can_update', tooltip: 'Update (แก้ไข)' },
  { field: 'delete', key: 'can_delete', tooltip: 'Delete (ลบ)' },
]

const LOCKED_ON = 'มี Custom override เป็น true ที่ระดับผู้ใช้ และได้รับสิทธิ์นี้จากแผนก/ตำแหน่งอยู่แล้วด้วย'
const LOCKED_OFF = 'ยังไม่มี Custom override ที่ระดับผู้ใช้ — ได้รับสิทธิ์นี้จากแผนก/ตำแหน่งอยู่แล้ว (ค่าจริงในระดับผู้ใช้ยังเป็น false)'
const OVERRIDDEN_OFF = 'ปิดใช้งานเพิ่มเติมจากค่าเริ่มต้นของแผนก'

// Native <input type="checkbox"> + title (instead of antd Checkbox wrapped in Tooltip): a matrix has
// tens of thousands of these, and the antd components cost far more to mount, update and hover.
// Colours / dimming / outlines live in index.css (.perm-cb*), not in per-cell inline styles.
const PermissionCell: React.FC<PermissionCellProps> = ({
  perm, readonly, highlight, lockedFields, overriddenOffFields, onToggle, onToggleAt, rowId, colId,
  enforceReadDependency = true,
}) => {
  const inner = (
    <div className={highlight ? 'perm-cell perm-cell-highlight' : 'perm-cell'}>
      {FIELD_META.map(({ field, key, tooltip }) => {
        const raw = perm[key]
        const checked = Boolean(raw)
        const locked = Boolean(lockedFields?.[field])

        if (locked) {
          return (
            <span key={field} className="perm-cb-wrap" title={checked ? LOCKED_ON : LOCKED_OFF}>
              <input
                type="checkbox"
                className={`perm-cb perm-cb-${field} perm-cb-locked${checked ? '' : ' perm-cb-dim'}`}
                checked={checked}
                disabled
                readOnly
              />
            </span>
          )
        }

        const dimmed = raw === null || (enforceReadDependency && field !== 'read' && !perm.can_read)
        const overriddenOff = Boolean(overriddenOffFields?.[field])

        return (
          <span key={field} className="perm-cb-wrap" title={overriddenOff ? OVERRIDDEN_OFF : tooltip}>
            <input
              type="checkbox"
              className={`perm-cb perm-cb-${field}${dimmed ? ' perm-cb-dim' : ''}${overriddenOff ? ' perm-cb-off' : ''}`}
              checked={checked}
              disabled={!readonly && dimmed}
              onChange={(e) => {
                if (onToggleAt) onToggleAt(rowId as number, colId as number, field, e.target.checked)
                else onToggle?.(field, e.target.checked)
              }}
            />
          </span>
        )
      })}
    </div>
  )

  if (readonly) {
    return (
      <div style={{ opacity: 0.5, pointerEvents: 'none' }}>
        {inner}
      </div>
    )
  }

  return inner
}

function shallowSame(a?: Partial<Record<PermField, boolean>>, b?: Partial<Record<PermField, boolean>>): boolean {
  if (a === b) return true
  if (!a || !b) return !a && !b
  return a.read === b.read && a.write === b.write && a.update === b.update && a.delete === b.delete
}

// Compares by value (the four flags, locked / overridden maps), so a cell only re-renders when what it
// shows changed, not whenever its parent hands it a fresh `perm` object.
function samePermProps(p: PermissionCellProps, n: PermissionCellProps): boolean {
  return (
    p.perm.can_read === n.perm.can_read &&
    p.perm.can_write === n.perm.can_write &&
    p.perm.can_update === n.perm.can_update &&
    p.perm.can_delete === n.perm.can_delete &&
    p.readonly === n.readonly &&
    p.highlight === n.highlight &&
    p.enforceReadDependency === n.enforceReadDependency &&
    p.onToggle === n.onToggle &&
    p.onToggleAt === n.onToggleAt &&
    p.rowId === n.rowId &&
    p.colId === n.colId &&
    shallowSame(p.lockedFields, n.lockedFields) &&
    shallowSame(p.overriddenOffFields, n.overriddenOffFields)
  )
}

export default React.memo(PermissionCell, samePermProps)
