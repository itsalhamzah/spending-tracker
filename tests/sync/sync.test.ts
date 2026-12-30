import 'fake-indexeddb/auto'
import { Blob as NodeBlob } from 'node:buffer'
import { createRequire } from 'node:module'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { deleteReceipt, saveReceipt, setBudget } from '../../src/db/repo'
import { deleteRecord, saveRecord } from '../../src/db/records'
import type { DraftItem, ParsedDraft } from '../../src/domain/types'
import { completeDraft } from '../../src/domain/validate'
import { recordDebt } from '../../src/money/debts'
import { loadSettings, saveSettings } from '../../src/settings'
import { installSyncTriggers, pullAll, pushPending, syncNow } from '../../src/sync/sync'

type Call = { action: string; data: any }
let calls: Call[]
let handler: (call: Call) => unknown

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  saveSettings({ apiUrl: 'https://script.google.com/macros/s/abc/exec', token: 'secret' })
  calls = []
  handler = () => { throw new Error('no handler') }
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
    const { action, data } = JSON.parse(String(init.body))
    calls.push({ action, data })
    const result = await handler({ action, data })
    return { ok: true, status: 200, text: async () => JSON.stringify(result) }
  }))
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const ok = (data: unknown) => ({ ok: true, data })
const defaults = { today: '2026-11-30', currency: 'IQD', payment_method: 'cash' } as const
function draft(items: Partial<DraftItem>[], overrides: Partial<ParsedDraft> = {}): ParsedDraft {
  return completeDraft({
    store: 'Corner Shop', date: '2026-11-30', currency: 'IQD', payment_method: 'cash', receipt_total: null, warnings: [], ...overrides,
    items: items.map((i) => ({ item: 'Tomato', original_text: null, quantity: 1, unit: 'pc', unit_price: 1000, line_total: 1000, category: 'Groceries', ...i })),
  }, defaults)
}
const saveOne = (meta: Partial<Parameters<typeof saveReceipt>[1]> = {}, items: Partial<DraftItem>[] = [{ item: 'Tomato' }, { item: 'Bread' }]) =>
  saveReceipt(draft(items), { source: 'photo', fx_rate: 1, ...meta })
const confirmAll = ({ action, data }: Call) => {
  if (action === 'upsertReceipts') return ok({ saved: data.receipts.map((b: any) => ({ id: b.receipt.id, receipt_image: b.image ? 'https://drive/x' : b.receipt.receipt_image })) })
  if (action === 'deleteReceipts') return ok({ deleted: data.ids.length })
  if (action === 'saveBudgets') return ok({ saved: data.budgets.length })
  if (action === 'saveRecords') return ok({ saved: data.records.length })
  if (action === 'deleteRecords') return ok({ deleted: data.ids.length })
  if (action === 'pull') return ok({ receipts: [], items: [], budgets: [], income: [], savings: [], moves: [], recurring: [], skipped: 0 })
  throw new Error('unexpected ' + action)
}

test('pushPending marks synced and stores the image URL', async () => {
  const r = await saveOne({ local_image: new NodeBlob(['jpeg bytes'], { type: 'image/jpeg' }) as unknown as Blob })
  handler = confirmAll
  await expect(pushPending()).resolves.toEqual({ pushed: 1, failed: 0 })

  const sent = calls[0].data.receipts[0]
  expect(sent.image).toEqual({ mime: 'image/jpeg', base64: Buffer.from('jpeg bytes').toString('base64') })
  expect(Object.keys(sent.receipt)).not.toContain('sync_status')
  expect(Object.keys(sent.receipt)).not.toContain('local_image')
  expect(sent.items.map((i: any) => i.item)).toEqual(['Tomato', 'Bread'])
  expect(Object.keys(sent.items[0])).not.toContain('line')

  expect(await db.receipts.get(r.id)).toMatchObject({ sync_status: 'synced', receipt_image: 'https://drive/x', local_image: null })
  expect((await db.items.where('receipt_id').equals(r.id).toArray()).map((i) => i.receipt_image)).toEqual(['https://drive/x', 'https://drive/x'])
})

