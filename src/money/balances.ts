import { addDays } from '../domain/dates'
import { roundMoney, toIqd } from '../domain/money'
import type { Income, Move, Receipt, Recurring, SavingsPlace } from '../domain/types'
import { addMonthsKeepingDay, daysUntil } from './schedule'

export interface SavingsBalance {
  place: SavingsPlace
  balance: number // in the place's own currency
  balance_iqd: number
}

export interface Balances {
  everyday: number
  setAside: number
  safeToSpend: number
  savings: SavingsBalance[]
  savingsTotal: number
  total: number
}

/** How much of an upcoming everyday payment to hold back today. */
export function setAsideFor(r: Recurring, today: string, usdToIqd: number | null): number {
  if (!r.active || r.deleted || r.pay_from !== 'everyday') return 0
  let amountIqd: number
  if (r.currency === 'IQD') amountIqd = r.amount
  else if (usdToIqd) amountIqd = r.amount * usdToIqd
  else return 0

  if (daysUntil(r.next_due, today) <= 30) return Math.round(amountIqd)

  const start = r.every_months === 0
    ? r.created_at.slice(0, 10)
    : addMonthsKeepingDay(r.next_due, -r.every_months, r.due_day)
  const end = addDays(r.next_due, -30)
  const span = daysUntil(end, start)
  const fraction = span <= 0 ? 1 : Math.min(1, Math.max(0, daysUntil(today, start) / span))
  return Math.round(amountIqd * fraction)
}

export function computeBalances(input: {
  receipts: Receipt[]
  income: Income[]
  moves: Move[]
  savings: SavingsPlace[]
  recurring: Recurring[]
  today: string
  usdToIqd: number | null
}): Balances {
  const { today, usdToIqd } = input
  const places = input.savings.filter((p) => !p.deleted && !p.archived)
  const receipts = input.receipts.filter((r) => !r.deleted)
  const moves = input.moves.filter((m) => !m.deleted)

  let everyday = input.income.filter((i) => !i.deleted).reduce((s, i) => s + i.amount_iqd, 0)
  // The everyday side of a move always counts, whatever later happens to the place.
  for (const m of moves) {
    if (m.type === 'update' && m.savings_id === null) everyday += m.amount_iqd
    else if (m.type === 'to_savings') everyday -= m.amount_iqd
    else if (m.type === 'from_savings') everyday += m.amount_iqd
  }
  for (const r of receipts) {
    if (r.paid_from === 'everyday') everyday -= toIqd(r.items_total, r.currency, r.fx_rate)
  }

  const savings: SavingsBalance[] = places.map((place) => {
    let balance = 0
    for (const m of moves) {
      if (m.savings_id !== place.id) continue
      if (m.type === 'update' || m.type === 'to_savings') balance += m.amount
      else balance -= m.amount
    }
    for (const r of receipts) {
      if (r.paid_from !== place.id) continue
      const iqd = toIqd(r.items_total, r.currency, r.fx_rate)
      balance -= place.currency === 'IQD' ? iqd : usdToIqd ? iqd / usdToIqd : 0
    }
    balance = roundMoney(balance, place.currency) // whole dinars or cents, so the IQD figure matches what is shown
    const balance_iqd = place.currency === 'IQD' ? balance : usdToIqd ? Math.round(balance * usdToIqd) : 0
    return { place, balance, balance_iqd }
  })

  const setAside = input.recurring.reduce((s, r) => s + setAsideFor(r, today, usdToIqd), 0)
  const savingsTotal = savings.reduce((s, x) => s + x.balance_iqd, 0)
  return { everyday, setAside, safeToSpend: everyday - setAside, savings, savingsTotal, total: everyday + savingsTotal }
}
