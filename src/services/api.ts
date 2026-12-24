import axios, { AxiosInstance, AxiosStatic, InternalAxiosRequestConfig } from 'axios'
import { store } from '@/store'
import { logout, setTokens } from '@/store/slices/authSlice'
import { appPath, ROUTER_BASENAME, storageKey } from '@/config/env'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const BASE_URL = (import.meta as any).env?.VITE_API_URL || 'http://localhost:8000/api/v1'

const api: AxiosInstance = axios.create({
  baseURL: BASE_URL,
  timeout: 15000,
  headers: { 'Content-Type': 'application/json' },
})

// Plain client with no interceptors — used for the refresh call itself so a
// 401 there can't recurse back into the response interceptor below.
const bareClient: AxiosInstance = axios.create({ baseURL: BASE_URL, timeout: 15000 })

// The page the user was heading to when they had to log in again (session expired, or a notification
// opened while logged out). LoginPage takes them back there.
const RETURN_TO_KEY = storageKey('erp_return_to')

export const rememberReturnTo = (path: string) => {
  if (path === '/' || path.startsWith('/login')) return
  try { sessionStorage.setItem(RETURN_TO_KEY, path) } catch { /* ignore */ }
}

export const takeReturnTo = (): string => {
  try {
    const path = sessionStorage.getItem(RETURN_TO_KEY)
    sessionStorage.removeItem(RETURN_TO_KEY)
    return path || '/'
  } catch { return '/' }
}

const redirectToLogin = (expired = false) => {
  // before logout(): that re-renders the router, which leaves this page
  if (expired) rememberReturnTo(window.location.pathname.slice(ROUTER_BASENAME.length) + window.location.search)
  store.dispatch(logout())
  if (expired) {
    try { sessionStorage.setItem('erp_session_expired', '1') } catch { /* ignore */ }
  }
  // Full-page redirect bypasses the router, so build the path under the current base.
  const loginPath = appPath('login')
  if (window.location.pathname !== loginPath) {
    window.location.href = loginPath
  }
}

const GENERIC_ERROR_MESSAGE = 'ข้อมูลที่กรอกไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง'

// Raw Postgres/pgx error text (e.g. "ERROR: insert or update on table ... violates
// foreign key constraint ... SQLSTATE 23503") should never reach the UI — this is
// a catch-all safety net for cases the backend hasn't wrapped in a friendly message
// yet. Every page reads error text via err?.response?.data?.message / ?.error, so
// sanitizing it here in the shared interceptor covers all of them without having
// to touch each page's catch block individually.
const looksLikeRawDbError = (text: string) =>
  /SQLSTATE|violates|foreign key constraint|duplicate key|null value in column|pq:/i.test(text)

const sanitizeDbError = (error: unknown) => {
  const data = (error as { response?: { data?: { message?: unknown; error?: unknown } } })?.response?.data
  if (!data) return
  if (typeof data.message === 'string' && looksLikeRawDbError(data.message)) {
    data.message = GENERIC_ERROR_MESSAGE
  }
  if (typeof data.error === 'string' && looksLikeRawDbError(data.error)) {
    data.error = GENERIC_ERROR_MESSAGE
  }
}

// Flag read once by LoginPage to show a neutral "session expired" notice.
// sessionStorage survives the full-page redirect below.
export const SESSION_EXPIRED_KEY = 'erp_session_expired'

const isAuthEndpoint = (url?: string) => !!url && /\/auth\/(login|refresh)(\?|$)/.test(url)

// One in-flight refresh shared by every concurrent 401 — each waiter just awaits
// the same promise, then retries its own request with the new access token.
let refreshPromise: Promise<string> | null = null

const refreshAccessToken = (): Promise<string> => {
  if (refreshPromise) return refreshPromise
  const refreshToken = store.getState().auth.tokens?.refreshToken
  if (!refreshToken) return Promise.reject(new Error('no refresh token'))
  refreshPromise = bareClient
    .post('/auth/refresh', { refresh_token: refreshToken, refreshToken })
    .then((res) => {
      // Tolerate both { data: { access_token } } (login shape) and flat camelCase.
      const d = res.data?.data ?? res.data ?? {}
      const accessToken: string | undefined = d.access_token ?? d.accessToken
      const newRT: string = d.refresh_token ?? d.refreshToken ?? refreshToken
      if (!accessToken) throw new Error('invalid refresh response')
      store.dispatch(setTokens({ accessToken, refreshToken: newRT }))
      lastRefreshAt = Date.now()
      return accessToken
    })
    .finally(() => { refreshPromise = null })
  return refreshPromise
}

