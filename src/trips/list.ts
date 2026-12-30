import { cleanName } from '../categories/list'
import { addDays, shortDate } from '../domain/dates'
import { formatPlain } from '../domain/money'
import { fold } from '../domain/search'
import type { Receipt, Trip } from '../domain/types'
import { daysUntil } from '../money/schedule'

/*
 * Trips and events. A purchase belongs to one of them at most, by its id (Receipt.trip), so what they cost never counts anything
 * twice. Which one a purchase goes in by itself, which ones are offered, and how they are named is decided here.
 */

export type TripFields = Pick<Trip, 'name' | 'start' | 'end' | 'auto'>
type Days = Pick<Trip, 'start' | 'end'>

export const MAX_NAME = 30
const MOST_DAYS = 366
const QUIET_DAYS = 90
export const NO_NAME = 'Enter a name'
export const NO_LAST_DAY = 'Pick the last day too. You can change it later.'

/** Both days count. Null while the last one isn't known. */
export const lengthOf = ({ start, end }: Days) => (end === null ? null : daysUntil(end, start) + 1)
export const isOn = ({ start, end }: Days, day: string) => start <= day && (end === null || day <= end)
/** Whether purchases go in by themselves. Without a last day, which only the Sheet can bring about, they don't: forgotten, it would take years of them. */
export const takesAll = (t: Trip) => t.auto && t.end !== null

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
/** Of two on the same day, the one that began later, and then the shorter one: a weekend away during a long stay. */
const closest = (a: Trip, b: Trip) => cmp(b.start, a.start) || cmp(a.end ?? '9', b.end ?? '9') || cmp(b.created_at, a.created_at)

/** The trip that a purchase of this day goes in by itself; '' for none. */
export const tripOf = (day: string, trips: Trip[]): string => trips.filter((t) => takesAll(t) && isOn(t, day)).sort(closest)[0]?.id ?? ''

/** What he said about trips for one purchase, by id: in it, or not. */
export type Said = ReadonlyMap<string, boolean>

/** For the entry box: the ones that are on that day, or that he picked for it, and the one the purchase goes in. `said`: by him, not by its day. */
export function tripsFor(day: string, trips: Trip[], said: Said): { offered: Trip[]; trip: string; said: boolean } {
  const offered = trips.filter((t) => isOn(t, day) || said.get(t.id))
  return {
    offered, said: offered.some((t) => said.has(t.id)),
    trip: offered.find((t) => said.get(t.id))?.id ?? tripOf(day, offered.filter((t) => !said.has(t.id))),
  }
}

/** After a tap on one of them: in it and in no other, or, when it was in it already, in none. */
export function afterTap(id: string, { offered, trip }: { offered: Trip[]; trip: string }, said: Said): Said {
  const now = new Map(said)
  // A tap on the wrong one, taken back: of the others the day decides again, or the purchase would be left out of the trip he is on.
  const takenBack = id === trip && said.get(id)
  for (const t of offered) { if (takenBack) now.delete(t.id); else now.set(t.id, t.id === id && id !== trip) }
  return takenBack ? now.set(id, false) : now
}

/**
 * An event that was never given a last day is over after three months with nothing new in it: forgotten, it would stand under every
 * purchase for good. `newest`: the day of the last one in it. Putting a new one in it in another way starts it again.
 */
export const isQuiet = (t: Days, newest: string | undefined, today: string) => t.end === null && (newest && newest > t.start ? newest : t.start) < addDays(today, -QUIET_DAYS)

/** The ones the entry box may offer. */
export function stillOffered(trips: Trip[], receipts: Receipt[], today: string): Trip[] {
  const newest = new Map<string, string>()
  for (const r of receipts) if (r.trip && !r.deleted && r.date > (newest.get(r.trip) ?? '')) newest.set(r.trip, r.date)
  return trips.filter((t) => !isQuiet(t, newest.get(t.id), today))
}

/**
 * What was chosen by hand for a saved purchase; null when it is where its day puts it. Then it follows the day, when that is
 * changed. A regular payment goes in by hand only.
 */
export function chosenFor(r: Receipt, trips: Trip[]): string | null {
  const trip = r.trip ?? ''
  return trip === (r.recurring_id ? '' : tripOf(r.date, trips)) ? null : trip
}

