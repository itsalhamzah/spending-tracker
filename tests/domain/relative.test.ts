import { expect, test } from 'vitest'
import { dayInWords, timeAgo } from '../../src/domain/relative'

test('timeAgo words how long ago', () => {
  const now = new Date('2026-12-08T12:00:00Z')
  expect(timeAgo('2026-12-08T11:59:40Z', now)).toBe('just now')
  expect(timeAgo('2026-12-08T11:55:00Z', now)).toBe('5 min ago')
  expect(timeAgo('2026-12-08T09:00:00Z', now)).toBe('3 h ago')
  expect(timeAgo('2026-12-07T09:00:00Z', now)).toBe('1 day ago')
  expect(timeAgo('2026-12-05T09:00:00Z', now)).toBe('3 days ago')
})

test('dayInWords puts a day in a sentence', () => {
  expect(dayInWords('2026-12-30', '2026-12-30')).toBe('today')
  expect(dayInWords('2026-12-29', '2026-12-30')).toBe('yesterday')
  expect(dayInWords('2026-12-28', '2026-12-30')).toBe('Mon 28 Dec')
  expect(dayInWords('2025-12-31', '2026-12-30')).toBe('Wed 31 Dec 2025')
})
