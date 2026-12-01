import { expect, test } from 'vitest'
import { monthlySummary } from '../../src/insights/summary'
import type { Income } from '../../src/domain/types'
import { item } from './fixtures'

const items = [
  item({ date: '2026-10-31', amount_iqd: 7000 }),
  item({ date: '2026-11-01', category: 'Groceries', amount_iqd: 3000 }),
  item({ date: '2026-11-30', category: 'Café', amount_iqd: 2000 }),
  item({ date: '2026-11-30', category: 'Café', item: 'Discount', line_total: -500, amount_iqd: -500 }),
  item({ date: '2026-12-01', amount_iqd: 9000 }),
]

test('monthlySummary counts only the month', () => {
  const s = monthlySummary(items, '2026-11')
  expect(s.total_iqd).toBe(4500); expect(s.byDay).toHaveLength(30)
  expect(s.byCategory[0]).toEqual({ category: 'Groceries', total_iqd: 3000 })
})

test('monthlySummary lists every day, lets discounts lower totals and skips empty categories', () => {
  const s = monthlySummary(items, '2026-11')
  expect(s.byCategory).toEqual([{ category: 'Groceries', total_iqd: 3000 }, { category: 'Café', total_iqd: 1500 }])
  expect(s.byDay[0]).toEqual({ date: '2026-11-01', total_iqd: 3000 })
  expect(s.byDay[1]).toEqual({ date: '2026-11-02', total_iqd: 0 })
  expect(s.byDay[29]).toEqual({ date: '2026-11-30', total_iqd: 1500 })
  expect(monthlySummary(items, '2026-02').byDay).toHaveLength(28)
  expect(monthlySummary([], '2026-11')).toMatchObject({ total_iqd: 0, byCategory: [] })
})

const inc = (date: string, amount_iqd: number, deleted = false) => ({ id: date, date, amount: amount_iqd, currency: 'IQD', fx_rate: 1, amount_iqd, note: '', created_at: '', updated_at: '', sync_status: 'synced', deleted }) as Income

test('monthlySummary counts money in for the month', () => {
  expect(monthlySummary(items, '2026-11', [inc('2026-11-03', 500000), inc('2026-10-31', 1), inc('2026-11-04', 9, true)]).in_iqd).toBe(500000)
  expect(monthlySummary(items, '2026-11').in_iqd).toBe(0)
})
