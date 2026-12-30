import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { deleteRecord, listRecords, saveRecord } from '../../src/db/records'
import type { Payday } from '../../src/domain/types'
import { RATE_MESSAGE } from '../../src/money/moves'
import {
  dueOf, nextAfter, noteFrom, paydayFor, paydaysDue, type Received, receiveMonthly, receiveOnce, receivePayday, removeIncome, resumePayday, skipPayday, stopPayday,
} from '../../src/money/paydays'
import { potsNow } from './money-now'

const TODAY = '2026-12-30'
beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(`${TODAY}T12:00:00+03:00`))
})
afterEach(() => { vi.useRealTimers() })

const later = () => vi.setSystemTime(Date.now() + 60_000)
const make = async (over: Partial<Payday> = {}) => {
  const next_due = over.next_due ?? '2026-12-28'
  const p = await saveRecord('paydays', { name: 'Office', kind: 'Salary', amount: 900_000, currency: 'IQD', every_months: 1, due_day: Number(next_due.slice(8)), next_due, active: true, ...over })
  later()
  return p
}
const came = (over: Partial<Received> = {}): Received => ({ amount: 900_000, currency: 'IQD', date: TODAY, fxRate: null, note: 'Office', kind: 'Salary', ...over })
const now = async (id: string) => (await db.paydays.get(id))!
const plain = ({ updated_at: _u, sync_status: _s, ...rest }: Payday) => rest
const money = () => listRecords('income')

// When it is asked about

test('a payday is asked about from two days before, not three', async () => {
  const p = await make({ next_due: '2027-01-01' })
  expect(paydaysDue([p], '2026-12-29')).toEqual([])
  expect(paydaysDue([p], '2026-12-30')).toEqual([{ payday: p, on: '2027-01-01', missed: 0 }])
  expect(paydaysDue([p], '2027-01-01')).toEqual([{ payday: p, on: '2027-01-01', missed: 0 }])
})

test('several missed months are one row for the last of them', async () => {
  const p = await make({ next_due: '2026-08-31' })
  expect(paydaysDue([p], '2026-12-28')).toEqual([{ payday: p, on: '2026-11-30', missed: 3 }])
  expect(dueOf(p, '2026-12-29')).toMatchObject({ on: '2026-12-31', missed: 4 }) // from here on it is about the new one
  expect(dueOf(p, '2026-08-31')).toMatchObject({ on: '2026-08-31', missed: 0 })
})

test('the longest expected comes first; one that stopped or was deleted is not asked about', async () => {
  const a = await make({ name: 'A', next_due: '2027-01-01' })
  const b = await make({ name: 'B', next_due: '2026-12-15' })
  const c = await make({ name: 'C', active: false })
  await deleteRecord('paydays', (await make({ name: 'D' })).id)
  expect(paydaysDue([a, b, c, ...(await db.paydays.toArray()).filter((p) => p.name === 'D')], TODAY).map((d) => d.payday.name)).toEqual(['B', 'A'])
})

test('the date after it came: the 31st in short months, every 3 months, yearly from 29 February, and years later', () => {
  const next = (next_due: string, every_months: number, day: string, due_day = Number(next_due.slice(8))) => nextAfter({ next_due, every_months, due_day }, day)
  expect(next('2027-01-31', 1, '2027-01-31')).toBe('2027-02-28')
  expect(next('2027-02-28', 1, '2027-02-28', 31)).toBe('2027-03-31')
  expect(next('2026-12-01', 3, '2026-12-05')).toBe('2027-03-01')
  expect(next('2026-03-01', 3, '2026-12-05')).toBe('2027-03-01')
  expect(next('2028-02-29', 12, '2028-02-29')).toBe('2029-02-28')
  expect(next('2027-01-01', 1, '2026-12-30')).toBe('2027-02-01') // it came early
  expect(next('2020-01-05', 1, '2026-12-30')).toBe('2027-01-05')
  expect(next('2026-12-01', 0, '2026-12-05')).toBeNull()
})

// It came

test('saying that it came adds the income and moves the payday on; Undo puts both back', async () => {
  const p = await make()
  const { income, payday, undo } = await receivePayday(p, came())
  expect(income).toMatchObject({ date: TODAY, amount: 900_000, amount_iqd: 900_000, note: 'Office', kind: 'Salary', payday_id: p.id, sync_status: 'pending' })
  expect(payday).toMatchObject({ next_due: '2027-01-28', amount: 900_000, active: true, sync_status: 'pending' })
  expect((await potsNow()).everyday).toBe(900_000)
  later()
  await undo()
  expect(await money()).toEqual([])
  expect(plain(await now(p.id))).toEqual(plain(p))
  expect((await now(p.id)).sync_status).toBe('pending') // the Sheet follows
  expect((await potsNow()).everyday).toBe(0)
})

