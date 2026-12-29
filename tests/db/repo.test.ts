import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import {
  categoryHistory, deleteReceipt, getReceipt, itemsBetween, knownItemNames, knownStores,
  listBudgets, listReceipts, paymentsBetween, saveReceipt, setBudget,
} from '../../src/db/repo'
import type { DraftItem, ParsedDraft } from '../../src/domain/types'
import { completeDraft } from '../../src/domain/validate'

const defaults = { today: '2026-11-30', currency: 'IQD', payment_method: 'cash' } as const

function draftWith(items: Partial<DraftItem>[], overrides: Partial<ParsedDraft> = {}): ParsedDraft {
  return completeDraft({
    store: 'Corner Shop', date: '2026-11-30', currency: 'IQD', payment_method: 'cash', receipt_total: null, warnings: [],
    ...overrides,
    items: items.map((i) => ({
      item: 'Tomato', original_text: null, quantity: 1, unit: 'pc', unit_price: 1000, line_total: 1000, category: 'Groceries',
      ...i,
    })),
  }, defaults)
}
const iqdDraft = (n: number, overrides: Partial<ParsedDraft> = {}) =>
  draftWith(Array.from({ length: n }, (_, i) => ({ item: `Item ${i + 1}` })), overrides)
const usdDraft = (items: Partial<DraftItem>[]) => draftWith(items, { currency: 'USD' })

beforeEach(async () => {
  await db.delete()
  await db.open()
})
afterEach(() => {
  vi.useRealTimers()
})

test('saveReceipt computes totals and IQD amounts', async () => {
  const r = await saveReceipt(usdDraft([{ quantity: 2, unit_price: 5, line_total: 10 }, { quantity: 1, unit_price: 2.5, line_total: 2.5 }]),
                              { source: 'photo', fx_rate: 1500 })
  expect(r.items_total).toBe(12.5); expect(r.sync_status).toBe('pending')
  const { items } = (await getReceipt(r.id))!
  expect(items.map(i => i.amount_iqd)).toEqual([15000, 3750])
  expect(items.every(i => i.store === r.store && i.date === r.date && i.currency === 'USD')).toBe(true)
})

test('saving with the same id replaces items', async () => {
  const r = await saveReceipt(iqdDraft(3), { source: 'manual', fx_rate: 1 })
  await saveReceipt(iqdDraft(1), { id: r.id, source: 'manual', fx_rate: 1 })
  expect((await getReceipt(r.id))!.items).toHaveLength(1)
})

test('deleteReceipt marks the receipt and removes items', async () => {
  const r = await saveReceipt(iqdDraft(2), { source: 'manual', fx_rate: 1 })
  await deleteReceipt(r.id)
  expect(await listReceipts()).toEqual([])
  expect(await db.receipts.get(r.id)).toMatchObject({ deleted: true, sync_status: 'pending' })
  expect(await db.items.where('receipt_id').equals(r.id).count()).toBe(0)
})

test('itemsBetween is inclusive', async () => {
  for (const date of ['2026-10-31', '2026-11-01', '2026-11-30', '2026-12-01'])
    await saveReceipt(iqdDraft(1, { date }), { source: 'manual', fx_rate: 1 })
  const items = await itemsBetween('2026-11-01', '2026-11-30')
  expect(items.map((i) => i.date)).toEqual(['2026-11-01', '2026-11-30'])
})

test('knownItemNames orders by frequency', async () => {
  await saveReceipt(draftWith([{ item: 'Tomato' }, { item: 'Bread' }]), { source: 'manual', fx_rate: 1 })
  await saveReceipt(draftWith([{ item: 'Tomato' }]), { source: 'manual', fx_rate: 1 })
  await saveReceipt(draftWith([{ item: 'Tomato' }]), { source: 'manual', fx_rate: 1 })
  expect(await knownItemNames()).toEqual(['Tomato', 'Bread'])
  expect(await knownItemNames(1)).toEqual(['Tomato'])
})

test('items come back in the order they were saved', async () => {
  const names = ['Zucchini', 'Apple', 'Milk', 'Bread', 'Egg', 'Yogurt', 'Cheese', 'Rice']
  const r = await saveReceipt(draftWith(names.map((item) => ({ item }))), { source: 'photo', fx_rate: 1 })
  expect((await getReceipt(r.id))!.items.map((i) => i.item)).toEqual(names)
})