test('a failed push is retried with the same ids', async () => {
  const r = await saveOne()
  handler = () => { throw new TypeError('Failed to fetch') }
  vi.mocked(fetch).mockRejectedValueOnce(new TypeError('Failed to fetch'))
  await expect(pushPending()).resolves.toEqual({ pushed: 0, failed: 1 })
  expect((await db.receipts.get(r.id))!.sync_status).toBe('pending')

  handler = confirmAll
  await expect(pushPending()).resolves.toEqual({ pushed: 1, failed: 0 })
  const sent = calls[calls.length - 1].data.receipts[0]
  const itemIds = (await db.items.where('receipt_id').equals(r.id).toArray()).map((i) => i.id).sort()
  expect(sent.receipt.id).toBe(r.id)
  expect(sent.items.map((i: any) => i.id).sort()).toEqual(itemIds)
})

test('an edit during push keeps the receipt pending', async () => {
  const r = await saveOne()
  handler = async (call) => {
    await db.receipts.update(r.id, { updated_at: '2099-01-01T00:00:00.000Z' })
    return confirmAll(call)
  }
  await expect(pushPending()).resolves.toEqual({ pushed: 0, failed: 0 })
  expect((await db.receipts.get(r.id))!.sync_status).toBe('pending')
})

test('deleted receipts are sent with deleteReceipts and removed locally', async () => {
  const r = await saveOne()
  await db.receipts.update(r.id, { sync_status: 'synced' })
  await deleteReceipt(r.id)
  handler = confirmAll
  await expect(pushPending()).resolves.toEqual({ pushed: 1, failed: 0 })
  expect(calls.map((c) => c.action)).toEqual(['deleteReceipts'])
  expect(calls[0].data).toEqual({ ids: [r.id] })
  expect(await db.receipts.get(r.id)).toBeUndefined()
})

test('pending budgets are sent with saveBudgets and marked synced', async () => {
  await setBudget('Groceries', 300000)
  handler = confirmAll
  await expect(pushPending()).resolves.toEqual({ pushed: 1, failed: 0 })
  expect(calls[0]).toEqual({ action: 'saveBudgets', data: { budgets: [{ category: 'Groceries', monthly_limit_iqd: 300000, updated_at: expect.any(String) }] } })
  expect((await db.budgets.get('Groceries'))!.sync_status).toBe('synced')
})

const income50k = { date: '2026-11-01', amount: 50000, currency: 'IQD', fx_rate: 1, amount_iqd: 50000, note: 'Salary' } as const
const internet = { name: 'Internet', category: 'Bills', amount: 35000, varies: false, currency: 'IQD', every_months: 1, due_day: 5,
  next_due: '2026-12-05', pay_from: 'everyday', active: true } as const
const place = { name: 'Gold', currency: 'IQD', goal: null, archived: false } as const

test('new records are sent with saveRecords and marked synced', async () => {
  await saveRecord('income', income50k)
  await saveRecord('recurring', internet)
  handler = confirmAll
  await expect(pushPending()).resolves.toEqual({ pushed: 2, failed: 0 })
  expect(calls.map((c) => [c.action, c.data.tab])).toEqual([['saveRecords', 'Income'], ['saveRecords', 'Recurring']])
  expect(Object.keys(calls[0].data.records[0])).not.toContain('sync_status')
  expect(Object.keys(calls[0].data.records[0])).not.toContain('deleted')
  expect((await db.income.toArray())[0].sync_status).toBe('synced')
  expect((await db.recurring.toArray())[0].sync_status).toBe('synced')
})

test('record tables go after receipts and budgets, in order, deletions first, saves in batches of 50', async () => {
  await saveOne()
  await setBudget('Groceries', 1000)
  await saveRecord('moves', { date: '2026-11-02', type: 'update', savings_id: null, amount: 1, currency: 'IQD', fx_rate: 1, amount_iqd: 1, note: '' })
  await saveRecord('savings', place)
  const old = await saveRecord('savings', { ...place, name: 'Old' })
  await db.savings.update(old.id, { sync_status: 'synced' })
  await deleteRecord('savings', old.id)
  for (let i = 0; i < 51; i++) await saveRecord('income', income50k)
  handler = confirmAll
  await expect(pushPending()).resolves.toEqual({ pushed: 1 + 1 + 51 + 2 + 1, failed: 0 })
  expect(calls.map((c) => [c.action, c.data.tab])).toEqual([
    ['upsertReceipts', undefined], ['saveBudgets', undefined],
    ['saveRecords', 'Income'], ['saveRecords', 'Income'],
    ['deleteRecords', 'Savings'], ['saveRecords', 'Savings'], ['saveRecords', 'Moves'],
  ])
  expect([calls[2].data.records.length, calls[3].data.records.length]).toEqual([50, 1])
  expect(calls[4].data).toEqual({ tab: 'Savings', ids: [old.id] })
  expect(await db.savings.get(old.id)).toBeUndefined()
})

