import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, test } from 'vitest'
import { db } from '../../src/db/db'
import type { Debt, DebtType } from '../../src/domain/types'
import {
  DEBT_AMOUNT_MESSAGE, DEBT_DUE_MESSAGE, DEBT_PERSON_MESSAGE, type DebtInput, personBalances, personKey, recordDebt,
} from '../../src/money/debts'
import { RATE_MESSAGE } from '../../src/money/moves'

const TODAY = '2026-12-29'
let made = 0

/** A saved row. Rows made later in a test have a later created_at. */
function debt(type: DebtType, amount: number, over: Partial<Debt> = {}): Debt {
  const n = ++made
  const at = new Date(Date.UTC(2026, 11, 1, 0, 0, n)).toISOString()
  return {
    id: `d${n}`, date: '2026-12-01', person: 'Ali', type, amount, currency: 'IQD', fx_rate: 1, amount_iqd: amount, due: null,
    from_everyday: true, note: '', created_at: at, updated_at: at, sync_status: 'pending', deleted: false, ...over,
  }
}
const usd = (type: DebtType, amount: number, over: Partial<Debt> = {}) =>
  debt(type, amount, { currency: 'USD', fx_rate: 1300, amount_iqd: Math.round(amount * 1300), ...over })
const summary = (rows: Debt[], rate: number | null = 1310) => personBalances(rows, TODAY, rate)
const open = (rows: Debt[]) => summary(rows).people[0].open.map((o) => [o.debt.id, o.remaining])

beforeEach(() => { made = 0 })

