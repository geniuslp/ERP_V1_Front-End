import { useMemo } from 'react'
import { usePermissionContext } from '@/contexts/PermissionContext'
import type { PermMenu } from '@/types/permission.types'

// Menu data for the top navigation bar. Same source and rules as SidebarMenu.tsx (kept unused for
// rollback): the GET /menus tree already filtered per user, ordered by `order`.

export interface NavNode extends PermMenu {
  children: NavNode[]
  // The user has no permission for this entry: it is still listed, but greyed out and not clickable.
  noAccess?: boolean
}

export const NO_ACCESS_TITLE = 'ไม่มีสิทธิ์เข้าถึงเมนูนี้'

// Frontend-only override shared with the sidebar: these entries were consolidated into the history pages.
const HIDDEN_MENU_CODES = ['MENU_PR_STATUS', 'MENU_PO_STATUS', 'MENU_IC_PO_RECEIVE', 'MENU_IC_PO_RETURN']
// Top-level groups role-locked to ADMIN_CENTER (mirrors the RequireRole route guards).
const ADMIN_CENTER_ONLY_MENU_CODES = ['MENU_ADMIN', 'MENU_SYSTEM']
// CREATE routes are guarded with action="write", so the nav gates on the same action.
const isCreateMenu = (menuCode: string) => menuCode.endsWith('_CREATE')

// Children whose route needs a :param and has no standalone target — shown disabled, like the sidebar did.
export const PARAM_REQUIRED_MENU_CODES = ['MENU_IC_PO_RECEIVE', 'MENU_IC_PO_RETURN']

// "รายงาน OF" pages that are listed in the menu but not built yet: shown greyed out, not clickable.
// Remove a code from this list when its page is added (the route already has to exist in App.tsx).
export const COMING_SOON_MENU_CODES = ['MENU_OF_RPT_PR_ITEMS', 'MENU_OF_RPT_PETTY_CASH', 'MENU_OF_RPT_DELETED', 'MENU_MEMO_RPT_ALL', 'MENU_MEMO_RPT_DELETED',
  // เอกสารแจ้งซ่อม 5.2–5.5 (only 5.1 is built)
  'MENU_REPAIR_ANALYSIS', 'MENU_REPAIR_PARTS', 'MENU_REPAIR_HANDOVER', 'MENU_REPAIR_PM',
  // Memo x.2 (Production): menu entries only, pages not built yet (x.1 Project = the existing memo pages)
  // (1.2 MENU_MEMO_PD_CREATE and 2.2 MENU_MEMO_PD_LIST have pages now — migrations 085 / 088 set their paths; 3.2 MENU_MEMO_PD_APPROVAL too, migration 093)
  // PM (Project Management): only 1.1 Budget Cost and 7.2 Project Status Overview have pages (they reuse the PO / AP ones)
  'MENU_PM_BUDGET_CONTROL', 'MENU_PM_BUDGET_APPROVE', 'MENU_PM_BUDGET_REVISE',
  'MENU_PM_FORECAST_INCOME', 'MENU_PM_FORECAST_BUDGET', 'MENU_PM_FORECAST_MONTHLY', 'MENU_PM_DEPT_BUDGET',
  'MENU_PM_INQ_CONTROL', 'MENU_PM_INQ_MONITOR', 'MENU_PM_INQ_CASHFLOW', 'MENU_PM_INQ_BILLING', 'MENU_PM_INQ_HO_EXPENSE',
  'MENU_PM_INQ_MAT_PRICE', 'MENU_PM_RPT_ACTUAL_COST', 'MENU_PM_RPT_PURCHASE_COST', 'MENU_PM_RPT_SUMMARY_COST', 'MENU_PM_RPT_CASHFLOW']
export const COMING_SOON_TITLE = 'ยังไม่เปิดใช้งาน'

