import { createRequire } from 'node:module'
import { expect, test } from 'vitest'
import { CURRENCIES, DEBT_TYPES, MAX_MONTHS, PAYMENT_METHODS, UNITS } from '../../src/domain/types'

const S = createRequire(import.meta.url)('../../apps-script/Sheet.js')

const pad = (n: number) => String(n).padStart(2, '0')
const fmt = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

const item = {
  id: '7f3c1a2b-0000-4000-8000-000000000001', receipt_id: '9a8b7c6d-0000-4000-8000-000000000002',
  date: '2026-11-30', store: 'Corner Shop', category: 'Groceries', item: 'Tomato', original_text: null,
  quantity: 2, unit: 'kg', unit_price: 1500, line_total: 3000, currency: 'IQD', amount_iqd: 3000,
  payment_method: 'cash', receipt_image: null, updated_at: '2026-11-30T10:00:00.000Z',
}
const row: unknown[] = S.rowFromRecord('Items', item)
const withCol = (r: unknown[], col: string, value: unknown, tab = 'Items') => {
  const copy = [...r]
  copy[S.HEADERS[tab].indexOf(col)] = value
  return copy
}

test('headers match the spec', () => {
  expect(S.HEADERS.Items).toEqual(['id','receipt_id','date','store','category','item','original_text','quantity','unit',
    'unit_price','line_total','currency','amount_iqd','payment_method','receipt_image','updated_at'])
  expect(S.HEADERS.Receipts).toEqual(['id','date','store','currency','fx_rate','payment_method','items_total',
    'receipt_total','source','receipt_image','note','created_at','updated_at','paid_from','recurring_id','trip'])
  expect(S.HEADERS.Income).toEqual(['id','date','amount','currency','fx_rate','amount_iqd','note','created_at','updated_at','kind','payday_id'])
  expect(S.HEADERS.Trips).toEqual(['id','name','start','end','auto','created_at','updated_at'])
  expect(S.HEADERS.Paydays).toEqual(['id','name','kind','amount','currency','every_months','due_day','next_due','active','created_at','updated_at'])
  expect(S.HEADERS.Budgets).toEqual(['category','monthly_limit_iqd','updated_at'])
  expect(S.HEADERS.Debts).toEqual(['id','date','person','type','amount','currency','fx_rate','amount_iqd','due','paid_from',
    'let_go','note','created_at','updated_at'])
})

test('item round-trips through a row', () => {
  const row = S.rowFromRecord('Items', item); expect(row[0]).toBe(item.id); expect(row[6]).toBe('')  // null → ''
  expect(S.recordFromRow('Items', row, fmt)).toEqual(item)
})

test('recordFromRow returns null for bad rows', () => {
  expect(S.recordFromRow('Items', withCol(row, 'quantity', 'two'), fmt)).toBeNull()
  expect(S.recordFromRow('Items', withCol(row, 'id', ''), fmt)).toBeNull()
  expect(S.recordFromRow('Items', withCol(row, 'category', ' '), fmt)).toBeNull()
  expect(S.recordFromRow('Items', withCol(row, 'date', new Date(2026, 10, 30)), fmt).date).toBe('2026-11-30')
})

test('recordFromRow rejects other unreadable cells', () => {
  expect(S.recordFromRow('Items', withCol(row, 'receipt_id', ''), fmt)).toBeNull()
  expect(S.recordFromRow('Items', withCol(row, 'unit', 'box'), fmt)).toBeNull()
  expect(S.recordFromRow('Items', withCol(row, 'currency', 'EUR'), fmt)).toBeNull()
  expect(S.recordFromRow('Items', withCol(row, 'payment_method', 'cheque'), fmt)).toBeNull()
  expect(S.recordFromRow('Items', withCol(row, 'date', '30/11/2026'), fmt)).toBeNull()
  expect(S.recordFromRow('Items', withCol(row, 'line_total', ''), fmt)).toBeNull()
})

