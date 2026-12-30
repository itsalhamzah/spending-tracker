import 'fake-indexeddb/auto'
import { beforeEach, expect, test } from 'vitest'
import { db } from '../../src/db/db'
import { type NewRecord, saveRecord } from '../../src/db/records'
import { deleteReceipt } from '../../src/db/repo'
import { addDays, localDate } from '../../src/domain/dates'
import type { Receipt } from '../../src/domain/types'
import { byYear, lastPaid, pastPayments, usualAmount } from '../../src/money/past-payments'
import { payRecurring } from '../../src/money/payments'

const rec = (over: Partial<NewRecord<'recurring'>> = {}): NewRecord<'recurring'> => ({
  name: 'Power', category: 'Bills', amount: 25_000, varies: true, currency: 'IQD', every_months: 1,
  due_day: 5, next_due: '2026-01-05', pay_from: 'everyday', active: true, ...over,
})
const pay = (id: string, amount: number, date: string, fxRate = 1) => payRecurring(id, { amount, date, fxRate })

beforeEach(async () => {
  await db.delete()
  await db.open()
})

test('pastPayments has only what paid this one, newest first, without deleted ones', async () => {
  const power = await saveRecord('recurring', rec())
  const water = await saveRecord('recurring', rec({ name: 'Water' }))
  await pay(power.id, 20_000, '2026-01-05')
  await pay(power.id, 30_000, '2026-03-05')
  await pay(water.id, 9_000, '2026-02-05')
  await pay(power.id, 25_000, '2026-02-05')
  await deleteReceipt((await pay(power.id, 99_000, '2026-04-05')).id)
  expect((await pastPayments(power.id)).map((r) => r.items_total)).toEqual([30_000, 25_000, 20_000])
})

test('lastPaid is the last amount and its day, and nothing when that says little about the next one', async () => {
  const power = await saveRecord('recurring', rec())
  expect(await lastPaid(power)).toBeNull()
  await pay(power.id, 31_500, '2026-02-05')
  await pay(power.id, 20_000, '2026-01-05') // entered later, for an earlier day
  expect(await lastPaid(power)).toEqual({ amount: 31_500, date: '2026-02-05' })
  const back = await pay(power.id, 4_000, '2026-02-20')
  await db.receipts.update(back.id, { items_total: -4_000 }) // turned into a refund
  expect(await lastPaid(power)).toEqual({ amount: 31_500, date: '2026-02-05' })
  expect(await lastPaid({ ...power, currency: 'USD' })).toBeNull() // dinars are no start for dollars
  // This month, last month, and long ago: the newest one counts, wherever it is looked for first.
  const today = localDate()
  await pay(power.id, 40_000, today)
  await pay(power.id, 35_000, addDays(today, -20))
  expect(await lastPaid(power)).toEqual({ amount: 40_000, date: today })
})

const receipt = (over: Partial<Receipt>) => ({ date: '2026-01-05', items_total: 1000, currency: 'IQD', fx_rate: 1, ...over }) as Receipt

test('byYear adds up each year in its currency, or in dinars when there are two', () => {
  const years = byYear([
    receipt({ date: '2026-03-01', items_total: 20, currency: 'USD', fx_rate: 1500 }),
    receipt({ date: '2026-01-01', items_total: 25_000 }),
    receipt({ date: '2025-12-31', items_total: 10.1, currency: 'USD', fx_rate: 1400 }),
    receipt({ date: '2025-06-01', items_total: 10.2, currency: 'USD', fx_rate: 1300 }),
  ])
  expect(years.map((y) => [y.year, y.receipts.length, y.total])).toEqual([
    ['2026', 2, { amount: 55_000, currency: 'IQD' }],
    ['2025', 2, { amount: 20.3, currency: 'USD' }],
  ])
})

test('usualAmount looks at the last 12, leaves money back out and needs two', () => {
  expect(usualAmount([receipt({})])).toBeNull()
  expect(usualAmount([receipt({ items_total: 30_000 }), receipt({ items_total: -5_000 }), receipt({ items_total: 31_100 })]))
    .toEqual({ amount: 30_500, currency: 'IQD', count: 2 })
  const decades = [...Array.from({ length: 12 }, () => receipt({ items_total: 40_000 })), ...Array.from({ length: 300 }, () => receipt({ items_total: 2_000 }))]
  expect(usualAmount(decades)).toEqual({ amount: 40_000, currency: 'IQD', count: 12 })
  expect(usualAmount([receipt({ items_total: 10, currency: 'USD', fx_rate: 1500 }), receipt({ items_total: 10.25, currency: 'USD', fx_rate: 1500 })]))
    .toEqual({ amount: 10.13, currency: 'USD', count: 2 })
})
