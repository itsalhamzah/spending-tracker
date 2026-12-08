import { Plus, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { QuickEntry } from './QuickEntry'

// Home has the entry box on the page itself, and Review is already an entry form.
export const HIDDEN_ON = new Set(['/', '/add', '/review'])

/** The + button: add a purchase from any screen, in a sheet over it, without leaving the screen. */
export function AddButton() {
  const { pathname } = useLocation()
  // Open only on the screen it was opened on: any change of screen closes it for good (this component never unmounts).
  const [open, setOpen] = useState(false)
  const [seen, setSeen] = useState(pathname)
  if (seen !== pathname) { setSeen(pathname); setOpen(false) }
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  if (HIDDEN_ON.has(pathname)) return null
  return (
    <>
      <button type="button" aria-label="Add spending" onClick={() => setOpen(true)}
        className="add-fab fixed z-30 flex h-14 w-14 items-center justify-center rounded-full bg-accent text-black shadow-lg shadow-black/40 active:scale-95">
        <Plus size={28} strokeWidth={2.5} aria-hidden="true" />
      </button>
      {open && (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/70 sm:items-center" onClick={() => setOpen(false)}>
          <div role="dialog" aria-modal="true" aria-label="Add spending" onClick={(e) => e.stopPropagation()}
            className="sheet w-full max-w-[480px] rounded-t-3xl border border-line bg-bg px-4 pt-3 sm:rounded-3xl">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold">Add</h2>
              <button type="button" aria-label="Close" className="rounded-lg p-2 text-muted active:bg-line" onClick={() => setOpen(false)}>
                <X size={22} aria-hidden="true" />
              </button>
            </div>
            <QuickEntry autoFocus onSaved={() => setOpen(false)} />
          </div>
        </div>
      )}
    </>
  )
}