test('recordFromRow reads numbers typed as text and treats empty cells by field', () => {
  const r = S.recordFromRow('Items',
    withCol(withCol(withCol(withCol(row, 'quantity', ' 2 '), 'unit_price', '1,500'), 'store', ''), 'receipt_image', ''), fmt)
  expect(r).toMatchObject({ quantity: 2, unit_price: 1500, store: '', original_text: null, receipt_image: null })
})

test('receipt and budget round-trip through rows', () => {
  const receipt = {
    id: '9a8b7c6d-0000-4000-8000-000000000002', date: '2026-11-30', store: '', currency: 'USD', fx_rate: 1310,
    payment_method: 'card', items_total: 12.5, receipt_total: null, source: 'photo',
    receipt_image: 'https://drive.google.com/file/d/abc/view', note: '', paid_from: 'everyday', recurring_id: null, trip: 'Erbil',
    created_at: '2026-11-30T10:00:00.000Z', updated_at: '2026-11-30T10:05:00.000Z',
  }
  const receiptRow = S.rowFromRecord('Receipts', receipt)
  expect(receiptRow[S.HEADERS.Receipts.indexOf('receipt_total')]).toBe('')
  expect(S.recordFromRow('Receipts', receiptRow, fmt)).toEqual(receipt)
  expect(S.recordFromRow('Receipts', withCol(receiptRow, 'source', 'fax', 'Receipts'), fmt)).toBeNull()
  expect(S.recordFromRow('Receipts', withCol(receiptRow, 'fx_rate', '', 'Receipts'), fmt)).toBeNull()

  const budget = { category: 'Café', monthly_limit_iqd: 50000, updated_at: '2026-11-30T10:00:00.000Z' }
  expect(S.recordFromRow('Budgets', S.rowFromRecord('Budgets', budget), fmt)).toEqual(budget)
  expect(S.recordFromRow('Budgets', ['', 50000, ''], fmt)).toBeNull()
})

test('planUpsert updates existing ids, appends new ones, last duplicate wins', () => {
  expect(S.planUpsert(['a','b'], [{ id: 'b', v: 1 }, { id: 'c', v: 1 }, { id: 'c', v: 2 }]))
    .toEqual({ updates: [{ rowIndex: 1, record: { id: 'b', v: 1 } }], appends: [{ id: 'c', v: 2 }] })
})

test('planUpsert can key budgets by category', () => {
  expect(S.planUpsert(['Food', 'Café'], [{ category: 'Café', v: 1 }], 'category'))
    .toEqual({ updates: [{ rowIndex: 1, record: { category: 'Café', v: 1 } }], appends: [] })
})

test('rowsToDeleteForReceipt returns descending indexes', () => {
  expect(S.rowsToDeleteForReceipt(['r1','r2','r1'], 'r1')).toEqual([2, 0])
})

test('column formats: dates as dates, ids and timestamps as plain text, numbers untouched', () => {
  expect(S.columnFormat('date')).toBe('yyyy-mm-dd')
  for (const h of ['id', 'receipt_id', 'created_at', 'updated_at', 'store', 'item']) expect(S.columnFormat(h)).toBe('@')
  for (const h of ['quantity', 'unit_price', 'line_total', 'amount_iqd', 'fx_rate', 'monthly_limit_iqd'])
    expect(S.columnFormat(h)).toBeNull()
})

test('Apps Script lists match the app lists', () => {
  expect(S.UNIT_LIST).toEqual([...UNITS])
  expect(S.PAYMENT_METHOD_LIST).toEqual([...PAYMENT_METHODS])
  expect(S.CURRENCY_LIST).toEqual([...CURRENCIES])
  expect(S.DEBT_TYPE_LIST).toEqual([...DEBT_TYPES])
})

