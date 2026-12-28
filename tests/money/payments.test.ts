import 'fake-indexeddb/auto'
import { beforeEach, expect, test } from 'vitest'
import { db } from '../../src/db/db'
import { saveRecord, type NewRecord } from '../../src/db/records'
import { endRecurring, payRecurring, skipRecurring, undoPayment } from '../../src/money/payments'

const rec = (over: Partial<NewRecord<'recurring'>> = {}): NewRecord<'recurring'> => ({
  name: 'Internet', category: 'Bills', amount: 25000, varies: false, currency: 'IQD', every_months: 1,
  due_day: 31, next_due: '2027-01-31', pay_from: 'everyday', active: true, ...over,
})

beforeEach(async () => {
  await db.delete()
  await db.open()
})

test('payRecurring records the payment and moves the due date', async () => {
  const r = await saveRecord('recurring', rec())
  const receipt = await payRecurring(r.id, { amount: 25000, date: '2027-01-30', fxRate: 1 })
  expect(receipt).toMatchObject({ store: 'Internet', source: 'recurring', recurring_id: r.id, paid_from: 'everyday', items_total: 25000, date: '2027-01-30' })
  const items = await db.items.where('receipt_id').equals(receipt.id).toArray()
  expect(items).toHaveLength(1)
  expect(items[0]).toMatchObject({ item: 'Internet', category: 'Bills', quantity: 1, unit: 'pc', unit_price: 25000, line_total: 25000 })
  const after = (await db.recurring.get(r.id))!
  expect(after.next_due).toBe('2027-02-28')
  expect(after.sync_status).toBe('pending')
})

test('a varying bill records the real amount; a one-time payment ends', async () => {
  const v = await saveRecord('recurring', rec({ varies: true, amount: 20000 }))
  const receipt = await payRecurring(v.id, { amount: 31500, date: '2027-01-31', fxRate: 1 })
  expect(receipt.items_total).toBe(31500)
  expect((await db.recurring.get(v.id))!.amount).toBe(20000)

  const once = await saveRecord('recurring', rec({ name: 'Fee', every_months: 0, currency: 'USD', amount: 10, pay_from: 'sav1', next_due: '2027-03-01', due_day: 1 }))
  const r2 = await payRecurring(once.id, { amount: 10, date: '2027-03-01', fxRate: 1500 })
  expect(r2).toMatchObject({ currency: 'USD', fx_rate: 1500, paid_from: 'sav1' })
  const after = (await db.recurring.get(once.id))!
  expect(after.active).toBe(false)
  expect(after.next_due).toBe('2027-03-01')
})

test('skip and end', async () => {
  const r = await saveRecord('recurring', rec())
  await skipRecurring(r.id)
  expect((await db.recurring.get(r.id))!.next_due).toBe('2027-02-28')
  expect(await db.receipts.count()).toBe(0)
  await endRecurring(r.id)
  expect((await db.recurring.get(r.id))!.active).toBe(false)
  const once = await saveRecord('recurring', rec({ every_months: 0 }))
  await skipRecurring(once.id)
  expect((await db.recurring.get(once.id))!.active).toBe(false)
})

test('unknown or deleted payments throw', async () => {
  await expect(payRecurring('nope', { amount: 1, date: '2027-01-01', fxRate: 1 })).rejects.toThrow('Payment not found')
  const r = await saveRecord('recurring', rec())
  await db.recurring.put({ ...r, deleted: true })
  await expect(skipRecurring(r.id)).rejects.toThrow('Payment not found')
  await expect(endRecurring(r.id)).rejects.toThrow('Payment not found')
})

