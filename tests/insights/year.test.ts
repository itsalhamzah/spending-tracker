import { describe, expect, test } from 'vitest'
import type { Category, Debt, Income, Move, Receipt, SavingsPlace } from '../../src/domain/types'
import { comparedYear, everyYear, type MoneyRecords, moneyByMonth, totalMoney, yearMoney, yearSpending } from '../../src/insights/year'
import { computeBalances } from '../../src/money/balances'
import { item } from './fixtures'

const TODAY = '2026-12-30'
let n = 0
const base = (date: string) => ({ id: `r${++n}`, date, created_at: `${date}T09:00:00.000Z`, updated_at: `${date}T09:00:00.000Z`, sync_status: 'synced' as const, deleted: false })
const iqdOf = (amount: number) => ({ amount, currency: 'IQD' as const, fx_rate: 1, amount_iqd: amount, note: '' })
const bought = (date: string, amount_iqd: number, category: Category = 'Food') => item({ date, amount_iqd, category })
const got = (date: string, amount: number, over: Partial<Income> = {}): Income => ({ ...base(date), ...iqdOf(amount), ...over })
const move = (date: string, type: Move['type'], amount: number, savings_id: string | null = null, over: Partial<Move> = {}): Move =>
  ({ ...base(date), ...iqdOf(amount), type, savings_id, ...over })
const paid = (date: string, items_total: number, over: Partial<Receipt> = {}): Receipt => ({
  ...base(date), store: 'Shop', currency: 'IQD', fx_rate: 1, payment_method: 'cash', items_total, receipt_total: null, source: 'manual',
  receipt_image: null, note: '', paid_from: 'everyday', recurring_id: null, local_image: null, ...over,
})
const place = (id: string, over: Partial<SavingsPlace> = {}): SavingsPlace => ({ ...base('2020-01-01'), id, name: id, currency: 'IQD', goal: null, archived: false, ...over })

describe('comparedYear', () => {
  test.each([
    [2026, '2026-12-30', '1 Jan – 30 Dec 2025'], [2026, '2026-12-31', '2025'], [2025, '2026-12-30', '2024'],
    [2027, '2027-01-01', '1 Jan 2026'], [2027, '2027-01-09', '1–9 Jan 2026'], [2028, '2028-02-29', '1 Jan – 28 Feb 2027'], [2029, '2029-02-28', '1 Jan – 28 Feb 2028'],
  ])('%i on %s is compared with %s', (year, today, words) => { expect(comparedYear(year, today)).toBe(words) })
})

