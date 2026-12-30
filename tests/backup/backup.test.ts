import 'fake-indexeddb/auto'
import { Blob as NodeBlob } from 'node:buffer'
import { beforeEach, expect, test } from 'vitest'
import { addMissing, countMissing, makeCopy, readCopy } from '../../src/backup/backup'
import { db } from '../../src/db/db'
import { deleteRecord, saveRecord } from '../../src/db/records'
import { deleteReceipt, saveReceipt, setBudget } from '../../src/db/repo'
import { completeDraft } from '../../src/domain/validate'
import { localDate } from '../../src/domain/dates'

const TABLES = ['receipts', 'items', 'budgets', 'income', 'savings', 'moves', 'recurring', 'debts', 'categories']
const iqd = { currency: 'IQD', fx_rate: 1, date: '2026-12-10' } as const
const buy = async (item: string, over = {}) => (await saveReceipt(completeDraft({
  store: 'Mazi', date: '2026-12-10', currency: 'IQD', payment_method: 'cash', receipt_total: null, warnings: [],
  items: [item, 'Gum'].map((name) => ({ item: name, original_text: null, quantity: 1, unit: 'pc' as const, unit_price: 1000, line_total: 1000, category: 'Food' as const })),
}, { today: '2026-12-10', currency: 'IQD', payment_method: 'cash' }), { source: 'text', fx_rate: 1, ...over })).id
const phone = async () => Object.fromEntries(await Promise.all(TABLES.map(async (t) => [t, await db.table(t).toArray()])))
const empty = async () => { await db.delete(); await db.open() }

beforeEach(async () => {
  await empty()
  await buy('شاي "حلو", 2\nlines')
  await saveRecord('income', { ...iqd, amount: 900_000, amount_iqd: 900_000, note: 'Salary' })
  const bank = await saveRecord('savings', { name: 'Bank', currency: 'IQD', goal: null, archived: false })
  await saveRecord('moves', { ...iqd, type: 'to_savings', savings_id: bank.id, amount: 5, amount_iqd: 5, note: '' })
  await saveRecord('recurring', { name: 'Rent', category: 'Bills', amount: 3, varies: false, currency: 'IQD', every_months: 1, due_day: 1, next_due: '2027-01-01', pay_from: 'everyday', active: true, note: '' })
  await saveRecord('debts', { ...iqd, person: 'Ali', type: 'lent', amount: 7, amount_iqd: 7, due: null, paid_from: 'everyday', let_go: false, note: '' })
  await setBudget('Food', 200_000)
  await saveRecord('categories', { id: 'Travel', name: 'Trips', color: '#0488a6', icon: 'plane', position: 80, hidden: false })
})

test('everything comes back on an empty phone exactly as it was, waiting to be sent', async () => {
  const before = await phone()
  const file = await makeCopy()
  expect(file.name).toBe(`Spending Tracker ${localDate()}.json`)
  const copy = readCopy(await file.text())
  await empty()
  expect(await countMissing(copy)).toBe(8)
  expect(await addMissing(copy)).toBe(8)
  expect(await phone()).toEqual(before) // new entries wait to be sent, before as after
})

test('the file holds no deleted entries, no photos and no sync state', async () => {
  const gone = await buy('Gone', { local_image: new NodeBlob(['photo']) })
  await deleteReceipt(gone)
  await deleteRecord('income', (await db.income.toArray())[0].id)
  await buy('With a photo', { local_image: new NodeBlob(['photo']) })
  const text = await (await makeCopy()).text()
  expect(text).not.toMatch(/Gone|Salary|sync_status|"deleted"|local_image/)
  expect(readCopy(text).tables.receipts).toHaveLength(2)
})

test('what is on the phone stays as it is, only what is missing is added', async () => {
  const copy = readCopy(await (await makeCopy()).text())
  const [receipt] = await db.receipts.toArray()
  const [income] = await db.income.toArray()
  await db.receipts.update(receipt.id, { note: 'newer', sync_status: 'synced' })
  await db.items.where('receipt_id').equals(receipt.id).and((i) => i.item === 'Gum').delete()
  await db.income.delete(income.id)
  expect(await countMissing(copy)).toBe(1)
  await addMissing(copy)
  expect(await db.receipts.toArray()).toMatchObject([{ note: 'newer', sync_status: 'synced' }])
  expect(await db.items.count()).toBe(1)
  expect(await db.income.toArray()).toEqual([income])
  expect(await addMissing(copy)).toBe(0)
})

test('a file from before a table existed can still be added', async () => {
  const old = JSON.parse(await (await makeCopy()).text())
  delete old.tables.debts
  await empty()
  expect(await addMissing(readCopy(JSON.stringify(old)))).toBe(7)
})

test.each([
  ['not JSON', 'hello', 'not a copy'], ['another file', '{"a":1}', 'not a copy'], ['nothing', '', 'not a copy'],
  ['from a newer app', '{"app":"spending-tracker","version":4,"tables":{}}', 'newer version'],
  ['a row without an id', '{"app":"spending-tracker","version":1,"tables":{"income":[{"amount":5}]}}', 'damaged'],
  ['an item without its receipt', '{"app":"spending-tracker","version":1,"tables":{"items":[{"id":"x"}]}}', 'damaged'],
  ['a table that is no list', '{"app":"spending-tracker","version":1,"tables":{"income":{}}}', 'damaged'],
])('%s is refused with a reason', (_what, text, reason) => {
  expect(() => readCopy(text)).toThrow(reason)
})
