import { addDays, addMonths, monthLabel } from '../domain/dates'
import type { Category, Item, Unit } from '../domain/types'

/** A purchase made often enough to offer as a one-tap shortcut. */
export interface UsualItem {
  item: string
  category: Category
  /** What the shortcut types into the entry box, in the form the text reader understands ("2 kg Tomato 3000"). */
  text: string
  count: number
}

const key = (name: string) => name.trim().toLowerCase()
const newestFirst = (a: Item, b: Item) => b.date.localeCompare(a.date) || b.updated_at.localeCompare(a.updated_at)

/** The entry text for buying `it` again at the same quantity and price. Dollar items keep their $ sign. */
export function entryText(it: Pick<Item, 'item' | 'quantity' | 'unit' | 'line_total' | 'currency'>): string {
  const price = it.currency === 'USD' ? `$${it.line_total}` : String(it.line_total)
  const amount = it.quantity === 1 && it.unit === 'pc' ? '' : `${it.quantity} ${it.unit} `
  return `${amount}${it.item} ${price}`
}

/**
 * The items bought at least twice in the last 90 days, most often first (newest breaks ties), at their latest
 * quantity and price. Items from recurring payments and discount lines are left out.
 */
export function usualItems(items: Item[], today: string, limit = 6, skipReceipts: Set<string> = new Set()): UsualItem[] {
  const since = addDays(today, -90)
  const groups = new Map<string, Item[]>()
  for (const i of items) {
    if (i.date < since || i.date > today || i.line_total <= 0 || skipReceipts.has(i.receipt_id)) continue
    const k = key(i.item)
    const g = groups.get(k)
    if (g) g.push(i)
    else groups.set(k, [i])
  }
  return [...groups.values()]
    .filter((g) => g.length >= 2)
    .map((g) => g.sort(newestFirst))
    .sort((a, b) => b.length - a.length || newestFirst(a[0], b[0]))
    .slice(0, limit)
    .map((g) => ({ item: g[0].item, category: g[0].category, text: entryText(g[0]), count: g.length }))
}

export interface LastPrice { unit_price: number; unit: Unit; currency: Item['currency']; date: string }

/** Lower-case item name → the price per unit it was last bought at. */
export function lastPrices(items: Item[]): Map<string, LastPrice> {
  const map = new Map<string, LastPrice>()
  for (const i of [...items].sort(newestFirst)) {
    const k = key(i.item)
    if (!map.has(k) && i.unit_price > 0) map.set(k, { unit_price: i.unit_price, unit: i.unit, currency: i.currency, date: i.date })
  }
  return map
}

/** Percent change from the last price paid, rounded; null when not comparable or within ±5%. */
export function priceChange(now: { unit_price: number; unit: Unit; currency: Item['currency'] }, last: LastPrice | undefined): number | null {
  if (!last || last.unit !== now.unit || last.currency !== now.currency || last.unit_price <= 0 || now.unit_price <= 0) return null
  const pct = Math.round(((now.unit_price - last.unit_price) / last.unit_price) * 100)
  return Math.abs(pct) < 5 ? null : pct
}

export interface PriceMove { item: string; unit: Unit; before: number; now: number; pct: number }

/**
 * Items bought in `month` whose latest price there moved by 10% or more from the last price paid before the month,
 * biggest change first. Only IQD prices, compared per unit.
 */
export function priceMoves(items: Item[], month: string, limit = 5): PriceMove[] {
  const sorted = items.filter((i) => i.currency === 'IQD' && i.unit_price > 0).sort(newestFirst)
  const inMonth = new Map<string, Item>()
  const before = new Map<string, Item>()
  for (const i of sorted) {
    const k = `${key(i.item)}|${i.unit}`
    const m = i.date.slice(0, 7)
    if (m === month) { if (!inMonth.has(k)) inMonth.set(k, i) }
    else if (m < month && !before.has(k)) before.set(k, i)
  }
  const moves: PriceMove[] = []
  for (const [k, now] of inMonth) {
    const was = before.get(k)
    if (!was) continue
    const pct = Math.round(((now.unit_price - was.unit_price) / was.unit_price) * 100)
    if (Math.abs(pct) >= 10) moves.push({ item: now.item, unit: now.unit, before: was.unit_price, now: now.unit_price, pct })
  }
  return moves.sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct)).slice(0, limit)
}

/** Running total of spending through each day of `month` (index 0 is day 1). */
export function cumulativeByDay(items: Item[], month: string, skipReceipts: Set<string> = new Set()): number[] {
  const [y, m] = month.split('-').map(Number)
  const days = new Date(y, m, 0).getDate()
  const daily = new Array<number>(days).fill(0)
  for (const i of items) if (i.date.slice(0, 7) === month && !skipReceipts.has(i.receipt_id)) daily[Number(i.date.slice(8, 10)) - 1] += i.amount_iqd
  let run = 0
  return daily.map((d) => (run += d))
}

export interface MonthPace {
  /** Spent this month through today. */
  spent: number
  /** Spent last month through the same day (or its last day, if shorter). */
  lastSameDay: number
  thisMonth: number[] // running totals through today
  lastMonth: number[] // running totals for the whole of last month
  day: number
}

/** This month so far against last month at the same point. Recurring payments are left out so rent on day 1 doesn't look like overspending. */
export function monthPace(items: Item[], today: string, skipReceipts: Set<string> = new Set()): MonthPace {
  const month = today.slice(0, 7)
  const day = Number(today.slice(8, 10))
  const thisMonth = cumulativeByDay(items, month, skipReceipts).slice(0, day)
  const lastMonth = cumulativeByDay(items, addMonths(month, -1), skipReceipts)
  return { spent: thisMonth[day - 1] ?? 0, lastSameDay: lastMonth[Math.min(day, lastMonth.length) - 1] ?? 0, thisMonth, lastMonth, day }
}

/**
 * The last day of the month before that counts in a comparison with `month`: all of it for a month that is over, and for
 * the current one only as far as today, because a part of a month against a whole one always looks like less.
 */
function lastComparedDay(month: string, today: string): number {
  const [y, m] = addMonths(month, -1).split('-').map(Number)
  const days = new Date(y, m, 0).getDate()
  return today.slice(0, 7) === month ? Math.min(days, Number(today.slice(8, 10))) : days
}

/** What `month` is compared with: "1–18 Nov" while it is the current one, "Nov 2026" once it is over. */
export function comparedWith(month: string, today: string): string {
  const before = monthLabel(addMonths(month, -1))
  if (today.slice(0, 7) !== month) return before
  const day = lastComparedDay(month, today)
  return `${day === 1 ? '1' : `1–${day}`} ${before.slice(0, 3)}`
}

/**
 * Change of each category from the month before, by category: positive is more spent. With `today` in `month`, both months
 * count only up to that day (or to the end of a shorter last month).
 */
export function categoryChange(items: Item[], month: string, today = ''): Map<Category, number> {
  const prev = addMonths(month, -1)
  const until = today.slice(0, 7) === month ? today : `${month}-31`
  const prevUntil = `${prev}-${String(lastComparedDay(month, today)).padStart(2, '0')}`
  const change = new Map<Category, number>()
  for (const i of items) {
    const m = i.date.slice(0, 7)
    if (m === month && i.date <= until) change.set(i.category, (change.get(i.category) ?? 0) + i.amount_iqd)
    else if (m === prev && i.date <= prevUntil) change.set(i.category, (change.get(i.category) ?? 0) - i.amount_iqd)
  }
  return change
}