test('another amount is what the next one expects', async () => {
  const p = await make()
  const { undo } = await receivePayday(p, came({ amount: 950_000 }))
  expect(await now(p.id)).toMatchObject({ amount: 950_000, next_due: '2027-01-28' })
  await undo()
  expect(await now(p.id)).toMatchObject({ amount: 900_000, next_due: '2026-12-28' })
})

test('after several missed months one answer is enough; an earlier one can be added by its day first', async () => {
  const p = await make({ next_due: '2026-09-05' })
  await receivePayday(p, came({ date: '2026-09-06' }))
  expect(await now(p.id)).toMatchObject({ next_due: '2026-10-05' })
  later()
  await receivePayday(await now(p.id), came())
  expect(await now(p.id)).toMatchObject({ next_due: '2027-01-05' })
  expect((await money()).map((i) => i.date)).toEqual([TODAY, '2026-09-06'])
})

test('money that came a day or two early is the new one, also when the month before was missed, so nothing is asked twice', async () => {
  const p = await make({ next_due: '2026-11-30', due_day: 31 })
  expect(paydaysDue([p], TODAY)).toMatchObject([{ on: '2026-12-31', missed: 1 }])
  const { undo } = await receivePayday(p, came())
  expect(await now(p.id)).toMatchObject({ next_due: '2027-01-31' })
  await undo()
  expect((await skipPayday(await now(p.id), TODAY)).payday).toMatchObject({ next_due: '2027-01-31' })
  // The one before can still be added by its own day.
  const other = await make({ next_due: '2026-11-30', due_day: 31 })
  expect((await receivePayday(other, came({ date: '2026-12-01' }))).payday).toMatchObject({ next_due: '2026-12-31' })
})

test('the 31st stays the 31st after February', async () => {
  const p = await make({ next_due: '2027-01-31' })
  await receivePayday(p, came({ date: '2027-01-31' }))
  expect(await now(p.id)).toMatchObject({ next_due: '2027-02-28', due_day: 31 })
  await receivePayday(await now(p.id), came({ date: '2027-02-27' }))
  expect(await now(p.id)).toMatchObject({ next_due: '2027-03-31' })
})

test('one that comes once is over when it came, and Undo makes it expected again', async () => {
  const p = await make({ every_months: 0 })
  const { undo } = await receivePayday(p, came())
  expect(await now(p.id)).toMatchObject({ active: false, next_due: '2026-12-28' })
  await undo()
  expect(await now(p.id)).toMatchObject({ active: true })
})

test('a second answer to the same payday is refused and adds nothing', async () => {
  const p = await make()
  const [first, second] = await Promise.allSettled([receivePayday(p, came()), receivePayday(p, came())])
  expect([first.status, second.status]).toEqual(['fulfilled', 'rejected'])
  await expect(skipPayday(p, TODAY)).rejects.toThrow('This was answered already')
  expect(await money()).toHaveLength(1)
  expect(await now(p.id)).toMatchObject({ next_due: '2027-01-28' })
  await stopPayday(p.id)
  await expect(receivePayday(await now(p.id), came())).rejects.toThrow('This was answered already')
  await deleteRecord('paydays', p.id)
  await expect(receivePayday(p, came())).rejects.toThrow("This income isn't in the list any more")
  expect(await money()).toHaveLength(1)
})

test('dollars need a rate, and are kept with the one of that day', async () => {
  const p = await make({ currency: 'USD', amount: 1000 })
  for (const fxRate of [null, 0]) await expect(receivePayday(p, came({ currency: 'USD', amount: 1000, fxRate }))).rejects.toThrow(RATE_MESSAGE)
  await expect(receiveMonthly(came({ currency: 'USD', amount: 1000 }))).rejects.toThrow(RATE_MESSAGE)
  await expect(receiveOnce(came({ amount: 0 }))).rejects.toThrow('Check the amount')
  expect(await money()).toEqual([])
  expect(plain(await now(p.id))).toEqual(plain(p))
  const { income } = await receivePayday(p, came({ currency: 'USD', amount: 1000.5, fxRate: 1500 }))
  expect(income).toMatchObject({ amount: 1000.5, currency: 'USD', fx_rate: 1500, amount_iqd: 1_500_750 })
})

