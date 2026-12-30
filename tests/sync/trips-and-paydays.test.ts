import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { addMissing, makeCopy, readCopy } from '../../src/backup/backup'
import { db } from '../../src/db/db'
import { deleteRecord, saveRecord } from '../../src/db/records'
import { saveReceipt } from '../../src/db/repo'
import { completeDraft } from '../../src/domain/validate'
import { receivePayday } from '../../src/money/paydays'
import { loadSettings, saveSettings } from '../../src/settings'
import { syncNow } from '../../src/sync/sync'
import { Google } from '../apps-script/google'

const TODAY = '2026-12-30'
const BEFORE = 'tests/apps-script/before-trips' // the script of 30 December 2026: it has no trips and no paydays
const TABLES = ['receipts', 'items', 'income', 'trips', 'paydays']
let google: Google

const buy = async (trip?: string, id?: string) => (await saveReceipt(completeDraft({
  store: 'Mazi', date: TODAY, currency: 'IQD', payment_method: 'cash', receipt_total: null, warnings: [],
  items: [{ item: 'Tea', original_text: null, quantity: 1, unit: 'pc' as const, unit_price: 5000, line_total: 5000, category: 'Café' }],
}, { today: TODAY, currency: 'IQD', payment_method: 'cash' }), { id, source: 'text', fx_rate: 1, trip })).id
const goTo = (name: string) => saveRecord('trips', { id: name, name, start: TODAY, end: null, auto: true })
const job = () => saveRecord('paydays', { name: 'Office', kind: 'Salary', amount: 900_000, currency: 'IQD', every_months: 1, due_day: 1, next_due: '2027-01-01', active: true })
const earn = (more: { kind?: string; payday_id?: string } = {}) => saveRecord('income', { date: TODAY, amount: 900_000, currency: 'IQD', fx_rate: 1, amount_iqd: 900_000, note: '', ...more })
const phone = async () => Object.fromEntries(await Promise.all(TABLES.map(async (t) => [t, (await db.table(t).toArray()).map(({ sync_status: _s, ...r }) => r)])))
const pending = async () => (await Promise.all(['receipts', 'income', 'trips', 'paydays'].map((t) => db.table(t).where('sync_status').equals('pending').count()))).reduce((a, b) => a + b)
const newPhone = async () => { await db.delete(); await db.open() }

function startWith(scripts?: string) {
  google = new Google(scripts)
  vi.stubGlobal('fetch', google.fetch)
}

beforeEach(async () => {
  await newPhone()
  localStorage.clear()
  saveSettings({ apiUrl: 'https://example.invalid/exec', token: 'secret' })
})
afterEach(() => { vi.unstubAllGlobals() })

test('with the script from before, purchases and income go out, trips and paydays wait, and the phone keeps everything', async () => {
  startWith(BEFORE)
  await syncNow()
  await goTo('Erbil')
  const work = await job()
  const tea = await buy('Erbil')
  const pay = await earn({ kind: 'Salary', payday_id: work.id })
  const before = await phone()

  for (let i = 0; i < 3; i++) await expect(syncNow()).resolves.toMatchObject({ failed: 0, skipped: 0 })
  expect(await phone()).toEqual(before)
  expect(await pending()).toBe(2) // the trip and the payday
  expect([google.row('Receipts', tea), google.row('Income', pay.id)]).toEqual([expect.any(Array), expect.any(Array)])
  expect(google.log.filter((l) => l.includes('failed'))).toEqual([])
  expect(loadSettings()).toMatchObject({ tripsAndPaydays: false, sheetTrouble: null })
})

test('once the script is updated all of it reaches the Sheet in the same sync, and a new phone gets it back', async () => {
  startWith(BEFORE)
  await syncNow()
  await goTo('Erbil')
  const work = await job()
  const tea = await buy('Erbil')
  const plain = await buy()
  const pay = await earn({ kind: 'Salary', payday_id: work.id })
  await syncNow()
  const before = await phone()

  google.scripts = 'apps-script'
  await expect(syncNow()).resolves.toEqual({ pushed: 4, failed: 0, skipped: 0 })
  expect([await pending(), loadSettings().tripsAndPaydays]).toEqual([0, true])
  expect(google.tab('Receipts').rows[0].at(-1)).toBe('trip')
  expect([google.row('Receipts', tea)!.at(-1), google.row('Receipts', plain)![15] ?? '']).toEqual(['Erbil', ''])
  expect(google.row('Income', pay.id)!.slice(-2)).toEqual(['Salary', work.id])
  await syncNow()
  expect(await phone()).toEqual(before)

  await newPhone()
  await syncNow()
  expect(await phone()).toEqual(before)
})