describe('yearSpending', () => {
  test('the current year is compared with last year up to the same day, and its month too', () => {
    const s = yearSpending([
      bought('2025-01-02', 100), bought('2025-06-10', 40), bought('2025-06-11', 1000), bought('2025-09-01', 500),
      bought('2026-01-01', 200), bought('2026-06-10', 90),
    ], 2026, '2026-06-10')
    expect(s).toMatchObject({ total_iqd: 290, change_iqd: 150, lateStart: null, hasBefore: true })
    expect(s.months[5]).toEqual({ month: '2026-06', total_iqd: 90, before_iqd: 40 })
    expect(s.months[8]).toEqual({ month: '2026-09', total_iqd: 0, before_iqd: 500 }) // still to come: last year's whole month
  })
  test('a past year is compared with the whole of the one before', () => {
    const s = yearSpending([bought('2024-01-03', 100), bought('2024-12-31', 900), bought('2025-02-01', 700)], 2025, TODAY)
    expect(s).toMatchObject({ total_iqd: 700, change_iqd: -300 })
    expect(s.months[11].before_iqd).toBe(900)
  })
  test('29 February stands against all of February, and is in its own year', () => {
    const items = [bought('2027-01-01', 1), bought('2027-02-28', 10), bought('2027-03-01', 100), bought('2028-02-29', 50)]
    expect(yearSpending(items, 2028, '2028-02-29')).toMatchObject({ total_iqd: 50, change_iqd: 39 })
    // A year later the 28th doesn't count last year's 29th.
    expect(yearSpending([bought('2028-01-01', 1), ...items.slice(3)], 2029, '2029-02-28').change_iqd).toBe(-1)
  })
  test('a year that starts late is not compared with, unless the December before it has purchases', () => {
    const late = [bought('2025-11-26', 300), bought('2025-12-01', 100), bought('2026-02-01', 900)]
    expect(yearSpending(late, 2026, TODAY)).toMatchObject({ change_iqd: null, lateStart: '2025-11-26', hasBefore: true })
    expect(yearSpending(late, 2026, TODAY).months[11].before_iqd).toBe(100)
    expect(yearSpending([bought('2024-12-20', 5), ...late], 2026, TODAY)).toMatchObject({ change_iqd: 500, lateStart: null })
    expect(yearSpending([bought('2016-05-05', 5), ...late], 2026, TODAY).change_iqd).toBeNull() // one wrong date doesn't make it whole
    expect(yearSpending(late, 2025, TODAY)).toMatchObject({ total_iqd: 400, change_iqd: null, lateStart: null, hasBefore: false, startsOn: '2025-11-26' })
  })
  test('categories come largest first, with refunds below zero last and what was only bought last year', () => {
    const items = [
      bought('2025-01-01', 50, 'Food'), bought('2025-03-01', 70, 'Health'), bought('2026-01-01', 80, 'Food'), bought('2026-01-01', 300, 'Bills'), bought('2026-02-01', -20, 'Shopping'),
    ]
    expect(yearSpending(items, 2026, TODAY).byCategory).toEqual([
      { category: 'Bills', total_iqd: 300, before_iqd: 0 }, { category: 'Food', total_iqd: 80, before_iqd: 50 },
      { category: 'Health', total_iqd: 0, before_iqd: 70 }, { category: 'Shopping', total_iqd: -20, before_iqd: 0 },
    ])
  })
})

describe('yearMoney', () => {
  const money = (items: Parameters<typeof moneyByMonth>[0], income: Income[], moves: Move[], year = 2026) => yearMoney(moneyByMonth(items, income, moves), year)
  test('kept is what is left of the money in, as an amount and a share', () => {
    expect(money([bought('2026-01-05', 300), bought('2026-08-05', 450)], [got('2026-01-01', 1000)], []))
      .toEqual({ in_iqd: 1000, out_iqd: 750, unexplained_iqd: 0, kept_iqd: 250, share: 0.25, since: null, unexplainedBefore_iqd: 0 })
  })
  test('money that went missing is not kept, and money that turned up is; a starting balance is neither', () => {
    const start = move('2026-01-01', 'update', 5000)
    const items = [bought('2026-01-05', 700)]
    expect(money(items, [got('2026-01-02', 1000)], [start, move('2026-03-01', 'update', -100)])).toMatchObject({ unexplained_iqd: -100, kept_iqd: 200, share: 0.2 })
    // More is left than came in: 40 + is no share of what came in.
    expect(money(items, [got('2026-01-02', 1000)], [start, move('2026-03-01', 'update', 900)])).toMatchObject({ unexplained_iqd: 900, kept_iqd: 1200, share: null })
  })
  test('more out than in has no percentage, and without money in nothing is said to be kept', () => {
    expect(money([bought('2026-01-05', 5000)], [got('2026-01-02', 1000)], [])).toMatchObject({ kept_iqd: -4000, share: null })
    expect(money([bought('2026-01-05', 5000)], [], [])).toMatchObject({ in_iqd: 0, out_iqd: 5000, kept_iqd: null, share: null })
    expect(money([bought('2026-01-05', 5000)], [got('2026-01-02', 1000, { deleted: true })], [])).toMatchObject({ in_iqd: 0, kept_iqd: null })
  })
  test('purchases brought in from before the first money in don\'t count against it', () => {
    const items = [bought('2026-02-05', 9000), bought('2026-11-05', 400), bought('2026-12-05', 100)]
    const moves = [move('2026-01-01', 'update', 9999), move('2026-02-20', 'update', -30), move('2026-12-01', 'update', -5)]
    expect(money(items, [got('2026-11-26', 1000)], moves)).toEqual({
      in_iqd: 1000, out_iqd: 500, unexplained_iqd: -5, kept_iqd: 495, share: 0.495, since: '2026-11', unexplainedBefore_iqd: -30,
    })
    // Later on a month without money in counts like any other: it is spent from what came in before.
    expect(money([bought('2026-07-01', 100)], [got('2025-01-01', 1), got('2026-09-01', 400)], [])).toMatchObject({ since: null, out_iqd: 100, kept_iqd: 300 })
  })
  test('every year is listed, newest first, without one that is still to come', () => {
    const months = moneyByMonth([bought('2024-05-01', 10), bought('2026-05-01', 30), bought('2027-01-01', 5)], [got('2023-05-01', 100)], [])
    expect(everyYear(months, TODAY).map((y) => [y.year, y.spent_iqd, y.money.kept_iqd, y.startsIn])).toEqual([[2026, 30, null, null], [2024, 10, null, '2024-05'], [2023, 0, 100, null]])
  })
})

