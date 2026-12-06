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

export function PaymentsScreen() {
  const today = useToday()
  const payments = useLiveQuery(() => listRecords('recurring'), [])
  // `undefined` = closed, `null` = adding, a record = editing.
  const [showEnded, setShowEnded] = useState(false)
  const [editing, setEditing] = useState<Recurring | null | undefined>(undefined)

  if (!payments) return <Screen title="Payments" />
  const active = payments.filter((p) => p.active)
  const ended = payments.filter((p) => !p.active)

  return (
    <Screen title="Payments">
      <button type="button" className={`${primaryButton} mb-4 w-full`} onClick={() => setEditing(null)}>
        <Plus size={18} aria-hidden="true" />Add payment
      </button>
      {active.length === 0 && <p className="text-muted">No payments yet. Add subscriptions, bills or tuition.</p>}
      <ul className="space-y-2">
        {active.map((p) => <li key={p.id}><PaymentRow payment={p} today={today} onOpen={() => setEditing(p)} /></li>)}
      </ul>
      {ended.length > 0 && (
        <div className="mt-6">
          <button type="button" aria-expanded={showEnded} onClick={() => setShowEnded((v) => !v)}
            className="text-sm font-semibold uppercase tracking-wide text-muted">Ended ({ended.length})</button>
          {showEnded && (
            <ul className="mt-2 space-y-2">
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
  return (
    <button type="button" onClick={onOpen} className={`${cardClass} flex w-full items-center justify-between gap-3 p-3 text-left`}>
      <span className="min-w-0">
        <span className="block truncate font-medium">{p.name}</span>
        <span className="block text-sm text-muted">
          {scheduleLabel(p.every_months)}{p.active && ` · ${dueLabel(daysUntil(p.next_due, today))}`}
        </span>
      </span>
      <span className="shrink-0 tabular-nums">{amount}</span>
    </button>
  )
}
