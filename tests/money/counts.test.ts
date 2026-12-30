import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { deleteRecord, listRecords, restoreRecord, saveRecord } from '../../src/db/records'
import { deleteReceipt, getReceipt, restoreReceipt } from '../../src/db/repo'
import { localDate } from '../../src/domain/dates'
import type { Income, Move, SavingsPlace } from '../../src/domain/types'
import { unexplainedIn } from '../../src/insights/unexplained'
import { COUNT_TABLES, whyItStays } from '../../src/money/counts'
import { deleteDebt, lastCorrection, saveDebt, startsIn } from '../../src/money/debt-actions'
import { recordMove } from '../../src/money/moves'
import { payRecurring, removeReceipt, undoPayment, undoRemove } from '../../src/money/payments'
import { saveSettings } from '../../src/settings'
import { buy, potsNow } from './money-now'

const at = (time: string) => vi.setSystemTime(new Date(`2026-${time}:00Z`))
beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  saveSettings({ usdToIqd: 1500 })
  vi.useFakeTimers({ toFake: ['Date'] })
  at('12-01T08:00')
})
afterEach(() => { vi.useRealTimers() })

const received = (amount: number, date: string) => saveRecord('income', { date, amount, currency: 'IQD', fx_rate: 1, amount_iqd: amount, note: '' })
/** What the screens save when he says how much there really is. */
const count = async (actual: number, date: string, place?: SavingsPlace): Promise<Move> => {
  const diff = Math.round((actual - (await potsNow())[place?.id ?? 'everyday']) * 100) / 100
  return place ? recordMove({ type: 'update', place, amount: diff, note: 'Balance update', usdToIqd: 1500, date })
    : saveRecord('moves', { date, type: 'update', savings_id: null, amount: diff, currency: 'IQD', fx_rate: 1, amount_iqd: diff, note: 'Balance update' })
}
const newPlace = (name: string, currency: 'IQD' | 'USD' = 'IQD') => saveRecord('savings', { name, currency, goal: null, archived: false })
const amountOf = async (m: Move) => (await db.moves.get(m.id))!.amount
const everyday = async () => (await potsNow()).everyday

/** 100,000 received, a taxi of 5,000 on the 3rd, and 83,000 counted on the 10th: 12,000 is missing. */
async function counted() {
  await received(100_000, '2026-12-01')
  at('12-03T08:00')
  const taxi = await buy(5000, '2026-12-03')
  at('12-10T08:00')
  const c = await count(83_000, '2026-12-10')
  at('12-17T08:00')
  return { taxi, c }
}

test('an older purchase that is corrected, added late or deleted leaves the counted balance alone', async () => {
  const { taxi, c } = await counted()
  expect([await everyday(), await amountOf(c)]).toEqual([83_000, -12_000])
  await db.moves.toCollection().modify({ sync_status: 'synced' })

  await buy(7000, '2026-12-03', { id: taxi.id })
  expect([await everyday(), await amountOf(c)]).toEqual([83_000, -10_000])
  expect(await db.moves.get(c.id)).toMatchObject({ amount_iqd: -10_000, sync_status: 'pending', created_at: c.created_at, date: c.date })

  const forgotten = await buy(4000, '2026-12-09')
  expect([await everyday(), await amountOf(c)]).toEqual([83_000, -6000])

  await deleteReceipt(taxi.id)
  expect([await everyday(), await amountOf(c)]).toEqual([83_000, -13_000])
  await deleteReceipt(taxi.id) // a second time changes nothing more
  await deleteReceipt(forgotten.id)
  expect([await everyday(), await amountOf(c)]).toEqual([83_000, -17_000])
})

test('Undo puts the count back exactly, however often it is tapped', async () => {
  const { taxi, c } = await counted()
  const before = (await getReceipt(taxi.id))!
  await deleteReceipt(taxi.id)
  expect(await amountOf(c)).toBe(-17_000)
  await restoreReceipt(before)
  await restoreReceipt(before)
  expect([await everyday(), await amountOf(c)]).toEqual([83_000, -12_000])
})

