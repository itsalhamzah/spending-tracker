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
/** Its button, or the suggestion it has become because its name is being typed. */
const button = (item: string) => screen.queryByRole('button', { name: `+ ${item}` })
  ?? within(screen.getByRole('group', { name: 'Suggestions' })).getAllByRole('button').find((b) => b.textContent!.replace(/^\d+ kg /, '').startsWith(`${item} 5,000`))!
const tap = (item: string) => userEvent.click(button(item))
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

/** Taps a usual purchase with this in the box already, and returns what the box says then. */
async function tapAfter(typed: string, item: string) {
  await userEvent.clear(box())
  await userEvent.click(box())
  await userEvent.paste(typed)
  await tap(item)
  return (box() as HTMLTextAreaElement).value
}

test('a half-typed name is replaced by the usual purchase it is the start of', async () => {
  await usual('Milk')
  await usual('Tomato', { quantity: 2, unit: 'kg' })
  await usual('Lunch At Work')
  await usual('Milk 2L')
  await usual('Fish And Chips')
  await open()
  const milk = 'Milk 5000', tomato = '2 kg Tomato 5000'
  await userEvent.type(box(), 'mil')
  await screen.findByRole('group', { name: 'Suggestions' }) // all he bought before has been read
  for (const [typed, item, text] of [
    ['mil', 'Milk', milk], ['Milk ', 'Milk', milk], ['m', 'Milk', milk],
    ['bread 500, mil', 'Milk', `bread 500, ${milk}`], ['bread 500,mil', 'Tomato', 'bread 500, 2 kg Tomato 5000, mil'], ['bread 500\nmil', 'Milk', `bread 500\n${milk}`],
    ['bread 500 and mil', 'Milk', `bread 500 and ${milk}`], ['bread 500 mil', 'Milk', `bread 500, ${milk}`], ['I bought mil', 'Milk', `I bought ${milk}`],
    ['to', 'Tomato', tomato], ['bread 500,tom', 'Tomato', `bread 500, ${tomato}`], ['2 kg', 'Tomato', tomato], ['bread 500, 2 kg tom', 'Tomato', `bread 500, ${tomato}`],
    ['lunch at w', 'Lunch At Work', 'Lunch At Work 5000'], ['milk 2', 'Milk 2L', 'Milk 2L 5000'], ['fish and ch', 'Fish And Chips', 'Fish And Chips 5000'],
  ]) expect((await tapAfter(typed, item)).trimEnd(), typed).toBe(text)
})

test('another half-typed purchase stays last, to be typed on', async () => {
  await usual('Taxi', {}, 'Transport')
  await usual('Lunch At Work')
  await open()
  const taxi = 'Taxi 5000'
  for (const [typed, text] of [
    ['mil', `${taxi}, mil`], ['mil ', `${taxi}, mil `], ['bread 500, mil', `bread 500, ${taxi}, mil`], ['bread 500\nmil', `bread 500, ${taxi}, mil`],
    ['bread 500, 2 kg tom', `bread 500, ${taxi}, 2 kg tom`], ['3 coffees', `${taxi}, 3 coffees`],
    ['I spent 5000 on', `${taxi}, I spent 5000 on`], ['I lent Ali', `${taxi}, I lent Ali`],
  ]) expect(await tapAfter(typed, 'Taxi'), typed).toBe(text)

  await tapAfter('mil', 'Lunch At Work')
  expect(box()).toHaveFocus()
  await userEvent.keyboard('k 1000')
  expect(box()).toHaveValue('Lunch At Work 5000, milk 1000')
  expect(await add()).toEqual({ items: [['Lunch At Work', 1, 'pc', 5000, 'Food'], ['Milk', 1, 'pc', 1000, 'Groceries']], store: '' })
})

test('after anything finished, or a comma, the usual purchase comes last as before', async () => {
  await usual('Taxi', {}, 'Transport')
  await open()
  const taxi = 'Taxi 5000'
  for (const [typed, text] of [
    ['bread 500', `bread 500, ${taxi}`], ['bread 500 ', `bread 500, ${taxi}`], ['bread 500, ', `bread 500, ${taxi}`], ['bread 500\n', `bread 500, ${taxi}`],
    ['bread 5,000', `bread 5,000, ${taxi}`], ['bread, 500', `bread, 500, ${taxi}`], ['bread 500 at Maz', `bread 500 at Maz, ${taxi}`], ['milk, ', `milk, ${taxi}`],
    ['yesterday', `yesterday, ${taxi}`], ['card', `card, ${taxi}`], ['I went to KFC', `I went to KFC, ${taxi}`], ['I went to KFC and paid 9000 for lunch', `I went to KFC and paid 9000 for lunch, ${taxi}`],
    ['lunch 9000 at KFC, coffee 3000 at Costa', `lunch 9000 at KFC, coffee 3000 at Costa, ${taxi}`],
    // An amount on its own is of what he taps then.
    ['2 kg', `2 kg, ${taxi}`], ['bread 500, 2', `bread 500, 2, ${taxi}`],
    // Bought twice, typed or tapped.
    ['taxi 5000', `taxi 5000, ${taxi}`], [taxi, `${taxi}, ${taxi}`],
  ]) expect(await tapAfter(typed, 'Taxi'), typed).toBe(text)
})

test('a place he knows stays before the usual purchase bought there', async () => {
  await usual('Taxi', {}, 'Transport', 'Mazi')
  await open()
  await userEvent.type(box(), 'mazi')
  await screen.findByText("Couldn't read: mazi")
  await tap('Taxi')
  expect(box()).toHaveValue('mazi, Taxi 5000')
  expect(screen.getByLabelText('Also read')).toHaveTextContent('at Mazi')
})
