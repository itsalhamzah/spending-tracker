import 'fake-indexeddb/auto'
import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { categoryList } from '../../src/categories/list'
import { db } from '../../src/db/db'
import { saveRecord } from '../../src/db/records'
import { getReceipt, saveReceipt } from '../../src/db/repo'
import { localDate } from '../../src/domain/dates'
import type { DraftItem, ParsedDraft } from '../../src/domain/types'
import { completeDraft } from '../../src/domain/validate'
import { forReview, isSame, writtenOut } from '../../src/screens/components/buy-again'
import { clearEntry } from '../../src/screens/components/entry-draft'
import { readEntry, recall } from '../../src/screens/components/QuickEntry'
import { loadSettings, saveSettings } from '../../src/settings'
import { renderAt } from './helpers'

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

const line = (item: string, line_total: number, over: Partial<DraftItem> = {}): DraftItem =>
  ({ item, original_text: null, quantity: 1, unit: 'pc', unit_price: null, line_total, category: 'Other', ...over })
const old = async (items: DraftItem[], over: Partial<ParsedDraft> = {}, meta: { paid_from?: string; recurring_id?: string } = {}) => {
  const draft: ParsedDraft = { store: null, date: '2026-01-05', currency: 'IQD', payment_method: 'cash', receipt_total: null, warnings: [], items, ...over }
  return (await saveReceipt(completeDraft(draft, { today: '2026-01-05', currency: 'IQD', payment_method: 'cash' }), { source: 'text', fx_rate: 1500, ...meta })).id
}
const place = async (name: string, archived = false) => (await saveRecord('savings', { name, currency: 'IQD', goal: null, archived })).id
const box = () => screen.findByLabelText('What did you buy?')
const buyAgain = async (id: string) => {
  const { unmount } = renderAt(`/review?receipt=${id}`)
  await userEvent.click(await screen.findByRole('button', { name: 'Buy again' }))
  return unmount
}
const add = async (before: string) => {
  await userEvent.click(screen.getByRole('button', { name: 'Add' }))
  await screen.findByText('Saved')
  const [now] = (await db.receipts.toArray()).filter((r) => r.id !== before)
  return (await getReceipt(now.id))!
}
const plain = (items: { item: string; quantity: number; unit: string; line_total: number; category: string }[]) => items.map((i) => [i.item, i.quantity, i.unit, i.line_total, i.category])

test('a receipt from months ago is in the box in one tap, one thing on each line, and is added for today', async () => {
  const items = [line('Tomato', 3000, { quantity: 2, unit: 'kg', category: 'Food' }), line('Lunch At Work', 9000, { category: 'Food' }), line('Gum', 100), line('Recharge', 5760, { category: 'Bills' })]
  const id = await old(items, { store: 'Mazi', payment_method: 'card' })
  await buyAgain(id)
  expect(await box()).toHaveValue('2 kg Tomato 3000\nLunch At Work 9000\nGum 100\nRecharge 5760\nat Mazi\ncard')
  await waitFor(() => expect(screen.getByRole('button', { name: 'Add' })).toBeEnabled())
  expect(screen.getByRole('button', { name: 'Day: Today' })).toBeInTheDocument()
  const { receipt, items: again } = await add(id)
  expect(receipt).toMatchObject({ date: localDate(), store: 'Mazi', payment_method: 'card', paid_from: 'everyday', items_total: 17_860, currency: 'IQD' })
  expect(plain(again)).toEqual(plain((await getReceipt(id))!.items))
})

test('a line can be taken out or changed before Add', async () => {
  const id = await old([line('Milk', 1500, { category: 'Groceries' }), line('Bread', 1000, { category: 'Groceries' })])
  await buyAgain(id)
  expect(await box()).toHaveValue('Milk 1500\nBread 1000')
  await userEvent.type(await box(), '{Backspace}'.repeat('\nBread 1000'.length) + '{Enter}eggs 6')
  expect(plain((await add(id)).items)).toEqual([['Milk', 1, 'pc', 1500, 'Groceries'], ['Egg', 1, 'pc', 6000, 'Groceries']])
})