describe('personBalances', () => {
  test('no debts', () => {
    expect(summary([])).toEqual({ people: [], owedToYou: 0, youOwe: 0 })
  })

  test('money lent is owed to him, money borrowed is owed by him', () => {
    const s = summary([debt('lent', 20000), debt('borrowed', 5000, { person: 'Sara' })])
    expect(s.people.map((p) => [p.person, p.currency, p.balance, p.balance_iqd])).toEqual([['Ali', 'IQD', 20000, 20000], ['Sara', 'IQD', -5000, -5000]])
    expect([s.owedToYou, s.youOwe]).toEqual([20000, 5000])
  })

  test('a partial payback clears the oldest first', () => {
    const rows = [debt('lent', 10000, { due: '2026-12-20' }), debt('lent', 30000, { due: '2027-01-15' }), debt('got_back', 15000)]
    expect(summary(rows).people[0]).toMatchObject({ balance: 25000, due: '2027-01-15' })
    expect(open(rows)).toEqual([['d2', 25000]])
  })

  test('the oldest is by date, not by the order the rows were typed or listed', () => {
    const rows = [debt('lent', 30000, { date: '2026-12-10' }), debt('lent', 10000, { date: '2026-12-02' }), debt('got_back', 10000, { date: '2026-12-12' })]
    expect(open(rows)).toEqual([['d1', 30000]])
    expect(open([...rows].reverse())).toEqual([['d1', 30000]])
  })

  test('on the same date, created_at decides', () => {
    const later = debt('lent', 30000, { created_at: '2026-12-01T12:00:00.000Z' })
    const first = debt('lent', 10000, { created_at: '2026-12-01T09:00:00.000Z' })
    const back = debt('got_back', 10000, { created_at: '2026-12-01T18:00:00.000Z' })
    expect(open([back, later, first])).toEqual([[later.id, 30000]])
  })

  test('overpaying turns the balance around', () => {
    const rows = [debt('lent', 10000, { due: '2026-12-20' }), debt('got_back', 15000)]
    expect(summary(rows)).toMatchObject({ people: [{ balance: -5000, due: null, dueInDays: null }], owedToYou: 0, youOwe: 5000 })
    expect(open(rows)).toEqual([['d2', 5000]])

    const mine = [debt('borrowed', 10000), debt('paid_back', 12000)]
    expect(summary(mine).people[0].balance).toBe(2000)
  })

  test('debts both ways with one person cancel out', () => {
    const rows = [debt('lent', 50000), debt('borrowed', 20000)]
    expect(summary(rows).people).toHaveLength(1)
    expect(summary(rows)).toMatchObject({ owedToYou: 30000, youOwe: 0 })
    expect(open(rows)).toEqual([['d1', 30000]])
  })

  test('one row can clear several open ones and open the other side', () => {
    const rows = [debt('borrowed', 1000), debt('borrowed', 2000), debt('lent', 5000), debt('got_back', 500)]
    expect(open(rows)).toEqual([['d3', 1500]])
  })

  test('names match without regard to capitals or spaces, and the newest spelling is shown', () => {
    const s = summary([debt('lent', 1000, { person: 'ali' }), debt('lent', 2000, { person: ' Ali ' })])
    expect(s.people).toMatchObject([{ key: 'ali', person: 'Ali', balance: 3000 }])
    expect(summary([debt('lent', 1, { person: 'Ali  Hassan' }), debt('lent', 1, { person: 'ali hassan' })]).people).toMatchObject([{ person: 'ali hassan', balance: 2 }])
    expect(personKey('  Ali   HASSAN ')).toBe('ali hassan')
  })

  test('the newest spelling is the same for both currencies', () => {
    const s = summary([debt('lent', 1000, { person: 'ali' }), usd('lent', 10, { person: 'Ali' })])
    expect(s.people.map((p) => p.person)).toEqual(['Ali', 'Ali'])
  })

  test('dollars and dinars are kept apart', () => {
    const s = summary([debt('lent', 20000), usd('borrowed', 10)])
    expect(s.people.map((p) => [p.key, p.currency, p.balance, p.balance_iqd])).toEqual([['ali', 'IQD', 20000, 20000], ['ali', 'USD', -10, -13100]])
    expect([s.owedToYou, s.youOwe]).toEqual([20000, 13100]) // at the current rate, not the row's
  })

  test('dollars count as 0 in the totals without a rate, and keep their own balance', () => {
    const s = summary([usd('lent', 10), usd('borrowed', 7, { person: 'Sara' })], null)
    expect(s.people.map((p) => [p.balance, p.balance_iqd])).toEqual([[10, 0], [-7, 0]])
    expect([s.owedToYou, s.youOwe]).toEqual([0, 0])
  })

  test('settled is exactly 0, whatever the cents', () => {
    const p = summary([usd('lent', 0.1), usd('lent', 0.2), usd('got_back', 0.3)]).people[0]
    expect(p.balance).toBe(0)
    expect(p.balance_iqd).toBe(0)
    expect(p.open).toEqual([])
    const steps = summary([usd('borrowed', 100.1), ...[33.37, 33.37, 33.36].map((a) => usd('paid_back', a))]).people[0]
    expect(steps.balance).toBe(0)
    expect(steps.open).toEqual([])
  })

  test('deleted rows are ignored', () => {
    const s = summary([debt('lent', 1000), debt('got_back', 1000, { deleted: true }), debt('lent', 5, { person: 'Omar', deleted: true })])
    expect(s.people).toMatchObject([{ person: 'Ali', balance: 1000 }])
  })

  test('the earliest due date is of the open rows, with the days until it', () => {
    const rows = [debt('lent', 1000, { due: '2027-02-01' }), debt('lent', 1000, { due: '2027-01-02' }), debt('lent', 1000)]
    expect(summary(rows).people[0]).toMatchObject({ due: '2027-01-02', dueInDays: 4 })
    expect(summary([debt('lent', 1, { due: '2026-12-26' })]).people[0]).toMatchObject({ due: '2026-12-26', dueInDays: -3 })
  })

  test('the last activity is the newest date of any row, settled or not', () => {
    const s = summary([debt('got_back', 1000, { date: '2026-12-15' }), debt('lent', 1000, { date: '2026-12-03' })])
    expect(s.people).toMatchObject([{ balance: 0, lastActivity: '2026-12-15' }])
  })

  test('late ones come first, then the largest, settled last', () => {
    const s = summary([
      debt('lent', 1000, { person: 'Settled' }), debt('got_back', 1000, { person: 'Settled' }),
      debt('lent', 5000, { person: 'Small' }),
      debt('borrowed', 90000, { person: 'Big', due: '2027-01-01' }),
      debt('lent', 100, { person: 'Late', due: '2026-12-28' }),
      debt('lent', 100, { person: 'Later', due: '2026-12-01' }),
      usd('lent', 10, { person: 'Dollars' }),
    ])
    expect(s.people.map((p) => p.person)).toEqual(['Later', 'Late', 'Big', 'Dollars', 'Small', 'Settled'])
  })

  test('without a rate, an open dollar debt still comes before settled people', () => {
    const s = summary([debt('lent', 1, { person: 'A' }), debt('got_back', 1, { person: 'A' }), usd('lent', 10, { person: 'Z' })], null)
    expect(s.people.map((p) => p.person)).toEqual(['Z', 'A'])
  })
})

