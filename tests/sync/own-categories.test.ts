import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { addMissing, makeCopy, readCopy } from '../../src/backup/backup'
import { categoryList } from '../../src/categories/list'
import { addCategory, changeCategory } from '../../src/categories/save'
import { db } from '../../src/db/db'
import { deleteRecord, saveRecord } from '../../src/db/records'
import { deleteReceipt, saveReceipt, setBudget } from '../../src/db/repo'
import { completeDraft } from '../../src/domain/validate'
import { loadSettings, saveSettings } from '../../src/settings'
import { whatWaits } from '../../src/sync/own-categories'
import { pullAll, syncNow } from '../../src/sync/sync'
import { Google } from '../apps-script/google'

const TODAY = '2026-12-10'
const BEFORE = 'tests/apps-script/before-categories' // the script of 29 December 2026: it knows the eight and no others
const LOOK = { color: '#0488a6', icon: 'school' }
const TABLES = ['receipts', 'items', 'budgets', 'income', 'savings', 'moves', 'recurring', 'debts', 'categories']
let google: Google

const buy = async (lines: Array<[string, string]>, id?: string) => (await saveReceipt(completeDraft({
  store: 'Mazi', date: TODAY, currency: 'IQD', payment_method: 'cash', receipt_total: null, warnings: [],
  items: lines.map(([item, category]) => ({ item, original_text: null, quantity: 1, unit: 'pc' as const, unit_price: 5000, line_total: 5000, category })),
}, { today: TODAY, currency: 'IQD', payment_method: 'cash' }), { id, source: 'text', fx_rate: 1 })).id
const pay = (category: string) => saveRecord('recurring', { name: 'Course', category, amount: 90_000, varies: false, currency: 'IQD', every_months: 1, due_day: 1, next_due: '2027-02-01', pay_from: 'everyday', active: true, note: '' })
const status = async (id: string) => (await db.receipts.get(id))?.sync_status
/** Everything on the phone, without whether it was sent. */
const phone = async () => Object.fromEntries(await Promise.all(TABLES.map(async (t) => [t, (await db.table(t).toArray()).map(({ sync_status: _s, ...r }) => r)])))
const pending = async () => (await Promise.all(TABLES.filter((t) => t !== 'items').map((t) => db.table(t).where('sync_status').equals('pending').count()))).reduce((a, b) => a + b)
const shown = async () => categoryList(await db.categories.toArray())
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

test('with the script from before, a purchase in a new category waits on the phone and nothing is lost', async () => {
  startWith(BEFORE)
  await syncNow()
  expect(loadSettings().ownCategories).toBe(false)
  const education = await addCategory({ name: 'Education', ...LOOK })
  const book = await buy([['Book', education], ['Tea', 'Café']])
  const taxi = await buy([['Taxi', 'Transport']])
  const course = await pay(education)
  const rent = await pay('Bills')
  await setBudget(education, 100_000)
  await setBudget('Food', 200_000)
  const before = await phone()

  for (let i = 0; i < 3; i++) await expect(syncNow()).resolves.toMatchObject({ failed: 0, skipped: 0 })
  expect(await phone()).toEqual(before)
  expect([await status(book), await status(taxi)]).toEqual(['pending', 'synced'])
  expect([(await db.recurring.get(course.id))!.sync_status, (await db.recurring.get(rent.id))!.sync_status]).toEqual(['pending', 'synced'])
  expect(google.row('Receipts', book)).toBeUndefined()
  expect(google.log.filter((l) => l.includes('failed'))).toEqual([])
  expect(loadSettings()).toMatchObject({ ownCategories: false, sheetTrouble: null, lastSyncAt: expect.any(String) })
  expect(await whatWaits()).toBe('new categories (with what you put in them)')
  expect(await pending()).toBe(4) // the category, the purchase, the payment and the budget
})

test('once the script is updated everything that waited goes out in the same sync', async () => {
  startWith(BEFORE)
  await syncNow()
  const education = await addCategory({ name: 'Education', ...LOOK })
  const book = await buy([['Book', education]])
  await pay(education)
  await setBudget(education, 100_000)
  await changeCategory('Café', { name: 'Coffee' })
  await syncNow()
  const before = await phone()

  google.scripts = 'apps-script'
  await expect(syncNow()).resolves.toEqual({ pushed: 5, failed: 0, skipped: 0 })
  expect([await pending(), await whatWaits(), loadSettings().ownCategories]).toEqual([0, null, true])
  expect(google.row('Receipts', book)).toBeDefined()
  expect(google.tab('Items').rows[1]).toContain('Education')
  expect(google.tab('Categories').rows.map((r) => r.slice(0, 2))).toEqual([['id', 'name'], ['Café', 'Coffee'], ['Education', 'Education']])
  await syncNow()
  expect(await phone()).toEqual(before)

  // A new phone, or the laptop, gets the list back.
  await newPhone()
  await syncNow()
  expect(await phone()).toEqual(before)
  expect((await shown()).of('Café').name).toBe('Coffee')
  expect((await shown()).of('Education')).toMatchObject(LOOK)
})

test('a purchase in the Sheet that is moved to a new category keeps its old row there until the script is updated', async () => {
  startWith(BEFORE)
  const id = await buy([['Book', 'Other']])
  await syncNow()
  const education = await addCategory({ name: 'Education', ...LOOK })
  await buy([['Book', education]], id)
  for (let i = 0; i < 2; i++) await syncNow()
  expect(google.tab('Items').rows[1]).toContain('Other')
  expect([(await db.items.toArray()).map((i) => i.category), await status(id)]).toEqual([['Education'], 'pending'])

  google.scripts = 'apps-script'
  await syncNow()
  expect(google.tab('Items').rows).toHaveLength(2)
  expect(google.tab('Items').rows[1]).toContain('Education')
  expect(await status(id)).toBe('synced')
})

