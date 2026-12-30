import type { Item, ParsedDraft, PaymentMethod, Receipt, SavingsPlace } from '../../domain/types'
import { isOddPrice } from '../../domain/validate'
import { entryText } from '../../insights/habits'
import { placeFor } from '../../money/paid-from'
import { type EntryDraft, NO_ENTRY } from './entry-draft'
import type { EntryRead } from './QuickEntry'

/*
 * "Buy again" writes an old receipt into the entry box as text, one thing on each line, to be changed and added for today.
 * The text counts only when the box reads it as that same receipt: otherwise the receipt opens in Review as a new one.
 */

export interface Bought { receipt: Receipt; items: Item[] }

// How each way of paying is said in the entry box. There is no word for "Other".
const METHOD_WORDS: Record<PaymentMethod, string | null> = { cash: 'cash', card: 'card', fib: 'fib', zaincash: 'zaincash', qi: 'qi card', other: null }

const key = (name: string) => name.trim().toLowerCase()

/** Where it was paid from, while that can still be used. Null: as the way of paying says. */
const paidFrom = ({ paid_from }: Receipt, places: SavingsPlace[]) =>
  paid_from === 'everyday' || places.some((p) => p.id === paid_from && !p.archived) ? paid_from : null

/** The entries that may say what is on the receipt, the shortest first: how it was paid is written only when it has to be. */
export function writtenOut({ receipt, items }: Bought, places: SavingsPlace[]): EntryDraft[] {
  if (items.length === 0 || items.some((i) => i.line_total <= 0)) return [] // a discount isn't something to buy
  const lines = items.map((i) => ({ item: i.item, text: entryText(i) }))
  const shop = receipt.store.trim()
  const entry: EntryDraft = {
    ...NO_ENTRY,
    text: [...lines.map((l) => l.text), ...(shop ? [`at ${shop}`] : [])].join('\n'),
    picked: new Map(items.map((i) => [key(i.item), i.category])),
    tapped: shop ? [...lines, { item: shop, text: `at ${shop}` }] : lines, // names stay as they are
    // Prices the box would ask about, or take for thousands.
    prices: new Map(items.map((i) => i.line_total).filter((n) => receipt.currency === 'IQD' && (n < 1000 || isOddPrice(n, 'IQD'))).map((n) => [n, n])),
    paidFrom: paidFrom(receipt, places),
  }
  const method = METHOD_WORDS[receipt.payment_method]
  return method ? [entry, { ...entry, text: `${entry.text}\n${method}` }] : [entry]
}

/** Whether the entry box reads just what is on the receipt, for today. */
export function isSame({ entry, odd, completed: d, place }: EntryRead, { receipt, items }: Bought, places: SavingsPlace[], today: string): boolean {
  const from = paidFrom(receipt, places)
  return !entry.isDebt && entry.problems.length === 0 && odd.length === 0 && d.date === today && d.receipt_total === null
    && (d.store ?? '') === receipt.store.trim() && d.currency === receipt.currency && d.payment_method === receipt.payment_method
    && (from === null || from === (place?.id ?? 'everyday')) && d.items.length === items.length
    && d.items.every(({ item, quantity, unit, line_total, category }, n) => {
      const was = items[n]
      return item === was.item.trim() && quantity === was.quantity && unit === was.unit && line_total === was.line_total && category === was.category
    })
}

/** The same receipt as a new one, for Review: what was printed on the old one isn't on it. */
export function forReview({ receipt, items }: Bought, places: SavingsPlace[], today: string): { draft: ParsedDraft; source: 'manual'; paid_from: string } {
  const { store, currency, payment_method } = receipt
  return {
    draft: {
      store, date: today, currency, payment_method, receipt_total: null, warnings: [],
      items: items.map(({ item, original_text, quantity, unit, unit_price, line_total, category }) => ({ item, original_text, quantity, unit, unit_price, line_total, category })),
    },
    source: 'manual',
    paid_from: paidFrom(receipt, places) ?? placeFor(payment_method, places)?.id ?? 'everyday',
  }
}
