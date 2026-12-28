import 'fake-indexeddb/auto'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { saveReceipt, setBudget } from '../../src/db/repo'
import type { Category } from '../../src/domain/types'
import { completeDraft } from '../../src/domain/validate'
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
  expect(await within(row).findByText('Over budget')).toBeInTheDocument()
  expect(within(row).getByText('5,600 / 5,000 IQD')).toBeInTheDocument()
})

test('clearing a limit removes it, and text that is not a number is ignored', async () => {
  await setBudget('Food', 40_000)
  renderAt('/budgets')
  const field = await screen.findByLabelText('Food monthly limit')
  await waitFor(() => expect(field).toHaveValue('40,000'))
  await userEvent.clear(field)
  await userEvent.type(field, 'lots')
  await userEvent.tab()
  expect(field).toHaveValue('40,000')
  expect((await db.budgets.get('Food'))!.monthly_limit_iqd).toBe(40_000)

  await userEvent.clear(field)
  await userEvent.tab()
  await waitFor(async () => expect((await db.budgets.get('Food'))!.monthly_limit_iqd).toBe(0))
  expect(within(screen.getByRole('group', { name: 'Food' })).queryByRole('progressbar')).toBeNull()
})
