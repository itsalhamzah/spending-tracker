import 'fake-indexeddb/auto'
import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Dexie from 'dexie'
import { beforeEach, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { saveSettings } from '../../src/settings'
import { renderAt } from './helpers'

vi.mock('../../src/sync/sync', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  pushPending: vi.fn(async () => ({ pushed: 0, failed: 0 })),
}))

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
})

const box = () => screen.findByLabelText('What did you buy?')
const button = (name: string) => screen.findByRole('button', { name })
const add = () => screen.getByRole('button', { name: 'Add' })
const firstRow = () => within(screen.getByRole('list', { name: 'Preview' })).getAllByRole('listitem')[0]
const saved = async () => {
  await screen.findByText('Saved')
  return db.items.toArray()
}

test('a price below the smallest note waits for an answer, and thousands is one tap', async () => {
  renderAt('/')
  await userEvent.type(await box(), 'taxi 5')
  expect(add()).toBeDisabled()
  await userEvent.click(await button('5,000 IQD'))
  expect(firstRow()).toHaveTextContent('Taxi5,000 IQD')
  expect(screen.queryByRole('group', { name: 'Small price' })).toBeNull()
  await userEvent.click(add())
  expect(await saved()).toEqual([expect.objectContaining({ item: 'Taxi', line_total: 5000, unit_price: 5000 })])
})

test('a small price can be kept, and changing the text asks again', async () => {
  renderAt('/')
  await userEvent.type(await box(), 'gum 100')
  await userEvent.click(await button('Keep 100 IQD'))
  expect(add()).toBeEnabled()
  await userEvent.type(await box(), ', taxi 5')
  expect(add()).toBeDisabled()
  await userEvent.click(await button('Keep as typed'))
  await userEvent.click(add())
  expect((await saved()).map((i) => i.line_total).sort((a, b) => a - b)).toEqual([5, 100])
})

test('several small prices get one question, and full prices stay as typed', async () => {
  renderAt('/')
  await userEvent.type(await box(), 'taxi 5, bread 2, lunch 9000')
  expect(await screen.findByText('2 prices look too small. Did you mean thousands?')).toBeInTheDocument()
  await userEvent.click(await button('Read as thousands'))
  await userEvent.click(add())
  expect((await saved()).map((i) => i.line_total).sort((a, b) => a - b)).toEqual([2000, 5000, 9000])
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
  await userEvent.click(await button('5,000 IQD'))
  await userEvent.click(add())
  await screen.findByText('The phone is full')
  expect(await box()).toHaveValue('taxi 5')
  expect(firstRow()).toHaveTextContent('Taxi5,000 IQD')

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