// Groups shown as one numbered entry whose pages slide out to the side on hover (desktop dropdown).
export const FLYOUT_GROUP_CODES = ['MENU_OF_REPORT', 'MENU_PETTY_CASH_GROUP', 'MENU_MEMO_REPORT', 'master-stock', 'MENU_REPAIR',
  'MENU_MEMO_CREATE_GROUP', 'MENU_MEMO_STATUS_GROUP', 'MENU_MEMO_APPROVAL_GROUP',
  'MENU_PM_BUDGET', 'MENU_PM_MATERIAL', 'MENU_PM_INQUIRY', 'MENU_PM_REPORT']

export function useNavTree() {
  const { can, hasRole, loading, menus } = usePermissionContext()

  const tree = useMemo<NavNode[]>(() => {
    const byParent = new Map<number | null, PermMenu[]>()
    for (const m of menus) {
      if (!m.is_active || HIDDEN_MENU_CODES.includes(m.menu_code)) continue
      const list = byParent.get(m.parent_id) ?? []
      list.push(m)
      byParent.set(m.parent_id, list)
    }

    const build = (parentId: number | null, depth: number, seen: Set<number>): NavNode[] => {
      const out: NavNode[] = []
      for (const m of (byParent.get(parentId) ?? []).slice().sort((a, b) => a.order - b.order)) {
        if (seen.has(m.id)) continue // guard against a parent_id cycle
        if (depth === 0 && ADMIN_CENTER_ONLY_MENU_CODES.includes(m.menu_code) && !hasRole('ADMIN_CENTER')) continue
        const kids = build(m.id, depth + 1, new Set(seen).add(m.id))
        if (byParent.has(m.id)) {
          if (kids.length > 0) out.push({ ...m, children: kids })
        } else {
          // Entries the user cannot open stay in the menu (disabled) instead of disappearing.
          const allowed = isCreateMenu(m.menu_code) ? can(m.menu_code, 'write') : can(m.menu_code, 'read')
          out.push({ ...m, children: [], noAccess: !allowed })
        }
      }
      return out
    }

    // Main menus behave as before: one is listed only when the user can open at least one entry inside it.
    // Inside a listed main menu, the entries they cannot open stay visible but disabled.
    const hasAccess = (n: NavNode): boolean => (n.children.length > 0 ? n.children.some(hasAccess) : !n.noAccess)
    const top = build(null, 0, new Set()).filter(hasAccess)
    // Frontend-only order override inside OF: "อนุมัติใบขอซื้อ" sits right after the PR history entry,
    // i.e. before the petty cash entries (swaps the old 3rd and 4th entries). Other entries keep their order.
    const of = top.find((n) => n.menu_code === 'MENU_PR')
    if (of) {
      const approvalIdx = of.children.findIndex((c) => c.menu_code === 'MENU_PR_APPROVAL')
      const pettyIdx = of.children.findIndex((c) => c.menu_code === 'MENU_PETTY_CASH_CREATE')
      if (approvalIdx > pettyIdx && pettyIdx !== -1) {
        const kids = of.children.slice()
        const [approval] = kids.splice(approvalIdx, 1)
        kids.splice(pettyIdx, 0, approval)
        of.children = kids
      }
    }

    return top
      // Same frontend-only ordering override as the sidebar: Memo before PR.
      .sort((a, b) => {
        if (a.menu_code === 'MENU_MEMO' && b.menu_code === 'MENU_PR') return -1
        if (a.menu_code === 'MENU_PR' && b.menu_code === 'MENU_MEMO') return 1
        return 0
      })
  }, [menus, can, hasRole])

  return { tree, loading }
}

// ── Short labels (display only; the menu data is not changed) ──────────────────────────────────
const SHORT_LABEL_BY_CODE: Record<string, string> = {
  MENU_PR: 'OF',
  MENU_PO: 'PO/WO',
  MENU_IC: 'IC',
  MENU_FINANCE: 'AP',
  MENU_PM: 'PM',
  MENU_ADMIN: 'Admin',
}

const FIRST_THAI = /[฀-๿]/

