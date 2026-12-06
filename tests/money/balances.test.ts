import { describe, expect, test } from 'vitest'
import { computeBalances, setAsideFor } from '../../src/money/balances'
import type { Income, Move, Receipt, Recurring, SavingsPlace } from '../../src/domain/types'

const T = '2026-01-01T00:00:00.000Z'

function rec(over: Partial<Recurring> = {}): Recurring {
  return {
    id: 'r1', name: 'Internet', category: 'Bills', amount: 25000, varies: false, currency: 'IQD',
    every_months: 1, due_day: 1, next_due: '2026-12-15', pay_from: 'everyday', active: true,
    created_at: T, updated_at: T, sync_status: 'pending', deleted: false, ...over,
  } as Recurring
}
function receipt(over: Partial<Receipt> = {}): Receipt {
  return {
    id: 'x', date: '2026-11-20', store: 'Shop', currency: 'IQD', fx_rate: 1, payment_method: 'cash',
    items_total: 0, receipt_total: null, source: 'manual', receipt_image: null, note: '',
    paid_from: 'everyday', recurring_id: null, created_at: T, updated_at: T,
    sync_status: 'pending', deleted: false, local_image: null, ...over,
  } as Receipt
}
function income(amount: number, over: Partial<Income> = {}): Income {
  return { id: 'i' + amount, date: '2026-11-01', amount, currency: 'IQD', fx_rate: 1, amount_iqd: amount, note: '', created_at: T, updated_at: T, sync_status: 'pending', deleted: false, ...over }
}
function move(type: Move['type'], savings_id: string | null, amount: number, over: Partial<Move> = {}): Move {
  return {
    id: `${type}-${savings_id}-${amount}`, date: '2026-11-01', type, savings_id, amount,
    currency: 'IQD', fx_rate: 1, amount_iqd: amount, note: '', created_at: T, updated_at: T,
    sync_status: 'pending', deleted: false, ...over,
  }
}
function place(id: string, currency: 'IQD' | 'USD', over: Partial<SavingsPlace> = {}): SavingsPlace {
  return { id, name: id, currency, goal: null, archived: false, created_at: T, updated_at: T, sync_status: 'pending', deleted: false, ...over }
}

describe('setAsideFor', () => {
  const today = '2026-12-01'
  test('rules', () => {
    expect(setAsideFor(rec({ amount: 25000, next_due: '2026-12-03', every_months: 1 }), today, null)).toBe(25000)
    expect(setAsideFor(rec({ amount: 25000, next_due: '2026-11-20', every_months: 1 }), today, null)).toBe(25000)
    expect(setAsideFor(rec({ amount: 1500000, next_due: '2027-03-01', every_months: 6, due_day: 1 }), today, null)).toBe(903974)
    expect(setAsideFor(rec({ amount: 600000, next_due: '2027-05-01', every_months: 0, created_at: '2026-11-01T08:00:00.000Z' }), today, null)).toBe(119205)
    expect(setAsideFor(rec({ amount: 10, currency: 'USD', next_due: '2026-12-06' }), today, 1310)).toBe(13100)
    expect(setAsideFor(rec({ amount: 10, currency: 'USD', next_due: '2026-12-06' }), today, null)).toBe(0)
    expect(setAsideFor(rec({ pay_from: 'sav1', next_due: '2026-12-03' }), today, null)).toBe(0)
    expect(setAsideFor(rec({ active: false, next_due: '2026-12-03' }), today, null)).toBe(0)
    expect(setAsideFor(rec({ deleted: true, next_due: '2026-12-03' }), today, null)).toBe(0)
  })
})

