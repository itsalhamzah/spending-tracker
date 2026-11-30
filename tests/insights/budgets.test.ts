import { expect, test } from 'vitest'
import type { Budget } from '../../src/domain/types'
import { budgetAlert, budgetStatus, monthBudgets } from '../../src/insights/budgets'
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
    { category: 'Groceries', spent_iqd: 85_000, limit_iqd: 100_000, ratio: 0.85, level: 'warn' },
    { category: 'Transport', spent_iqd: 0, limit_iqd: 20_000, ratio: 0, level: 'ok' },
    { category: 'Café', spent_iqd: 5_600, limit_iqd: 5_000, ratio: 1.12, level: 'over' },
  ])
})

test('budgetAlert words the warning and the overspend, and says nothing when fine', () => {
  expect(budgetAlert({ category: 'Groceries', spent_iqd: 85_000, limit_iqd: 100_000, ratio: 0.85, level: 'warn' }))
    .toBe('Groceries: 85% of budget used')
  expect(budgetAlert({ category: 'Café', spent_iqd: 5_600, limit_iqd: 5_000, ratio: 1.12, level: 'over' }))
    .toBe('Café: over budget (112%)')
  expect(budgetAlert({ category: 'Food', spent_iqd: 99_600, limit_iqd: 100_000, ratio: 0.996, level: 'warn' }))
    .toBe('Food: 99% of budget used')
  expect(budgetAlert({ category: 'Food', spent_iqd: 1, limit_iqd: 100_000, ratio: 0.00001, level: 'ok' })).toBeNull()
})
