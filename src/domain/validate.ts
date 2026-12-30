import { formatAmount, round2, roundMoney } from './money'
import type { Currency, DraftItem, ParsedDraft, PaymentMethod } from './types'

const TOLERANCE: Record<Currency, number> = { IQD: 1, USD: 0.01 }
const EPSILON = 1e-9 // so a difference of exactly 1 cent is not "more than" 0.01
const SMALLEST_IQD_NOTE = 250
const QUANTITY_FORMAT = new Intl.NumberFormat('en-US', { maximumFractionDigits: 3 })

/** Sum of the line totals, rounded for the currency. Missing totals count as 0. */
export function itemsTotal(items: Array<{ line_total: number | null }>, currency: Currency): number {
  return roundMoney(items.reduce((sum, i) => sum + (i.line_total ?? 0), 0), currency)
}

/** Fills the header defaults and each line's missing quantity, unit price or line total. */
export function completeDraft(
  d: ParsedDraft,
  defaults: { today: string; currency: Currency; payment_method: PaymentMethod },
): ParsedDraft {
  const currency = d.currency ?? defaults.currency
  return {
    ...d,
    date: d.date || defaults.today,
    currency,
    payment_method: d.payment_method ?? defaults.payment_method,
    items: d.items.map((i) => completeItem(i, currency)),
    warnings: [...d.warnings],
  }
}

function completeItem(i: DraftItem, currency: Currency): DraftItem {
  const quantity = i.quantity ?? 1
  let { unit_price, line_total } = i
  if (line_total == null && unit_price != null) line_total = roundMoney(quantity * unit_price, currency)
  else if (unit_price == null && line_total != null && quantity > 0) unit_price = round2(line_total / quantity)
  return { ...i, quantity, unit_price, line_total }
}

/** Whether the items add up to the printed total, allowing 1 IQD or 1 cent of rounding. */
export function totalsMatch(itemsTotalValue: number, receiptTotal: number, currency: Currency): boolean {
  return Math.abs(itemsTotalValue - receiptTotal) <= TOLERANCE[currency] + EPSILON
}

/** Dinar prices below the smallest note: "taxi 5" almost always means 5,000. */
export const tooSmall = (amount: number | null, currency: Currency | null): boolean =>
  currency !== 'USD' && amount !== null && amount > 0 && amount < SMALLEST_IQD_NOTE

/** A dinar price that no notes add up to: 5,003 is more likely a slip than a price. */
export const isOddPrice = (amount: number | null, currency: Currency | null): boolean =>
  currency !== 'USD' && amount !== null && amount > SMALLEST_IQD_NOTE && amount % SMALLEST_IQD_NOTE !== 0

/** The nearest price that notes can pay. */
export const payable = (amount: number): number => Math.round(amount / SMALLEST_IQD_NOTE) * SMALLEST_IQD_NOTE

/** The same draft with the odd prices he answered for: each is kept as it is, or becomes the price he chose. */
export function withPrices(d: ParsedDraft, chosen: ReadonlyMap<number, number>): ParsedDraft {
  if (chosen.size === 0 || d.currency === 'USD') return d
  return {
    ...d,
    items: d.items.map((i) => {
      const line_total = i.line_total === null ? undefined : chosen.get(i.line_total)
      return line_total === undefined || line_total === i.line_total ? i : { ...i, line_total, unit_price: i.quantity ? round2(line_total / i.quantity) : i.unit_price }
    }),
  }
}

/**
 * The same draft with the prices of these lines, by index, in thousands: the 7 of "taxi 7" is 7,000. It takes the draft as it was read:
 * completing it rounds, and 2.5 kg at 15 each would be 38,000 instead of 37,500. When every price is in thousands, so are a
 * small discount and a small printed total.
 */
export function inThousands(d: ParsedDraft, lines: ReadonlySet<number>): ParsedDraft {
  const times = (n: number | null) => (n === null ? null : roundMoney(n * 1000, 'IQD')) // 2.3 * 1000 is a little less than 2,300
  const smallDiscount = (i: DraftItem) => i.line_total !== null && tooSmall(-i.line_total, d.currency)
  const all = lines.size > 0 && d.items.every((i, n) => lines.has(n) || smallDiscount(i))
  return {
    ...d,
    items: d.items.map((i, n) => (all || lines.has(n) ? { ...i, unit_price: times(i.unit_price), line_total: times(i.line_total) } : i)),
    receipt_total: all && tooSmall(d.receipt_total, d.currency) ? times(d.receipt_total) : d.receipt_total,
  }
}

/** Things worth a second look. Saving is still allowed. */
export function draftWarnings(d: ParsedDraft): string[] {
  const currency = d.currency ?? 'IQD'
  const tolerance = TOLERANCE[currency] + EPSILON
  const fmt = (v: number) => formatAmount(v, currency)
  const out: string[] = []

  d.items.forEach((i, index) => {
    const line = `Line ${index + 1}`
    if (i.quantity != null && i.unit_price != null && i.line_total != null) {
      const product = i.quantity * i.unit_price
      if (Math.abs(product - i.line_total) > tolerance)
        out.push(`${line}: ${QUANTITY_FORMAT.format(i.quantity)} × ${fmt(i.unit_price)} = ${fmt(product)}, not ${fmt(i.line_total)}`)
    }
    if (tooSmall(i.line_total, currency))
      out.push(`${line}: ${fmt(i.line_total!)} looks too small. Did you mean ${fmt(i.line_total! * 1000)}?`)
  })

  if (d.receipt_total != null) {
    const total = itemsTotal(d.items, currency)
    if (!totalsMatch(total, d.receipt_total, currency))
      out.push(`Items add up to ${fmt(total)} but the receipt says ${fmt(d.receipt_total)}`)
  }
  return out
}

/** Problems that block saving. */
export function draftErrors(d: ParsedDraft, opts: { usdRateSet: boolean }): string[] {
  const out: string[] = []
  if (d.items.length === 0) out.push('Add at least one item')
  d.items.forEach((i, index) => {
    const line = `Line ${index + 1}`
    if (!i.item.trim()) out.push(`${line}: item name is empty`)
    if (i.quantity == null || !(i.quantity > 0)) out.push(`${line}: quantity must be more than 0`)
    if (i.line_total == null || !Number.isFinite(i.line_total)) out.push(`${line}: line total is missing`)
  })
  if (d.currency === 'USD' && !opts.usdRateSet) out.push('Set the USD → IQD rate in Settings first')
  return out
}
