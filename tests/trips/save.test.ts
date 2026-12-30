import 'fake-indexeddb/auto'
import { beforeEach, expect, test } from 'vitest'
import { db } from '../../src/db/db'
import { deleteRecord, listRecords } from '../../src/db/records'
import { deleteReceipt, getReceipt, listReceipts, restoreReceipt, saveReceipt } from '../../src/db/repo'
import type { DraftItem, Trip } from '../../src/domain/types'
import { completeDraft } from '../../src/domain/validate'
import { computeBalances } from '../../src/money/balances'
import { allOthers, allTrips, costOf, notInYet, tripsIn } from '../../src/trips/cost'
import { addToTrip, addTrip, changeTrip, deleteTrip } from '../../src/trips/save'

type Line = Partial<DraftItem> | number
const buy = async (date: string, lines: Line[], { trip, usd, store = 'Mazi' }: { trip?: string; usd?: number; store?: string } = {}) => (await saveReceipt(completeDraft({
  store, date, currency: usd ? 'USD' : 'IQD', payment_method: 'cash', receipt_total: null, warnings: [],
  items: lines.map((l) => ({ item: 'Bread', original_text: null, quantity: 1, unit: 'pc' as const, unit_price: null, line_total: 0, category: 'Groceries', ...(typeof l === 'number' ? { line_total: l } : l) })),
}, { today: date, currency: 'IQD', payment_method: 'cash' }), { source: 'manual', fx_rate: usd ?? 1, trip })).id
const pay = async (date: string, trip?: string) => { const id = await buy(date, [400000], { store: 'Rent', trip }); await db.receipts.update(id, { recurring_id: 'rent' }); return id }
const go = (name: string, start: string, end: string | null, auto = true) => addTrip({ name, start, end, auto })
const tripsOf = async () => Object.fromEntries((await db.receipts.toArray()).map((r) => [r.id, r.trip ?? '']))
/** Everything as it is stored, but for when it was changed and whether it is in the Sheet. */
const stored = async () => (await Promise.all([db.receipts.toArray(), db.items.toArray(), db.trips.toArray()]))
  .map((rows) => (rows as object[]).map((r) => ({ ...r, updated_at: '', sync_status: '' })))

beforeEach(async () => {
  await db.delete()
  await db.open()
})

test('a trip has the name it was made with as its id, and keeps it when it is renamed', async () => {
  const made = await go('  Istanbul ', '2026-12-20', '2026-12-25')
  expect(made).toMatchObject({ id: 'Istanbul', name: 'Istanbul', auto: true, sync_status: 'pending' })
  const tea = await buy('2026-12-21', [5000], { trip: made.id })
  const renamed = await changeTrip('Istanbul', { ...made, name: 'Turkey' })
  expect(renamed).toMatchObject({ id: 'Istanbul', name: 'Turkey', created_at: made.created_at })
  expect([(await costOf('Istanbul')).total_iqd, (await tripsOf())[tea]]).toEqual([5000, 'Istanbul'])
  // The name is free again, the id isn't.
  expect((await go('Istanbul', '2026-12-20', '2026-12-25')).id).toBe('Istanbul 2026')
})

test('the second Istanbul, years later, is another one', async () => {
  await go('Istanbul', '2026-12-20', '2026-12-25')
  const again = await go('Istanbul', '2031-05-01', '2031-05-04')
  expect([again.id, again.name]).toEqual(['Istanbul 2031', 'Istanbul'])
  await buy('2026-12-21', [5000], { trip: 'Istanbul' })
  await buy('2031-05-02', [7000], { trip: again.id })
  expect([(await costOf('Istanbul')).total_iqd, (await costOf('Istanbul 2031')).total_iqd]).toEqual([5000, 7000])
})

