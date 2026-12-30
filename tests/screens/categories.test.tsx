import 'fake-indexeddb/auto'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { addCategory, changeCategory } from '../../src/categories/save'
import { db } from '../../src/db/db'
import { saveRecord } from '../../src/db/records'
import { saveReceipt, setBudget } from '../../src/db/repo'
import { localDate } from '../../src/domain/dates'
import { completeDraft } from '../../src/domain/validate'
import { clearEntry } from '../../src/screens/components/entry-draft'
import { saveSettings } from '../../src/settings'
import { renderAt } from './helpers'

vi.mock('../../src/sync/sync', async (actual) => ({ ...(await actual<object>()), pushPending: vi.fn(async () => ({ pushed: 0, failed: 0 })) }))

const today = localDate()
const LOOK = { color: '#0488a6', icon: 'school' }
const buy = async (item: string, category: string, price = 5000) => (await saveReceipt(completeDraft({
  store: null, date: today, currency: 'IQD', payment_method: 'cash', receipt_total: null, warnings: [],
  items: [{ item, original_text: null, quantity: 1, unit: 'pc', unit_price: null, line_total: price, category }],
}, { today, currency: 'IQD', payment_method: 'cash' }), { source: 'text', fx_rate: 1 })).id
const box = () => screen.findByLabelText('What did you buy?')
const type = async (text: string) => fireEvent.change(await box(), { target: { value: text } })
const items = async () => (await db.items.toArray()).map((i) => [i.item, i.category]).sort()
const rowsIn = async (list: string) => within(await screen.findByRole('list', { name: list })).getAllByRole('button').map((b) => b.textContent)

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  clearEntry()
})

test('Settings leads to the categories, where one is added with a name, an icon and a colour', async () => {
  const user = userEvent.setup()
  renderAt('/settings')
  await user.click(await screen.findByRole('link', { name: 'Add or change categories' }))
  expect(await rowsIn('Categories')).toEqual(['Food', 'Groceries', 'Transport', 'Shopping', 'Health', 'Café', 'Bills', 'Other'])
  await user.click(screen.getByRole('button', { name: 'New category' }))
  const form = screen.getByRole('form', { name: 'New category' })
  const add = within(form).getByRole('button', { name: 'Add category' })
  expect(add).toBeDisabled()
  expect(within(form).queryByRole('alert')).toBeNull()

  await user.type(within(form).getByLabelText('Name'), 'cafe')
  expect(within(form).getByRole('alert')).toHaveTextContent('You have Café already')
  expect(add).toBeDisabled()
  await user.clear(within(form).getByLabelText('Name'))
  await user.type(within(form).getByLabelText('Name'), 'سفر')
  expect(within(form).getByRole('radio', { name: 'Petrol' })).toBeChecked() // offered by itself
  await user.click(within(form).getByRole('radio', { name: 'Plane' }))
  await user.click(within(form).getByRole('radio', { name: 'Purple' }))
  await user.click(add)
  await waitFor(async () => expect(await rowsIn('Categories')).toEqual(['Food', 'Groceries', 'Transport', 'Shopping', 'Health', 'Café', 'Bills', 'سفر', 'Other']))
  expect(await db.categories.toArray()).toMatchObject([{ id: 'سفر', name: 'سفر', icon: 'plane', color: '#c653d8', sync_status: 'pending' }])
})

test('a category can be made while typing a purchase, which goes in it, and the next one follows by itself', async () => {
  const user = userEvent.setup()
  renderAt('/')
  await type('notebook 5000')
  await user.click(await screen.findByRole('button', { name: 'Category of Notebook: Other' }))
  await user.click(screen.getByRole('button', { name: 'New category' }))
  await user.type(screen.getByLabelText('Name'), 'Education')
  await user.click(screen.getByRole('button', { name: 'Add category' }))
  expect(await screen.findByRole('button', { name: 'Category of Notebook: Education' })).toHaveFocus()
  expect(await box()).toHaveValue('notebook 5000')
  await user.click(screen.getByRole('button', { name: 'Add' }))
  await waitFor(async () => expect(await items()).toEqual([['Notebook', 'Education']]))

  await type('notebook 6000')
  expect(await screen.findByRole('button', { name: 'Category of Notebook: Education' })).toBeInTheDocument()
  await type('taxi 5000')
  await user.click(await screen.findByRole('button', { name: 'Category of Taxi: Transport' }))
  expect(within(screen.getByRole('dialog', { name: 'Category of Taxi' })).getAllByRole('button').map((b) => b.textContent))
    .toEqual(['', 'Food', 'Groceries', 'Transport', 'Shopping', 'Health', 'Café', 'Bills', 'Education', 'Other', 'New category'])
})

