import 'fake-indexeddb/auto'
import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { saveReceipt } from '../../src/db/repo'
import { localDate } from '../../src/domain/dates'
import type { Category, DraftItem } from '../../src/domain/types'
import { completeDraft } from '../../src/domain/validate'
import { clearEntry } from '../../src/screens/components/entry-draft'
import { renderAt, sampleDraft } from './helpers'

// Names given in Review, or read from a photo by an older version, can be ones the entry box reads differently when typed.

vi.mock('../../src/sync/sync', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  pushPending: vi.fn(async () => ({ pushed: 0, failed: 0 })),
}))

/** Bought twice, so it is offered as a usual purchase. */
async function usual(item: string, over: Partial<DraftItem> = {}, category: Category = 'Food', store = '') {
  const today = localDate()
  const draft = sampleDraft({ store, date: today, receipt_total: null, items: [{ ...sampleDraft().items[0], item, quantity: 1, unit: 'pc', unit_price: null, line_total: 5000, category, ...over }] })
  for (let i = 0; i < 2; i++) await saveReceipt(completeDraft(draft, { today, currency: 'IQD', payment_method: 'cash' }), { source: 'text', fx_rate: 1 })
}

let before: Set<string>
beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  act(() => clearEntry())
})
const open = async () => {
  before = new Set((await db.items.toArray()).map((i) => i.id))
  renderAt('/')
  return screen.findByRole('group', { name: 'Usual purchases' })
}
const box = () => screen.getByLabelText('What did you buy?')
const tap = (item: string) => userEvent.click(screen.getByRole('button', { name: `+ ${item}` }))
const add = async () => {
  await userEvent.click(screen.getByRole('button', { name: 'Add' }))
  await waitFor(() => expect(box()).toHaveValue(''))
  const items = (await db.items.toArray()).filter((i) => !before.has(i.id)).sort((a, b) => a.line - b.line)
  const receipt = await db.receipts.get(items[0].receipt_id)
  return { items: items.map((i) => [i.item, i.quantity, i.unit, i.line_total, i.category]), store: receipt!.store }
}

test.each(['Starbucks', 'Fish And Chips', 'Lunch At Work', 'Milk 2L', 'Coffee, Large', 'Tea/Coffee', '7up', 'Zain Card', 'Something', 'Friday Lunch', 'Gas (Cylinder)', 'Loan Payment', 'ماء'])(
  'a usual purchase called "%s" is added under that name, with its category', async (name) => {
    await usual(name, {}, 'Health')
    await open()
    await tap(name)
    expect(box()).toHaveValue(`${name} 5000`)
    expect(within(await screen.findByRole('list', { name: 'Preview' })).getByText(name)).toBeInTheDocument()
    expect(await add()).toEqual({ items: [[name, 1, 'pc', 5000, 'Health']], store: '' })
  })

test('its name stays when the price, the amount or the place is changed after the tap', async () => {
  await usual('Fish And Chips')
  await open()
  await tap('Fish And Chips')
  await userEvent.clear(box())
  await tap('Fish And Chips')
  await userEvent.type(box(), '{Backspace}{Backspace}{Backspace}{Backspace}7500 at Mazi, taxi 3000')
  expect(await add()).toEqual({ items: [['Fish And Chips', 1, 'pc', 7500, 'Food'], ['Taxi', 1, 'pc', 3000, 'Transport']], store: 'Mazi' })
})

test('several such names together, one inside the other', async () => {
  await usual('Coffee, Large', { quantity: 2, unit: 'pack' })
  await usual('Coffee, Large Cups', {}, 'Groceries')
  await open()
  await tap('Coffee, Large Cups')
  await tap('Coffee, Large')
  expect(await add()).toEqual({ items: [['Coffee, Large Cups', 1, 'pc', 5000, 'Groceries'], ['Coffee, Large', 2, 'pack', 5000, 'Food']], store: '' })
})

test('Edit hands the name over as it is', async () => {
  await usual('Lunch At Work')
  await open()
  await tap('Lunch At Work')
  await userEvent.click(screen.getByRole('button', { name: 'Edit before saving' }))
  expect(await screen.findByDisplayValue('Lunch At Work')).toBeInTheDocument()
})

test('a part that cannot be read is shown as it was typed', async () => {
  await usual('Starbucks')
  await open()
  await tap('Starbucks')
  await userEvent.type(box(), ', Starbucks')
  expect(await screen.findByText("Couldn't read: Starbucks")).toBeInTheDocument()
})

test('a name typed without a tap, and one the box reads well, are read as before', async () => {
  await usual('Starbucks')
  await usual('Taxi', {}, 'Transport')
  await open()
  await tap('Taxi')
  await userEvent.type(box(), ' at Mazi, starbucks 4000')
  expect((await add()).items.map(([name]) => name)).toEqual(['Taxi', 'Starbuck'])
})
