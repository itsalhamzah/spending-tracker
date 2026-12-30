import 'fake-indexeddb/auto'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { saveRecord } from '../../src/db/records'
import { saveSettings } from '../../src/settings'
import { pushPending } from '../../src/sync/sync'
import { renderAt } from './helpers'

vi.mock('../../src/sync/sync', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  pushPending: vi.fn(async () => ({ pushed: 0, failed: 0 })),
}))

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  vi.mocked(pushPending).mockClear()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-01T12:00:00+03:00'))
})
afterEach(() => {
  vi.useRealTimers()
})

const box = () => screen.findByLabelText('What did you buy?')
const add = () => screen.getByRole('button', { name: 'Add' })

test('typing a purchase previews it and Add saves it at once', async () => {
  renderAt('/')
  await userEvent.type(await box(), '2 kg tomato 3000, taxi 5000 at Mazi')
  const preview = await screen.findByRole('list', { name: 'Preview' })
  const rows = within(preview).getAllByRole('listitem')
  expect(rows).toHaveLength(2)
  expect(rows[0]).toHaveTextContent('Tomato')
  expect(rows[0]).toHaveTextContent('2 kg')
  expect(rows[0]).toHaveTextContent('3,000 IQD')
  expect(rows[0]).toHaveTextContent('Groceries')
  expect(rows[1]).toHaveTextContent('Taxi')
  expect(rows[1]).not.toHaveTextContent('1 pc')
  expect(rows[1]).toHaveTextContent('5,000 IQD')
  expect(rows[1]).toHaveTextContent('Transport')

  await userEvent.click(add())
  await screen.findByText('Saved')
  const [receipt] = await db.receipts.toArray()
  expect(receipt).toMatchObject({ store: 'Mazi', source: 'text', items_total: 8000, paid_from: 'everyday' })
  expect(await db.items.where('receipt_id').equals(receipt.id).count()).toBe(2)
  expect(await box()).toHaveValue('')
  expect(pushPending).toHaveBeenCalled()
})

test('a place bought from before is known without "at", but a regular payment is no place', async () => {
  renderAt('/')
  await userEvent.type(await box(), 'milk 1000 at Mazi')
  await userEvent.click(add())
  await screen.findByText('Saved')
  const [receipt] = await db.receipts.toArray()
  await db.receipts.add({ ...receipt, id: 'regular', store: 'Internet', recurring_id: 'r1' })
  await userEvent.type(await box(), 'bread 500 mazi, internet cable 2000')
  expect(await screen.findByLabelText('Also read')).toHaveTextContent('at Mazi')
  const rows = within(await screen.findByRole('list', { name: 'Preview' })).getAllByRole('listitem')
  expect(rows[0]).toHaveTextContent('Bread500 IQD')
  expect(rows[1]).toHaveTextContent('Internet Cable2,000 IQD')
})

