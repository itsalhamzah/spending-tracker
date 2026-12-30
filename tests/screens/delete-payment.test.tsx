import 'fake-indexeddb/auto'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { type NewRecord, saveRecord } from '../../src/db/records'
import { endRecurring, payRecurring, skipRecurring } from '../../src/money/payments'
import { pushPending } from '../../src/sync/sync'
import { renderAt } from './helpers'

vi.mock('../../src/sync/sync', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  pushPending: vi.fn(async () => ({ pushed: 0, failed: 0 })),
}))

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  vi.mocked(pushPending).mockClear()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-28T12:00:00+03:00'))
})
afterEach(() => {
  vi.useRealTimers()
})

/** A payment marked Paid on 28 December. */
async function paid(over: Partial<NewRecord<'recurring'>> = {}) {
  const r = await saveRecord('recurring', {
    name: 'Rent', category: 'Bills', amount: 300_000, varies: false, currency: 'IQD', every_months: 1, due_day: 20, next_due: '2026-12-20', pay_from: 'everyday', active: true, ...over,
  })
  return { id: r.id, receipt: await payRecurring(r.id, { amount: 300_000, date: '2026-12-28', fxRate: 1 }) }
}
const later = () => vi.setSystemTime(new Date('2026-12-29T12:00:00+03:00'))
const nextDue = async (id: string) => (await db.recurring.get(id))!.next_due
const kept = async () => (await db.receipts.toArray()).filter((r) => !r.deleted).length

test('deleting a payment marked Paid by mistake puts the bill back, says when, and Undo takes both back', async () => {
  const { id } = await paid()
  later()
  renderAt('/history')
  await userEvent.click(await screen.findByRole('link', { name: /^Rent/ }))
  await userEvent.click(await screen.findByRole('button', { name: 'Delete receipt' }))
  expect(await screen.findByRole('status')).toHaveTextContent('Due again on 20 Dec · Rent')
  expect(await nextDue(id)).toBe('2026-12-20')
  expect(await kept()).toBe(0)
  expect(pushPending).toHaveBeenCalled()

  await userEvent.click(screen.getByRole('button', { name: 'Undo' }))
  await screen.findByText('Restored')
  expect(await nextDue(id)).toBe('2027-01-20')
  expect(await kept()).toBe(1)
})

test('when the date may have moved since, it asks first; closing the question deletes nothing', async () => {
  const { id, receipt } = await paid()
  later()
  await skipRecurring(id)
  renderAt(`/review?receipt=${receipt.id}`)
  const remove = await screen.findByRole('button', { name: 'Delete receipt' })
  await userEvent.click(remove)
  const question = await screen.findByRole('dialog', { name: 'Delete this payment?' })
  expect(question).toHaveTextContent('Is Rent due again on 20 Jan 2027? Now it is due on 20 Feb 2027.')
  await userEvent.click(within(question).getByRole('button', { name: 'Close' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(await kept()).toBe(1)
  expect(await nextDue(id)).toBe('2027-02-20')

  await userEvent.click(remove)
  await userEvent.click(await screen.findByRole('button', { name: 'Delete, due again on 20 Jan 2027' }))
  expect(await screen.findByRole('status')).toHaveTextContent('Due again on 20 Jan 2027 · Rent')
  expect(await nextDue(id)).toBe('2027-01-20')
  expect(await kept()).toBe(0)
})

test('the other answer keeps the date and says so', async () => {
  const { id, receipt } = await paid()
  later()
  await skipRecurring(id)
  renderAt(`/review?receipt=${receipt.id}`)
  await userEvent.click(await screen.findByRole('button', { name: 'Delete receipt' }))
  await userEvent.click(await screen.findByRole('button', { name: 'Delete, keep 20 Feb 2027' }))
  expect(await screen.findByRole('status')).toHaveTextContent('Deleted · still due on 20 Feb 2027 · Rent')
  expect(await nextDue(id)).toBe('2027-02-20')
  await userEvent.click(screen.getByRole('button', { name: 'Undo' }))
  await waitFor(async () => expect(await kept()).toBe(1))
  expect(await nextDue(id)).toBe('2027-02-20')
})

test('a one-time payment can stay ended, and an ended one is left alone', async () => {
  const fee = await paid({ name: 'Fee', every_months: 0 })
  later()
  await saveRecord('recurring', { ...(await db.recurring.get(fee.id))!, note: 'Office 2' })
  const first = renderAt(`/review?receipt=${fee.receipt.id}`)
  await userEvent.click(await screen.findByRole('button', { name: 'Delete receipt' }))
  expect(await screen.findByRole('dialog')).toHaveTextContent('Is Fee due again on 20 Dec? Now it has ended.')
  await userEvent.click(screen.getByRole('button', { name: 'Delete, it stays ended' }))
  expect(await screen.findByRole('status')).toHaveTextContent('Deleted · the payment has ended · Fee')
  expect((await db.recurring.get(fee.id))!.active).toBe(false)
  first.unmount()

  const gym = await paid({ name: 'Gym' })
  await endRecurring(gym.id)
  renderAt(`/review?receipt=${gym.receipt.id}`)
  await userEvent.click(await screen.findByRole('button', { name: 'Delete receipt' }))
  expect(await screen.findByRole('status')).toHaveTextContent('Deleted · the payment has ended · Gym')
  expect(await db.recurring.get(gym.id)).toMatchObject({ active: false, next_due: '2027-01-20' })
})
