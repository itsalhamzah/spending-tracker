import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { deleteRecord, listRecords, saveRecord } from '../../src/db/records'

beforeEach(async () => {
  await db.delete()
  await db.open()
})
afterEach(() => {
  vi.useRealTimers()
})

const income = { date: '2026-12-01', amount: 50000, currency: 'IQD', fx_rate: 1, amount_iqd: 50000, note: 'from dad' } as const

test('saveRecord creates, replaces and keeps created_at', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-01T10:00:00Z'))
  const a = await saveRecord('income', income)
  expect(a).toMatchObject({ sync_status: 'pending', deleted: false, created_at: '2026-12-01T10:00:00.000Z' })
  vi.setSystemTime(new Date('2026-12-02T10:00:00Z'))
  const b = await saveRecord('income', { ...a, amount: 60000, amount_iqd: 60000 })
  expect(b).toMatchObject({ id: a.id, created_at: a.created_at, updated_at: '2026-12-02T10:00:00.000Z' })
  expect(await listRecords('income')).toHaveLength(1)
})

test('deleteRecord leaves a pending marker that listRecords hides', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-01T10:00:00Z'))
  const a = await saveRecord('income', income)
  await db.income.update(a.id, { sync_status: 'synced' })
  vi.setSystemTime(new Date('2026-12-03T10:00:00Z'))
  await deleteRecord('income', a.id)
  expect(await db.income.get(a.id)).toMatchObject({ deleted: true, sync_status: 'pending', updated_at: '2026-12-03T10:00:00.000Z' })
  expect(await listRecords('income')).toEqual([])
})

test('listRecords sorts each table', async () => {
  await saveRecord('income', { ...income, date: '2026-11-01' })
  await saveRecord('income', { ...income, date: '2026-12-01' })
  expect((await listRecords('income')).map((r) => r.date)).toEqual(['2026-12-01', '2026-11-01'])
  await saveRecord('savings', { name: 'Zed', currency: 'IQD', goal: null, archived: false })
  await saveRecord('savings', { name: 'Abe', currency: 'IQD', goal: null, archived: false })
  expect((await listRecords('savings')).map((r) => r.name)).toEqual(['Abe', 'Zed'])
  const rec = { category: 'Bills', amount: 1, varies: false, currency: 'IQD', every_months: 1, due_day: 1, pay_from: 'everyday', active: true } as const
  await saveRecord('recurring', { ...rec, name: 'B', next_due: '2027-01-01' })
  await saveRecord('recurring', { ...rec, name: 'A', next_due: '2027-01-01' })
  await saveRecord('recurring', { ...rec, name: 'C', next_due: '2026-12-15' })
  expect((await listRecords('recurring')).map((r) => r.name)).toEqual(['C', 'A', 'B'])
})

test('debts are listed newest first, by date and then by when they were typed', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  const debt = { type: 'lent', amount: 1000, currency: 'IQD', fx_rate: 1, amount_iqd: 1000, due: null, paid_from: 'everyday', let_go: false, note: '' } as const
  for (const [person, date] of [['A', '2026-12-05'], ['B', '2026-12-01'], ['C', '2026-12-05']]) {
    vi.setSystemTime(Date.now() + 1000)
    await saveRecord('debts', { ...debt, person, date })
  }
  expect((await listRecords('debts')).map((r) => r.person)).toEqual(['C', 'A', 'B'])
})

test('version 2 upgrade fills paid_from', async () => {
  await db.delete()
  const old = new Dexie('spending')
  old.version(1).stores({
    receipts: 'id, date, sync_status, deleted',
    items: 'id, receipt_id, date, item, category',
    budgets: 'category, sync_status',
    captures: 'id, status, created_at',
  })
  await old.table('receipts').put({ id: 'r1', date: '2026-11-30', store: 'Shop', sync_status: 'synced', deleted: false })
  old.close()
  await db.open()
  expect(await db.receipts.get('r1')).toMatchObject({ paid_from: 'everyday', recurring_id: null })
  const names = db.tables.map((t) => t.name)
  expect(names).toEqual(expect.arrayContaining(['income', 'savings', 'moves', 'recurring']))
  expect(names).not.toContain('captures')
})

test('version 3 adds debts and keeps what was there', async () => {
  await db.delete()
  const old = new Dexie('spending')
  old.version(2).stores({
    receipts: 'id, date, sync_status, deleted',
    items: 'id, receipt_id, date, item, category',
    budgets: 'category, sync_status',
    income: 'id, date, sync_status',
    savings: 'id, sync_status',
    moves: 'id, date, savings_id, sync_status',
    recurring: 'id, next_due, sync_status',
  })
  await old.table('income').put({ ...income, id: 'i1', sync_status: 'synced', deleted: false })
  old.close()
  await db.open()
  expect(await db.income.get('i1')).toMatchObject({ amount: 50000 })
  expect(await db.debts.count()).toBe(0)
})

test('version 4 adds the categories and keeps everything of a version 3 database', async () => {
  await db.delete()
  const old = new Dexie('spending')
  old.version(3).stores({
    receipts: 'id, date, sync_status, deleted',
    items: 'id, receipt_id, date, item, category',
    budgets: 'category, sync_status',
    income: 'id, date, sync_status',
    savings: 'id, sync_status',
    moves: 'id, date, savings_id, sync_status',
    recurring: 'id, next_due, sync_status',
    debts: 'id, date, sync_status',
  })
  const rows: Record<string, object> = {
    receipts: { id: 'r1', date: '2026-12-01', store: 'Shop', items_total: 5000, sync_status: 'pending', deleted: false, paid_from: 'everyday' },
    items: { id: 'x1', receipt_id: 'r1', date: '2026-12-01', item: 'Bread', category: 'Groceries', amount_iqd: 5000, line: 0 },
    budgets: { category: 'Food', monthly_limit_iqd: 50000, sync_status: 'synced' },
    income: { ...income, id: 'i1', sync_status: 'pending', deleted: false },
    savings: { id: 's1', name: 'Bank', sync_status: 'synced', deleted: false },
    moves: { id: 'm1', date: '2026-12-01', savings_id: 's1', amount: 5, sync_status: 'synced', deleted: true },
    recurring: { id: 'p1', name: 'Internet', category: 'Bills', next_due: '2027-01-05', sync_status: 'synced', deleted: false },
    debts: { id: 'd1', date: '2026-12-01', person: 'Ali', sync_status: 'pending', deleted: false },
  }
  for (const [table, row] of Object.entries(rows)) await old.table(table).put(row)
  old.close()
  await db.open()
  for (const [table, row] of Object.entries(rows)) expect(await db.table(table).toArray()).toEqual([row])
  expect(await db.categories.count()).toBe(0)
  expect(await db.items.where('category').equals('Groceries').count()).toBe(1)
})
