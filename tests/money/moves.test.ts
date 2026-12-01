import 'fake-indexeddb/auto'
import { beforeEach, expect, test } from 'vitest'
import { db } from '../../src/db/db'
import { saveRecord } from '../../src/db/records'
import { RATE_MESSAGE, recordMove } from '../../src/money/moves'

beforeEach(async () => {
  await db.delete()
  await db.open()
})

test('an IQD move is saved as given', async () => {
  const place = await saveRecord('savings', { name: 'Fund', currency: 'IQD', goal: null, archived: false })
  await recordMove({ type: 'to_savings', place, amount: 50000, note: ' x ', usdToIqd: null, date: '2026-12-01' })
  const [m] = await db.moves.toArray()
  expect(m).toMatchObject({ type: 'to_savings', savings_id: place.id, amount: 50000, currency: 'IQD', fx_rate: 1, amount_iqd: 50000, note: 'x', date: '2026-12-01', sync_status: 'pending' })
})

test('a USD move keeps the rate and the IQD value', async () => {
  const place = await saveRecord('savings', { name: 'Dollars', currency: 'USD', goal: null, archived: false })
  await recordMove({ type: 'update', place, amount: 100.5, note: '', usdToIqd: 1310, date: '2026-12-01' })
  const [m] = await db.moves.toArray()
  expect(m).toMatchObject({ currency: 'USD', fx_rate: 1310, amount_iqd: 131655, amount: 100.5 })
})

test('a USD move without a rate throws and saves nothing', async () => {
  const place = await saveRecord('savings', { name: 'Dollars', currency: 'USD', goal: null, archived: false })
  await expect(recordMove({ type: 'update', place, amount: 5, note: '', usdToIqd: null, date: '2026-12-01' })).rejects.toThrow(RATE_MESSAGE)
  expect(await db.moves.count()).toBe(0)
})
