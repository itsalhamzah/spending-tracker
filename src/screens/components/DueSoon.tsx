import { useLiveQuery } from 'dexie-react-hooks'
import { useRef, useState } from 'react'
import { listRecords } from '../../db/records'
import { localDate, shortDate } from '../../domain/dates'
import { formatAmount, formatForInput, parseAmount } from '../../domain/money'
import type { Recurring } from '../../domain/types'
import { useSettings } from '../../hooks/useSettings'
import { payRecurring, skipRecurring } from '../../money/payments'
import { dueLabel, dueSoon, nextDueAfter } from '../../money/schedule'
import { pushPending } from '../../sync/sync'
import { cardClass, Field, inputClass, primaryButton, secondaryButton, SectionTitle } from './ui'
import { useToday } from '../../hooks/useToday'

const RATE_MESSAGE = 'Set the USD → IQD rate in Settings first'

export function DueSoon({ onMessage }: { onMessage: (text: string) => void }) {
  const { usdToIqd } = useSettings()
  const recurring = useLiveQuery(() => listRecords('recurring'), [])
  const [asking, setAsking] = useState<Recurring | null>(null)
  const [skipping, setSkipping] = useState<Recurring | null>(null)
  const inFlight = useRef(new Set<string>())
  const [busyIds, setBusyIds] = useState<string[]>([])
  const today = useToday()
  if (!recurring) return null
  const rows = dueSoon(recurring, today)
  if (!rows.length) return null

  /** Runs one write for a payment; a second tap while it runs is ignored, and a failure is reported. */
  async function guarded(id: string, action: () => Promise<void>): Promise<boolean> {
    if (inFlight.current.has(id)) return false
    inFlight.current.add(id)
    setBusyIds([...inFlight.current])
    try {
      await action()
      return true
    } catch (e) {
      onMessage(e instanceof Error ? e.message : 'Something went wrong')
      return false
    } finally {
      inFlight.current.delete(id)
      setBusyIds([...inFlight.current])
    }
  }

  async function pay(r: Recurring, amount: number): Promise<boolean> {
    if (r.currency === 'USD' && !(usdToIqd !== null && usdToIqd > 0)) {
      onMessage(RATE_MESSAGE)
      return false
    }
    const ok = await guarded(r.id, async () => {
      await payRecurring(r.id, { amount, date: localDate(), fxRate: r.currency === 'USD' ? usdToIqd! : 1 })
      pushPending().catch(() => {})
    })
    if (ok) onMessage('Paid')
    return ok
  }

  async function skip(r: Recurring) {
    const ok = await guarded(r.id, async () => {
      await skipRecurring(r.id)
      pushPending().catch(() => {})
    })
    if (ok) onMessage('Skipped')
  }

  return (
    <section aria-label="Due soon">
      <SectionTitle>Due soon</SectionTitle>
      <ul className={`${cardClass} divide-y divide-line`}>
        {rows.map(({ recurring: r, days }) => (
          <li key={r.id} className="flex items-center gap-3 py-2.5 pl-3 pr-2">
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{r.name}</span>
              <span className="block text-sm tabular-nums text-muted">
                <span className={days < 0 ? 'text-red-400' : days <= 1 ? 'text-accent' : ''}>{dueLabel(days)}</span>
                {' · '}<span>{`${r.varies ? '~' : ''}${formatAmount(r.amount, r.currency)}`}</span>
              </span>
            </span>
            <button type="button" className="shrink-0 rounded-lg px-2.5 py-1.5 text-sm font-medium text-muted active:bg-line disabled:opacity-50"
              aria-label={`Skip ${r.name}`} disabled={busyIds.includes(r.id)} onClick={() => setSkipping(r)}>Skip</button>
            <button type="button" className="shrink-0 rounded-lg border border-accent/70 px-3 py-1.5 text-sm font-semibold text-accent active:bg-accent/15 disabled:opacity-50" disabled={busyIds.includes(r.id)}
              onClick={() => (r.varies ? setAsking(r) : void pay(r, r.amount))}>Paid</button>
          </li>
        ))}
      </ul>
      {skipping && (
        <SkipDialog payment={skipping} today={localDate()} onClose={() => setSkipping(null)}
          onSkip={() => { const r = skipping; setSkipping(null); void skip(r) }} />
      )}
      {asking && <AmountDialog payment={asking} onClose={() => setAsking(null)} onPay={(amount) => pay(asking, amount)} />}
    </section>
  )
}

/** Skipping moves the due date and the Calendar event a whole period, so it asks first. */
function SkipDialog({ payment, today, onClose, onSkip }: { payment: Recurring; today: string; onClose: () => void; onSkip: () => void }) {
  const next = nextDueAfter(payment)
  return (
    <div role="alertdialog" aria-modal="true" aria-label={`Skip ${payment.name}`} className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 p-4">
      <div className="w-full max-w-sm space-y-4 rounded-2xl border border-line bg-surface p-4">
        <p>{next ? `Skip ${payment.name} this time? Next due ${shortDate(next, today)}.` : `Skip ${payment.name} this time? It is a one-time payment, so it will end.`}</p>
        <div className="flex gap-3">
          <button type="button" className={`${primaryButton} flex-1`} onClick={onSkip}>Skip</button>
          <button type="button" className={secondaryButton} onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  )
}

function AmountDialog({ payment, onClose, onPay }: { payment: Recurring; onClose: () => void; onPay: (amount: number) => Promise<boolean> }) {
  const { usdToIqd } = useSettings()
  const [text, setText] = useState(formatForInput(payment.amount, payment.currency))
  const [busy, setBusy] = useState(false)
  const amount = parseAmount(text, payment.currency)
  const needsRate = payment.currency === 'USD' && !(usdToIqd !== null && usdToIqd > 0)
  const valid = amount !== null && amount > 0 && !needsRate

  async function save() {
    setBusy(true)
    try {
      if (await onPay(amount!)) onClose()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div role="dialog" aria-modal="true" aria-label={`Pay ${payment.name}`} className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 p-4">
      <div className="w-full max-w-sm space-y-4 rounded-2xl border border-line bg-surface p-4">
        <h2 className="text-lg font-semibold">{payment.name}</h2>
        <Field label={`Amount (${payment.currency})`}>
          <input className={inputClass} inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
        {needsRate && <p role="alert" className="text-sm text-red-300">{RATE_MESSAGE}</p>}
        <div className="flex gap-3">
          <button type="button" className={`${primaryButton} flex-1`} disabled={!valid || busy} onClick={() => void save()}>Pay</button>
          <button type="button" className={secondaryButton} onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  )
}