describe('totalMoney', () => {
  const none: MoneyRecords = { receipts: [], income: [], moves: [], savings: [], debts: [] }
  const totals = (records: Partial<MoneyRecords>, year = 2026, today = TODAY, rate: number | null = 1310) =>
    totalMoney({ ...none, ...records }, year, today, rate).map((e) => e.total_iqd)

  test('is unknown before he said what he has, and in months still to come', () => {
    const records = { receipts: [paid('2026-02-01', 900), paid('2026-06-02', 50)], moves: [move('2026-04-10', 'update', 1900)] }
    expect(totals(records, 2026, '2026-06-15')).toEqual([null, null, null, null, 1000, 1000, 950, null, null, null, null, null, null])
    expect(totals(records, 2025)).toEqual(Array(13).fill(null))
  })
  test('is unknown while it comes out below nothing before the first count, and shown when it does afterwards', () => {
    const receipts = [paid('2026-01-01', 5000), paid('2026-05-01', 3000)]
    expect(totals({ receipts, income: [got('2026-02-01', 1000)], moves: [move('2026-04-01', 'update', 6000)] }, 2026, '2026-06-15').slice(0, 7))
      .toEqual([null, null, null, null, 2000, -1000, -1000])
  })
  test('a correction counts from its day, and moving money to a place changes nothing', () => {
    const moves = [move('2026-01-01', 'update', 1000), move('2026-02-01', 'to_savings', 400, 'Bank'), move('2026-03-31', 'update', -100), move('2026-04-01', 'update', 50, 'Bank')]
    expect(totals({ moves, savings: [place('Bank')] }, 2026, '2026-04-02').slice(0, 5)).toEqual([null, 1000, 1000, 900, 950])
  })
  test('an archived place held its money until it was emptied', () => {
    const moves = [move('2026-01-01', 'update', 1000), move('2026-02-01', 'to_savings', 400, 'Old'), move('2026-03-01', 'from_savings', 400, 'Old')]
    expect(totals({ moves, savings: [place('Old', { archived: true })] }, 2026, '2026-04-02').slice(1, 5)).toEqual([1000, 1000, 1000, 1000])
  })
  test('dollars count at the rate of today in every month, and not at all without one', () => {
    const usd = { currency: 'USD' as const, fx_rate: 1200 }
    const records = { moves: [move('2026-01-01', 'update', 0), move('2026-01-01', 'update', 100, 'Usd', { ...usd, amount_iqd: 120_000 })], savings: [place('Usd', { currency: 'USD' })] }
    expect(totals(records, 2026, '2026-02-02', 1500).slice(1, 3)).toEqual([150_000, 150_000])
    expect(totals(records, 2026, '2026-02-02', null).slice(1, 3)).toEqual([0, 0])
  })

  test('every figure is what Money would have shown on that day', () => {
    let seed = 7
    const random = (max: number) => (seed = (seed * 48271) % 2147483647) % max
    const pad = (x: number) => String(x).padStart(2, '0')
    const day = () => `${2024 + random(3)}-${pad(1 + random(12))}-${pad(1 + random(28))}`
    const from = () => ['everyday', 'Bank', 'Usd', 'Gone'][random(4)]
    const debts = Array.from({ length: 60 }, (): Debt => ({
      ...base(day()), ...iqdOf(1000 + random(90_000)), person: ['Ali', 'Sara'][random(2)], type: (['lent', 'borrowed', 'got_back', 'paid_back'] as const)[random(4)], due: null, paid_from: from(), let_go: false,
    }))
    const records: MoneyRecords = {
      debts,
      receipts: Array.from({ length: 400 }, () => paid(day(), random(50_000) - 5000, { paid_from: from(), deleted: random(20) === 0, ...(random(5) === 0 && { currency: 'USD', fx_rate: 1290 }) })),
      income: Array.from({ length: 40 }, () => got(day(), random(900_000), { deleted: random(20) === 0 })),
      moves: [move('2024-01-01', 'update', 90_000_000), ...Array.from({ length: 80 }, () => {
        const pot = from()
        return move(day(), (['to_savings', 'from_savings', 'update'] as const)[random(3)], random(300_000) - 100_000, pot === 'everyday' ? 'Bank' : pot)
      })],
      savings: [place('Bank'), place('Usd', { currency: 'USD' })],
    }
    const money = (until: string) => {
      const upTo = <T extends { date: string }>(rows: T[]) => rows.filter((r) => r.date <= until)
      return computeBalances({
        receipts: upTo(records.receipts), income: upTo(records.income), moves: upTo(records.moves), debts: upTo(debts), savings: records.savings, recurring: [], today: until, usdToIqd: 1310,
      }).total
    }
    for (const year of [2024, 2025, 2026])
      for (const { month, total_iqd } of totalMoney(records, year, '2026-12-31', 1310)) expect([month, total_iqd]).toEqual([month, month < '2024' ? null : money(`${month}-31`)])
    // Today's is Money's, also with something dated ahead.
    records.receipts.push(paid('2027-03-01', 777))
    expect(totalMoney(records, 2026, '2026-12-31', 1310)[12].total_iqd).toBe(money('9999'))
  })
})

