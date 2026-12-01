// The phone's Back (Android's back button, iOS's swipe, the browser's ←) goes back one screen inside the app
// instead of leaving it. Screens and sheets register with useBack(onBack): one history entry (a guard) sits above
// the page while any are open; Back runs the newest one's onBack. Leaving a screen with its own ‹ button simply
// drops it from the stack (the guard stays until the next Back, which then does nothing).
import { useEffect, useRef } from 'react'

const stack = []
let guard = false
const ensureGuard = () => { if (!guard && typeof history !== 'undefined') { history.pushState({ tqGuard: true }, ''); guard = true } }
if (typeof window !== 'undefined') {
  window.addEventListener('popstate', () => {
    guard = false
    const top = stack[stack.length - 1]
    if (!top) return
    top.fn()
    setTimeout(() => { if (stack.length) ensureGuard() }, 0)
  })
}

/** While `active`, the phone's Back calls onBack (the newest registered wins). */
export function useBack(onBack, active = true) {
  const ref = useRef(onBack)
  ref.current = onBack
  useEffect(() => {
    if (!active) return
    const entry = { fn: () => ref.current?.() }
    stack.push(entry)
    ensureGuard()
    return () => { const i = stack.indexOf(entry); if (i >= 0) stack.splice(i, 1) }
  }, [active])
}
