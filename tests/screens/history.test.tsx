import 'fake-indexeddb/auto'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { saveReceipt } from '../../src/db/repo'
import { saveRecord } from '../../src/db/records'
import type { DraftItem, ParsedDraft } from '../../src/domain/types'
import { completeDraft } from '../../src/domain/validate'
import { pushPending } from '../../src/sync/sync'
import { renderAt } from './helpers'

vi.mock('../../src/sync/sync', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  pushPending: vi.fn(async () => ({ pushed: 0, failed: 0 })),
}))

const defaults = { today: '2026-11-30', currency: 'IQD', payment_method: 'cash' } as const
function save(over: Partial<ParsedDraft>, items: Partial<DraftItem>[] = [{}], fx_rate = 1) {
  return saveReceipt(completeDraft({
    store: 'Corner Shop', date: '2026-11-30', currency: 'IQD', payment_method: 'cash', receipt_total: null, warnings: [], ...over,
    items: items.map((i) => ({ item: 'Tomato', original_text: null, quantity: 1, unit: 'pc', unit_price: 1000, line_total: 1000, category: 'Groceries', ...i })),
  }, defaults), { source: 'manual', fx_rate })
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

test('groups by Today and Yesterday', async () => {
  await save({ date: '2026-11-30', store: 'Mazi' })
  await save({ date: '2026-11-29', store: 'Corner Shop' })
  await save({ date: '2026-11-24', store: 'Carrefour' })
  renderAt('/history')
  const headings = await screen.findAllByRole('heading', { level: 2 })
  expect(headings.map((h) => h.textContent)).toEqual(['Today', 'Yesterday', 'Tue 24 Nov'])
})

test('a card shows the store, item count, total and a dot while waiting to sync', async () => {
  const usd = await save({ store: 'Carrefour Erbil', currency: 'USD' }, [{ unit_price: 10, line_total: 10 }, { item: 'Rice', unit_price: 2.5, line_total: 2.5 }], 1300)
  const synced = await save({ store: '' })
  await db.receipts.update(synced.id, { sync_status: 'synced' })
  renderAt('/history')

  const usdCard = await screen.findByRole('link', { name: /Carrefour Erbil/ })
  expect(usdCard).toHaveAttribute('href', `/review?receipt=${usd.id}`)
  expect(within(usdCard).getByText('2 items')).toBeInTheDocument()
  expect(within(usdCard).getByText('$12.50')).toBeInTheDocument()
  expect(within(usdCard).getByText('16,250 IQD')).toBeInTheDocument()
  expect(within(usdCard).getByLabelText('Waiting to sync')).toBeInTheDocument()

  // With no store, the item names the purchase.
  const noStore = screen.getByRole('link', { name: /^Tomato/ })
  expect(within(noStore).queryByText('1 item')).toBeNull()
  expect(within(noStore).getByText('1,000 IQD')).toBeInTheDocument()
  expect(within(noStore).queryByLabelText('Waiting to sync')).toBeNull()
})

test('an empty history says so and links Home', async () => {
  renderAt('/history')
  expect(await screen.findByText(/^Nothing yet\./)).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/')
})

const inc = (over: Record<string, unknown> = {}) => saveRecord('income', { date: '2026-11-30', amount: 50000, currency: 'IQD', fx_rate: 1, amount_iqd: 50000, note: 'From dad', ...over } as never)
const mv = (over: Record<string, unknown> = {}) => saveRecord('moves', { date: '2026-11-30', type: 'to_savings', savings_id: null, amount: 100000, currency: 'IQD', fx_rate: 1, amount_iqd: 100000, note: '', ...over } as never)
const place = (name: string) => saveRecord('savings', { name, currency: 'IQD', goal: null, archived: false })

test('History shows money in, moves and payments with the purchases', async () => {
  const bank = await place('Bank')
  await save({ store: 'Mazi' })
  await save({ store: 'Internet' }).then((r) => db.receipts.update(r.id, { recurring_id: 'rec1' }))
  await inc()
  await inc({ note: '' })
  await mv({ savings_id: bank.id })
  await mv({ type: 'from_savings', savings_id: bank.id, amount: 5000, amount_iqd: 5000 })
  await mv({ type: 'update', savings_id: null, amount: -2000, amount_iqd: -2000 })
  await mv({ type: 'to_savings', savings_id: 'gone' })
  renderAt('/history')
  expect(await screen.findAllByText('+50,000 IQD')).toHaveLength(2)
  expect(screen.getByText('From dad')).toBeInTheDocument()
  expect(screen.getByText('Money in')).toBeInTheDocument()
  expect(screen.getByText('To Bank')).toBeInTheDocument()
  expect(within(screen.getByRole('button', { name: /To Bank/ })).getByText('100,000 IQD')).toBeInTheDocument()
  expect(screen.getByText('From Bank')).toBeInTheDocument()
  expect(screen.getByText('To Savings')).toBeInTheDocument()
  expect(screen.getByText('Balance update')).toBeInTheDocument()
  expect(screen.getByText('Everyday')).toBeInTheDocument()
  expect(screen.getByText('Internet')).toBeInTheDocument()
  expect(screen.getByText('Paid')).toBeInTheDocument()
  expect(screen.getByText('Mazi')).toBeInTheDocument()
  expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(1)
})

test('deleting money in from History', async () => {
  const i = await inc()
  renderAt('/history')
  await userEvent.click(await screen.findByRole('button', { name: /From dad/ }))
  await userEvent.click(screen.getByRole('button', { name: 'Delete' }))
  const confirm = screen.getAllByRole('dialog').at(-1)!
  expect(confirm).toHaveTextContent('Delete this? It will also be removed from the Sheet.')
  await userEvent.click(within(confirm).getByRole('button', { name: 'Delete' }))
  await waitFor(() => expect(screen.queryByText('From dad')).toBeNull())
  expect(await db.income.get(i.id)).toMatchObject({ deleted: true, sync_status: 'pending' })
  expect(pushPending).toHaveBeenCalled()
})

test('editing money in updates the amount and the IQD value', async () => {
  const i = await inc({ currency: 'USD', amount: 10, fx_rate: 1300, amount_iqd: 13000, note: 'Gift' })
  renderAt('/history')
  await userEvent.click(await screen.findByRole('button', { name: /Gift/ }))
  const amount = screen.getByLabelText('Amount')
  await userEvent.clear(amount)
  await userEvent.type(amount, '20')
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(async () => expect(await db.income.get(i.id)).toMatchObject({ amount: 20, amount_iqd: 26000, note: 'Gift', sync_status: 'pending' }))
  expect(await screen.findByText('+$20.00')).toBeInTheDocument()
  expect(pushPending).toHaveBeenCalled()
})

test('deleting a move from History', async () => {
  const bank = await place('Bank')
  const m = await mv({ savings_id: bank.id })
  renderAt('/history')
  await userEvent.click(await screen.findByRole('button', { name: /To Bank/ }))
  await userEvent.click(screen.getByRole('button', { name: 'Delete' }))
  const confirm = screen.getAllByRole('dialog').at(-1)!
  await userEvent.click(within(confirm).getByRole('button', { name: 'Delete' }))
  await waitFor(() => expect(screen.queryByText('To Bank')).toBeNull())
  expect((await db.moves.get(m.id))!.deleted).toBe(true)
  expect(pushPending).toHaveBeenCalled()
})

test('deleting from review removes it from history', async () => {
  const r = await save({ store: 'Mazi' })
  renderAt(`/review?receipt=${r.id}`)
  await userEvent.click(await screen.findByRole('button', { name: 'Delete receipt' }))
  const dialog = screen.getByRole('dialog')
  expect(dialog).toHaveTextContent('Delete this receipt? It will also be removed from the Sheet.')
  await userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))

  expect(await screen.findByRole('heading', { name: 'History' })).toBeInTheDocument()
  await waitFor(() => expect(screen.queryByText('Mazi')).toBeNull())
  expect(await db.receipts.get(r.id)).toMatchObject({ deleted: true, sync_status: 'pending' })
  expect(pushPending).toHaveBeenCalled()
})

