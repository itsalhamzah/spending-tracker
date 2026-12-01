import type { ReactNode } from 'react'

export function Screen({ title, action, children }: { title: string; action?: ReactNode; children?: ReactNode }) {
  return (
    <section>
      <div className="mb-4 flex items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {action}
      </div>
      {children}
    </section>
  )
}

export function ComingSoon() {
  return <p className="text-muted">Coming soon.</p>
}