test('deleted records go out with deleteRecords and are removed', async () => {
  const r = await saveRecord('income', income50k)
  await db.income.update(r.id, { sync_status: 'synced' })
  await deleteRecord('income', r.id)
  handler = confirmAll
  await expect(pushPending()).resolves.toEqual({ pushed: 1, failed: 0 })
  expect(calls.map((c) => c.action)).toEqual(['deleteRecords'])
  expect(calls[0].data).toEqual({ tab: 'Income', ids: [r.id] })
  expect(await db.income.get(r.id)).toBeUndefined()
})

test('an edit during the push keeps a record pending', async () => {
  const r = await saveRecord('income', income50k)
  handler = async (call) => {
    await db.income.update(r.id, { updated_at: '2099-01-01T00:00:00.000Z' })
    return confirmAll(call)
  }
  await expect(pushPending()).resolves.toEqual({ pushed: 0, failed: 0 })
  expect((await db.income.get(r.id))!.sync_status).toBe('pending')
})

test('receipts still sync when the record actions fail', async () => {
  const r = await saveOne()
  await saveRecord('income', income50k)
  await saveRecord('savings', place)
  handler = (call) => (call.action === 'saveRecords' ? { ok: false, code: 'BAD_REQUEST', message: 'Unknown action' } : confirmAll(call))
  await expect(pushPending()).resolves.toEqual({ pushed: 1, failed: 2 })
  expect(calls.filter((c) => c.action === 'saveRecords')).toHaveLength(1)
  expect((await db.receipts.get(r.id))!.sync_status).toBe('synced')
  expect((await db.income.toArray())[0].sync_status).toBe('pending')
  expect((await db.savings.toArray())[0].sync_status).toBe('pending')
})

test('pullAll merges every record table', async () => {
  const a = await saveRecord('income', income50k)
  const b = await saveRecord('income', income50k)
  const c = await saveRecord('savings', place)
  await db.income.update(b.id, { sync_status: 'synced' })
  await db.savings.update(c.id, { sync_status: 'synced' })
  const row = (id: string, amount: number) => ({ ...income50k, id, amount, amount_iqd: amount, created_at: '2026-11-01T00:00:00.000Z', updated_at: '2026-11-02T00:00:00.000Z' })
  handler = () => ok({ receipts: [], items: [], budgets: [], income: [row(a.id, 1), row(b.id, 2), row('D', 3)], savings: [], moves: [], recurring: [], skipped: 0 })
  await pullAll()
  expect(await db.income.get(a.id)).toEqual(a)
  expect(await db.income.get(b.id)).toMatchObject({ amount: 2, sync_status: 'synced', deleted: false })
  expect(await db.income.get('D')).toMatchObject({ amount: 3, sync_status: 'synced', deleted: false })
  expect(await db.savings.get(c.id)).toBeUndefined()
})

test('pullAll leaves a record table alone when the server does not send it', async () => {
  const c = await saveRecord('savings', place)
  await db.savings.update(c.id, { sync_status: 'synced' })
  handler = () => ok({ receipts: [], items: [], budgets: [], skipped: 0 })
  await pullAll()
  expect(await db.savings.get(c.id)).toBeDefined()
})

test('pushPending sends at most 10 receipts and 3 images per request', async () => {
  for (let i = 0; i < 12; i++) await saveOne()
  for (let i = 0; i < 4; i++) await saveOne({ local_image: new NodeBlob(['img']) as unknown as Blob })
  handler = confirmAll
  await expect(pushPending()).resolves.toEqual({ pushed: 16, failed: 0 })
  const batches = calls.map((c) => c.data.receipts)
  expect(batches.every((b: any[]) => b.length <= 10)).toBe(true)
  expect(batches.every((b: any[]) => b.filter((x) => x.image).length <= 3)).toBe(true)
  expect(batches.flat()).toHaveLength(16)
})

