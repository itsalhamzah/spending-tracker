import 'fake-indexeddb/auto'
import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Dexie from 'dexie'
import { beforeEach, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { saveReceipt } from '../../src/db/repo'
import { localDate } from '../../src/domain/dates'
import type { DraftItem } from '../../src/domain/types'
import { completeDraft } from '../../src/domain/validate'
import { clearEntry } from '../../src/screens/components/entry-draft'
import { saveSettings } from '../../src/settings'
import { renderAt, sampleDraft } from './helpers'

vi.mock('../../src/sync/sync', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  pushPending: vi.fn(async () => ({ pushed: 0, failed: 0 })),
}))

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  act(() => clearEntry())
})

const box = () => screen.findByLabelText('What did you buy?')
const button = (name: string) => screen.findByRole('button', { name })
const add = () => screen.getByRole('button', { name: 'Add' })
const firstRow = () => within(screen.getByRole('list', { name: 'Preview' })).getAllByRole('listitem')[0]
const saved = async () => {
  await screen.findByText('Saved')
  return db.items.toArray()
}

/** Something bought today, whose price is the last one paid for it. */
async function bought(item: string, line_total: number, over: Partial<DraftItem> = {}) {
  const today = localDate()
  const draft = sampleDraft({ date: today, receipt_total: null, items: [{ ...sampleDraft().items[0], item, quantity: 1, unit: 'pc', unit_price: null, line_total, ...over }] })
  await saveReceipt(completeDraft(draft, { today, currency: 'IQD', payment_method: 'cash' }), { source: 'text', fx_rate: 1 })
}
const rows = () => within(screen.getByRole('list', { name: 'Preview' })).getAllByRole('listitem')
/** What each row says it costs, and its way back to the price as typed or in thousands. */
const shown = () => rows().map((row) => [row.querySelector('.amount')!.textContent, within(row).queryByRole('button', { name: /^(Keep|Make it) / })?.textContent ?? null])
/** What was saved from the box, which names no shop here. */
const added = async () => {
  await screen.findByText('Saved')
  return (await db.items.toArray()).filter((i) => i.store === '').sort((a, b) => a.line - b.line).map((i) => [i.item, i.quantity, i.unit_price, i.line_total])
}

test('taxi 7 is 7,000 at once, without a question', async () => {
  renderAt('/')
  await userEvent.type(await box(), 'taxi 7')
  expect(shown()).toEqual([['7,000 IQD', 'Keep 7 IQD']])
  expect(add()).toBeEnabled()
  await userEvent.click(add())
  expect(await added()).toEqual([['Taxi', 1, 7000, 7000]])
})

test('a small price can be kept, and changed back', async () => {
  renderAt('/')
  await userEvent.type(await box(), 'gum 100')
  await userEvent.click(await button('Keep 100 IQD for Gum'))
  expect(shown()).toEqual([['100 IQD', 'Make it 100,000 IQD']])
  await userEvent.click(await button('Make it 100,000 IQD for Gum'))
  expect(shown()).toEqual([['100,000 IQD', 'Keep 100 IQD']])
  await userEvent.click(await button('Keep 100 IQD for Gum'))
  await act(() => new Promise((ok) => setTimeout(ok, 600))) // no question comes after a pause either
  expect(screen.queryByRole('group', { name: 'Odd price' })).toBeNull()
  await userEvent.click(add())
  expect(await added()).toEqual([['Gum', 1, 100, 100]])
})

test('one of two small prices is kept, also while he types on, until the box is empty', async () => {
  renderAt('/')
  await userEvent.type(await box(), 'gum 100')
  await userEvent.click(await button('Keep 100 IQD for Gum'))
  await userEvent.clear(await box())
  await userEvent.type(await box(), 'gum 100')
  expect(shown()).toEqual([['100,000 IQD', 'Keep 100 IQD']])

  await userEvent.click(await button('Keep 100 IQD for Gum'))
  await userEvent.type(await box(), ', taxi 5, lunch 9000')
  expect(shown()).toEqual([['100 IQD', 'Make it 100,000 IQD'], ['5,000 IQD', 'Keep 5 IQD'], ['9,000 IQD', null]])
  await userEvent.click(add())
  expect(await added()).toEqual([['Gum', 1, 100, 100], ['Taxi', 1, 5000, 5000], ['Lunch', 1, 9000, 9000]])
})

