import 'fake-indexeddb/auto'
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { saveRecord } from '../../src/db/records'
import { saveReceipt } from '../../src/db/repo'
import type { DraftItem, ParsedDraft } from '../../src/domain/types'
import { completeDraft } from '../../src/domain/validate'
import { renderAt } from './helpers'

const defaults = { today: '2026-11-30', currency: 'IQD', payment_method: 'cash' } as const
function save(over: Partial<ParsedDraft>, items: Partial<DraftItem>[]) {
  return saveReceipt(completeDraft({
    store: 'Corner Shop', date: '2026-11-30', currency: 'IQD', payment_method: 'cash', receipt_total: null, warnings: [], ...over,
    items: items.map((i) => ({ item: 'Tomato', original_text: null, quantity: 1, unit: 'pc', unit_price: null, line_total: 1000, category: 'Groceries', ...i })),
  }, defaults), { source: 'manual', fx_rate: 1 })
}

// The app loads this screen when it is first opened, which on a busy machine takes longer than a test waits.
beforeAll(async () => { await import('../../src/screens/InsightsScreen') })
beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-30T12:00:00+03:00'))
  await save({ date: '2026-11-01' }, [{ item: 'Tomato', quantity: 2, unit: 'kg', line_total: 3000, category: 'Groceries' }])
  await save({ date: '2026-11-24', store: 'Mazi' }, [{ item: 'Tomato', quantity: 1, unit: 'kg', line_total: 1250, category: 'Groceries' },
    { item: 'Coffee', line_total: 2000, category: 'Café' }, { item: 'Discount', line_total: -500, category: 'Café' }])
  await save({ date: '2026-10-10', store: 'Old Shop' }, [{ item: 'Tomato', quantity: 1, unit: 'kg', line_total: 1000, category: 'Groceries' }])
})
afterEach(() => {
  vi.useRealTimers()
})

test('the month view shows the total and each category with its share', async () => {
  renderAt('/insights')
  expect(await screen.findByText('Nov 2026')).toBeInTheDocument()
  expect(await screen.findByLabelText('Spent in Nov 2026')).toHaveTextContent('5,750 IQD')
  const list = screen.getByRole('list', { name: 'Spending by category' })
  const rows = within(list).getAllByRole('listitem').map((li) => li.textContent)
  expect(rows).toEqual(['Groceries4,250 IQD74%▲3,250', 'Café1,500 IQD26%new'])
  // Each category opens its purchases in History.
  expect(within(list).getAllByRole('link')[0]).toHaveAttribute('href', '/history?category=Groceries&month=2026-11')
})

test('the month switcher moves between months and stops at this month', async () => {
  renderAt('/insights')
  await screen.findByText('Nov 2026')
  expect(screen.getByRole('button', { name: 'Next month' })).toBeDisabled()
  await userEvent.click(screen.getByRole('button', { name: 'Previous month' }))
  expect(await screen.findByText('Oct 2026')).toBeInTheDocument()
  expect(await screen.findByLabelText('Spent in Oct 2026')).toHaveTextContent('1,000 IQD')
  await userEvent.click(screen.getByRole('button', { name: 'Previous month' }))
  expect(await screen.findByText('Nothing spent in Sep 2026.')).toBeInTheDocument()
})

test('daily amounts are listed in a table view', async () => {
  renderAt('/insights')
  await screen.findByText('Nov 2026')
  const table = await screen.findByRole('table', { name: 'Spending by day' })
  expect(within(table).getAllByRole('row').map((r) => r.textContent)).toEqual(['DayAmount', 'Sun 1 Nov3,000 IQD', 'Tue 24 Nov2,750 IQD'])
})

test('price history shows the last price and the cheapest store', async () => {
  renderAt('/insights')
  await userEvent.type(await screen.findByLabelText('Item'), 'tomato')
  expect(await screen.findByText(/^Last paid/)).toHaveTextContent('Last paid 1,250 IQD/kg at Mazi on 24 Nov')
  expect(screen.getByText(/^Cheapest in/)).toHaveTextContent('Cheapest in 6 months: 1,000 IQD/kg at Old Shop')
  expect(screen.getByText('3 purchases')).toBeInTheDocument()
  const table = screen.getByRole('table', { name: 'Purchases of tomato' })
  expect(within(table).getAllByRole('row')).toHaveLength(4)
})