const ts = '2026-11-30T10:00:00.000Z'
const income = { id: 'i1', date: '2026-11-30', amount: 100, currency: 'USD', fx_rate: 1310, amount_iqd: 131000, note: 'pay', created_at: ts, updated_at: ts, kind: 'Salary', payday_id: 'd1' }
const place = { id: 's1', name: 'Safe', currency: 'IQD', goal: null, archived: false, created_at: ts, updated_at: ts }
const move = { id: 'm1', date: '2026-11-30', type: 'to_savings', savings_id: 's1', amount: 5000, currency: 'IQD', fx_rate: 1, amount_iqd: 5000, note: '', created_at: ts, updated_at: ts }
const recurring = { id: 'r1', name: 'Rent', category: 'Bills', amount: 300000, varies: false, currency: 'IQD', every_months: 1, due_day: 5, next_due: '2026-12-05', pay_from: 'everyday', active: true, created_at: ts, updated_at: ts, note: 'Housing, block 4' }
const recRow = S.rowFromRecord('Recurring', recurring)
const moveRow = S.rowFromRecord('Moves', move)
const placeRow = S.rowFromRecord('Savings', place)

test('old Receipts rows read as everyday', () => {
  const r = S.rowFromRecord('Receipts', { ...receiptBase }).slice(0, 13)
  expect(S.recordFromRow('Receipts', r, fmt)).toMatchObject({ paid_from: 'everyday', recurring_id: null })
})
const receiptBase = {
  id: 'r', date: '2026-11-30', store: '', currency: 'IQD', fx_rate: 1, payment_method: 'cash', items_total: 1,
  receipt_total: null, source: 'text', receipt_image: null, note: '', created_at: ts, updated_at: ts,
}

test('a Recurring tab from before notes gets the column, and its payments have no note', () => {
  expect(S.missingColumns(S.HEADERS.Recurring.slice(0, 13), S.HEADERS.Recurring, 'Recurring')).toEqual(['note'])
  expect(S.recordFromRow('Recurring', withCol(recRow, 'note', '', 'Recurring'), fmt)).toEqual({ ...recurring, note: '' })
})

test('new tabs round-trip and reject bad cells', () => {
  for (const [tab, record] of [['Income', income], ['Savings', place], ['Moves', move], ['Recurring', recurring]] as const)
    expect(S.recordFromRow(tab, S.rowFromRecord(tab, record), fmt)).toEqual(record)
  for (const months of [0, 1, 2, 5, 12, MAX_MONTHS]) expect(S.recordFromRow('Recurring', withCol(recRow, 'every_months', months, 'Recurring'), fmt)?.every_months).toBe(months)
  for (const bad of [-1, 1.5, MAX_MONTHS + 1, '', 'two']) expect(S.recordFromRow('Recurring', withCol(recRow, 'every_months', bad, 'Recurring'), fmt)).toBeNull()
  expect(S.recordFromRow('Recurring', withCol(recRow, 'every_months', '3', 'Recurring'), fmt).every_months).toBe(3)
  expect(S.recordFromRow('Recurring', withCol(recRow, 'due_day', 32, 'Recurring'), fmt)).toBeNull()
  expect(S.recordFromRow('Recurring', withCol(recRow, 'due_day', 1.5, 'Recurring'), fmt)).toBeNull()
  expect(S.recordFromRow('Recurring', withCol(recRow, 'active', 'maybe', 'Recurring'), fmt)).toBeNull()
  expect(S.recordFromRow('Recurring', withCol(recRow, 'active', '', 'Recurring'), fmt)).toBeNull()
  expect(S.recordFromRow('Recurring', withCol(recRow, 'active', 'FALSE', 'Recurring'), fmt).active).toBe(false)
  expect(S.recordFromRow('Savings', withCol(placeRow, 'archived', '', 'Savings'), fmt).archived).toBe(false)
  expect(S.recordFromRow('Moves', withCol(moveRow, 'type', 'gift', 'Moves'), fmt)).toBeNull()
  expect(S.recordFromRow('Savings', withCol(placeRow, 'name', '', 'Savings'), fmt)).toBeNull()
})

