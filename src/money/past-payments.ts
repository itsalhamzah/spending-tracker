import { db } from '../db/db'
import { roundMoney, toIqd } from '../domain/money'
import type { Currency, Receipt, Recurring } from '../domain/types'

/**
 * The receipts of one regular payment, newest first. There is no index for them: the whole table is read, as History does,
 * which stays quick after decades.
 */
export async function pastPayments(paymentId: string): Promise<Receipt[]> {
  const paid = (await db.receipts.toArray()).filter((r) => r.recurring_id === paymentId && !r.deleted)
  return paid.sort((a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at))
}

interface Sum { amount: number; currency: Currency }

/** What payments add up to: in their own currency, or in dinars at the rate of each day when there are both. */
function sumOf(receipts: Receipt[]): Sum {
  const { currency } = receipts[0]
  if (receipts.every((r) => r.currency === currency)) return { amount: roundMoney(receipts.reduce((n, r) => n + r.items_total, 0), currency), currency }
  return { amount: receipts.reduce((n, r) => n + toIqd(r.items_total, r.currency, r.fx_rate), 0), currency: 'IQD' }
}

/** The list cut into years, in its order, each with what was paid in it. */
export function byYear(receipts: Receipt[]): Array<{ year: string; receipts: Receipt[]; total: Sum }> {
  const years = new Map<string, Receipt[]>()
  for (const r of receipts) {
    const year = r.date.slice(0, 4)
    years.set(year, [...(years.get(year) ?? []), r])
  }
  return [...years].map(([year, rows]) => ({ year, receipts: rows, total: sumOf(rows) }))
}

const LATELY = 12

/** What it came to on average over its last 12 payments: over decades, prices of long ago would say little. Money back isn't a payment. */
export function usualAmount(receipts: Receipt[]): Sum & { count: number } | null {
  const last = receipts.filter((r) => r.items_total > 0).slice(0, LATELY)
  if (last.length < 2) return null
  const { amount, currency } = sumOf(last)
  const each = amount / last.length
  return { amount: currency === 'IQD' ? Math.max(250, Math.round(each / 250) * 250) : roundMoney(each, currency), currency, count: last.length }
}

/** What the payment came to the last time and when, if that was in the currency it has now. */
export async function lastPaid(payment: Recurring): Promise<{ amount: number; date: string } | null> {
  const last = (await pastPayments(payment.id)).find((r) => r.items_total > 0)
  return last?.currency === payment.currency ? { amount: last.items_total, date: last.date } : null
}