test('a failed batch stops the push and counts what is left', async () => {
  for (let i = 0; i < 12; i++) await saveOne()
  handler = ({ action }) => (action === 'upsertReceipts' ? { ok: false, code: 'AUTH', message: 'Wrong or missing token.' } : null)
  await expect(pushPending()).resolves.toEqual({ pushed: 0, failed: 12 })
  expect(calls).toHaveLength(1)
})

test('pullAll merges and reports skipped', async () => {
  const a = await saveOne({ id: 'A' }, [{ item: 'Local A' }])
  await saveOne({ id: 'B' }, [{ item: 'Old B' }])
  await saveOne({ id: 'C' }, [{ item: 'Old C' }])
  await db.receipts.where('id').anyOf(['B', 'C']).modify({ sync_status: 'synced' })
  await setBudget('Food', 1000)
  await db.budgets.update('Food', { sync_status: 'synced' })

  const rec = (id: string, extra: object = {}) => ({ id, date: '2026-11-29', store: 'Sheet store', currency: 'USD', fx_rate: 1500,
    payment_method: 'card', items_total: 3, receipt_total: null, source: 'manual', receipt_image: null, note: '',
    created_at: '2026-11-29T10:00:00.000Z', updated_at: '2026-11-29T11:00:00.000Z', ...extra })
  const item = (id: string, receipt_id: string, name: string, line_total: number) => ({ id, receipt_id, date: '2026-01-01', store: 'stale',
    category: 'Food', item: name, original_text: null, quantity: 1, unit: 'pc', unit_price: line_total, line_total, currency: 'IQD',
    amount_iqd: 0, payment_method: 'cash', receipt_image: null, updated_at: '2026-11-29T11:00:00.000Z' })
  handler = () => ok({
    receipts: [rec('A'), rec('B'), rec('D')],
    items: [item('a1', 'A', 'Sheet A', 1), item('b1', 'B', 'New B', 2), item('d2', 'D', 'D second', 1), item('d1', 'D', 'D first', 0.5),
            item('x1', 'missing', 'Orphan', 1)],
    budgets: [{ category: 'Café', monthly_limit_iqd: 50000, updated_at: '2026-11-29T11:00:00.000Z' }],
    skipped: 3,
    unreadable: [3, 4, 5].map((row) => ({ tab: 'Income', row, id: `mine ${row}`, column: 'date' })), // none of them on this phone
  })
  await expect(pullAll()).resolves.toEqual({ skipped: 3 })

  expect(await db.receipts.get('A')).toEqual(a)
  expect((await db.items.where('receipt_id').equals('A').toArray()).map((i) => i.item)).toEqual(['Local A'])
  expect(await db.receipts.get('B')).toMatchObject({ store: 'Sheet store', sync_status: 'synced', deleted: false, local_image: null })
  const bItems = await db.items.where('receipt_id').equals('B').toArray()
  expect(bItems).toEqual([expect.objectContaining({ item: 'New B', amount_iqd: 3000, date: '2026-11-29', store: 'Sheet store', currency: 'USD', payment_method: 'card', line: 0 })])
  expect(await db.receipts.get('C')).toBeUndefined()
  expect(await db.items.where('receipt_id').equals('C').count()).toBe(0)
  expect((await db.items.where('receipt_id').equals('D').toArray()).sort((x, y) => x.line - y.line).map((i) => [i.item, i.amount_iqd]))
    .toEqual([['D second', 1500], ['D first', 750]])
  expect(await db.items.get('x1')).toBeUndefined()
  expect((await db.budgets.toArray()).map((b) => [b.category, b.sync_status])).toEqual([['Café', 'synced']])
  expect(loadSettings().skippedRows).toBe(3)
})

test('pullAll keeps pending budgets and deletion markers', async () => {
  await setBudget('Food', 1000)
  const r = await saveOne({ id: 'R' })
  await deleteReceipt(r.id)
  handler = () => ok({ receipts: [{ ...JSON.parse(JSON.stringify(r)), sync_status: undefined }], items: [], budgets: [], skipped: 0 })
  await pullAll()
  expect(await db.budgets.get('Food')).toMatchObject({ sync_status: 'pending' })
  expect(await db.receipts.get('R')).toMatchObject({ deleted: true, sync_status: 'pending' })
})

