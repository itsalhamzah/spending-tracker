import 'fake-indexeddb/auto'
import { liveQuery } from 'dexie'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { deleteReceipt, saveReceipt, setBudget } from '../../src/db/repo'
import { deleteRecord, saveRecord } from '../../src/db/records'
import { completeDraft } from '../../src/domain/validate'
import { loadSettings, saveSettings, SETTINGS_EVENT } from '../../src/settings'
import { pullAll } from '../../src/sync/sync'

const AT = '2026-11-29T11:00:00.000Z'
const stamps = { created_at: AT, updated_at: AT }
const receipt = (id: string, over: object = {}) => ({ id, date: '2026-11-29', store: 'Mazi', currency: 'IQD', fx_rate: 1, payment_method: 'cash',
  items_total: 3000, receipt_total: null, source: 'text', receipt_image: null, note: '', paid_from: 'everyday', recurring_id: null, ...stamps, ...over })
const item = (id: string, receipt_id: string, over: object = {}) => ({ id, receipt_id, date: '2026-11-29', store: 'Mazi', category: 'Food', item: id,
  original_text: null, quantity: 1, unit: 'pc', unit_price: 1000, line_total: 1000, currency: 'IQD', amount_iqd: 1000, payment_method: 'cash',
  receipt_image: null, updated_at: AT, ...over })

/** A small Sheet with a row on every tab. Each call gives a fresh copy to edit "by hand". */
const sheet = () => ({
  receipts: [receipt('R1'), receipt('R2', { currency: 'USD', fx_rate: 1500, items_total: 1.5 })],
  items: [item('a', 'R1'), item('b', 'R1', { category: 'Groceries' }), item('c', 'R1'), item('d', 'R2', { currency: 'USD', unit_price: 1.5, line_total: 1.5, amount_iqd: 2250 })],
  budgets: [{ category: 'Food', monthly_limit_iqd: 50000, updated_at: AT }],
  income: [{ id: 'I1', date: '2026-11-01', amount: 900000, currency: 'IQD', fx_rate: 1, amount_iqd: 900000, note: 'Salary', ...stamps }],
  savings: [{ id: 'S1', name: 'Gold', currency: 'IQD', goal: null, archived: false, ...stamps }],
  moves: [{ id: 'M1', date: '2026-11-02', type: 'to_savings', savings_id: 'S1', amount: 20, currency: 'USD', fx_rate: 1500, amount_iqd: 30000, note: '', ...stamps }],
  recurring: [{ id: 'P1', name: 'Internet', category: 'Bills', amount: 45000, varies: false, currency: 'IQD', every_months: 1, due_day: 12, next_due: '2026-12-12', pay_from: 'everyday', active: true, ...stamps }],
  debts: [{ id: 'D1', date: '2026-11-03', person: 'Ali', type: 'lent', amount: 20000, currency: 'IQD', fx_rate: 1, amount_iqd: 20000, due: null, paid_from: 'everyday', let_go: false, note: '', ...stamps }],
  categories: [{ id: 'Travel', name: 'Trips', color: '#0488a6', icon: 'plane', position: 80, hidden: false, ...stamps }],
  skipped: 0,
})
type Sheet = ReturnType<typeof sheet>

const pull = async (data: Partial<Sheet>) => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ ok: true, data }) })))
  await pullAll()
}
/** The sheet with one row changed, removed or added by `edit`. */
const edited = (edit: (s: any) => void): Sheet => { const s = sheet(); edit(s); return s }

const TABLES = ['receipts', 'items', 'budgets', 'income', 'savings', 'moves', 'recurring', 'debts', 'categories']
const everything = async () => Object.fromEntries(await Promise.all(TABLES.map(async (t) => [t, await db.table(t).toArray()])))
const linesOf = async (id: string) => (await db.items.where('receipt_id').equals(id).toArray()).sort((x, y) => x.line - y.line).map((i) => [i.line, i.id])

