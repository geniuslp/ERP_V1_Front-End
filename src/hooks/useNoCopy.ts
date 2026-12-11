import { useEffect } from 'react'

// While the calling page is mounted: no copy / cut, no right-click menu, no text selection or dragging, popups included.
// Inputs and textareas keep working so editing is not affected. A deterrent only: DevTools and screenshots still work.
export function useNoCopy() {
  useEffect(() => {
    const block = (e: Event) => {
      if (e.target instanceof Element && e.target.closest('input, textarea')) return
      e.preventDefault()
    }
    const events = ['copy', 'cut', 'contextmenu', 'dragstart'] as const
    events.forEach((name) => document.addEventListener(name, block))
    document.body.classList.add('no-copy')
    return () => {
      events.forEach((name) => document.removeEventListener(name, block))
      document.body.classList.remove('no-copy')
    }
  }, [])
}
