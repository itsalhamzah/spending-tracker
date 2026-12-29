import 'fake-indexeddb/auto'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { getReceipt, saveReceipt } from '../../src/db/repo'
import { completeDraft } from '../../src/domain/validate'
import { compressImage } from '../../src/capture/image'
import { saveSettings } from '../../src/settings'
import { pushPending } from '../../src/sync/sync'
import { renderAt, sampleDraft } from './helpers'

vi.mock('../../src/capture/image', () => ({ compressImage: vi.fn(async () => new Blob(['small'], { type: 'image/jpeg' })) }))
vi.mock('../../src/sync/sync', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  pushPending: vi.fn(async () => ({ pushed: 0, failed: 0 })),
}))

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  vi.mocked(pushPending).mockClear()
  vi.mocked(compressImage).mockClear()
  URL.createObjectURL = vi.fn(() => 'blob:test')
  URL.revokeObjectURL = vi.fn()
})
afterEach(() => {
  vi.useRealTimers()
})

const saveButton = () => screen.getByRole('button', { name: 'Save' })

test('manual entry starts with one empty row and today', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-30T10:00:00+03:00'))
  renderAt('/review')
  const name = await screen.findByLabelText('Item 1 name')
  expect(screen.queryByLabelText('Item 2 name')).toBeNull()
  expect(screen.getByLabelText('Date')).toHaveValue('2026-11-30')
  expect(saveButton()).toBeDisabled()
  await userEvent.type(name, 'Bread')
  await userEvent.type(screen.getByLabelText('Item 1 line total'), '3,000')
  await userEvent.click(saveButton())

  await screen.findByRole('heading', { name: 'Home' })
  const [receipt] = await db.receipts.toArray()
  expect(receipt).toMatchObject({ date: '2026-11-30', source: 'manual', currency: 'IQD', payment_method: 'cash', local_image: null })
  expect((await getReceipt(receipt.id))!.items).toEqual([expect.objectContaining({ item: 'Bread', quantity: 1, unit: 'pc', line_total: 3000, category: 'Other' })])
})

test('quantities keep their decimals and amounts are tidied when the field loses focus', async () => {
  renderAt('/review')
  await userEvent.type(await screen.findByLabelText('Item 1 name'), 'Tomato')
  await userEvent.clear(screen.getByLabelText('Item 1 quantity'))
  await userEvent.type(screen.getByLabelText('Item 1 quantity'), '0,5')
  await userEvent.type(screen.getByLabelText('Item 1 unit price'), '٣٠٠٠')
  await userEvent.tab()
  expect(screen.getByLabelText('Item 1 unit price')).toHaveValue('3,000')
  await userEvent.click(saveButton())
  await screen.findByRole('heading', { name: 'Home' })
  const [receipt] = await db.receipts.toArray()
  expect((await getReceipt(receipt.id))!.items[0]).toMatchObject({ quantity: 0.5, unit_price: 3000, line_total: 1500 })
})

test('rows can be added and removed', async () => {
  renderAt('/review')
  await screen.findByLabelText('Item 1 name')
  await userEvent.click(screen.getByRole('button', { name: 'Add item' }))
  expect(screen.getByLabelText('Item 2 name')).toBeInTheDocument()
  expect(screen.getByLabelText('Item 2 unit')).toHaveValue('pc')
  expect(screen.getByLabelText('Item 2 category')).toHaveValue('Other')
  await userEvent.click(screen.getByRole('button', { name: 'Remove item 1' }))
  expect(screen.queryByLabelText('Item 2 name')).toBeNull()
})

test('editing a receipt keeps its id', async () => {
  const defaults = { today: '2026-11-30', currency: 'IQD', payment_method: 'cash' } as const
  const original = await saveReceipt(completeDraft(sampleDraft(), defaults), { source: 'photo', fx_rate: 1 })
  renderAt(`/review?receipt=${original.id}`)
  const store = await screen.findByDisplayValue('Corner Shop')
  await userEvent.clear(store)
  await userEvent.type(store, 'Mazi')
  await userEvent.click(saveButton())
  await waitFor(async () => expect((await db.receipts.get(original.id))!.store).toBe('Mazi'))
  expect(await db.receipts.count()).toBe(1)
  expect((await getReceipt(original.id))!.items).toHaveLength(2)
  expect((await db.receipts.get(original.id))!.created_at).toBe(original.created_at)
})