test('cancelling the delete keeps the receipt', async () => {
  const r = await save({ store: 'Mazi' })
  renderAt(`/review?receipt=${r.id}`)
  await userEvent.click(await screen.findByRole('button', { name: 'Delete receipt' }))
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect((await db.receipts.get(r.id))!.deleted).toBe(false)
})

test('Delete is only offered for saved receipts', async () => {
  renderAt('/review')
  await screen.findByLabelText('Item 1 name')
  expect(screen.queryByRole('button', { name: 'Delete receipt' })).toBeNull()
})

test('a day shows what was spent, and a store with one item names the item', async () => {
  await save({ store: 'Mazi' }, [{ item: 'Pepsi', line_total: 4500, unit_price: 4500 }])
  await save({ store: '' }, [{ item: 'Taxi', line_total: 5000, unit_price: 5000 }])
  await save({ store: '' }, [{ item: 'Tomato' }, { item: 'Bread' }, { item: 'Rice' }])
  renderAt('/history')
  expect(await screen.findByLabelText('Spent this day')).toHaveTextContent('12,500 IQD spent')
  expect(within(screen.getByRole('link', { name: /^Mazi/ })).getByText('Pepsi')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: /^Taxi/ })).toBeInTheDocument()
  expect(within(screen.getByRole('link', { name: /^Tomato, Bread \+1/ })).getByText('3 items')).toBeInTheDocument()
})