test('editing keeps created_at, the uploaded image link and the note', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-30T10:00:00Z'))
  const r = await saveReceipt(iqdDraft(2), { source: 'photo', fx_rate: 1, note: 'lunch' })
  await db.receipts.update(r.id, { receipt_image: 'https://drive.example/r1', sync_status: 'synced' })

  vi.setSystemTime(new Date('2026-11-30T11:00:00Z'))
  const edited = await saveReceipt(iqdDraft(1), { id: r.id, source: 'photo', fx_rate: 1 })
  expect(edited).toMatchObject({
    created_at: '2026-11-30T10:00:00.000Z', updated_at: '2026-11-30T11:00:00.000Z',
    receipt_image: 'https://drive.example/r1', note: 'lunch', sync_status: 'pending',
  })
  const { items } = (await getReceipt(r.id))!
  expect(items.map((i) => [i.receipt_image, i.updated_at])).toEqual([['https://drive.example/r1', '2026-11-30T11:00:00.000Z']])
})

test('saveReceipt uses a rate of 1 for IQD, trims names and keeps the local image', async () => {
  const image = new Blob(['jpeg bytes'], { type: 'image/jpeg' })
  const r = await saveReceipt(draftWith([{ item: '  Tomato ', original_text: '' }], { store: ' Mazi ' }),
                              { source: 'photo', fx_rate: 1500, local_image: image })
  expect(r).toMatchObject({ fx_rate: 1, store: 'Mazi', items_total: 1000 })
  const { receipt, items } = (await getReceipt(r.id))!
  expect(receipt.local_image).not.toBeNull()
  expect(items[0]).toMatchObject({ item: 'Tomato', original_text: null, amount_iqd: 1000, store: 'Mazi' })
})

test('saveReceipt refuses a draft that was not completed', async () => {
  const raw: ParsedDraft = { ...iqdDraft(1), date: null }
  await expect(saveReceipt(raw, { source: 'manual', fx_rate: 1 })).rejects.toThrow('completed draft')
  expect(await db.receipts.count()).toBe(0)
})

test('listReceipts sorts by date, then newest first, and getReceipt hides deleted ones', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-30T10:00:00Z'))
  const a = await saveReceipt(iqdDraft(1, { date: '2026-11-30' }), { source: 'manual', fx_rate: 1 })
  vi.setSystemTime(new Date('2026-11-30T11:00:00Z'))
  const b = await saveReceipt(iqdDraft(1, { date: '2026-11-29' }), { source: 'manual', fx_rate: 1 })
  vi.setSystemTime(new Date('2026-11-30T12:00:00Z'))
  const c = await saveReceipt(iqdDraft(1, { date: '2026-11-30' }), { source: 'manual', fx_rate: 1 })
  expect((await listReceipts()).map((r) => r.id)).toEqual([c.id, a.id, b.id])

  await deleteReceipt(a.id)
  expect(await getReceipt(a.id)).toBeUndefined()
})

test('knownStores orders by frequency and skips empty and deleted receipts', async () => {
  await saveReceipt(iqdDraft(1, { store: 'Mazi' }), { source: 'manual', fx_rate: 1 })
  await saveReceipt(iqdDraft(1, { store: 'Mazi' }), { source: 'manual', fx_rate: 1 })
  await saveReceipt(iqdDraft(1, { store: 'Corner Shop' }), { source: 'manual', fx_rate: 1 })
  await saveReceipt(iqdDraft(1, { store: null }), { source: 'manual', fx_rate: 1 })
  const gone = await saveReceipt(iqdDraft(1, { store: 'Carrefour' }), { source: 'manual', fx_rate: 1 })
  await deleteReceipt(gone.id)
  expect(await knownStores()).toEqual(['Mazi', 'Corner Shop'])
})

test('setBudget stores a whole-dinar limit waiting to sync', async () => {
  await setBudget('Groceries', 250000.4)
  await setBudget('Café', 50000)
  await setBudget('Groceries', 300000)
  const budgets = await listBudgets()
  expect(budgets.map((b) => [b.category, b.monthly_limit_iqd, b.sync_status]))
    .toEqual([['Café', 50000, 'pending'], ['Groceries', 300000, 'pending']])
})