/** Rows written to or deleted from the phone's database while `run` ran, as "put receipts R1". */
async function writes(run: () => Promise<unknown>): Promise<string[]> {
  const out: string[] = []
  const store = IDBObjectStore.prototype
  const { put, delete: remove } = store
  store.put = function (value, key) {
    out.push(`put ${this.name} ${value.id ?? value.category}`)
    return put.call(this, value, key)
  }
  store.delete = function (key) {
    out.push(`delete ${this.name} ${String(key)}`)
    return remove.call(this, key)
  }
  try { await run() } finally { Object.assign(store, { put, delete: remove }) }
  return out.sort()
}

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  saveSettings({ apiUrl: 'https://script.google.com/macros/s/abc/exec', token: 'secret' })
})
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

test('a pull that brings nothing new writes nothing, wakes no screen and saves no setting', async () => {
  await pull(sheet())
  const before = await everything()
  const woken = vi.fn()
  const watching = liveQuery(() => everything()).subscribe(woken)
  await vi.waitFor(() => expect(woken).toHaveBeenCalledTimes(1))
  const saved = vi.fn()
  window.addEventListener(SETTINGS_EVENT, saved)

  expect(await writes(() => pull(sheet()))).toEqual([])
  await new Promise((r) => setTimeout(r, 50))
  expect(woken).toHaveBeenCalledTimes(1)
  expect(saved).not.toHaveBeenCalled()
  expect(await everything()).toEqual(before)
  watching.unsubscribe()
  window.removeEventListener(SETTINGS_EVENT, saved)
})

test('nothing is written either for receipts and records the phone sent itself', async () => {
  const draft = completeDraft({ store: ' Mazi ', date: '2026-11-30', currency: 'USD', payment_method: 'cash', receipt_total: null, warnings: [],
    items: [{ item: 'Taxi', original_text: null, quantity: 3, unit: 'pc', unit_price: null, line_total: 10, category: 'Transport' }] },
  { today: '2026-11-30', currency: 'IQD', payment_method: 'cash' })
  const { id } = await saveReceipt(draft, { source: 'text', fx_rate: 1483 })
  await saveRecord('income', { date: '2026-11-01', amount: 10.5, currency: 'USD', fx_rate: 1483, amount_iqd: 15572, note: '' })
  await setBudget('Food', 1000)
  await db.receipts.update(id, { sync_status: 'synced' })
  await db.income.toCollection().modify({ sync_status: 'synced' })
  await db.budgets.toCollection().modify({ sync_status: 'synced' })
  const strip = (rows: object[]) => rows.map(({ sync_status: _s, deleted: _d, local_image: _l, line: _n, ...r }: any) => r)
  const server = Object.fromEntries(Object.entries(await everything()).map(([t, rows]) => [t, strip(rows as object[])]))
  expect(await writes(() => pull({ ...server, skipped: 0 }))).toEqual([])
})

test.each([
  ['receipts', (s: any) => { s.receipts[0].note = 'by hand' }, ['put receipts R1'], { note: 'by hand' }],
  ['receipts', (s: any) => { s.receipts[0].paid_from = 'S1' }, ['put receipts R1'], { paid_from: 'S1' }],
  ['income', (s: any) => { s.income[0].amount = 950000 }, ['put income I1'], { amount: 950000, amount_iqd: 950000 }],
  ['moves', (s: any) => { s.moves[0].fx_rate = 1400 }, ['put moves M1'], { fx_rate: 1400, amount_iqd: 28000 }],
  ['savings', (s: any) => { s.savings[0].goal = 100 }, ['put savings S1'], { goal: 100 }],
  ['recurring', (s: any) => { s.recurring[0].active = false }, ['put recurring P1'], { active: false }],
  ['debts', (s: any) => { s.debts[0].due = '2026-12-01' }, ['put debts D1'], { due: '2026-12-01' }],
  ['budgets', (s: any) => { s.budgets[0].monthly_limit_iqd = 60000 }, ['put budgets Food'], { monthly_limit_iqd: 60000 }],
])('a cell of %s edited by hand comes through although updated_at is the same, and only its row is written', async (table, edit, expected, fields) => {
  await pull(sheet())
  expect(await writes(() => pull(edited(edit)))).toEqual(expected)
  expect((await db.table(table).toArray())[0]).toMatchObject({ ...fields, updated_at: AT, sync_status: 'synced' })
})