/** Bar label: code map first, else the part of menu_name before the first Thai character, else the full name. */
export function shortLabel(node: Pick<PermMenu, 'menu_code' | 'menu_name'>): string {
  const mapped = SHORT_LABEL_BY_CODE[node.menu_code]
  if (mapped) return mapped
  const name = node.menu_name ?? ''
  const idx = name.search(FIRST_THAI)
  const head = (idx === -1 ? name : name.slice(0, idx)).trim()
  return head || name.trim()
}

// ── Sub-menu colour groups (colours live in the CSS of TopNavMenu.tsx) ─────────────────────────
// Matched by menu_code PREFIX inside a main menu, first rule wins, so future entries of the same
// kind pick the colour up automatically: PR green, PO amber, WO blue, petty cash purple.
export type NavColor = 'pr' | 'po' | 'wo' | 'petty' | 'memo' | 'ic' | 'budget' | 'stock' | 'of'
// Main menus whose whole dropdown shares one colour (also the fallback for entries no prefix rule matches,
// e.g. IC's "คลัง" whose menu_code is not MENU_-prefixed).
const NAV_ROOT_COLOR: Record<string, NavColor> = { MENU_MEMO: 'memo', MENU_IC: 'ic' }
const NAV_COLOR_RULES: Record<string, { prefix: string; color: NavColor }[]> = {
  MENU_PR: [
    { prefix: 'MENU_PETTY_CASH', color: 'petty' },
    { prefix: 'MENU_OF_', color: 'of' }, // "รายงาน OF" group and its pages
    { prefix: 'MENU_PR', color: 'pr' },
  ],
  MENU_IC: [
    { prefix: 'master-stock', color: 'stock' }, // "คลัง" group (its menu_code is not MENU_-prefixed)
    { prefix: 'MENU_IC_STOCK', color: 'stock' }, // its pages: คลังโครงการ / คลัง Fac / คลัง Asset
  ],
  MENU_PO: [
    { prefix: 'MENU_WO', color: 'wo' },
    { prefix: 'MENU_PO_COST_BUDGET', color: 'budget' }, // must stay before the generic MENU_PO rule
    { prefix: 'MENU_PO', color: 'po' },
  ],
}

export function navColor(rootCode: string, menuCode: string): NavColor | undefined {
  return NAV_COLOR_RULES[rootCode]?.find((r) => menuCode.startsWith(r.prefix))?.color ?? NAV_ROOT_COLOR[rootCode]
}

// ── Numbering ──────────────────────────────────────────────────────────────────────────────────
/** 1, 2, 3... for the clickable entries of ONE main menu, in display order (group headings are not numbered).
 *  Each main menu starts again at 1. */
export function numberLeaves(top: NavNode): Map<string, string> {
  const out = new Map<string, string>()
  let n = 0
  const visit = (nodes: NavNode[]) => {
    for (const c of nodes) {
      if (c.children.length > 0) {
        if (FLYOUT_GROUP_CODES.includes(c.menu_code)) {
          // a flyout group is itself one numbered entry ("7."); its pages are 7.1, 7.2, ...
          const g = ++n
          out.set(c.menu_code, `${g}.`)
          c.children.forEach((x, i) => out.set(x.menu_code, `${g}.${i + 1}`))
        } else visit(c.children)
      } else out.set(c.menu_code, `${++n}.`)
    }
  }
  visit(top.children)
  return out
}

// ── Active route ────────────────────────────────────────────────────────────────────────────────
/** "/ic/projects/:projectId/po-receive" -> "/ic/projects" (the part before ":"), trailing slash removed. */
export const normalizeMenuPath = (p?: string): string => {
  if (!p) return ''
  const head = p.split(':')[0].replace(/\/+$/, '')
  return head
}

export interface ActiveNav {
  leafCode: string | null
  topCode: string | null
}

/** A Memo PD opened for approval (/memo-pd/:id?for_approval=true) belongs to the approval menu, not to /memo-pd (status). */
export function navPathname(pathname: string, search: string): string {
  const forApproval = new URLSearchParams(search).get('for_approval') === 'true'
  return forApproval && /^\/memo-pd\/\d+$/.test(pathname) ? '/memo-pd/approval' : pathname
}

