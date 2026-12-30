import { useLiveQuery } from 'dexie-react-hooks'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { listRecords } from '../db/records'
import { formatAmount, formatPlain } from '../domain/money'
import type { Recurring } from '../domain/types'
import { daysUntil, dueLabel, scheduleLabel } from '../money/schedule'
import { AmountText } from './components/Amount'
import { CategoryDisc } from './components/discs'
import { PaymentForm } from './components/PaymentForm'
import { Parts, RowBody, rowClass } from './components/Row'
import { Screen } from './components/Screen'
import { cardClass, secondaryButton } from './components/ui'
import { useCategories } from '../hooks/useCategories'
import { useToday } from '../hooks/useToday'
import { useSettings } from '../hooks/useSettings'

export function PaymentsScreen() {
  const today = useToday()
  const { usdToIqd } = useSettings()
  const payments = useLiveQuery(() => listRecords('recurring'), [])
  // `undefined` = closed, `null` = adding, a record = editing.
  const [showEnded, setShowEnded] = useState(false)
  const [editing, setEditing] = useState<Recurring | null | undefined>(undefined)
  const back = { to: '/money', label: 'Money' }

  if (!payments) return <Screen title="Payments" back={back} />
  const active = payments.filter((p) => p.active)
  // What the repeating payments cost per month on average (a yearly 120,000 counts as 10,000).
  const repeating = active.filter((p) => p.every_months > 0)
  const missingRate = repeating.some((p) => p.currency === 'USD') && !(usdToIqd !== null && usdToIqd > 0)
  const monthly = Math.round(repeating.reduce((sum, p) => {
    const iqd = p.currency === 'IQD' ? p.amount : usdToIqd ? p.amount * usdToIqd : 0
    return sum + iqd / p.every_months
  }, 0))
  const ended = payments.filter((p) => !p.active)
  const list = (rows: Recurring[]) => (
    <ul className={`${cardClass} divide-y divide-line overflow-hidden`}>
      {rows.map((p) => <li key={p.id}><PaymentRow payment={p} today={today} onOpen={() => setEditing(p)} /></li>)}
    </ul>
  )

  return (
    <Screen title="Payments" back={back}>
      {active.length === 0 && <p className="text-muted">No payments yet. Add subscriptions, bills or tuition, and Home shows them before they are due.</p>}
      {monthly > 0 && (
        <p aria-label="Monthly cost" className="mb-3 px-1 text-sm text-muted">
          <AmountText>{`About ${formatAmount(monthly, 'IQD')} a month`}</AmountText>{missingRate ? ' (dollar payments left out: no rate in Settings)' : ''}
        </p>
      )}
      {active.length > 0 && list(active)}
      <button type="button" className={`${secondaryButton} mt-4 w-full`} onClick={() => setEditing(null)}>
        <Plus size={18} aria-hidden="true" />Add payment
      </button>
      {ended.length > 0 && (
        <div className="mt-3">
          <button type="button" aria-expanded={showEnded} onClick={() => setShowEnded((v) => !v)}
            className="min-h-11 px-1 text-sm font-medium text-muted active:text-text">{`${showEnded ? 'Hide' : 'Show'} ended (${ended.length})`}</button>
          {showEnded && list(ended)}
        </div>
      )}
      {editing !== undefined && <PaymentForm key={editing?.id ?? 'new'} existing={editing ?? undefined} today={today} onClose={() => setEditing(undefined)} />}
    </Screen>
  )
}

function PaymentRow({ payment: p, today, onOpen }: { payment: Recurring; today: string; onOpen: () => void }) {
  const categories = useCategories()
  const varies = p.varies ? '~' : ''
  const days = daysUntil(p.next_due, today)
  const due = p.active ? dueLabel(days) : 'ended'
  const spoken = [p.name, ...(p.note ? [p.note] : []), `${p.varies ? 'about ' : ''}${formatAmount(p.amount, p.currency)}`, scheduleLabel(p.every_months), due, categories.of(p.category).name].join(', ')
  return (
    <button type="button" onClick={onOpen} aria-label={spoken} className={rowClass}>
      <RowBody disc={<CategoryDisc category={p.category} />} title={p.name} sub={(
        <span className="flex min-w-0 flex-col">
          {p.note && <bdi className="truncate">{p.note}</bdi>}
          <Parts parts={[
            <span key="due" className={p.active && days < 0 ? 'text-bad' : p.active && days <= 1 ? 'font-medium text-text' : ''}>{due[0].toUpperCase() + due.slice(1)}</span>,
            scheduleLabel(p.every_months),
          ]} />
        </span>
      )}>
        <span className="amount shrink-0 font-medium tabular-nums">{`${varies}${formatPlain(p.amount, p.currency)}`}</span>
      </RowBody>
    </button>
  )
}
