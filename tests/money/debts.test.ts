import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, test } from 'vitest'
import { db } from '../../src/db/db'
import { toIqd } from '../../src/domain/money'
import type { Debt, DebtType } from '../../src/domain/types'
import {
  DEBT_AMOUNT_MESSAGE, DEBT_DUE_MESSAGE, DEBT_LET_GO_MESSAGE, DEBT_MOVED_MESSAGE, DEBT_PERSON_MESSAGE, type DebtInput, isNameTaken, personBalances,
  personKey, recordDebt, renamePerson,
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
    paid_from: 'everyday', let_go: false, note: '', created_at: at, updated_at: at, sync_status: 'pending', deleted: false, ...over,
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

  test('a payback clears dated rows first, the earliest due date on top', () => {
    const rows = [debt('lent', 5000), debt('lent', 30000, { due: '2027-01-15' }), debt('lent', 10000, { due: '2026-12-20' }), debt('got_back', 15000)]
    expect(summary(rows).people[0]).toMatchObject({ balance: 30000, due: '2027-01-15' })
    expect(open(rows)).toEqual([['d2', 25000], ['d1', 5000]])
  })

  test('then undated money that went through his accounts, then the rest, the oldest first within each', () => {
    const none = { paid_from: '' }
    const lent = [debt('lent', 1, none), debt('lent', 2, none), debt('lent', 4, { paid_from: 'S1' }), debt('lent', 8), debt('lent', 16, { ...none, due: '2030-01-01' })]
    expect(open(lent)).toEqual([['d5', 16], ['d3', 4], ['d4', 8], ['d1', 1], ['d2', 2]])
    const after = (amount: number) => open([...lent, debt('got_back', amount, { id: 'back' })])
    expect(after(17)).toEqual([['d3', 3], ['d4', 8], ['d1', 1], ['d2', 2]])
    expect(after(21)).toEqual([['d4', 7], ['d1', 1], ['d2', 2]])
    expect(after(28)).toEqual([['d1', 1], ['d2', 2]])
    expect(after(30)).toEqual([['d2', 1]])
    expect(after(32)).toEqual([['back', 1]])
  })

  test('a repaid dated loan is not late', () => {
    const rows = [debt('lent', 100000, { paid_from: '' }), debt('lent', 20000, { due: '2026-12-20' }), debt('got_back', 20000)]
    expect(summary(rows).people[0]).toMatchObject({ balance: 100000, due: null, dueInDays: null })
  })

  test('a payback only clears what was there on its day', () => {
    const rows = [debt('lent', 1000), debt('got_back', 1000, { date: '2026-12-05' }), debt('lent', 1000, { date: '2026-12-10', due: '2027-01-01' })]
    expect(open(rows)).toEqual([['d3', 1000]])
  })

  test('letting go clears a debt like a payback does', () => {
    const letGo = { paid_from: '', let_go: true }
    expect(summary([debt('lent', 5000), debt('got_back', 5000, letGo)]).people[0]).toMatchObject({ balance: 0, open: [] })
    expect(summary([debt('borrowed', 5000), debt('paid_back', 2000, letGo)]).people[0].balance).toBe(-3000)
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

  test('without a current rate each open dollar row counts at its own rate', () => {
    const rows = [usd('lent', 10), usd('lent', 10, { fx_rate: 1500, amount_iqd: 15000 }), usd('got_back', 5), usd('borrowed', 7, { person: 'Sara' })]
    const s = summary(rows, null)
    expect(s.people.map((p) => [p.balance, p.balance_iqd])).toEqual([[15, 21500], [-7, -9100]])
    expect(s.people[0].open.map((o) => [o.remaining, o.remaining_iqd])).toEqual([[5, 6500], [10, 15000]])
    expect([s.owedToYou, s.youOwe]).toEqual([21500, 9100])
    expect(summary(rows, 1310).people.map((p) => p.balance_iqd)).toEqual([19650, -9170])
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

})

describe('recordDebt', () => {
  beforeEach(async () => {
    await db.delete()
    await db.open()
  })
  const input: DebtInput = {
    date: TODAY, person: ' Ali ', type: 'lent', amount: 20000, currency: 'IQD', due: '2027-01-10', paid_from: 'everyday', note: ' taxi ', usdToIqd: null,
  }

  test('an IQD debt is saved, name and note trimmed', async () => {
    const saved = await recordDebt(input)
    expect(await db.debts.toArray()).toEqual([saved])
    expect(saved).toMatchObject({
      date: TODAY, person: 'Ali', type: 'lent', amount: 20000, currency: 'IQD', fx_rate: 1, amount_iqd: 20000, due: '2027-01-10',
      paid_from: 'everyday', let_go: false, note: 'taxi', sync_status: 'pending', deleted: false,
    })
    for (const key of ['usdToIqd', 'existing', 'iqdMoved']) expect(Object.keys(saved)).not.toContain(key)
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
      [{ let_go: true }, DEBT_LET_GO_MESSAGE],
      [{ type: 'borrowed', let_go: true }, DEBT_LET_GO_MESSAGE],
      [{ iqdMoved: 20000 }, DEBT_MOVED_MESSAGE], // a dinar row is its own dinars
      [{ currency: 'USD', iqdMoved: 0 }, DEBT_MOVED_MESSAGE],
      [{ currency: 'USD', iqdMoved: 0.4 }, DEBT_MOVED_MESSAGE],
      [{ currency: 'USD', iqdMoved: NaN }, DEBT_MOVED_MESSAGE],
    ]
    for (const [over, message] of refused) await expect(recordDebt({ ...input, ...over })).rejects.toThrow(message)
    expect(await db.debts.count()).toBe(0)
  })

  test('paybacks are saved without a due date', async () => {
    expect(await recordDebt({ ...input, type: 'got_back', due: null })).toMatchObject({ type: 'got_back', due: null })
  })

  test('a debt let go moves no money, whatever was chosen', async () => {
    for (const type of ['got_back', 'paid_back'] as const)
      expect(await recordDebt({ ...input, type, due: null, let_go: true })).toMatchObject({ type, let_go: true, paid_from: '' })
    expect(await recordDebt({ ...input, paid_from: 'S1' })).toMatchObject({ paid_from: 'S1', let_go: false })
  })

  test('a dollar debt paid in dinars keeps the dinars that moved, with the rate that implies', async () => {
    const back = { ...input, type: 'got_back', due: null, currency: 'USD' } as const
    expect(await recordDebt({ ...back, amount: 100, iqdMoved: 150000, usdToIqd: 1310 })).toMatchObject({ amount: 100, currency: 'USD', fx_rate: 1500, amount_iqd: 150000 })
    // The rate isn't rounded, so amount × rate gives the dinars back. It needs no rate in Settings.
    const odd = await recordDebt({ ...back, amount: 33.33, iqdMoved: 50000 })
    expect(odd).toMatchObject({ amount: 33.33, amount_iqd: 50000 })
    expect(toIqd(odd.amount, 'USD', odd.fx_rate)).toBe(50000)
    // An edit of something else leaves them alone, and a new amount follows the same rate.
    expect(await recordDebt({ ...back, existing: odd, amount: 33.33, note: 'cash', usdToIqd: 1310 })).toMatchObject({ note: 'cash', fx_rate: odd.fx_rate, amount_iqd: 50000 })
    expect(await recordDebt({ ...back, existing: odd, amount: 66.66, usdToIqd: 1310 })).toMatchObject({ amount_iqd: 100000 })
    expect(await recordDebt({ ...back, existing: odd, amount: 33.33, iqdMoved: 49000 })).toMatchObject({ id: odd.id, amount_iqd: 49000 })
  })
})

describe('renaming a person', () => {
  beforeEach(async () => {
    await db.delete()
    await db.open()
  })
  const names = async () => (await db.debts.orderBy('id').toArray()).map((d) => d.person)

  test('rewrites every row of theirs, to be synced again, and nobody else', async () => {
    const rows = [
      debt('lent', 1000, { person: 'ali', sync_status: 'synced' }), usd('lent', 10, { person: ' Ali ', sync_status: 'synced' }),
      debt('lent', 5, { person: 'Alia', sync_status: 'synced' }), debt('lent', 7, { person: 'Ali', deleted: true }),
    ]
    await db.debts.bulkPut(rows)
    await renamePerson('ali', '  Ali Hassan ')
    expect(await names()).toEqual(['Ali Hassan', 'Ali Hassan', 'Alia', 'Ali'])
    const [first, , alia, deleted] = await db.debts.orderBy('id').toArray()
    expect(first).toMatchObject({ amount: 1000, created_at: rows[0].created_at, sync_status: 'pending', deleted: false })
    expect(first.updated_at > rows[0].updated_at).toBe(true)
    expect([alia, deleted]).toEqual([rows[2], rows[3]])
  })

  test('to a name that exists joins the two', async () => {
    await db.debts.bulkPut([debt('lent', 1000), debt('borrowed', 400, { person: 'Sara' })])
    await renamePerson('sara', 'ALI')
    expect(summary(await db.debts.toArray()).people).toMatchObject([{ key: 'ali', balance: 600 }])
  })

  test('refuses an empty name', async () => {
    await db.debts.put(debt('lent', 1000))
    await expect(renamePerson('ali', ' ')).rejects.toThrow(DEBT_PERSON_MESSAGE)
    expect(await names()).toEqual(['Ali'])
  })

  test('a name is taken when someone else has it, not when only the spelling changes', () => {
    const rows = [debt('lent', 1), debt('lent', 1, { person: 'Sara' }), debt('lent', 1, { person: 'Omar', deleted: true })]
    expect(isNameTaken(rows, 'ali', ' sara ')).toBe(true)
    expect(isNameTaken(rows, 'ali', 'ALI')).toBe(false)
    expect(isNameTaken(rows, 'ali', 'Omar')).toBe(false)
    expect(isNameTaken(rows, 'ali', 'Zed')).toBe(false)
  })
})