/** Longest menu_path prefix wins, so /po and /po/create never both highlight. */
export function findActive(tree: NavNode[], pathname: string): ActiveNav {
  let best: { leafCode: string; topCode: string; len: number; raw: number } | null = null
  const visit = (nodes: NavNode[], topCode: string | null) => {
    for (const n of nodes) {
      const top = topCode ?? n.menu_code
      if (n.children.length > 0) {
        visit(n.children, top)
        continue
      }
      if (!n.menu_path) continue
      const np = normalizeMenuPath(n.menu_path)
      const matches = np === '' ? pathname === '/' : pathname === np || pathname.startsWith(np + '/')
      if (!matches) continue
      const len = np === '' ? 1 : np.length
      const raw = n.menu_path.length
      if (!best || len > best.len || (len === best.len && raw > best.raw)) {
        best = { leafCode: n.menu_code, topCode: top, len, raw }
      }
    }
  }
  visit(tree, null)
  const b = best as { leafCode: string; topCode: string } | null
  return { leafCode: b?.leafCode ?? null, topCode: b?.topCode ?? null }
}

// ── Persisted item widths (desktop bar, per browser) ───────────────────────────────────────────
export const TOPNAV_WIDTHS_KEY = 'erp.topnav.widths.v1'
export const TOPNAV_WIDTHS_RESET_EVENT = 'erp-topnav-widths-reset'
export const TOPNAV_MIN_WIDTH = 64
export const TOPNAV_MAX_WIDTH = 320

// OF / IC / AP became short labels; widths saved for their old long labels would leave empty space
// next to the text, so those three are dropped once per browser and the items size to their text again.
const SHORT_LABEL_WIDTH_FIX_KEY = 'erp.topnav.widths.shortlabels.v1'
const SHORT_LABEL_CODES = ['MENU_PR', 'MENU_IC', 'MENU_FINANCE']
const EQUAL_WIDTH_KEY = 'erp.topnav.widths.equal.v1'

export function loadTopNavWidths(): Record<string, number> {
  try {
    const raw = window.localStorage.getItem(TOPNAV_WIDTHS_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return {}
    const out: Record<string, number> = {}
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'number' && Number.isFinite(v)) {
        out[k] = Math.min(TOPNAV_MAX_WIDTH, Math.max(TOPNAV_MIN_WIDTH, v))
      }
    }
    // Items became one equal width: widths saved before that are dropped once so they do not stay uneven.
    if (!window.localStorage.getItem(EQUAL_WIDTH_KEY)) {
      window.localStorage.removeItem(TOPNAV_WIDTHS_KEY)
      window.localStorage.setItem(EQUAL_WIDTH_KEY, '1')
      return {}
    }
    if (!window.localStorage.getItem(SHORT_LABEL_WIDTH_FIX_KEY)) {
      SHORT_LABEL_CODES.forEach((code) => { delete out[code] })
      window.localStorage.setItem(TOPNAV_WIDTHS_KEY, JSON.stringify(out))
      window.localStorage.setItem(SHORT_LABEL_WIDTH_FIX_KEY, '1')
    }
    return out
  } catch {
    return {} // storage unavailable or corrupt JSON: the menu works with default widths
  }
}

export function saveTopNavWidths(widths: Record<string, number>): void {
  try {
    window.localStorage.setItem(TOPNAV_WIDTHS_KEY, JSON.stringify(widths))
  } catch {
    /* storage unavailable: widths just do not persist */
  }
}

/** Resets every item to its default width (used by the user dropdown action). */
export function resetTopNavWidths(): void {
  try {
    window.localStorage.removeItem(TOPNAV_WIDTHS_KEY)
  } catch {
    /* ignore */
  }
  window.dispatchEvent(new Event(TOPNAV_WIDTHS_RESET_EVENT))
}