test('editing a USD receipt keeps the rate it was saved with', async () => {
  saveSettings({ usdToIqd: 1500 })
  const defaults = { today: '2026-11-30', currency: 'USD', payment_method: 'card' } as const
  const usd = sampleDraft({ currency: 'USD', receipt_total: null, items: [{ ...sampleDraft().items[0], unit_price: 5, line_total: 10 }] })
  const original = await saveReceipt(completeDraft(usd, defaults), { source: 'photo', fx_rate: 1300 })
  renderAt(`/review?receipt=${original.id}`)
  await screen.findByDisplayValue('Corner Shop')
  await userEvent.click(saveButton())
  await waitFor(async () => expect((await db.receipts.get(original.id))!.sync_status).toBe('pending'))
  expect((await db.receipts.get(original.id))!.fx_rate).toBe(1300)
  expect((await getReceipt(original.id))!.items[0].amount_iqd).toBe(13000)
})


test('a draft from the quick box fills the form and saves with its source', async () => {
  renderAt('/review', { draft: completeDraft(sampleDraft(), { today: '2026-11-30', currency: 'IQD', payment_method: 'cash' }), source: 'text' })
  expect(await screen.findByDisplayValue('Corner Shop')).toBeInTheDocument()
  expect(screen.getByLabelText('Item 1 name')).toHaveValue('Tomato')
  expect(screen.getByLabelText('Item 2 line total')).toHaveValue('1,500')
  await userEvent.click(saveButton())
  await screen.findByRole('heading', { name: 'Home' })
  expect((await db.receipts.toArray())[0].source).toBe('text')
})

test('items that do not match the receipt total show a warning', async () => {
  renderAt('/review', { draft: sampleDraft({ receipt_total: 5000 }), source: 'text' })
  expect(await screen.findByText(/^Items add up to/)).toHaveTextContent('Items add up to 3,500 IQD but the receipt says 5,000 IQD')
})

test('items that match the receipt total show a tick', async () => {
  renderAt('/review', { draft: sampleDraft({ receipt_total: 3500 }), source: 'text' })
  expect(await screen.findByText(/· Receipt/)).toHaveTextContent('Items 3,500 IQD · Receipt 3,500 IQD ✓')
  expect(screen.queryByText(/Items add up to/)).toBeNull()
})

test('Save is disabled when an item name is empty', async () => {
  renderAt('/review', { draft: sampleDraft(), source: 'text' })
  const name = await screen.findByLabelText('Item 1 name')
  expect(saveButton()).toBeEnabled()
  await userEvent.clear(name)
  expect(saveButton()).toBeDisabled()
})

test('a USD draft with no rate cannot be saved', async () => {
  renderAt('/review', { draft: sampleDraft({ currency: 'USD', receipt_total: null }), source: 'text' })
  expect(await screen.findByText('Set the USD → IQD rate in Settings first')).toBeInTheDocument()
  expect(saveButton()).toBeDisabled()
})

test('Review keeps an attached photo with the receipt', async () => {
  renderAt('/review', { draft: sampleDraft(), source: 'text' })
  const input = await screen.findByLabelText('Attach photo or PDF')
  expect(input).toHaveAttribute('accept', 'image/*,application/pdf')
  await userEvent.upload(input, new File(['raw'], 'r.png', { type: 'image/png' }))
  expect(compressImage).toHaveBeenCalled()
  expect(await screen.findByRole('button', { name: 'Show the receipt full size' })).toBeInTheDocument()
  await userEvent.click(saveButton())
  await screen.findByRole('heading', { name: 'Home' })
  const [receipt] = await db.receipts.toArray()
  expect(receipt.local_image?.type).toBe('image/jpeg')
})