test('it is paid from the same place, unless that is no longer used', async () => {
  const qi = await place('QI Card'), safe = await place('Safe'), gone = await place('Old safe', true)
  const paid = async (paid_from: string, payment_method: 'cash' | 'qi') => {
    const id = await old([line('Taxi', 5000)], { payment_method }, { paid_from })
    const unmount = await buyAgain(id)
    await box()
    await screen.findByLabelText('Paid from')
    const text = (await box() as HTMLTextAreaElement).value
    const { receipt } = await add(id)
    unmount()
    await db.receipts.clear()
    await db.items.clear()
    return [text, receipt.payment_method, receipt.paid_from]
  }
  expect(await paid(qi, 'qi')).toEqual(['Taxi 5000', 'qi', qi])
  expect(await paid(safe, 'cash')).toEqual(['Taxi 5000', 'cash', safe])
  // Paid by Qi Card before there was a place for it.
  expect(await paid('everyday', 'qi')).toEqual(['Taxi 5000\nqi card', 'qi', 'everyday'])
  expect(await paid(gone, 'cash')).toEqual(['Taxi 5000', 'cash', 'everyday'])
  expect(await paid('deleted', 'cash')).toEqual(['Taxi 5000', 'cash', 'everyday'])
})

test('dollars stay dollars', async () => {
  saveSettings({ usdToIqd: 1500 })
  const id = await old([line('Netflix', 12.99, { category: 'Bills' }), line('Game', 5)], { currency: 'USD', payment_method: 'card' })
  await buyAgain(id)
  expect(await box()).toHaveValue('Netflix $12.99\nGame $5\ncard')
  await waitFor(() => expect(screen.getByRole('button', { name: 'Add' })).toBeEnabled())
  expect((await add(id)).receipt).toMatchObject({ currency: 'USD', items_total: 17.99, payment_method: 'card' })
})

test('what the box cannot say goes to Review as a new receipt', async () => {
  const id = await old([line('Shirt', 20_000, { category: 'Shopping', original_text: 'قميص' }), line('Discount', -2000)], { store: 'Costa', payment_method: 'other', receipt_total: 18_000 })
  await buyAgain(id)
  await screen.findByRole('heading', { name: 'Review' })
  expect(await screen.findByLabelText('Item 1 name')).toHaveValue('Shirt')
  expect(screen.getByLabelText('Item 2 line total')).toHaveValue('-2,000')
  expect(screen.getByLabelText('Date')).toHaveValue(localDate())
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
  await screen.findByRole('heading', { name: 'Home' })
  expect(await box()).toHaveValue('')
  const receipts = await db.receipts.toArray()
  expect(receipts).toHaveLength(2)
  const now = receipts.find((r) => r.id !== id)!
  expect(now).toMatchObject({ date: localDate(), store: 'Costa', payment_method: 'other', items_total: 18_000, receipt_total: null, source: 'manual' })
  expect((await getReceipt(now.id))!.items[0].original_text).toBe('قميص')
  expect(receipts.find((r) => r.id === id)).toMatchObject({ date: '2026-01-05', receipt_total: 18_000 })
})

test('text already in the box is left alone: the receipt opens in Review', async () => {
  const id = await old([line('Taxi', 5000)])
  renderAt(`/review?receipt=${id}`)
  await userEvent.click(await screen.findByRole('button', { name: 'Add spending' }))
  await userEvent.type(within(await screen.findByRole('dialog')).getByLabelText('What did you buy?'), 'milk 1')
  await userEvent.click(screen.getByRole('button', { name: 'Close' }))
  await userEvent.click(screen.getByRole('button', { name: 'Buy again' }))
  await screen.findByRole('heading', { name: 'Review' })
  await waitFor(() => expect(screen.getByLabelText('Date')).toHaveValue(localDate()))
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
  await screen.findByRole('heading', { name: 'Home' })
  expect(await box()).toHaveValue('milk 1')
  expect(await db.receipts.count()).toBe(2)
})

