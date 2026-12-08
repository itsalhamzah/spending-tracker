import 'fake-indexeddb/auto'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { saveRecord } from '../../src/db/records'
import { saveReceipt } from '../../src/db/repo'
import { completeDraft } from '../../src/domain/validate'
import { payRecurring, skipRecurring } from '../../src/money/payments'
import { saveSettings } from '../../src/settings'
import { pushPending } from '../../src/sync/sync'
import { renderAt, sampleDraft } from './helpers'

vi.mock('../../src/sync/sync', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  pushPending: vi.fn(async () => ({ pushed: 0, failed: 0 })),
}))

vi.mock('../../src/money/payments', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/money/payments')>()
  return { ...actual, payRecurring: vi.fn(actual.payRecurring), skipRecurring: vi.fn(actual.skipRecurring) }
})

const online = (value: boolean) => Object.defineProperty(navigator, 'onLine', { value, configurable: true })

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  vi.mocked(pushPending).mockClear()
  vi.mocked(skipRecurring).mockClear()
  online(true)
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-01T12:00:00+03:00'))
})
afterEach(() => {
  vi.useRealTimers()
})

const move = (type: 'update' | 'to_savings', savings_id: string | null, amount: number) =>
  saveRecord('moves', { date: '2026-11-01', type, savings_id, amount, currency: 'IQD', fx_rate: 1, amount_iqd: amount, note: '' })

/** Everyday 420,000; set aside 25,000; savings 2,440,000. */
async function seed(internet: { varies?: boolean; currency?: 'IQD' | 'USD'; amount?: number } = {}) {
  await saveRecord('income', { date: '2026-11-01', amount: 500_000, currency: 'IQD', fx_rate: 1, amount_iqd: 500_000, note: '' })
  await saveReceipt(completeDraft(sampleDraft({ items: [
    { item: 'Food', original_text: null, quantity: 1, unit: 'pc', unit_price: 80_000, line_total: 80_000, category: 'Food' },
  ], receipt_total: null }), { today: '2026-11-30', currency: 'IQD', payment_method: 'cash' }), { source: 'manual', fx_rate: 1 })
  const place = await saveRecord('savings', { name: 'Bank', currency: 'IQD', goal: null, archived: false })
  await move('update', place.id, 2_440_000)
  return saveRecord('recurring', {
    name: 'Internet', category: 'Bills', amount: internet.amount ?? 25_000, varies: internet.varies ?? false, currency: internet.currency ?? 'IQD',
    every_months: 1, due_day: 3, next_due: '2026-12-03', pay_from: 'everyday', active: true,
  })
}
const row = async (name: string) => within((await screen.findByText(name)).closest('li')!)

test('Home shows Safe to spend and what is due soon', async () => {
  await seed()
  renderAt('/')
  expect(await screen.findByLabelText('Safe to spend amount')).toHaveTextContent('395,000 IQD')
  expect(screen.getByLabelText('Everyday and set aside')).toHaveTextContent('Everyday420,000 IQDSet aside25,000 IQD')
  expect(screen.getByLabelText('Savings and total')).toHaveTextContent('Savings2,440,000 IQDTotal2,860,000 IQD')
  expect((await row('Internet')).getByText('25,000 IQD')).toBeInTheDocument()
  expect((await row('Internet')).getByText('in 2 days')).toBeInTheDocument()
})

test('below zero, Safe to spend is red and says how short', async () => {
  await seed({ amount: 600_000 })
  renderAt('/')
  const amount = await screen.findByLabelText('Safe to spend amount')
  expect(amount).toHaveTextContent('-180,000 IQD')
  expect(amount).toHaveClass('text-red-400')
  expect(screen.getByText('short by 180,000 IQD')).toBeInTheDocument()
})

