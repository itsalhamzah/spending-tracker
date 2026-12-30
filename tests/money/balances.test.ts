import { describe, expect, test } from 'vitest'
import { computeBalances, setAsideFor } from '../../src/money/balances'
import type { Debt, DebtType, Income, Move, Receipt, Recurring, SavingsPlace } from '../../src/domain/types'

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
    // A late one is held back for each time it fell due, and for the next one when that is within 30 days.
    expect(setAsideFor(rec({ amount: 25000, next_due: '2026-11-20', every_months: 1, due_day: 20 }), today, null)).toBe(50000)
    expect(setAsideFor(rec({ amount: 25000, next_due: '2026-11-20', every_months: 1 }), today, null)).toBe(50000) // and on the 1st
    expect(setAsideFor(rec({ amount: 25000, next_due: '2026-11-20', every_months: 0 }), today, null)).toBe(25000)
    expect(setAsideFor(rec({ amount: 450000, next_due: '2026-09-01', every_months: 1 }), '2026-12-30', null)).toBe(2250000) // Sep to Jan
    expect(setAsideFor(rec({ amount: 10.55, currency: 'USD', next_due: '2026-10-05', due_day: 5 }), today, 1310)).toBe(41462) // 3 × 10.55 × 1310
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
    expect(b.savings[1].balance).toBe(990) // its own dollars, which need no rate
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