test('money spent after the count lowers the balance, also later on the day of the count', async () => {
  const { c } = await counted()
  await buy(3000, '2026-12-17')
  expect(await everyday()).toBe(80_000)
  at('12-20T09:00')
  const before = await buy(1000, '2026-12-20')
  at('12-20T12:00')
  const second = await count(70_000, '2026-12-20')
  at('12-20T18:00')
  const after = await buy(2000, '2026-12-20')
  expect(await everyday()).toBe(68_000)
  await buy(2500, '2026-12-20', { id: after.id })
  expect([await everyday(), await amountOf(second)]).toEqual([67_500, -9000])
  await buy(1500, '2026-12-20', { id: before.id }) // from before the count that day
  expect([await everyday(), await amountOf(second), await amountOf(c)]).toEqual([67_500, -8500, -12_000])
})

test('of several counts the first one after the entry changes, so the later ones stay right', async () => {
  const { taxi, c } = await counted()
  const second = await count(50_000, '2026-12-17')
  at('12-20T08:00')
  await buy(9000, '2026-12-03', { id: taxi.id })
  expect([await everyday(), await amountOf(c), await amountOf(second)]).toEqual([50_000, -8000, -33_000])
  // Moved to between the counts, it is in the second one.
  await buy(9000, '2026-12-12', { id: taxi.id })
  expect([await everyday(), await amountOf(c), await amountOf(second)]).toEqual([50_000, -17_000, -24_000])
  // Moved to after both, it was never in them, so it is money he spent since.
  await buy(9000, '2026-12-18', { id: taxi.id })
  expect([await everyday(), await amountOf(c), await amountOf(second)]).toEqual([41_000, -17_000, -33_000])
})

test('each pot has counts of its own, and a starting balance is one', async () => {
  const { taxi, c } = await counted()
  const qi = await newPlace('QI Card')
  const start = await count(200_000, '2026-12-17', qi)
  at('12-18T08:00')
  await buy(5000, '2026-12-03', { id: taxi.id, paid_from: qi.id }) // it was paid by card, before both
  expect(await potsNow()).toEqual({ everyday: 83_000, [qi.id]: 200_000 })
  expect([await amountOf(c), await amountOf(start)]).toEqual([-17_000, 205_000])
  await buy(5000, '2026-12-18', { id: taxi.id, paid_from: qi.id })
  expect(await potsNow()).toEqual({ everyday: 83_000, [qi.id]: 195_000 })
  expect(await amountOf(start)).toBe(200_000)
})

test('dollars: a place that counts dollars keeps its cents', async () => {
  const bank = await newPlace('Dollars', 'USD')
  at('12-05T08:00')
  const bought = await buy(12.35, '2026-12-05', { currency: 'USD', paid_from: bank.id })
  at('12-10T08:00')
  const c = await count(987.65, '2026-12-10', bank)
  expect(await amountOf(c)).toBe(1000)
  at('12-11T08:00')
  await buy(12.45, '2026-12-05', { id: bought.id, currency: 'USD' })
  expect(await potsNow()).toMatchObject({ [bank.id]: 987.65 })
  expect(await db.moves.get(c.id)).toMatchObject({ amount: 1000.1, amount_iqd: 1_500_150, currency: 'USD', fx_rate: 1500 })
})

test('money received and moves to and from savings work the same way', async () => {
  const { c } = await counted()
  const qi = await newPlace('QI Card')
  const pay = (await listRecords('income'))[0]
  await saveRecord('income', { ...pay, amount: 90_000, amount_iqd: 90_000 })
  expect([await everyday(), await amountOf(c)]).toEqual([83_000, -2000])
  await deleteRecord('income', pay.id)
  expect([await everyday(), await amountOf(c)]).toEqual([83_000, 88_000])
  await restoreRecord('income', pay)
  expect([await everyday(), await amountOf(c)]).toEqual([83_000, -12_000])

  const moved = await recordMove({ type: 'to_savings', place: qi, amount: 20_000, note: '', usdToIqd: 1500, date: '2026-12-17' })
  at('12-18T08:00')
  const second = await count(60_000, '2026-12-18')
  await deleteRecord('moves', moved.id)
  expect(await potsNow()).toEqual({ everyday: 60_000, [qi.id]: 0 })
  expect(await amountOf(second)).toBe(-23_000)
  await restoreRecord('moves', moved)
  expect(await potsNow()).toEqual({ everyday: 60_000, [qi.id]: 20_000 })
  expect(await amountOf(second)).toBe(-3000)
})