test('syncNow runs one at a time', async () => {
  await saveOne()
  handler = confirmAll
  const [first, second] = await Promise.all([syncNow(), syncNow()])
  expect(first).toEqual(second)
  expect(calls.filter((c) => c.action === 'upsertReceipts')).toHaveLength(1)
  expect(calls.map((c) => c.action)).toEqual(['upsertReceipts', 'pull'])
})

test('syncNow records lastSyncAt only when push and pull both succeed', async () => {
  await saveOne()
  handler = ({ action }) => (action === 'pull' ? { ok: false, code: 'SERVER', message: 'boom' } : confirmAll({ action, data: calls[calls.length - 1].data }))
  await expect(syncNow()).rejects.toMatchObject({ code: 'SERVER' })
  expect(loadSettings().lastSyncAt).toBeNull()
  handler = confirmAll
  await expect(syncNow()).resolves.toEqual({ pushed: 0, failed: 0, skipped: 0 })
  expect(loadSettings().lastSyncAt).not.toBeNull()
})

test('syncNow refuses to run before Settings has a URL and token', async () => {
  saveSettings({ apiUrl: '', token: '' })
  await expect(syncNow()).rejects.toMatchObject({ code: 'NOT_CONFIGURED' })
  expect(calls).toEqual([])
})

test('installSyncTriggers syncs on start, when back online and when visible again; cleanup stops it', async () => {
  handler = confirmAll
  // Waits for the sync to end, not only for its pull to be asked: a trigger during a sync shares it.
  let last: string | null = null
  const synced = async (pulls: number) => {
    await vi.waitFor(() => expect(loadSettings().lastSyncAt).not.toBe(last))
    last = loadSettings().lastSyncAt
    expect(calls.filter((c) => c.action === 'pull')).toHaveLength(pulls)
  }
  const stop = installSyncTriggers()
  await synced(1)
  window.dispatchEvent(new Event('online'))
  await synced(2)
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
  document.dispatchEvent(new Event('visibilitychange'))
  await synced(3)
  stop()
  window.dispatchEvent(new Event('online'))
  await new Promise((r) => setTimeout(r, 50))
  expect(calls.filter((c) => c.action === 'pull')).toHaveLength(3)
})

test('pull recomputes amount_iqd for income and moves from the Sheet amount', async () => {
  const stale = { date: '2026-11-01', currency: 'USD', fx_rate: 1500, amount: 10, amount_iqd: 5, note: '', created_at: '2026-11-01T00:00:00.000Z', updated_at: '2026-11-02T00:00:00.000Z' }
  handler = () => ok({
    receipts: [], items: [], budgets: [], savings: [], recurring: [], skipped: 0,
    income: [{ ...stale, id: 'I1' }],
    moves: [{ ...stale, id: 'M1', type: 'to_savings', savings_id: 'S1' }],
  })
  await pullAll()
  expect((await db.income.get('I1'))!.amount_iqd).toBe(15000)
  expect((await db.moves.get('M1'))!.amount_iqd).toBe(15000)
})

test('pull recomputes a receipt items_total from its pulled items', async () => {
  const rec = { id: 'R1', date: '2026-11-29', store: 'S', currency: 'IQD', fx_rate: 1, payment_method: 'cash', items_total: 999, receipt_total: null,
    source: 'manual', receipt_image: null, note: '', created_at: '2026-11-29T10:00:00.000Z', updated_at: '2026-11-29T11:00:00.000Z' }
  const item = (id: string, line_total: number) => ({ id, receipt_id: 'R1', date: 'x', store: 'x', category: 'Food', item: id, original_text: null,
    quantity: 1, unit: 'pc', unit_price: line_total, line_total, currency: 'IQD', amount_iqd: 0, payment_method: 'cash', receipt_image: null, updated_at: '2026-11-29T11:00:00.000Z' })
  handler = () => ok({ receipts: [rec], items: [item('a', 1000), item('b', 2500)], budgets: [], income: [], savings: [], moves: [], recurring: [], skipped: 0 })
  await pullAll()
  expect((await db.receipts.get('R1'))!.items_total).toBe(3500)
})