test('debts round-trip, with and without a due date', () => {
  const debt = { id: 'd1', date: '2026-12-29', person: 'Ali', type: 'lent', amount: 20000, currency: 'IQD', fx_rate: 1, amount_iqd: 20000,
    due: '2027-01-10', paid_from: 'everyday', let_go: false, note: 'taxi', created_at: ts, updated_at: ts }
  const row = S.rowFromRecord('Debts', debt)
  const read = (col: string, value: unknown) => S.recordFromRow('Debts', withCol(row, col, value, 'Debts'), fmt)
  expect(S.recordFromRow('Debts', row, fmt)).toEqual(debt)
  expect(read('due', new Date(2027, 0, 10))).toEqual(debt) // how the Sheet hands a date cell back

  const open = { ...debt, type: 'got_back', due: null, paid_from: '', let_go: true }
  const openRow = S.rowFromRecord('Debts', open)
  expect(openRow[S.HEADERS.Debts.indexOf('due')]).toBe('')
  expect(S.recordFromRow('Debts', openRow, fmt)).toEqual(open)
  expect(read('due', '  ').due).toBeNull()

  for (const type of DEBT_TYPES) expect(read('type', type).type).toBe(type)
  // Empty means no money moved here, not everyday as on a receipt.
  expect(read('paid_from', '').paid_from).toBe('')
  expect(read('paid_from', ' s1 ').paid_from).toBe('s1')
  expect(read('let_go', 'TRUE').let_go).toBe(true)
  expect(read('let_go', '').let_go).toBe(false)
  for (const [col, bad] of [['due', 'next week'], ['due', '10/01/2027'], ['type', 'to_savings'], ['type', ''], ['person', ' '],
    ['let_go', 'maybe'], ['amount', ''], ['date', '']] as const)
    expect(read(col, bad)).toBeNull()
  expect(S.recordFromRow('Moves', withCol(moveRow, 'type', 'lent', 'Moves'), fmt)).toBeNull()
  expect(S.columnFormat('due')).toBe('yyyy-mm-dd')
  expect(S.columnFormat('let_go')).toBeNull()
  for (const h of ['person', 'paid_from']) expect(S.columnFormat(h)).toBe('@')
})

test('missingColumns adds new columns only at the end', () => {
  expect(S.missingColumns(['id', 'date'], ['id', 'date', 'paid_from'])).toEqual(['paid_from'])
  expect(S.missingColumns(['id', 'date', 'paid_from'], ['id', 'date', 'paid_from'])).toEqual([])
  expect(() => S.missingColumns(['date', 'id'], ['id', 'date'], 'Receipts')).toThrow('Receipts')
})

test('missingColumns leaves the owner\'s extra columns after the app\'s alone', () => {
  const wanted = S.HEADERS.Receipts
  expect(S.missingColumns([...wanted, 'my notes'], wanted, 'Receipts')).toEqual([])
  expect(S.missingColumns([...wanted, 'my notes', ''], wanted, 'Receipts')).toEqual([])
  expect(S.missingColumns([...wanted, '', ''], wanted, 'Receipts')).toEqual([])
  expect(S.missingColumns(['id', 'date', '', ''], ['id', 'date', 'paid_from'], 'Receipts')).toEqual(['paid_from'])
})

test('missingColumns names the expected column when the owner\'s column is in the way', () => {
  expect(() => S.missingColumns(['id', 'date', 'my notes'], ['id', 'date', 'paid_from'], 'Receipts'))
    .toThrow(/Receipts.*"paid_from".*right of/)
  expect(() => S.missingColumns(['id', 'my notes'], ['id', 'date', 'paid_from'], 'Receipts')).toThrow(/"date"/)
})

test('next_due is formatted as a date, booleans need no format', () => {
  expect(S.columnFormat('next_due')).toBe('yyyy-mm-dd')
  for (const h of ['varies', 'active', 'archived', 'every_months', 'due_day', 'amount', 'goal']) expect(S.columnFormat(h)).toBeNull()
  for (const h of ['id', 'created_at', 'name', 'pay_from']) expect(S.columnFormat(h)).toBe('@')
  expect(S.RECORD_TABS).toEqual(['Income', 'Savings', 'Moves', 'Recurring', 'Debts', 'Categories', 'Trips', 'Paydays'])
})

test('receiptImagePlan uploads a newly attached image even when the Sheet already has one', () => {
  expect(S.receiptImagePlan(null, 'https://drive/old', true)).toEqual({ url: null, upload: true })
  expect(S.receiptImagePlan(null, null, true)).toEqual({ url: null, upload: true })
  expect(S.receiptImagePlan(null, 'https://drive/old', false)).toEqual({ url: 'https://drive/old', upload: false })
  expect(S.receiptImagePlan('https://drive/new', 'https://drive/old', false)).toEqual({ url: 'https://drive/new', upload: false })
  expect(S.receiptImagePlan(null, null, false)).toEqual({ url: null, upload: false })
})

