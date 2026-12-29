import { X } from 'lucide-react'
import { type ReactNode, useEffect, useRef } from 'react'

/**
 * A panel that slides over the bottom of the screen. Closes with its X, a tap outside, or Escape. Once something in it is
 * `typed`, only the X closes it, so a stray tap doesn't throw the typing away.
 */
export function Sheet({ title, label = title, typed = false, onClose, children }: {
  title: string; label?: string; typed?: boolean; onClose: () => void; children: ReactNode
}) {
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // A field inside with autoFocus keeps the focus.
    if (!panel.current?.contains(document.activeElement)) panel.current?.focus()
  }, [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !typed) onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, typed])
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/70 sm:items-center" onClick={typed ? undefined : onClose}>
      <div ref={panel} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} onClick={(e) => e.stopPropagation()}
        className="sheet w-full max-w-[480px] rounded-t-3xl border border-line bg-raised px-4 pt-3 outline-none sm:rounded-3xl">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="min-w-0 truncate text-lg font-semibold">{title}</h2>
          <button type="button" aria-label="Close" className="-mr-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted active:bg-line" onClick={onClose}>
            <X size={22} aria-hidden="true" />
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}
