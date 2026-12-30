import { cleanName } from '../categories/list'
import { db } from '../db/db'
import { deleteRecord, restoreRecord, saveRecord } from '../db/records'
import type { Receipt, Trip } from '../domain/types'
import { newTripId, type TripFields, tripProblem } from './list'

const GONE = "This isn't here any more."
const kept = async () => (await db.trips.toArray()).filter((t) => !t.deleted)

/** `had`: the name it has already. */
function check({ name, start, end, auto }: TripFields, others: Trip[], had?: string): TripFields {
  const problem = tripProblem({ name, start, end, auto }, others, name === had)
  if (problem) throw new Error(problem)
  return { name: name === had ? name : cleanName(name), start, end, auto }
}

/** Makes a trip. `id` is given for one that purchases have already, but the list doesn't. */
export const addTrip = (fields: TripFields, id?: string): Promise<Trip> => db.transaction('rw', db.trips, db.receipts, async () => {
  const checked = check(fields, await kept(), id)
  // Also the ids of deleted ones and of purchases whose trip went from the Sheet, or those would be in the new one.
  const used = [...await db.trips.toCollection().primaryKeys(), ...(await db.receipts.orderBy('trip').uniqueKeys()) as string[]]
  return saveRecord('trips', { ...checked, id: id ?? newTripId(checked.name, checked.start, used) })
})

/** The id stays, and with it everything stored. Purchases stay in it when its days change. */
export const changeTrip = (id: string, fields: TripFields): Promise<Trip> => db.transaction('rw', db.trips, async () => {
  const trips = await kept()
  const before = trips.find((t) => t.id === id)
  if (!before) throw new Error(GONE)
  return saveRecord('trips', { ...before, ...check(fields, trips.filter((t) => t !== before), before.name) })
})

/**
 * Puts purchases, by id, in a trip, or in none (''), those that `when` agrees to. Nothing else in them changes, so no balance and
 * no count does either (money/counts.ts). Returns where each one that moved was before.
 */
async function put(wanted: ReadonlyMap<string, string>, when: (r: Receipt) => boolean = () => true): Promise<Map<string, string>> {
  return db.transaction('rw', db.receipts, async () => {
    const updated_at = new Date().toISOString()
    const found = (await db.receipts.bulkGet([...wanted.keys()])).filter((r) => r !== undefined)
      .filter((r) => !r.deleted && (r.trip ?? '') !== wanted.get(r.id) && when(r))
    await db.receipts.bulkPut(found.map(({ trip: _was, ...r }): Receipt => {
      const trip = wanted.get(r.id)
      return { ...r, ...(trip && { trip }), updated_at, sync_status: 'pending' }
    }))
    return new Map(found.map((r) => [r.id, r.trip ?? '']))
  })
}

/** Adds purchases to a trip, also from another one. Undo puts each back where it was, unless it was moved again meanwhile. */
export async function addToTrip(id: string, receipts: Iterable<string>): Promise<{ count: number; undo: () => Promise<void> }> {
  const before = await db.transaction('rw', db.trips, db.receipts, async () => {
    const trip = await db.trips.get(id)
    if (!trip || trip.deleted) throw new Error(GONE)
    return put(new Map([...receipts].map((r) => [r, id])))
  })
  return { count: before.size, undo: async () => { await put(before, (r) => r.trip === id) } }
}

/** Deletes a trip, not its purchases: they only no longer belong to it. Undo brings it back, with those that are in no other one by now. */
export async function deleteTrip(id: string): Promise<{ trip: Trip; undo: () => Promise<void> }> {
  return db.transaction('rw', db.trips, db.receipts, async () => {
    const trip = await db.trips.get(id)
    if (!trip || trip.deleted) throw new Error(GONE)
    const inIt = await db.receipts.where('trip').equals(id).primaryKeys()
    const before = await put(new Map(inIt.map((r) => [r, ''])))
    await deleteRecord('trips', id)
    return {
      trip,
      undo: () => db.transaction('rw', db.trips, db.receipts, async () => {
        await restoreRecord('trips', trip)
        await put(before, (r) => !r.trip)
      }),
    }
  })
}
