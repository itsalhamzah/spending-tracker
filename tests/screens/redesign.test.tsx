import 'fake-indexeddb/auto'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { saveReceipt, setBudget } from '../../src/db/repo'
import { saveRecord } from '../../src/db/records'
import type { Category, Unit } from '../../src/domain/types'
import { completeDraft } from '../../src/domain/validate'
import { saveSettings } from '../../src/settings'
import { pushPending } from '../../src/sync/sync'
import { render } from '@testing-library/react'
import { MemoryRouter, useNavigate } from 'react-router-dom'
import { AppRoutes } from '../../src/App'
import { renderAt } from './helpers'

vi.mock('../../src/sync/sync', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  pushPending: vi.fn(async () => ({ pushed: 0, failed: 0 })),
}))

const defaults = { today: '2026-12-08', currency: 'IQD', payment_method: 'cash' } as const
function buy(item: string, amount: number, date: string, category: Category = 'Groceries', store = '', quantity = 1, unit: Unit = 'pc') {
  return saveReceipt(completeDraft({
    store, date, currency: 'IQD', payment_method: 'cash', receipt_total: null, warnings: [],
    items: [{ item, original_text: null, quantity, unit, unit_price: null, line_total: amount, category }],
  }, defaults), { source: 'manual', fx_rate: 1 })
}

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  vi.mocked(pushPending).mockClear()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-08T12:00:00+03:00'))
})
afterEach(() => {
  vi.useRealTimers()
})

const box = () => screen.findByLabelText('What did you buy?')

test('Saved offers Undo, which removes the purchase', async () => {
  renderAt('/')
  await userEvent.type(await box(), 'taxi 5000')
  await userEvent.click(screen.getByRole('button', { name: 'Add' }))
  const status = await screen.findByRole('status')
  expect(status).toHaveTextContent('Saved · Taxi · 5,000 IQD')
  expect(await db.receipts.filter((r) => !r.deleted).count()).toBe(1)
  await userEvent.click(screen.getByRole('button', { name: 'Undo' }))
  await screen.findByText('Removed')
  expect(await db.receipts.filter((r) => !r.deleted).count()).toBe(0)
})

test('usual purchases fill the entry box in one tap', async () => {
  await buy('Bread', 1000, '2026-12-01')
  await buy('Bread', 1500, '2026-12-05')
  await buy('Tomato', 3000, '2026-12-02', 'Groceries', '', 2, 'kg')
  await buy('Tomato', 3000, '2026-12-06', 'Groceries', '', 2, 'kg')
  renderAt('/')
  const chips = await screen.findByRole('group', { name: 'Usual purchases' })
  await userEvent.click(within(chips).getByRole('button', { name: '+ Bread' }))
  expect(await box()).toHaveValue('Bread 1500')
  await userEvent.click(within(chips).getByRole('button', { name: '+ Tomato' }))
  expect(await box()).toHaveValue('Bread 1500, 2 kg Tomato 3000')
})

test('the preview says when a price moved from last time', async () => {
  await buy('Bread', 1000, '2026-12-01')
  renderAt('/')
  await userEvent.type(await box(), 'bread 1250')
  expect(await screen.findByLabelText('25% more than last time')).toBeInTheDocument()
})

test('the + button adds from another screen without leaving it', async () => {
  renderAt('/history')
  await userEvent.click(await screen.findByRole('button', { name: 'Add spending' }))
  const sheet = await screen.findByRole('dialog', { name: 'Add spending' })
  await waitFor(() => expect(within(sheet).getByLabelText('What did you buy?')).toHaveFocus())
  await userEvent.type(within(sheet).getByLabelText('What did you buy?'), 'taxi 5000')
  await userEvent.click(within(sheet).getByRole('button', { name: 'Add' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(screen.getByRole('heading', { name: 'History' })).toBeInTheDocument()
  expect(await screen.findByRole('link', { name: /Taxi/ })).toBeInTheDocument()
})

function GoTo({ to }: { to: string }) {
  const navigate = useNavigate()
  return <button type="button" onClick={() => navigate(to)}>{`go ${to}`}</button>
}

test('the + sheet stays closed after leaving the screen it was opened on', async () => {
  render(
    <MemoryRouter initialEntries={['/history']}>
      <AppRoutes />
      <GoTo to="/history" /><GoTo to="/" />
    </MemoryRouter>,
  )
  await userEvent.click(await screen.findByRole('button', { name: 'Add spending' }))
  const sheet = await screen.findByRole('dialog', { name: 'Add spending' })
  await userEvent.type(within(sheet).getByLabelText('What did you buy?'), 'taxi 5000')
  await userEvent.click(within(sheet).getByRole('button', { name: 'Edit before saving' }))
  expect(await screen.findByRole('heading', { name: 'Review' })).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'go /' }))
  await screen.findByRole('heading', { name: 'Home' })
  await userEvent.click(screen.getByRole('button', { name: 'go /history' }))
  await screen.findByRole('heading', { name: 'History' })
  expect(screen.queryByRole('dialog', { name: 'Add spending' })).toBeNull()
})

