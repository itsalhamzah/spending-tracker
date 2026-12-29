import 'fake-indexeddb/auto'
import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { saveReceipt } from '../../src/db/repo'
import { localDate } from '../../src/domain/dates'
import type { DraftItem } from '../../src/domain/types'
import { completeDraft } from '../../src/domain/validate'
import { clearEntry } from '../../src/screens/components/entry-draft'
import { loadSettings, saveSettings } from '../../src/settings'
import { renderAt, sampleDraft } from './helpers'

vi.mock('../../src/sync/sync', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  pushPending: vi.fn(async () => ({ pushed: 0, failed: 0 })),
}))

async function bought(item: string, line_total: number, store = '', over: Partial<DraftItem> = {}) {
  const today = localDate()
  const draft = sampleDraft({ store, date: today, receipt_total: null, items: [{ ...sampleDraft().items[0], item, quantity: 1, unit: 'pc', unit_price: null, line_total, category: 'Food', ...over }] })
  await saveReceipt(completeDraft(draft, { today, currency: 'IQD', payment_method: 'cash' }), { source: 'text', fx_rate: 1 })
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
  return screen.findByLabelText('What did you buy?')
}
const box = () => screen.getByLabelText('What did you buy?')
const suggestion = async (name: RegExp) => within(await screen.findByRole('group', { name: 'Suggestions' })).getByRole('button', { name })
const addButton = () => screen.getByRole('button', { name: 'Add' })
const added = async () => {
  await waitFor(() => expect(box()).toHaveValue(''))
  const items = (await db.items.toArray()).filter((i) => !before.has(i.id)).sort((a, b) => a.line - b.line)
  return { items: items.map((i) => [i.item, i.quantity, i.unit_price, i.line_total]), store: (await db.receipts.get(items[0].receipt_id))!.store }
}

test('a whole shop with two letters for each thing', async () => {
  await bought('Milk', 1500, 'Mazi')
  await bought('Starbucks', 4500)
  await open()
  await userEvent.type(box(), 'mi')
  await userEvent.click(await suggestion(/^Milk 1,500/))
  expect(box()).toHaveValue('Milk 1500 ')
  expect(box()).toHaveFocus()
  await userEvent.keyboard('st')
  await userEvent.click(await suggestion(/^Starbucks 4,500/))
  await userEvent.keyboard('at m')
  await userEvent.click(await suggestion(/^at Mazi/))
  await userEvent.click(addButton())
  // "Starbucks" typed out would be more than one Starbuck.
  expect(await added()).toEqual({ items: [['Milk', 1, 1500, 1500], ['Starbucks', 1, 4500, 4500]], store: 'Mazi' })
})

test('the usual purchases stay beside the suggestions, without the one that is suggested', async () => {
  for (let i = 0; i < 2; i++) { await bought('Milk', 1500); await bought('Taxi', 5000) }
  await open()
  await screen.findByRole('button', { name: '+ Milk' })
  await userEvent.type(box(), 'mi')
  await suggestion(/^Milk/)
  expect(screen.queryByRole('button', { name: '+ Milk' })).toBeNull()
  expect(screen.getByRole('button', { name: '+ Taxi' })).toBeInTheDocument()
})

const question = () => screen.findByRole('group', { name: 'Odd price' })

test('an odd price is asked about, and can be kept', async () => {
  await open()
  await userEvent.type(box(), 'taxi 5003')
  expect(addButton()).toBeDisabled()
  await userEvent.click(within(await question()).getByRole('button', { name: 'Keep 5,003 IQD' }))
  await userEvent.type(box(), ', bread 500') // and he isn't asked again
  await waitFor(() => expect(addButton()).toBeEnabled())
  await userEvent.click(addButton())
  expect((await added()).items).toEqual([['Taxi', 1, 5003, 5003], ['Bread', 1, 500, 500]])
})

test('or changed to the nearest price that can be paid', async () => {
  await open()
  await userEvent.type(box(), '2 kg tomato 3005')
  await userEvent.click(within(await question()).getByRole('button', { name: '3,000 IQD' }))
  expect(within(screen.getByRole('list', { name: 'Preview' })).getByText(/3,000/)).toBeInTheDocument()
  await userEvent.click(addButton())
  expect((await added()).items).toEqual([['Tomato', 2, 1500, 3000]])
  await userEvent.type(box(), 'taxi 3005') // another purchase is asked about again
  await question()
})

test('several are asked about together', async () => {
  await open()
  await userEvent.type(box(), 'taxi 5003, bread 510, milk 1000')
  expect(await question()).toHaveTextContent('Unusual prices for cash: 5,003, 510. Are they right?')
  expect(within(await question()).getAllByRole('button')).toHaveLength(1)
  await userEvent.click(within(await question()).getByRole('button', { name: 'Keep as typed' }))
  expect(addButton()).toBeEnabled()
})

test('not by card, in dollars, for a price that was worked out, or for the same price as the last time', async () => {
  saveSettings({ ...loadSettings(), usdToIqd: 1500 })
  await bought('Recharge', 5760)
  await open()
  for (const text of ['groceries 23,480 card', 'netflix $12.99', '7 pens at 110 each', 'recharge 5760', 'taxi 5250']) {
    await userEvent.clear(box())
    await userEvent.type(box(), text)
    await waitFor(() => expect(addButton(), text).toBeEnabled())
    expect(screen.queryByRole('group', { name: 'Odd price' }), text).toBeNull()
  }
})
