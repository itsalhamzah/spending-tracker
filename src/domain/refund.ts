import type { ParsedDraft } from './types'

/*
 * Money that came back for something bought. It is saved as a receipt with amounts below zero, so it lowers what was spent
 * on that category and goes back to where the money came from. On screen its amounts are typed as they are, without a minus.
 */

const flip = (n: number | null) => (n === null ? null : 0 - n) // 0 stays 0, not -0

/** The same draft with every amount turned round: what was paid becomes what came back. */
export const turnedRound = (d: ParsedDraft): ParsedDraft => ({
  ...d,
  receipt_total: flip(d.receipt_total),
  items: d.items.map((i) => ({ ...i, unit_price: flip(i.unit_price), line_total: flip(i.line_total) })),
})

/** Whether everything on it came back. One line below zero among others is a discount. */
export const isRefund = (items: Array<{ line_total: number | null }>): boolean =>
  items.some((i) => (i.line_total ?? 0) < 0) && items.every((i) => (i.line_total ?? 0) <= 0)
