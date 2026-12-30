import { expect, test } from 'vitest'
import type { Income } from '../../src/domain/types'
import { moneyByMonth, monthsOf, yearMoney } from '../../src/insights/year'
import { incomeByKind, sameKind } from '../../src/money/income-kinds'

let n = 0
const got = (date: string, amount_iqd: number, kind?: string, over: Partial<Income> = {}): Income => ({
  id: `i${n++}`, date, amount: amount_iqd, currency: 'IQD', fx_rate: 1, amount_iqd, note: '', ...(kind !== undefined && { kind }),
  created_at: `${date}T09:00:00.000Z`, updated_at: `${date}T09:00:00.000Z`, sync_status: 'synced', deleted: false, ...over,
})
const YEAR = monthsOf(2026)

test('what came in is summed by kind, the most first, and what was not said last', () => {
  const income = [got('2026-01-01', 900), got('2026-02-01', 500, 'Salary'), got('2026-03-01', 500, 'Salary'), got('2026-03-02', 40, 'Gift'), got('2026-03-03', 60, 'Side work')]
  expect(incomeByKind(income, YEAR)).toEqual([
    { kind: 'Salary', total_iqd: 1000 }, { kind: 'Side work', total_iqd: 60 }, { kind: 'Gift', total_iqd: 40 }, { kind: null, total_iqd: 900 },
  ])
})

test('the lines always add up to the money in of the year view', () => {
  const income = [
    got('2025-12-31', 7, 'Salary'), got('2026-01-01', 100, 'Salary'), got('2026-12-31', 20, ' salary '), got('2026-06-01', 3, ''), got('2026-06-02', 5, '  '),
    got('2026-06-03', 11, 'منحة'), got('2026-06-04', 13, 'Scholarship'), got('2027-01-01', 9, 'Gift'), got('2026-07-01', 1000, 'Gift', { deleted: true }),
    got('2026-08-01', 1_500_000, 'Side work', { amount: 1000, currency: 'USD', fx_rate: 1500 }), // dollars at their stored dinars
  ]
  const lines = incomeByKind(income, YEAR)
  expect(lines.reduce((sum, l) => sum + l.total_iqd, 0)).toBe(yearMoney(moneyByMonth([], income, []), 2026).in_iqd)
  expect(lines.map((l) => l.kind)).toEqual(['Side work', 'Salary', 'Scholarship', 'منحة', null])
  expect(lines.at(-1)!.total_iqd).toBe(8)
})

test('a word that is not ours keeps its own spelling, the newest one, and is one line in capitals or not', () => {
  expect(incomeByKind([got('2026-05-01', 10, 'Scholarship'), got('2026-04-01', 10, 'scholarship')], YEAR)).toEqual([{ kind: 'Scholarship', total_iqd: 20 }])
  expect(incomeByKind([got('2026-05-01', 10, 'SIDE WORK')], YEAR)).toEqual([{ kind: 'Side work', total_iqd: 10 }])
  expect(incomeByKind([got('2026-05-01', 10, 'constructor'), got('2026-05-01', 10, '__proto__')], YEAR)).toHaveLength(2)
  expect(incomeByKind([got('2026-05-01', 10, '\u064B')], YEAR)).toEqual([{ kind: '\u064B', total_iqd: 10 }]) // a lone vowel mark is still not "not said"
})

test('nothing came in, or it came to nothing: no lines', () => {
  expect(incomeByKind([], YEAR)).toEqual([])
  expect(incomeByKind([got('2025-05-01', 10, 'Gift')], YEAR)).toEqual([])
  expect(incomeByKind([got('2026-05-01', 0, 'Gift')], YEAR)).toEqual([])
})

test('kinds are the same whatever their capitals and spaces', () => {
  expect(sameKind(' salary', 'Salary')).toBe(true)
  expect(sameKind('Salary', 'Gift')).toBe(false)
})
