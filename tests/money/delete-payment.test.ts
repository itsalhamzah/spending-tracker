import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { deleteRecord, type NewRecord, saveRecord } from '../../src/db/records'
import { getReceipt } from '../../src/db/repo'
import type { Receipt } from '../../src/domain/types'
import { setAsideFor } from '../../src/money/balances'
import { endRecurring, payRecurring, removeReceipt, skipRecurring, undoRemove } from '../../src/money/payments'

const rec = (over: Partial<NewRecord<'recurring'>> = {}): NewRecord<'recurring'> => ({
  name: 'Rent', category: 'Bills', amount: 300_000, varies: false, currency: 'IQD', every_months: 1,
  due_day: 1, next_due: '2027-01-01', pay_from: 'everyday', active: true, ...over,
})

beforeEach(async () => {
  await db.delete()
  await db.open()
  vi.useFakeTimers({ toFake: ['Date'] })
  at('2026-12-28')
})
afterEach(() => {
  vi.useRealTimers()
})
const at = (date: string, time = '12:00:00') => vi.setSystemTime(new Date(`${date}T${time}+03:00`))
const today = () => new Date().toISOString().slice(0, 10)
const pay = (id: string) => payRecurring(id, { amount: 300_000, date: today(), fxRate: 1 })
const payment = async (id: string) => (await db.recurring.get(id))!
const gone = async (r: Receipt) => (await db.receipts.get(r.id))!.deleted

describe('the payment that moved the date', () => {
  test('is due again, also days later and after a sync, and the Sheet hears of it', async () => {
    const r = await saveRecord('recurring', rec())
    const paid = await pay(r.id)
    await db.recurring.update(r.id, { sync_status: 'synced' })
    at('2027-01-05')
    expect(await removeReceipt(paid)).toMatchObject({ kind: 'back', due: '2027-01-01' })
    expect(await gone(paid)).toBe(true)
    expect(await payment(r.id)).toMatchObject({ next_due: '2027-01-01', active: true, sync_status: 'pending', created_at: r.created_at })
  })

  test.each([
    ['monthly on the 31st, over February', { due_day: 31, next_due: '2027-01-31' }, '2027-02-28'],
    ['monthly on the 31st, out of February', { due_day: 31, next_due: '2027-02-28' }, '2027-03-31'],
    ['on 29 February', { due_day: 29, next_due: '2028-02-29', every_months: 12 }, '2029-02-28'],
    ['every 2 months', { due_day: 15, next_due: '2026-12-15', every_months: 2 }, '2027-02-15'],
    ['yearly', { due_day: 5, next_due: '2027-01-05', every_months: 12 }, '2028-01-05'],
  ])('goes back to the very same day: %s', async (_, over, moved) => {
    const r = await saveRecord('recurring', rec(over))
    const paid = await pay(r.id)
    expect((await payment(r.id)).next_due).toBe(moved)
    await removeReceipt(paid)
    expect((await payment(r.id)).next_due).toBe(over.next_due)
  })

  test('Undo brings back the receipt and the later date, and keeps what was changed meanwhile', async () => {
    const r = await saveRecord('recurring', rec())
    const paid = await pay(r.id)
    const before = (await getReceipt(paid.id))!
    const change = await removeReceipt(paid)
    await db.recurring.update(r.id, { note: 'Block 4' })
    await undoRemove(before, change)
    expect(await getReceipt(paid.id)).toMatchObject({ receipt: { recurring_id: r.id, deleted: false }, items: [{ line_total: 300_000 }] })
    expect(await payment(r.id)).toMatchObject({ next_due: '2027-02-01', note: 'Block 4', sync_status: 'pending' })
  })

  test('a one-time payment is open again, and Undo ends it', async () => {
    const r = await saveRecord('recurring', rec({ name: 'Fee', every_months: 0 }))
    const paid = await pay(r.id)
    const before = (await getReceipt(paid.id))!
    const change = await removeReceipt(paid)
    expect(change).toMatchObject({ kind: 'back', due: '2027-01-01' })
    expect(await payment(r.id)).toMatchObject({ active: true, next_due: '2027-01-01' })
    await undoRemove(before, change)
    expect(await payment(r.id)).toMatchObject({ active: false, next_due: '2027-01-01' })
  })

  test('paid twice on one day: either of the two can go, and one stays paid', async () => {
    const r = await saveRecord('recurring', rec({ next_due: '2026-12-01' }))
    const first = await pay(r.id)
    at('2026-12-28', '12:00:05')
    await pay(r.id)
    expect((await payment(r.id)).next_due).toBe('2027-02-01')
    expect(await removeReceipt(first)).toMatchObject({ kind: 'back', due: '2027-01-01' })
    expect((await payment(r.id)).next_due).toBe('2027-01-01')
  })

  test('the money is held back again as before it was marked paid', async () => {
    const heldBack = async (id: string) => setAsideFor(await payment(id), today(), null)
    for (const over of [{}, { next_due: '2026-11-01' }, { every_months: 0 }, { next_due: '2027-03-01', every_months: 3 }]) {
      const r = await saveRecord('recurring', rec(over))
      const before = await heldBack(r.id)
      const paid = await pay(r.id)
      expect(await heldBack(r.id)).not.toBe(before)
      await removeReceipt(paid)
      expect(await heldBack(r.id)).toBe(before)
    }
    const late = await saveRecord('recurring', rec({ next_due: '2026-11-01' }))
    expect(await heldBack(late.id)).toBe(900_000) // November, December and January
  })
})

