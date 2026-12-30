import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { listRecords, saveRecord } from '../../src/db/records'
import { deleteReceipt, listReceipts } from '../../src/db/repo'
import type { SavingsPlace } from '../../src/domain/types'
import { recordMove } from '../../src/money/moves'
import { movedBack, moveOldPurchases, oldPurchases, planOldPurchases } from '../../src/money/old-purchases'
import { payRecurring } from '../../src/money/payments'
import { saveSettings } from '../../src/settings'
import { buy, potsNow } from './money-now'

let card: SavingsPlace
const qi = { payment_method: 'qi', paid_from: 'everyday' } as const
const day = (date: string) => vi.setSystemTime(new Date(`${date}T09:00:00Z`))
const found = async (place = card) => oldPurchases(place, await listReceipts())
const rows = async () => JSON.stringify([await db.receipts.orderBy('id').toArray(), await db.moves.orderBy('id').toArray()]
  .map((t) => t.map(({ updated_at: _u, sync_status: _s, ...r }) => r)))
/** What the sheet shows before the button, which must be what the button then does. */
async function planned(place: SavingsPlace, ids: string[]) {
  const [moves, places, now] = [await listRecords('moves'), await listRecords('savings'), await potsNow()]
  const { net } = planOldPurchases(place, (await found(place)).filter((r) => ids.includes(r.id)), moves, places, 1500)
  return Object.fromEntries(Object.entries(now).map(([pot, b]) => [pot, b + (net.get(pot) ?? 0)]))
}

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  saveSettings({ usdToIqd: 1500 })
  vi.useFakeTimers({ toFake: ['Date'] })
  day('2026-12-01')
  card = await saveRecord('savings', { name: 'QI Card', currency: 'IQD', goal: null, archived: false })
  await recordMove({ type: 'update', place: card, amount: 500_000, note: 'Starting balance', usdToIqd: 1500, date: '2026-12-01' })
  day('2026-12-05')
})
afterEach(() => { vi.useRealTimers() })

test('finds what was paid by the way of the place and taken from everyday money', async () => {
  const taxi = await buy(5000, '2026-12-05', qi)
  const refund = await buy(-2000, '2026-12-04', qi)
  await buy(1000, '2026-12-05', { payment_method: 'cash' })
  await buy(1000, '2026-12-05', { payment_method: 'fib', paid_from: 'everyday' })
  await buy(1000, '2026-12-05', { payment_method: 'qi', paid_from: card.id })
  await deleteReceipt((await buy(1000, '2026-12-05', qi)).id)
  // A regular payment has its own "Paid from", and only takes the usual way of paying.
  saveSettings({ defaultPayment: 'qi' })
  const bill = await saveRecord('recurring', { name: 'Internet', category: 'Bills', amount: 25_000, varies: false, currency: 'IQD', every_months: 1, due_day: 5, next_due: '2026-12-05', pay_from: 'everyday', active: true })
  await payRecurring(bill.id, { amount: 25_000, date: '2026-12-05', fxRate: 1 })
  expect((await found()).map((r) => r.id)).toEqual([taxi.id, refund.id])
  expect(await found({ ...card, name: 'Safe' })).toEqual([])
})

test('moves the chosen ones as it said, and Undo puts everything back', async () => {
  const a = await buy(5000, '2026-12-05', qi), b = await buy(-2000, '2026-12-04', qi), c = await buy(10, '2026-12-05', { ...qi, currency: 'USD' })
  await buy(7000, '2026-12-05', qi) // left as it is
  await db.receipts.toCollection().modify({ sync_status: 'synced' })
  const before = await rows(), ids = [a.id, b.id, c.id]
  expect(await potsNow()).toEqual({ everyday: -25_000, [card.id]: 500_000 })
  const said = await planned(card, ids)
  const { moved, undo } = await moveOldPurchases(card, ids)
  expect(moved).toBe(3)
  expect(await potsNow()).toEqual(said)
  expect(said).toEqual({ everyday: -7000, [card.id]: 482_000 })
  expect((await db.receipts.toArray()).filter((r) => r.sync_status === 'pending').map((r) => r.id).sort()).toEqual([...ids].sort())
  await undo()
  expect(await rows()).toBe(before)
})

test('one from before a count leaves that balance as it was counted', async () => {
  const early = await buy(9000, '2026-11-20', qi) // before the card's starting balance
  const late = await buy(4000, '2026-12-05', qi)
  day('2026-12-10')
  await saveRecord('moves', { date: '2026-12-10', type: 'update', savings_id: null, amount: 13_000, currency: 'IQD', fx_rate: 1, amount_iqd: 13_000, note: 'Balance update' }) // counted 0
  const before = await rows(), ids = [early.id, late.id]
  const said = await planned(card, ids)
  const { undo } = await moveOldPurchases(card, ids)
  expect(await potsNow()).toEqual({ everyday: 0, [card.id]: 496_000 })
  expect(said).toEqual({ everyday: 0, [card.id]: 496_000 })
  await undo()
  expect(await rows()).toBe(before)
})

test('one changed meanwhile is left alone, by the button and by Undo', async () => {
  const a = await buy(5000, '2026-12-05', qi), b = await buy(6000, '2026-12-05', qi)
  await buy(5000, '2026-12-05', { ...qi, id: a.id, payment_method: 'cash' })
  const { moved, undo } = await moveOldPurchases(card, [a.id, b.id, 'gone'])
  expect(moved).toBe(1)
  await deleteReceipt(b.id)
  await undo()
  expect(await potsNow()).toEqual({ everyday: -5000, [card.id]: 500_000 })
})

test('dinars to a dollar card take the rate of now, and without one nothing moves', async () => {
  const fib = await saveRecord('savings', { name: 'FIB', currency: 'USD', goal: null, archived: false })
  const old = await buy(15_000, '2026-12-05', { payment_method: 'fib', paid_from: 'everyday' })
  const bad = await buy(20, '2026-12-05', { payment_method: 'fib', paid_from: 'everyday', currency: 'USD' })
  const before = await rows()
  saveSettings({ usdToIqd: null })
  await expect(moveOldPurchases(fib, [bad.id, old.id])).rejects.toThrow('Set the USD → IQD rate in Settings first')
  expect(await rows()).toBe(before)
  saveSettings({ usdToIqd: 1500 })
  const { undo } = await moveOldPurchases(fib, [bad.id, old.id])
  saveSettings({ usdToIqd: 1200 })
  expect((await potsNow())[fib.id]).toBe(-30)
  await undo()
  expect(await rows()).toBe(before)
})

test('money already moved back by hand is found', async () => {
  const move = (type: 'from_savings' | 'to_savings', amount: number, date: string) => recordMove({ type, place: card, amount, note: '', usdToIqd: 1500, date })
  await move('from_savings', 3000, '2026-12-02')
  await move('from_savings', 5000, '2026-12-05')
  await move('to_savings', 1000, '2026-12-05')
  expect(movedBack(card, await listRecords('moves'), '2026-12-04')).toBe(5000)
})