test('20 years and 40,000 purchases come out the same as adding them up one by one, in a moment', () => {
  let seed = 3
  const random = (max: number) => (seed = (seed * 48271) % 2147483647) % max
  const pad = (x: number) => String(x).padStart(2, '0')
  const categories: Category[] = ['Food', 'Groceries', 'Bills', 'Other']
  const items = Array.from({ length: 40_000 }, () => bought(`${2007 + random(20)}-${pad(1 + random(12))}-${pad(1 + random(28))}`, random(20_000) - 1000, categories[random(4)]))
  const income = Array.from({ length: 240 }, (_, i) => got(`${2007 + Math.floor(i / 12)}-${pad(1 + (i % 12))}-01`, 900_000))
  const receipts = items.slice(0, 20_000).map((i) => paid(i.date, i.amount_iqd))
  const sum = (keep: (date: string, category: Category) => boolean) => items.reduce((s, i) => (keep(i.date, i.category) ? s + i.amount_iqd : s), 0)

  const started = performance.now()
  const s = yearSpending(items, 2026, '2026-06-15')
  const months = moneyByMonth(items, income, [])
  const rows = everyYear(months, '2026-12-31')
  const ends = totalMoney({ receipts, income, moves: [], savings: [], debts: [] }, 2026, '2026-12-31', null)
  expect(performance.now() - started).toBeLessThan(2000) // about 80 ms on its own; the rest is room for a busy machine

  expect(s.change_iqd).toBe(sum((d) => d >= '2026' && d <= '2026-06-15') - sum((d) => d >= '2025' && d <= '2025-06-15'))
  expect(s.byCategory.map((c) => c.total_iqd)).toEqual(categories.map((c) => sum((d, k) => k === c && d >= '2026')).sort((a, b) => b - a))
  expect(rows.map((r) => r.spent_iqd)).toEqual(Array.from({ length: 20 }, (_, i) => sum((d) => d.startsWith(String(2026 - i)))))
  expect(ends[12].total_iqd).toBe(240 * 900_000 - receipts.reduce((n, r) => n + r.items_total, 0))
})
