import { ChevronLeft } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

/** `back` puts a chevron before the title, for screens one step inside a tab. With `go` it does that instead of opening `to`. */
export function Screen({ title, action, back, children }: { title: string; action?: ReactNode; back?: { to: string; label: string; go?: () => void }; children?: ReactNode }) {
  return (
    <section>
      <div className="mb-4 flex min-h-11 items-center justify-between gap-3">
        <div className="flex min-w-0 items-center">
          {back && (
            <Link to={back.to} aria-label={`Back to ${back.label}`} onClick={back.go && ((e) => { e.preventDefault(); back.go!() })}
              className="-ml-3 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted active:bg-line">
              <ChevronLeft size={24} aria-hidden="true" />
            </Link>
          )}
          <h1 dir="auto" className="min-w-0 truncate text-2xl font-semibold tracking-tight">{title}</h1>
        </div>
        {action}
      </div>
      {children}
    </section>
  )
}

export function ComingSoon() {
  return <p className="text-muted">Coming soon.</p>
}
