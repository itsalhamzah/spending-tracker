import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { deleteReceipt, saveReceipt, setBudget } from '../../src/db/repo'
import { deleteRecord, saveRecord } from '../../src/db/records'
import { saveSettings } from '../../src/settings'
import { pullAll, pushPending, syncNow } from '../../src/sync/sync'

// What he saves while a pull is on its way: the Sheet's answer may be from before it.

/** A Sheet that answers a pull with what it held when it was asked, however late the answer arrives. */
let sheet: Record<string, any[]>
let pulls: number
let onTheWay: (() => Promise<unknown>) | null // done once, after the Sheet was read and before its answer arrives
const TABS: Record<string, string> = { Income: 'income', Savings: 'savings', Moves: 'moves', Recurring: 'recurring', Debts: 'debts' }
const put = (table: string, row: any, key = 'id') => { sheet[table] = [...sheet[table].filter((r) => r[key] !== row[key]), row] }
const drop = (table: string, ids: string[], key = 'id') => { sheet[table] = sheet[table].filter((r) => !ids.includes(r[key])) }

async function answer(action: string, data: any): Promise<unknown> {
  switch (action) {
    case 'upsertReceipts':
      for (const { receipt, items } of data.receipts) { put('receipts', receipt); drop('items', [receipt.id], 'receipt_id'); sheet.items.push(...items) }
      return { saved: data.receipts.map((b: any) => ({ id: b.receipt.id, receipt_image: null })) }
    case 'deleteReceipts': drop('receipts', data.ids); drop('items', data.ids, 'receipt_id'); return {}
    case 'saveBudgets': for (const b of data.budgets) put('budgets', b, 'category'); return {}
    case 'saveRecords': for (const r of data.records) put(TABS[data.tab], r); return {}
    case 'deleteRecords': drop(TABS[data.tab], data.ids); return {}
  }
  pulls++
  const asRead = structuredClone({ ...sheet, skipped: 0 })
  const meanwhile = onTheWay
  onTheWay = null
  await meanwhile?.()
  return asRead
}

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  saveSettings({ apiUrl: 'https://script.google.com/macros/s/abc/exec', token: 'secret' })
  sheet = { receipts: [], items: [], budgets: [], income: [], savings: [], moves: [], recurring: [], debts: [] }
  pulls = 0
  onTheWay = null
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
    const { action, data } = JSON.parse(String(init.body))
    const reply = await answer(action, data)
    return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true, data: reply }) }
  }))
})
afterEach(() => { vi.unstubAllGlobals() })

const bought = (item: string, id?: string) => saveReceipt({
  store: 'Mazi', date: '2026-12-29', currency: 'IQD', payment_method: 'cash', receipt_total: null, warnings: [],
  items: [{ item, original_text: null, quantity: 1, unit: 'pc', unit_price: 5000, line_total: 5000, category: 'Food' }],
}, { source: 'text', fx_rate: 1, id })
const income = (note: string, id?: string) => saveRecord('income', { id, date: '2026-12-29', amount: 1000, currency: 'IQD', fx_rate: 1, amount_iqd: 1000, note })
const items = async () => (await db.items.toArray()).map((i) => i.item)

test('a purchase saved and sent while a pull is on its way stays on the phone', async () => {
  onTheWay = async () => { await bought('Tea'); await income('Salary'); await setBudget('Food', 9000); await pushPending() }
  await syncNow()
  expect(await items()).toEqual(['Tea'])
  expect((await db.receipts.toArray()).map((r) => r.sync_status)).toEqual(['synced'])
  expect((await db.income.toArray()).map((i) => i.note)).toEqual(['Salary'])
  expect((await db.budgets.toArray()).map((b) => b.monthly_limit_iqd)).toEqual([9000])
  expect(pulls).toBe(2) // asked again, for an answer that has it
})

test('a change or a deletion sent while a pull is on its way is not undone', async () => {
  const [tea, bread] = [await bought('Tea'), await bought('Bread')]
  const [salary, gift] = [await income('Salary'), await income('Gift')]
  await syncNow()
  onTheWay = async () => {
    await bought('Green Tea', tea.id); await deleteReceipt(bread.id)
    await income('Bonus', salary.id); await deleteRecord('income', gift.id)
    await pushPending()
  }
  await pullAll()
  expect(await items()).toEqual(['Green Tea'])
  expect((await db.receipts.toArray()).map((r) => r.id)).toEqual([tea.id])
  expect((await db.income.toArray()).map((i) => i.note)).toEqual(['Bonus'])
})

test('what is still being sent when the answer arrives is waited for', async () => {
  let sending: Promise<unknown> = Promise.resolve()
  onTheWay = async () => { await bought('Tea'); sending = pushPending() }
  await pullAll()
  await sending
  expect(await items()).toEqual(['Tea'])
  expect((await db.receipts.toArray()).map((r) => r.sync_status)).toEqual(['synced'])
})

test('a purchase saved but not sent yet needs no second pull', async () => {
  onTheWay = () => bought('Tea')
  await pullAll()
  expect(pulls).toBe(1)
  expect((await db.receipts.toArray()).map((r) => r.sync_status)).toEqual(['pending'])
})

test('a change made by hand in the Sheet still arrives with the second pull', async () => {
  const tea = await bought('Tea')
  await syncNow()
  sheet.receipts[0].note = 'by hand'
  onTheWay = async () => { await bought('Bread'); await pushPending() }
  await syncNow()
  expect((await db.receipts.get(tea.id))?.note).toBe('by hand')
  expect((await items()).sort()).toEqual(['Bread', 'Tea'])
})
