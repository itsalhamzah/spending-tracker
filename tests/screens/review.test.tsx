import 'fake-indexeddb/auto'
import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { getReceipt, saveReceipt } from '../../src/db/repo'
import type { Currency } from '../../src/domain/types'
import { completeDraft } from '../../src/domain/validate'
import { compressImage } from '../../src/capture/image'
import { saveSettings } from '../../src/settings'
import { pushPending } from '../../src/sync/sync'
import { amounts, renderAt, sampleDraft } from './helpers'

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
  Element.prototype.scrollIntoView = vi.fn() // jsdom has none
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

/** Opens a saved receipt with these lines, given as quantity, unit price and total. */
async function openSaved(lines: [number, number, number][], currency: Currency = 'IQD') {
  const items = lines.map(([quantity, unit_price, line_total], i) => ({ ...sampleDraft().items[0], item: `Thing ${i + 1}`, quantity, unit_price, line_total }))
  const receipt = await saveReceipt(sampleDraft({ currency, receipt_total: null, items }), { source: 'text', fx_rate: currency === 'USD' ? 1300 : 1 })
  renderAt(`/review?receipt=${receipt.id}`)
  await screen.findByLabelText('Item 1 name')
  return receipt.id
}
const field = (name: 'quantity' | 'unit price' | 'line total', line = 1) => screen.getByLabelText<HTMLInputElement>(`Item ${line} ${name}`)
const shown = (line = 1) => [field('quantity', line).value, field('unit price', line).value, field('line total', line).value]
/** Taps a field and types over what is in it. */
const typeOver = (input: HTMLInputElement, text: string) => userEvent.type(input, text)
/** Long enough for a line to show its warnings. */
const pause = () => act(() => new Promise((done) => setTimeout(done, 700)))
/** Saves, and gives back each line as quantity, unit price and total. */
async function savedLines() {
  await userEvent.click(saveButton())
  await waitFor(async () => expect(vi.mocked(pushPending)).toHaveBeenCalled())
  const [receipt] = await db.receipts.toArray()
  return (await getReceipt(receipt.id))!.items.map((i) => [i.quantity, i.unit_price, i.line_total])
}

test('a corrected total takes the unit price along', async () => {
  await openSaved([[1, 4000, 4000]])
  await typeOver(field('line total'), '4500')
  expect(shown()).toEqual(['1', '4,500', '4,500'])
  expect(await savedLines()).toEqual([[1, 4500, 4500]])
})

test('a corrected unit price takes the total along', async () => {
  await openSaved([[3, 1000, 3000]])
  await typeOver(field('unit price'), '1250')
  expect(shown()).toEqual(['3', '1,250', '3,750'])
  expect(await savedLines()).toEqual([[3, 1250, 3750]])
})

test('a new quantity leaves the total that was paid, when neither price was typed', async () => {
  await openSaved([[1, 3000, 3000]])
  await typeOver(field('quantity'), '3')
  expect(shown()).toEqual(['3', '1,000', '3,000'])
  expect(await savedLines()).toEqual([[3, 1000, 3000]])
})

test('a new quantity leaves whichever price was typed last', async () => {
  await openSaved([[2, 1000, 2000]])
  await typeOver(field('unit price'), '1500')
  await typeOver(field('quantity'), '4')
  expect(shown()).toEqual(['4', '1,500', '6,000'])
  await typeOver(field('line total'), '5000')
  await typeOver(field('quantity'), '5')
  expect(shown()).toEqual(['5', '1,000', '5,000'])
  expect(await savedLines()).toEqual([[5, 1000, 5000]])
})

test('a new line filled in as total, then quantity, keeps its total', async () => {
  renderAt('/review')
  await userEvent.type(await screen.findByLabelText('Item 1 name'), 'Bread')
  await userEvent.type(field('line total'), '3000')
  await typeOver(field('quantity'), '3')
  expect(shown()).toEqual(['3', '1,000', '3,000'])
  expect(await savedLines()).toEqual([[3, 1000, 3000]])
})

test('lines nobody edits are saved as they were, whatever they add up to', async () => {
  const lines: [number, number, number][] = [[3, 333.33, 1000], [2, 500, 900], [1, 700, 700]]
  await openSaved(lines)
  // Through every field of the first two lines, without typing.
  await userEvent.click(screen.getByLabelText('Item 1 name'))
  while (document.activeElement !== screen.getByLabelText('Item 3 name')) await userEvent.tab()
  await typeOver(field('line total', 3), '800')
  expect(shown(1)).toEqual(['3', '333', '1,000'])
  expect(await savedLines()).toEqual([lines[0], lines[1], [1, 800, 800]])
})

test('a rounded unit price leaves the total alone', async () => {
  await openSaved([[1, 1000, 1000]])
  await typeOver(field('quantity'), '3')
  expect(shown()).toEqual(['3', '333', '1,000'])
  await userEvent.click(field('unit price'))
  await userEvent.tab()
  expect(await savedLines()).toEqual([[3, 333.33, 1000]])
})

test('an emptied price leaves the other one, and is worked out from it', async () => {
  await openSaved([[3, 333.33, 1000]])
  await userEvent.clear(field('line total'))
  expect(shown()).toEqual(['3', '333', ''])
  await typeOver(field('quantity'), '12')
  expect(shown()).toEqual(['12', '333', '4,000'])
  await userEvent.clear(field('unit price'))
  expect(shown()).toEqual(['12', '', '4,000'])
  expect(await savedLines()).toEqual([[12, 333.33, 4000]])
})