test('Escape in the new category goes back to the purchase without adding anything', async () => {
  const user = userEvent.setup()
  renderAt('/')
  await type('notebook 5000')
  await user.click(await screen.findByRole('button', { name: 'Category of Notebook: Other' }))
  await user.click(screen.getByRole('button', { name: 'New category' }))
  await user.type(screen.getByLabelText('Name'), 'Edu')
  await user.keyboard('{Escape}') // something was typed, so only the X closes it
  expect(screen.getByLabelText('Name')).toHaveValue('Edu')
  await user.click(screen.getByRole('button', { name: 'Close' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(await db.categories.count()).toBe(0)
})

test('a new name shows everywhere at once, and nothing that was stored changes', async () => {
  await buy('Tea', 'Café')
  await setBudget('Café', 5000)
  const plan = await saveRecord('recurring', { name: 'Coffee club', category: 'Café', amount: 45_000, varies: false, currency: 'IQD', every_months: 1, due_day: 17, next_due: today, pay_from: 'everyday', active: true })
  const before = [await db.receipts.toArray(), await db.items.toArray(), await db.budgets.toArray()]
  const user = userEvent.setup()
  const first = renderAt('/categories')
  await user.click(await screen.findByRole('button', { name: /^Café/ }))
  await user.clear(screen.getByLabelText('Name'))
  await user.type(screen.getByLabelText('Name'), 'Coffee shops')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByRole('button', { name: /Coffee shops\s*Café in the Sheet/ })).toBeInTheDocument()
  first.unmount()

  for (const path of ['/', '/history', '/insights', '/budgets']) {
    const { unmount } = renderAt(path)
    expect((await screen.findAllByText(/Coffee shops/, undefined, { timeout: 5000 })).length).toBeGreaterThan(0)
    expect(screen.queryByText(/^Café/)).toBeNull()
    unmount()
  }
  const { unmount } = renderAt('/payments')
  await user.click(await screen.findByRole('button', { name: /Coffee club.*Coffee shops/ }))
  expect(screen.getByLabelText('Category')).toHaveDisplayValue('Coffee shops')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(async () => expect((await db.recurring.get(plan.id))!.updated_at).not.toBe(plan.updated_at))
  expect((await db.recurring.get(plan.id))!.category).toBe('Café')
  unmount()
  expect([await db.receipts.toArray(), await db.items.toArray(), await db.budgets.toArray()]).toEqual(before)
})

test('a hidden category is offered nowhere, and what is in it stays; Undo shows it again', async () => {
  const id = await buy('Tea', 'Café')
  const user = userEvent.setup()
  const { unmount } = renderAt('/categories')
  await user.click(await screen.findByRole('button', { name: /^Café/ }))
  await user.click(screen.getByRole('button', { name: 'Hide' }))
  await waitFor(async () => expect(await rowsIn('Hidden')).toEqual(['Café']))
  expect(await rowsIn('Categories')).not.toContain('Café')
  await user.click(screen.getByRole('button', { name: 'Undo' }))
  await waitFor(async () => expect(await rowsIn('Categories')).toContain('Café'))
  await user.click(screen.getByRole('button', { name: /^Other/ }))
  expect(screen.queryByRole('button', { name: 'Hide' })).toBeNull()
  unmount()

  await changeCategory('Café', { hidden: true })
  const home = renderAt('/')
  await type('tea 3000 latte 2000') // both were or would be in Café
  expect(await screen.findByRole('button', { name: 'Category of Tea: Other' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Category of Latte: Other' })).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Category of Tea: Other' }))
  expect(within(screen.getByRole('dialog')).queryByText('Café')).toBeNull()
  home.unmount()

  renderAt(`/review?receipt=${id}`)
  const select = await screen.findByLabelText('Item 1 category')
  expect(select).toHaveDisplayValue('Café')
})

test('a budget can be set for a new category, and counts what is in it', async () => {
  const education = await addCategory({ name: 'Education', ...LOOK })
  await buy('Notebook', education, 9000)
  const user = userEvent.setup()
  const { unmount } = renderAt('/budgets')
  const limit = await screen.findByLabelText('Education monthly limit')
  await user.type(limit, '10000')
  fireEvent.blur(limit)
  expect(await screen.findByRole('progressbar', { name: 'Education budget used' })).toHaveAttribute('aria-valuenow', '90')
  unmount()
  renderAt('/')
  expect(await screen.findByText('Education: 90% of budget used')).toBeInTheDocument()
})

test('past purchases of one thing move to a category at once, with Undo', async () => {
  await addCategory({ name: 'Personal', ...LOOK })
  await buy('Haircut', 'Other')
  await buy('Haircut', 'Health')
  await buy('Taxi', 'Transport')
  const user = userEvent.setup()
  renderAt('/categories')
  await user.click(await screen.findByRole('button', { name: /^Personal/ }))
  await user.click(screen.getByRole('button', { name: 'Move past purchases here' }))
  await user.type(screen.getByLabelText('Item'), 'hair')
  expect(await screen.findByRole('button', { name: 'Nothing with this name to move' })).toBeDisabled()
  await user.type(screen.getByLabelText('Item'), 'cut')
  await user.click(await screen.findByRole('button', { name: 'Move 2 purchases' }))
  await waitFor(async () => expect(await items()).toEqual([['Haircut', 'Personal'], ['Haircut', 'Personal'], ['Taxi', 'Transport']]))
  await user.click(screen.getByRole('button', { name: 'Undo' }))
  await waitFor(async () => expect((await items()).map(([, c]) => c).sort()).toEqual(['Health', 'Other', 'Transport']))
})

test('a category that came from the Sheet by hand can be added to the list', async () => {
  await buy('Kebab', 'Restaurant')
  const user = userEvent.setup()
  renderAt('/categories')
  await waitFor(async () => expect(await rowsIn('Not in your list')).toEqual(['Restaurant']))
  await user.click(screen.getByRole('button', { name: 'Restaurant' }))
  expect(screen.getByLabelText('Name')).toHaveValue('Restaurant')
  await user.clear(screen.getByLabelText('Name'))
  await user.type(screen.getByLabelText('Name'), 'Eating out')
  await user.click(screen.getByRole('button', { name: 'Add category' }))
  await waitFor(() => expect(screen.queryByRole('list', { name: 'Not in your list' })).toBeNull())
  expect(await rowsIn('Categories')).toContain('Eating outRestaurant in the Sheet')
  expect(await items()).toEqual([['Kebab', 'Restaurant']])
})

test('Settings and the form say what waits for the Google script', async () => {
  saveSettings({ ownCategories: false })
  const { unmount } = renderAt('/settings')
  await screen.findByText('Nothing waiting')
  expect(screen.queryByText(/Google script needs an update/)).toBeNull()
  await act(async () => { await changeCategory('Café', { name: 'Coffee' }) })
  expect(await screen.findByText('Your Google script needs an update before changes to categories reach the Sheet. Everything else is synced.')).toBeInTheDocument()
  await act(async () => { await buy('Notebook', await addCategory({ name: 'Education', ...LOOK })) })
  expect(await screen.findByText(/before new categories \(with what you put in them\) reach the Sheet/)).toBeInTheDocument()
  act(() => { saveSettings({ ownCategories: true }) })
  await waitFor(() => expect(screen.queryByText(/Google script needs an update/)).toBeNull())
  act(() => { saveSettings({ ownCategories: false }) })
  unmount()
  renderAt('/categories')
  fireEvent.click(await screen.findByRole('button', { name: 'New category' }))
  expect(screen.getByText(/Until then the category and what you put in it stay on this phone/)).toBeInTheDocument()
})
