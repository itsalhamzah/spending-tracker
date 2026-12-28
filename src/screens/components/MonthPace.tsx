import { useLiveQuery } from 'dexie-react-hooks'
import { Link } from 'react-router-dom'
import { db } from '../../db/db'
import { itemsBetween } from '../../db/repo'
import { addMonths } from '../../domain/dates'
import { formatAmount } from '../../domain/money'
import { monthPace } from '../../insights/habits'
import { useToday } from '../../hooks/useToday'
import { cardClass } from './ui'

const W = 300
const H = 64
const SAME_WITHIN = 0.05

/** A running-total line: x is the day of the month, y the amount; `days` sets the width the whole month takes. */
function path(points: number[], days: number, top: number): string {
  if (!points.length) return ''
  const x = (i: number) => ((i + 1) / days) * W
  const y = (v: number) => H - 2 - (Math.max(0, v) / top) * (H - 6)
  return `M0 ${H - 2} ` + points.map((v, i) => `L${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' ')
}

/**
 * Spending this month against last month at the same point, as one sentence and two running-total lines.
 * Recurring payments are left out, so rent on the 1st doesn't make the month look overspent.
 */
export function MonthPace() {
  const today = useToday()
  const month = today.slice(0, 7)
  const pace = useLiveQuery(async () => {
    const [items, payments] = await Promise.all([
      itemsBetween(`${addMonths(month, -1)}-01`, today),
      db.receipts.filter((r) => !r.deleted && !!r.recurring_id).primaryKeys(),
    ])
    return monthPace(items, today, new Set(payments as string[]))
  }, [today, month])
  if (!pace || (pace.spent === 0 && pace.lastSameDay === 0)) return null

  const days = Math.max(pace.lastMonth.length, new Date(+month.slice(0, 4), +month.slice(5, 7), 0).getDate())
  const top = Math.max(1, ...pace.thisMonth, ...pace.lastMonth)
  const diff = pace.spent - pace.lastSameDay
  const iqd = (n: number) => formatAmount(n, 'IQD')
  // A small difference is no news, good or bad.
  const same = Math.abs(diff) <= pace.lastSameDay * SAME_WITHIN

  return (
    <Link to="/insights" aria-label="This month so far" className={`${cardClass} mt-5 block p-3 active:bg-line`}>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-sm text-muted">Everyday spending this month</span>
        <span className="amount font-semibold tabular-nums">{iqd(pace.spent)}</span>
      </div>
      {pace.lastSameDay <= 0 || same
        ? <p className="text-sm text-muted">{same ? 'About the same as last month' : 'Nothing spent by this day last month'}</p>
        : <p className={`text-sm ${diff > 0 ? 'text-warn' : 'text-good'}`}><span className="amount">{iqd(Math.abs(diff))}</span>{` ${diff > 0 ? 'more' : 'less'} than this time last month`}</p>}
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="mt-2 h-16 w-full" aria-hidden="true">
        <path d={path(pace.lastMonth, days, top)} fill="none" stroke="#8b8b93" strokeWidth="1.5" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
        <path d={path(pace.thisMonth, days, top)} fill="none" stroke="#f59e0b" strokeWidth="2.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="mt-1 flex gap-4 text-xs text-muted">
        <span className="inline-flex items-center gap-1.5"><span className="h-0.5 w-3 rounded bg-accent" />This month</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-0 w-3 border-t border-dashed border-muted" />Last month</span>
        <span className="ml-auto">Payments not included</span>
      </div>
    </Link>
  )
}