test('two taps make one trip, and an id is not used again while a deleted trip or a purchase has it', async () => {
  const tries = await Promise.allSettled([go('Istanbul', '2026-12-20', '2026-12-25'), go('Istanbul', '2026-12-20', '2026-12-25')])
  expect(tries.map((t) => t.status).sort()).toEqual(['fulfilled', 'rejected'])
  expect(await db.trips.count()).toBe(1)
  await deleteRecord('trips', 'Istanbul')
  expect((await go('Istanbul', '2027-01-01', '2027-01-02')).id).toBe('Istanbul 2027')
  // Its trip went from the Sheet: a new one with that name doesn't take the purchase in unasked.
  await buy('2020-01-01', [1000], { trip: 'Erbil' })
  expect((await go('erbil', '2027-02-01', '2027-02-02')).id).toBe('erbil 2027')
  // Added to the list on purpose it has them.
  expect((await addTrip({ name: 'Basra', start: '2020-01-01', end: '2020-01-01', auto: false }, 'Basra tour')).id).toBe('Basra tour')
})

test('what is wrong is refused also when the form let it through', async () => {
  await expect(go('=1+1', '2026-12-20', '2026-12-25')).rejects.toThrow('Start with a letter or a number')
  await expect(go('Istanbul', '2026-12-20', null)).rejects.toThrow('Pick the last day too')
  await expect(changeTrip('Gone', { name: 'Gone', start: '2026-12-20', end: null, auto: false })).rejects.toThrow("This isn't here any more.")
  await expect(addToTrip('Gone', ['x'])).rejects.toThrow("This isn't here any more.")
  await expect(deleteTrip('Gone')).rejects.toThrow("This isn't here any more.")
  expect([await db.trips.count(), (await go('2027', '2027-01-01', '2027-12-31')).id]).toEqual([0, '2027'])
})

test('shorter or longer days leave every purchase where it is', async () => {
  const made = await go('Istanbul', '2026-12-20', '2026-12-25')
  const first = await buy('2026-12-20', [5000], { trip: 'Istanbul' })
  const other = await buy('2026-12-26', [7000])
  await changeTrip('Istanbul', { ...made, start: '2026-12-22', end: '2026-12-28' })
  expect(await tripsOf()).toEqual({ [first]: 'Istanbul', [other]: '' })
})

test('purchases are put in it, and Undo puts each back where it was', async () => {
  await go('Istanbul', '2026-12-20', '2026-12-25')
  await go('Erbil', '2026-11-01', '2026-11-03')
  const [flight, elsewhere, already, gone] = [await buy('2026-10-20', [200000]), await buy('2026-11-02', [3000], { trip: 'Erbil' }), await buy('2026-12-21', [5000], { trip: 'Istanbul' }), await buy('2026-12-22', [1])]
  await deleteReceipt(gone)
  const before = await stored()
  await db.receipts.toCollection().modify({ sync_status: 'synced' })

  const { count, undo } = await addToTrip('Istanbul', [flight, elsewhere, already, gone, 'not there'])
  expect(count).toBe(2)
  expect(await tripsOf()).toEqual({ [flight]: 'Istanbul', [elsewhere]: 'Istanbul', [already]: 'Istanbul', [gone]: '' })
  expect((await db.receipts.where('sync_status').equals('pending').primaryKeys()).sort()).toEqual([flight, elsewhere].sort())
  await undo()
  expect(await stored()).toEqual(before)
  expect(await db.receipts.get(flight)).not.toHaveProperty('trip')
})

test('Undo leaves alone what was moved again or deleted meanwhile', async () => {
  await go('Istanbul', '2026-12-20', '2026-12-25')
  await go('Erbil', '2026-11-01', '2026-11-03')
  const [a, b, c] = [await buy('2026-12-20', [1000]), await buy('2026-12-21', [2000]), await buy('2026-12-22', [3000])]
  const { undo } = await addToTrip('Istanbul', [a, b, c])
  await addToTrip('Erbil', [a])
  await deleteReceipt(b)
  await undo()
  expect([(await tripsOf())[a], (await db.receipts.get(b))!.deleted, (await tripsOf())[c]]).toEqual(['Erbil', true, ''])
})

