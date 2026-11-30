import 'fake-indexeddb/auto'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { getReceipt, saveReceipt } from '../../src/db/repo'
import { completeDraft } from '../../src/domain/validate'
import { saveSettings } from '../../src/settings'
import { pushPending } from '../../src/sync/sync'
import { renderAt, sampleDraft, seedCapture } from './helpers'

vi.mock('../../src/sync/sync', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  pushPending: vi.fn(async () => ({ pushed: 0, failed: 0 })),
}))

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  vi.mocked(pushPending).mockClear()
})
afterEach(() => {
  vi.useRealTimers()
})

const saveButton = () => screen.getByRole('button', { name: 'Save' })

test('review shows a ready capture with the totals warning', async () => {
  await seedCapture()
  renderAt('/review?capture=c1')
  expect(await screen.findByDisplayValue('Corner Shop')).toBeInTheDocument()
  expect(screen.getByText('Items add up to 3,500 IQD but the receipt says 4,000 IQD')).toBeInTheDocument()
  expect(screen.getByText(/Items 3,500 IQD · Receipt 4,000 IQD/)).toBeInTheDocument()
  expect(screen.getByDisplayValue('صمون')).toBeInTheDocument()
})

test('Save writes the receipt, removes the capture and returns to Add', async () => {
  await seedCapture({ draft: sampleDraft({ receipt_total: 3500 }) })
  renderAt('/review?capture=c1')
  await screen.findByDisplayValue('Corner Shop')
  expect(screen.getByText(/Items 3,500 IQD · Receipt 3,500 IQD ✓/)).toBeInTheDocument()
  await userEvent.click(saveButton())

  expect(await screen.findByRole('heading', { name: 'Add spending' })).toBeInTheDocument()
  expect(screen.getByText('Saved')).toBeInTheDocument()
  const [receipt] = await db.receipts.toArray()
  expect(receipt).toMatchObject({ store: 'Corner Shop', date: '2026-11-29', source: 'photo', items_total: 3500, sync_status: 'pending' })
  expect(await (receipt.local_image as Blob).text()).toBe('jpeg bytes')
  expect((await getReceipt(receipt.id))!.items.map((i) => [i.item, i.quantity, i.line_total])).toEqual([['Tomato', 2, 2000], ['Bread', 3, 1500]])
  expect(await db.captures.count()).toBe(0)
  expect(pushPending).toHaveBeenCalled()
})

test('Save is disabled when an item name is empty', async () => {
  await seedCapture({ draft: sampleDraft({ items: [{ ...sampleDraft().items[0], item: '' }] }) })
  renderAt('/review?capture=c1')
  await screen.findByDisplayValue('Corner Shop')
  expect(saveButton()).toBeDisabled()
  expect(screen.getByText('Line 1: item name is empty')).toBeInTheDocument()
})

test('USD without a rate blocks saving', async () => {
  saveSettings({ usdToIqd: null })
  await seedCapture({ draft: sampleDraft({ currency: 'USD', receipt_total: null }) })
  renderAt('/review?capture=c1')
  await screen.findByDisplayValue('Corner Shop')
  expect(saveButton()).toBeDisabled()
  expect(screen.getByText('Set the USD → IQD rate in Settings first')).toBeInTheDocument()
})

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

  await screen.findByRole('heading', { name: 'Add spending' })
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
  await screen.findByRole('heading', { name: 'Add spending' })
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

test('Discard deletes the capture and returns to Add', async () => {
  await seedCapture()
  renderAt('/review?capture=c1')
  await screen.findByDisplayValue('Corner Shop')
  await userEvent.click(screen.getByRole('button', { name: 'Discard' }))
  await screen.findByRole('heading', { name: 'Add spending' })
  expect(await db.captures.count()).toBe(0)
})

test('a capture that could not be read opens as an empty form and keeps its image on save', async () => {
  await seedCapture({ status: 'failed', draft: null, error: "Couldn't read this. Retry or enter it manually." })
  renderAt('/review?capture=c1')
  await userEvent.type(await screen.findByLabelText('Item 1 name'), 'Tea')
  await userEvent.type(screen.getByLabelText('Item 1 line total'), '500')
  await userEvent.click(saveButton())
  await screen.findByRole('heading', { name: 'Add spending' })
  const [receipt] = await db.receipts.toArray()
  expect(receipt.source).toBe('photo')
  expect(await (receipt.local_image as Blob).text()).toBe('jpeg bytes')
})

test('AI warnings are shown with the checks', async () => {
  await seedCapture({ draft: sampleDraft({ warnings: ['The last line is blurry'] }) })
  renderAt('/review?capture=c1')
  const warnings = await screen.findByRole('region', { name: 'Warnings' })
  expect(within(warnings).getByText('The last line is blurry')).toBeInTheDocument()
})
