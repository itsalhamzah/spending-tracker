import 'fake-indexeddb/auto'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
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