test('the same small price in two rows: each button says which row it is in', async () => {
  renderAt('/')
  await userEvent.type(await box(), 'taxi 7, bread 7')
  await button('Keep 7 IQD for Taxi')
  await userEvent.click(await button('Keep 7 IQD for Bread'))
  // It counts for the price, wherever he typed it.
  expect(shown()).toEqual([['7 IQD', 'Make it 7,000 IQD'], ['7 IQD', 'Make it 7,000 IQD']])
})

test('a small price stays when it is what he paid the last time', async () => {
  await bought('Gum', 100)
  await bought('Rice', 100, { unit: 'kg' })
  renderAt('/')
  await userEvent.type(await box(), 'gum 100, 2 gum at 100 each, rice 100')
  // A piece of rice isn't a kilo of it.
  await waitFor(() => expect(shown()).toEqual([['100 IQD', 'Make it 100,000 IQD'], ['200 IQD', 'Make it 200,000 IQD'], ['100,000 IQD', 'Keep 100 IQD']]))
  await userEvent.clear(await box())
  await userEvent.type(await box(), 'gum 100')
  await userEvent.click(await button('Make it 100,000 IQD for Gum'))
  expect(shown()).toEqual([['100,000 IQD', 'Keep 100 IQD']])
  await userEvent.click(add())
  expect(await added()).toEqual([['Gum', 1, 100_000, 100_000]])
})

test('Add tapped before his last prices are known saves no other price than the one he saw', async () => {
  await bought('Gum', 100)
  let release = () => {}
  const held = new Promise<void>((ok) => { release = ok })
  const all = await db.items.toArray()
  vi.spyOn(db.items, 'toArray').mockImplementation((async () => { await held; return all }) as never)
  try {
    renderAt('/')
    await userEvent.type(await box(), 'gum 100')
    expect(shown()).toEqual([['100,000 IQD', 'Keep 100 IQD']])
    await userEvent.click(add())
    await act(async () => release())
    await screen.findByText(/^Not added yet/)
    expect(shown()).toEqual([['100 IQD', 'Make it 100,000 IQD']])
  } finally { vi.restoreAllMocks() }
  expect(await db.items.count()).toBe(1)
  await userEvent.click(add())
  expect(await added()).toEqual([['Gum', 1, 100, 100]])
})

test.each([
  ['3 coffees for 10', ['Coffee', 3, 3333.33, 10_000]],
  ['2.5 kg meat at 15 each', ['Meat', 2.5, 15_000, 37_500]],
  ['7 pens at 110 each', ['Pen', 7, 110, 770]],
  ['0.2 kg cheese at 1000 each', ['Cheese', 0.2, 1000, 200]], // the price is in full, only what it comes to is small
])('thousands are counted before rounding: %s', async (text, line) => {
  renderAt('/')
  await userEvent.type(await box(), text)
  await userEvent.click(add())
  expect(await added()).toEqual([line])
})

test('prices that were checked against a printed total', async () => {
  renderAt('/')
  await userEvent.click(await box())
  await userEvent.paste('lunch 9\ntea 2\ndiscount 1\ntotal 10')
  expect(shown()).toEqual([['9,000 IQD', 'Keep 9 IQD'], ['2,000 IQD', 'Keep 2 IQD'], ['-1,000 IQD', null]])
  await userEvent.click(add())
  await screen.findByText('Saved')
  expect(await db.receipts.toArray()).toEqual([expect.objectContaining({ items_total: 10_000, receipt_total: 10_000 })])

  // A total in full: they are what he paid.
  await userEvent.click(await box())
  await userEvent.paste('gum 100\nbread 200\ntotal 300')
  expect(shown()).toEqual([['100 IQD', 'Make it 100,000 IQD'], ['200 IQD', 'Make it 200,000 IQD']])
  await userEvent.click(await button('Make it 200,000 IQD for Bread'))
  expect(shown()).toEqual([['100 IQD', 'Make it 100,000 IQD'], ['200,000 IQD', 'Keep 200 IQD']])
})

test('an answer about an odd price is for a price he typed, not for one that was worked out', async () => {
  renderAt('/')
  await userEvent.type(await box(), 'taxi 3330')
  await userEvent.click(within(await screen.findByRole('group', { name: 'Odd price' })).getByRole('button', { name: '3,250 IQD' }))
  await userEvent.type(await box(), ', 0.333 kg meat at 10 each')
  expect(shown()).toEqual([['3,250 IQD', null], ['3,330 IQD', 'Keep 3 IQD']])
  expect(add()).toBeEnabled()
})

