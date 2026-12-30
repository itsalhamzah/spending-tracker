import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { saveRecord } from '../../src/db/records'
import { payRecurring, removeReceipt } from '../../src/money/payments'
import { saveSettings } from '../../src/settings'
import { syncNow } from '../../src/sync/sync'
import { Google } from '../apps-script/google'

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  saveSettings({ apiUrl: 'https://example.invalid/exec', token: 'secret' })
})
afterEach(() => { vi.unstubAllGlobals() })

test('the payment that moved the date is still known after a trip through the Sheet, and the Sheet gets the earlier date', async () => {
  const google = new Google()
  vi.stubGlobal('fetch', google.fetch)
  const rent = await saveRecord('recurring', { name: 'Rent', category: 'Bills', amount: 300_000, varies: false, currency: 'IQD', every_months: 1, due_day: 31, next_due: '2027-01-31', pay_from: 'everyday', active: true, note: '' })
  const paid = await payRecurring(rent.id, { amount: 300_000, date: '2027-01-30', fxRate: 1 })
  await syncNow()
  // A phone that starts empty has only what the Sheet holds.
  await db.delete()
  await db.open()
  await syncNow()
  expect((await db.recurring.get(rent.id))!.next_due).toBe('2027-02-28')

  expect(await removeReceipt((await db.receipts.get(paid.id))!)).toMatchObject({ kind: 'back', due: '2027-01-31' })
  await syncNow()
  const { rows } = google.tab('Recurring')
  expect(rows[1][rows[0].indexOf('next_due')]).toBe('2027-01-31')
  expect(google.tab('Receipts').rows).toHaveLength(1) // the header
})
