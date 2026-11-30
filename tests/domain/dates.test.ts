import { expect, test } from 'vitest'
import { localDate } from '../../src/domain/dates'

test('localDate gives the phone-local YYYY-MM-DD', () => {
  expect(localDate(new Date(2026, 10, 30, 23, 59))).toBe('2026-11-30')
  expect(localDate(new Date(2026, 0, 5, 0, 1))).toBe('2026-01-05')
})

test('dayLabel says Today and Yesterday, then a short date (with the year when it differs)', async () => {
  const { dayLabel } = await import('../../src/domain/dates')
  expect(dayLabel('2026-11-30', '2026-11-30')).toBe('Today')
  expect(dayLabel('2026-11-29', '2026-11-30')).toBe('Yesterday')
  expect(dayLabel('2026-11-24', '2026-11-30')).toBe('Tue 24 Nov')
  expect(dayLabel('2026-03-01', '2026-03-02')).toBe('Yesterday')
  expect(dayLabel('2025-12-31', '2026-11-30')).toBe('Wed 31 Dec 2025')
})

test('addMonths and monthLabel step and name months', async () => {
  const { addMonths, monthLabel } = await import('../../src/domain/dates')
  expect(addMonths('2026-11', 1)).toBe('2026-12')
  expect(addMonths('2026-12', 1)).toBe('2027-01')
  expect(addMonths('2026-01', -1)).toBe('2025-12')
  expect(monthLabel('2026-11')).toBe('Nov 2026')
})
