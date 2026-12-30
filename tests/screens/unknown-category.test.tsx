import 'fake-indexeddb/auto'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, expect, test } from 'vitest'
import { db } from '../../src/db/db'
import { saveRecord } from '../../src/db/records'
import { saveReceipt, setBudget } from '../../src/db/repo'
import { completeDraft } from '../../src/domain/validate'
import { localDate } from '../../src/domain/dates'
import { renderAt } from './helpers'

// The Sheet can be edited by hand, so a category that isn't one of the app's can come back from it.
const RESTAURANT = 'Restaurant'

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  const today = localDate()
  const draft = completeDraft({
    store: 'Mazi', date: today, currency: 'IQD', payment_method: 'cash', receipt_total: null, warnings: [],
    items: [{ item: 'Kebab', original_text: null, quantity: 1, unit: 'pc', unit_price: null, line_total: 8000, category: 'Food' }],
  }, { today, currency: 'IQD', payment_method: 'cash' })
  await saveReceipt(draft, { source: 'manual', fx_rate: 1 })
  await db.items.toCollection().modify({ category: RESTAURANT })
  await saveRecord('recurring', {
    name: 'Club', category: RESTAURANT, amount: 45_000, varies: false, currency: 'IQD', every_months: 1, due_day: 17, next_due: today, pay_from: 'everyday', active: true,
  })
})

test.each([['/', 'Mazi'], ['/history', 'Mazi'], ['/payments', 'Club'], ['/insights', 'Restaurant'], ['/budgets', 'Budgets'], ['/money', 'Money']])('%s opens with a category the app does not know', async (path, text) => {
  renderAt(path)
  expect((await screen.findAllByText(text, undefined, { timeout: 5000 })).length).toBeGreaterThan(0)
})

test('Review and the payment form keep it, instead of showing the first of the list', async () => {
  const [receipt] = await db.receipts.toArray()
  const { unmount } = renderAt(`/review?receipt=${receipt.id}`)
  expect(await screen.findByLabelText('Item 1 category')).toHaveDisplayValue('Restaurant')
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(async () => expect((await db.receipts.get(receipt.id))!.updated_at).not.toBe(receipt.updated_at))
  expect((await db.items.toArray()).map((i) => i.category)).toEqual([RESTAURANT])
  unmount()
  renderAt('/payments')
  fireEvent.click(await screen.findByRole('button', { name: /Club/ }))
  expect(screen.getByLabelText('Category')).toHaveDisplayValue('Restaurant')
})

test('Insights leads to its purchases in History, where it is a filter like the others', async () => {
  const { unmount } = renderAt('/insights')
  const link = await screen.findByRole('link', { name: /Restaurant/ }, { timeout: 5000 })
  const address = link.getAttribute('href')!
  unmount()
  renderAt(address)
  expect(await screen.findByRole('button', { name: 'Restaurant', pressed: true })).toBeInTheDocument()
  expect(screen.getByLabelText('Filtered total')).toHaveTextContent('1 entry')
})

test('a limit for it is shown and counted', async () => {
  await setBudget(RESTAURANT, 10_000)
  renderAt('/budgets')
  const card = await screen.findByRole('group', { name: 'Restaurant' })
  expect(within(card).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '80')
})
