import type { ReactNode } from 'react'
import { shortDate } from '../../domain/dates'
import { formatAmount } from '../../domain/money'
import type { Balances, HeldBack } from '../../money/balances'
import { duesWithin } from '../../money/schedule'
import { useToday } from '../../hooks/useToday'
import { RowAmount } from './RowAmount'
import { Sheet } from './Sheet'

/** What a held-back line is, and the day it is due with anything that explains its amount. */
function describe(h: HeldBack, today: string): { id: string; name: string; due: string | null; detail: string } {
  if (h.kind === 'debt') {
    const { key, person, currency, balance, due } = h.person
    return { id: `${key} ${currency}`, name: `Owed to ${person}`, due, detail: currency === 'USD' ? formatAmount(-balance, 'USD') : '' }
  }
  const { id, name, currency, amount, next_due } = h.payment
  const full = formatAmount(amount, currency)
  const dues = duesWithin(h.payment, today)
  return { id, name, due: next_due, detail: dues > 1 ? `${dues} × ${full}` : currency === 'USD' ? full : dues === 0 ? `part of ${full}` : '' }
}

/** Safe to spend as a sum: Everyday, less each payment and debt held back. The lines are the ones Set aside is made of. */
export function HowWorkedOut({ balances, onClose }: { balances: Balances; onClose: () => void }) {
  const today = useToday()
  const { everyday, heldBack, safeToSpend } = balances
  const short = safeToSpend < 0
  return (
    <Sheet title="How this is worked out" onClose={onClose}>
      <dl className="divide-y divide-line">
        <Line name="Everyday" amount={everyday} />
        {heldBack.map((h) => {
          const { id, name, due, detail } = describe(h, today)
          return (
            <Line key={id} name={name} amount={-h.amount}>
              {due && <span>{shortDate(due, today)}{due < today && <span className="text-bad"> · late</span>}</span>}
              {due && detail && ' · '}
              {detail && <span className="amount">{detail}</span>}
            </Line>
          )
        })}
        <div className="flex items-baseline justify-between gap-3 pt-4 font-semibold">
          <dt>{short ? 'Short by' : 'Safe to spend'}</dt>
          <dd className={`amount text-xl tabular-nums ${short ? 'text-bad' : ''}`}>{formatAmount(Math.abs(safeToSpend), 'IQD')}</dd>
        </div>
      </dl>
      <p className="mt-4 text-sm text-muted">Payments that are late or due within 30 days are held back in full, later ones little by little.</p>
    </Sheet>
  )
}

function Line({ name, amount, children }: { name: string; amount: number; children?: ReactNode }) {
  return (
    <div className="flex min-h-12 items-center justify-between gap-3 py-2">
      <dt className="min-w-0">
        <span className="block truncate">{name}</span>
        {children && <span className="block text-sm text-muted">{children}</span>}
      </dt>
      <dd className="shrink-0"><RowAmount value={amount} /></dd>
    </div>
  )
}
