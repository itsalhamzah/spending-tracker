import type { ReactNode } from 'react'

export function Screen({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <section>
      <h1 className="mb-4 text-2xl font-semibold tracking-tight">{title}</h1>
      {children}
    </section>
  )
}

export function ComingSoon() {
  return <p className="text-muted">Coming soon.</p>
}
