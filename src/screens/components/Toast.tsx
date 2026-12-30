import { useEffect, useSyncExternalStore } from 'react'
import { useLocation } from 'react-router-dom'
import { AmountText } from './Amount'
import { clearToast, currentToast, showToast, showWaitingToast, subscribeToast } from './toast-store'

/** The one place toasts appear. A message with an action stays longer, so there is time to tap it. */
export function ToastHost() {
  const toast = useSyncExternalStore(subscribeToast, currentToast, () => null)
  const { pathname } = useLocation()

  // A message belongs to the screen it was shown on.
  useEffect(() => {
    showWaitingToast()
    return clearToast
  }, [pathname])

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => { if (currentToast()?.id === toast.id) clearToast() }, toast.action || toast.note ? 6000 : 2500)
    return () => clearTimeout(t)
  }, [toast])

  if (!toast) return null
  return (
    <div className="toast fixed inset-x-0 z-50 mx-auto flex w-fit max-w-[calc(100%-32px)] min-h-11 items-center gap-1 rounded-[22px] bg-text py-0.5 pl-4 pr-1 text-sm text-bg shadow-lg">
      <span className="min-w-0">
        <span role="status" className="block truncate font-semibold">
          {toast.text}
          {toast.detail && <span className="font-normal text-bg/70">{' · '}<AmountText>{toast.detail}</AmountText></span>}
          {toast.amount && <span className="font-normal text-bg/70">{' · '}<span className="amount">{toast.amount}</span></span>}
        </span>
        {toast.note && <span role="note" aria-live="polite" className="block leading-snug text-bg/70 [overflow-wrap:anywhere]">{toast.note}</span>}
      </span>
      {toast.action ? (
        <button type="button" className="min-h-11 shrink-0 rounded-full px-3 font-semibold text-amber-700 active:bg-black/10"
          onClick={() => {
            const run = toast.action!.run
            clearToast()
            // A failed action says why, as a new message, rather than failing silently.
            void Promise.resolve().then(run).catch((e) => showToast(e instanceof Error ? e.message : 'Something went wrong'))
          }}>
          {toast.action.label}
        </button>
      ) : <span className="w-3" />}
    </div>
  )
}