// ── Renew the access token before it runs out ────────────────────────────────────────────────────────────────
const REFRESH_AHEAD_MS = 5 * 60 * 1000
let lastRefreshAt = 0 // a device clock that runs far ahead must not refresh on every request

const expiresSoon = (token: string): boolean => {
  try {
    const { exp } = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))
    return typeof exp === 'number' && exp * 1000 - Date.now() < REFRESH_AHEAD_MS
  } catch {
    return false
  }
}

// The stored access token, renewed first when it is (nearly) expired. A failed renewal returns the old
// one: the request then gets its 401 and the response interceptor decides what to do.
export const ensureFreshToken = async (): Promise<string | undefined> => {
  const token = store.getState().auth.tokens?.accessToken
  if (!token || !expiresSoon(token) || Date.now() - lastRefreshAt < 60_000) return token
  try {
    return await refreshAccessToken()
  } catch (e) {
    // refresh token rejected (expired / user disabled): the session is over, even if nobody has clicked anything yet
    const status = (e as { response?: { status?: number } })?.response?.status
    if (status === 400 || status === 401) redirectToLogin(true)
    return token
  }
}

// An open page renews by itself, without waiting for a click.
if (typeof window !== 'undefined') {
  window.setInterval(() => void ensureFreshToken(), 60_000)
  // logged out in another tab: follow it, otherwise this tab's renewal would write the session back
  window.addEventListener('storage', (event) => {
    if (event.key === storageKey('erp_tokens') && event.newValue === null) redirectToLogin()
  })
}

// A phone brings the app back from the background with yesterday's token.
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void ensureFreshToken()
  })
}

const attachAuthHeader = async (config: InternalAxiosRequestConfig) => {
  const token = store.getState().auth.tokens?.accessToken
  if (!token || isAuthEndpoint(config.url)) return config
  const sent = config.headers.Authorization
  // pages often pass the stored token themselves; leave any other token (e.g. during login) alone
  if (sent && sent !== `Bearer ${token}`) return config
  config.headers.Authorization = `Bearer ${await ensureFreshToken()}`
  return config
}

const attachInterceptors = (instance: AxiosInstance | AxiosStatic) => {
  instance.interceptors.request.use(attachAuthHeader, (error) => Promise.reject(error))

  instance.interceptors.response.use(
    (r) => r,
    async (error) => {
      sanitizeDbError(error)
      const original = error.config
      // Never refresh/retry for /auth/login or /auth/refresh (wrong password is a
      // plain error for the login form; a failed refresh is handled below).
      if (error.response?.status === 401 && original && !original._retry && !isAuthEndpoint(original.url)) {
        original._retry = true
        try {
          const token = await refreshAccessToken()
          original.headers.Authorization = `Bearer ${token}`
          // Retry on the instance that sent it: `api` would prefix baseURL again onto the full path of a plain
          // axios call when VITE_API_URL is relative (/api/v1/api/v1/... -> 404 on the server).
          return instance(original)
        } catch (e) {
          // The server already said 401, so the session is unusable unless the renewal can be tried again:
          // only no network / timeout / 5xx (deploy, server down) keeps the user on the page.
          const status = (e as { response?: { status?: number } })?.response?.status
          if ((status && status < 500) || !store.getState().auth.tokens?.refreshToken) redirectToLogin(true)
          return Promise.reject(e)
        }
      }
      // still 401 with a freshly renewed token: nothing on this page can work any more
      if (error.response?.status === 401 && original?._retry) redirectToLogin(true)
      return Promise.reject(error)
    }
  )
}

// Attach to the shared `api` instance AND the bare `axios` singleton — several
// pages call `axios.get/post` directly with a manually-built Authorization
// header instead of using `api`, and since they all import the same default
// axios export, this is the only way to give those calls 401 handling too.
attachInterceptors(api)
attachInterceptors(axios)

export default api
