import 'fake-indexeddb/auto'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { saveReceipt } from '../../src/db/repo'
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

  const noStore = screen.getByRole('link', { name: /No store/ })
  expect(within(noStore).getByText('1 item')).toBeInTheDocument()
  expect(within(noStore).getByText('1,000 IQD')).toBeInTheDocument()
  expect(within(noStore).queryByLabelText('Waiting to sync')).toBeNull()
})

test('an empty history says so', async () => {
  renderAt('/history')
  expect(await screen.findByText('No receipts yet.')).toBeInTheDocument()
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
