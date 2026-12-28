import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import type { Debt, DebtType, Move } from '../../src/domain/types'
import {
  type PaybackAnswer, convert, debtsDueSoon, deleteDebt, extraOf, inOtherCurrency, knownName, lastCorrection, letGo, peopleOf, personPath, planDebt, saveDebt,
  settledPeople, startsIn, withoutIt,
} from '../../src/money/debt-actions'
import { type DebtInput, balanceWith, personBalances } from '../../src/money/debts'
import { RATE_MESSAGE } from '../../src/money/moves'

const TODAY = '2026-12-29'

beforeEach(async () => {
  await db.delete()
  await db.open()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-29T12:00:00+03:00'))
})
afterEach(() => { vi.useRealTimers() })

const input = (type: DebtType, amount: number, over: Partial<DebtInput> = {}): DebtInput => ({
  date: TODAY, person: 'Ali', type, amount, currency: 'IQD', due: null, paid_from: 'everyday', note: '', usdToIqd: 1310, ...over,
})
const save = async (type: DebtType, amount: number, over: Partial<DebtInput> = {}, answer?: PaybackAnswer) => {
  const { saved } = await saveDebt(input(type, amount, over), answer)
  vi.advanceTimersByTime(1000) // saves by hand are never in the same millisecond
  return saved
}
/** Rows still there, in the order the balance is worked out. */
const rows = async () => (await db.debts.filter((d) => !d.deleted).toArray()).sort((a, b) => (`${a.date}${a.created_at}` < `${b.date}${b.created_at}` ? -1 : 1))
const short = async () => (await rows()).map((d) => `${d.type} ${d.amount}${d.let_go ? ' let go' : ''}${d.paid_from ? '' : ' uncounted'}`)
const balance = async (currency: 'IQD' | 'USD' = 'IQD', person = 'Ali') => {
  const all = await rows()
  const worked = personBalances(all, TODAY, 1310).people.find((p) => p.key === person.toLowerCase() && p.currency === currency)?.balance ?? 0
  expect(balanceWith(all, person, currency)).toBe(worked) // the quick sum and the full working must agree
  return worked
}

describe('what a payback is asked', () => {
  const lent: Debt[] = []
  beforeEach(async () => { lent.length = 0; await save('lent', 20000); lent.push(...await rows()) })

  test('nothing when it fits what is owed', () => {
    expect(planDebt(lent, input('got_back', 5000))).toMatchObject({ before: 20000, after: 15000, question: null })
    expect(planDebt(lent, input('got_back', 20000))).toMatchObject({ after: 0, question: null })
    expect(planDebt(lent, input('lent', 50000))).toMatchObject({ after: 70000, question: null })
    expect(planDebt(lent, input('borrowed', 50000))).toMatchObject({ after: -30000, question: null })
  })
  test('too much', () => {
    expect(planDebt(lent, input('got_back', 25000)).question).toEqual({ kind: 'too_much', owed: 20000, extra: 5000 })
  })
  test('nothing owed: nobody by that name, the other direction, or the other currency', () => {
    const none = { kind: 'nothing_owed', owed: 0 }
    expect(planDebt(lent, input('got_back', 5000, { person: 'Sara' })).question).toMatchObject(none)
    expect(planDebt(lent, input('paid_back', 5000)).question).toMatchObject(none)
    expect(planDebt(lent, input('got_back', 5, { currency: 'USD' })).question).toMatchObject(none)
  })
  test('the name matches whatever its capitals', () => {
    expect(planDebt(lent, input('got_back', 5000, { person: ' ALI ' }))).toMatchObject({ before: 20000, question: null })
  })
  test('a debt let go is never asked about', () => {
    expect(planDebt(lent, input('got_back', 25000, { let_go: true })).question).toBeNull()
  })
})

