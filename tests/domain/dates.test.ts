import { expect, test } from 'vitest'
import { localDate } from '../../src/domain/dates'

test('localDate gives the phone-local YYYY-MM-DD', () => {
  expect(localDate(new Date(2026, 10, 30, 23, 59))).toBe('2026-11-30')
  expect(localDate(new Date(2026, 0, 5, 0, 1))).toBe('2026-01-05')
})
