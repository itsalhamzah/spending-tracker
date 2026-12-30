import 'fake-indexeddb/auto'
import { Blob as NodeBlob } from 'node:buffer'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { addMissing, makeCopy, readCopy } from '../../src/backup/backup'
import { db } from '../../src/db/db'
import { deleteRecord, listRecords, restoreRecord, saveRecord } from '../../src/db/records'
import { localDate } from '../../src/domain/dates'
import { formatAmount, toIqd } from '../../src/domain/money'
import type { MoveType, SavingsPlace } from '../../src/domain/types'
import { unexplainedIn } from '../../src/insights/unexplained'
import { moneyByMonth, totalMoney, yearMoney } from '../../src/insights/year'
import { formatRate, isFar, meantDinars, MIN_SENSIBLE_RATE, priceOf, rateToOffer } from '../../src/money/exchange'
import { RATE_MESSAGE, recordMove } from '../../src/money/moves'
import { loadSettings, saveSettings } from '../../src/settings'
import { syncNow } from '../../src/sync/sync'
import { Google } from '../apps-script/google'
import { potsNow } from './money-now'

let bank: SavingsPlace, safe: SavingsPlace
const rate = (usdToIqd: number | null) => saveSettings({ usdToIqd })
const move = (type: MoveType, amount: number, iqd?: number, newRate?: number) =>
  recordMove({ type, place: bank, amount, note: '', usdToIqd: loadSettings().usdToIqd, date: localDate(), iqd, newRate })
/** Everyday money counted by hand, as the screen saves it: the difference from what the app thought. */
async function count(actual: number) {
  const diff = actual - (await potsNow()).everyday
  return saveRecord('moves', { date: localDate(), type: 'update', savings_id: null, amount: diff, currency: 'IQD', fx_rate: 1, amount_iqd: diff, note: 'Balance update' })
}
const clock = (iso: string) => vi.setSystemTime(new Date(iso))

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  vi.useFakeTimers({ toFake: ['Date'] })
  clock('2026-12-01T12:00:00+03:00')
  rate(1520)
  bank = await saveRecord('savings', { name: 'Dollars', currency: 'USD', goal: null, archived: false })
  safe = await saveRecord('savings', { name: 'Safe', currency: 'IQD', goal: null, archived: false })
  await saveRecord('income', { date: '2026-12-01', amount: 2_000_000, currency: 'IQD', fx_rate: 1, amount_iqd: 2_000_000, note: 'Salary' })
  clock('2026-12-02T12:00:00+03:00')
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

test.each([
  [500, undefined, 1520, 1520], // left alone
  [500, 760_000, 1520, 1520], // typed the same
  [33.33, 50_662, 1520, 1520], // 50,661.6 rounded: still the rate in Settings
  [500, 840_000, 1520, 1680], [500, 840_000, null, 1680], [300, 505_000, 1520, 505_000 / 300],
  [500, undefined, null, null], [500, undefined, 0, null], [500, 0, null, null], [0, 0, 1520, 1520], [0, 5, null, null],
])('$%s for %s dinars with %s in Settings is saved at %s', (amount, iqd, set, price) => { expect(priceOf(amount, iqd, set)).toBe(price) })

test('the saved rate always gives back the very dinars that were typed, also with the 15 digits a spreadsheet may keep', () => {
  for (let i = 1; i <= 20_000; i++) {
    const amount = ((i * 7919) % 1_000_000 + 1) / 100, iqd = 250 * (((i * 104_729) % 40_000) + 1)
    const price = priceOf(amount, iqd, 1520)!
    expect(toIqd(amount, 'USD', price)).toBe(iqd)
    expect(toIqd(amount, 'USD', Number(price.toPrecision(15)))).toBe(iqd)
  }
})

test.each([
  [1680, 1520, false], [1900, 1520, false], [1901, 1520, true], [1140, 1520, false], [1139, 1520, true], [168, 1520, true], [16_800, 1520, true],
  // Without a rate in Settings only a senseless price is asked about.
  [1680, null, false], [16_800, null, false], [100, null, false], [1.68, null, true],
])('a price of %s with %s in Settings is far off: %s', (price, set, far) => { expect(isFar(price, set)).toBe(far) })

test.each([
  [500, 84_000, 1520, 840_000], [500, 8_400_000, 1520, 840_000], [500, 840, 1520, 840_000], [500, 8400, 1520, 840_000], [500, 840_000_000, 1520, 840_000],
  [500, 480_000, 1520, null], // the same digits with other zeros don't make it right
  [0.5, 8405, 1520, null], // 840.5 dinars don't exist
  [500, 840, null, null],
])('for $%s, %s with %s in Settings most likely means %s', (amount, iqd, set, meant) => { expect(meantDinars(amount, iqd, set)).toBe(meant) })