describe('saving, and undoing it', () => {
  test('a plain debt is one row, and Undo removes it', async () => {
    const { saved, undo } = await saveDebt(input('lent', 20000))
    expect(saved).toMatchObject({ type: 'lent', amount: 20000 })
    await undo()
    expect(await rows()).toEqual([])
    expect(await db.debts.get(saved.id)).toMatchObject({ deleted: true, sync_status: 'pending' }) // so the Sheet's copy goes too
  })

  test('part and full paybacks', async () => {
    await save('lent', 50000)
    await save('got_back', 20000)
    expect(await balance()).toBe(30000)
    await save('got_back', 30000)
    expect(await balance()).toBe(0)
  })

  test('too much, and he owes the rest', async () => {
    await save('lent', 20000)
    await save('got_back', 25000, {}, 'owe')
    expect(await balance()).toBe(-5000)
    expect(await short()).toEqual(['lent 20000', 'got_back 25000'])
  })

  test('too much, and the rest is his to keep: settled, in both directions', async () => {
    await save('lent', 20000)
    const { undo } = await saveDebt(input('got_back', 25000), 'keep')
    expect(await balance()).toBe(0)
    expect(await short()).toEqual(['lent 20000', 'got_back 25000', 'paid_back 5000 let go uncounted'])
    await undo()
    expect(await short()).toEqual(['lent 20000'])

    await save('borrowed', 7000, { person: 'Sara' })
    await save('paid_back', 10000, { person: 'Sara' }, 'keep')
    expect(await balance('IQD', 'Sara')).toBe(0)
  })

  test('nothing owed, and it was an older debt: the missing row comes before the payback and moves no money', async () => {
    const { saved, undo } = await saveDebt(input('got_back', 20000), 'older')
    expect(await short()).toEqual(['lent 20000 uncounted', 'got_back 20000'])
    const [older] = await rows()
    expect(older.date).toBe(saved.date)
    expect(older.created_at < saved.created_at).toBe(true)
    expect(await balance()).toBe(0)
    await undo()
    expect(await rows()).toEqual([])

    await save('paid_back', 9000, {}, 'older')
    expect(await short()).toEqual(['borrowed 9000 uncounted', 'paid_back 9000'])
  })

  test('nothing owed, and he owes it now', async () => {
    await save('got_back', 20000, {}, 'owe')
    expect(await short()).toEqual(['got_back 20000'])
    expect(await balance()).toBe(-20000)
  })

  test('an answer that no longer applies adds nothing', async () => {
    await save('lent', 20000)
    await save('got_back', 20000, {}, 'keep')
    expect(await short()).toEqual(['lent 20000', 'got_back 20000'])
  })

  test('the rows are saved together or not at all', async () => {
    await expect(saveDebt(input('got_back', 20, { currency: 'USD', usdToIqd: null }), 'older')).rejects.toThrow(RATE_MESSAGE)
    expect(await db.debts.count()).toBe(0)
  })

  test('an extra in dollars, from a debt paid in dinars, needs no rate in Settings', async () => {
    await save('lent', 100, { currency: 'USD' })
    await save('got_back', 110, { currency: 'USD', iqdMoved: 165000, usdToIqd: null }, 'keep')
    expect(await balance('USD')).toBe(0)
    expect((await rows())[2]).toMatchObject({ type: 'paid_back', amount: 10, fx_rate: 1500, amount_iqd: 15000 })
  })
})

describe('editing', () => {
  test('Undo puts the old row back', async () => {
    const first = await save('lent', 20000, { note: 'taxi' })
    const { undo } = await saveDebt(input('lent', 30000, { existing: first }))
    expect(await short()).toEqual(['lent 30000'])
    await undo()
    expect((await rows())[0]).toMatchObject({ id: first.id, amount: 20000, note: 'taxi', created_at: first.created_at, sync_status: 'pending' })
  })

  test('the balance before is without the row itself', async () => {
    await save('lent', 20000)
    const back = await save('got_back', 5000)
    expect(planDebt(await rows(), input('got_back', 25000, { existing: back }))).toMatchObject({ before: 20000, after: -5000, question: { extra: 5000 } })
  })

  test('a payback whose extra was his to keep takes that along', async () => {
    await save('lent', 20000)
    const back = await save('got_back', 25000, {}, 'keep')
    expect(extraOf(back, await rows())).toMatchObject({ type: 'paid_back', amount: 5000, let_go: true })
    // Only the note: not asked again, and nothing else changes.
    const noted = input('got_back', 25000, { existing: back, note: 'cash' })
    expect(planDebt(await rows(), noted).question).toBeNull()
    await saveDebt(noted)
    expect(await short()).toEqual(['lent 20000', 'got_back 25000', 'paid_back 5000 let go uncounted'])
    // Another day: they stay together.
    const moved = (await saveDebt(input('got_back', 25000, { existing: back, date: '2026-12-30' }))).saved
    expect((await rows()).map((d) => d.date)).toEqual([TODAY, '2026-12-30', '2026-12-30'])
    // The right amount after all: the extra goes, and Undo brings it back.
    const { undo } = await saveDebt(input('got_back', 20000, { existing: moved, date: '2026-12-30' }))
    expect(await short()).toEqual(['lent 20000', 'got_back 20000'])
    expect(await balance()).toBe(0)
    await undo()
    expect(await short()).toEqual(['lent 20000', 'got_back 25000', 'paid_back 5000 let go uncounted'])
    expect(await balance()).toBe(0)
  })
})