describe('debts', () => {
  const today = '2026-12-01'
  let made = 0
  function debt(type: DebtType, amount: number, over: Partial<Debt> = {}): Debt {
    const at = new Date(Date.UTC(2026, 10, 1, 0, 0, ++made)).toISOString()
    return {
      id: `d${made}`, date: '2026-11-20', person: 'Ali', type, amount, currency: 'IQD', fx_rate: 1, amount_iqd: amount, due: null,
      paid_from: 'everyday', let_go: false, note: '', created_at: at, updated_at: at, sync_status: 'pending', deleted: false, ...over,
    }
  }
  const usd = (type: DebtType, amount: number, over: Partial<Debt> = {}) =>
    debt(type, amount, { currency: 'USD', fx_rate: 1300, amount_iqd: amount * 1300, ...over })
  const old = { paid_from: '' }
  const balances = (debts: Debt[], usdToIqd: number | null = 1310) => {
    const { everyday, setAside, safeToSpend, total, owedToYou, youOwe } = computeBalances({
      receipts: [], income: [income(100000)], moves: [move('to_savings', 'S', 10000)], savings: [place('S', 'IQD')], recurring: [], debts, today, usdToIqd,
    })
    return { everyday, setAside, safeToSpend, total, owedToYou, youOwe }
  }
  const none = { everyday: 90000, setAside: 0, safeToSpend: 90000, total: 100000, owedToYou: 0, youOwe: 0 }

  test('no debts change nothing, and a caller without debts gets zeros', () => {
    expect(balances([])).toEqual(none)
    expect(computeBalances({ receipts: [], income: [], moves: [], savings: [], recurring: [], today, usdToIqd: null })).toMatchObject({ owedToYou: 0, youOwe: 0 })
  })

  test('lending takes from everyday money and being paid back returns it', () => {
    const lent = debt('lent', 20000)
    expect(balances([lent])).toEqual({ ...none, everyday: 70000, safeToSpend: 70000, total: 80000, owedToYou: 20000 })
    expect(balances([lent, debt('got_back', 5000)])).toEqual({ ...none, everyday: 75000, safeToSpend: 75000, total: 85000, owedToYou: 15000 })
    expect(balances([lent, debt('got_back', 20000)])).toEqual(none)
  })

  test('borrowing into everyday money leaves Safe to spend unchanged, and paying it back too', () => {
    const borrowed = debt('borrowed', 20000)
    expect(balances([borrowed])).toEqual({ ...none, everyday: 110000, setAside: 20000, total: 120000, youOwe: 20000 })
    expect(balances([borrowed, debt('paid_back', 5000)])).toEqual({ ...none, everyday: 105000, setAside: 15000, total: 115000, youOwe: 15000 })
    expect(balances([borrowed, debt('paid_back', 20000)])).toEqual(none)
  })

  test('money paid back beyond what was lent is held back as owed', () => {
    expect(balances([debt('lent', 10000), debt('got_back', 15000)])).toEqual({ ...none, everyday: 95000, setAside: 5000, total: 105000, youOwe: 5000 })
  })

  test('rows that did not touch everyday money leave it alone', () => {
    expect(balances([debt('lent', 20000, old)])).toEqual({ ...none, owedToYou: 20000 })
    expect(balances([debt('borrowed', 20000, old)])).toEqual({ ...none, youOwe: 20000 })
    // Let go: what was lent is gone, and nothing comes back.
    expect(balances([debt('lent', 20000), debt('got_back', 20000, { ...old, let_go: true })])).toEqual({ ...none, everyday: 70000, safeToSpend: 70000, total: 80000 })
  })

  test('an old debt is set aside only when it is due within 30 days or late', () => {
    const setAside = (due: string | null) => balances([debt('borrowed', 20000, { ...old, due })]).setAside
    expect(setAside(null)).toBe(0)
    expect(setAside('2026-12-31')).toBe(20000) // 30 days
    expect(setAside('2027-01-01')).toBe(0) // 31 days
    expect(setAside('2026-11-01')).toBe(20000) // late
  })

  test('only what is left of a due debt is set aside, and money owed to him never is', () => {
    expect(balances([debt('borrowed', 20000, { ...old, due: '2026-12-05' }), debt('paid_back', 15000)]).setAside).toBe(5000)
    expect(balances([debt('lent', 20000, { due: '2026-12-05' })]).setAside).toBe(0)
  })

  test('dollars leave everyday money at the rate of the day and are set aside at the current one', () => {
    expect(balances([usd('borrowed', 10)])).toEqual({ ...none, everyday: 103000, setAside: 13100, safeToSpend: 89900, total: 113000, youOwe: 13100 })
    // No current rate: the row's own, so borrowing still doesn't raise Safe to spend.
    expect(balances([usd('borrowed', 10)], null)).toEqual({ ...none, everyday: 103000, setAside: 13000, total: 113000, youOwe: 13000 })
  })

  test('paying back new everyday money does not lower Safe to spend because of an older debt', () => {
    const family = debt('borrowed', 1000000, old)
    const before = balances([family])
    const borrowed = debt('borrowed', 50000)
    expect(balances([family, borrowed]).safeToSpend).toBe(before.safeToSpend)
    expect(balances([family, borrowed, debt('paid_back', 50000)])).toEqual(before)
  })

  test('a debt paid from or into a savings place changes that place, not everyday money', () => {
    const rows = [debt('lent', 20000, { paid_from: 'S' }), debt('borrowed', 5000, { person: 'Sara', paid_from: 'S' })]
    expect(balances(rows)).toEqual({ ...none, total: 85000, owedToYou: 20000, youOwe: 5000 }) // undated and not in everyday: nothing to hold back
    expect(balances([debt('borrowed', 5000, { paid_from: 'S', due: '2026-12-05' })])).toEqual({ ...none, setAside: 5000, safeToSpend: 85000, total: 105000, youOwe: 5000 })
    expect(balances([debt('lent', 20000, { paid_from: 'S' }), debt('got_back', 20000, { paid_from: 'S' })])).toEqual(none)
  })

  test('a savings place takes debts in the other currency the way it takes receipts', () => {
    const places = (debts: Debt[], usdToIqd: number | null) => computeBalances({
      receipts: [], income: [], recurring: [], savings: [place('D', 'IQD'), place('U', 'USD')], today, usdToIqd, debts,
      moves: [move('update', 'D', 100000), move('update', 'U', 100, { currency: 'USD', fx_rate: 1310, amount_iqd: 131000 })],
    }).savings.map((s) => s.balance)
    expect(places([debt('lent', 13100, { paid_from: 'U' }), usd('lent', 10, { paid_from: 'D' })], 1310)).toEqual([87000, 90])
    expect(places([debt('got_back', 13100, { paid_from: 'U' }), usd('got_back', 10, { paid_from: 'D' })], 1310)).toEqual([113000, 110])
    expect(places([debt('lent', 13100, { paid_from: 'U' })], null)).toEqual([100000, 100])
    // Dollars out of a dollar place and back into it are the same dollars, though the rate moved or isn't set.
    const back = usd('got_back', 10, { paid_from: 'U', fx_rate: 1400, amount_iqd: 14000 })
    expect(places([usd('lent', 10, { paid_from: 'U' }), back], 1400)).toEqual([100000, 100])
    expect(places([usd('lent', 10, { paid_from: 'U' })], null)).toEqual([100000, 90])
  })

  test('deleted debts are ignored', () => {
    expect(balances([debt('lent', 20000, { deleted: true }), debt('borrowed', 5000, { deleted: true })])).toEqual(none)
  })

  test('heldBack lists each payment and each person he owes, and adds up to Set aside', () => {
    const b = computeBalances({
      receipts: [], income: [income(100000)], moves: [], savings: [], today, usdToIqd: 1310,
      recurring: [
        rec({ id: 'net', next_due: '2026-12-03' }), rec({ id: 'late', next_due: '2026-11-20', amount: 7000 }),
        rec({ id: 'usd', currency: 'USD', amount: 10, next_due: '2026-12-06' }), rec({ id: 'far', amount: 1500000, next_due: '2027-03-01', every_months: 6 }),
        rec({ id: 'savings', pay_from: 'S', next_due: '2026-12-03' }), rec({ id: 'ended', active: false, next_due: '2026-12-03' }),
      ],
      debts: [debt('borrowed', 20000), debt('borrowed', 5000), debt('lent', 9000, { person: 'Sara' }), debt('borrowed', 3000, { person: 'Omar', ...old })],
    })
    expect(b.heldBack.map((h) => [h.kind === 'payment' ? h.payment.id : h.person.person, h.amount])).toEqual([
      ['net', 25000], ['late', 14000], ['usd', 13100], ['far', 903974], ['Ali', 25000], // Omar's undated debt holds nothing back
    ])
    expect(b.heldBack.reduce((s, h) => s + h.amount, 0)).toBe(b.setAside)
    expect(b.safeToSpend).toBe(b.everyday - b.setAside)
  })
})

test('money counts as entered once some came in or a balance was set, not from spending or savings alone', () => {
  const entered = (over: Partial<Parameters<typeof computeBalances>[0]>) =>
    computeBalances({ receipts: [], income: [], moves: [], savings: [], recurring: [], today: '2026-12-01', usdToIqd: null, ...over }).moneyEntered
  expect(entered({})).toBe(false)
  expect(entered({ receipts: [receipt({ items_total: 5000 })], recurring: [rec()] })).toBe(false)
  expect(entered({ savings: [place('S', 'IQD')], moves: [move('update', 'S', 50000)] })).toBe(false)
  expect(entered({ income: [income(1000, { deleted: true })] })).toBe(false)
  expect(entered({ income: [income(1000)], receipts: [receipt({ items_total: 5000 })] })).toBe(true)
  expect(entered({ moves: [move('update', null, 1000)] })).toBe(true)
  expect(entered({ moves: [move('to_savings', 'S', 1000)] })).toBe(true)
})