test('payRecurring refuses an amount that is not above zero, and changes nothing', async () => {
  const r = await saveRecord('recurring', rec())
  for (const amount of [0, -5000, Number.NaN]) {
    await expect(payRecurring(r.id, { amount, date: '2027-01-30', fxRate: 1 })).rejects.toThrow('Check the amount')
  }
  await expect(payRecurring(r.id, { amount: 10, date: '2027-01-30', fxRate: 0 }).then(() => 'ok')).resolves.toBe('ok')
  const usd = await saveRecord('recurring', rec({ currency: 'USD', amount: 12.5 }))
  await expect(payRecurring(usd.id, { amount: 12.5, date: '2027-01-30', fxRate: 0 })).rejects.toThrow('Set the USD')
  expect(await db.receipts.count()).toBe(1)
  expect((await db.recurring.get(usd.id))!.next_due).toBe('2027-01-31')
})

test('a dollar payment is recorded in dollars at the rate given, and counts in IQD', async () => {
  const r = await saveRecord('recurring', rec({ name: 'Netflix', currency: 'USD', amount: 12.5, category: 'Bills' }))
  const receipt = await payRecurring(r.id, { amount: 12.5, date: '2027-01-30', fxRate: 1310 })
  expect(receipt).toMatchObject({ currency: 'USD', fx_rate: 1310, items_total: 12.5 })
  const [item] = await db.items.where('receipt_id').equals(receipt.id).toArray()
  expect(item).toMatchObject({ currency: 'USD', line_total: 12.5, amount_iqd: 16375 })
})

const synced = async (id: string) => {
  await db.recurring.update(id, { sync_status: 'synced' })
  return (await db.recurring.get(id))!
}
/** The payment without the two fields every write changes. */
const kept = async (id: string) => {
  const { updated_at: _u, sync_status: _s, ...rest } = (await db.recurring.get(id))!
  return rest
}

test('undoing a payment removes its receipt and puts the payment back as it was', async () => {
  const r = await saveRecord('recurring', rec())
  const before = await synced(r.id)
  const was = await kept(r.id)
  const receipt = await payRecurring(r.id, { amount: 25000, date: '2027-01-30', fxRate: 1 })
  await undoPayment(before, receipt.id)
  expect(await kept(r.id)).toEqual(was)
  expect(await db.receipts.get(receipt.id)).toMatchObject({ deleted: true, sync_status: 'pending' })
  expect(await db.items.count()).toBe(0)
})

test('undoing a one-time payment makes it active again', async () => {
  const once = await saveRecord('recurring', rec({ name: 'Fee', every_months: 0, next_due: '2027-03-01', due_day: 1 }))
  const receipt = await payRecurring(once.id, { amount: 25000, date: '2027-03-01', fxRate: 1 })
  expect((await db.recurring.get(once.id))!.active).toBe(false)
  await undoPayment(once, receipt.id)
  expect(await db.recurring.get(once.id)).toMatchObject({ active: true, next_due: '2027-03-01', created_at: once.created_at })
})

test('undo after a sync sends both changes to the Sheet again', async () => {
  const r = await saveRecord('recurring', rec())
  const before = await synced(r.id)
  const receipt = await payRecurring(r.id, { amount: 25000, date: '2027-01-30', fxRate: 1 })
  await synced(r.id)
  await db.receipts.update(receipt.id, { sync_status: 'synced' })
  await undoPayment(before, receipt.id)
  expect(await db.recurring.get(r.id)).toMatchObject({ next_due: '2027-01-31', sync_status: 'pending' })
  expect(await db.receipts.get(receipt.id)).toMatchObject({ deleted: true, sync_status: 'pending' })
})

test('undoing a skip puts the due date back and touches no receipt', async () => {
  const r = await saveRecord('recurring', rec())
  const paid = await payRecurring(r.id, { amount: 25000, date: '2027-01-30', fxRate: 1 })
  const before = (await db.recurring.get(r.id))!
  await skipRecurring(r.id)
  await undoPayment(before)
  expect((await db.recurring.get(r.id))!.next_due).toBe('2027-02-28')
  expect((await db.receipts.get(paid.id))!.deleted).toBe(false)
})