test('on a day before the last balance update the balance stays; Undo leaves it too', async () => {
  await saveRecord('moves', { date: '2026-12-29', type: 'update', savings_id: null, amount: 500_000, currency: 'IQD', fx_rate: 1, amount_iqd: 500_000, note: '' })
  later()
  const p = await make()
  const { undo } = await receivePayday(p, came({ date: '2026-12-28' }))
  expect((await potsNow()).everyday).toBe(500_000)
  later()
  await undo()
  expect((await potsNow()).everyday).toBe(500_000)
  await receivePayday(await now(p.id), came())
  expect((await potsNow()).everyday).toBe(1_400_000)
})

// Not this time, and no more

test('skipping adds nothing and passes all that were missed; Undo puts it back', async () => {
  const p = await make({ next_due: '2026-09-05' })
  const { payday, undo } = await skipPayday(p, TODAY)
  expect(payday).toMatchObject({ next_due: '2027-01-05', active: true, amount: 900_000 })
  expect(await money()).toEqual([])
  await undo()
  expect(plain(await now(p.id))).toEqual(plain(p))
})

test('skipping one that is not due yet passes only that one; one that comes once is over', async () => {
  expect((await skipPayday(await make({ next_due: '2027-01-01' }), TODAY)).payday).toMatchObject({ next_due: '2027-02-01' })
  expect((await skipPayday(await make({ next_due: '2027-01-01', every_months: 3 }), TODAY)).payday).toMatchObject({ next_due: '2027-04-01' })
  expect((await skipPayday(await make({ every_months: 0 }), TODAY)).payday).toMatchObject({ active: false })
})

test('one that stopped is quiet, and what came stays; Undo asks again', async () => {
  const p = await make()
  await receivePayday(p, came())
  later()
  const { undo } = await stopPayday(p.id)
  expect(paydaysDue(await listRecords('paydays'), '2027-06-01')).toEqual([])
  expect(await money()).toHaveLength(1)
  await undo()
  expect(paydaysDue(await listRecords('paydays'), '2027-02-01')).toHaveLength(1)
})

test('one that comes again is expected from today on, without what it missed', async () => {
  const back = async (next_due: string, over: Partial<Payday> = {}) => (await resumePayday((await make({ next_due, active: false, ...over })).id, TODAY)).payday
  expect(await back('2025-03-31')).toMatchObject({ active: true, next_due: '2026-12-31' })
  expect(await back('2025-03-30')).toMatchObject({ next_due: TODAY })
  expect(await back('2027-05-01')).toMatchObject({ next_due: '2027-05-01' })
  expect(await back('2025-03-01', { every_months: 0 })).toMatchObject({ next_due: TODAY })
})

// Comes every month

test('income that comes every month makes a payday for the same day of the next month; Undo removes both', async () => {
  const { income, payday, undo } = await receiveMonthly(came({ date: '2026-12-01' }))
  expect(payday).toMatchObject({ name: 'Office', kind: 'Salary', amount: 900_000, currency: 'IQD', every_months: 1, due_day: 1, next_due: '2027-01-01', active: true })
  expect(income.payday_id).toBe(payday!.id)
  await undo()
  expect([await money(), await listRecords('paydays')]).toEqual([[], []])
})

test('it goes by its note, else by what it was for, else by "Money in"', async () => {
  const name = async (note: string, kind: string) => (await receiveMonthly(came({ note, kind }))).payday!
  expect(await name(' Office ', 'Salary')).toMatchObject({ name: 'Office', kind: 'Salary' })
  expect(await name('', 'Gift')).toMatchObject({ name: 'Gift', kind: 'Gift' })
  expect(await name('', '')).toMatchObject({ name: 'Money in', kind: '' })
  expect([noteFrom({ name: 'Office', kind: 'Salary' } as Payday), noteFrom({ name: 'salary', kind: 'Salary' } as Payday), noteFrom({ name: 'Money in', kind: '' } as Payday)]).toEqual(['Office', '', ''])
  const none = (await money()).find((i) => i.note === '' && !i.kind)!
  expect('kind' in none).toBe(false)
})

test('from the 31st it comes on the last day of a shorter month', async () => {
  expect((await receiveMonthly(came({ date: '2027-01-31' }))).payday).toMatchObject({ next_due: '2027-02-28', due_day: 31 })
})