describe('recordDebt', () => {
  beforeEach(async () => {
    await db.delete()
    await db.open()
  })
  const input: DebtInput = {
    date: TODAY, person: ' Ali ', type: 'lent', amount: 20000, currency: 'IQD', due: '2027-01-10', from_everyday: true, note: ' taxi ', usdToIqd: null,
  }

  test('an IQD debt is saved, name and note trimmed', async () => {
    const saved = await recordDebt(input)
    expect(await db.debts.toArray()).toEqual([saved])
    expect(saved).toMatchObject({
      date: TODAY, person: 'Ali', type: 'lent', amount: 20000, currency: 'IQD', fx_rate: 1, amount_iqd: 20000, due: '2027-01-10',
      from_everyday: true, note: 'taxi', sync_status: 'pending', deleted: false,
    })
    expect(Object.keys(saved)).not.toContain('usdToIqd')
    expect(Object.keys(saved)).not.toContain('existing')
  })

  test('a USD debt keeps the rate and the IQD value, in whole cents', async () => {
    expect(await recordDebt({ ...input, currency: 'USD', amount: 100.5, usdToIqd: 1310 })).toMatchObject({ amount: 100.5, fx_rate: 1310, amount_iqd: 131655 })
    expect(await recordDebt({ ...input, currency: 'USD', amount: 0.1 + 0.2, usdToIqd: 1310 })).toMatchObject({ amount: 0.3, amount_iqd: 393 })
  })

  test('an edit keeps the row, its created_at and its dollar rate', async () => {
    const first = await recordDebt({ ...input, currency: 'USD', amount: 10, usdToIqd: 1300 })
    const edited = await recordDebt({ ...input, existing: first, currency: 'USD', amount: 20, usdToIqd: 1400 })
    expect(edited).toMatchObject({ id: first.id, created_at: first.created_at, amount: 20, fx_rate: 1300, amount_iqd: 26000 })
    expect(await db.debts.count()).toBe(1)
    // Changing the currency uses the current rate, as for a new one.
    expect(await recordDebt({ ...input, existing: edited, usdToIqd: 1400 })).toMatchObject({ fx_rate: 1, amount_iqd: 20000 })
    const iqd = await recordDebt(input)
    expect(await recordDebt({ ...input, existing: iqd, currency: 'USD', amount: 1, usdToIqd: 1400 })).toMatchObject({ fx_rate: 1400, amount_iqd: 1400 })
  })

  test('refuses what makes no sense, and saves nothing', async () => {
    const refused: Array<[Partial<DebtInput>, string]> = [
      [{ person: '  ' }, DEBT_PERSON_MESSAGE],
      [{ amount: 0 }, DEBT_AMOUNT_MESSAGE],
      [{ amount: -5 }, DEBT_AMOUNT_MESSAGE],
      [{ amount: NaN }, DEBT_AMOUNT_MESSAGE],
      [{ amount: Infinity }, DEBT_AMOUNT_MESSAGE],
      [{ amount: 0.004, currency: 'USD', usdToIqd: 1310 }, DEBT_AMOUNT_MESSAGE],
      [{ currency: 'USD' }, RATE_MESSAGE],
      [{ currency: 'USD', usdToIqd: 0 }, RATE_MESSAGE],
      [{ type: 'got_back' }, DEBT_DUE_MESSAGE],
      [{ type: 'paid_back' }, DEBT_DUE_MESSAGE],
    ]
    for (const [over, message] of refused) await expect(recordDebt({ ...input, ...over })).rejects.toThrow(message)
    expect(await db.debts.count()).toBe(0)
  })

  test('paybacks are saved without a due date', async () => {
    expect(await recordDebt({ ...input, type: 'got_back', due: null })).toMatchObject({ type: 'got_back', due: null })
  })
})
