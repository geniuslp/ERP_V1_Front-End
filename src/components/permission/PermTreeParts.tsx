import React, { useCallback, useMemo, useState } from 'react'
import { Button, Select, Space } from 'antd'
import { CaretDownOutlined, CaretRightOutlined } from '@ant-design/icons'

// Shared pieces of the permission matrix grids (role / department / user): module + sub-group header rows with a
// collapse caret and a running number, a "menu group" filter and expand / collapse all. The sidebar's own tree is the
// source: Module (1) › sub-group (1.1) › menu (1.1.1); a menu directly under the module is numbered 1.1.

const headerCell: React.CSSProperties = { border: '1px solid #e8e8e8', position: 'sticky', left: 0, cursor: 'pointer', userSelect: 'none' }

export const ModuleHeaderRow: React.FC<{
  label: string; no: number; colSpan: number; collapsed: boolean; onToggle: () => void
}> = ({ label, no, colSpan, collapsed, onToggle }) => (
  <tr onClick={onToggle}>
    <td colSpan={colSpan} style={{ ...headerCell, padding: '6px 12px', fontSize: 12, fontWeight: 600, color: 'var(--text-accent)', background: 'var(--bg-accent)' }}>
      {collapsed ? <CaretRightOutlined /> : <CaretDownOutlined />} <span style={{ marginLeft: 4 }}>{no}. {label}</span>
    </td>
  </tr>
)

export const SubGroupHeaderRow: React.FC<{
  label: string; no: string; colSpan: number; collapsed: boolean; onToggle: () => void
}> = ({ label, no, colSpan, collapsed, onToggle }) => (
  <tr onClick={onToggle}>
    <td colSpan={colSpan} style={{ ...headerCell, padding: '5px 12px 5px 24px', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', background: '#f3f6fb', borderLeft: '3px solid #91a7c7' }}>
      {collapsed ? <CaretRightOutlined /> : <CaretDownOutlined />} <span style={{ marginLeft: 4 }}>{no} {label}</span>
    </td>
  </tr>
)

interface NumItem { id: number; subGroup?: string | null }

/** Numbers for one module's rows: sub-group "m.s" and menu "m.s.n" (menu directly under the module: "m.n"). */
export function numberModule(moduleNo: number, items: NumItem[]): { subNo: Map<string, string>; leafNo: Map<number, string> } {
  const subNo = new Map<string, string>()
  const leafNo = new Map<number, string>()
  const counters = new Map<string, number>() // key = sub-group name ('' = directly under the module)
  let subCount = 0
  let directCount = 0
  for (const it of items) {
    const key = it.subGroup ?? ''
    if (key && !subNo.has(key)) subNo.set(key, `${moduleNo}.${++subCount}`)
    const n = (counters.get(key) ?? 0) + 1
    counters.set(key, n)
    if (key) leafNo.set(it.id, `${subNo.get(key)}.${n}`)
    else leafNo.set(it.id, `${moduleNo}.${++directCount}`)
  }
  return { subNo, leafNo }
}

export interface PermTreeView {
  moduleFilter: number | undefined
  setModuleFilter: (v: number | undefined) => void
  isCollapsed: (key: string) => boolean
  toggle: (key: string) => void
  collapseAll: (keys: string[]) => void
  expandAll: () => void
}

export const moduleKey = (moduleId: number) => `m:${moduleId}`
export const subKey = (moduleId: number, sub: string) => `s:${moduleId}:${sub}`

export function usePermTreeView(): PermTreeView {
  const [moduleFilter, setModuleFilter] = useState<number | undefined>(undefined)
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const toggle = useCallback((key: string) => setCollapsed((prev) => {
    const next = new Set(prev)
    if (next.has(key)) next.delete(key); else next.add(key)
    return next
  }), [])
  const collapseAll = useCallback((keys: string[]) => setCollapsed(new Set(keys)), [])
  const expandAll = useCallback(() => setCollapsed(new Set()), [])
  const isCollapsed = useCallback((key: string) => collapsed.has(key), [collapsed])
  return useMemo(() => ({ moduleFilter, setModuleFilter, isCollapsed, toggle, collapseAll, expandAll }),
    [moduleFilter, isCollapsed, toggle, collapseAll, expandAll])
}

/** Menu-group filter + expand / collapse all, shown above a grid. `modules` = every top-level group (unfiltered, in order). */
export const PermTreeToolbar: React.FC<{
  modules: { id: number; label: string }[]; view: PermTreeView; allKeys: string[]
}> = ({ modules, view, allKeys }) => (
  <Space wrap style={{ marginBottom: 12 }}>
    <Select
      allowClear showSearch optionFilterProp="label" style={{ width: 260 }} placeholder="กรองเมนูใหญ่ (ทั้งหมด)"
      value={view.moduleFilter} onChange={(v) => view.setModuleFilter(v)}
      options={modules.map((m, i) => ({ value: m.id, label: `${i + 1}. ${m.label}` }))}
    />
    <Button onClick={view.expandAll}>ขยายทั้งหมด</Button>
    <Button onClick={() => view.collapseAll(allKeys)}>ย่อทั้งหมด</Button>
  </Space>
)