test('deleting an older count leaves a later one right, and deleting the last takes it back', async () => {
  const { c } = await counted()
  const second = await count(50_000, '2026-12-17')
  at('12-18T08:00')
  await deleteRecord('moves', c.id)
  expect([await everyday(), await amountOf(second)]).toEqual([50_000, -45_000])
  await restoreRecord('moves', c)
  expect([await everyday(), await amountOf(second), await amountOf(c)]).toEqual([50_000, -33_000, -12_000])
  await deleteRecord('moves', second.id)
  expect(await everyday()).toBe(83_000)
})

test('a count that matched is one too', async () => {
  await received(100_000, '2026-12-01')
  at('12-10T08:00')
  const c = await count(100_000, '2026-12-10')
  expect(await amountOf(c)).toBe(0)
  at('12-17T08:00')
  await buy(5000, '2026-12-09')
  expect([await everyday(), await amountOf(c)]).toEqual([100_000, 5000])
})

test('undoing a payment puts back what paying it changed', async () => {
  const { c } = await counted()
  const bill = await saveRecord('recurring', { name: 'Internet', category: 'Bills', amount: 25_000, varies: false, currency: 'IQD', every_months: 1, due_day: 5, next_due: '2026-12-05', pay_from: 'everyday', active: true })
  const paid = await payRecurring(bill.id, { amount: 25_000, date: '2026-12-05', fxRate: 1 })
  expect([await everyday(), await amountOf(c)]).toEqual([83_000, 13_000])
  await undoPayment(bill, paid.id)
  expect([await everyday(), await amountOf(c)]).toEqual([83_000, -12_000])
})

test('a payment deleted long after the count leaves the counted balance alone, inside a transaction around it too', async () => {
  const bill = await saveRecord('recurring', { name: 'Internet', category: 'Bills', amount: 25_000, varies: false, currency: 'IQD', every_months: 1, due_day: 5, next_due: '2026-12-05', pay_from: 'everyday', active: true })
  const paid = await payRecurring(bill.id, { amount: 25_000, date: localDate(), fxRate: 1 })
  vi.setSystemTime(Date.now() + 3 * 86_400_000)
  const { everyday } = await potsNow()
  await saveRecord('moves', { date: localDate(), type: 'update', savings_id: null, amount: -4000, currency: 'IQD', fx_rate: 1, amount_iqd: -4000, note: 'Balance update' })
  vi.setSystemTime(Date.now() + 3 * 86_400_000)
  const was = (await getReceipt(paid.id))!
  const tables = ['receipts', 'items', 'recurring', ...COUNT_TABLES]
  await db.transaction('rw', tables, () => deleteReceipt(paid.id))
  expect((await potsNow()).everyday).toBe(everyday - 4000)
  await db.transaction('rw', tables, () => restoreReceipt(was))
  expect((await potsNow()).everyday).toBe(everyday - 4000)
  await undoPayment(bill, paid.id) // Undo, tapped after a count
  expect((await potsNow()).everyday).toBe(everyday - 4000)
})

test('missing money shrinks by just what was written down later, and a starting balance stays out of it', async () => {
  const { c } = await counted()
  const missing = async () => unexplainedIn('2026-12', await listRecords('moves'), await listRecords('income') as Income[])
  expect(await missing()).toBe(-12_000)
  await buy(4000, '2026-12-08')
  expect(await missing()).toBe(-8000)
  const qi = await newPlace('QI Card')
  await count(200_000, '2026-12-17', qi)
  at('12-18T08:00')
  await buy(6000, '2026-12-12', { paid_from: qi.id })
  expect([await missing(), (await potsNow())[qi.id]]).toEqual([-8000, 200_000])
  // The first balance of all is a start as well.
  await deleteRecord('income', (await listRecords('income'))[0].id)
  expect([await missing(), await everyday(), await amountOf(c)]).toEqual([0, 83_000, 92_000])
})

