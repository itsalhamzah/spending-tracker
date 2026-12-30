import { useLiveQuery } from 'dexie-react-hooks'
import { ChevronDown } from 'lucide-react'
import { type FormEvent, useRef, useState } from 'react'
import { listRecords } from '../../db/records'
import { localDate, shortDate } from '../../domain/dates'
import { formatAmount, formatForInput, parseAmount } from '../../domain/money'
import type { Recurring } from '../../domain/types'
import { useDebts } from '../../hooks/useDebts'
import { useSettings } from '../../hooks/useSettings'
import { useToday } from '../../hooks/useToday'
import { type DebtDue, debtsDueSoon } from '../../money/debt-actions'
import { RATE_MESSAGE } from '../../money/moves'
import { lastPaid } from '../../money/past-payments'
import { payRecurring, skipRecurring, undoPayment } from '../../money/payments'
import { dueLabel, dueSoon, nextDueAfter } from '../../money/schedule'
import { pushPending } from '../../sync/sync'
import { AmountText } from './Amount'
import { AmountInput } from './AmountInput'
import { DebtDueRow } from './DebtRows'
import { CategoryDisc } from './discs'
import { RowAmount } from './RowAmount'
import { Sheet } from './Sheet'
import { showToast } from './toast-store'
import { cardClass, primaryButton, secondaryButton, SectionTitle } from './ui'

const SHOWN = 2 // the rest wait behind "2 more", so the list never pushes the page down
const SETTLE_MS = 400

type Last = Awaited<ReturnType<typeof lastPaid>>

type Due = { days: number } & ({ recurring: Recurring } | { debt: DebtDue })

