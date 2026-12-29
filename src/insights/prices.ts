import { addDays } from '../domain/dates'
import type { Item, NormUnit } from '../domain/types'
import { normalizeUnitPrice } from '../domain/units'

export interface PricePoint {
  date: string
  store: string
  price: number
  unit: NormUnit
}

export interface PriceHistory {
  points: PricePoint[] // oldest first
  unit: NormUnit | null
  last: { date: string; store: string; price: number } | null
  cheapest: { store: string; price: number } | null
  count: number
}

const CHEAPEST_WINDOW_DAYS = 183 // "the last 6 months"

/**
 * The purchases of one item among all `items`, which come in the order of their ids. Capitals don't matter in the name,
 * only in the order: that is by name and then by id, and decides between two prices paid on one day.
 */
export function purchasesOf(name: string, items: Item[]): Item[] {
  const wanted = name.toLowerCase()
  return items.filter((i) => i.item.toLowerCase() === wanted).sort((a, b) => (a.item < b.item ? -1 : a.item > b.item ? 1 : 0))
}

/**
 * What one item has cost over time, in IQD per kg, l, pc or pack. Names match ignoring case and outer spaces.
 * Discount lines and zero quantities are left out. If purchases used different units, only the most common is kept.
 */
export function priceHistory(items: Item[], name: string, today: string): PriceHistory {
  const wanted = name.trim().toLowerCase()
  const all: PricePoint[] = items
    .filter((i) => i.item.trim().toLowerCase() === wanted && i.line_total >= 0 && i.quantity > 0)
    .map((i) => ({ date: i.date, store: i.store, ...normalizeUnitPrice(i.amount_iqd / i.quantity, i.unit) }))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
  if (!all.length) return { points: [], unit: null, last: null, cheapest: null, count: 0 }

  // Most common unit; a tie goes to the unit of the latest purchase.
  const counts = new Map<NormUnit, number>()
  for (const p of all) counts.set(p.unit, (counts.get(p.unit) ?? 0) + 1)
  const top = Math.max(...counts.values())
  const unit = [...all].reverse().find((p) => counts.get(p.unit) === top)!.unit
  const points = all.filter((p) => p.unit === unit)

  const latest = points[points.length - 1]
  const since = addDays(today, -CHEAPEST_WINDOW_DAYS)
  let cheapest: PricePoint | null = null
  for (const p of points) if (p.date >= since && p.date <= today && (!cheapest || p.price <= cheapest.price)) cheapest = p // <= : ties go to the later one

  return {
    points,
    unit,
    last: { date: latest.date, store: latest.store, price: latest.price },
    cheapest: cheapest && { store: cheapest.store, price: cheapest.price },
    count: points.length,
  }
}