test('price history explains when an item has no purchases', async () => {
  renderAt('/insights')
  await userEvent.type(await screen.findByLabelText('Item'), 'Saffron')
  expect(await screen.findByText('No purchases of "Saffron" yet.')).toBeInTheDocument()
})

test('Insights shows money in and out and links to Budgets', async () => {
  await saveRecord('income', { date: '2026-11-03', amount: 750000, currency: 'IQD', fx_rate: 1, amount_iqd: 750000, note: '' })
  renderAt('/insights')
  expect(await screen.findByText(/^In · Out/)).toHaveTextContent('In 750,000 · Out 5,750')
  expect(screen.getByRole('link', { name: 'Budgets' })).toHaveAttribute('href', '/budgets')
})

test('prices that moved compares this month with before it', async () => {
  renderAt('/insights')
  const list = await screen.findByRole('list', { name: 'Prices that moved' })
  expect(within(list).getByRole('listitem')).toHaveTextContent('Tomato1,000 → 1,250/kg▲25%')
})

test('the current month is compared with the same days of the last one, and says which', async () => {
  vi.setSystemTime(new Date('2026-11-08T12:00:00+03:00'))
  await save({ date: '2026-10-02' }, [{ item: 'Rice', line_total: 700 }])
  renderAt('/insights')
  const list = await screen.findByRole('list', { name: 'Spending by category' })
  // By 8 Nov: 3,000 now against the 700 of 2 Oct. The 1,000 of 10 Oct has no day to stand against yet.
  expect(within(list).getAllByRole('link')[0]).toHaveTextContent('▲2,300')
  expect(within(list).getByLabelText('2,300 IQD more than 1–8 Oct')).toBeInTheDocument()
  expect(screen.getByText(/^Against 1–8 Oct\./)).toBeInTheDocument()
})

test('recurring payments are in the total and left out of the days, which says so', async () => {
  const rent = await save({ date: '2026-11-24', store: 'Rent' }, [{ item: 'Rent', line_total: 400000, category: 'Bills' }])
  await db.receipts.update(rent.id, { recurring_id: 'rec1' })
  renderAt('/insights')
  expect(await screen.findByLabelText('Spent in Nov 2026')).toHaveTextContent('405,750 IQD')
  expect(screen.getByText('Spent, with payments')).toBeInTheDocument()
  expect(screen.getByText(/^Without recurring payments/)).toHaveTextContent('Without recurring payments (400,000 IQD).')
  const table = screen.getByRole('table', { name: 'Spending by day' })
  expect(within(table).getAllByRole('row').map((r) => r.textContent)).toEqual(['DayAmount', 'Sun 1 Nov3,000 IQD', 'Tue 24 Nov2,750 IQD'])
})

test('the month shown is in the address, so coming back from History keeps it', async () => {
  renderAt('/insights?month=2026-10')
  expect(await screen.findByLabelText('Spent in Oct 2026')).toHaveTextContent('1,000 IQD')
  expect(await screen.findByText(/^Against Sep 2026\./)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Next month' })).toBeEnabled()
})

test('the price chart marks a few purchases with dots, and leaves the line alone when there are many', async () => {
  const dots = async () => {
    const view = renderAt('/insights')
    await userEvent.type(await screen.findByLabelText('Item'), 'tomato')
    await screen.findByText(/^Last paid/)
    const count = view.container.querySelectorAll('.recharts-line-dot').length
    expect(view.container.querySelector('.recharts-line-curve')).not.toBeNull()
    view.unmount()
    return count
  }
  expect(await dots()).toBe(3)
  for (let i = 0; i < 30; i++) await save({ date: '2026-09-09' }, [{ item: 'Tomato', quantity: 1, unit: 'kg', line_total: 1000 + i, category: 'Groceries' }])
  expect(await dots()).toBe(0)
})
