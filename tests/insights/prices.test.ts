import { expect, test } from 'vitest'
import { priceHistory, purchasesOf } from '../../src/insights/prices'
import { item } from './fixtures'

test('priceHistory normalizes units and finds the cheapest store', () => {
  const items = [
    item({ item: 'Tomato', quantity: 1, unit: 'kg', amount_iqd: 1500, line_total: 1500, store: 'A', date: '2026-11-24' }),
    item({ item: 'tomato ', quantity: 500, unit: 'g', amount_iqd: 1000, line_total: 1000, store: 'B', date: '2026-10-01' }),
    item({ item: 'Tomato', quantity: 1, unit: 'kg', amount_iqd: 900, line_total: 900, store: 'C', date: '2026-04-01' }),
    item({ item: 'Tomato', quantity: 1, unit: 'kg', amount_iqd: -200, line_total: -200, store: 'A', date: '2026-11-24' }),
  ]
  const h = priceHistory(items, 'TOMATO', '2026-11-30')
  expect(h.unit).toBe('kg'); expect(h.count).toBe(3)
  expect(h.last).toEqual({ date: '2026-11-24', store: 'A', price: 1500 })
  expect(h.cheapest).toEqual({ store: 'A', price: 1500 })
  expect(h.points).toEqual([
    { date: '2026-04-01', store: 'C', price: 900, unit: 'kg' },
    { date: '2026-10-01', store: 'B', price: 2000, unit: 'kg' },
    { date: '2026-11-24', store: 'A', price: 1500, unit: 'kg' },
  ])
})

test('priceHistory keeps the most common unit', () => {
  const items = [
    item({ item: 'Milk', unit: 'kg', quantity: 1, amount_iqd: 1000, date: '2026-11-01' }),
    item({ item: 'Milk', unit: 'g', quantity: 1000, amount_iqd: 1200, date: '2026-11-02' }),
    item({ item: 'Milk', unit: 'pc', quantity: 1, amount_iqd: 800, date: '2026-11-03' }),
  ]
  const h = priceHistory(items, 'milk', '2026-11-30')
  expect(h.unit).toBe('kg'); expect(h.count).toBe(2)
  expect(h.last).toEqual({ date: '2026-11-02', store: 'Corner Shop', price: 1200 })
})

test('priceHistory: ties go to the most recent purchase, ml is priced per litre, zero quantities are ignored', () => {
  const items = [
    item({ item: 'Oil', unit: 'ml', quantity: 500, amount_iqd: 1500, store: 'Old', date: '2026-09-01' }),
    item({ item: 'Oil', unit: 'l', quantity: 1, amount_iqd: 3000, store: 'New', date: '2026-11-01' }),
    item({ item: 'Oil', unit: 'l', quantity: 0, amount_iqd: 0, store: 'Zero', date: '2026-11-02' }),
  ]
  const h = priceHistory(items, 'Oil', '2026-11-30')
  expect(h.unit).toBe('l'); expect(h.count).toBe(2)
  expect(h.cheapest).toEqual({ store: 'New', price: 3000 })
})

test('purchasesOf finds a name in any capitals, and orders by name before id', () => {
  const items = ['tea', 'Tea', 'Tea ', 'Teapot', 'TEA', 'tea', 'CAFÉ'].map((name, i) => item({ item: name, id: `${i}` }))
  expect(purchasesOf('tEa', items).map((i) => i.id)).toEqual(['4', '1', '0', '5'])
  expect(purchasesOf('café', items).map((i) => i.id)).toEqual(['6'])
  expect(purchasesOf('Coffee', items)).toEqual([])
})

test('priceHistory with nothing to show', () => {
  expect(priceHistory([], 'Tea', '2026-11-30')).toEqual({ points: [], unit: null, last: null, cheapest: null, count: 0 })
  const old = [item({ item: 'Tea', date: '2025-01-01' })]
  expect(priceHistory(old, 'Tea', '2026-11-30')).toMatchObject({ count: 1, cheapest: null })
})