test('after that an empty cell means none, on this phone and from the Sheet', async () => {
  startWith()
  await syncNow()
  await goTo('Erbil')
  const tea = await buy('Erbil')
  const pay = await earn({ kind: 'Gift' })
  await syncNow()
  google.type('Receipts', tea, 'trip', '')
  google.type('Income', pay.id, 'kind', '')
  await syncNow()
  expect(await db.receipts.get(tea)).not.toHaveProperty('trip')
  expect(await db.income.get(pay.id)).not.toHaveProperty('kind')

  await buy('Erbil', tea)
  await syncNow()
  await buy('', tea)
  await syncNow()
  expect(google.row('Receipts', tea)!.at(-1)).toBe('')
  expect(await db.receipts.get(tea)).not.toHaveProperty('trip')
})

test('a purchase that is changed without saying a trip keeps the one it has', async () => {
  const tea = await buy('Erbil')
  await buy(undefined, tea)
  expect((await db.receipts.get(tea))!.trip).toBe('Erbil')
  expect(await db.receipts.where('trip').equals('Erbil').count()).toBe(1)
})

test('a Sheet from before keeps its rows when the columns are added', async () => {
  startWith(BEFORE)
  const tea = await buy()
  const pay = await earn()
  await syncNow()
  const rows = [google.row('Receipts', tea)!.slice(), google.row('Income', pay.id)!.slice()]
  const before = await phone()
  google.scripts = 'apps-script'
  await expect(syncNow()).resolves.toEqual({ pushed: 0, failed: 0, skipped: 0 })
  expect([google.row('Receipts', tea)!.slice(0, 15), google.row('Income', pay.id)!.slice(0, 9)]).toEqual(rows)
  expect(await phone()).toEqual(before)
})

test('a trip or a payday deleted before the script knows them never gets there', async () => {
  startWith(BEFORE)
  await syncNow()
  await goTo('Erbil')
  const work = await job()
  await deleteRecord('trips', 'Erbil')
  await deleteRecord('paydays', work.id)
  await syncNow()
  google.scripts = 'apps-script'
  await syncNow()
  expect([await db.trips.count(), await db.paydays.count()]).toEqual([0, 0])
  expect([google.tab('Trips').rows.length, google.tab('Paydays').rows.length]).toEqual([1, 1])
})

test('the copy outside Google has them too', async () => {
  await goTo('Erbil')
  const work = await job()
  await buy('Erbil')
  await earn({ kind: 'Salary', payday_id: work.id })
  const before = await phone()
  const copy = readCopy(await (await makeCopy()).text())
  await newPhone()
  expect(await addMissing(copy)).toBe(4)
  expect(await phone()).toEqual(before)
})

test('income that a payday gave, its kind taken back and a payday that moved on reach the Sheet and a new phone', async () => {
  startWith()
  await syncNow()
  const work = await job()
  const { income, payday } = await receivePayday(work, { amount: 950_000, currency: 'IQD', date: TODAY, fxRate: null, note: 'Office', kind: 'Salary' })
  await syncNow()
  expect(google.row('Income', income.id)!.slice(-2)).toEqual(['Salary', work.id])
  const { kind: _k, ...unsaid } = income
  await saveRecord('income', unsaid)
  await syncNow()
  expect(google.row('Income', income.id)!.slice(-2)).toEqual(['', work.id])
  await syncNow()
  await newPhone()
  await syncNow()
  expect(await db.income.get(income.id)).not.toHaveProperty('kind')
  expect(await db.income.get(income.id)).toMatchObject({ payday_id: work.id, note: 'Office' })
  expect(await db.paydays.get(work.id)).toMatchObject({ next_due: payday!.next_due, amount: 950_000 })
})
