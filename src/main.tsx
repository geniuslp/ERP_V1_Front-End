import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import '@/services/api'
import { startActionButtonTint } from '@/utils/actionButtonTint'

startActionButtonTint()

// After a new deploy an open page asks for chunk files that no longer exist: load the new version instead of
// showing an error. At most once per 30s, so a really missing file cannot loop.
window.addEventListener('vite:preloadError', (event) => {
  const key = 'erp_chunk_reload'
  if (Date.now() - Number(sessionStorage.getItem(key) ?? 0) < 30_000) return
  sessionStorage.setItem(key, String(Date.now()))
  event.preventDefault()
  window.location.reload()
})

// Warm up the self-hosted print font (see @font-face in index.css) so print layouts that measure
// text height never run before it has loaded. Failure is harmless (falls back to sans-serif).
try {
  void document.fonts?.load("12pt 'Cordia New'")
  void document.fonts?.load("bold 12pt 'Cordia New'")
} catch { /* ignore */ }

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
