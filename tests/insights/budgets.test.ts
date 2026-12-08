import { expect, test } from 'vitest'
import type { Budget } from '../../src/domain/types'
import { budgetAlert, budgetStatus, type MonthBudget, monthBudgets, monthProgress, perDayLeft } from '../../src/insights/budgets'
import { item } from './fixtures'

test('budgetStatus thresholds', () => {
  expect(budgetStatus(79_999, 100_000).level).toBe('ok')
  expect(budgetStatus(80_000, 100_000).level).toBe('warn')
  expect(budgetStatus(100_000, 100_000).level).toBe('over')
  expect(budgetStatus(85_000, 100_000).ratio).toBe(0.85)
  expect(budgetStatus(5_000, 0)).toEqual({ ratio: 0, level: 'ok' })
})

const budget = (category: Budget['category'], monthly_limit_iqd: number): Budget =>
  ({ category, monthly_limit_iqd, updated_at: '2026-11-01T00:00:00.000Z', sync_status: 'synced' })

test('monthBudgets skips categories without a limit', () => {
  const items = [
    item({ date: '2026-11-03', category: 'Groceries', amount_iqd: 90_000 }),
    item({ date: '2026-11-04', category: 'Groceries', amount_iqd: -5_000 }),
    item({ date: '2026-10-31', category: 'Groceries', amount_iqd: 50_000 }),
    item({ date: '2026-11-05', category: 'Café', amount_iqd: 5_600 }),
    item({ date: '2026-11-06', category: 'Food', amount_iqd: 7_000 }),
  ]
  const budgets = [budget('Café', 5_000), budget('Food', 0), budget('Groceries', 100_000), budget('Transport', 20_000)]
  expect(monthBudgets(items, budgets, '2026-11')).toEqual([
    { category: 'Groceries', spent_iqd: 85_000, limit_iqd: 100_000, ratio: 0.85, level: 'warn', day_share: 1, days_left: 0 },
    { category: 'Transport', spent_iqd: 0, limit_iqd: 20_000, ratio: 0, level: 'ok', day_share: 1, days_left: 0 },
    { category: 'Café', spent_iqd: 5_600, limit_iqd: 5_000, ratio: 1.12, level: 'over', day_share: 1, days_left: 0 },
  ])
})

const mb = (b: Omit<MonthBudget, 'day_share' | 'days_left'>): MonthBudget => ({ day_share: 1, days_left: 0, ...b })

test('budgetAlert words the warning and the overspend, and says nothing when fine', () => {
  expect(budgetAlert(mb({ category: 'Groceries', spent_iqd: 85_000, limit_iqd: 100_000, ratio: 0.85, level: 'warn' })))
    .toBe('Groceries: 85% of budget used')
  expect(budgetAlert(mb({ category: 'Café', spent_iqd: 5_600, limit_iqd: 5_000, ratio: 1.12, level: 'over' })))
    .toBe('Café: over budget (112%)')
  expect(budgetAlert(mb({ category: 'Food', spent_iqd: 99_600, limit_iqd: 100_000, ratio: 0.996, level: 'warn' })))
    .toBe('Food: 99% of budget used')
  expect(budgetAlert(mb({ category: 'Food', spent_iqd: 1, limit_iqd: 100_000, ratio: 0.00001, level: 'ok' }))).toBeNull()
})

test('budgetStatus compares spending with how much of the month has passed', () => {
  // Day 10 of 30: a third of the month.
  expect(budgetStatus(30_000, 100_000, 1 / 3).level).toBe('ok')
  expect(budgetStatus(38_000, 100_000, 1 / 3).level).toBe('ahead') // ahead, but by less than 20%
  expect(budgetStatus(45_000, 100_000, 1 / 3).level).toBe('warn') // more than 20% ahead
  expect(budgetStatus(15_000, 100_000, 1 / 30).level).toBe('ahead') // one purchase on day 1 is not yet a warning
  expect(budgetStatus(0, 100_000, 0).level).toBe('ok')
})

test('no pace warning in the first 3 days of the month unless half the limit is used', () => {
  const level = (spent: number, today: string) =>
    monthBudgets([item({ date: today, category: 'Food', amount_iqd: spent })], [budget('Food', 100_000)], '2026-11', today)[0].level
  expect(level(30_000, '2026-11-01')).toBe('ahead') // a start-of-month stock-up
  expect(level(30_000, '2026-11-03')).toBe('ahead')
  expect(level(50_000, '2026-11-03')).toBe('warn') // half the limit in 3 days is worth a warning
  expect(level(30_000, '2026-11-04')).toBe('warn') // from day 4 the pace rule applies
  expect(level(100_000, '2026-11-01')).toBe('over') // going over always warns
  expect(level(80_000, '2026-11-01')).toBe('warn')
})

test('monthProgress counts days passed and left, today included', () => {
  expect(monthProgress('2026-11', '2026-11-10')).toEqual({ day_share: 10 / 30, days_left: 21, day: 10, days: 30 })
  expect(monthProgress('2026-10', '2026-11-10')).toMatchObject({ day_share: 1, days_left: 0 })
  expect(monthProgress('2026-12', '2026-11-10')).toMatchObject({ day_share: 0, days_left: 31 })
})

test('monthBudgets with today uses the pace', () => {
  const items = [item({ date: '2026-11-03', category: 'Food', amount_iqd: 50_000 })]
  const [food] = monthBudgets(items, [budget('Food', 100_000)], '2026-11', '2026-11-10')
  expect(food).toMatchObject({ level: 'warn', days_left: 21 })
  expect(budgetAlert(food)).toBe('Food: 50% used, ahead of pace')
})

test('perDayLeft rounds down to 250 IQD, and is exact when that would be 0', () => {
  expect(perDayLeft({ spent_iqd: 40_000, limit_iqd: 150_000, days_left: 21 })).toBe(5_000) // 5,238
  expect(perDayLeft({ spent_iqd: 0, limit_iqd: 150_000, days_left: 21 })).toBe(7_000) // 7,142
  expect(perDayLeft({ spent_iqd: 98_600, limit_iqd: 100_000, days_left: 3 })).toBe(250) // 1,400 left: 466 a day, never "0"
  expect(perDayLeft({ spent_iqd: 99_500, limit_iqd: 100_000, days_left: 3 })).toBe(167) // under 250 a day: the exact figure
  expect(perDayLeft({ spent_iqd: 99_999, limit_iqd: 100_000, days_left: 3 })).toBe(1) // never 0 while money is left
  expect(perDayLeft({ spent_iqd: 150_000, limit_iqd: 150_000, days_left: 21 })).toBeNull()
  expect(perDayLeft({ spent_iqd: 0, limit_iqd: 150_000, days_left: 0 })).toBeNull()
})