test.each([
  [1680, 1520, 1680], [505_000 / 300, 1520, 1683.33], [1535.2, 1520, 1535.2], [1504.8, 1520, 1504.8], [1535.1, 1520, null], [1505, 1520, null], [1520, 1520, null],
  [1680, null, 1680], [MIN_SENSIBLE_RATE - 1, null, null],
])('a price of %s with %s in Settings is offered as the rate %s', (price, set, offered) => {
  expect(rateToOffer(price, set)).toBe(offered)
  if (offered) expect(formatRate(offered).replace(',', '')).toBe(String(offered)) // what the tick says is what is saved
})

test('the dinars that changed hands leave everyday money, and the place has the dollars', async () => {
  expect(await move('to_savings', 500, 840_000)).toMatchObject({ amount: 500, currency: 'USD', fx_rate: 1680, amount_iqd: 840_000 })
  expect(await potsNow()).toEqual({ everyday: 1_160_000, [bank.id]: 500, [safe.id]: 0 })
  expect(await move('from_savings', 200.5, 330_000)).toMatchObject({ amount: 200.5, fx_rate: 330_000 / 200.5, amount_iqd: 330_000 })
  expect(await potsNow()).toEqual({ everyday: 1_490_000, [bank.id]: 299.5, [safe.id]: 0 })
})

test('left alone it is saved exactly as before', async () => {
  expect(await move('to_savings', 33.33)).toMatchObject({ amount: 33.33, currency: 'USD', fx_rate: 1520, amount_iqd: 50_662 })
  expect(await move('to_savings', 33.33, 50_662)).toMatchObject({ fx_rate: 1520, amount_iqd: 50_662 })
  expect(await recordMove({ type: 'to_savings', place: safe, amount: 50_000, note: '', usdToIqd: 1520, date: '2026-12-02', iqd: 1 })).toMatchObject({ amount: 50_000, fx_rate: 1, amount_iqd: 50_000 })
})

test('another rate in Settings later changes neither side of it', async () => {
  await move('to_savings', 500, 840_000)
  await move('from_savings', 100, 170_000)
  await move('to_savings', 10)
  const moves = await db.moves.toArray()
  for (const r of [1300, 1475.5, 1900, null]) {
    rate(r)
    expect(await potsNow()).toEqual({ everyday: 2_000_000 - 840_000 + 170_000 - 15_200, [bank.id]: 410, [safe.id]: 0 })
  }
  expect(await db.moves.toArray()).toEqual(moves)
})

test('without a rate in Settings the dinars are enough, and everything else still asks for it', async () => {
  rate(null)
  await expect(move('to_savings', 500)).rejects.toThrow(RATE_MESSAGE)
  await expect(move('update', 500)).rejects.toThrow(RATE_MESSAGE)
  expect(await db.moves.count()).toBe(0)
  expect(await move('to_savings', 500, 840_000)).toMatchObject({ fx_rate: 1680, amount_iqd: 840_000 })
  expect(await potsNow()).toEqual({ everyday: 1_160_000, [bank.id]: 500, [safe.id]: 0 })
  expect(loadSettings().usdToIqd).toBeNull()
})

test.each([0, -5000, NaN])('%s dinars are refused, and nothing is saved', async (iqd) => {
  await expect(move('to_savings', 500, iqd, 1680)).rejects.toThrow('Check the amount')
  expect(await db.moves.count()).toBe(0)
  expect(loadSettings().usdToIqd).toBe(1520)
})

test('the price becomes the rate only when he wants that, with its day, and Undo leaves the rate', async () => {
  await move('to_savings', 500, 840_000)
  expect(loadSettings().usdToIqd).toBe(1520)
  const saved = await move('to_savings', 500, 840_000, 1680)
  expect(loadSettings()).toMatchObject({ usdToIqd: 1680, rateSetOn: '2026-12-02' })
  await deleteRecord('moves', saved.id)
  expect(loadSettings().usdToIqd).toBe(1680)
  expect(await potsNow()).toEqual({ everyday: 1_160_000, [bank.id]: 500, [safe.id]: 0 })
})

test('Undo and Undo of that give both balances back, whatever the rate is by then', async () => {
  const saved = await move('to_savings', 500, 840_000)
  rate(1300)
  await deleteRecord('moves', saved.id)
  expect(await potsNow()).toEqual({ everyday: 2_000_000, [bank.id]: 0, [safe.id]: 0 })
  await restoreRecord('moves', saved)
  expect(await potsNow()).toEqual({ everyday: 1_160_000, [bank.id]: 500, [safe.id]: 0 })
  expect(await db.moves.get(saved.id)).toMatchObject({ fx_rate: 1680, amount_iqd: 840_000 })
})

test('a cash count after it finds nothing missing, and before this it did', async () => {
  await move('to_savings', 500, 840_000)
  clock('2026-12-05T12:00:00+03:00')
  await count(1_160_000)
  expect(unexplainedIn('2026-12', await listRecords('moves'), await listRecords('income'))).toBe(0)
  // At the rate in Settings the same count says that 80,000 went missing.
  await db.moves.clear()
  await move('to_savings', 500)
  clock('2026-12-06T12:00:00+03:00')
  await count(1_160_000)
  expect(unexplainedIn('2026-12', await listRecords('moves'), await listRecords('income'))).toBe(-80_000)
})

