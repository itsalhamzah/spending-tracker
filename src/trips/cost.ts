import { db } from '../db/db'
import { itemsBetween, listReceipts } from '../db/repo'
import { listRecords } from '../db/records'
import type { Category, Item, Receipt, Trip } from '../domain/types'
import { isOn } from './list'

/*
 * What trips and events cost, and the purchases that can go in one. Everything counts in dinars as it was saved (amount_iqd), and
 * money that came back lowers it, as everywhere.
 */

const notDeleted = async (rows: PromiseLike<Receipt[]>) => (await rows).filter((r) => !r.deleted)
/** One by one: after twenty years, with a thousand purchases in trips, `anyOf` takes seconds and this a fraction of one. */
const itemsOf = (receipts: Receipt[]): Promise<Item[]> =>
  db.transaction('r', db.items, async () => (await Promise.all(receipts.map((r) => db.items.where('receipt_id').equals(r.id).toArray()))).flat())
const sum = (items: Item[]) => items.reduce((n, i) => n + i.amount_iqd, 0)

/** What the purchases of each trip add up to, by its id. */
function byTrip(receipts: Receipt[], items: Item[]): Map<string, number> {
  const tripOf = new Map(receipts.map((r) => [r.id, r.trip!]))
  const totals = new Map(receipts.map((r) => [r.trip!, 0]))
  for (const i of items) {
    const trip = tripOf.get(i.receipt_id)
    if (trip !== undefined) totals.set(trip, totals.get(trip)! + i.amount_iqd)
  }
  return totals
}

/** One that purchases have but the list doesn't, after an edit in the Sheet, goes by its id. */
export interface Named { id: string; trip?: Trip; name: string }
const named = (id: string, trips: Trip[]): Named => {
  const trip = trips.find((t) => t.id === id)
  return { id, trip, name: trip?.name ?? id }
}

/** All of them with their totals, the latest first, and the ones the list doesn't have. */
export async function allTrips(): Promise<{ trips: Trip[]; unknown: string[]; totals: Map<string, number> }> {
  // Only receipts of a trip are in this index.
  const [trips, receipts] = await Promise.all([listRecords('trips'), notDeleted(db.receipts.orderBy('trip').toArray())])
  const totals = byTrip(receipts, await itemsOf(receipts))
  const known = new Set(trips.map((t) => t.id))
  return { trips, totals, unknown: [...totals.keys()].filter((id) => !known.has(id)) }
}

export interface TripCost {
  total_iqd: number
  count: number
  /** Largest first; one with more refunded than spent is below 0 and comes last. */
  byCategory: Array<{ category: Category; total_iqd: number }>
  /** The days of its first and its last purchase; null while there is none. */
  days: { start: string; end: string } | null
  dates: string[]
}

export async function costOf(id: string): Promise<TripCost> {
  const receipts = await notDeleted(db.receipts.where('trip').equals(id).toArray())
  const items = await itemsOf(receipts)
  const categories = new Map<Category, number>()
  for (const i of items) categories.set(i.category, (categories.get(i.category) ?? 0) + i.amount_iqd)
  const dates = receipts.map((r) => r.date).sort()
  return {
    total_iqd: sum(items), count: receipts.length, dates,
    byCategory: [...categories].map(([category, total_iqd]) => ({ category, total_iqd })).sort((a, b) => b.total_iqd - a.total_iqd || (a.category < b.category ? -1 : 1)),
    days: dates.length ? { start: dates[0], end: dates[dates.length - 1] } : null,
  }
}

/** What each cost within a month ('YYYY-MM') or a year ('YYYY'), and altogether; the largest first. */
export async function tripsIn(period: string): Promise<Array<Named & { within_iqd: number; total_iqd: number }>> {
  const [from, to] = period.length === 4 ? [`${period}-01-01`, `${period}-12-31`] : [`${period}-01`, `${period}-31`]
  const here = (await notDeleted(db.receipts.where('date').between(from, to, true, true).toArray())).filter((r) => r.trip)
  if (!here.length) return []
  const [trips, all, items] = await Promise.all([
    listRecords('trips'), Promise.all([...new Set(here.map((r) => r.trip!))].map((id) => notDeleted(db.receipts.where('trip').equals(id).toArray()))), itemsBetween(from, to),
  ])
  const within = byTrip(here, items)
  const totals = byTrip(all.flat(), await itemsOf(all.flat()))
  return [...within].map(([id, within_iqd]) => ({ ...named(id, trips), within_iqd, total_iqd: totals.get(id) ?? 0 }))
    .sort((a, b) => b.within_iqd - a.within_iqd || (a.name < b.name ? -1 : 1))
}

/** A purchase to choose from: what is on it, and the name of the trip it is in already. */
export interface Choice { receipt: Receipt; names: string[]; iqd: number; elsewhere: string | null }

function choices(receipts: Receipt[], items: Item[], trips: Trip[], id: string): Choice[] {
  const found = new Map(receipts.filter((r) => r.trip !== id).map((receipt) => [receipt.id, {
    receipt, names: [] as string[], iqd: 0, elsewhere: receipt.trip ? named(receipt.trip, trips).name : null,
  }]))
  for (const i of items.sort((a, b) => a.line - b.line)) {
    const c = found.get(i.receipt_id)
    if (c) { c.names.push(i.item); c.iqd += i.amount_iqd }
  }
  return [...found.values()]
}

const newest = (a: Receipt, b: Receipt) => (a.date === b.date ? (a.created_at < b.created_at ? 1 : -1) : a.date < b.date ? 1 : -1)

type Days = Pick<Trip, 'start' | 'end'>
/** The purchases of a trip's days that aren't in it, newest first. `but`: without the days it had before, which he was asked about then. */
export async function notInYet({ id, start, end }: Pick<Trip, 'id'> & Days, but: Days | null = null): Promise<Choice[]> {
  const to = end ?? '9999-12-31'
  const [receipts, items, trips] = await Promise.all([
    notDeleted(db.receipts.where('date').between(start, to, true, true).toArray()), itemsBetween(start, to), listRecords('trips'),
  ])
  return choices(receipts.filter((r) => !(but && isOn(but, r.date))).sort(newest), items, trips, id)
}

/** Every purchase that isn't in it, for the search. */
export async function allOthers(id: string): Promise<Choice[]> {
  const [receipts, items, trips] = await Promise.all([listReceipts(), db.items.toArray(), listRecords('trips')])
  return choices(receipts, items, trips, id)
}
