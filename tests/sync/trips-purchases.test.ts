import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { listRecords } from '../../src/db/records'
import { saveReceipt } from '../../src/db/repo'
import { completeDraft } from '../../src/domain/validate'
import { saveSettings } from '../../src/settings'
import { syncNow } from '../../src/sync/sync'
import { allTrips, costOf } from '../../src/trips/cost'
import { addToTrip, addTrip, changeTrip, deleteTrip } from '../../src/trips/save'
import { Google } from '../apps-script/google'

let google: Google
const buy = async (date: string, amount: number, trip?: string) => (await saveReceipt(completeDraft({
  store: 'Mazi', date, currency: 'IQD', payment_method: 'cash', receipt_total: null, warnings: [],
  items: [{ item: 'Tea', original_text: null, quantity: 1, unit: 'pc' as const, unit_price: amount, line_total: amount, category: 'Café' }],
}, { today: date, currency: 'IQD', payment_method: 'cash' }), { source: 'text', fx_rate: 1, trip })).id
const inSheet = (id: string) => google.row('Receipts', id)!.at(-1) ?? ''
const onPhone = async (id: string) => (await db.receipts.get(id))!.trip ?? ''
const newPhone = async () => { await db.delete(); await db.open() }
/** After a sync the Sheet says the same as the phone about each purchase, and a second sync changes nothing. */
async function same(ids: string[]) {
  await syncNow()
  const phone = await Promise.all(ids.map(onPhone))
  expect(ids.map(inSheet)).toEqual(phone)
  await expect(syncNow()).resolves.toMatchObject({ pushed: 0, failed: 0 })
  expect(await Promise.all(ids.map(onPhone))).toEqual(phone)
  return phone
}

beforeEach(async () => {
  await newPhone()
  localStorage.clear()
  saveSettings({ apiUrl: 'https://example.invalid/exec', token: 'secret' })
  google = new Google()
  vi.stubGlobal('fetch', google.fetch)
})
afterEach(() => { vi.unstubAllGlobals() })

test('a trip is made, old purchases are put in it, it is deleted and brought back: the Sheet says the same each time', async () => {
  const ids = [await buy('2026-10-20', 200_000), await buy('2026-12-21', 5000), await buy('2026-12-22', 7000)]
  expect(await same(ids)).toEqual(['', '', ''])

  const trip = await addTrip({ name: 'Istanbul', start: '2026-12-20', end: '2026-12-25', auto: true })
  await addToTrip(trip.id, ids.slice(0, 2))
  expect(await same(ids)).toEqual(['Istanbul', 'Istanbul', ''])
  expect(google.row('Trips', 'Istanbul')).toBeTruthy()

  const { undo } = await deleteTrip(trip.id)
  expect(await same(ids)).toEqual(['', '', ''])
  expect(await listRecords('trips')).toEqual([])

  await undo()
  expect(await same(ids)).toEqual(['Istanbul', 'Istanbul', ''])
  expect(await costOf('Istanbul')).toMatchObject({ total_iqd: 205_000, count: 2 })

  // A new phone gets all of it.
  await newPhone()
  await syncNow()
  expect(await costOf('Istanbul')).toMatchObject({ total_iqd: 205_000, count: 2 })
  expect(await listRecords('trips')).toMatchObject([{ id: 'Istanbul', name: 'Istanbul', start: '2026-12-20', end: '2026-12-25', auto: true }])
})

test('names that look like a number, two Istanbuls and a rename come back as they were', async () => {
  const year = await addTrip({ name: '2027', start: '2027-01-01', end: '2027-01-05', auto: true })
  const first = await addTrip({ name: 'Istanbul', start: '2026-12-20', end: '2026-12-25', auto: true })
  const second = await addTrip({ name: 'Istanbul', start: '2031-05-01', end: null, auto: false })
  const ids = [await buy('2027-01-02', 1000, year.id), await buy('2026-12-21', 2000, first.id), await buy('2031-05-02', 3000, second.id)]
  await changeTrip(first.id, { ...first, name: 'Turkey' })
  expect(await same(ids)).toEqual(['2027', 'Istanbul', 'Istanbul 2031'])
  await newPhone()
  await syncNow()
  expect((await listRecords('trips')).map((t) => [t.id, t.name, t.end])).toEqual([['Istanbul 2031', 'Istanbul', null], ['2027', '2027', '2027-01-05'], ['Istanbul', 'Turkey', '2026-12-25']])
  expect([...(await allTrips()).totals]).toEqual(expect.arrayContaining([['2027', 1000], ['Istanbul', 2000], ['Istanbul 2031', 3000]]))
})

test('a trip that is typed in the Sheet for a purchase is shown by that name and can be put in the list', async () => {
  const id = await buy('2026-12-21', 5000)
  await syncNow()
  google.type('Receipts', id, 'trip', 'Basra')
  await syncNow()
  expect(await allTrips()).toMatchObject({ trips: [], unknown: ['Basra'] })
  await addTrip({ name: 'Basra', start: '2026-12-21', end: '2026-12-21', auto: false }, 'Basra')
  expect(await same([id])).toEqual(['Basra'])
  expect(await allTrips()).toMatchObject({ trips: [{ id: 'Basra' }], unknown: [] })
})