const away = (t: Trip, day: string) => (isOn(t, day) ? 0 : day < t.start ? daysUntil(t.start, day) : daysUntil(day, t.end ?? day))
/** The nearest to a day first: those that are on, then a few days off, then years. */
export const nearestTo = (day: string, trips: Trip[]) => [...trips].sort((a, b) => away(a, day) - away(b, day) || closest(a, b))

const sameName = (a: string, b: string) => fold(a).replace(/\s/g, '') === fold(b).replace(/\s/g, '')
const overlap = (a: Days, b: Days) => (a.end === null || b.start <= a.end) && (b.end === null || a.start <= b.end)

/** What is wrong with a trip that is made or changed; null when nothing is. `kept`: a name that stays, also one from the Sheet that couldn't be typed here. */
export function tripProblem({ name: text, start, end, auto }: TripFields, others: Trip[], kept = false): string | null {
  const name = cleanName(text)
  if (!name) return NO_NAME
  if (!kept && [...name].length > MAX_NAME) return `Use ${MAX_NAME} letters or fewer`
  // The Sheet would take "=…" or "+…" for a sum.
  if (!kept && !/^[\p{L}\p{N}\p{Extended_Pictographic}]/u.test(name)) return 'Start with a letter or a number'
  if (!start) return 'Pick the first day'
  if (end !== null && end < start) return 'The last day is before the first'
  if (auto && end === null) return NO_LAST_DAY
  // A year typed wrong, or a trip nobody ended.
  if (auto && lengthOf({ start, end })! > MOST_DAYS) return 'That is more than a year. Check the last day.'
  // On other days the same name is another trip: Istanbul again, years later.
  const twin = others.find((t) => sameName(t.name, name) && overlap(t, { start, end }))
  return twin ? `You have ${twin.name} on these days already` : null
}

/** What to store for a new one: its name, so that the Sheet can be read. The second Istanbul has its year too, and a third in that year a number. */
export function newTripId(name: string, start: string, used: Iterable<string>): string {
  const ids = [...used]
  const taken = (id: string) => ids.some((u) => sameName(u, id))
  if (!taken(name)) return name
  const year = start.slice(0, 4)
  const dated = name.includes(year) ? name : `${name} ${year}`
  for (let n = 1; ; n++) {
    const id = n === 1 ? dated : `${dated} ${n}`
    if (!taken(id)) return id
  }
}

/** "20 to 25 Dec", "28 Nov to 3 Dec 2025", "28 Dec 2026 to 3 Jan 2027": a year is said when it isn't this one, and over New Year both are. */
function range(start: string, end: string, today: string): string {
  if (start.slice(0, 4) !== end.slice(0, 4)) return `${shortDate(start, '')} to ${shortDate(end, '')}`
  return `${start.slice(0, 7) === end.slice(0, 7) ? Number(start.slice(8)) : shortDate(start, start)} to ${shortDate(end, today)}`
}

export function daysLabel({ start, end }: Days, today: string): string {
  if (end === null) return `${start > today ? 'From' : 'Since'} ${shortDate(start, today)}`
  return start === end ? shortDate(start, today) : range(start, end, today)
}

/** The same behind "12 purchases …": "from 20 to 25 Dec", "of 20 Dec", "since 3 Nov". */
export function ofDays({ start, end }: Days, today: string): string {
  if (end === null) return `since ${shortDate(start, today)}`
  return start === end ? `of ${shortDate(start, today)}` : `from ${range(start, end, today)}`
}

/** Purchases of its days are offered once: on the screen that opens after it was made, or after its days were changed. `but`: the days asked about before. */
export interface Offer { but: Days | null }

/** What a change brings to be asked about: its new days, or all of them when it takes everything from now on. */
export function offerAfter(before: Trip, after: Trip): Offer | null {
  if (after.auto && !before.auto) return { but: null }
  const grew = after.start < before.start || (before.end !== null && (after.end === null || after.end > before.end))
  return grew ? { but: { start: before.start, end: before.end } } : null
}

export const tripPath = (id: string) => `/trips/${encodeURIComponent(id).replace(/\./g, '%2E')}`
export const purchases = (n: number) => `${formatPlain(n, 'IQD')} ${n === 1 ? 'purchase' : 'purchases'}`