test('a PDF is kept as it is, and a big one is refused', async () => {
  renderAt('/review', { draft: sampleDraft(), source: 'text' })
  const input = await screen.findByLabelText('Attach photo or PDF')
  const big = new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'big.pdf', { type: 'application/pdf' })
  await userEvent.upload(input, big)
  expect(await screen.findByRole('alert')).toHaveTextContent('PDF is larger than 10 MB')
  await userEvent.upload(input, new File(['%PDF'], 'ok.pdf', { type: 'application/pdf' }))
  expect(await screen.findByRole('link', { name: 'Open PDF' })).toBeInTheDocument()
  expect(screen.queryByText('PDF is larger than 10 MB')).toBeNull()
  await userEvent.click(saveButton())
  await screen.findByRole('heading', { name: 'Home' })
  expect((await db.receipts.toArray())[0].local_image?.type).toBe('application/pdf')
  expect(compressImage).not.toHaveBeenCalled()
})

test("an image that cannot be read shows a message", async () => {
  vi.mocked(compressImage).mockRejectedValueOnce(new Error('boom'))
  renderAt('/review', { draft: sampleDraft(), source: 'text' })
  await userEvent.upload(await screen.findByLabelText('Attach photo or PDF'), new File(['raw'], 'r.png', { type: 'image/png' }))
  expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't read that image")
})

test('attaching to an edited receipt replaces its image', async () => {
  const defaults = { today: '2026-11-30', currency: 'IQD', payment_method: 'cash' } as const
  const original = await saveReceipt(completeDraft(sampleDraft(), defaults), { source: 'photo', fx_rate: 1, local_image: new Blob(['old'], { type: 'image/jpeg' }) })
  renderAt(`/review?receipt=${original.id}`)
  await userEvent.upload(await screen.findByLabelText('Attach photo or PDF'), new File(['raw'], 'r.png', { type: 'image/png' }))
  await screen.findByRole('button', { name: 'Show the receipt full size' })
  await userEvent.click(saveButton())
  await waitFor(async () => expect((await db.receipts.get(original.id))!.local_image?.size).toBe(5))
})

test('a missing total names its item, not its line number', async () => {
  renderAt('/review', { draft: sampleDraft(), source: 'text' })
  await userEvent.clear(await screen.findByLabelText('Item 2 unit price'))
  await userEvent.clear(screen.getByLabelText('Item 2 line total'))
  expect(await screen.findByText('Bread: line total is missing')).toBeInTheDocument()
})

test('item amounts get their commas while typing', async () => {
  renderAt('/review')
  await userEvent.type(await screen.findByLabelText('Item 1 line total'), '12500000')
  expect(screen.getByLabelText('Item 1 line total')).toHaveValue('12,500,000')
})

test('deleting a receipt that a sync has just removed says so, and nothing stays locked', async () => {
  const r = await saveReceipt(sampleDraft(), { source: 'manual', fx_rate: 1 })
  renderAt(`/review?receipt=${r.id}`)
  const remove = await screen.findByRole('button', { name: 'Delete receipt' })
  // What a pull does when the Sheet no longer has it.
  await db.receipts.delete(r.id)
  await db.items.clear()
  await userEvent.click(remove)
  expect(await screen.findByText("This entry isn't here any more.")).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Back to Home' })).toBeInTheDocument()
  expect(await db.receipts.count()).toBe(0)
  expect(pushPending).not.toHaveBeenCalled()
})

test('a delete that fails gives the reason and can be tried again', async () => {
  const r = await saveReceipt(sampleDraft(), { source: 'manual', fx_rate: 1 })
  renderAt(`/review?receipt=${r.id}`)
  const remove = await screen.findByRole('button', { name: 'Delete receipt' })
  const failing = vi.spyOn(db.receipts, 'put').mockRejectedValueOnce(new Error('The phone is full'))
  await userEvent.click(remove)
  expect(await screen.findByRole('alert')).toHaveTextContent('The phone is full')
  expect(saveButton()).toBeEnabled()
  expect((await getReceipt(r.id))?.items).toHaveLength(2) // nothing half deleted
  failing.mockRestore()
  await userEvent.click(remove)
  await waitFor(async () => expect(await getReceipt(r.id)).toBeUndefined())
})
