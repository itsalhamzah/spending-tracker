import { addDays } from '../domain/dates'
import { roundMoney, toIqd } from '../domain/money'
import type { Debt, Income, Move, Receipt, Recurring, SavingsPlace } from '../domain/types'
import { DEBT_SIGN, type OpenDebt, type PersonBalance, personBalances } from './debts'
import { addMonthsKeepingDay, daysUntil, duesWithin } from './schedule'

export interface SavingsBalance {
  place: SavingsPlace
  balance: number // in the place's own currency
  balance_iqd: number
}

/** A payment, or a person he owes, whose money is held back, and how much of it in IQD. */
export type HeldBack = { amount: number } & ({ kind: 'payment'; payment: Recurring } | { kind: 'debt'; person: PersonBalance })

export interface Balances {
  everyday: number
  /** False until he has said how much money he has: spending alone would read as being short. */
  moneyEntered: boolean
  setAside: number
  heldBack: HeldBack[] // what setAside is the sum of
  safeToSpend: number
  savings: SavingsBalance[]
  savingsTotal: number
  total: number // money he holds, so what he is owed isn't in it
  owedToYou: number
  youOwe: number
}

/** How much of an upcoming everyday payment to hold back today. */
export function setAsideFor(r: Recurring, today: string, usdToIqd: number | null): number {
  if (!r.active || r.deleted || r.pay_from !== 'everyday') return 0
  let amountIqd: number
  if (r.currency === 'IQD') amountIqd = r.amount
  else if (usdToIqd) amountIqd = r.amount * usdToIqd
  else return 0

  // Every one that is late or due within 30 days: paying one of them then leaves Safe to spend as it was.
  const dues = duesWithin(r, today)
  if (dues > 0) return Math.round(amountIqd * dues)

  const start = r.every_months === 0
    ? r.created_at.slice(0, 10)
    : addMonthsKeepingDay(r.next_due, -r.every_months, r.due_day)
  const end = addDays(r.next_due, -30)
  const span = daysUntil(end, start)
  const fraction = span <= 0 ? 1 : Math.min(1, Math.max(0, daysUntil(today, start) / span))
  return Math.round(amountIqd * fraction)
}

/**
 * How much of an open debt of his to hold back today: all that is left of it when the money came into everyday money,
 * so that borrowing doesn't raise Safe to spend, or when it is due within 30 days or late.
 */
function setAsideForDebt({ debt, remaining_iqd }: OpenDebt, today: string): number {
  const dueSoon = debt.due !== null && daysUntil(debt.due, today) <= 30
  return debt.paid_from === 'everyday' || dueSoon ? remaining_iqd : 0
}

export function computeBalances(input: {
  receipts: Receipt[]
  income: Income[]
  moves: Move[]
  savings: SavingsPlace[]
  recurring: Recurring[]
  debts?: Debt[]
  today: string
  usdToIqd: number | null
}): Balances {
  const { today, usdToIqd } = input
  const places = input.savings.filter((p) => !p.deleted && !p.archived)
  const receipts = input.receipts.filter((r) => !r.deleted)
  const moves = input.moves.filter((m) => !m.deleted)
  const debts = (input.debts ?? []).filter((d) => !d.deleted)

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
  // Money he hands over leaves everyday money, and money he is given enters it.
  for (const d of debts) if (d.paid_from === 'everyday') everyday -= DEBT_SIGN[d.type] * d.amount_iqd

  const savings: SavingsBalance[] = places.map((place) => {
    let balance = 0
    // Dinars as this place counts them: a dollar place at the current rate, and not at all without one.
    const inPlace = (iqd: number) => (place.currency === 'IQD' ? iqd : usdToIqd ? iqd / usdToIqd : 0)
    for (const m of moves) {
      if (m.savings_id !== place.id) continue
      if (m.type === 'update' || m.type === 'to_savings') balance += m.amount
      else balance -= m.amount
    }
    for (const r of receipts) {
      if (r.paid_from !== place.id) continue
      balance -= inPlace(toIqd(r.items_total, r.currency, r.fx_rate))
    }
    // Dollars lent from a dollar place and paid back into it are the same dollars, whatever the rate did in between.
    for (const d of debts) {
      if (d.paid_from !== place.id) continue
      balance -= DEBT_SIGN[d.type] * (d.currency === 'USD' && place.currency === 'USD' ? d.amount : inPlace(d.amount_iqd))
    }
    balance = roundMoney(balance, place.currency) // whole dinars or cents, so the IQD figure matches what is shown
    const balance_iqd = place.currency === 'IQD' ? balance : usdToIqd ? Math.round(balance * usdToIqd) : 0
    return { place, balance, balance_iqd }
  })

  const { people, owedToYou, youOwe } = personBalances(debts, today, usdToIqd)
  const heldBack = [
    ...input.recurring.map((payment): HeldBack => ({ kind: 'payment', payment, amount: setAsideFor(payment, today, usdToIqd) })),
    ...people.filter((p) => p.balance < 0).map((person): HeldBack => (
      { kind: 'debt', person, amount: person.open.reduce((s, o) => s + setAsideForDebt(o, today), 0) })),
  ].filter((h) => h.amount !== 0)
  const setAside = heldBack.reduce((s, h) => s + h.amount, 0)
  const moneyEntered = everyday > 0 || input.income.some((i) => !i.deleted) || moves.some((m) => m.type !== 'update' || m.savings_id === null)
  const savingsTotal = savings.reduce((s, x) => s + x.balance_iqd, 0)
  return {
    everyday, moneyEntered, setAside, heldBack, safeToSpend: everyday - setAside, savings, savingsTotal, total: everyday + savingsTotal, owedToYou, youOwe,
  }
}
