import { expect, test } from 'vitest'
import { lastDayAdded, quietDays } from '../../src/entry/quiet'

const entry = (created_at: string, date = '2026-12-01', deleted = false) => ({ created_at, date, deleted })
const local = (day: string, time = '12:00:00') => new Date(`${day}T${time}`).toISOString()
const TODAY = '2026-12-30'

test('the newest day is the one something was added on, not the one it was for', () => {
  expect(lastDayAdded([], TODAY)).toBeNull()
  expect(lastDayAdded([entry(local('2026-12-20')), entry(local('2026-12-26'), '2026-12-02'), entry(local('2026-12-24'), '2026-12-24')], TODAY)).toBe('2026-12-26')
})

test('the day is the phone\'s own, on both sides of midnight', () => {
  expect(lastDayAdded([entry(local('2026-12-26', '23:59:59'))], TODAY)).toBe('2026-12-26')
  expect(lastDayAdded([entry(local('2026-12-27', '00:00:00'))], TODAY)).toBe('2026-12-27')
})

test('what was deleted does not count', () => {
  expect(lastDayAdded([entry(local('2026-12-26'), '2026-12-26', true)], TODAY)).toBeNull()
  expect(lastDayAdded([entry(local('2026-12-26'), '2026-12-26', true), entry(local('2026-12-20'))], TODAY)).toBe('2026-12-20')
})

test('without a created_at that can be right an entry counts by its date', () => {
  for (const at of ['', 'yesterday', local('2062-01-01')]) expect(lastDayAdded([entry(at, '2026-12-26')], TODAY)).toBe('2026-12-26')
  expect(lastDayAdded([entry(local('2062-01-01'), '2062-01-01'), entry(local('2026-12-20'))], TODAY)).toBe('2026-12-20')
  expect(lastDayAdded([entry('', '')], TODAY)).toBeNull()
})

test('it is quiet from the third day on, and never before the first entry', () => {
  expect(quietDays(null, undefined, TODAY)).toBeNull()
  expect(quietDays(null, '2026-12-01', TODAY)).toBeNull()
  for (const last of [TODAY, '2026-12-29', '2026-12-28']) expect(quietDays(last, undefined, TODAY)).toBeNull()
  expect(quietDays('2026-12-27', undefined, TODAY)).toEqual({ since: '2026-12-27', days: ['2026-12-30', '2026-12-29', '2026-12-28'] })
})

test('at most the last seven days are offered', () => {
  expect(quietDays('2026-12-23', undefined, TODAY)!.days).toEqual(['2026-12-30', '2026-12-29', '2026-12-28', '2026-12-27', '2026-12-26', '2026-12-25', '2026-12-24'])
  const year = quietDays('2025-12-23', undefined, TODAY)!
  expect([year.since, year.days.length, year.days.at(-1)]).toEqual(['2025-12-23', 7, '2026-12-24'])
  expect(quietDays('2026-12-30', undefined, '2027-01-02')!.days).toEqual(['2027-01-02', '2027-01-01', '2026-12-31'])
})

test('days said to be right count as if something was added on the last of them', () => {
  expect(quietDays('2026-12-01', '2026-12-28', TODAY)).toBeNull()
  expect(quietDays('2026-12-01', '2026-12-27', TODAY)!.since).toBe('2026-12-27')
  expect(quietDays('2026-12-27', '2026-12-01', TODAY)!.since).toBe('2026-12-27')
  expect(quietDays('2026-12-01', '2026-12-31', TODAY)).toBeNull() // said further east
  expect(quietDays('2026-12-01', '2062-12-30', TODAY)!.since).toBe('2026-12-01') // said by a clock that was wrong
})