test('a record request failing part way keeps what went out synced and the rest pending, and a retry sends only the rest', async () => {
  await saveRecord('income', income50k)
  await saveRecord('savings', place)
  await saveRecord('recurring', internet)
  handler = (call) => (call.data.tab === 'Savings' ? { ok: false, code: 'SERVER', message: 'Sheet busy' } : confirmAll(call))
  await expect(pushPending()).resolves.toEqual({ pushed: 1, failed: 2 })
  expect(calls.map((c) => c.data.tab)).toEqual(['Income', 'Savings'])
  expect((await db.income.toArray())[0].sync_status).toBe('synced')
  expect((await db.savings.toArray())[0].sync_status).toBe('pending')
  expect((await db.recurring.toArray())[0].sync_status).toBe('pending')

  calls = []
  handler = confirmAll
  await expect(pushPending()).resolves.toEqual({ pushed: 2, failed: 0 })
  expect(calls.map((c) => c.data.tab)).toEqual(['Savings', 'Recurring'])
})

const debt20k = { date: '2026-12-01', person: 'Ali', type: 'lent', amount: 20000, currency: 'IQD', fx_rate: 1, amount_iqd: 20000, due: null,
  paid_from: 'everyday', let_go: false, note: '' } as const
const unknownTab = { ok: false, code: 'BAD_REQUEST', message: 'tab must be one of Income, Savings, Moves, Recurring.' }
/** The Google script from before debts: it refuses the tab, and its pull has no debts. */
const oldScript = (call: Call) => (call.data?.tab === 'Debts' ? unknownTab : confirmAll(call))
const newScript = (call: Call) => (call.action === 'pull' ? ok({ ...(confirmAll(call) as { data: object }).data, debts: [] }) : confirmAll(call))

test('debts are pushed last and marked synced', async () => {
  const d = await saveRecord('debts', debt20k)
  const old = await saveRecord('debts', { ...debt20k, person: 'Sara' })
  await deleteRecord('debts', old.id)
  await saveRecord('recurring', internet)
  await saveRecord('income', income50k)
  handler = confirmAll
  await expect(pushPending()).resolves.toEqual({ pushed: 4, failed: 0 })
  expect(calls.map((c) => [c.action, c.data.tab])).toEqual([
    ['saveRecords', 'Income'], ['saveRecords', 'Recurring'], ['deleteRecords', 'Debts'], ['saveRecords', 'Debts'],
  ])
  const { sync_status: _s, deleted: _d, ...sent } = d
  expect(calls[3].data.records).toEqual([sent])
  expect((await db.debts.toArray()).map((r) => [r.id, r.sync_status])).toEqual([[d.id, 'synced']])
})

test('with an old Google script debts wait on the phone and everything else counts as synced', async () => {
  const d = await saveRecord('debts', debt20k)
  const gone = await saveRecord('debts', debt20k)
  await deleteRecord('debts', gone.id)
  await saveRecord('income', income50k)
  handler = oldScript
  await expect(syncNow()).resolves.toEqual({ pushed: 1, failed: 0, skipped: 0 })
  expect(calls.map((c) => [c.action, c.data?.tab])).toEqual([['saveRecords', 'Income'], ['deleteRecords', 'Debts'], ['pull', undefined]])
  expect(await db.debts.get(d.id)).toEqual(d)
  expect(await db.debts.get(gone.id)).toMatchObject({ deleted: true, sync_status: 'pending' })
  expect((await db.income.toArray()).filter((r) => r.sync_status === 'pending')).toEqual([])
  expect(loadSettings().scriptOutdated).toBe(true)
  expect(loadSettings().lastSyncAt).not.toBeNull()

  // The script is updated: the debts go out and the warning is cleared.
  handler = newScript
  await expect(pushPending()).resolves.toEqual({ pushed: 2, failed: 0 })
  expect(await db.debts.get(d.id)).toMatchObject({ sync_status: 'synced' })
  expect(await db.debts.get(gone.id)).toBeUndefined()
  expect(loadSettings().scriptOutdated).toBe(false)
})