test('what is deleted while it waits still leaves the Sheet', async () => {
  startWith(BEFORE)
  const id = await buy([['Book', 'Other']])
  const course = await pay('Bills')
  await syncNow()
  const education = await addCategory({ name: 'Education', ...LOOK })
  await buy([['Book', education]], id)
  await saveRecord('recurring', { ...course, category: education })
  await deleteReceipt(id)
  await deleteRecord('recurring', course.id)
  await expect(syncNow()).resolves.toMatchObject({ failed: 0 })
  expect([google.row('Receipts', id), google.row('Recurring', course.id)]).toEqual([undefined, undefined])
  expect([await db.receipts.count(), await db.recurring.count()]).toEqual([0, 0])
})

test('a new name for one of the eight shows at once and stays on the phone until the script is updated', async () => {
  startWith(BEFORE)
  const tea = await buy([['Tea', 'Café']])
  await syncNow()
  await changeCategory('Café', { name: 'Coffee' })
  await expect(syncNow()).resolves.toEqual({ pushed: 0, failed: 0, skipped: 0 })
  expect((await shown()).of('Café').name).toBe('Coffee')
  expect([await status(tea), await whatWaits()]).toEqual(['synced', 'changes to categories'])
})

test('nothing in a new category is sent before the script has answered once', async () => {
  startWith()
  const education = await addCategory({ name: 'Education', ...LOOK })
  await buy([['Book', education]])
  await expect(syncNow()).resolves.toEqual({ pushed: 2, failed: 0, skipped: 0 })
  const first = google.log.indexOf('pull')
  expect(google.log.slice(0, first)).toEqual([])
  expect(await pending()).toBe(0)
})

test('a category typed into the Sheet by hand arrives as it is, and the purchase with it', async () => {
  startWith()
  await buy([['Bread', 'Groceries']])
  await syncNow()
  const [bread] = await db.items.toArray()
  google.type('Items', bread.id, 'category', 'Grocereis')
  await syncNow()
  expect(await db.items.toArray()).toEqual([{ ...bread, category: 'Grocereis' }])
  expect((await shown()).of('Grocereis')).toMatchObject({ name: 'Grocereis', color: (await shown()).of('Other').color })
  expect(loadSettings()).toMatchObject({ skippedRows: 0, sheetTrouble: null })
})

test('typed by hand while the script is from before, it is only counted, and the phone keeps its own copy', async () => {
  startWith(BEFORE)
  await buy([['Bread', 'Groceries'], ['Milk', 'Groceries']])
  await syncNow()
  const before = await phone()
  google.type('Items', (await db.items.toArray())[0].id, 'category', 'Grocereis')
  await syncNow()
  expect(await phone()).toEqual(before)
  expect(loadSettings()).toMatchObject({ skippedRows: 1, sheetTrouble: { held: 0, kept: 1, rows: [] } })
})

test('the list of categories has the same care as the rest of the Sheet', async () => {
  startWith()
  for (const name of ['Education', 'Travel', 'Family']) await addCategory({ name, ...LOOK })
  await syncNow()
  const before = await phone()

  // A cell that can't be read: the row is named, and the phone keeps its own copy.
  google.type('Categories', 'Travel', 'position', 'last')
  await syncNow()
  expect(loadSettings().sheetTrouble).toMatchObject({ held: 0, kept: 1, rows: [{ tab: 'Categories', row: 4, id: 'Travel', column: 'position' }] })
  expect(await phone()).toEqual(before)
  google.type('Categories', 'Travel', 'position', 90)

  // The whole tab emptied: it asks first.
  google.tab('Categories').rows.length = 1
  await syncNow()
  expect(loadSettings().sheetTrouble).toMatchObject({ held: 3 })
  expect(await phone()).toEqual(before)
  await pullAll({ do: 'remove', upTo: 3 })
  expect(await db.categories.count()).toBe(0)
})

test('empty cells and strange ones in the tab still give a category that can be used', async () => {
  startWith()
  await addCategory({ name: 'Education', ...LOOK })
  await syncNow()
  for (const [column, value] of [['name', ''], ['color', 'blue'], ['icon', ''], ['position', ''], ['hidden', '']]) google.type('Categories', 'Education', column, value)
  await syncNow()
  const other = (await shown()).of('Other')
  expect((await shown()).of('Education')).toMatchObject({ name: 'Education', color: other.color, icon: other.icon, hidden: false })
  expect((await shown()).shown.at(-1)!.id).toBe('Other')
})

test('the copy on the phone has the categories, and is put back in both directions', async () => {
  startWith(BEFORE)
  await syncNow()
  const education = await addCategory({ name: 'Education', ...LOOK })
  await buy([['Book', education]])
  const before = await phone()
  const copy = readCopy(await (await makeCopy()).text())
  await newPhone()
  expect(await addMissing(copy)).toBe(2)
  expect(await phone()).toEqual(before)
  await syncNow() // with the script from before it waits again, and stays
  expect(await phone()).toEqual(before)
  expect(await pending()).toBe(2)

  // A copy from before categories has no such table.
  const { categories: _c, ...tables } = copy.tables
  const old = readCopy(JSON.stringify({ app: 'spending-tracker', version: 1, made_at: '', tables }))
  await newPhone()
  expect(await addMissing(old)).toBe(1)
  expect((await shown()).of((await db.items.toArray())[0].category).name).toBe('Education')
})
