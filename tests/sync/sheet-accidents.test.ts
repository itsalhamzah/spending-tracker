import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { deleteRecord, listRecords, saveRecord } from '../../src/db/records'
import { deleteReceipt, listReceipts, saveReceipt, setBudget } from '../../src/db/repo'
import { completeDraft } from '../../src/domain/validate'
import { computeBalances } from '../../src/money/balances'
import { loadSettings, saveSettings } from '../../src/settings'
import { pullAll, removeMissing, sendMissing, syncNow } from '../../src/sync/sync'
import { Google } from '../apps-script/google'

const TODAY = '2026-12-10'
const TABLES = ['receipts', 'items', 'budgets', 'income', 'savings', 'moves', 'recurring', 'debts', 'categories']
let google: Google
let ids: Record<'shop' | 'taxi' | 'salary' | 'bank' | 'move' | 'debt' | 'rent', string>

const buy = async (lines: Array<[string, number]>) => (await saveReceipt(completeDraft({
  store: 'Mazi', date: TODAY, currency: 'IQD', payment_method: 'cash', receipt_total: null, warnings: [],
  items: lines.map(([item, price]) => ({ item, original_text: null, quantity: 1, unit: 'pc' as const, unit_price: price, line_total: price, category: 'Groceries' as const })),
}, { today: TODAY, currency: 'IQD', payment_method: 'cash' }), { source: 'text', fx_rate: 1 })).id

async function everyday() {
  const [receipts, income, moves, savings, recurring, debts] = await Promise.all([
    listReceipts(), listRecords('income'), listRecords('moves'), listRecords('savings'), listRecords('recurring'), listRecords('debts')])
  return computeBalances({ receipts, income, moves, savings, recurring, debts, today: TODAY, usdToIqd: null }).everyday
}
/** Everything on the phone, without whether it was sent. */
const phone = async () => Object.fromEntries(await Promise.all(TABLES.map(async (t) => [t, (await db.table(t).toArray()).map(({ sync_status: _s, ...r }) => r)])))
const trouble = () => loadSettings().sheetTrouble
const BALANCE = 900_000 - 29_000 - 100_000 - 50_000

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  saveSettings({ apiUrl: 'https://example.invalid/exec', token: 'secret' })
  google = new Google()
  vi.stubGlobal('fetch', google.fetch)
  const iqd = { currency: 'IQD', fx_rate: 1 } as const
  const shop = await buy([['Bread', 1000], ['Meat', 20_000], ['Tea', 3000]])
  const taxi = await buy([['Taxi', 5000]])
  const salary = (await saveRecord('income', { date: TODAY, amount: 900_000, amount_iqd: 900_000, note: 'Salary', ...iqd })).id
  const bank = (await saveRecord('savings', { name: 'Bank', currency: 'IQD', goal: null, archived: false })).id
  const move = (await saveRecord('moves', { date: TODAY, type: 'to_savings', savings_id: bank, amount: 100_000, amount_iqd: 100_000, note: '', ...iqd })).id
  const debt = (await saveRecord('debts', { date: TODAY, person: 'Ali', type: 'lent', amount: 50_000, amount_iqd: 50_000, due: null, paid_from: 'everyday', let_go: false, note: '', ...iqd })).id
  const rent = (await saveRecord('recurring', { name: 'Rent', category: 'Bills', amount: 300_000, varies: false, currency: 'IQD', every_months: 1, due_day: 1, next_due: '2027-02-01', pay_from: 'everyday', active: true, note: '' })).id
  await setBudget('Food', 200_000)
  await syncNow()
  ids = { shop, taxi, salary, bank, move, debt, rent }
})
afterEach(() => { vi.unstubAllGlobals() })

const clearTab = (name: string) => { google.tab(name).rows.length = 1 }
const removeRow = (tab: string, id: string) => { const { rows } = google.tab(tab); rows.splice(rows.findIndex((r) => r[0] === id), 1) }

