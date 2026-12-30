import 'fake-indexeddb/auto'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { type NewRecord, saveRecord } from '../../src/db/records'
import { payRecurring } from '../../src/money/payments'
import { renderAt } from './helpers'

vi.mock('../../src/sync/sync', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  pushPending: vi.fn(async () => ({ pushed: 0, failed: 0 })),
}))

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2027-01-04T12:00:00+03:00'))
})
afterEach(() => {
  vi.useRealTimers()
})

const bill = (over: Partial<NewRecord<'recurring'>> = {}) => saveRecord('recurring', {
  name: 'Power', category: 'Bills', amount: 25_000, varies: true, currency: 'IQD', every_months: 1, due_day: 5, next_due: '2026-11-05', pay_from: 'everyday', active: true, note: 'Block 4', ...over,
})
async function paid(id: string, ...payments: Array<[date: string, amount: number]>) {
  for (const [date, amount] of payments) await payRecurring(id, { amount, date, fxRate: 1 })
  await db.receipts.toCollection().modify({ sync_status: 'synced' })
}
const rows = (year: string) => within(screen.getByRole('region', { name: year })).getAllByRole('link').map((a) => a.getAttribute('aria-label'))

test('from a bill to its past payments, to one receipt and back', async () => {
  const power = await bill()
  await paid(power.id, ['2026-11-05', 20_000], ['2026-12-06', 31_000], ['2027-01-03', 30_000])
  await db.receipts.where('date').equals('2026-11-05').modify({ note: 'Old meter' })
  renderAt('/payments')
  await userEvent.click(await screen.findByRole('button', { name: /^Power/ }))
  await userEvent.click(await screen.findByRole('button', { name: /^Past payments\s*3, last on 3 Jan$/ }))

  expect(await screen.findByRole('heading', { name: 'Power' })).toBeInTheDocument()
  expect(screen.getByLabelText('In short')).toHaveTextContent('3 payments since Nov 2026. About 27,000 IQD each time')
  expect(rows('2027')).toEqual(['3 Jan 2027, 30,000 IQD'])
  expect(rows('2026')).toEqual(['6 Dec 2026, 31,000 IQD', '5 Nov 2026, 20,000 IQD, Old meter'])
  expect(within(screen.getByRole('region', { name: '2026' })).getByLabelText('Paid this year')).toHaveTextContent('51,000 IQD')

  await userEvent.click(screen.getByRole('link', { name: /^6 Dec 2026/ }))
  expect(await screen.findByLabelText('Date')).toHaveValue('2026-12-06')
  await userEvent.click(screen.getByRole('link', { name: 'Back to Payments' }))
  expect(await screen.findByRole('region', { name: '2026' })).toBeInTheDocument()
  await userEvent.click(screen.getByRole('link', { name: 'Back to Payments' }))
  expect(await screen.findByRole('heading', { name: 'Payments' })).toBeInTheDocument()
})

test('a bill of a fixed amount shows no average; nothing paid and a deleted payment say so', async () => {
  const rent = await bill({ name: 'Rent', varies: false })
  await paid(rent.id, ['2026-11-05', 25_000], ['2026-12-05', 25_000])
  const first = renderAt(`/payments/${rent.id}`)
  expect(await screen.findByLabelText('In short')).toHaveTextContent(/^2 payments since Nov 2026$/)
  first.unmount()

  const gym = await bill({ name: 'Gym' })
  const second = renderAt(`/payments/${gym.id}`)
  expect(await screen.findByText(/^Nothing paid yet/)).toBeInTheDocument()
  second.unmount()

  await db.recurring.update(rent.id, { deleted: true })
  renderAt(`/payments/${rent.id}`)
  expect(await screen.findByText(/^This payment isn't here any more/)).toBeInTheDocument()
})

test('a new payment has no past, and while something is typed the way out is off', async () => {
  const power = await bill()
  renderAt('/payments')
  await userEvent.click(await screen.findByRole('button', { name: 'Add payment' }))
  expect(screen.queryByRole('button', { name: /^Past payments/ })).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'Close' }))
  await userEvent.click(screen.getByRole('button', { name: /^Power/ }))
  expect(await screen.findByRole('button', { name: /^Past payments\s*None yet$/ })).toBeEnabled()
  await userEvent.type(screen.getByLabelText('Name'), 's')
  expect(screen.getByRole('button', { name: /^Past payments/ })).toBeDisabled()
  expect((await db.recurring.get(power.id))!.name).toBe('Power')
})

test('Paid on a bill that varies starts from the last amount and says when that was', async () => {
  const power = await bill()
  await paid(power.id, ['2026-11-05', 20_000], ['2026-12-06', 31_500])
  renderAt('/')
  await userEvent.click(within(await screen.findByRole('region', { name: 'Due soon' })).getByRole('button', { name: 'Paid' }))
  const dialog = await screen.findByRole('dialog', { name: 'Pay Power' })
  expect(within(dialog).getByLabelText('Amount this time')).toHaveValue('31,500')
  expect(within(dialog).getByText(/^Last time/)).toHaveTextContent('Last time: 31,500 IQD on 6 Dec 2026')
  await userEvent.click(within(dialog).getByRole('button', { name: 'Pay' }))
  await waitFor(async () => expect(await db.receipts.count()).toBe(3))
  expect((await db.recurring.get(power.id))!.amount).toBe(25_000) // what is planned stays as it was typed
})

test('the first time it starts from the planned amount', async () => {
  await bill()
  renderAt('/')
  await userEvent.click(within(await screen.findByRole('region', { name: 'Due soon' })).getByRole('button', { name: 'Paid' }))
  const dialog = await screen.findByRole('dialog', { name: 'Pay Power' })
  expect(within(dialog).getByLabelText('Amount this time')).toHaveValue('25,000')
  expect(within(dialog).queryByText(/^Last time/)).toBeNull()
})
