import { useEffect, useSyncExternalStore } from 'react'
import { useLocation } from 'react-router-dom'
import { HIDDEN_ON } from './AddButton'
import { clearToast, currentToast, showToast, subscribeToast } from './toast-store'

/** The one place toasts appear. A message with an action stays longer, so there is time to tap it. */
export function ToastHost() {
  const toast = useSyncExternalStore(subscribeToast, currentToast, () => null)
  const { pathname } = useLocation()

  // A message belongs to the screen it was shown on.
  useEffect(() => clearToast, [pathname])

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => { if (currentToast()?.id === toast.id) clearToast() }, toast.action ? 6000 : 2500)
    return () => clearTimeout(t)
  }, [toast])

  if (!toast) return null
  return (
    <div className={`toast ${HIDDEN_ON.has(pathname) ? '' : 'toast-above-fab'} fixed inset-x-0 z-50 mx-auto flex w-fit max-w-[calc(100%-32px)] items-center gap-3 rounded-full bg-text py-2 pl-4 pr-2 text-sm text-bg shadow-lg`}>
      <span role="status" className="min-w-0 truncate font-semibold">
        {toast.text}
        {toast.detail && <span className="font-normal text-bg/70">{` · ${toast.detail}`}</span>}
        {toast.amount && <span className="font-normal text-bg/70">{' · '}<span className="amount">{toast.amount}</span></span>}
      </span>
      {toast.action ? (
        <button type="button" className="shrink-0 rounded-full px-3 py-1 font-semibold text-amber-700 active:bg-black/10"
          onClick={() => {
            const run = toast.action!.run
            clearToast()
            // A failed action says why, as a new message, rather than failing silently.
            void Promise.resolve().then(run).catch((e) => showToast(e instanceof Error ? e.message : 'Something went wrong'))
          }}>
          {toast.action.label}
        </button>
      ) : <span className="w-2" />}
    </div>
  )
}