test('an item price edited by hand comes through, with its amount and the receipt total worked out again', async () => {
  await pull(sheet())
  expect(await writes(() => pull(edited((s) => { s.items[1].line_total = 2500 })))).toEqual(['put items b', 'put receipts R1'])
  expect(await db.items.get('b')).toMatchObject({ line_total: 2500, amount_iqd: 2500, line: 1 })
  expect(await db.receipts.get('R1')).toMatchObject({ items_total: 4500 })
})

test('a rate edited by hand on a receipt changes its items too', async () => {
  await pull(sheet())
  expect(await writes(() => pull(edited((s) => { s.receipts[1].fx_rate = 1400 })))).toEqual(['put items d', 'put receipts R2'])
  expect(await db.items.get('d')).toMatchObject({ amount_iqd: 2100 })
})

test('rows no longer in the Sheet go from the phone, a receipt with its items', async () => {
  await pull(sheet())
  const gone = edited((s) => { s.receipts.shift(); s.items.splice(0, 3); for (const t of ['budgets', 'income', 'moves']) s[t] = [] })
  expect(await writes(() => pull(gone))).toEqual([
    'delete budgets Food', 'delete income I1', 'delete items a', 'delete items b', 'delete items c', 'delete moves M1', 'delete receipts R1',
  ])
  for (const t of ['savings', 'recurring', 'debts']) (gone as any)[t] = []
  expect(await writes(() => pull(gone))).toEqual(['delete debts D1', 'delete recurring P1', 'delete savings S1'])
  expect((await db.receipts.toArray()).map((r) => r.id)).toEqual(['R2'])
  expect((await db.items.toArray()).map((i) => i.id)).toEqual(['d'])
})

test('items added to, removed from and moved within a receipt end up as in the Sheet', async () => {
  await pull(sheet())
  await pull(edited((s) => { s.items.splice(1, 1) }))
  expect(await linesOf('R1')).toEqual([[0, 'a'], [1, 'c']])
  expect((await db.receipts.get('R1'))!.items_total).toBe(2000)

  await pull(edited((s) => { s.items.unshift(item('new', 'R1', { line_total: 500 })) }))
  expect(await linesOf('R1')).toEqual([[0, 'new'], [1, 'a'], [2, 'b'], [3, 'c']])
  expect((await db.receipts.get('R1'))!.items_total).toBe(3500)

  const swapped = edited((s) => { s.items = [s.items[2], s.items[1], s.items[0], s.items[3]] })
  await pull(swapped)
  expect(await linesOf('R1')).toEqual([[0, 'c'], [1, 'b'], [2, 'a']])
  expect(await writes(() => pull(swapped))).toEqual([])

  // Put on another receipt by hand.
  await pull(edited((s) => { s.items[1].receipt_id = 'R2' }))
  expect(await linesOf('R1')).toEqual([[0, 'a'], [1, 'c']])
  expect(await linesOf('R2')).toEqual([[0, 'b'], [1, 'd']])
  expect(await db.items.get('b')).toMatchObject({ currency: 'USD', amount_iqd: 1500000 })
})

test('a receipt whose last item was removed keeps none', async () => {
  await pull(sheet())
  await pull(edited((s) => { s.items.pop() }))
  expect(await linesOf('R2')).toEqual([])
  expect((await db.receipts.get('R2'))!.items_total).toBe(0)
})