test('rent 500 is 500,000, and electricity follows what it cost the last time', async () => {
  await bought('Electricity', 90000)
  renderAt('/')
  await userEvent.type(await box(), 'rent 500{Enter}electricity 300{Enter}gum 500')
  await waitFor(() => expect(shown()).toEqual([['500,000 IQD', 'Keep 500 IQD'], ['300,000 IQD', 'Keep 300 IQD'], ['500 IQD', null]]))
  await userEvent.click(await button('Keep 300 IQD for Electricity'))
  // 300 dinars can't be paid in notes, but he has just said so.
  expect(shown()[1]).toEqual(['300 IQD', 'Make it 300,000 IQD'])
  await userEvent.click(add())
  expect(await added()).toEqual([['Rent', 1, 500000, 500000], ['Electricity', 1, 300, 300], ['Gum', 1, 500, 500]])
})

test('a short price that could also say how many is not added', async () => {
  renderAt('/')
  await userEvent.type(await box(), 'eggs 6 bread 500')
  expect(await screen.findByText(/6 \(what was this for\? Put each thing on its own line\)/)).toBeVisible()
  expect(add()).toBeDisabled()
})

test('dollars stay as typed', async () => {
  saveSettings({ usdToIqd: 1300 })
  renderAt('/')
  await userEvent.type(await box(), 'netflix $7')
  expect(shown()).toEqual([['$7.00', null]])
  await userEvent.click(add())
  expect(await added()).toEqual([['Netflix', 1, 7, 7]])
})

test('Edit takes the thousands to Review, where they need no second look', async () => {
  renderAt('/')
  await userEvent.type(await box(), 'taxi 7')
  await userEvent.click(await button('Edit before saving'))
  expect(await screen.findByLabelText('Item 1 line total')).toHaveValue('7,000')
  expect(screen.getByLabelText('Item 1 unit price')).toHaveValue('7,000')
  await act(() => new Promise((ok) => setTimeout(ok, 700)))
  expect(screen.queryByText(/looks too small/)).toBeNull()
})

test('a price in thousands is compared with the last one only once he pauses', async () => {
  await bought('Taxi', 5000, { category: 'Transport' })
  renderAt('/')
  await userEvent.type(await box(), 'taxi 5000')
  await screen.findByRole('button', { name: 'Category of Taxi: Transport' }) // his history is there
  await userEvent.type(await box(), '{Backspace}{Backspace}{Backspace}0')
  expect(shown()).toEqual([['50,000 IQD', 'Keep 50 IQD']])
  expect(screen.queryByLabelText(/than last time/)).toBeNull()
  expect(await screen.findByLabelText('900% more than last time')).toBeInTheDocument()
  await userEvent.click(await button('Keep 50 IQD for Taxi'))
  expect(screen.queryByLabelText(/than last time/)).toBeNull()
})

