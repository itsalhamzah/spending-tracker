import type { ReactNode } from 'react'

// text-base (16px) keeps iOS from zooming in when a field gets focus.
export const inputClass =
  'w-full min-w-0 min-h-11 rounded-xl border border-field bg-bg px-3 py-2.5 text-base text-text placeholder:text-muted outline-none focus:border-accent focus-visible:outline-none'
// The native list with our own arrow: browsers draw theirs tight against the edge, and in different sizes.
export const selectClass = `${inputClass} select h-[46px]`
// Disabled buttons turn grey rather than a dim amber, so they don't read as a brown "on" button.
export const primaryButton =
  'inline-flex items-center justify-center gap-2 rounded-xl bg-accent px-4 py-3 font-semibold text-black active:opacity-80 disabled:bg-line disabled:text-muted'
export const secondaryButton =
  'inline-flex items-center justify-center gap-2 rounded-xl border border-line bg-surface px-4 py-3 font-medium text-text active:bg-line disabled:opacity-50'
// Variants, not extra classes: of two classes for the same thing, the one that wins isn't the one written last.
export const dangerButton =
  'inline-flex items-center justify-center gap-2 rounded-xl border border-line bg-surface px-4 py-3 font-medium text-bad active:bg-line disabled:opacity-50'
export const smallButton =
  'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-line bg-line/60 px-3.5 text-sm font-medium text-text active:bg-line disabled:opacity-50'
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
  return <h2 className="mb-2 mt-7 text-[15px] font-semibold text-text">{children}</h2>
}
