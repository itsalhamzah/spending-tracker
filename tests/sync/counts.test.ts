import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { saveRecord } from '../../src/db/records'
import { deleteReceipt } from '../../src/db/repo'
import { saveSettings } from '../../src/settings'
import { syncNow } from '../../src/sync/sync'
import { Google } from '../apps-script/google'
import { buy, potsNow } from '../money/money-now'

/* What a corrected count does between the phone and the real script over a pretend Sheet. */

let google: Google
beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  saveSettings({ apiUrl: 'https://example.invalid/exec', token: 'secret', usdToIqd: 1500 })
  google = new Google()
  vi.stubGlobal('fetch', google.fetch)
})
afterEach(() => { vi.unstubAllGlobals() })

const iqd = { currency: 'IQD', fx_rate: 1 } as const
/** What another phone, or this one after a new start, reads from the Sheet. */
async function onNewPhone() {
  await db.delete()
  await db.open()
  await syncNow()
  return potsNow()
}

test('the Sheet gets the corrected count, and a pull never corrects one itself', async () => {
  await saveRecord('income', { date: '2026-12-01', amount: 100_000, amount_iqd: 100_000, note: '', ...iqd })
  const taxi = await buy(5000, '2026-12-03')
  const count = await saveRecord('moves', { date: '2026-12-10', type: 'update', savings_id: null, amount: -12_000, amount_iqd: -12_000, note: 'Balance update', ...iqd })
  await syncNow()

  await buy(7000, '2026-12-03', { id: taxi.id })
  const twice = await buy(5000, '2026-12-03')
  await deleteReceipt(twice.id)
  await syncNow()
  expect(google.row('Moves', count.id)![google.tab('Moves').rows[0].indexOf('amount')]).toBe(-10_000)
  expect(await potsNow()).toEqual({ everyday: 83_000 })
  expect(await onNewPhone()).toEqual({ everyday: 83_000 })

  // By hand in the Sheet both rows are in view, and the app keeps to what they say.
  const item = (await db.items.toArray())[0]
  google.type('Items', item.id, 'line_total', 9000)
  await syncNow()
  expect(await potsNow()).toEqual({ everyday: 81_000 })
  expect((await db.moves.get(count.id))!.amount).toBe(-10_000)
})