test('a pull from an old script leaves the debts and the warning alone; one with debts clears it', async () => {
  const d = await saveRecord('debts', debt20k)
  await db.debts.update(d.id, { sync_status: 'synced' })
  saveSettings({ scriptOutdated: true })
  handler = oldScript
  await pullAll()
  expect(await db.debts.get(d.id)).toBeDefined()
  expect(loadSettings().scriptOutdated).toBe(true)
  handler = newScript
  await pullAll()
  expect(await db.debts.get(d.id)).toBeUndefined()
  expect(loadSettings().scriptOutdated).toBe(false)
})

test('a real failure on the Debts tab still counts as one', async () => {
  const d = await saveRecord('debts', debt20k)
  for (const failure of [
    { ok: false, code: 'AUTH', message: 'Wrong or missing token.' },
    { ok: false, code: 'SERVER', message: 'tab must be one of these' },
    { ok: false, code: 'BAD_REQUEST', message: 'records must be a list.' },
  ]) {
    handler = (call) => (call.data?.tab === 'Debts' ? failure : confirmAll(call))
    await expect(syncNow()).resolves.toEqual({ pushed: 0, failed: 1, skipped: 0 })
  }
  handler = (call) => { if (call.data?.tab === 'Debts') throw new TypeError('Failed to fetch'); return confirmAll(call) }
  await expect(syncNow()).resolves.toEqual({ pushed: 0, failed: 1, skipped: 0 })
  expect(await db.debts.get(d.id)).toEqual(d)
  expect(loadSettings()).toMatchObject({ scriptOutdated: false, lastSyncAt: null })
})

test('pull merges debts like money in, with amount_iqd recalculated', async () => {
  const mine = await saveRecord('debts', debt20k)
  const gone = await saveRecord('debts', debt20k)
  await db.debts.update(gone.id, { sync_status: 'synced' })
  const row = { ...debt20k, created_at: '2026-12-01T00:00:00.000Z', updated_at: '2026-12-02T00:00:00.000Z' }
  handler = (call) => ok({ ...(confirmAll(call) as { data: object }).data, debts: [
    { ...row, id: mine.id, amount: 1 },
    { ...row, id: 'D2', currency: 'USD', amount: 10, fx_rate: 1500, amount_iqd: 5, due: '2027-01-01', paid_from: '' },
  ] })
  await pullAll()
  expect(await db.debts.get(mine.id)).toEqual(mine)
  expect(await db.debts.get(gone.id)).toBeUndefined()
  expect(await db.debts.get('D2')).toEqual({ ...row, id: 'D2', currency: 'USD', amount: 10, fx_rate: 1500, amount_iqd: 15000, due: '2027-01-01',
    paid_from: '', sync_status: 'synced', deleted: false })
})

test('a dollar debt paid in dinars comes back from the Sheet with the same dinars', async () => {
  const S = createRequire(import.meta.url)('../../apps-script/Sheet.js')
  const back = { date: '2026-12-02', person: 'Ali', type: 'got_back', currency: 'USD', due: null, paid_from: 'everyday', note: '', usdToIqd: null } as const
  const saved = [await recordDebt({ ...back, amount: 100, iqdMoved: 150000 }), await recordDebt({ ...back, amount: 33.33, iqdMoved: 50000 })]
  let rows: unknown[][] = []
  handler = (call) => {
    if (call.action === 'saveRecords') rows = call.data.records.map((r: object) => S.rowFromRecord('Debts', r))
    if (call.action === 'pull') return ok({ ...(confirmAll(call) as { data: object }).data, debts: rows.map((r) => S.recordFromRow('Debts', r, String)) })
    return confirmAll(call)
  }
  await syncNow()
  for (const d of saved) expect(await db.debts.get(d.id)).toEqual({ ...d, sync_status: 'synced' })
})

/** A Sheet behind a script: every row is stored, but an old script stores no notes and leaves custom schedules out of a pull. */
function sheetBehind(anyMonths: boolean) {
  const rows = new Map<string, any>()
  return {
    rows,
    answer: (call: Call) => {
      if (call.data?.tab === 'Recurring' && call.action === 'saveRecords') for (const { note, ...r } of call.data.records) rows.set(r.id, anyMonths ? { ...r, note: note ?? '' } : r)
      if (call.action !== 'pull') return confirmAll(call)
      const recurring = [...rows.values()].filter((r) => anyMonths || [0, 1, 3, 6, 12].includes(r.every_months))
      return ok({ ...(confirmAll(call) as { data: object }).data, ...(anyMonths && { payment_details: true }), recurring, skipped: rows.size - recurring.length })
    },
  }
}