test('debts: "Already counted" stays, a chosen pot moves money now, and only what was in the count corrects it', async () => {
  await received(100_000, '2026-12-01')
  at('12-03T08:00')
  const lend = (amount: number, date: string, paid_from: string, person = 'Ali') =>
    ({ date, person, type: 'lent' as const, amount, currency: 'IQD' as const, due: null, paid_from, note: '', usdToIqd: 1500 })
  const { saved: old } = await saveDebt(lend(10_000, '2026-12-03', 'everyday'))
  at('12-10T08:00')
  const c = await count(83_000, '2026-12-10')
  at('12-17T08:00')

  // Written down late: the form starts at "Already counted", which moves nothing.
  expect(startsIn('2026-12-04', lastCorrection(await listRecords('moves')))).toBe('')
  await saveDebt(lend(6000, '2026-12-04', '', 'Omar'))
  expect([await everyday(), await amountOf(c)]).toEqual([83_000, -7000])
  // He says it comes out of everyday money all the same: then it does, once.
  const { saved: chosen, undo } = await saveDebt(lend(6000, '2026-12-04', 'everyday', 'Sara'))
  expect([await everyday(), await amountOf(c)]).toEqual([77_000, -7000])
  const { undo: undoEdit } = await saveDebt({ ...lend(8000, '2026-12-04', 'everyday', 'Sara'), existing: chosen })
  expect([await everyday(), await amountOf(c)]).toEqual([75_000, -7000])
  await undoEdit()
  await undo()
  expect([await everyday(), await amountOf(c)]).toEqual([83_000, -7000])

  // One that was there when he counted.
  const edit = await saveDebt({ ...lend(15_000, '2026-12-03', 'everyday'), existing: old })
  expect([await everyday(), await amountOf(c)]).toEqual([83_000, -2000])
  await edit.undo()
  expect([await everyday(), await amountOf(c)]).toEqual([83_000, -7000])
  const back = await deleteDebt(old)
  expect([await everyday(), await amountOf(c)]).toEqual([83_000, -17_000])
  await back()
  expect([await everyday(), await amountOf(c)]).toEqual([83_000, -7000])
})

test('it says why the balance stays, and only then', async () => {
  const { taxi } = await counted()
  const edited = await buy(7000, '2026-12-03', { id: taxi.id })
  const receipt = (row: typeof taxi) => ({ table: 'receipts' as const, row })
  expect(await whyItStays({ before: receipt(taxi), after: receipt(edited) })).toBe('Everyday money stays the same: you counted it on 10 Dec.')
  expect(await whyItStays({ before: receipt(edited) })).toBe('Everyday money stays the same: you counted it on 10 Dec.')
  expect(await whyItStays({ before: receipt(edited), after: receipt({ ...edited, note: 'at night' }) })).toBeUndefined()
  expect(await whyItStays({ before: receipt(edited), after: receipt({ ...edited, date: '2026-12-15' }) })).toBeUndefined() // it does move
  expect(await whyItStays({ after: receipt(await buy(1000, '2026-12-17')) })).toBeUndefined()

  const qi = await newPlace('QI Card')
  await count(200_000, '2026-12-17', qi)
  at('12-17T09:00')
  const byCard = await buy(6000, '2026-12-12', { paid_from: qi.id })
  expect(await whyItStays({ after: receipt(byCard) })).toBe('QI Card stays the same: you updated its balance today.')
})

test('a bill that was marked Paid by mistake before a count is due again, and the counted balance stays, also after Undo', async () => {
  await received(100_000, '2026-12-01')
  const bill = await saveRecord('recurring', {
    name: 'Generator', category: 'Bills', amount: 20_000, varies: false, currency: 'IQD', every_months: 1, due_day: 5, next_due: '2026-12-05', pay_from: 'everyday', active: true,
  })
  at('12-05T08:00')
  const paid = await payRecurring(bill.id, { amount: 20_000, date: '2026-12-05', fxRate: 1 })
  at('12-10T08:00')
  await count(95_000, '2026-12-10') // it was never paid
  at('12-17T08:00')
  const before = (await getReceipt(paid.id))!
  const change = await removeReceipt(paid)
  expect(change).toMatchObject({ kind: 'back', due: '2026-12-05' })
  expect(await everyday()).toBe(95_000)
  expect(unexplainedIn('2026-12', await listRecords('moves'), await listRecords('income'))).toBe(-5000)
  await undoRemove(before, change)
  expect(await everyday()).toBe(95_000)
  expect((await db.recurring.get(bill.id))!.next_due).toBe('2027-01-05')
})
