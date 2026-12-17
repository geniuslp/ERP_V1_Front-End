import { useEffect, useState } from 'react'
import axios from 'axios'
import { useAppSelector } from '@/store'

const BASE_URL = (import.meta as any).env?.VITE_API_URL || 'http://localhost:8080/api/v1'

export interface ReferenceVisibility {
  /** Project tab of the Reference panels (Memo Reference on PR, PR Order on PO) */
  showProject: boolean
  /** Production tab of the same panels */
  showProduction: boolean
}

// Per-user ticks from the user edit page (users.ref_see_project / ref_see_production, migration 114). Only users of the
// Supply Chain department (dept_code SC) are limited by them; everyone else always sees both tabs. Read from /auth/me
// (not the login snapshot) so a change made by an admin applies without logging in again; while loading or if the
// call fails the tabs stay visible.
export function useReferenceVisibility(): ReferenceVisibility {
  const accessToken = useAppSelector((s) => s.auth.tokens?.accessToken)
  const [vis, setVis] = useState<ReferenceVisibility>({ showProject: true, showProduction: true })

  useEffect(() => {
    if (!accessToken) return
    let cancelled = false
    axios.get(`${BASE_URL}/auth/me`, { headers: { Authorization: `Bearer ${accessToken}` } })
      .then((res) => {
        if (cancelled) return
        const u = res.data?.data ?? res.data
        if (u?.dept_code !== 'SC') return
        setVis({ showProject: u.ref_see_project !== false, showProduction: u.ref_see_production !== false })
      })
      .catch(() => { /* keep both visible */ })
    return () => { cancelled = true }
  }, [accessToken])

  return vis
}
