import 'fake-indexeddb/auto'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { listRecords, saveRecord } from '../../src/db/records'
import { getReceipt, listReceipts, saveReceipt } from '../../src/db/repo'
import { localDate } from '../../src/domain/dates'
import { completeDraft } from '../../src/domain/validate'
import { computeBalances } from '../../src/money/balances'
import { amounts, renderAt, sampleDraft } from './helpers'

vi.mock('../../src/sync/sync', async (original) => ({ ...(await original<object>()), pushPending: vi.fn(async () => ({ pushed: 0, failed: 0 })) }))

const today = localDate()
let qi: string
beforeAll(async () => { await import('../../src/screens/InsightsScreen') })
beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  const iqd = { currency: 'IQD', fx_rate: 1, date: today } as const
  await saveRecord('income', { ...iqd, amount: 200_000, amount_iqd: 200_000, note: '' })
  qi = (await saveRecord('savings', { name: 'QI Card', currency: 'IQD', goal: null, archived: false })).id
  await saveRecord('moves', { ...iqd, type: 'update', savings_id: qi, amount: 500_000, amount_iqd: 500_000, note: 'Starting balance' })
})
const buy = (line_total: number, over = {}) => saveReceipt(completeDraft(sampleDraft({
  store: '', date: today, receipt_total: null, items: [{ item: 'Shoe', original_text: null, quantity: 1, unit: 'pc', unit_price: line_total, line_total, category: 'Shopping' }],
}), { today, currency: 'IQD', payment_method: 'cash' }), { source: 'manual', fx_rate: 1, ...over })
async function balances() {
  const [receipts, income, moves, savings] = await Promise.all([listReceipts(), listRecords('income'), listRecords('moves'), listRecords('savings')])
  const b = computeBalances({ receipts, income, moves, savings, recurring: [], today, usdToIqd: null })
  return [b.everyday, b.savings[0].balance]
}
const box = () => screen.findByLabelText('What did you buy?')
const add = () => userEvent.click(screen.getByRole('button', { name: 'Add' }))

test('a refund typed in the box says so before Add, and puts the money back', async () => {
  renderAt('/')
  await userEvent.type(await box(), 'refund shoes 15000')
  expect(await screen.findByLabelText('Also read')).toHaveTextContent('Refund')
  expect(within(screen.getByRole('list', { name: 'Preview' })).getByText('-15,000')).toBeInTheDocument()
  await add()
  await screen.findByText('Saved')
  expect(await balances()).toEqual([215_000, 500_000])
  expect(await screen.findByRole('link', { name: /^Shoe, -15,000 IQD, Refund/ })).toBeInTheDocument()
})

test('a refund to the Qi Card goes back there', async () => {
  renderAt('/')
  await userEvent.type(await box(), 'refund shoes 15000 qi card')
  await waitFor(() => expect(screen.getByLabelText('Back to')).toHaveValue(qi))
  await add()
  await screen.findByText('Saved')
  expect(await balances()).toEqual([200_000, 515_000])
  expect(await screen.findByRole('link', { name: /^Shoe, -15,000 IQD, Refund,.*To QI Card/ })).toBeInTheDocument()
})

test('a short price is thousands in a refund and beside a place too, and can be kept', async () => {
  renderAt('/')
  await userEvent.type(await box(), 'refund shoes 15')
  const row = () => within(screen.getByRole('list', { name: 'Preview' }))
  expect(row().getByText('-15,000')).toBeInTheDocument()
  await userEvent.click(row().getByRole('button', { name: 'Keep 15 IQD for Shoe' }))
  expect(row().getByText('-15')).toBeInTheDocument()
  await userEvent.clear(await box())
  await userEvent.type(await box(), 'taxi 7 milk 3 from QI Card')
  expect(row().getByText('7,000')).toBeInTheDocument()
  expect(row().getByText('3,000')).toBeInTheDocument()
  expect(screen.getByLabelText('Paid from')).toHaveValue(qi)
  await add()
  await screen.findByText('Saved')
  expect(await balances()).toEqual([200_000, 490_000])
})

test('money paid back to a person is still a debt', async () => {
  renderAt('/')
  await userEvent.type(await box(), 'I returned Ali 20,000')
  expect(await screen.findByText(/^You paid/)).toBeInTheDocument()
  expect(screen.queryByText('Refund')).toBeNull()
})

test('Edit opens it in Review as a refund, with the amounts as they were typed', async () => {
  renderAt('/')
  await userEvent.type(await box(), 'refund shoes 15000')
  await userEvent.click(screen.getByRole('button', { name: 'Edit before saving' }))
  const refund = await screen.findByRole('checkbox', { name: 'Refund: I got this money back' })
  expect(refund).toBeChecked()
  expect(screen.getByLabelText('Item 1 line total')).toHaveValue('15,000')
  expect(screen.getByLabelText('Back to')).toHaveValue('everyday')
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(async () => expect((await listReceipts())[0]).toMatchObject({ items_total: -15_000 }))
})

test('a saved purchase can be made a refund and back', async () => {
  const { id } = await buy(15_000)
  const review = renderAt(`/review?receipt=${id}`)
  await userEvent.click(await screen.findByRole('checkbox', { name: /^Refund/ }))
  expect(screen.getByText('Money back')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(async () => expect((await getReceipt(id))!.items[0]).toMatchObject({ line_total: -15_000, unit_price: -15_000, amount_iqd: -15_000 }))
  review.unmount()
  renderAt(`/review?receipt=${id}`)
  await userEvent.click(await screen.findByRole('checkbox', { name: /^Refund/ }))
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(async () => expect((await getReceipt(id))!.receipt.items_total).toBe(15_000))
})

test('a refund counts in History and Insights, also when it is all there is', async () => {
  await buy(-15_000)
  const history = renderAt('/history')
  expect(await screen.findByLabelText('Spent this day')).toHaveTextContent('-15,000 IQD spent')
  history.unmount()
  renderAt('/insights')
  const row = within(await screen.findByRole('list', { name: 'Spending by category' })).getByRole('listitem')
  expect(row).toHaveTextContent('Shopping-15,000 IQD')
  expect(row).not.toHaveTextContent('%')
  expect(amounts('-15,000 IQD')).not.toHaveLength(0)
})
