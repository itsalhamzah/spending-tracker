import { useState } from 'react'
import { shortDate } from '../../domain/dates'
import { formatAmount, formatPlain, parseAmount, roundMoney } from '../../domain/money'
import type { MoveType, Recurring } from '../../domain/types'
import type { SavingsBalance } from '../../money/balances'
import { cardClass, Field, inputClass, primaryButton, smallButton } from './ui'

type Panel = 'update' | 'move' | null

function isShort(row: SavingsBalance, payment: Recurring, usdToIqd: number | null): boolean {
  const { place, balance, balance_iqd } = row
  if (place.currency === payment.currency) return balance < payment.amount
  if (usdToIqd === null || usdToIqd <= 0) return false
  const need = payment.currency === 'USD' ? payment.amount * usdToIqd : payment.amount
  return balance_iqd < need
}

export interface PlaceActions {
  busy: boolean
  updateBalance: (row: SavingsBalance, actual: number) => Promise<boolean>
  move: (row: SavingsBalance, type: MoveType, amount: number) => Promise<boolean>
  archive: (row: SavingsBalance) => Promise<boolean>
}

export function PlaceCard({ row, payments, usdToIqd, today, actions }: {
  row: SavingsBalance; payments: Recurring[]; usdToIqd: number | null; today: string; actions: PlaceActions
}) {
  const { place, balance, balance_iqd } = row
  const [panel, setPanel] = useState<Panel>(null)
  const [text, setText] = useState('')
  const [direction, setDirection] = useState<MoveType>('to_savings')
  const amount = parseAmount(text, place.currency)

  const open = (p: Panel) => { setPanel(panel === p ? null : p); setText('') }
  /** After a successful save the panel closes, so a second tap cannot write the same move again. */
  const submit = async (run: Promise<boolean>) => { if (await run) open(null) }
  const goal = place.goal && place.goal > 0 ? place.goal : null
  const shown = Math.min(Math.max(balance, 0), goal ?? 0)
  const mine = payments.filter((r) => r.pay_from === place.id && r.active && !r.deleted)
  const empty = roundMoney(balance, place.currency) === 0

  return (
    <li className={`${cardClass} p-3`}>
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="min-w-0 truncate font-semibold">{place.name}</h3>
        <span className="shrink-0 font-semibold tabular-nums">{formatAmount(balance, place.currency)}</span>
      </div>
      {place.currency === 'USD' && usdToIqd !== null && usdToIqd > 0 && (
        <p className="text-right text-sm text-muted tabular-nums">{`≈ ${formatAmount(balance_iqd, 'IQD')}`}</p>
      )}
      {goal && (
        <div className="mt-2">
          <div role="progressbar" aria-label={`${place.name} goal`} aria-valuemin={0} aria-valuenow={shown} aria-valuemax={goal} className="h-2 overflow-hidden rounded-full bg-line">
            <div className="h-full bg-accent" style={{ width: `${Math.min(100, (shown / goal) * 100)}%` }} />
          </div>
          <p className="mt-1 text-xs text-muted tabular-nums">{`${formatPlain(balance, place.currency)} of ${formatPlain(goal, place.currency)}`}</p>
        </div>
      )}
      {mine.length > 0 && (
        <ul className="mt-2 space-y-1 text-sm">
          {mine.map((r) => (
            <li key={r.id} className="flex flex-wrap items-baseline justify-between gap-2">
              <span>{`${r.name} ${formatAmount(r.amount, r.currency)} due ${shortDate(r.next_due, today)}`}</span>
              {isShort(row, r, usdToIqd) && <span className="rounded-full bg-red-500/20 px-2 py-0.5 text-xs text-red-300">Not enough yet</span>}
            </li>
          ))}
        </ul>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className={smallButton} onClick={() => open('update')}>Update balance</button>
        <button type="button" className={smallButton} onClick={() => open('move')}>Move money</button>
        {empty && <button type="button" className={smallButton} disabled={actions.busy} onClick={() => void actions.archive(row)}>Archive</button>}
      </div>
      {!empty && <p className="mt-2 text-xs text-muted">To archive this place, move the money out first.</p>}

      {panel === 'update' && (
        <form className="mt-3 space-y-3" onSubmit={(e) => { e.preventDefault(); if (amount !== null && !actions.busy) void submit(actions.updateBalance(row, amount)) }}>
          <Field label="Actual balance"><input className={inputClass} inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} /></Field>
          <button type="submit" className={`${primaryButton} w-full`} disabled={amount === null || amount < 0 || actions.busy}>Save balance</button>
        </form>
      )}
      {panel === 'move' && (
        <form className="mt-3 space-y-3" onSubmit={(e) => { e.preventDefault(); if (amount !== null && amount > 0 && !actions.busy) void submit(actions.move(row, direction, amount)) }}>
          <div role="radiogroup" aria-label="Direction" className="flex gap-1 rounded-xl bg-bg p-1">
            {(['to_savings', 'from_savings'] as const).map((d) => (
              <label key={d} className={`flex-1 cursor-pointer rounded-lg px-3 py-2 text-center text-sm font-medium ${direction === d ? 'bg-accent text-black' : 'text-muted'}`}>
                <input type="radio" name={`direction-${place.id}`} className="sr-only" checked={direction === d} onChange={() => setDirection(d)} />
                {d === 'to_savings' ? 'To savings' : 'From savings'}
              </label>
            ))}
          </div>
          <Field label="Amount"><input className={inputClass} inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} /></Field>
          <button type="submit" className={`${primaryButton} w-full`} disabled={amount === null || amount <= 0 || actions.busy}>Move</button>
        </form>
      )}
    </li>
  )
}