describe('when it may have been another change', () => {
  const edited = {
    'a skip after it': skipRecurring,
    'a change of the schedule': async (id: string) => { await saveRecord('recurring', { ...(await payment(id)), every_months: 3 }) },
    'a change of the due date': async (id: string) => { await saveRecord('recurring', { ...(await payment(id)), next_due: '2027-02-10', due_day: 10 }) },
  }
  test.each([
    ['a skip after it', '2027-02-01', '2027-03-01'],
    ['a change of the schedule', '2026-11-01', '2027-02-01'],
    ['a change of the due date', '2027-01-10', '2027-02-10'],
  ] as const)('%s: nothing happens before the answer, and then what was answered', async (what, back, now) => {
    for (const answer of [true, false]) {
      at('2026-12-28')
      const r = await saveRecord('recurring', rec())
      const paid = await pay(r.id)
      at('2026-12-28', '12:00:01')
      await edited[what](r.id)
      expect(await removeReceipt(paid)).toMatchObject({ kind: 'ask', due: back, payment: { next_due: now } })
      expect(await gone(paid)).toBe(false)
      expect((await payment(r.id)).next_due).toBe(now)

      expect(await removeReceipt(paid, answer)).toMatchObject(answer ? { kind: 'back', due: back } : { kind: 'stays', due: now })
      expect(await gone(paid)).toBe(true)
      expect((await payment(r.id)).next_due).toBe(answer ? back : now)
    }
  })

  test('a skip half a second after Paid is not taken for the payment', async () => {
    const r = await saveRecord('recurring', rec({ next_due: '2026-10-01' }))
    const paid = await pay(r.id)
    vi.setSystemTime(Date.now() + 500)
    await skipRecurring(r.id)
    expect(await removeReceipt(paid)).toMatchObject({ kind: 'ask' })
  })

  test('a one-time payment that was changed after it was paid', async () => {
    const r = await saveRecord('recurring', rec({ name: 'Fee', every_months: 0 }))
    const paid = await pay(r.id)
    at('2026-12-29')
    await saveRecord('recurring', { ...(await payment(r.id)), name: 'Entry fee' })
    expect(await removeReceipt(paid)).toMatchObject({ kind: 'ask', due: '2027-01-01' })
    await removeReceipt(paid, true)
    expect(await payment(r.id)).toMatchObject({ name: 'Entry fee', active: true })
  })

  test('the first of two payments less than a month apart, when the second was the real one', async () => {
    const r = await saveRecord('recurring', rec())
    at('2026-12-20')
    const mistake = await pay(r.id)
    at('2027-01-02')
    await pay(r.id)
    expect(await removeReceipt(mistake)).toMatchObject({ kind: 'ask', due: '2027-02-01', payment: { next_due: '2027-03-01' } })
  })

  test('deleted, undone and deleted again', async () => {
    const r = await saveRecord('recurring', rec())
    const paid = await pay(r.id)
    const before = (await getReceipt(paid.id))!
    at('2026-12-28', '12:00:03')
    await undoRemove(before, await removeReceipt(paid))
    expect(await removeReceipt(paid)).toMatchObject({ kind: 'ask', due: '2027-01-01' })
  })
})

describe('the date stays', () => {
  test('for an older payment: a newer one a month later moved the date', async () => {
    const r = await saveRecord('recurring', rec({ next_due: '2026-12-01' }))
    at('2026-12-01')
    const older = await pay(r.id)
    at('2027-01-01')
    await pay(r.id)
    expect(await removeReceipt(older)).toMatchObject({ kind: 'stays', due: '2027-02-01' })
    expect(await gone(older)).toBe(true)
    expect((await payment(r.id)).next_due).toBe('2027-02-01')
  })

  test('for a payment that was ended, which stays ended', async () => {
    const r = await saveRecord('recurring', rec())
    const paid = await pay(r.id)
    at('2026-12-29')
    await endRecurring(r.id)
    const before = await payment(r.id)
    expect(await removeReceipt(paid)).toMatchObject({ kind: 'stays', payment: { active: false } })
    expect(await payment(r.id)).toEqual(before) // not even written again
  })

  test('for a payment that was deleted, or that this phone never had', async () => {
    const r = await saveRecord('recurring', rec())
    const paid = await pay(r.id)
    await deleteRecord('recurring', r.id)
    const before = await payment(r.id)
    expect(await removeReceipt(paid)).toBeNull()
    expect(await payment(r.id)).toEqual(before)
    const other = await saveRecord('recurring', rec())
    const orphan = await pay(other.id)
    await db.recurring.delete(other.id)
    expect(await removeReceipt(orphan)).toBeNull()
    expect(await gone(orphan)).toBe(true)
  })

  test('for a purchase, which touches no payment', async () => {
    const r = await saveRecord('recurring', rec())
    const paid = await pay(r.id)
    await db.receipts.update(paid.id, { recurring_id: null })
    expect(await removeReceipt({ ...paid, recurring_id: null })).toBeNull()
    expect(await gone(paid)).toBe(true)
    expect((await payment(r.id)).next_due).toBe('2027-02-01')
  })
})