test('an emptied quantity changes nothing, and is back once he moves on', async () => {
  await openSaved([[3, 1000, 3000]])
  await typeOver(field('unit price'), '2000')
  await userEvent.clear(field('quantity'))
  expect(shown()).toEqual(['', '2,000', '6,000'])
  expect(amounts('6,000 IQD')).toHaveLength(1)
  await userEvent.tab()
  expect(shown()).toEqual(['3', '2,000', '6,000'])
  expect(await savedLines()).toEqual([[3, 2000, 6000]])
})

test('a quantity on its way to 0.5 never shows nonsense', async () => {
  await openSaved([[2, 1000, 2000]])
  await typeOver(field('quantity'), '0')
  expect(shown()).toEqual(['0', '1,000', '2,000'])
  await userEvent.keyboard('.5')
  expect(shown()).toEqual(['0.5', '4,000', '2,000'])
  await userEvent.keyboard('{Backspace}{Backspace}{Backspace}')
  await userEvent.tab()
  expect(shown()).toEqual(['0.5', '4,000', '2,000'])
  await typeOver(field('quantity'), '.25')
  await userEvent.tab()
  expect(shown()).toEqual(['0.25', '8,000', '2,000'])
  await typeOver(field('quantity'), '2.')
  await userEvent.tab()
  expect(shown()).toEqual(['2', '1,000', '2,000'])
})

test('a quantity left at 0 cannot be saved, and changes no price', async () => {
  await openSaved([[2, 1000, 2000]])
  await typeOver(field('quantity'), '0')
  await userEvent.click(saveButton())
  expect(shown()).toEqual(['0', '1,000', '2,000'])
  expect(screen.getByText('Thing 1: quantity must be more than 0')).toBeInTheDocument()
  expect(saveButton()).toBeDisabled()
  expect(pushPending).not.toHaveBeenCalled()
  await pause()
  expect(screen.queryByText(/×/)).toBeNull()
  await typeOver(field('quantity'), '4')
  expect(await savedLines()).toEqual([[4, 500, 2000]])
})

test('dollars keep their cents', async () => {
  await openSaved([[3, 1, 3]], 'USD')
  await typeOver(field('line total'), '12.')
  expect(shown()).toEqual(['3', '4.00', '12.'])
  await userEvent.type(field('line total'), '5', { initialSelectionStart: 3, initialSelectionEnd: 3 })
  expect(shown()).toEqual(['3', '4.17', '12.5'])
  expect(await savedLines()).toEqual([[3, 4.17, 12.5]])
})

test('a unit price that is only rounded gives no warning', async () => {
  await openSaved([[1, 5, 5]], 'USD')
  await typeOver(field('quantity'), '12') // 12 × $0.42 is $5.04
  await pause()
  expect(shown()).toEqual(['12', '0.42', '5.00'])
  expect(screen.queryByText(/×/)).toBeNull()
})

test('another currency drops the cents, and switching back brings them back', async () => {
  await openSaved([[2, 6.25, 12.5]], 'USD')
  await userEvent.selectOptions(screen.getByLabelText('Currency'), 'IQD')
  expect(shown()).toEqual(['2', '6', '13'])
  await userEvent.selectOptions(screen.getByLabelText('Currency'), 'USD')
  expect(shown()).toEqual(['2', '6.25', '12.50'])
  await userEvent.selectOptions(screen.getByLabelText('Currency'), 'IQD')
  expect(await savedLines()).toEqual([[2, 6.25, 13]])
})

test('numbers that do not fit are pointed out in their own line, once', async () => {
  await openSaved([[1, 700, 700], [2, 500, 1250], [1, 5, 5]])
  const card = (line: number) => screen.getByRole('group', { name: `Item ${line}` })
  expect(within(card(2)).getByText(/×/)).toHaveTextContent('2 × 500 IQD = 1,000 IQD, not 1,250 IQD')
  expect(within(card(3)).getByText(/looks too small/)).toHaveTextContent('5 IQD looks too small. Did you mean 5,000 IQD?')
  expect(screen.getAllByText(/×|looks too small/)).toHaveLength(2)
  expect(screen.queryByRole('region', { name: 'Warnings' })).toBeNull()
  await userEvent.click(field('line total', 1))
  expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled()
  await userEvent.click(field('line total', 2)) // it may be behind the Save bar
  expect(Element.prototype.scrollIntoView).toHaveBeenCalled()
  await typeOver(field('line total', 2), '1300')
  expect(screen.queryByText(/×/)).toBeNull()
})

test('a price half typed is not called too small, one left that way is', async () => {
  await openSaved([[1, 4000, 4000]])
  await typeOver(field('line total'), '4')
  expect(screen.queryByText(/looks too small/)).toBeNull()
  expect(await screen.findByText(/looks too small/)).toBeInTheDocument()
})

test("what the entry box couldn't read is said at the top, before he can save", async () => {
  renderAt('/review', { draft: sampleDraft({ warnings: ["Couldn't read: Costa (add each shop separately)"] }), source: 'text' })
  const note = await screen.findByText(/add each shop separately/)
  // Above the first field, so it can't sit out of sight below the items while Save works.
  expect(note.compareDocumentPosition(screen.getByLabelText('Store'))).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  expect(screen.getAllByText(/add each shop separately/)).toHaveLength(1)
})
