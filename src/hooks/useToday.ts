import { useSyncExternalStore } from 'react'
import { localDate } from '../domain/dates'

/** Calls onChange just after the next local midnight, then every midnight after that. */
function subscribe(onChange: () => void) {
  let timer: ReturnType<typeof setTimeout>
  const schedule = () => {
    const now = new Date()
    const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1)
    timer = setTimeout(() => { onChange(); schedule() }, next.getTime() - now.getTime())
  }
  schedule()
  // A home-screen app is frozen in the background and its timers don't fire: check again when it comes back.
  const onVisible = () => {
    if (document.visibilityState !== 'visible') return
    clearTimeout(timer)
    schedule()
    onChange()
  }
  document.addEventListener('visibilitychange', onVisible)
  window.addEventListener('pageshow', onVisible)
  return () => {
    clearTimeout(timer)
    document.removeEventListener('visibilitychange', onVisible)
    window.removeEventListener('pageshow', onVisible)
  }
}

/** Today's local date (YYYY-MM-DD). Components using it re-render when the day changes, even with the app left open. */
export function useToday(): string {
  return useSyncExternalStore(subscribe, () => localDate(), () => localDate())
}