test('the + button is on every screen, Home and Review too', async () => {
  for (const [path, title] of [['/', 'Home'], ['/history', 'History'], ['/insights', 'Insights'], ['/money', 'Money'], ['/review', 'Review']]) {
    const { unmount } = renderAt(path)
    await screen.findByRole('heading', { name: title })
    await userEvent.click(screen.getByRole('button', { name: 'Add spending' }))
    expect(screen.getByRole('dialog', { name: 'Add spending' })).toBeInTheDocument()
    unmount()
  }
})

test('Money gathers savings, payments, budgets and settings', async () => {
  await setBudget('Food', 100_000)
  renderAt('/money')
  for (const [name, href] of [['Savings', '/savings'], ['Payments', '/payments'], ['Budgets', '/budgets'], ['Settings', '/settings']])
    expect(await screen.findByRole('link', { name: new RegExp(`^${name}`) })).toHaveAttribute('href', href)
  expect(await screen.findByText('1 limit')).toBeInTheDocument()
})

test('History filters by category and month, searches, and totals what is shown', async () => {
  await buy('Taxi', 5000, '2026-12-03', 'Transport')
  await buy('Bread', 1000, '2026-12-04', 'Groceries', 'Mazi')
  await buy('Taxi', 4000, '2026-11-20', 'Transport')
  renderAt('/history?category=Transport&month=2026-12')
  expect(await screen.findByLabelText('Filtered total')).toHaveTextContent('1 entry · 5,000 IQD spent')
  await userEvent.click(screen.getByRole('button', { name: 'Clear month Dec 2026' }))
  expect(await screen.findByLabelText('Filtered total')).toHaveTextContent('2 entries · 9,000 IQD spent')
  await userEvent.click(screen.getByRole('button', { name: 'All' }))
  await userEvent.type(screen.getByLabelText('Search history'), 'mazi')
  expect(await screen.findByLabelText('Filtered total')).toHaveTextContent('1 entry · 1,000 IQD spent')
  await userEvent.type(screen.getByLabelText('Search history'), 'zzz')
  expect(await screen.findByText('Nothing matches.')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
  expect(await screen.findAllByRole('link', { name: /Taxi/ })).toHaveLength(2)
})

test('a budget well ahead of pace warns on Home and shows a per-day figure', async () => {
  await setBudget('Food', 100_000)
  await buy('Lunch', 50_000, '2026-12-02', 'Food')
  renderAt('/')
  expect(await screen.findByText('Food: 50% used, ahead of pace')).toBeInTheDocument()
})

test('Budgets shows the day of the month and what is left per day', async () => {
  await setBudget('Food', 240_000)
  await buy('Lunch', 30_000, '2026-12-02', 'Food')
  renderAt('/budgets')
  expect(await screen.findByText(/day 8 of 31/)).toBeInTheDocument()
  // 210,000 left over 24 days is 8,750, a multiple of 250.
  expect(await screen.findByText(/^About/)).toHaveTextContent('About 8,750 IQD a day for the rest of the month')
})

test('Home compares this month with the same point last month', async () => {
  await buy('Lunch', 20_000, '2026-12-02', 'Food')
  await buy('Lunch', 15_000, '2026-11-03', 'Food')
  await buy('Dinner', 60_000, '2026-11-25', 'Food')
  renderAt('/')
  const card = await screen.findByRole('link', { name: 'This month so far' })
  expect(within(card).getByText('20,000 IQD')).toBeInTheDocument()
  expect(card).toHaveTextContent('Everyday spending this month')
  expect(card).toHaveTextContent('5,000 IQD more than this time last month')
})

test('a difference within 5% of last month is no news', async () => {
  await buy('Lunch', 20_900, '2026-12-02', 'Food')
  await buy('Lunch', 20_000, '2026-11-03', 'Food')
  renderAt('/')
  const card = await screen.findByRole('link', { name: 'This month so far' })
  expect(within(card).getByText('About the same as last month')).toHaveClass('text-muted')
  expect(card).not.toHaveTextContent('this time last month')
})

test('Home says when the last sync was', async () => {
  saveSettings({ apiUrl: 'https://example.invalid/exec', token: 't', lastSyncAt: '2026-12-08T08:55:00.000Z' })
  renderAt('/')
  expect(await screen.findByText('Synced 5 min ago')).toBeInTheDocument()
})

test('Money says first what needs attention', async () => {
  const base = { category: 'Bills', varies: false, currency: 'IQD', every_months: 1, due_day: 5, pay_from: 'everyday', active: true } as const
  await saveRecord('recurring', { ...base, name: 'Rent', amount: 400_000, next_due: '2026-12-05' })
  await saveRecord('recurring', { ...base, name: 'Internet', amount: 35_000, next_due: '2026-12-20' })
  await setBudget('Food', 10_000)
  await setBudget('Café', 50_000)
  await buy('Lunch', 12_000, '2026-12-02', 'Food')
  renderAt('/money')
  expect(await screen.findByRole('link', { name: /^Payments/ })).toHaveTextContent('Payments1 overdue · 2 payments')
  expect(screen.getByRole('link', { name: /^Budgets/ })).toHaveTextContent('Budgets1 over · 2 limits')
})

test.each(['/savings', '/payments', '/budgets', '/settings'])('%s goes back to Money', async (path) => {
  renderAt(path)
  await userEvent.click(await screen.findByRole('link', { name: 'Back to Money' }))
  expect(await screen.findByRole('heading', { name: 'Money' })).toBeInTheDocument()
})