test('with nothing wrong the phone and the real script agree', async () => {
  const before = await phone()
  await syncNow()
  expect(await phone()).toEqual(before)
  expect([await everyday(), trouble()]).toEqual([BALANCE, null])
})

test('an emptied Sheet takes nothing from the phone, and asks', async () => {
  const before = await phone()
  for (const t of google.tabs) t.rows.length = 1
  await syncNow()
  expect(await phone()).toEqual(before)
  expect(trouble()).toEqual({ held: 8, kept: 0, rows: [] })
  // It goes on asking, and what he adds meanwhile is sent as always.
  await buy([['Gum', 1000]])
  await syncNow()
  expect(trouble()).toMatchObject({ held: 8 })
  expect(google.tab('Receipts').rows).toHaveLength(2)
})

test.each(['Receipts', 'Items'])('a cleared %s tab takes nothing from the phone either', async (tab) => {
  clearTab(tab)
  await syncNow()
  expect(await everyday()).toBe(BALANCE)
  expect(trouble()).toMatchObject({ held: 2 })
})

test('answered with "put them back", the Sheet has everything again and nothing is asked any more', async () => {
  const before = await phone(), rows = google.tabs.map((t) => t.rows.length)
  for (const t of google.tabs) t.rows.length = 1
  await syncNow()
  await sendMissing()
  expect(google.tabs.map((t) => t.rows.length)).toEqual(rows)
  expect(trouble()).toBeNull()
  expect(await phone()).toEqual(before)
  expect(await db.receipts.where('sync_status').equals('pending').count()).toBe(0)
})

test('answered with "remove them here too", they go, but not more than he was asked about', async () => {
  clearTab('Receipts')
  await syncNow()
  expect(trouble()).toMatchObject({ held: 2 })
  for (const t of google.tabs) t.rows.length = 1
  await removeMissing()
  expect(await db.receipts.count()).toBe(2) // 8 are missing by now
  expect(trouble()).toMatchObject({ held: 8 })
  await removeMissing()
  for (const t of TABLES) expect(await db.table(t).count()).toBe(0)
  expect(trouble()).toBeNull()
})

test('without a connection the answer waits, and nothing is lost', async () => {
  for (const t of google.tabs) t.rows.length = 1
  await syncNow()
  vi.stubGlobal('fetch', async () => { throw new TypeError('offline') })
  await expect(sendMissing()).rejects.toThrow('No connection')
  await expect(removeMissing()).rejects.toThrow('No connection')
  expect(await everyday()).toBe(BALANCE)
  expect(trouble()).toMatchObject({ held: 8 })
})

test('a few rows deleted in the Sheet still go from the phone', async () => {
  removeRow('Receipts', ids.taxi)
  removeRow('Debts', ids.debt)
  await syncNow()
  expect(await everyday()).toBe(BALANCE + 5000 + 50_000)
  expect(trouble()).toBeNull()
})

test('what is deleted on the phone goes without a question, however much it is', async () => {
  await deleteReceipt(ids.shop)
  await deleteReceipt(ids.taxi)
  for (const [table, id] of [['income', ids.salary], ['moves', ids.move], ['debts', ids.debt], ['recurring', ids.rent], ['savings', ids.bank]] as const) await deleteRecord(table, id)
  await syncNow()
  expect(trouble()).toBeNull()
  expect(await db.receipts.count()).toBe(0)
})

test.each([
  ['Receipts', 'shop', 'date', '30/11/2026'], ['Receipts', 'shop', 'payment_method', 'visa'], ['Income', 'salary', 'amount', ''], ['Debts', 'debt', 'amount', '50k'],
  ['Moves', 'move', 'date', 'yesterday'], ['Savings', 'bank', 'name', ''], ['Recurring', 'rent', 'next_due', 'soon'],
] as const)('%s with a %s that has a bad %s: the phone keeps its own copy, says which cell, and can repair it', async (tab, which, column, value) => {
  const before = await phone()
  google.type(tab, ids[which], column, value)
  await syncNow()
  expect(await phone()).toEqual(before)
  expect(await everyday()).toBe(BALANCE)
  const row = google.tab(tab).rows.findIndex((r) => r[0] === ids[which]) + 1
  expect(trouble()).toEqual({ held: 0, kept: 1, rows: [{ tab, row, id: ids[which], column }] })
  expect(loadSettings().skippedRows).toBe(1)

  await sendMissing()
  expect([trouble(), loadSettings().skippedRows]).toEqual([null, 0])
  expect(await phone()).toEqual(before)
})

