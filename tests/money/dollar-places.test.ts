import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { saveRecord } from '../../src/db/records'
import type { Receipt, SavingsPlace } from '../../src/domain/types'
import { saveDebt } from '../../src/money/debt-actions'
import { describeDebt, plain } from '../../src/money/debt-words'
import { recordMove } from '../../src/money/moves'
import { payRecurring } from '../../src/money/payments'
import { saveSettings } from '../../src/settings'
import { syncNow } from '../../src/sync/sync'
import { Google } from '../apps-script/google'
import { buy, potsNow } from './money-now'

let bank: SavingsPlace, safe: SavingsPlace
const rate = (usdToIqd: number | null) => saveSettings({ usdToIqd })
const dollars = async () => (await potsNow())[bank.id]
beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  rate(1500)
  bank = await saveRecord('savings', { name: 'Dollars', currency: 'USD', goal: null, archived: false })
  safe = await saveRecord('savings', { name: 'Safe', currency: 'IQD', goal: null, archived: false })
  await recordMove({ type: 'update', place: bank, amount: 1000, note: 'Starting balance', usdToIqd: 1500, date: '2026-12-01' })
  await recordMove({ type: 'update', place: safe, amount: 1_000_000, note: 'Starting balance', usdToIqd: 1500, date: '2026-12-01' })
})
afterEach(() => { vi.unstubAllGlobals() })

test('dollars out of a dollar place are those dollars at every rate', async () => {
  await buy(12.35, '2026-12-05', { currency: 'USD', paid_from: bank.id })
  await buy(-2.35, '2026-12-06', { currency: 'USD', paid_from: bank.id }) // a refund
  for (const r of [1500, 1300, 1475.5, 1620, null]) {
    rate(r)
    expect(await dollars()).toBe(990)
  }
})

test('dinars out of a dollar place keep the rate of the day they were paid', async () => {
  const lunch = await buy(15_000, '2026-12-05', { paid_from: bank.id })
  expect(lunch).toMatchObject({ fx_rate: 1500, items_total: 15_000 })
  expect(await db.items.toArray()).toMatchObject([{ amount_iqd: 15_000 }])
  rate(1200)
  await buy(12_000, '2026-12-08', { paid_from: bank.id })
  for (const r of [1200, 1300, 1700]) {
    rate(r)
    expect(await dollars()).toBe(980)
  }
  // Corrected later, it still has the rate of its own day.
  expect(await buy(30_000, '2026-12-05', { id: lunch.id })).toMatchObject({ fx_rate: 1500, paid_from: bank.id })
  expect(await dollars()).toBe(970)
  // Paid from somewhere else after all.
  expect(await buy(30_000, '2026-12-05', { id: lunch.id, paid_from: safe.id })).toMatchObject({ fx_rate: 1 })
  expect(await potsNow()).toEqual({ everyday: 0, [bank.id]: 990, [safe.id]: 970_000 })
})

test('one saved before the rate was kept counts at the rate of now, until it is saved again', async () => {
  const old = await buy(15_000, '2026-12-05', { paid_from: bank.id })
  await db.receipts.update(old.id, { fx_rate: 1 } satisfies Partial<Receipt>)
  expect(await dollars()).toBe(990)
  rate(1200)
  expect(await dollars()).toBe(987.5)
  await buy(15_000, '2026-12-05', { id: old.id })
  rate(1500)
  expect(await dollars()).toBe(987.5)
})

test('dollars out of everyday money or a dinar place keep their own rate', async () => {
  await buy(10, '2026-12-05', { currency: 'USD' })
  await buy(10, '2026-12-05', { currency: 'USD', paid_from: safe.id })
  for (const r of [1500, 1300, 1700]) {
    rate(r)
    expect(await potsNow()).toEqual({ everyday: -15_000, [bank.id]: 1000, [safe.id]: 985_000 })
  }
})

test('without a rate dinars are not taken out of a dollar place, and nothing is saved', async () => {
  rate(null)
  await expect(buy(15_000, '2026-12-05', { paid_from: bank.id })).rejects.toThrow('Set the USD → IQD rate in Settings first')
  const bill = await saveRecord('recurring', { name: 'Internet', category: 'Bills', amount: 45_000, varies: false, currency: 'IQD', every_months: 1, due_day: 5, next_due: '2026-12-05', pay_from: bank.id, active: true })
  await expect(payRecurring(bill.id, { amount: 45_000, date: '2026-12-05', fxRate: 1 })).rejects.toThrow('rate')
  expect([await db.receipts.count(), (await db.recurring.get(bill.id))!.next_due]).toEqual([0, '2026-12-05'])
  rate(1500)
  expect(await payRecurring(bill.id, { amount: 45_000, date: '2026-12-05', fxRate: 1 })).toMatchObject({ fx_rate: 1500, paid_from: bank.id })
  rate(1300)
  expect(await dollars()).toBe(970)
})

test('a dinar debt out of a dollar place keeps its rate too', async () => {
  const lent = { date: '2026-12-05', person: 'Ali', type: 'lent' as const, amount: 30_000, currency: 'IQD' as const, due: null, paid_from: bank.id, note: '', usdToIqd: 1500 }
  const { saved } = await saveDebt(lent)
  expect(saved).toMatchObject({ fx_rate: 1500, amount_iqd: 30_000 })
  rate(1200)
  expect(await dollars()).toBe(980)
  // The sentence before saving says what the balance then does.
  const edit = { ...lent, existing: saved, amount: 45_000, usdToIqd: 1200 }
  expect(plain(describeDebt({ debts: [saved], places: [bank, safe], usdToIqd: 1200 }, edit)!.words)).toContain('Dollars goes down by $10.00.')
  await saveDebt(edit)
  expect(await dollars()).toBe(970)
  await saveDebt({ ...lent, type: 'got_back', amount: 45_000, usdToIqd: 1200 })
  rate(1500)
  expect(await dollars()).toBe(1007.5) // $30.00 went out and $37.50 came back
})

test('the rate goes through the Sheet and back with the script as it is', async () => {
  saveSettings({ apiUrl: 'https://example.invalid/exec', token: 'secret' })
  vi.stubGlobal('fetch', new Google().fetch)
  await buy(15_000, '2026-12-05', { paid_from: bank.id })
  await saveDebt({ date: '2026-12-05', person: 'Ali', type: 'lent', amount: 30_000, currency: 'IQD', due: null, paid_from: bank.id, note: '', usdToIqd: 1500 })
  await syncNow()
  await db.delete()
  await db.open()
  rate(1200)
  await syncNow()
  expect(await db.items.toArray()).toMatchObject([{ amount_iqd: 15_000 }])
  expect(await dollars()).toBe(970)
})
