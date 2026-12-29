import 'fake-indexeddb/auto'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { saveReceipt } from '../../src/db/repo'
import { saveRecord } from '../../src/db/records'
import type { DraftItem, ParsedDraft } from '../../src/domain/types'
import { completeDraft } from '../../src/domain/validate'
import { pushPending } from '../../src/sync/sync'
import { addDays } from '../../src/domain/dates'
import { amounts, renderAt } from './helpers'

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

test('groups by month with its total, and by Today and Yesterday inside it', async () => {
  await save({ date: '2026-11-30', store: 'Mazi' })
  await save({ date: '2026-11-29', store: 'Corner Shop' })
  await save({ date: '2026-11-24', store: 'Carrefour' })
  await save({ date: '2026-10-31', store: 'Zara' }, [{ line_total: 60000, unit_price: 60000 }])
  await inc({ date: '2026-11-24' })
  renderAt('/history')
  const texts = (level: number) => screen.getAllByRole('heading', { level }).map((h) => h.textContent)
  const november = await screen.findByRole('region', { name: 'Nov 2026' })
  expect(texts(2)).toEqual(['Nov 2026', 'Oct 2026'])
  expect(texts(3)).toEqual(['Today', 'Yesterday', 'Tue 24 Nov', 'Sat 31 Oct'])
  expect(within(november).getByLabelText('This month in all')).toHaveTextContent('3,000 IQD spent')
  expect(within(screen.getByRole('region', { name: 'Oct 2026' })).getByLabelText('This month in all')).toHaveTextContent('60,000 IQD spent')
})

test('a row shows the store, category, item count and total, and says when it waits to sync', async () => {
  const usd = await save({ store: 'Carrefour Erbil', currency: 'USD' }, [{ unit_price: 10, line_total: 10 }, { item: 'Rice', unit_price: 2.5, line_total: 2.5 }], 1300)
  const synced = await save({ store: '' })
  await db.receipts.update(synced.id, { sync_status: 'synced' })
  renderAt('/history')

  const usdCard = await screen.findByRole('link', { name: /Carrefour Erbil/ })
  expect(usdCard).toHaveAttribute('href', `/review?receipt=${usd.id}`)
  expect(within(usdCard).getByText('2 items')).toBeInTheDocument()
  expect(within(usdCard).getByText('$12.50')).toBeInTheDocument()
  expect(within(usdCard).getByText('16,250 IQD')).toBeInTheDocument()
  expect(within(usdCard).getByText('Groceries')).toBeInTheDocument()
  expect(within(usdCard).getByText('Waiting to sync')).toBeInTheDocument()
  expect(usdCard).toHaveAccessibleName('Carrefour Erbil, $12.50, 16,250 IQD, Groceries, 2 items, waiting to sync')

  // With no store, the item names the purchase.
  const noStore = screen.getByRole('link', { name: /^Tomato/ })
  expect(within(noStore).queryByText('1 item')).toBeNull()
  // A list of dinars leaves the unit out; the row still says it aloud.
  expect(within(noStore).getByText('1,000')).toBeInTheDocument()
  expect(noStore).toHaveAccessibleName('Tomato, 1,000 IQD, Groceries')
  expect(within(noStore).queryByText('Waiting to sync')).toBeNull()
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
  expect(await screen.findAllByText('+50,000')).toHaveLength(2)
  expect(screen.getByRole('button', { name: 'From dad, +50,000 IQD, Received, waiting to sync' })).toBeInTheDocument()
  expect(screen.getByText('From dad')).toBeInTheDocument()
  expect(screen.getByText('Money in')).toBeInTheDocument()
  expect(screen.getByText('To Bank')).toBeInTheDocument()
  expect(within(screen.getByRole('button', { name: /^To Bank, 100,000 IQD/ })).getByText('100,000')).toBeInTheDocument()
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
  await waitFor(() => expect(screen.queryByRole('button', { name: /From dad/ })).toBeNull())
  expect(await db.income.get(i.id)).toMatchObject({ deleted: true, sync_status: 'pending' })
  expect(pushPending).toHaveBeenCalled()
  // Nothing is asked first, so it can be taken back.
  expect(screen.getByRole('status')).toHaveTextContent('Deleted · From dad · +50,000 IQD')
  await userEvent.click(screen.getByRole('button', { name: 'Undo' }))
  expect(await screen.findByRole('button', { name: /From dad/ })).toBeInTheDocument()
  expect(await db.income.get(i.id)).toMatchObject({ deleted: false, sync_status: 'pending', created_at: i.created_at, amount: 50000 })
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
  await waitFor(() => expect(screen.queryByRole('button', { name: /To Bank/ })).toBeNull())
  expect((await db.moves.get(m.id))!.deleted).toBe(true)
  expect(pushPending).toHaveBeenCalled()
  expect(screen.getByRole('status')).toHaveTextContent('Deleted · To Bank · 100,000 IQD')
})