test('an item that can\'t be read leaves its receipt whole, also after an edit here', async () => {
  const meat = (await db.items.toArray()).find((i) => i.item === 'Meat')!
  google.type('Items', meat.id, 'unit', 'box')
  await syncNow()
  expect(await db.items.where('receipt_id').equals(ids.shop).count()).toBe(3)
  expect(await everyday()).toBe(BALANCE)
  expect(trouble()).toMatchObject({ held: 0, kept: 1, rows: [{ tab: 'Items', column: 'unit' }] })
  await db.receipts.update(ids.shop, { note: 'edited here', sync_status: 'pending' })
  await syncNow()
  expect(google.tab('Items').rows.filter((r) => r[1] === ids.shop)).toHaveLength(3)
  expect(trouble()).toBeNull()
})

test('a row whose id was lost can be any of the missing ones, so none goes', async () => {
  google.type('Income', ids.salary, 'id', '')
  removeRow('Receipts', ids.taxi)
  await syncNow()
  expect(await everyday()).toBe(BALANCE)
  expect(trouble()).toMatchObject({ held: 0, kept: 2, rows: [{ tab: 'Income', row: 2, id: '', column: 'id' }] })
})

test('an older script only counts the rows it can\'t read: then nothing goes until it can', async () => {
  google.type('Income', ids.salary, 'amount', '')
  const real = google.fetch
  vi.stubGlobal('fetch', async (url: string, init: { body: string }) => {
    const { unreadable: _u, ...data } = JSON.parse(await (await real(url, init)).text()).data
    return { text: async () => JSON.stringify({ ok: true, data }) }
  })
  await syncNow()
  expect(await everyday()).toBe(BALANCE)
  expect([trouble(), loadSettings().skippedRows]).toEqual([{ held: 0, kept: 1, rows: [] }, 1])
  await sendMissing()
  expect([trouble(), loadSettings().skippedRows]).toEqual([null, 0])
})

test('a row copied by hand with its id doesn\'t replace the first, and is named', async () => {
  const salary = google.row('Income', ids.salary)!
  google.tab('Income').rows.push([...salary])
  google.tab('Income').rows[2][2] = 5
  await syncNow()
  expect(await db.income.get(ids.salary)).toMatchObject({ amount: 900_000 })
  expect(trouble()).toEqual({ held: 0, kept: 0, rows: [{ tab: 'Income', row: 3, id: ids.salary, column: 'id', twice: true }] })
  // An edit here changes the row that is read back.
  await db.income.update(ids.salary, { amount: 800_000, amount_iqd: 800_000, sync_status: 'pending' })
  await syncNow()
  expect(await db.income.get(ids.salary)).toMatchObject({ amount: 800_000, sync_status: 'synced' })
})

test('a new phone takes over what can be read and says what couldn\'t', async () => {
  google.type('Debts', ids.debt, 'amount', '50k')
  await db.delete()
  await db.open()
  await pullAll()
  expect(await db.receipts.count()).toBe(2)
  expect(trouble()).toMatchObject({ held: 0, kept: 0, rows: [{ tab: 'Debts' }] })
})

test('dates that Google turned into real dates are read like the ones it kept as text', async () => {
  await syncNow()
  for (const tab of ['Receipts', 'Items', 'Income', 'Moves', 'Debts']) for (const row of google.tab(tab).rows.slice(1)) row[google.tab(tab).rows[0].indexOf('date')] = new Date(2026, 11, 10)
  const before = await phone()
  await syncNow()
  expect(await phone()).toEqual(before)
  expect(trouble()).toBeNull()
  expect(google.log.at(-1)).toBe('pull')
})
