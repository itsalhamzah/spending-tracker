import 'fake-indexeddb/auto'
import { beforeEach, expect, test } from 'vitest'
import { categoryList } from '../../src/categories/list'
import { movePast, namesOutside, pastOf } from '../../src/categories/past'
import { addCategory, changeCategory, moveCategory } from '../../src/categories/save'
import { db } from '../../src/db/db'
import { categoryHistory, deleteReceipt, saveReceipt } from '../../src/db/repo'
import { completeDraft } from '../../src/domain/validate'
import { guessCategory } from '../../src/entry/categories'

const LOOK = { color: '#0488a6', icon: 'school' }
const defaults = { today: '2026-12-10', currency: 'IQD', payment_method: 'cash' } as const
const buy = async (lines: Array<[string, string]>, date = '2026-12-10') => (await saveReceipt(completeDraft({
  store: null, date, currency: 'IQD', payment_method: 'cash', receipt_total: null, warnings: [],
  items: lines.map(([item, category]) => ({ item, original_text: null, quantity: 2, unit: 'pc' as const, unit_price: null, line_total: 5000, category })),
}, defaults), { source: 'text', fx_rate: 1 })).id
const sent = () => db.receipts.toCollection().modify({ sync_status: 'synced' })
const list = async () => categoryList(await db.categories.toArray())
const names = async () => (await list()).shown.map((c) => c.name)

beforeEach(async () => { await db.delete(); await db.open() })

test('a new category is stored under its name, waiting to be sent', async () => {
  expect(await addCategory({ name: '  Education ', ...LOOK })).toBe('Education')
  expect(await db.categories.toArray()).toMatchObject([{ id: 'Education', name: 'Education', ...LOOK, position: 80, hidden: false, sync_status: 'pending', deleted: false }])
})

test('tapping Add twice makes one category', async () => {
  const twice = await Promise.allSettled([addCategory({ name: 'Education', ...LOOK }), addCategory({ name: 'Education', ...LOOK })])
  expect(twice.map((r) => r.status)).toEqual(['fulfilled', 'rejected'])
  expect(await db.categories.count()).toBe(1)
})

test('a new name leaves every purchase as it was', async () => {
  await buy([['Tea', 'Café']])
  await sent()
  const before = [await db.receipts.toArray(), await db.items.toArray()]
  await changeCategory('Café', { name: 'Coffee' })
  expect([await db.receipts.toArray(), await db.items.toArray()]).toEqual(before)
  expect(await names()).toContain('Coffee')
  await expect(changeCategory('Food', { name: 'coffee' })).rejects.toThrow('You have Coffee already')
  await changeCategory('Café', { name: 'Café' })
  expect(await names()).not.toContain('Coffee')
})

test('hiding and showing again keep the rest; Other stays', async () => {
  await changeCategory('Café', { name: 'Coffee', color: '#c653d8' })
  await changeCategory('Café', { hidden: true })
  expect(await names()).not.toContain('Coffee')
  await changeCategory('Café', { hidden: false })
  expect((await list()).of('Café')).toMatchObject({ name: 'Coffee', color: '#c653d8', position: 60 })
  await expect(changeCategory('Other', { hidden: true })).rejects.toThrow('always there')
})

test('up and down change the order', async () => {
  await addCategory({ name: 'Travel', ...LOOK })
  await moveCategory('Travel', -1)
  await moveCategory('Food', 1)
  expect(await names()).toEqual(['Groceries', 'Food', 'Transport', 'Shopping', 'Health', 'Café', 'Travel', 'Bills', 'Other'])
})

test('a category learns: what was put in it once is put there again, whatever the word lists say', async () => {
  const treats = await addCategory({ name: 'Treats', ...LOOK })
  await buy([['Pizza', treats]])
  expect(guessCategory('pizza', await categoryHistory())).toBe('Treats')
})

test('every past purchase of one thing moves, and nothing else about it changes', async () => {
  const personal = await addCategory({ name: 'Personal', ...LOOK })
  const [a, b] = [await buy([['Haircut', 'Other'], ['Gum', 'Other']], '2026-11-01'), await buy([['haircut ', 'Health']])]
  const other = await buy([['Taxi', 'Transport']])
  const gone = await buy([['Haircut', 'Other']])
  await deleteReceipt(gone)
  await buy([['Haircut', personal]])
  await sent()
  const before = await db.items.toArray(), receipts = await db.receipts.toArray()
  expect((await namesOutside(personal)).map((n) => n.toLowerCase())).toEqual(['haircut', 'gum', 'taxi'])
  expect(await pastOf('HAIRCUT', personal)).toHaveLength(2)

  const { count, undo } = await movePast(' haircut', personal)
  expect(count).toBe(2)
  const without = (rows: object[]) => rows.map((r) => ({ ...r, category: '', updated_at: '', sync_status: '' }))
  expect(without(await db.items.toArray())).toEqual(without(before))
  expect(without(await db.receipts.toArray())).toEqual(without(receipts))
  expect((await db.items.toArray()).filter((i) => i.category === personal)).toHaveLength(3)
  expect((await db.items.toArray()).find((i) => i.item === 'Gum')!.category).toBe('Other')
  // Only their receipts are sent again.
  expect(new Set((await db.receipts.where('sync_status').equals('pending').toArray()).map((r) => r.id))).toEqual(new Set([a, b]))
  expect((await db.receipts.get(other))!.sync_status).toBe('synced')

  await undo()
  expect((await db.items.toArray()).map((i) => i.category)).toEqual(before.map((i) => i.category))
})

test('undo leaves a purchase alone that was deleted since', async () => {
  const personal = await addCategory({ name: 'Personal', ...LOOK })
  const id = await buy([['Haircut', 'Other']])
  const { undo } = await movePast('Haircut', personal)
  await deleteReceipt(id)
  await undo()
  expect([await db.items.count(), (await db.receipts.get(id))!.deleted]).toEqual([0, true])
})