test('a deleted trip leaves its purchases, and Undo brings all of it back', async () => {
  await go('Istanbul', '2026-12-20', '2026-12-25')
  await go('Erbil', '2026-11-01', '2026-11-03')
  const [a, b] = [await buy('2026-12-20', [1000], { trip: 'Istanbul' }), await buy('2026-12-21', [{ line_total: 20 }], { trip: 'Istanbul', usd: 1400 })]
  const rent = await pay('2026-12-22', 'Istanbul')
  const other = await buy('2026-11-02', [3000], { trip: 'Erbil' })
  const before = await stored()

  const { trip, undo } = await deleteTrip('Istanbul')
  expect(trip.name).toBe('Istanbul')
  expect(await tripsOf()).toEqual({ [a]: '', [b]: '', [rent]: '', [other]: 'Erbil' })
  expect((await listRecords('trips')).map((t) => t.id)).toEqual(['Erbil'])
  expect((await db.receipts.toArray()).every((r) => !r.deleted)).toBe(true)
  await undo()
  expect(await stored()).toEqual(before)
})

test('Undo of a deleted trip leaves what was put in another one since', async () => {
  await go('Istanbul', '2026-12-20', '2026-12-25')
  await go('Erbil', '2026-11-01', '2026-11-03')
  const [a, b] = [await buy('2026-12-20', [1000], { trip: 'Istanbul' }), await buy('2026-12-21', [2000], { trip: 'Istanbul' })]
  const { undo } = await deleteTrip('Istanbul')
  await addToTrip('Erbil', [a])
  await undo()
  expect(await tripsOf()).toEqual({ [a]: 'Erbil', [b]: 'Istanbul' })
})

test('a purchase that is deleted leaves the total, and restored it is in its trip again', async () => {
  await go('Istanbul', '2026-12-20', '2026-12-25')
  const id = await buy('2026-12-20', [1000], { trip: 'Istanbul' })
  await buy('2026-12-21', [500], { trip: 'Istanbul' })
  const before = (await getReceipt(id))!
  await deleteReceipt(id)
  expect(await costOf('Istanbul')).toMatchObject({ total_iqd: 500, count: 1 })
  await restoreReceipt(before)
  expect(await costOf('Istanbul')).toMatchObject({ total_iqd: 1500, count: 2 })
})

test('dollars count as they were saved, refunds lower it, by category too', async () => {
  await go('Istanbul', '2026-12-20', '2026-12-25')
  await buy('2026-10-20', [{ item: 'Flight', category: 'Transport', line_total: 100 }], { trip: 'Istanbul', usd: 1400 })
  await buy('2026-12-20', [{ item: 'Hotel', category: 'Bills', line_total: 100 }], { trip: 'Istanbul', usd: 1500 })
  await buy('2026-12-21', [5000, { item: 'Tea', category: 'Café', line_total: 2000 }], { trip: 'Istanbul' })
  await buy('2026-12-22', [{ item: 'Coat', category: 'Shopping', line_total: -30000 }], { trip: 'Istanbul' })
  await buy('2026-12-22', [999])
  const cost = await costOf('Istanbul')
  expect(cost).toMatchObject({ total_iqd: 267000, count: 4, days: { start: '2026-10-20', end: '2026-12-22' } })
  expect(cost.byCategory.map((c) => [c.category, c.total_iqd])).toEqual([['Bills', 150000], ['Transport', 140000], ['Groceries', 5000], ['Café', 2000], ['Shopping', -30000]])
  expect(cost.byCategory.reduce((n, c) => n + c.total_iqd, 0)).toBe(cost.total_iqd)
  expect((await allTrips()).totals.get('Istanbul')).toBe(267000)
  expect(await costOf('Nothing')).toEqual({ total_iqd: 0, count: 0, byCategory: [], days: null, dates: [] })
})

