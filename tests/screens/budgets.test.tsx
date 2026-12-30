import 'fake-indexeddb/auto'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { saveReceipt, setBudget } from '../../src/db/repo'
import { saveRecord } from '../../src/db/records'
import type { Category } from '../../src/domain/types'
import { completeDraft } from '../../src/domain/validate'
import { payRecurring } from '../../src/money/payments'
import { pushPending } from '../../src/sync/sync'
import { renderAt } from './helpers'

vi.mock('../../src/sync/sync', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  pushPending: vi.fn(async () => ({ pushed: 0, failed: 0 })),
}))

const defaults = { today: '2026-11-30', currency: 'IQD', payment_method: 'cash' } as const
function spend(category: Category, amount: number, date = '2026-11-20') {
  return saveReceipt(completeDraft({
    store: 'Corner Shop', date, currency: 'IQD', payment_method: 'cash', receipt_total: null, warnings: [],
    items: [{ item: 'Thing', original_text: null, quantity: 1, unit: 'pc', unit_price: null, line_total: amount, category }],
  }, defaults), { source: 'manual', fx_rate: 1 })
}

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  vi.mocked(pushPending).mockClear()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-30T12:00:00+03:00'))
})
afterEach(() => {
  vi.useRealTimers()
})

test('Home shows the budget banner', async () => {
  await setBudget('Groceries', 100_000)
  await setBudget('Café', 5_000)
  await setBudget('Food', 50_000)
  await spend('Groceries', 85_000)
  await spend('Café', 5_600)
  await spend('Food', 1_000)
  await spend('Groceries', 90_000, '2026-10-15')
  renderAt('/')
  // Groceries is at 85%, Café over; Food is fine and isn't counted.
  expect(await screen.findByRole('link', { name: '2 budgets over or close' })).toHaveAttribute('href', '/budgets')
  await setBudget('Café', 0)
  expect(await screen.findByRole('link', { name: 'Groceries: 85% of budget used' })).toHaveAttribute('href', '/budgets')
  await setBudget('Café', 5_000)
  await setBudget('Groceries', 0)
  expect(await screen.findByRole('link', { name: 'Café: over budget (112%)' })).toBeInTheDocument()
})

test('setting a limit saves it, shows progress and starts a sync', async () => {
  await spend('Groceries', 85_000)
  renderAt('/budgets')
  const field = await screen.findByLabelText('Groceries monthly limit')
  expect(field).toHaveAttribute('inputmode', 'numeric')
  await userEvent.type(field, '150,000')
  await userEvent.tab()
  await waitFor(async () => expect(await db.budgets.get('Groceries')).toMatchObject({ monthly_limit_iqd: 150_000, sync_status: 'pending' }))
  expect(field).toHaveValue('150,000')
  const row = screen.getByRole('group', { name: 'Groceries' })
  expect(await within(row).findByText('85,000 / 150,000 IQD')).toBeInTheDocument()
  expect(within(row).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '57')
  expect(pushPending).toHaveBeenCalled()
})

test('a category over its limit says so', async () => {
  await setBudget('Café', 5_000)
  await spend('Café', 5_600)
  renderAt('/budgets')
  const row = await screen.findByRole('group', { name: 'Café' })
  expect(await within(row).findByText(/^Over by/)).toHaveTextContent('Over by 600 IQD')
  expect(within(row).getByText('5,600 / 5,000 IQD')).toBeInTheDocument()
})

test('a limit that is used up exactly says so', async () => {
  await setBudget('Café', 5_000)
  await spend('Café', 5_000)
  renderAt('/budgets')
  expect(await within(await screen.findByRole('group', { name: 'Café' })).findByText('Limit reached')).toBeInTheDocument()
})

test('limits come first, and the rest open under Add a limit without moving while typing', async () => {
  await setBudget('Food', 40_000)
  renderAt('/budgets')
  await screen.findByRole('group', { name: 'Food' })
  expect(screen.getAllByRole('group')).toHaveLength(1)
  await userEvent.click(screen.getByRole('button', { name: 'Add a limit' }))
  await userEvent.type(screen.getByLabelText('Groceries monthly limit'), '150000')
  expect(screen.getByLabelText('Groceries monthly limit')).toHaveValue('150,000')
  const order = screen.getAllByRole('group').map((g) => g.getAttribute('aria-label'))
  expect(order[0]).toBe('Food')
  await userEvent.tab()
  await waitFor(async () => expect((await db.budgets.get('Groceries'))!.monthly_limit_iqd).toBe(150_000))
  await within(screen.getByRole('group', { name: 'Groceries' })).findByRole('progressbar')
  expect(screen.getAllByRole('group').map((g) => g.getAttribute('aria-label'))).toEqual(order)
})

test('clearing a limit removes it, and letters cannot be typed', async () => {
  await setBudget('Food', 40_000)
  renderAt('/budgets')
  const field = await screen.findByLabelText('Food monthly limit')
  await waitFor(() => expect(field).toHaveValue('40,000'))
  await userEvent.type(field, 'lots')
  await userEvent.tab()
  expect(field).toHaveValue('40,000')
  expect((await db.budgets.get('Food'))!.monthly_limit_iqd).toBe(40_000)

  await userEvent.clear(field)
  await userEvent.tab()
  await waitFor(async () => expect((await db.budgets.get('Food'))!.monthly_limit_iqd).toBe(0))
  expect(within(screen.getByRole('group', { name: 'Food' })).queryByRole('progressbar')).toBeNull()
})

const line = (row: HTMLElement) => row.querySelector<HTMLElement>('[style*="left"]')
/** A regular payment, paid on the 1st of December. */
async function paidOnThe1st(category: Category, amount: number) {
  vi.setSystemTime(new Date('2026-12-01T12:00:00+03:00'))
  const r = await saveRecord('recurring', { name: 'Regular', category, amount, varies: false, currency: 'IQD', every_months: 1, due_day: 1, next_due: '2026-12-01', pay_from: 'everyday', active: true })
  await payRecurring(r.id, { amount, date: '2026-12-01', fxRate: 1 })
}

test('rent on the 1st: no warning on Home, and Budgets says what is left instead of an amount a day', async () => {
  await setBudget('Bills', 450_000)
  await setBudget('Café', 5_000)
  await paidOnThe1st('Bills', 300_000)
  await spend('Café', 5_600, '2026-12-01')
  const home = renderAt('/')
  // Only the café is named: with a second one it would say "2 budgets over or close".
  expect(await screen.findByRole('link', { name: 'Café: over budget (112%)' })).toBeInTheDocument()
  home.unmount()

  renderAt('/budgets')
  const row = await screen.findByRole('group', { name: 'Bills' })
  expect(await within(row).findByText('66% used')).toBeInTheDocument()
  expect(within(row).getByText('300,000 / 450,000 IQD')).toBeInTheDocument()
  expect(row).toHaveTextContent('150,000 IQD left this month')
  expect(line(row)).toBeNull()
  expect(screen.getByText(/^Monthly limits/)).toHaveTextContent('Bills and regular payments count in full, but not towards the pace.')
})

test('with a regular payment in another category, the line for today starts after it', async () => {
  await setBudget('Transport', 400_000)
  await paidOnThe1st('Transport', 300_000)
  renderAt('/budgets')
  const row = await screen.findByRole('group', { name: 'Transport' })
  expect(await within(row).findByText('75% used')).toBeInTheDocument()
  expect(parseFloat(line(row)!.style.left.replace('calc(', ''))).toBeCloseTo(75 + 25 / 31)
  expect(row).toHaveTextContent('About 3,000 IQD a day for the rest of the month') // 100,000 over 31 days
})