test('deleting from review removes it from history', async () => {
  const r = await save({ store: 'Mazi' })
  renderAt(`/review?receipt=${r.id}`)
  await userEvent.click(await screen.findByRole('button', { name: 'Delete receipt' }))

  expect(await screen.findByRole('heading', { name: 'History' })).toBeInTheDocument()
  await waitFor(() => expect(screen.queryByRole('link', { name: /Mazi/ })).toBeNull())
  expect(await db.receipts.get(r.id)).toMatchObject({ deleted: true, sync_status: 'pending' })
  expect(pushPending).toHaveBeenCalled()
})

test('Undo brings a deleted receipt back as it was, also after the Sheet dropped it', async () => {
  const r = await save({ store: 'Mazi' }, [{ item: 'Pepsi' }, { item: 'Bread' }])
  const items = await db.items.where('receipt_id').equals(r.id).toArray()
  renderAt(`/review?receipt=${r.id}`)
  await userEvent.click(await screen.findByRole('button', { name: 'Delete receipt' }))
  expect(await screen.findByRole('status')).toHaveTextContent('Deleted · Mazi · 2,000 IQD')
  // Once the Sheet confirms a delete, the row leaves this phone too.
  await db.receipts.delete(r.id)
  await db.items.where('receipt_id').equals(r.id).delete()
  await userEvent.click(screen.getByRole('button', { name: 'Undo' }))
  expect(await screen.findByRole('link', { name: /^Mazi/ })).toBeInTheDocument()
  expect(await db.receipts.get(r.id)).toMatchObject({ deleted: false, sync_status: 'pending', created_at: r.created_at, store: 'Mazi' })
  expect(await db.items.where('receipt_id').equals(r.id).toArray()).toEqual(items)
})

test('a move says what it was, how much and when', async () => {
  const bank = await place('Bank')
  await mv({ savings_id: bank.id, date: '2026-11-29', note: 'For the trip' })
  renderAt('/history')
  await userEvent.click(await screen.findByRole('button', { name: /^To Bank/ }))
  const sheet = await screen.findByRole('dialog', { name: 'Move' })
  expect(await within(sheet).findByRole('heading', { name: 'To Bank' })).toBeInTheDocument()
  expect(amounts('100,000 IQD', sheet)).toHaveLength(1)
  expect(within(sheet).getByText('Yesterday · Moved to savings · For the trip')).toBeInTheDocument()
})

test('the date of money in can be corrected', async () => {
  const i = await inc()
  renderAt('/history')
  await userEvent.click(await screen.findByRole('button', { name: /From dad/ }))
  fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-11-02' } })
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByRole('heading', { name: 'Mon 2 Nov' })).toBeInTheDocument()
  expect(await db.income.get(i.id)).toMatchObject({ date: '2026-11-02', amount: 50000, created_at: i.created_at })
})

