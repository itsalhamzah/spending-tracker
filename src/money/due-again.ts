import type { Receipt, Recurring } from '../domain/types'
import { addMonthsKeepingDay } from './schedule'

/**
 * What deleting the receipt of a regular payment does to its due date.
 * back: this payment moved the date on, so it is due again on `due` · ask: it may have, so nothing is done before he says
 * · stays: it is due on `due` as before, or it has ended.
 */
export interface DueChange {
  kind: 'back' | 'ask' | 'stays'
  payment: Recurring // as it was before the delete
  due: string
}

// Paid writes the receipt and then the new due date, in one go. Home takes no second tap for 400 ms, so a payment written
// later than this was changed by something else: a skip, an edit, another payment.
const SAVED_TOGETHER_MS = 400

/** Whether the last change to a payment, or to a payday, was this entry moving its date on. */
export function writtenWith(entry: { created_at: string }, payment: { updated_at: string }): boolean {
  const ms = Date.parse(payment.updated_at) - Date.parse(entry.created_at)
  return ms >= 0 && ms < SAVED_TOGETHER_MS
}

const day = (timestamp: string) => timestamp.slice(0, 10)

/** Whether `later` came less than one period after `earlier`: perhaps one of the two was a mistake. */
const closeTogether = (earlier: Receipt, later: Receipt, months: number) =>
  addMonthsKeepingDay(earlier.date, months, Number(earlier.date.slice(8))) > later.date

/** `others`: the other receipts of this payment that are still there. Null when there is no payment to put back. */
export function dueChange(receipt: Receipt, others: Receipt[], payment: Recurring | undefined): DueChange | null {
  if (!payment || payment.deleted) return null
  const { active, next_due, every_months, due_day } = payment
  const stays: DueChange = { kind: 'stays', payment, due: next_due }
  if (every_months === 0) {
    // Paying it ended it. It is open already, or still paid by another receipt: nothing to put back.
    if (active || others.length > 0) return stays
    return { kind: writtenWith(receipt, payment) ? 'back' : 'ask', payment, due: next_due }
  }
  if (!active) return stays // ended by hand, so nothing of it is due
  const due = addMonthsKeepingDay(next_due, -every_months, due_day)
  const newest = others.reduce((a, b) => (b.created_at > a.created_at ? b : a), receipt)
  // Of several payments on one day each moved the date once, so it doesn't matter which of them goes.
  if (writtenWith(newest, payment) && day(newest.created_at) === day(receipt.created_at)) return { kind: 'back', payment, due }
  return newest === receipt || closeTogether(receipt, newest, every_months) ? { kind: 'ask', payment, due } : stays
}
