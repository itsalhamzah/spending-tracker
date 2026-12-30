import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowDownLeft, ChevronRight, Plus } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { listRecords } from '../db/records'
import { formatAmount, formatPlain } from '../domain/money'
import type { Income, Payday } from '../domain/types'
import { useToday } from '../hooks/useToday'
import { monthsOf, yearOf } from '../insights/year'
import { incomeByKind } from '../money/income-kinds'
import { dueOf } from '../money/paydays'
import { scheduleLabel } from '../money/schedule'
import { CameIn } from './components/CameIn'
import { Disc } from './components/discs'
import { capital, whenWords } from './components/payday-words'
import { PaydayForm } from './components/PaydayForm'
import { Parts, RowBody, rowClass } from './components/Row'
import { Screen } from './components/Screen'
import { cardClass, secondaryButton, SectionTitle } from './components/ui'

const BACK = { to: '/money', label: 'Money' }

/** Income that comes again, and what came in this year. */
export function IncomeScreen() {
  const today = useToday()
  const data = useLiveQuery(async () => ({ paydays: await listRecords('paydays'), income: await listRecords('income') }), [])
  const [showStopped, setShowStopped] = useState(false)
  // `undefined` = closed, `null` = adding, a record = editing.
  const [editing, setEditing] = useState<Payday | null | undefined>(undefined)

  if (!data) return <Screen title="Income" back={BACK} />
  const active = data.paydays.filter((p) => p.active)
  const stopped = data.paydays.filter((p) => !p.active)
  const list = (rows: Payday[], label: string) => (
    <ul aria-label={label} className={`${cardClass} divide-y divide-line overflow-hidden`}>
      {rows.map((p) => <li key={p.id}><PaydayRow payday={p} today={today} onOpen={() => setEditing(p)} /></li>)}
    </ul>
  )
  return (
    <Screen title="Income" back={BACK}>
      {active.length > 0 ? list(active, 'Comes again') : (
        <p className="text-muted">Nothing here comes again yet. Add a salary or a rent you get, and Home asks when it is due.</p>
      )}
      <button type="button" className={`${secondaryButton} mt-4 w-full`} onClick={() => setEditing(null)}>
        <Plus size={18} aria-hidden="true" />Add income that comes again
      </button>
      {stopped.length > 0 && (
        <div className="mt-3">
          <button type="button" aria-expanded={showStopped} onClick={() => setShowStopped((v) => !v)}
            className="min-h-11 px-1 text-sm font-medium text-muted active:text-text">{`${showStopped ? 'Hide' : 'Show'} stopped (${stopped.length})`}</button>
          {showStopped && list(stopped, 'Stopped')}
        </div>
      )}
      <ThisYear income={data.income} today={today} />
      {editing !== undefined && <PaydayForm key={editing?.id ?? 'new'} existing={editing ?? undefined} today={today} onClose={() => setEditing(undefined)} />}
    </Screen>
  )
}

function PaydayRow({ payday: p, today, onOpen }: { payday: Payday; today: string; onOpen: () => void }) {
  const parts = [p.active ? capital(whenWords(dueOf(p, today).on, today)) : 'Stopped', scheduleLabel(p.every_months)]
  return (
    <button type="button" onClick={onOpen} aria-label={[p.name, formatAmount(p.amount, p.currency), ...parts].join(', ')} className={rowClass}>
      <RowBody disc={<Disc color={p.active ? 'var(--color-good)' : undefined}><ArrowDownLeft size={18} /></Disc>} title={p.name} sub={<Parts parts={parts} />}>
        <span className="amount shrink-0 font-medium tabular-nums">{formatPlain(p.amount, p.currency)}</span>
      </RowBody>
    </button>
  )
}

function ThisYear({ income, today }: { income: Income[]; today: string }) {
  const year = yearOf(today)
  const kinds = incomeByKind(income, monthsOf(year))
  if (!kinds.length) return null
  return (
    <section aria-label={`${year} so far`}>
      <SectionTitle>{`${year} so far`}</SectionTitle>
      <div className={`${cardClass} overflow-hidden`}>
        <dl className="px-3"><CameIn name="Came in" total_iqd={kinds.reduce((sum, k) => sum + k.total_iqd, 0)} kinds={kinds} /></dl>
        <Link to={`/history?kind=received&year=${year}`} className="flex min-h-11 items-center justify-between gap-3 border-t border-line px-3 text-sm font-medium text-muted active:bg-line">
          See it in History<ChevronRight size={18} aria-hidden="true" />
        </Link>
      </div>
    </section>
  )
}