test('what waits to be sent stays as it is on the phone, edits and deletions alike', async () => {
  await pull(sheet())
  await db.receipts.update('R1', { note: 'edited here', sync_status: 'pending' })
  await db.items.update('a', { item: 'edited here' })
  await deleteReceipt('R2')
  await db.income.update('I1', { amount: 1, sync_status: 'pending' })
  await deleteRecord('moves', 'M1')
  await setBudget('Food', 1)
  const mine = await saveRecord('debts', { date: '2026-11-30', person: 'Sara', type: 'lent', amount: 5000, currency: 'IQD', fx_rate: 1, amount_iqd: 5000, due: null, paid_from: 'everyday', let_go: false, note: '' })
  const before = await everything()

  const other = edited((s) => {
    for (const t of ['receipts', 'income', 'moves']) for (const r of s[t]) r.note = 'from the Sheet'
    for (const i of s.items) i.item = 'from the Sheet'
    s.budgets[0].monthly_limit_iqd = 9
  })
  expect(await writes(() => pull(other))).toEqual([])
  expect(await everything()).toEqual(before)
  // Also when the Sheet doesn't have them at all.
  await pull({ receipts: [], items: [], budgets: [], income: [], savings: [], moves: [], recurring: [], debts: [], skipped: 0 })
  expect((await db.receipts.toArray()).map((r) => [r.id, r.deleted])).toEqual([['R1', false], ['R2', true]])
  expect((await db.items.toArray()).map((i) => i.id)).toEqual(['a', 'b', 'c'])
  expect((await db.debts.toArray()).map((d) => d.id)).toEqual([mine.id])
  expect(await db.moves.get('M1')).toMatchObject({ deleted: true, sync_status: 'pending' })
  expect(await db.budgets.get('Food')).toMatchObject({ monthly_limit_iqd: 1 })
})

test('with an id twice in the Sheet the first row counts, the one that an edit here changes, and the phone settles on it', async () => {
  await pull(sheet())
  const twice = edited((s) => { s.income.push({ ...s.income[0], note: 'second' }); s.items.push(item('a', 'R1', { line_total: 7000 })) })
  await pull(twice)
  expect((await db.income.toArray()).map((i) => i.note)).toEqual(['Salary'])
  expect(await db.items.get('a')).toMatchObject({ line_total: 1000, line: 0 })
  expect(await db.receipts.get('R1')).toMatchObject({ items_total: 3000 })
  expect(await writes(() => pull(twice))).toEqual([])
})

test('a photo left on a synced receipt is dropped, as it is in Drive', async () => {
  await pull(sheet())
  await db.receipts.update('R1', { local_image: new Blob(['x']) })
  await pull(sheet())
  expect((await db.receipts.get('R1'))!.local_image).toBeNull()
})

test('the count of skipped rows is saved when it changes', async () => {
  await pull({ ...sheet(), skipped: 2 })
  expect(loadSettings().skippedRows).toBe(2)
  await pull(sheet())
  expect(loadSettings().skippedRows).toBe(0)
})

test.each(TABLES)('a write to %s that fails in the middle of a pull leaves everything as it was', async (table) => {
  await pull({ ...sheet(), skipped: 1 })
  const before = await everything()
  // Every tab changes: a row edited, one gone, one new.
  const other = edited((s) => {
    for (const t of TABLES.filter((t) => t !== 'budgets' && t !== 'items')) { s[t][0].note = 'by hand'; s[t].push({ ...s[t][0], id: `new ${t}` }) }
    s.receipts.splice(1, 1)
    s.items = [item('a', 'R1', { line_total: 9000 }), item('new', 'R1')]
    s.budgets = [{ category: 'Food', monthly_limit_iqd: 1, updated_at: AT }, { category: 'Bills', monthly_limit_iqd: 2, updated_at: AT }]
    s.skipped = 0
  })
  const store = IDBObjectStore.prototype
  const { put } = store
  let failed = 0
  store.put = function (value, key) {
    if (this.name === table && ++failed) throw new DOMException('disk full', 'QuotaExceededError')
    return put.call(this, value, key)
  }
  try { await expect(pull(other)).rejects.toThrow('disk full') } finally { store.put = put }
  expect(failed).toBeGreaterThan(0)
  expect(await everything()).toEqual(before)
  expect(loadSettings().skippedRows).toBe(1)
  // The next pull brings it all.
  await pull(other)
  expect(await db.receipts.get('new receipts')).toBeDefined()
  expect((await db.items.toArray()).map((i) => i.id)).toEqual(['a', 'new'])
})

test('a reply without the newer tables leaves those tables alone', async () => {
  await pull(sheet())
  const before = await everything()
  const { receipts, items, budgets, skipped } = edited((s) => { s.receipts[0].note = 'by hand' })
  expect(await writes(() => pull({ receipts, items, budgets, skipped }))).toEqual(['put receipts R1'])
  expect(before.debts).toHaveLength(1)
  for (const t of TABLES.slice(3)) expect(await db.table(t).toArray()).toEqual(before[t])
})
