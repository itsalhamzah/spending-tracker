import type { Category, Item } from '../domain/types'
import { isNewer } from './habits'

/** "mazi " and "MAZI" are the same shop as "Mazi". History asks this too, so that a shop opened there has the same purchases. */
export const shopKey = (store: string) => store.trim().toLowerCase()

export interface Shop {
  /** The spelling used most often; of two used equally often, the newest. */
  name: string
  /** How many times something was bought there. Money that came back isn't one of them. */
  times: number
  total_iqd: number
  byCategory: Map<Category, number>
}

export interface WhereItWent {
  /** Largest first; one with more refunded than spent is below 0 and comes last. Empty when nothing was bought in a shop. */
  shops: Shop[]
  /** What the shops leave of the total: purchases with no shop written down, and regular payments, whose "store" is only their own name. */
  without_iqd: number
  payments_iqd: number
  /** The largest single lines of receipts, largest first. Empty when there are so few purchases that this would be a list of all of them. */
  biggest: Item[]
}

const BIGGEST = 5

/** The name most receipts have. `receipts` holds one item of each. */
function spelling(receipts: Item[]): string {
  const names = new Map<string, { count: number; newest: Item }>()
  for (const i of receipts) {
    const seen = names.get(i.store.trim())
    if (!seen) names.set(i.store.trim(), { count: 1, newest: i })
    else { seen.count++; if (isNewer(i, seen.newest)) seen.newest = i }
  }
  return [...names].sort(([, a], [, b]) => b.count - a.count || (isNewer(a.newest, b.newest) ? -1 : 1))[0][0]
}

/**
 * The shops and the biggest purchases of a month ('YYYY-MM') or a year ('YYYY'), from one look at each item. `items` may hold
 * more than that; `payments` are the receipts that paid a regular payment (paymentsBetween).
 */
export function whereItWent(items: Item[], payments: Set<string>, period: string): WhereItWent {
  const found = new Map<string, { total_iqd: number; byCategory: Map<Category, number>; receipts: Map<string, { iqd: number; item: Item }> }>()
  const bought: Item[] = []
  let without_iqd = 0
  let payments_iqd = 0
  for (const i of items) {
    if (!i.date.startsWith(period)) continue
    if (payments.has(i.receipt_id)) { payments_iqd += i.amount_iqd; continue }
    if (i.amount_iqd > 0) bought.push(i)
    const key = shopKey(i.store)
    if (!key) { without_iqd += i.amount_iqd; continue }
    let s = found.get(key)
    if (!s) found.set(key, (s = { total_iqd: 0, byCategory: new Map(), receipts: new Map() }))
    s.total_iqd += i.amount_iqd
    s.byCategory.set(i.category, (s.byCategory.get(i.category) ?? 0) + i.amount_iqd)
    const r = s.receipts.get(i.receipt_id)
    if (r) r.iqd += i.amount_iqd
    else s.receipts.set(i.receipt_id, { iqd: i.amount_iqd, item: i })
  }
  const shops = [...found.values()].map(({ total_iqd, byCategory, receipts }) => {
    const all = [...receipts.values()]
    return { name: spelling(all.map((r) => r.item)), times: all.filter((r) => r.iqd >= 0).length, total_iqd, byCategory }
  })
  return {
    shops: shops.some((s) => s.times > 0)
      ? shops.filter((s) => s.total_iqd !== 0).sort((a, b) => b.total_iqd - a.total_iqd || b.times - a.times || (a.name < b.name ? -1 : 1)) : [],
    without_iqd, payments_iqd,
    biggest: bought.length < BIGGEST ? [] : bought.sort((a, b) => b.amount_iqd - a.amount_iqd || (isNewer(a, b) ? -1 : isNewer(b, a) ? 1 : a.line - b.line)).slice(0, BIGGEST),
  }
}