test('not for a regular payment or a refund, nor over changes that would be lost', async () => {
  const wait = async (id: string) => { const { unmount } = renderAt(`/review?receipt=${id}`); await screen.findByLabelText('Item 1 name'); return unmount }
  const offered = () => screen.queryByRole('button', { name: 'Buy again' })
  let unmount = await wait(await old([line('Internet', 45_000)], { store: 'Internet' }, { recurring_id: 'r1' }))
  expect(offered()).toBeNull()
  unmount()
  unmount = await wait(await old([line('Shoes', -15_000)]))
  expect(offered()).toBeNull()
  unmount()
  await wait(await old([line('Taxi', 5000)]))
  expect(offered()).toBeInTheDocument()
  await userEvent.type(screen.getByLabelText('Store'), 'M')
  expect(offered()).toBeNull()
})

// Whatever the names and numbers are: what is offered in the box is the receipt, and the rest goes to Review.
const NAMES = ['Taxi', 'Starbucks', 'Fish And Chips', 'Lunch At Work', 'Milk 2L', 'Coffee, Large', 'Tea/Coffee', '7up', 'Zain Card', 'Something', 'Friday Lunch', 'Gas (Cylinder)', 'Loan Payment', 'ماء', 'iPhone 15 Case',
  'Rent', 'Discount Card', 'Total', 'Refund Fee', 'Yesterday', 'at Mazi', '25/12 Cake', 'Milk', 'Bread', 'Panadol 500 Mg', 'Ali Owes Me', 'Cash', 'Bread From Safe', 'O\'Reilly Book', '3 In 1 Coffee', 'and', 'x3']
const SHOPS = ['', 'Mazi', 'KFC', 'H&M', 'Mazi Supermarket, Branch 2', '7 Eleven', 'Work', 'Milk', 'مطعم', 'Yesterday', 'Card', 'Safe', 'Total Station']
const PRICES = [5, 100, 200, 250, 750, 1000, 3333, 5003, 12_500, 1_250_000]
test('whatever is on the receipt, the box reads back exactly that or it goes to Review', async () => {
  const safe = await place('Safe')
  let seed = 7
  const pick = <T,>(of: readonly T[]): T => { seed = (seed * 48271) % 2147483647; return of[seed % of.length] }
  const today = localDate(), settings = loadSettings()
  let written = 0
  const review: string[] = []
  for (let n = 0; n < 250; n++) {
    await db.receipts.clear()
    await db.items.clear()
    const items = Array.from({ length: pick([1, 1, 2, 3, 5, 12]) }, () => {
      const unit = pick(['pc', 'pc', 'pc', 'kg', 'g', 'l', 'pack'] as const)
      return line(pick(NAMES), pick(PRICES), { unit, quantity: pick(unit === 'pc' ? [1, 1, 1, 3, 12] : [1, 0.5, 1.25, 500]), category: pick(['Food', 'Other', 'Bills'] as const) })
    })
    const id = await old(items, { store: pick(SHOPS), payment_method: pick(['cash', 'card', 'qi', 'other'] as const) }, { paid_from: pick(['everyday', safe]) })
    const bought = (await getReceipt(id))!
    const known = await recall()
    const found = writtenOut(bought, known.places).map((e) => ({ e, read: readEntry(e, known, settings, today, categoryList()) })).find(({ read }) => isSame(read, bought, known.places, today))
    if (!found) { review.push(JSON.stringify([bought.receipt.store, bought.receipt.payment_method, plain(bought.items)])); continue }
    written++
    expect(found.read.canAdd, found.e.text).toBe(true)
    expect(found.read.completed.items.reduce((s, i) => s + i.line_total!, 0)).toBe(bought.receipt.items_total)
    expect(plain(found.read.completed.items as never)).toEqual(plain(bought.items))
    expect(forReview(bought, known.places, today).draft.items).toHaveLength(items.length)
  }
  if (process.env.SHOW) (await import('node:fs')).writeFileSync(process.env.SHOW, review.join('\n'))
  expect(written).toBeGreaterThan(80)
}, 60_000)
