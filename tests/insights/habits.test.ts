import { expect, test } from 'vitest'
import { parseEntryText } from '../../src/entry/parseText'
import { categoryChange, comparedWith, entryText, lastPrices, monthPace, priceChange, priceMoves, usualItems } from '../../src/insights/habits'
import { item } from './fixtures'

const today = '2026-12-08'

test('usualItems offers items bought at least twice lately, most often first, at their latest price', () => {
  const items = [
    item({ item: 'Bread', date: '2026-12-01', line_total: 1000, unit_price: 1000 }),
    item({ item: 'bread', date: '2026-12-07', line_total: 1500, unit_price: 1500, updated_at: '2026-12-07T10:00:00.000Z' }),
    item({ item: 'Bread', date: '2026-11-20' }),
    item({ item: 'Taxi', category: 'Transport', date: '2026-12-02', line_total: 5000 }),
    item({ item: 'Taxi', category: 'Transport', date: '2026-12-03', line_total: 5000 }),
    item({ item: 'Tomato', quantity: 2, unit: 'kg', line_total: 3000, date: '2026-12-05' }),
    item({ item: 'Tomato', quantity: 2, unit: 'kg', line_total: 3000, date: '2026-12-06' }),
    item({ item: 'Phone', date: '2026-12-04' }), // once only
    item({ item: 'Rice', date: '2026-08-01' }), item({ item: 'Rice', date: '2026-08-02' }), // too long ago
  ]
  const usual = usualItems(items, today)
  expect(usual.map((u) => u.item)).toEqual(['bread', 'Tomato', 'Taxi'])
  expect(usual[0]).toMatchObject({ text: 'bread 1500', count: 3 })
  expect(usual[1].text).toBe('2 kg Tomato 3000')
})

test('usualItems leaves out recurring payments', () => {
  const items = [item({ item: 'Internet', receipt_id: 'pay' }), item({ item: 'Internet', receipt_id: 'pay', date: '2026-11-16' })]
  expect(usualItems(items, today, 6, new Set(['pay']))).toEqual([])
})

test('the shortcut text reads back as the same purchase', () => {
  const text = entryText({ item: 'Tomato', quantity: 2, unit: 'kg', line_total: 3000, currency: 'IQD' })
  const { draft, problems } = parseEntryText(text, { today, categoryFor: () => 'Groceries' })
  expect(problems).toEqual([])
  expect(draft.items[0]).toMatchObject({ item: 'Tomato', quantity: 2, unit: 'kg', line_total: 3000 })
  const usd = parseEntryText(entryText({ item: 'Shirt', quantity: 1, unit: 'pc', line_total: 12.5, currency: 'USD' }), { today, categoryFor: () => 'Shopping' })
  expect(usd.draft.currency).toBe('USD')
  expect(usd.draft.items[0]).toMatchObject({ item: 'Shirt', line_total: 12.5 })
})

test('priceChange compares with the last price paid for the same unit', () => {
  const last = lastPrices([item({ item: 'Tomato', unit: 'kg', unit_price: 1000, date: '2026-11-01' }), item({ item: 'Tomato', unit: 'kg', unit_price: 1250, date: '2026-12-01' })])
    .get('tomato')
  expect(last?.unit_price).toBe(1250)
  expect(priceChange({ unit_price: 1500, unit: 'kg', currency: 'IQD' }, last)).toBe(20)
  expect(priceChange({ unit_price: 1260, unit: 'kg', currency: 'IQD' }, last)).toBeNull() // within 5%
  expect(priceChange({ unit_price: 1500, unit: 'pc', currency: 'IQD' }, last)).toBeNull()
})

test('lastPrices takes the newest price above 0, whatever the order of the rows', () => {
  const rows = [
    item({ item: 'Tea', unit_price: 300, date: '2026-12-02', updated_at: '2026-12-02T09:00:00.000Z' }),
    item({ item: 'tea ', unit_price: 500, date: '2026-12-02', updated_at: '2026-12-02T18:00:00.000Z' }),
    item({ item: 'Tea', unit_price: 100, date: '2026-11-01', updated_at: '2026-12-05T10:00:00.000Z' }), // an old receipt edited later
    item({ item: 'Tea', unit_price: 0, date: '2026-12-03' }),
  ]
  for (const order of [rows, [...rows].reverse()]) expect(lastPrices(order).get('tea')?.unit_price).toBe(500)
})