test('Due soon comes before the entry box, so a payment is never below the fold', async () => {
  await seed()
  renderAt('/')
  const due = (await row('Internet')).getByRole('button', { name: 'Paid' })
  const entry = screen.getByRole('region', { name: 'Quick entry' })
  expect(due.compareDocumentPosition(entry) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})

test('Paid records the payment and the row moves to next month', async () => {
  const internet = await seed()
  renderAt('/')
  await userEvent.click((await row('Internet')).getByRole('button', { name: 'Paid' }))
  await waitFor(() => expect(screen.queryByText('Internet')).toBeNull())
  const receipts = await db.receipts.toArray()
  expect(receipts.find((r) => r.recurring_id === internet.id)).toMatchObject({ items_total: 25_000, date: '2026-12-01' })
  expect((await db.recurring.get(internet.id))!.next_due).toBe('2027-01-03')
  expect(pushPending).toHaveBeenCalled()
  expect(await screen.findByText('Paid', { selector: '[role=status]' })).toBeInTheDocument()
})

test('a varying bill asks for the amount', async () => {
  const internet = await seed({ varies: true })
  renderAt('/')
  await userEvent.click((await row('Internet')).getByRole('button', { name: 'Paid' }))
  const dialog = await screen.findByRole('dialog', { name: 'Pay Internet' })
  const amount = within(dialog).getByLabelText(/Amount/)
  expect(amount).toHaveValue('25,000')
  await userEvent.clear(amount)
  expect(within(dialog).getByRole('button', { name: 'Pay' })).toBeDisabled()
  await userEvent.type(amount, '31,500')
  await userEvent.click(within(dialog).getByRole('button', { name: 'Pay' }))
  await waitFor(async () => expect((await db.receipts.toArray()).find((r) => r.recurring_id === internet.id)?.items_total).toBe(31_500))
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('a USD payment needs the exchange rate', async () => {
  await seed({ varies: true, currency: 'USD', amount: 20 })
  renderAt('/')
  await userEvent.click((await row('Internet')).getByRole('button', { name: 'Paid' }))
  const dialog = await screen.findByRole('dialog')
  expect(within(dialog).getByText('Set the USD → IQD rate in Settings first')).toBeInTheDocument()
  expect(within(dialog).getByRole('button', { name: 'Pay' })).toBeDisabled()
  saveSettings({ usdToIqd: 1300 })
  await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Pay' })).toBeEnabled())
})

test('Skip moves the due date on without recording anything', async () => {
  const internet = await seed()
  renderAt('/')
  await userEvent.click(await screen.findByRole('button', { name: 'Skip Internet' }))
  const dialog = await screen.findByRole('alertdialog', { name: 'Skip Internet' })
  expect(dialog).toHaveTextContent('Skip Internet this time? Next due 3 Jan 2027.')
  expect((await db.recurring.get(internet.id))!.next_due).toBe('2026-12-03')
  await userEvent.click(within(dialog).getByRole('button', { name: 'Skip' }))
  await waitFor(() => expect(screen.queryByText('Internet')).toBeNull())
  expect((await db.recurring.get(internet.id))!.next_due).toBe('2027-01-03')
  expect((await db.receipts.toArray()).some((r) => r.recurring_id === internet.id)).toBe(false)
})

test('updating everyday money records the difference', async () => {
  await seed()
  renderAt('/')
  await userEvent.click(await screen.findByRole('button', { name: /Everyday 420,000 IQD/ }))
  const dialog = await screen.findByRole('dialog', { name: 'Update everyday money' })
  const field = within(dialog).getByLabelText(/Actual amount/)
  await userEvent.clear(field)
  await userEvent.type(field, '500,000')
  await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
  await waitFor(async () => expect((await db.moves.toArray()).find((m) => m.note === 'Balance update')).toMatchObject({
    type: 'update', savings_id: null, amount: 80_000, amount_iqd: 80_000, currency: 'IQD', fx_rate: 1, date: '2026-12-01',
  }))
  await waitFor(() => expect(screen.getByLabelText('Safe to spend amount')).toHaveTextContent('475,000 IQD'))
  expect(pushPending).toHaveBeenCalled()
})

test('Home shows how many entries wait to sync', async () => {
  await saveReceipt(completeDraft(sampleDraft(), { today: '2026-11-30', currency: 'IQD', payment_method: 'cash' }), { source: 'manual', fx_rate: 1 })
  renderAt('/')
  expect(await screen.findByText('1 waiting to sync')).toBeInTheDocument()
})

test('the waiting count includes money in, savings, moves and payments, deletions too', async () => {
  await saveRecord('income', { date: '2026-11-01', amount: 5, currency: 'IQD', fx_rate: 1, amount_iqd: 5, note: '' })
  await saveRecord('savings', { name: 'Gold', currency: 'IQD', goal: null, archived: false })
  await move('update', null, 10)
  await saveRecord('recurring', { name: 'Rent', category: 'Other', amount: 1, varies: false, currency: 'IQD', every_months: 1, due_day: 1, next_due: '2027-01-01', pay_from: 'everyday', active: true })
  const gone = await saveRecord('recurring', { name: 'Old', category: 'Other', amount: 1, varies: false, currency: 'IQD', every_months: 1, due_day: 1, next_due: '2027-01-01', pay_from: 'everyday', active: true })
  await db.recurring.update(gone.id, { deleted: true })
  renderAt('/')
  expect(await screen.findByText('5 waiting to sync')).toBeInTheDocument()
})

test('an Offline badge shows when there is no connection', async () => {
  online(false)
  renderAt('/')
  expect(await screen.findByText('Offline')).toBeInTheDocument()
})

test('the old Add address opens Home', async () => {
  renderAt('/add')
  expect(await screen.findByRole('heading', { name: 'Home' })).toBeInTheDocument()
})

test('Settings opens from the gear', async () => {
  renderAt('/')
  expect(await screen.findByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/settings')
})

test('a double tap on Paid records one payment and moves one period', async () => {
  const internet = await seed()
  renderAt('/')
  await userEvent.dblClick((await row('Internet')).getByRole('button', { name: 'Paid' }))
  await waitFor(() => expect(screen.queryByText('Internet')).toBeNull())
  expect((await db.receipts.toArray()).filter((r) => r.recurring_id === internet.id)).toHaveLength(1)
  expect((await db.recurring.get(internet.id))!.next_due).toBe('2027-01-03')
})

test('a double tap on Skip moves one period', async () => {
  const internet = await seed()
  renderAt('/')
  await userEvent.click(await screen.findByRole('button', { name: 'Skip Internet' }))
  await userEvent.dblClick(within(await screen.findByRole('alertdialog', { name: 'Skip Internet' })).getByRole('button', { name: 'Skip' }))
  await waitFor(() => expect(screen.queryByText('Internet')).toBeNull())
  expect((await db.recurring.get(internet.id))!.next_due).toBe('2027-01-03')
})

test('a failed payment shows the error instead of failing silently', async () => {
  await seed()
  vi.mocked(payRecurring).mockRejectedValueOnce(new Error('Payment not found'))
  renderAt('/')
  await userEvent.click((await row('Internet')).getByRole('button', { name: 'Paid' }))
  expect(await screen.findByText('Payment not found', { selector: '[role=status]' })).toBeInTheDocument()
})

test('a failed skip shows the error instead of failing silently', async () => {
  await seed()
  vi.mocked(skipRecurring).mockRejectedValueOnce(new Error('Payment not found'))
  renderAt('/')
  await userEvent.click(await screen.findByRole('button', { name: 'Skip Internet' }))
  await userEvent.click(within(await screen.findByRole('alertdialog', { name: 'Skip Internet' })).getByRole('button', { name: 'Skip' }))
  expect(await screen.findByText('Payment not found', { selector: '[role=status]' })).toBeInTheDocument()
})

test('Cancel in the skip question leaves the due date alone', async () => {
  const internet = await seed()
  renderAt('/')
  await userEvent.click(await screen.findByRole('button', { name: 'Skip Internet' }))
  await userEvent.click(within(await screen.findByRole('alertdialog', { name: 'Skip Internet' })).getByRole('button', { name: 'Cancel' }))
  expect(screen.queryByRole('alertdialog')).toBeNull()
  expect(skipRecurring).not.toHaveBeenCalled()
  expect((await db.recurring.get(internet.id))!.next_due).toBe('2026-12-03')
})

test('a fresh start offers to enter the money you have now', async () => {
  renderAt('/')
  await userEvent.click(await screen.findByRole('button', { name: 'Enter the money you have now' }))
  expect(screen.getByRole('dialog', { name: 'Update everyday money' })).toBeInTheDocument()
})
