import type { ReactNode } from 'react'

// text-base (16px) keeps iOS from zooming in when a field gets focus.
export const inputClass =
  'w-full min-w-0 rounded-xl border border-line bg-bg px-3 py-2.5 text-base text-text placeholder:text-muted/60 outline-none focus:border-accent'
export const primaryButton =
  'inline-flex items-center justify-center gap-2 rounded-xl bg-accent px-4 py-3 font-semibold text-black active:opacity-80 disabled:opacity-40'
export const secondaryButton =
  'inline-flex items-center justify-center gap-2 rounded-xl border border-line bg-surface px-4 py-3 font-medium text-text active:bg-line'
export const smallButton =
  'inline-flex items-center justify-center gap-1.5 rounded-lg border border-line bg-bg px-3 py-1.5 text-sm font-medium text-text active:bg-line'
export const cardClass = 'rounded-2xl border border-line bg-surface'

export function Field({ label, children, className = '' }: { label: string; children: ReactNode; className?: string }) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1 block text-xs font-medium text-muted">{label}</span>
      {children}
    </label>
  )
}

export function SectionTitle({ children }: { children: ReactNode }) {
  return <h2 className="mb-2 mt-6 text-sm font-semibold uppercase tracking-wide text-muted">{children}</h2>
}