test('a spoken sentence previews the item and the place, and Add saves both', async () => {
  renderAt('/')
  await userEvent.type(await box(), 'So I went to KFC. I spent 5,000 and bought three pieces of fried chicken.')
  const rows = within(await screen.findByRole('list', { name: 'Preview' })).getAllByRole('listitem')
  expect(rows).toHaveLength(1)
  expect(rows[0]).toHaveTextContent('Fried Chicken3 pc 5,000 IQD Food')
  expect(screen.getByLabelText('Also read')).toHaveTextContent('at KFC')
  expect(screen.queryByText(/Couldn't read/)).toBeNull()

  await userEvent.click(add())
  await screen.findByText('Saved')
  const [receipt] = await db.receipts.toArray()
  expect(receipt).toMatchObject({ store: 'KFC', currency: 'IQD', items_total: 5000, date: '2026-12-01' })
  expect(await db.items.toArray()).toEqual([expect.objectContaining({ item: 'Fried Chicken', quantity: 3, unit: 'pc', line_total: 5000, category: 'Food' })])
})

test('a double tap on Add saves once', async () => {
  renderAt('/')
  await userEvent.type(await box(), 'taxi 5000')
  await screen.findByRole('list', { name: 'Preview' })
  const button = add()
  await Promise.all([userEvent.click(button), userEvent.click(button)])
  await screen.findByText('Saved')
  expect(await db.receipts.count()).toBe(1)
})

test('a line it cannot read blocks Add until fixed', async () => {
  renderAt('/')
  await userEvent.type(await box(), 'tomato')
  expect(await screen.findByText("Couldn't read: tomato")).toBeInTheDocument()
  expect(add()).toBeDisabled()
  await userEvent.type(await box(), ' 1500')
  await waitFor(() => expect(add()).toBeEnabled())
  expect(screen.queryByText(/Couldn't read/)).toBeNull()
})

test('USD text without a rate blocks Add', async () => {
  renderAt('/')
  await userEvent.type(await box(), 'coffee $3')
  expect(await screen.findByText('Set the USD → IQD rate in Settings first')).toBeInTheDocument()
  expect(add()).toBeDisabled()
})

test('Received saves income in IQD', async () => {
  renderAt('/')
  await userEvent.click(await screen.findByRole('button', { name: 'Received' }))
  await userEvent.type(screen.getByLabelText('Amount'), '50,000')
  await userEvent.type(screen.getByLabelText('Note'), 'from dad')
  await userEvent.click(add())
  await screen.findByText('Saved')
  const [income] = await db.income.toArray()
  expect(income).toMatchObject({ amount: 50000, amount_iqd: 50000, currency: 'IQD', fx_rate: 1, note: 'from dad', date: '2026-12-01' })
  expect(screen.getByLabelText('Amount')).toHaveValue('')
  expect(pushPending).toHaveBeenCalled()
})

test('Return adds money received or moved, once and only when there is an amount', async () => {
  const bank = await saveRecord('savings', { name: 'Bank', currency: 'IQD', goal: null, archived: false })
  renderAt('/')
  await userEvent.click(await screen.findByRole('button', { name: 'Received' }))
  await userEvent.type(screen.getByLabelText('Note'), 'from dad{Enter}')
  await userEvent.type(screen.getByLabelText('Amount'), '50000')
  await userEvent.type(screen.getByLabelText('Note'), '{Enter}{Enter}')
  await waitFor(() => expect(screen.getByLabelText('Amount')).toHaveValue(''))
  expect(await db.income.toArray()).toEqual([expect.objectContaining({ amount: 50000, note: 'from dad' })])

  await userEvent.click(screen.getByRole('button', { name: 'Back to what you bought' }))
  await userEvent.click(screen.getByRole('button', { name: 'Move' }))
  await userEvent.type(await screen.findByLabelText('Note'), 'trip{Enter}')
  await userEvent.type(screen.getByLabelText('Amount'), '10000{Enter}{Enter}')
  await waitFor(() => expect(screen.getByLabelText('Amount')).toHaveValue(''))
  expect(await db.moves.toArray()).toEqual([expect.objectContaining({ amount: 10000, savings_id: bank.id, note: 'trip' })])
})

test('Move puts money into a savings place', async () => {
  const bank = await saveRecord('savings', { name: 'Bank', currency: 'IQD', goal: null, archived: false })
  await saveRecord('savings', { name: 'Old', currency: 'IQD', goal: null, archived: true })
  renderAt('/')
  await userEvent.click(await screen.findByRole('button', { name: 'Move' }))
  const place = await screen.findByLabelText('Savings place')
  expect(within(place).queryByRole('option', { name: /Old/ })).toBeNull()
  await userEvent.type(screen.getByLabelText('Amount'), '100,000')
  await userEvent.click(add())
  await screen.findByText('Saved')
  const [m] = await db.moves.toArray()
  expect(m).toMatchObject({ type: 'to_savings', savings_id: bank.id, amount: 100000, amount_iqd: 100000, currency: 'IQD', date: '2026-12-01' })
})

test('Move from a USD place uses the rate, and without one waits for the dinars', async () => {
  const usd = await saveRecord('savings', { name: 'Dollars', currency: 'USD', goal: null, archived: false })
  renderAt('/')
  await userEvent.click(await screen.findByRole('button', { name: 'Move' }))
  await userEvent.click(await screen.findByRole('radio', { name: 'From savings' }))
  await userEvent.type(screen.getByLabelText('Amount'), '20')
  expect(screen.getByLabelText('You got')).toHaveValue('')
  expect(screen.queryByText('Set the USD → IQD rate in Settings first')).toBeNull()
  expect(add()).toBeDisabled()
  saveSettings({ usdToIqd: 1500 })
  await waitFor(() => expect(add()).toBeEnabled())
  await userEvent.click(add())
  await screen.findByText('Saved')
  const [m] = await db.moves.toArray()
  expect(m).toMatchObject({ type: 'from_savings', savings_id: usd.id, amount: 20, currency: 'USD', fx_rate: 1500, amount_iqd: 30000 })
})

test('Move with no savings places points to Savings', async () => {
  renderAt('/')
  await userEvent.click(await screen.findByRole('button', { name: 'Move' }))
  expect(await screen.findByRole('link', { name: 'Add a savings place first' })).toHaveAttribute('href', '/savings')
})

test('Edit before saving opens Review with the draft', async () => {
  renderAt('/')
  await userEvent.type(await box(), 'taxi 5000')
  await screen.findByRole('list', { name: 'Preview' })
  await userEvent.click(screen.getByRole('button', { name: 'Edit before saving' }))
  expect(await screen.findByLabelText('Item 1 name')).toHaveValue('Taxi')
  expect(screen.getByLabelText('Item 1 line total')).toHaveValue('5,000')
})

test('Edit before saving with nothing read opens a blank Review', async () => {
  renderAt('/')
  await box()
  expect(screen.queryByRole('button', { name: 'Edit before saving' })).toBeNull()
  await userEvent.type(await box(), 'tomato')
  await userEvent.click(screen.getByRole('button', { name: 'Edit before saving' }))
  expect(await screen.findByLabelText('Item 1 name')).toHaveValue('')
})

test('Edit before saving names the parts it could not read', async () => {
  renderAt('/')
  await userEvent.type(await box(), 'taxi 5000, tomato')
  await userEvent.click(screen.getByRole('button', { name: 'Edit before saving' }))
  expect(await screen.findByLabelText('Item 1 name')).toHaveValue('Taxi')
  expect(screen.getByText("Couldn't read: tomato")).toBeInTheDocument()
})