test('a payment every 2 months stays on the phone until the Google script reads it, then goes out by itself', async () => {
  const old = sheetBehind(false)
  handler = old.answer
  const monthly = await saveRecord('recurring', internet)
  await syncNow()
  const own = await saveRecord('recurring', { ...internet, name: 'Filter', every_months: 2 })
  await saveRecord('recurring', { ...monthly, every_months: 2 }) // changed after it was sent
  await expect(syncNow()).resolves.toEqual({ pushed: 0, failed: 0, skipped: 0 })
  await syncNow()
  expect([...old.rows.values()].map((r) => r.every_months)).toEqual([1])
  expect(await db.recurring.get(own.id)).toEqual(own)
  expect(await db.recurring.get(monthly.id)).toMatchObject({ every_months: 2, sync_status: 'pending' })
  expect(loadSettings().paymentDetails).toBe(false)

  const updated = sheetBehind(true)
  old.rows.forEach((r, id) => updated.rows.set(id, { ...r, note: '' })) // the new column is empty
  handler = updated.answer
  await expect(syncNow()).resolves.toEqual({ pushed: 2, failed: 0, skipped: 0 })
  expect([...updated.rows.values()].map((r) => r.every_months)).toEqual([2, 2])
  await syncNow()
  expect((await db.recurring.toArray()).map((r) => [r.every_months, r.sync_status])).toEqual([[2, 'synced'], [2, 'synced']])
})

test('a note on a payment stays on the phone with an old Google script, and goes out when that is updated', async () => {
  const old = sheetBehind(false)
  handler = old.answer
  const plan = await saveRecord('recurring', { ...internet, note: 'Asiacell' })
  const plain = await saveRecord('recurring', internet)
  for (let i = 0; i < 3; i++) await syncNow()
  expect(old.rows.size).toBe(2) // the payment itself reaches the Sheet and the calendar
  expect(await db.recurring.get(plan.id)).toEqual({ ...plan, sync_status: 'synced' })

  const updated = sheetBehind(true)
  old.rows.forEach((r, id) => updated.rows.set(id, { ...r, note: '' })) // the new column is empty
  handler = updated.answer
  await expect(syncNow()).resolves.toEqual({ pushed: 1, failed: 0, skipped: 0 })
  expect([plan, plain].map((r) => updated.rows.get(r.id).note)).toEqual(['Asiacell', ''])
  await syncNow()
  expect(await db.recurring.get(plan.id)).toMatchObject({ note: 'Asiacell', sync_status: 'synced' })

  // From here on the Sheet decides, also when a note is changed or cleared there by hand.
  updated.rows.get(plan.id).note = ''
  updated.rows.get(plain.id).note = 'Housing'
  await syncNow()
  expect((await db.recurring.get(plan.id))!.note).toBe('')
  expect((await db.recurring.get(plain.id))!.note).toBe('Housing')
})

test('the real script says that it knows custom schedules and notes, and does', () => {
  const S = createRequire(import.meta.url)('../../apps-script/Sheet.js')
  const { sync_status: _s, deleted: _d, ...rent } = { ...internet, id: 'r1', every_months: 2, note: 'Housing', created_at: '', updated_at: '' } as Record<string, unknown>
  const sheet = (tab: string) => {
    const rows = tab === 'Recurring' ? [S.rowFromRecord(tab, rent)] : []
    return {
      getLastRow: () => rows.length + 1, getLastColumn: () => S.HEADERS[tab].length,
      getRange: (row: number) => ({ getValues: () => (row === 1 ? [S.HEADERS[tab]] : rows) }),
    }
  }
  vi.stubGlobal('Session', { getScriptTimeZone: () => 'Asia/Baghdad' })
  vi.stubGlobal('PropertiesService', { getScriptProperties: () => ({ getProperty: () => 'sheet' }) })
  vi.stubGlobal('SpreadsheetApp', { openById: () => ({ getSheetByName: sheet }) })
  expect(S.readAll()).toMatchObject({ payment_details: true, skipped: 0, recurring: [{ id: 'r1', every_months: 2, note: 'Housing' }] })
})