test('the months of a trip over New Year add up to its total, and so do the years', async () => {
  await go('Erbil', '2026-12-30', '2027-01-02')
  await buy('2026-11-15', [70000], { trip: 'Erbil' })
  await buy('2026-12-31', [30000], { trip: 'Erbil' })
  await buy('2027-01-01', [{ line_total: 10 }], { trip: 'Erbil', usd: 1400 })
  await buy('2027-01-02', [-4000], { trip: 'Erbil' })
  await buy('2026-12-31', [999])
  const within = async (...periods: string[]) => (await Promise.all(periods.map(tripsIn))).map((found) => found.map((t) => [t.name, t.within_iqd, t.total_iqd]))
  expect(await within('2026-11', '2026-12', '2027-01')).toEqual([[['Erbil', 70000, 110000]], [['Erbil', 30000, 110000]], [['Erbil', 10000, 110000]]])
  expect(await within('2026', '2027')).toEqual([[['Erbil', 100000, 110000]], [['Erbil', 10000, 110000]]])
  expect(await within('2026-10', '2025')).toEqual([[], []])
})

test('a purchase whose trip is not in the list counts under its id', async () => {
  await buy('2026-12-20', [1000], { trip: 'From the Sheet' })
  await go('Istanbul', '2026-12-20', '2026-12-25')
  const all = await allTrips()
  expect([all.unknown, all.trips.map((t) => t.id), all.totals.get('From the Sheet')]).toEqual([['From the Sheet'], ['Istanbul'], 1000])
  expect(await tripsIn('2026-12')).toEqual([{ id: 'From the Sheet', name: 'From the Sheet', trip: undefined, within_iqd: 1000, total_iqd: 1000 }])
  expect((await notInYet({ id: 'Istanbul', start: '2026-12-20', end: '2026-12-25' })).map((c) => c.elsewhere)).toEqual(['From the Sheet'])
})

test('what is not in it yet: its days, both ends, without the days it had before', async () => {
  await go('Istanbul', '2026-12-20', '2026-12-25')
  const day = new Map<string, string>()
  for (const d of ['2026-12-19', '2026-12-20', '2026-12-25', '2026-12-26']) day.set(await buy(d, [1000, 500]), d)
  await buy('2026-12-22', [1], { trip: 'Istanbul' })
  await deleteReceipt(await buy('2026-12-22', [2]))
  const found = async (start: string, end: string | null, but: Pick<Trip, 'start' | 'end'> | null = null) => (await notInYet({ id: 'Istanbul', start, end }, but)).map((c) => day.get(c.receipt.id))
  expect(await found('2026-12-20', '2026-12-25')).toEqual(['2026-12-25', '2026-12-20'])
  expect(await found('2026-12-19', '2026-12-26', { start: '2026-12-20', end: '2026-12-25' })).toEqual(['2026-12-26', '2026-12-19'])
  expect(await found('2026-12-20', null)).toEqual(['2026-12-26', '2026-12-25', '2026-12-20'])
  expect((await notInYet({ id: 'Istanbul', start: '2026-12-20', end: '2026-12-20' }))[0]).toMatchObject({ names: ['Bread', 'Bread'], iqd: 1500, elsewhere: null })
  expect((await allOthers('Istanbul')).map((c) => day.get(c.receipt.id))).toEqual(['2026-12-26', '2026-12-25', '2026-12-20', '2026-12-19'])
})

test('no balance changes', async () => {
  const balances = async () => computeBalances({ receipts: await listReceipts(), income: [], moves: [], savings: [], recurring: [], today: '2026-12-30', usdToIqd: 1400 })
  await go('Istanbul', '2026-12-20', '2026-12-25')
  const ids = [await buy('2026-12-20', [1000]), await pay('2026-12-21')]
  const before = await balances()
  expect(before.everyday).toBe(-401000)
  const { undo } = await addToTrip('Istanbul', ids)
  expect(await balances()).toEqual(before)
  await undo()
  await addToTrip('Istanbul', ids)
  await deleteTrip('Istanbul')
  expect(await balances()).toEqual(before)
})