describe('deleting', () => {
  test('Undo puts the row back as it was', async () => {
    const first = await save('lent', 20000)
    const undo = await deleteDebt(first)
    expect(await rows()).toEqual([])
    await undo()
    expect(await rows()).toMatchObject([{ id: first.id, amount: 20000, created_at: first.created_at, sync_status: 'pending', deleted: false }])
  })

  test('a payback takes its extra along, and Undo brings both back', async () => {
    await save('lent', 20000)
    const undo = await deleteDebt(await save('got_back', 25000, {}, 'keep'))
    expect(await short()).toEqual(['lent 20000'])
    await undo()
    expect(await balance()).toBe(0)
    expect(await rows()).toHaveLength(3)
  })

  test('it says when a deletion would turn who owes whom around', async () => {
    const lent = await save('lent', 20000)
    expect(withoutIt(await rows(), lent)).toEqual({ balance: 0, flips: false })
    const back = await save('got_back', 20000)
    expect(withoutIt(await rows(), lent)).toEqual({ balance: -20000, flips: true }) // settled, and then he would owe
    expect(withoutIt(await rows(), back)).toEqual({ balance: 20000, flips: false }) // Ali simply owes it again
    const more = await save('borrowed', 5000)
    expect(withoutIt(await rows(), back)).toEqual({ balance: 15000, flips: true })
    expect(withoutIt(await rows(), more)).toEqual({ balance: 0, flips: false })
  })
})

describe('letting go', () => {
  const people = async (rate: number | null = 1310) => personBalances(await rows(), TODAY, rate).people

  test('he lets them off, or they let him off, and no money moves', async () => {
    await save('lent', 30000)
    await save('borrowed', 8000, { person: 'Sara' })
    const undo = await letGo((await people()).filter((p) => p.key === 'ali'), TODAY)
    expect(await balance()).toBe(0)
    vi.advanceTimersByTime(1000)
    await letGo((await people()).filter((p) => p.key === 'sara'), TODAY)
    expect(await balance('IQD', 'Sara')).toBe(0)
    expect((await short()).slice(2)).toEqual(['got_back 30000 let go uncounted', 'paid_back 8000 let go uncounted'])
    await undo()
    expect(await balance()).toBe(30000)
  })

  test('both currencies at once, without a rate in Settings', async () => {
    await save('lent', 30000)
    await save('lent', 100, { currency: 'USD', usdToIqd: 1300 })
    await letGo(await people(null), TODAY)
    expect(await balance()).toBe(0)
    expect(await balance('USD')).toBe(0)
    expect((await rows()).find((d) => d.let_go && d.currency === 'USD')).toMatchObject({ amount: 100, fx_rate: 1300 })
  })
})