test('a category is corrected in the preview, saved, and known next time', async () => {
  renderAt('/')
  await userEvent.type(await box(), 'zorblat 5000')
  await userEvent.click(await button('Category of Zorblat: Other'))
  const sheet = within(await screen.findByRole('dialog', { name: 'Category of Zorblat' }))
  expect(sheet.getByRole('button', { name: 'Other' })).toHaveAttribute('aria-pressed', 'true')
  await userEvent.click(sheet.getByRole('button', { name: 'Health' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  // More text keeps the pick; a changed name is a new item, so it is guessed again.
  await userEvent.type(await box(), ', taxi 3000')
  expect(await button('Category of Zorblat: Health')).toBeInTheDocument()
  await userEvent.click(add())
  expect(await saved()).toContainEqual(expect.objectContaining({ item: 'Zorblat', category: 'Health' }))
  await userEvent.type(await box(), 'zorblat 5000')
  expect(await button('Category of Zorblat: Health')).toBeInTheDocument()
  await userEvent.clear(await box())
  await userEvent.type(await box(), 'quixle 5000')
  expect(await button('Category of Quixle: Other')).toBeInTheDocument()
})

test('closing the add sheet keeps the text, however it is closed, until it is added', async () => {
  renderAt('/history')
  const openSheet = async () => {
    await userEvent.click(await button('Add spending'))
    return screen.findByRole('dialog', { name: 'Add spending' })
  }
  const inSheet = async (sheet: HTMLElement) => within(sheet).getByLabelText('What did you buy?')
  let sheet = await openSheet()
  await userEvent.type(await inSheet(sheet), 'taxi 5000')
  await userEvent.click(within(sheet).getByRole('button', { name: 'Close' }))
  expect(screen.queryByRole('dialog')).toBeNull()

  sheet = await openSheet()
  expect(await inSheet(sheet)).toHaveValue('taxi 5000')
  await userEvent.keyboard('{Escape}')
  expect(screen.queryByRole('dialog')).toBeNull()

  sheet = await openSheet()
  expect(await inSheet(sheet)).toHaveValue('taxi 5000')
  await userEvent.click(sheet.parentElement!)
  expect(screen.queryByRole('dialog')).toBeNull()

  sheet = await openSheet()
  await userEvent.click(within(sheet).getByRole('button', { name: 'Add' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(await inSheet(await openSheet())).toHaveValue('')
})

test('Escape in the category list closes only that list', async () => {
  renderAt('/history')
  await userEvent.click(await button('Add spending'))
  await userEvent.type(await box(), 'taxi 5000')
  await userEvent.click(await button('Category of Taxi: Transport'))
  await screen.findByRole('dialog', { name: 'Category of Taxi' })
  await userEvent.keyboard('{Escape}')
  expect(screen.queryByRole('dialog', { name: 'Category of Taxi' })).toBeNull()
  expect(screen.getByRole('dialog', { name: 'Add spending' })).toBeInTheDocument()
})

test('Received in dollars needs the rate, and saves both amounts', async () => {
  renderAt('/')
  await userEvent.click(await button('Received'))
  await userEvent.click(screen.getByRole('radio', { name: 'USD' }))
  await userEvent.type(screen.getByLabelText('Amount'), '120.50')
  expect(screen.getByText('Set the USD → IQD rate in Settings first')).toBeInTheDocument()
  expect(add()).toBeDisabled()
  saveSettings({ usdToIqd: 1300 })
  await waitFor(() => expect(add()).toBeEnabled())
  await userEvent.click(add())
  await screen.findByText('Saved')
  expect(await db.income.toArray()).toEqual([expect.objectContaining({ amount: 120.5, currency: 'USD', fx_rate: 1300, amount_iqd: 156_650 })])
})

test('Lent or borrowed opens the debts form', async () => {
  renderAt('/')
  expect(await screen.findByRole('link', { name: 'Lent or borrowed' })).toHaveAttribute('href', '/debts?add=1')
})

test('/add opens Home with the box focused, and Home alone does not', async () => {
  const { unmount } = renderAt('/add')
  await waitFor(async () => expect(await box()).toHaveFocus())
  unmount()
  renderAt('/')
  expect(await box()).not.toHaveFocus()
})

/** Every save waits until the returned function is called, as while a sync writes many rows. */
async function holdSaves() {
  let release = () => {}
  const held = new Promise<void>((ok) => { release = ok })
  await new Promise<void>((started) => {
    void db.transaction('rw', db.receipts, db.items, db.debts, () => { started(); return Dexie.waitFor(held) })
  })
  return () => act(async () => release())
}
const names = async () => [...(await db.items.toArray()).map((i) => i.item), ...(await db.debts.toArray()).map((d) => `${d.type} ${d.person}`)].sort()

test.each([
  ['taxi 5000', ', milk 1000', ['Taxi'], ['Milk', 'Taxi']],
  ['I lent Ali 20,000', 'milk 1000', ['lent Ali'], ['Milk', 'lent Ali']],
])('what he types on while “%s” is saved stays, and only that', async (first, more, one, both) => {
  renderAt('/')
  await userEvent.type(await box(), first)
  await waitFor(() => expect(add()).toBeEnabled())
  const release = await holdSaves()
  await userEvent.click(add())
  await userEvent.type(await box(), more)
  await release()
  await screen.findByText('Saved')
  expect(await names()).toEqual(one)
  expect(await box()).toHaveValue(more)
  await userEvent.click(await button('Add'))
  await waitFor(async () => expect(await names()).toEqual(both))
})

test.each([['taxi 5000', ['Taxi']], ['I lent Ali 20,000', ['lent Ali']]])('“%s” added in the sheet is not there to add again on Home', async (text, once) => {
  renderAt('/')
  await userEvent.type(await box(), text)
  await userEvent.click(await button('Add spending'))
  const sheet = within(await screen.findByRole('dialog', { name: 'Add spending' }))
  await waitFor(() => expect(sheet.getByRole('button', { name: 'Add' })).toBeEnabled())
  const release = await holdSaves()
  await userEvent.click(sheet.getByRole('button', { name: 'Add' }))
  await userEvent.click(sheet.getByRole('button', { name: 'Close' }))
  const again = screen.queryByRole('button', { name: 'Add' })
  if (again) await userEvent.click(again)
  await release()
  await screen.findByText('Saved')
  await act(() => new Promise((ok) => setTimeout(ok, 50)))
  expect(await names()).toEqual(once)
  expect(await box()).toHaveValue('')
})

test('Edit right after Add does not take the purchase to Review as well', async () => {
  renderAt('/')
  await userEvent.type(await box(), 'taxi 5000')
  const edit = await button('Edit before saving')
  const release = await holdSaves()
  await userEvent.click(add())
  await userEvent.click(edit)
  await release()
  await screen.findByText('Saved')
  expect(screen.queryByRole('heading', { name: 'Review' })).toBeNull()
  expect(await names()).toEqual(['Taxi'])
})

test('when saving fails, the text is back as it was, before what he typed since', async () => {
  vi.spyOn(db.receipts, 'put').mockRejectedValueOnce(new Error('The phone is full'))
  renderAt('/')
  await userEvent.type(await box(), 'taxi 5')
  await userEvent.click(await button('Keep 5 IQD for Taxi'))
  await userEvent.click(add())
  await screen.findByText('The phone is full')
  expect(await box()).toHaveValue('taxi 5')
  await button('Make it 5,000 IQD for Taxi') // and that he keeps the 5

  vi.spyOn(db.receipts, 'put').mockRejectedValueOnce(new Error('Still full'))
  const release = await holdSaves()
  await userEvent.click(add())
  await userEvent.type(await box(), 'milk 1000')
  await release()
  await screen.findByText('Still full')
  expect(await box()).toHaveValue('taxi 5, milk 1000')
  expect(await names()).toEqual([])
})

test('a debt turned round stays so on every screen, and when saving it fails', async () => {
  renderAt('/')
  await userEvent.type(await box(), 'I lent Ali 20,000')
  await userEvent.click(await button('Wrong way round? Swap'))
  await screen.findByText(/^You borrowed/)
  await userEvent.click(screen.getByRole('link', { name: 'Settings' }))
  await userEvent.click(await button('Add spending'))
  await screen.findByText(/^You borrowed/)

  vi.spyOn(db.debts, 'toArray').mockRejectedValueOnce(new Error('The phone is full'))
  await waitFor(() => expect(add()).toBeEnabled())
  await userEvent.click(add())
  await screen.findByText('The phone is full')
  await screen.findByText(/^You borrowed/)
  await waitFor(() => expect(add()).toBeEnabled())
  await userEvent.click(add())
  await screen.findByText('Saved')
  expect(await names()).toEqual(['borrowed Ali'])
})

test.each([
  ['lunch 9000 at KFC, coffee 3000 at Costa', ', coffee 3000 at Costa', ['Lunch', 'Coffee'], ['9,000', '3,000']],
  ['yesterday taxi 5000\ntoday bread 1000', '\ntoday bread 1000', ['Taxi', 'Bread'], ['5,000', '1,000']],
])('two shops or two days in one entry: %j', async (text, second, items, prices) => {
  renderAt('/')
  await userEvent.click(await box())
  await userEvent.paste(text)
  expect(within(await screen.findByRole('list', { name: 'Not read' })).getAllByRole('listitem')).toHaveLength(1)
  expect(within(screen.getByRole('list', { name: 'Preview' })).getAllByRole('listitem').map((row) => row.textContent)).toEqual(items.map((item, i) => expect.stringContaining(`${item}${prices[i]} IQD`)))
  expect(add()).toBeDisabled()
  expect(await box()).toHaveValue(text)

  // Without the second one, the first can be added.
  await userEvent.type(await box(), '{Backspace}'.repeat(second.length))
  await waitFor(() => expect(screen.queryByRole('list', { name: 'Not read' })).toBeNull())
  expect(add()).toBeEnabled()
  await userEvent.paste(second)
  const problem = within(await screen.findByRole('list', { name: 'Not read' })).getByRole('listitem').textContent!
  await userEvent.click(await button('Edit before saving'))
  expect(await screen.findByLabelText('Item 1 name')).toHaveValue(items[0])
  expect(screen.getByLabelText('Item 2 name')).toHaveValue(items[1])
  expect(prices.map((_, i) => screen.getByLabelText<HTMLInputElement>(`Item ${i + 1} line total`).value)).toEqual(prices)
  expect(screen.getByText(problem)).toBeInTheDocument()
})

test('a price he corrects is shown corrected, and saved like that', async () => {
  renderAt('/')
  await userEvent.type(await box(), 'taxi 5000 no 6000')
  expect(firstRow()).toHaveTextContent('Taxi6,000 IQD')
  await userEvent.click(add())
  expect(await saved()).toEqual([expect.objectContaining({ item: 'Taxi', line_total: 6000 })])
})