/** The payments and debts due next, late ones first. Paid and Skip act at once; Undo in the message takes them back. */
export function DueSoon() {
  const { usdToIqd } = useSettings()
  const recurring = useLiveQuery(() => listRecords('recurring'), [])
  const [asking, setAsking] = useState<{ payment: Recurring; last: Last } | null>(null)
  const [open, setOpen] = useState(false)
  const [busyIds, setBusyIds] = useState<string[]>([])
  const inFlight = useRef(new Set<string>())
  const lastDone = useRef(-Infinity)
  const today = useToday()
  const debts = useDebts()
  if (!recurring || !debts) return null
  const rows: Due[] = [
    ...dueSoon(recurring, today),
    ...debtsDueSoon(debts.people, today).map((debt) => ({ debt, days: debt.days })),
  ].sort((a, b) => a.days - b.days)
  if (!rows.length) return null
  const shown = open ? rows : rows.slice(0, SHOWN)
  const more = rows.length - SHOWN
  const lateBelow = rows.slice(SHOWN).filter((r) => r.days < 0).length

  /** Runs one write for a payment and offers Undo. A second tap is ignored, also just after, when the next row has moved under it. */
  async function act(r: Recurring, write: () => Promise<string | undefined>, text: string, detail: string): Promise<boolean> {
    if (inFlight.current.has(r.id) || performance.now() - lastDone.current < SETTLE_MS) return false
    inFlight.current.add(r.id)
    setBusyIds([...inFlight.current])
    try {
      const receiptId = await write()
      lastDone.current = performance.now()
      pushPending().catch(() => {})
      showToast({
        text, detail,
        action: { label: 'Undo', run: async () => {
          await undoPayment(r, receiptId)
          pushPending().catch(() => {})
          showToast('Undone')
        } },
      })
      return true
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Something went wrong')
      return false
    } finally {
      inFlight.current.delete(r.id)
      setBusyIds([...inFlight.current])
    }
  }

  async function pay(r: Recurring, amount: number): Promise<boolean> {
    if (r.currency === 'USD' && !(usdToIqd !== null && usdToIqd > 0)) {
      showToast(RATE_MESSAGE)
      return false
    }
    return act(r, async () => (await payRecurring(r.id, { amount, date: localDate(), fxRate: r.currency === 'USD' ? usdToIqd! : 1 })).id,
      `${r.name} paid`, formatAmount(amount, r.currency))
  }

  /** Without the last amount the form still opens, with the planned one. */
  const ask = async (r: Recurring) => setAsking({ payment: r, last: await lastPaid(r).catch(() => null) })

  function skip(r: Recurring) {
    const next = nextDueAfter(r)
    return act(r, async () => { await skipRecurring(r.id); return undefined }, `${r.name} skipped`, next ? `next due ${shortDate(next, today)}` : 'it was due once, so it has ended')
  }

  return (
    <section aria-label="Due soon">
      <SectionTitle>Due soon</SectionTitle>
      <ul className={`${cardClass} divide-y divide-line overflow-hidden`}>
        {shown.map((due) => {
          if ('debt' in due) return <li key={due.debt.id}><DebtDueRow due={due.debt} /></li>
          const { recurring: r, days } = due
          return <li key={r.id} className="flex min-h-[60px] items-center gap-3 py-2 pl-3 pr-2">
            <CategoryDisc category={r.category} />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{r.name}</span>
              {r.note && <bdi className="block truncate text-sm text-muted">{r.note}</bdi>}
              <span className="block text-sm text-muted">
                <span className={days < 0 ? 'font-medium text-bad' : days <= 1 ? 'text-warn' : ''}>{dueLabel(days)}</span>
                {' · '}{r.varies && '~'}<RowAmount value={r.amount} currency={r.currency} />
              </span>
            </span>
            <span className="flex shrink-0">
              <button type="button" className="min-h-11 min-w-11 rounded-xl px-2.5 text-sm font-medium text-muted active:bg-line disabled:opacity-50"
                aria-label={`Skip ${[r.name, r.note].filter(Boolean).join(', ')}`} disabled={busyIds.includes(r.id)} onClick={() => void skip(r)}>Skip</button>
              <button type="button" className="min-h-11 rounded-xl bg-line px-3.5 text-sm font-medium active:opacity-70 disabled:opacity-50" disabled={busyIds.includes(r.id)}
                onClick={() => void (r.varies ? ask(r) : pay(r, r.amount))}>Paid</button>
            </span>
          </li>
        })}
        {more > 0 && (
          <li>
            <button type="button" aria-expanded={open} className="flex min-h-11 w-full items-center justify-center gap-1 text-sm font-medium text-muted active:bg-line" onClick={() => setOpen(!open)}>
              {open ? 'Show less' : <span>{`${more} more`}{lateBelow > 0 && <span className="text-bad">{`, ${lateBelow} late`}</span>}</span>}
              <ChevronDown size={16} className={open ? 'rotate-180' : ''} aria-hidden="true" />
            </button>
          </li>
        )}
      </ul>
      {asking && <PayAmount {...asking} today={today} onClose={() => setAsking(null)} onPay={(amount) => pay(asking.payment, amount)} />}
    </section>
  )
}

/** A bill that varies asks what it came to this time, starting from last time's amount, or the planned one the first time. */
function PayAmount({ payment, last, today, onClose, onPay }: { payment: Recurring; last: Last; today: string; onClose: () => void; onPay: (amount: number) => Promise<boolean> }) {
  const { usdToIqd } = useSettings()
  const [text, setText] = useState(formatForInput(last?.amount ?? payment.amount, payment.currency))
  const [busy, setBusy] = useState(false)
  const amount = parseAmount(text, payment.currency)
  const needsRate = payment.currency === 'USD' && !(usdToIqd !== null && usdToIqd > 0)
  const valid = amount !== null && amount > 0 && !needsRate

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!valid || busy) return
    setBusy(true)
    try {
      if (await onPay(amount)) onClose()
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet title={`Pay ${payment.name}`} onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => void save(e)}>
        <AmountInput label="Amount this time" value={text} currency={payment.currency} onChange={setText} />
        {last && <p className="text-sm text-muted"><AmountText>{`Last time: ${formatAmount(last.amount, payment.currency)} on ${shortDate(last.date, today)}`}</AmountText></p>}
        {needsRate && <p role="alert" className="text-sm text-warn">{RATE_MESSAGE}</p>}
        <div className="flex gap-2">
          <button type="button" className={`${secondaryButton} flex-1`} onClick={onClose}>Cancel</button>
          <button type="submit" className={`${primaryButton} flex-[2]`} disabled={!valid || busy}>Pay</button>
        </div>
      </form>
    </Sheet>
  )
}