test('priceMoves lists prices that moved 10% or more since before the month', () => {
  const items = [
    item({ item: 'Tomato', unit: 'kg', unit_price: 1000, date: '2026-11-10' }),
    item({ item: 'Tomato', unit: 'kg', unit_price: 1500, date: '2026-12-03' }),
    item({ item: 'Bread', unit_price: 1000, date: '2026-11-10' }),
    item({ item: 'Bread', unit_price: 1050, date: '2026-12-03' }),
    item({ item: 'Eggs', unit: 'pack', unit_price: 6000, date: '2026-10-10' }),
    item({ item: 'Eggs', unit: 'pack', unit_price: 5000, date: '2026-12-02' }),
  ]
  expect(priceMoves(items, '2026-12')).toEqual([
    { item: 'Tomato', unit: 'kg', before: 1000, now: 1500, pct: 50 },
    { item: 'Eggs', unit: 'pack', before: 6000, now: 5000, pct: -17 },
  ])
})

test('priceMoves puts the newest first among equal changes, and keeps to the limit', () => {
  const items = ['A', 'B', 'C'].flatMap((name, n) => [
    item({ item: name, unit_price: 1000, date: '2026-11-10' }),
    item({ item: name, unit_price: 9000, date: '2026-12-01' }), // not its latest price
    item({ item: name, unit_price: 1200, date: `2026-12-0${n + 2}` }),
  ])
  expect(priceMoves(items, '2026-12', 2).map((m) => [m.item, m.pct])).toEqual([['C', 20], ['B', 20]])
})

test('monthPace compares with the same day last month and skips payments', () => {
  const items = [
    item({ date: '2026-12-02', amount_iqd: 10_000 }),
    item({ date: '2026-12-08', amount_iqd: 5_000 }),
    item({ date: '2026-12-01', amount_iqd: 50_000, receipt_id: 'rent' }),
    item({ date: '2026-11-05', amount_iqd: 20_000 }),
    item({ date: '2026-11-20', amount_iqd: 30_000 }),
  ]
  const pace = monthPace(items, today, new Set(['rent']))
  expect(pace).toMatchObject({ spent: 15_000, lastSameDay: 20_000, day: 8 })
  expect(pace.thisMonth).toHaveLength(8)
  expect(pace.lastMonth).toHaveLength(30)
  expect(pace.lastMonth[29]).toBe(50_000)
})

test('categoryChange is this month minus last month', () => {
  const items = [
    item({ category: 'Food', date: '2026-12-02', amount_iqd: 30_000 }),
    item({ category: 'Food', date: '2026-11-02', amount_iqd: 10_000 }),
    item({ category: 'Café', date: '2026-11-02', amount_iqd: 4_000 }),
  ]
  const change = categoryChange(items, '2026-12')
  expect(change.get('Food')).toBe(20_000)
  expect(change.get('Café')).toBe(-4_000)
})

test('in the current month, categoryChange compares the same days of both months', () => {
  const items = [
    item({ category: 'Groceries', date: '2026-12-08', amount_iqd: 30_000 }),
    item({ category: 'Groceries', date: '2026-11-08', amount_iqd: 10_000 }),
    item({ category: 'Groceries', date: '2026-11-09', amount_iqd: 90_000 }), // later than day 8: not compared yet
  ]
  expect(categoryChange(items, '2026-12', '2026-12-08').get('Groceries')).toBe(20_000)
  // Once December is over, whole months are compared.
  expect(categoryChange(items, '2026-12', '2027-01-02').get('Groceries')).toBe(-70_000)
})

test('categoryChange compares with all of a shorter last month once this month has gone further', () => {
  const items = [
    item({ category: 'Food', date: '2027-03-30', amount_iqd: 5_000 }),
    item({ category: 'Food', date: '2027-02-28', amount_iqd: 2_000 }),
  ]
  expect(categoryChange(items, '2027-03', '2027-03-30').get('Food')).toBe(3_000)
})

test('comparedWith names the days a month is compared with', () => {
  expect(comparedWith('2026-12', '2026-12-18')).toBe('1–18 Nov')
  expect(comparedWith('2026-12', '2026-12-01')).toBe('1 Nov')
  expect(comparedWith('2027-03', '2027-03-30')).toBe('1–28 Feb')
  expect(comparedWith('2026-11', '2026-12-18')).toBe('Oct 2026')
})