test('ticked again a month later it is the same payday, moved on', async () => {
  const first = (await receiveMonthly(came({ date: '2026-12-01' }))).payday!
  later()
  const { payday, undo } = await receiveMonthly(came({ date: '2026-12-31', amount: 950_000, note: 'office' }))
  expect(payday).toMatchObject({ id: first.id, next_due: '2027-02-01', amount: 950_000 })
  expect(await listRecords('paydays')).toHaveLength(1)
  later()
  await undo()
  expect(plain(await now(first.id))).toEqual(plain(first))
  expect(await money()).toHaveLength(1)
})

test('ticked for a second part in the same month it belongs to that payday, which stays as it is', async () => {
  const first = (await receiveMonthly(came({ date: '2026-12-01' }))).payday!
  later()
  const { income, undo } = await receiveMonthly(came({ date: '2026-12-10', amount: 5000 }))
  expect(income.payday_id).toBe(first.id)
  expect(await now(first.id)).toEqual(first)
  await undo()
  expect(await now(first.id)).toEqual(first)
  // Other money, or one that stopped, is no reason not to make one.
  await receiveMonthly(came({ date: '2026-12-10', currency: 'USD', fxRate: 1500, amount: 100 }))
  await stopPayday(first.id)
  await receiveMonthly(came({ date: '2026-12-10' }))
  expect((await listRecords('paydays')).filter((p) => p.active)).toHaveLength(2)
})

test('the payday that typed income probably is: the same name or kind, the same currency, late or due within ten days', async () => {
  const p = await make({ next_due: '2027-01-05' })
  const find = (over: Partial<{ note: string; kind: string; currency: 'IQD' | 'USD'; day: string }> = {}) => paydayFor([p], { note: '', kind: 'Salary', currency: 'IQD', day: TODAY, ...over })
  expect(find()).toBe(p)
  expect(find({ day: '2026-12-26' })).toBe(p)
  expect(find({ day: '2026-12-25' })).toBeUndefined()
  expect(find({ kind: 'Gift' })).toBeUndefined()
  expect(find({ currency: 'USD' })).toBeUndefined()
  expect(find({ kind: '', note: 'office ' })).toBe(p)
  const other = { ...p, id: 'other', name: 'Second job' }
  expect(paydayFor([p, other], { note: 'Second job', kind: 'Salary', currency: 'IQD', day: TODAY })).toBe(other)
  expect(paydayFor([{ ...p, kind: '' }], { note: '', kind: '', currency: 'IQD', day: TODAY })).toBeUndefined() // not said is not the same as each other
  expect(paydayFor([{ ...p, active: false }], { note: '', kind: 'Salary', currency: 'IQD', day: TODAY })).toBeUndefined()
})

// Deleted later

test('deleting the income that moved a payday on makes it expected again, and Undo puts both back', async () => {
  const p = await make({ next_due: '2026-12-31' })
  const { income } = await receivePayday(p, came())
  const moved = await now(p.id)
  vi.setSystemTime(new Date('2027-01-03T12:00:00+03:00'))
  const { again, undo } = await removeIncome(income)
  expect(again).toMatchObject({ next_due: '2026-12-31', active: true })
  expect(await money()).toEqual([])
  later()
  await undo()
  expect((await money()).map((i) => i.id)).toEqual([income.id])
  expect(plain(await now(p.id))).toEqual(plain(moved))
})

test('one that comes once is expected again when its income is deleted', async () => {
  const p = await make({ every_months: 0 })
  const { income } = await receivePayday(p, came())
  expect((await removeIncome(income)).again).toMatchObject({ active: true, next_due: '2026-12-28' })
})

test('a payday that changed since, stopped or is gone stays as it is when old income is deleted', async () => {
  const p = await make()
  const first = (await receivePayday(p, came())).income
  later()
  await saveRecord('paydays', { ...(await now(p.id)), name: 'New office' })
  later()
  const edited = await now(p.id)
  expect((await removeIncome(first)).again).toBeNull()
  expect(await now(p.id)).toEqual(edited)

  const second = (await receivePayday(edited, came())).income
  later()
  await deleteRecord('paydays', p.id)
  const { again, undo } = await removeIncome(second)
  expect(again).toBeNull()
  await undo()
  expect(await money()).toHaveLength(1)
  expect((await now(p.id)).deleted).toBe(true)
  const loose = await saveRecord('income', { date: TODAY, amount: 5, currency: 'IQD', fx_rate: 1, amount_iqd: 5, note: '', payday_id: 'nowhere' })
  expect((await removeIncome(loose)).again).toBeNull()
})
