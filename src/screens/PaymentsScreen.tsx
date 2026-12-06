import { useLiveQuery } from 'dexie-react-hooks'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { listRecords } from '../db/records'
import { formatAmount } from '../domain/money'
import type { Recurring } from '../domain/types'
import { daysUntil, dueLabel, scheduleLabel } from '../money/schedule'
import { PaymentForm } from './components/PaymentForm'
import { Screen } from './components/Screen'
import { cardClass, primaryButton } from './components/ui'
import { useToday } from '../hooks/useToday'
import { useSettings } from '../hooks/useSettings'

export function PaymentsScreen() {
  const today = useToday()
  const { usdToIqd } = useSettings()
  const payments = useLiveQuery(() => listRecords('recurring'), [])
  // `undefined` = closed, `null` = adding, a record = editing.
  const [showEnded, setShowEnded] = useState(false)
  const [editing, setEditing] = useState<Recurring | null | undefined>(undefined)

  if (!payments) return <Screen title="Payments" />
  const active = payments.filter((p) => p.active)
  // What the repeating payments cost per month on average (a yearly 120,000 counts as 10,000).
  const repeating = active.filter((p) => p.every_months > 0)
  const missingRate = repeating.some((p) => p.currency === 'USD') && !(usdToIqd !== null && usdToIqd > 0)
  const monthly = Math.round(repeating.reduce((sum, p) => {
    const iqd = p.currency === 'IQD' ? p.amount : usdToIqd ? p.amount * usdToIqd : 0
    return sum + iqd / p.every_months
  }, 0))
  const ended = payments.filter((p) => !p.active)

  return (
    <Screen title="Payments">
      <button type="button" className={`${primaryButton} mb-4 w-full`} onClick={() => setEditing(null)}>
        <Plus size={18} aria-hidden="true" />Add payment
      </button>
      {active.length === 0 && <p className="text-muted">No payments yet. Add subscriptions, bills or tuition.</p>}
      {active.length > 0 && (
        <>
          {monthly > 0 && (
            <p aria-label="Monthly cost" className="mb-2 px-1 text-sm text-muted">
              {`About ${formatAmount(monthly, 'IQD')} a month`}{missingRate ? ' (dollar payments left out: no rate in Settings)' : ''}
            </p>
          )}
          <ul className={`${cardClass} divide-y divide-line overflow-hidden`}>
            {active.map((p) => <li key={p.id}><PaymentRow payment={p} today={today} onOpen={() => setEditing(p)} /></li>)}
          </ul>
        </>
      )}
      {ended.length > 0 && (
        <div className="mt-6">
          <button type="button" aria-expanded={showEnded} onClick={() => setShowEnded((v) => !v)}
            className="px-1 text-sm font-semibold text-muted">{`${showEnded ? 'Hide' : 'Show'} ended (${ended.length})`}</button>
          {showEnded && (
            <ul className={`${cardClass} mt-2 divide-y divide-line overflow-hidden opacity-70`}>
              {ended.map((p) => <li key={p.id}><PaymentRow payment={p} today={today} onOpen={() => setEditing(p)} /></li>)}
            </ul>
          )}
        </div>
      )}
      {editing !== undefined && <PaymentForm key={editing?.id ?? 'new'} existing={editing ?? undefined} today={today} onClose={() => setEditing(undefined)} />}
    </Screen>
  )
}

function PaymentRow({ payment: p, today, onOpen }: { payment: Recurring; today: string; onOpen: () => void }) {
  const amount = `${p.varies ? '~' : ''}${formatAmount(p.amount, p.currency)}`
  const days = daysUntil(p.next_due, today)
  return (
    <button type="button" onClick={onOpen} className="flex w-full items-center justify-between gap-3 px-3 py-3 text-left active:bg-line">
      <span className="min-w-0">
        <span className="block truncate font-medium">{p.name}</span>
        <span className="block text-sm text-muted">
          {scheduleLabel(p.every_months)}
          {p.active && <>{' · '}<span className={days < 0 ? 'text-red-400' : days <= 1 ? 'text-accent' : ''}>{dueLabel(days)}</span></>}
        </span>
      </span>
      <span className="shrink-0 tabular-nums">{amount}</span>
    </button>
  )
}
