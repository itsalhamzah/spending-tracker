import { expect, test } from 'vitest'
import type { Income, Move } from '../../src/domain/types'
import { unexplainedIn } from '../../src/insights/unexplained'
import { countDue } from '../../src/money/count'

let n = 0
const row = () => ({ id: `r${++n}`, created_at: `2026-01-01T00:00:${String(n).padStart(2, '0')}.000Z`, currency: 'IQD', fx_rate: 1, note: '', deleted: false })
/** Entries in the order they were made: each is later than the one before. */
const move = (type: Move['type'], savings_id: string | null, amount_iqd: number, date = '2026-12-10', over: Partial<Move> = {}) =>
  ({ ...row(), type, savings_id, amount: amount_iqd, amount_iqd, date, ...over }) as Move
const income = (date = '2026-12-01') => ({ ...row(), amount: 9, amount_iqd: 9, date }) as Income
const DEC = '2026-12'

test('the first balance says what he had; the updates after it are unexplained', () => {
  const start = move('update', null, 300_000)
  expect(unexplainedIn(DEC, [start], [])).toBe(0)
  expect(unexplainedIn(DEC, [start, move('update', null, -45_000), move('update', null, 5000), move('update', null, -9, '2026-11-30')], [])).toBe(-40_000)
  expect(unexplainedIn('2026-11', [start, move('update', null, -9, '2026-11-30')], [])).toBe(-9)
})

test('with money received or taken out of savings before it, the first update is a correction already', () => {
  const first = income()
  expect(unexplainedIn(DEC, [move('update', null, -20_000)], [first])).toBe(-20_000)
  const out = move('from_savings', 'bank', 50_000)
  expect(unexplainedIn(DEC, [out, move('update', null, -20_000)], [])).toBe(-20_000)
  expect(unexplainedIn(DEC, [move('update', null, 300_000)], [income()])).toBe(0) // the income came after
  expect(unexplainedIn(DEC, [move('update', null, 300_000)], [{ ...first, deleted: true }])).toBe(0)
})

test('each savings place has a start of its own', () => {
  const moves = [
    move('update', 'bank', 1_000_000, '2026-12-01', { note: 'Starting balance' }), move('update', 'bank', -3000),
    move('update', 'safe', 700_000), // made without a starting balance
    move('to_savings', 'qi', 100_000), move('update', 'qi', -1500),
  ]
  expect(unexplainedIn(DEC, moves, [])).toBe(-4500)
  expect(unexplainedIn(DEC, [...moves].reverse(), [])).toBe(-4500)
})

test('counting is due 30 days after the last time, however it is known', () => {
  const start = move('update', null, 5, '2026-12-01')
  expect(countDue([start], [], null, '2026-12-30')).toBeNull()
  expect(countDue([start], [], null, '2026-12-31')).toEqual({ days: 30 })
  expect(countDue([start], [], '2026-12-15', '2026-12-31')).toBeNull()
  expect(countDue([start], [], '2026-11-15', '2026-12-31')).toEqual({ days: 30 })
  expect(countDue([], [income('2026-12-01')], null, '2026-12-31')).toEqual({ days: null })
  expect(countDue([], [income('2026-12-02')], null, '2026-12-31')).toBeNull()
  expect(countDue([], [], null, '2026-12-31')).toBeNull()
  // A place's own update isn't a count of everyday money.
  expect(countDue([start, move('update', 'bank', 5, '2026-12-30')], [], null, '2026-12-31')).toEqual({ days: 30 })
})
