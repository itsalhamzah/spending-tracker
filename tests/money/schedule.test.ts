import { describe, expect, test } from 'vitest'
import { addMonthsKeepingDay, daysUntil, dueLabel, duesWithin, dueSoon, nextDueAfter, scheduleLabel } from '../../src/money/schedule'
import { EVERY_MONTHS, type Recurring } from '../../src/domain/types'

function rec(over: Partial<Recurring> = {}): Recurring {
  return {
    id: 'r1', name: 'Internet', category: 'Bills', amount: 25000, varies: false, currency: 'IQD',
    every_months: 1, due_day: 1, next_due: '2026-12-15', pay_from: 'everyday', active: true,
    created_at: '2026-01-01T00:00:00.000Z', updated_at: '2026-01-01T00:00:00.000Z',
    sync_status: 'pending', deleted: false, ...over,
  } as Recurring
}

describe('schedule', () => {
  test('addMonthsKeepingDay keeps the day and clamps to month end', () => {
    expect(addMonthsKeepingDay('2027-01-31', 1, 31)).toBe('2027-02-28')
    expect(addMonthsKeepingDay('2027-02-28', 1, 31)).toBe('2027-03-31')
    expect(addMonthsKeepingDay('2028-01-31', 1, 31)).toBe('2028-02-29')
    expect(addMonthsKeepingDay('2026-08-31', 6, 31)).toBe('2027-02-28')
    expect(addMonthsKeepingDay('2026-12-15', 1, 15)).toBe('2027-01-15')
    expect(addMonthsKeepingDay('2027-03-31', -1, 31)).toBe('2027-02-28')
  })

  test('every 2 months keeps the day over a short month', () => {
    const dates = ['2026-12-31']
    for (let i = 0; i < 3; i++) dates.push(nextDueAfter({ next_due: dates[i], every_months: 2, due_day: 31 })!)
    expect(dates).toEqual(['2026-12-31', '2027-02-28', '2027-04-30', '2027-06-30'])
    expect(nextDueAfter({ next_due: '2027-06-30', every_months: 2, due_day: 31 })).toBe('2027-08-31')
  })

  test('daysUntil counts whole days, negative when past', () => {
    expect(daysUntil('2026-12-03', '2026-12-01')).toBe(2)
    expect(daysUntil('2026-11-28', '2026-12-01')).toBe(-3)
    expect(daysUntil('2027-03-29', '2027-03-26')).toBe(3)
  })

  test('duesWithin counts the late ones and those of the next 30 days', () => {
    const dues = (next_due: string, every_months: number, today: string) => duesWithin({ next_due, every_months, due_day: Number(next_due.slice(8)) }, today)
    expect(dues('2026-09-01', 1, '2026-12-30')).toBe(5)
    expect(dues('2027-01-29', 1, '2026-12-30')).toBe(1)
    expect(dues('2027-01-30', 1, '2026-12-30')).toBe(0)
    expect(dues('2026-08-31', 1, '2026-12-30')).toBe(5) // the 30th of September counts, the 31st of January doesn't
    expect(dues('2026-12-30', 1, '2026-12-30')).toBe(1)
    expect(dues('2020-01-01', 0, '2026-12-30')).toBe(1) // once
    expect(dues('2024-12-15', 12, '2026-12-30')).toBe(3)
  })
  test('nextDueAfter and labels', () => {
    expect(nextDueAfter({ next_due: '2026-12-15', every_months: 3, due_day: 15 })).toBe('2027-03-15')
    expect(nextDueAfter({ next_due: '2026-12-15', every_months: 0, due_day: 15 })).toBeNull()
    expect([0, 1, 5, -1, -3].map(dueLabel)).toEqual(['today', 'tomorrow', 'in 5 days', '1 day late', '3 days late'])
    expect(EVERY_MONTHS.map(scheduleLabel)).toEqual(['Once', 'Monthly', 'Every 3 months', 'Every 6 months', 'Yearly'])
    expect([2, 5, 18].map(scheduleLabel)).toEqual(['Every 2 months', 'Every 5 months', 'Every 18 months'])
  })

  test('dueSoon lists overdue first and skips later, ended and deleted payments', () => {
    const list = [
      rec({ id: 'later', next_due: '2027-01-10' }),
      rec({ id: 'c', next_due: '2026-12-13' }),
      rec({ id: 'inactive', next_due: '2026-12-02', active: false }),
      rec({ id: 'deleted', next_due: '2026-12-02', deleted: true }),
      rec({ id: 'b', next_due: '2026-12-01' }),
      rec({ id: 'a', next_due: '2026-11-28' }),
    ]
    const out = dueSoon(list, '2026-12-01')
    expect(out.map((x) => x.days)).toEqual([-3, 0, 12])
    expect(out.map((x) => x.recurring.id)).toEqual(['a', 'b', 'c'])
  })
})