test('readRows names the rows it leaves out by their number in the Sheet, and of two with one id keeps the first', () => {
  const [A, B] = [row, withCol(row, 'id', 'b')]
  expect(S.readRows('Items', [A, [], withCol(B, 'unit', 'box'), withCol(A, 'line_total', 9), withCol(A, 'id', ''), B], fmt)).toEqual({
    records: [item, { ...item, id: 'b' }],
    unreadable: [
      { tab: 'Items', row: 4, id: 'b', column: 'unit' }, { tab: 'Items', row: 5, id: item.id, column: 'id', twice: true }, { tab: 'Items', row: 6, id: '', column: 'id' },
    ],
  })
  expect(S.readRows('Budgets', [['Food', 'much', ''], ['Food', 5, '']], fmt)).toEqual({
    records: [{ category: 'Food', monthly_limit_iqd: 5, updated_at: '' }], unreadable: [{ tab: 'Budgets', row: 2, id: 'Food', column: 'monthly_limit_iqd' }],
  })
})

test('a category is any text, so that one the app has added or a slip of the pen never costs a purchase', () => {
  for (const category of ['Education', 'سفر', 'Grocereis']) {
    expect(S.recordFromRow('Items', withCol(row, 'category', ` ${category} `), fmt)).toEqual({ ...item, category })
    expect(S.recordFromRow('Budgets', [category, 50000, ''], fmt)).toMatchObject({ category })
    expect(S.recordFromRow('Recurring', withCol(recRow, 'category', category, 'Recurring'), fmt)).toMatchObject({ category })
  }
  expect(S.columnFormat('category')).toBe('@')
})

test('a trip and a payday round-trip, and rows from before them have neither', () => {
  const trip = { id: 'Erbil', name: 'Erbil in spring', start: '2027-03-20', end: null, auto: true, created_at: ts, updated_at: ts }
  const payday = { id: 'd1', name: 'Office', kind: 'Salary', amount: 900000, currency: 'IQD', every_months: 1, due_day: 31, next_due: '2027-01-31', active: true, created_at: ts, updated_at: ts }
  expect(S.recordFromRow('Trips', S.rowFromRecord('Trips', trip), fmt)).toEqual(trip)
  expect(S.recordFromRow('Trips', ['Erbil', '', '2027-03-20'], fmt)).toMatchObject({ name: '', end: null, auto: false })
  expect(S.recordFromRow('Trips', ['Erbil', '', ''], fmt)).toBeNull()
  expect(S.recordFromRow('Paydays', S.rowFromRecord('Paydays', payday), fmt)).toEqual(payday)
  expect(S.recordFromRow('Income', S.rowFromRecord('Income', income).slice(0, 9), fmt)).toMatchObject({ kind: '', payday_id: null })
  for (const h of ['start', 'end']) expect(S.columnFormat(h)).toBe('yyyy-mm-dd')
  for (const h of ['trip', 'kind', 'payday_id']) expect(S.columnFormat(h)).toBe('@')
  expect(S.columnFormat('auto')).toBeNull()
})

test('a category of the list round-trips, and its look may be missing', () => {
  const school = { id: 'Education', name: 'School', color: '#0488a6', icon: 'school', position: 80, hidden: false, created_at: ts, updated_at: ts }
  expect(S.recordFromRow('Categories', S.rowFromRecord('Categories', school), fmt)).toEqual(school)
  expect(S.recordFromRow('Categories', ['Education'], fmt)).toEqual({ id: 'Education', name: '', color: '', icon: '', position: null, hidden: false, created_at: '', updated_at: '' })
  expect(S.recordFromRow('Categories', ['', 'School'], fmt)).toBeNull()
  for (const h of ['id', 'name', 'color', 'icon']) expect(S.columnFormat(h)).toBe('@')
})