test('deleteReceipt bumps updated_at so an upload still in flight cannot mark it synced', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-30T10:00:00Z'))
  const r = await saveReceipt(iqdDraft(1), { source: 'photo', fx_rate: 1, local_image: new Blob(['x']) })
  vi.setSystemTime(new Date('2026-11-30T10:05:00Z'))
  await deleteReceipt(r.id)
  expect(await db.receipts.get(r.id)).toMatchObject({ updated_at: '2026-11-30T10:05:00.000Z', local_image: null })
})

test('saveReceipt records where the money came from', async () => {
  const a = await saveReceipt(iqdDraft(1), { source: 'manual', fx_rate: 1, paid_from: 'sav1', recurring_id: 'rec1' })
  expect(await db.receipts.get(a.id)).toMatchObject({ paid_from: 'sav1', recurring_id: 'rec1' })
  const edited = await saveReceipt(iqdDraft(2), { id: a.id, source: 'manual', fx_rate: 1 })
  expect(edited).toMatchObject({ paid_from: 'sav1', recurring_id: 'rec1' })
  const b = await saveReceipt(iqdDraft(1), { source: 'manual', fx_rate: 1 })
  expect(b).toMatchObject({ paid_from: 'everyday', recurring_id: null })
})

test('categoryHistory uses the most recent category for a name', async () => {
  await saveReceipt(draftWith([{ item: 'Tea', category: 'Café' }], { date: '2026-11-01' }), { source: 'manual', fx_rate: 1 })
  await saveReceipt(draftWith([{ item: ' tea ', category: 'Groceries' }], { date: '2026-11-20' }), { source: 'manual', fx_rate: 1 })
  await saveReceipt(draftWith([{ item: 'Tea', category: 'Food' }], { date: '2026-11-05' }), { source: 'manual', fx_rate: 1 })
  expect((await categoryHistory()).get('tea')).toBe('Groceries')
})

test('categoryHistory lets the item saved last win within a day', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  for (const [at, category] of [['08:00', 'Café'], ['20:00', 'Food'], ['12:00', 'Other']] as const) {
    vi.setSystemTime(`2026-11-20T${at}:00Z`)
    await saveReceipt(draftWith([{ item: 'Tea', category }], { date: '2026-11-20' }), { source: 'manual', fx_rate: 1 })
  }
  expect((await categoryHistory()).get('tea')).toBe('Food')
})

test('paymentsBetween finds the receipts of regular payments in those days, both ends included', async () => {
  const pay = (date: string, recurring_id: string | null = 'rent') => saveReceipt(iqdDraft(1, { date }), { source: 'recurring', fx_rate: 1, recurring_id })
  await pay('2026-10-31')
  const first = await pay('2026-11-01')
  const last = await pay('2026-11-30')
  await pay('2026-12-01')
  await pay('2026-11-10', null)
  await deleteReceipt((await pay('2026-11-12')).id)
  expect(await paymentsBetween('2026-11-01', '2026-11-30')).toEqual(new Set([first.id, last.id]))
})

test('attaching a new photo to a receipt that already has a Drive image clears the old link', async () => {
  const r = await saveReceipt(iqdDraft(1), { source: 'photo', fx_rate: 1 })
  await db.receipts.update(r.id, { receipt_image: 'https://drive/old', sync_status: 'synced' })
  await db.items.where('receipt_id').equals(r.id).modify({ receipt_image: 'https://drive/old' })
  const photo = new Blob(['new'])
  await saveReceipt(iqdDraft(1), { id: r.id, source: 'photo', fx_rate: 1, local_image: photo })
  expect(await db.receipts.get(r.id)).toMatchObject({ receipt_image: null, sync_status: 'pending' })
  expect((await db.receipts.get(r.id))!.local_image).not.toBeNull()
  expect((await db.items.where('receipt_id').equals(r.id).toArray()).map((i) => i.receipt_image)).toEqual([null])
})

test('saving an existing receipt without a new photo keeps its Drive image', async () => {
  const r = await saveReceipt(iqdDraft(1), { source: 'photo', fx_rate: 1 })
  await db.receipts.update(r.id, { receipt_image: 'https://drive/old', sync_status: 'synced' })
  await saveReceipt(iqdDraft(1), { id: r.id, source: 'photo', fx_rate: 1 })
  expect((await db.receipts.get(r.id))!.receipt_image).toBe('https://drive/old')
})
