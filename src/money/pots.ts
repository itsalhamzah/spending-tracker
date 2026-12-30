import { roundMoney, toIqd } from '../domain/money'
import type { Currency, Debt, DebtType, Income, Move, Receipt, SavingsPlace } from '../domain/types'

/*
 * A pot is where money is: everyday money, or a savings place by its id. This says what one entry does to each pot, the
 * same way for the balances (balances.ts) and for the counts that corrections must leave right (counts.ts).
 */

export const EVERYDAY = 'everyday'

/** + for money he hands over, which counts toward him; − for money he is given. */
export const DEBT_SIGN: Record<DebtType, 1 | -1> = { lent: 1, paid_back: 1, borrowed: -1, got_back: -1 }

/** An entry that can move money, with the table it is in. */
export type Entry =
  | { table: 'receipts'; row: Receipt }
  | { table: 'income'; row: Income }
  | { table: 'moves'; row: Move }
  | { table: 'debts'; row: Debt }

export interface Effect {
  pot: string
  amount: number // in the pot's own currency, above 0 when money came in
}

/**
 * Money as a pot of this currency counts it. Dollars out of a dollar place are those dollars, whatever the rate did since.
 * Dinars out of one count at the rate of the day they were paid, which they keep in fx_rate; those saved before that was
 * kept have a 1 there, and count at the current rate, or not at all without one.
 */
export function inPot(m: Pick<Move, 'amount' | 'currency' | 'fx_rate' | 'amount_iqd'>, currency: Currency, usdToIqd: number | null): number {
  if (currency === 'IQD') return m.amount_iqd
  if (m.currency === 'USD') return roundMoney(m.amount, 'USD')
  const rate = m.fx_rate > 1 ? m.fx_rate : usdToIqd
  return rate ? roundMoney(m.amount_iqd / rate, 'USD') : 0
}

/** What an entry does to each pot. Nothing when it is deleted, or when the pot isn't known. */
export function effectsOf(entry: Entry, places: SavingsPlace[], usdToIqd: number | null): Effect[] {
  if (entry.row.deleted) return []
  const outOf = (pot: string, sign: number, money: Parameters<typeof inPot>[0]): Effect[] => {
    const currency = pot === EVERYDAY ? 'IQD' : places.find((p) => p.id === pot)?.currency
    return currency ? [{ pot, amount: -sign * inPot(money, currency, usdToIqd) }] : []
  }
  switch (entry.table) {
    case 'receipts': {
      const r = entry.row
      return outOf(r.paid_from, 1, { ...r, amount: r.items_total, amount_iqd: toIqd(r.items_total, r.currency, r.fx_rate) })
    }
    case 'income': return [{ pot: EVERYDAY, amount: entry.row.amount_iqd }]
    case 'debts': return outOf(entry.row.paid_from, DEBT_SIGN[entry.row.type], entry.row)
    case 'moves': {
      const { type, savings_id, amount, amount_iqd } = entry.row
      if (type === 'update') return [savings_id === null ? { pot: EVERYDAY, amount: amount_iqd } : { pot: savings_id, amount }]
      const sign = type === 'to_savings' ? 1 : -1
      return [{ pot: EVERYDAY, amount: -sign * amount_iqd }, ...(savings_id ? [{ pot: savings_id, amount: sign * amount }] : [])]
    }
  }
}