test('search finds amounts from their first digit, however they are typed, and names without accents', async () => {
  await save({ store: 'Mazi' }, [{ item: 'Pepsi', line_total: 5000, unit_price: 5000 }])
  await save({ store: 'Carrefour' }, [{ item: 'Rice', line_total: 15000, unit_price: 15000 }])
  await save({ store: 'Café Müller' }, [{ item: 'Tea', line_total: 2000, unit_price: 2000 }])
  await inc({ amount: 5000, amount_iqd: 5000 })
  await save({ store: 'Amazon', currency: 'USD' }, [{ item: 'Cable', line_total: 14.99, unit_price: 14.99 }], 1310)
  renderAt('/history')
  const field = await screen.findByLabelText('Search history')
  const rows = async (text: string) => {
    await userEvent.clear(field)
    await userEvent.type(field, text)
    return screen.queryAllByRole('listitem').map((li) => li.querySelector('a, button')!.getAttribute('aria-label')!.split(',')[0])
  }
  for (const typed of ['5000', '5,000', '٥٠٠٠', '5,000 IQD']) expect((await rows(typed)).sort()).toEqual(['From dad', 'Mazi'])
  expect(await rows('14.99')).toEqual(['Amazon'])
  expect(await rows('$14')).toEqual(['Amazon'])
  expect(await rows('19637')).toEqual(['Amazon']) // the dinars under the dollars
  expect(await rows('cafe mul')).toEqual(['Café Müller'])
  expect(await rows('pepsi')).toEqual(['Mazi'])
  await userEvent.click(screen.getByRole('button', { name: 'Clear search' }))
  expect(screen.getAllByRole('listitem')).toHaveLength(5)
})

test('kinds come before categories, and one choice is made at a time', async () => {
  const bank = await place('Bank')
  await save({ store: 'Mazi' })
  await save({ store: 'Kebab' }, [{ category: 'Food', line_total: 7000, unit_price: 7000 }])
  await inc()
  await mv({ savings_id: bank.id })
  renderAt('/history')
  const chips = await screen.findByRole('group', { name: 'Filter by kind or category' })
  expect(within(chips).getAllByRole('button').map((b) => b.textContent)).toEqual(['All', 'Spent', 'Received', 'Moves', 'Food', 'Groceries'])
  const total = () => screen.getByLabelText('Filtered total')
  await userEvent.click(within(chips).getByRole('button', { name: 'Received' }))
  expect(total()).toHaveTextContent('1 entry · 50,000 IQD received')
  await userEvent.click(within(chips).getByRole('button', { name: 'Moves' }))
  expect(total()).toHaveTextContent(/^1 entry$/)
  await userEvent.click(within(chips).getByRole('button', { name: 'Spent' }))
  expect(total()).toHaveTextContent('2 entries · 8,000 IQD spent')
  await userEvent.click(within(chips).getByRole('button', { name: 'Food' }))
  expect(within(chips).getByRole('button', { name: 'Spent' })).toHaveAttribute('aria-pressed', 'false')
  expect(total()).toHaveTextContent('1 entry · 7,000 IQD spent')
})

test('Back and Save on a receipt return to the History it came from, with its filters', async () => {
  await save({ store: 'Mazi' })
  await save({ store: 'Kebab' }, [{ category: 'Food' }])
  renderAt('/history?category=Food&q=keb')
  const back = async () => {
    expect(await screen.findByLabelText('Search history')).toHaveValue('keb')
    expect(screen.getByRole('button', { name: 'Food' })).toHaveAttribute('aria-pressed', 'true')
  }
  await userEvent.click(await screen.findByRole('link', { name: /^Kebab/ }))
  await userEvent.click(await screen.findByRole('link', { name: 'Back to History' }))
  await back()
  await userEvent.click(screen.getByRole('link', { name: /^Kebab/ }))
  await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }))
  await back()
  await userEvent.click(screen.getByRole('link', { name: /^Kebab/ }))
  await userEvent.click(await screen.findByRole('button', { name: 'Save' }))
  await back()
  expect(await screen.findByRole('status')).toHaveTextContent('Saved')
})