test('deleted after a count, it changes that count by the dinars that changed hands, and what was counted stays', async () => {
  const bought = await move('to_savings', 500, 840_000)
  clock('2026-12-05T12:00:00+03:00')
  const counted = await count(1_150_000) // 10,000 went missing
  clock('2026-12-06T12:00:00+03:00')
  const sold = await move('from_savings', 100, 170_000)
  rate(1300)

  await deleteRecord('moves', bought.id)
  expect(await db.moves.get(counted.id)).toMatchObject({ amount: -850_000, amount_iqd: -850_000 })
  expect(await potsNow()).toEqual({ everyday: 1_320_000, [bank.id]: -100, [safe.id]: 0 })
  await restoreRecord('moves', bought)
  expect(await db.moves.get(counted.id)).toMatchObject({ amount: -10_000, amount_iqd: -10_000 })
  // One from after the count leaves it alone.
  await deleteRecord('moves', sold.id)
  expect(await db.moves.get(counted.id)).toMatchObject({ amount: -10_000 })
  expect(await potsNow()).toEqual({ everyday: 1_150_000, [bank.id]: 500, [safe.id]: 0 })
})

test('in the year it is neither spent nor received, and total money has the real dinars and the dollars at the rate of now', async () => {
  await move('to_savings', 500, 840_000)
  const [moves, income, savings] = [await listRecords('moves'), await listRecords('income'), await listRecords('savings')]
  expect(yearMoney(moneyByMonth([], income, moves), 2026)).toMatchObject({ in_iqd: 2_000_000, out_iqd: 0, unexplained_iqd: 0, kept_iqd: 2_000_000 })
  const now = (usdToIqd: number) => totalMoney({ receipts: [], income, moves, savings, debts: [] }, 2026, '2026-12-31', usdToIqd).at(-1)!.total_iqd
  expect([now(1520), now(1680)]).toEqual([1_920_000, 2_000_000])
})

test('through the Sheet and back both sides are the same, with the script as it is', async () => {
  saveSettings({ apiUrl: 'https://example.invalid/exec', token: 'secret' })
  const google = new Google()
  vi.stubGlobal('fetch', google.fetch)
  const odd = await move('to_savings', 333.33, 561_250) // 1683.7668…
  await move('from_savings', 12.5, 21_000)
  await move('to_savings', 33.33)
  await syncNow()
  const header = google.tab('Moves').rows[0], row = google.row('Moves', odd.id)!
  expect(header).toEqual(['id', 'date', 'type', 'savings_id', 'amount', 'currency', 'fx_rate', 'amount_iqd', 'note', 'created_at', 'updated_at']) // no new column
  expect([row[header.indexOf('amount')], row[header.indexOf('fx_rate')], row[header.indexOf('amount_iqd')]]).toEqual([333.33, 561_250 / 333.33, 561_250])

  const before = (await db.moves.toArray()).map(({ sync_status: _s, ...m }) => m)
  const pots = await potsNow()
  await db.delete()
  await db.open()
  rate(1300) // the new phone has another rate
  await syncNow()
  expect((await db.moves.toArray()).map(({ sync_status: _s, ...m }) => m)).toEqual(before)
  expect(await potsNow()).toEqual(pots)
  expect(pots).toEqual({ everyday: 2_000_000 - 561_250 + 21_000 - 50_662, [bank.id]: 354.16, [safe.id]: 0 })

  // Dollars corrected by hand in the Sheet keep the price they were bought at.
  google.type('Moves', odd.id, 'amount', 666.66)
  await syncNow()
  expect(await db.moves.get(odd.id)).toMatchObject({ amount: 666.66, amount_iqd: 1_122_500 })
})

test('it comes back from the copy file as it was', async () => {
  await move('to_savings', 333.33, 561_250)
  const before = await db.moves.toArray(), pots = await potsNow()
  const file = await makeCopy()
  expect(file).toBeInstanceOf(NodeBlob)
  await db.delete()
  await db.open()
  rate(1300)
  await addMissing(readCopy(await file.text()))
  expect(await db.moves.toArray()).toEqual(before)
  expect(await potsNow()).toEqual(pots)
})

test('moves from before this keep what they were saved with', async () => {
  const old = await saveRecord('moves', { date: '2026-11-01', type: 'to_savings', savings_id: bank.id, amount: 100, currency: 'USD', fx_rate: 1310, amount_iqd: 131_000, note: '' })
  rate(1680)
  expect(await potsNow()).toEqual({ everyday: 1_869_000, [bank.id]: 100, [safe.id]: 0 })
  expect(await db.moves.get(old.id)).toEqual(old)
  expect(formatAmount(old.amount_iqd, 'IQD')).toBe('131,000 IQD')
})