describe('the other currency', () => {
  test('is worked out at the rate, and not without one', () => {
    expect(convert(150000, 'IQD', 1500)).toBe(100)
    expect(convert(100, 'USD', 1310)).toBe(131000)
    expect(convert(50000, 'IQD', 1310)).toBe(38.17)
    expect(convert(1, 'USD', null)).toBeNull()
    expect(convert(1, 'USD', 0)).toBeNull()
  })
  test('dollars owed and dinars handed over: the dinars are what moved', async () => {
    await save('lent', 100, { currency: 'USD' })
    const { saved } = await saveDebt(inOtherCurrency(input('got_back', 100, { currency: 'USD' }), 150000))
    expect(saved).toMatchObject({ amount: 100, currency: 'USD', fx_rate: 1500, amount_iqd: 150000, note: '' })
    expect(await balance('USD')).toBe(0)
  })
  test('dinars owed and dollars handed over: the row is the dinars cleared, and the note keeps the dollars', () => {
    expect(inOtherCurrency(input('got_back', 65500), 50)).toMatchObject({ amount: 65500, currency: 'IQD', note: 'Paid with $50.00' })
    expect(inOtherCurrency(input('got_back', 65500), 50).iqdMoved).toBeUndefined()
    expect(inOtherCurrency(input('got_back', 65500, { note: 'at lunch' }), 50).note).toBe('at lunch')
  })
})

describe('people', () => {
  test('the newest first, once each, in their newest spelling', async () => {
    await save('lent', 1000, { person: 'ali', date: '2026-11-01' })
    await save('lent', 1000, { person: 'Sara', date: '2026-12-01' })
    await save('lent', 10, { person: 'Ali', date: '2026-12-05', currency: 'USD' })
    expect(peopleOf(await rows()).map((p) => p.person)).toEqual(['Ali', 'Sara'])
  })
  test('a typed name takes the spelling he already uses', async () => {
    await save('lent', 1000, { person: 'Ali Hassan' })
    expect(knownName(await rows(), ' ali  hassan ')).toBe('Ali Hassan')
    expect(knownName(await rows(), ' Sara ')).toBe('Sara')
    expect(knownName(await rows(), '')).toBe('')
  })
  test('settled people are those with nothing open in either currency', async () => {
    await save('lent', 1000)
    await save('got_back', 1000)
    await save('lent', 10, { currency: 'USD' })
    await save('lent', 1000, { person: 'Sara' })
    await save('got_back', 1000, { person: 'Sara' })
    expect(settledPeople(personBalances(await rows(), TODAY, 1310).people).map((p) => p.person)).toEqual(['Sara'])
  })
  test('the address of a person survives odd names', () => {
    for (const name of ['ali', 'a/b?c#d', '50% ali', '%2f', 'علي حسن', '..']) expect(decodeURIComponent(personPath(name).slice('/debts/'.length))).toBe(name)
    expect(personPath('a/b?c')).toBe('/debts/a%2Fb%3Fc')
    expect(personPath('..')).toBe('/debts/%2E%2E') // plain dots would be read as "one level up"
  })
})

describe('where the money starts', () => {
  const move = (over: Partial<Move>): Move => ({
    id: 'm', date: '2026-12-10', type: 'update', savings_id: null, amount: 1, currency: 'IQD', fx_rate: 1, amount_iqd: 1, note: '', created_at: '', updated_at: '',
    sync_status: 'synced', deleted: false, ...over,
  })
  test('the last correction is the newest everyday update', () => {
    expect(lastCorrection([])).toBeNull()
    expect(lastCorrection([
      move({}), move({ date: '2026-12-01' }), move({ date: '2026-12-20', savings_id: 'S1' }), move({ date: '2026-12-21', type: 'to_savings' }), move({ date: '2026-12-22', deleted: true }),
    ])).toBe('2026-12-10')
  })
  test('a debt from before it is already counted', () => {
    expect(startsIn('2026-12-09', '2026-12-10')).toBe('')
    expect(startsIn('2026-12-10', '2026-12-10')).toBe('everyday')
    expect(startsIn('2026-12-09', null)).toBe('everyday')
  })
})

test('debts due soon: every open row with a date within the days, the latest first', async () => {
  await save('lent', 20000, { due: '2026-12-26' })
  await save('lent', 30000, { due: '2027-01-28' })
  await save('lent', 40000, { due: '2027-01-29' })
  await save('lent', 50000)
  await save('borrowed', 10, { person: 'Sara', currency: 'USD', due: '2026-12-29' })
  const { people } = personBalances(await rows(), TODAY, 1310)
  expect(debtsDueSoon(people, TODAY).map((d) => [d.person, d.owesHim, d.amount, d.currency, d.days])).toEqual([
    ['Ali', true, 20000, 'IQD', -3], ['Sara', false, 10, 'USD', 0], ['Ali', true, 30000, 'IQD', 30],
  ])
})