test('a payment named after its item does not say the name twice', async () => {
  const r = await save({ store: 'Rent' }, [{ item: 'Rent', category: 'Bills', line_total: 400000, unit_price: 400000 }])
  await db.receipts.update(r.id, { recurring_id: 'rec1', sync_status: 'synced' })
  renderAt('/history')
  expect(await screen.findByRole('link', { name: 'Rent, 400,000 IQD, Paid, Bills' })).toBeInTheDocument()
  expect(screen.getAllByText('Rent')).toHaveLength(1)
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

test('a long history is all there a moment later, in order, with whole months in the headings', async () => {
  const days = Array.from({ length: 150 }, (_, back) => addDays('2026-11-30', -back))
  const { id: _, ...one } = await inc({ amount: 1000, amount_iqd: 1000 })
  await db.income.clear()
  await db.income.bulkPut(days.map((date) => ({ ...one, id: date, date, note: date })))
  renderAt('/history')
  await waitFor(() => expect(screen.getAllByRole('listitem')).toHaveLength(150))
  expect(screen.getAllByRole('listitem').map((li) => li.querySelector('button')!.getAttribute('aria-label')!.split(',')[0])).toEqual(days)
  expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Nov 2026', 'Oct 2026', 'Sep 2026', 'Aug 2026', 'Jul 2026'])
  expect(screen.getAllByLabelText('This month in all').map((t) => t.textContent))
    .toEqual(['30,000 IQD received', '31,000 IQD received', '30,000 IQD received', '31,000 IQD received', '28,000 IQD received'])
  // What is found far down the list is there as well, and everything again after it.
  const field = screen.getByLabelText('Search history')
  await userEvent.type(field, '2026-07')
  expect(screen.getAllByRole('listitem')).toHaveLength(28)
  await userEvent.click(screen.getByRole('button', { name: 'Clear search' }))
  await waitFor(() => expect(screen.getAllByRole('listitem')).toHaveLength(150))
})

test('the search box keeps what is typed while the list is still being worked out', async () => {
  await save({ store: 'Mazi' })
  await save({ store: 'Zara' })
  renderAt('/history')
  const field = await screen.findByLabelText('Search history')
  act(() => {
    // React draws the list only when this act ends, as on a phone that is still busy with the letter before.
    fireEvent.change(field, { target: { value: 'm' } })
    expect(field).toHaveValue('m')
    fireEvent.change(field, { target: { value: 'maz' } })
    expect(field).toHaveValue('maz')
  })
  expect(field).toHaveValue('maz')
  expect(screen.getAllByRole('listitem')).toHaveLength(1)
  await userEvent.click(screen.getByRole('button', { name: 'Clear search' }))
  expect(field).toHaveValue('')
  expect(screen.getAllByRole('listitem')).toHaveLength(2)
  // A search that finds nothing can be cleared with the filters, and the box is empty then too.
  await userEvent.type(field, 'zzz')
  await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
  expect(screen.getByLabelText('Search history')).toHaveValue('')
  expect(screen.getAllByRole('listitem')).toHaveLength(2)
})

test('a filter chosen while a search is still being worked out keeps the search', async () => {
  await save({ store: 'Mazi' })
  await save({ store: 'Mazi', date: '2026-11-29' }, [{ category: 'Food' }])
  await save({ store: 'Zara' }, [{ category: 'Food' }])
  renderAt('/history')
  const field = await screen.findByLabelText('Search history')
  act(() => {
    fireEvent.change(field, { target: { value: 'maz' } })
    fireEvent.click(screen.getByRole('button', { name: 'Food' }))
  })
  expect(field).toHaveValue('maz')
  expect(screen.getByLabelText('Filtered total')).toHaveTextContent('1 entry · 1,000 IQD spent')
})