describe('computeBalances', () => {
  const base = () => ({
    receipts: [
      receipt({ id: 'r-e', items_total: 30000 }),
      receipt({ id: 'r-s1', items_total: 20000, paid_from: 'S1' }),
    ],
    income: [income(500000)],
    moves: [
      move('update', null, 100000),
      move('update', 'S1', 1000000),
      move('update', 'S2', 1000, { currency: 'USD', fx_rate: 1310, amount_iqd: 1310000 }),
      move('to_savings', 'S1', 200000),
      move('from_savings', 'S1', 50000),
    ],
    savings: [place('S1', 'IQD'), place('S2', 'USD')],
    recurring: [
      rec({ id: 'internet', amount: 25000, next_due: '2026-12-03' }),
      rec({ id: 'tuition', amount: 5000000, next_due: '2026-12-03', pay_from: 'S1' }),
    ],
    today: '2026-12-01',
    usdToIqd: 1310 as number | null,
  })
  const expected = {
    everyday: 420000, setAside: 25000, safeToSpend: 395000, savingsTotal: 2440000, total: 2860000,
  }

  test('fixture numbers', () => {
    const b = computeBalances(base())
    expect(b).toMatchObject(expected)
    expect(b.savings.map((s) => [s.place.id, s.balance, s.balance_iqd])).toEqual([
      ['S1', 1130000, 1130000],
      ['S2', 1000, 1310000],
    ])
  })

  test('ignores deleted records and archived places', () => {
    const i = base()
    i.receipts.push(receipt({ id: 'del', items_total: 9999, deleted: true }))
    i.income.push(income(777, { deleted: true }))
    i.moves.push(move('update', null, 555, { deleted: true }))
    i.moves.push(move('update', 'S3', 123456))
    i.savings.push(place('S3', 'IQD', { archived: true }))
    i.savings.push(place('S4', 'IQD', { deleted: true }))
    const b = computeBalances(i)
    expect(b).toMatchObject(expected)
    expect(b.savings).toHaveLength(2)
  })

  test('USD receipt paid from a USD place and no-rate fallback', () => {
    const i = base()
    i.receipts.push(receipt({ id: 'u', currency: 'USD', fx_rate: 1310, items_total: 10, paid_from: 'S2' }))
    expect(computeBalances(i).savings[1].balance).toBe(990)
    i.usdToIqd = null
    const b = computeBalances(i)
    expect(b.savings[1].balance).toBe(1000) // no rate: receipt reduces by 0
    expect(b.savings[1].balance_iqd).toBe(0)
  })

  test('moves to an archived place still left everyday money', () => {
    const b = computeBalances({
      receipts: [],
      income: [],
      moves: [
        move('update', null, 500000),
        move('update', 'A', 200000),
        move('to_savings', 'A', 200000),
      ],
      savings: [place('A', 'IQD', { archived: true })],
      recurring: [],
      today: '2026-12-01',
      usdToIqd: null,
    })
    expect(b.everyday).toBe(300000)
    expect(b.savings).toEqual([])
    expect(b.savingsTotal).toBe(0)
    expect(b.total).toBe(300000)
  })

  test('moves from a deleted place still add to everyday money', () => {
    const b = computeBalances({
      receipts: [],
      income: [],
      moves: [move('update', null, 100000), move('from_savings', 'D', 40000)],
      savings: [place('D', 'IQD', { deleted: true })],
      recurring: [],
      today: '2026-12-01',
      usdToIqd: null,
    })
    expect(b.everyday).toBe(140000)
    expect(b.savings).toEqual([])
    expect(b.total).toBe(140000)
  })
})

test('a dollar place balance is in whole cents, and its IQD figure matches it', () => {
  // A 10,000 IQD receipt paid from a dollar place at 1,310 IQD per dollar is $7.633…
  const b = computeBalances({
    receipts: [receipt({ items_total: 10000, paid_from: 'usd' })],
    income: [], moves: [move('update', 'usd', 100, { currency: 'USD', fx_rate: 1310, amount_iqd: 131000 })],
    savings: [place('usd', 'USD')], recurring: [], today: '2026-12-01', usdToIqd: 1310,
  })
  expect(b.savings[0].balance).toBe(92.37)
  expect(b.savings[0].balance_iqd).toBe(Math.round(92.37 * 1310))
})
