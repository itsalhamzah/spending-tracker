import { ChevronDown } from 'lucide-react'
import type { ReactNode } from 'react'

/** A chart's tooltip: each value leads and what it is follows, with a line in the colour of its mark when there are several. */
export function ChartTip({ title, rows }: { title: string; rows: Array<{ value: string; label?: string; color?: string }> }) {
  return (
    <div className="rounded-xl border border-line bg-raised px-3 py-2 text-xs shadow-lg">
      <div className="text-muted">{title}</div>
      {rows.map((r, i) => (
        <div key={i} className="flex items-center gap-1.5">
          {r.color && <span aria-hidden="true" className="h-0.5 w-3 rounded-full" style={{ background: r.color }} />}
          <span className="amount font-semibold tabular-nums text-text">{r.value}</span>
          {r.label && <span className="text-muted">{r.label}</span>}
        </div>
      ))}
    </div>
  )
}

/** The same numbers as the chart above, as a table you can open: the chart itself says nothing to a screen reader. */
export function ChartTable({ summary, children }: { summary: string; children: ReactNode }) {
  return (
    <details className="group -mb-2 mt-1 text-sm">
      <summary className="flex min-h-11 cursor-pointer items-center gap-1.5 text-muted">
        {summary}<ChevronDown size={16} aria-hidden="true" className="group-open:rotate-180" />
      </summary>
      {children}
    </details>
  )
}
