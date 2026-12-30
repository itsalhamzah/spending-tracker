import 'fake-indexeddb/auto'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { listRecords, saveRecord } from '../../src/db/records'
import { getReceipt, listReceipts, saveReceipt } from '../../src/db/repo'
import { completeDraft } from '../../src/domain/validate'
import { computeBalances } from '../../src/money/balances'
import { saveSettings } from '../../src/settings'
import { renderAt, sampleDraft } from './helpers'

vi.mock('../../src/sync/sync', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  pushPending: vi.fn(async () => ({ pushed: 0, failed: 0 })),
}))

let qi: string, safe: string
const addPlace = async (name: string, start: number, currency: 'IQD' | 'USD' = 'IQD') => {
  const { id } = await saveRecord('savings', { name, currency, goal: null, archived: false })
  await saveRecord('moves', { date: '2026-12-01', type: 'update', savings_id: id, amount: start, currency, fx_rate: 1, amount_iqd: start, note: 'Starting balance' })
  return id
}
beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  await saveRecord('income', { date: '2026-12-01', amount: 200_000, currency: 'IQD', fx_rate: 1, amount_iqd: 200_000, note: '' })
  qi = await addPlace('QI Card', 500_000)
  safe = await addPlace('Safe', 900_000)
})

const box = () => screen.findByLabelText('What did you buy?')
const paidFrom = () => screen.findByLabelText('Paid from')
const add = () => screen.getByRole('button', { name: 'Add' })
async function balances() {
  const [receipts, income, moves, savings] = await Promise.all([listReceipts(), listRecords('income'), listRecords('moves'), listRecords('savings')])
  const b = computeBalances({ receipts, income, moves, savings, recurring: [], today: '2026-12-30', usdToIqd: null })
  return { everyday: b.everyday, ...Object.fromEntries(b.savings.map((s) => [s.place.name, s.balance])) }
}

test('a purchase by Qi Card comes out of the Qi Card, not out of everyday money', async () => {
  renderAt('/')
  await userEvent.type(await box(), 'shoes 50000 qi card')
  await waitFor(async () => expect(await paidFrom()).toHaveValue(qi))
  expect(screen.queryByLabelText('Also read')).toBeNull() // "Qi Card" isn't said twice
  await userEvent.click(add())
  await screen.findByText('Saved')
  expect(await balances()).toEqual({ everyday: 200_000, 'QI Card': 450_000, Safe: 900_000 })
  expect((await listReceipts())[0]).toMatchObject({ payment_method: 'qi', paid_from: qi })
  expect(await screen.findByRole('link', { name: /^Shoe.*From QI Card/ })).toBeInTheDocument()
})

test.each([
  ['shoes 50000 from QI Card', () => qi, 'qi'], ['I paid 50000 from my qi card for shoes', () => qi, 'qi'],
  ['shoes 50000 from Safe', () => safe, 'cash'], ['shoes 50000 at Mazi from the safe', () => safe, 'cash'], ['shoes 50000', () => 'everyday', 'cash'],
])('%s', async (text, from, payment_method) => {
  renderAt('/')
  await userEvent.type(await box(), text)
  await waitFor(async () => expect(await paidFrom()).toHaveValue(from()))
  await userEvent.click(add())
  await screen.findByText('Saved')
  const [saved] = await listReceipts()
  expect(saved).toMatchObject({ payment_method, paid_from: from(), items_total: 50_000, store: text.includes('Mazi') ? 'Mazi' : '' })
})

test('where it is paid from can be changed before Add, holds while he types on, and is forgotten after', async () => {
  renderAt('/')
  await userEvent.type(await box(), 'shoes 50000')
  await userEvent.selectOptions(await paidFrom(), 'QI Card')
  await userEvent.type(await box(), ', socks 5000')
  expect(await paidFrom()).toHaveValue(qi)
  await userEvent.click(add())
  await screen.findByText('Saved')
  expect((await listReceipts())[0]).toMatchObject({ payment_method: 'qi', paid_from: qi, items_total: 55_000 })
  await userEvent.type(await box(), 'gum 1000')
  expect(await paidFrom()).toHaveValue('everyday')
})

test('everyday money can be chosen for something paid by Qi Card', async () => {
  renderAt('/')
  await userEvent.type(await box(), 'shoes 50000 qi')
  await waitFor(async () => expect(await paidFrom()).toHaveValue(qi))
  await userEvent.selectOptions(await paidFrom(), 'Everyday')
  expect(screen.getByLabelText('Also read')).toHaveTextContent('Qi Card')
  await userEvent.click(add())
  await screen.findByText('Saved')
  expect((await listReceipts())[0]).toMatchObject({ payment_method: 'qi', paid_from: 'everyday' })
})

test('Edit takes the choice along to Review', async () => {
  renderAt('/')
  await userEvent.type(await box(), 'shoes 50000 from Safe')
  await waitFor(async () => expect(await paidFrom()).toHaveValue(safe))
  await userEvent.click(screen.getByRole('button', { name: 'Edit before saving' }))
  await screen.findByRole('heading', { name: 'Review' })
  expect(await paidFrom()).toHaveValue(safe)
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
  await screen.findByRole('heading', { name: 'Home' })
  expect((await listReceipts())[0]).toMatchObject({ paid_from: safe, items_total: 50_000 })
})

test('an older purchase is moved to the Qi Card in Review, and both balances follow', async () => {
  const defaults = { today: '2026-12-30', currency: 'IQD', payment_method: 'cash' } as const
  const { id } = await saveReceipt(completeDraft(sampleDraft({ date: '2026-12-15' }), defaults), { source: 'manual', fx_rate: 1 }) // after the card's balance was entered
  expect((await balances()).everyday).toBe(196_500)
  renderAt(`/review?receipt=${id}`)
  expect(await paidFrom()).toHaveValue('everyday')
  await userEvent.selectOptions(screen.getByLabelText('Payment'), 'Qi Card')
  expect(await paidFrom()).toHaveValue(qi)
  await userEvent.selectOptions(screen.getByLabelText('Payment'), 'Cash')
  expect(await paidFrom()).toHaveValue('everyday')
  await userEvent.selectOptions(await paidFrom(), 'QI Card')
  expect(screen.getByLabelText('Payment')).toHaveValue('qi')
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(async () => expect((await getReceipt(id))!.receipt).toMatchObject({ payment_method: 'qi', paid_from: qi }))
  expect(await balances()).toEqual({ everyday: 200_000, 'QI Card': 496_500, Safe: 900_000 })
})

test('a receipt paid from a place that was archived still says so', async () => {
  const { id } = await saveReceipt(completeDraft(sampleDraft(), { today: '2026-12-30', currency: 'IQD', payment_method: 'cash' }), { source: 'manual', fx_rate: 1, paid_from: safe })
  await db.savings.update(safe, { archived: true })
  renderAt(`/review?receipt=${id}`)
  expect(await paidFrom()).toHaveDisplayValue('Safe')
  renderAt('/')
  await userEvent.type(await box(), 'shoes 50000')
  expect(within(screen.getAllByLabelText('Paid from').at(-1)!).queryByText('Safe')).toBeNull()
})

test('a place that counts dollars needs the rate first', async () => {
  const usd = await addPlace('Dollars', 100, 'USD')
  renderAt('/')
  await userEvent.type(await box(), 'shoes 50000')
  await userEvent.selectOptions(await paidFrom(), 'Dollars')
  expect(screen.getByText('Set the USD → IQD rate in Settings first')).toBeInTheDocument()
  expect(add()).toBeDisabled()
  saveSettings({ usdToIqd: 1000 })
  await waitFor(() => expect(add()).toBeEnabled())
  await userEvent.click(add())
  await screen.findByText('Saved')
  expect((await listReceipts())[0]).toMatchObject({ paid_from: usd })
})

test('history is searched by where it was paid from', async () => {
  await saveReceipt(completeDraft(sampleDraft({ store: 'Mazi' }), { today: '2026-12-30', currency: 'IQD', payment_method: 'cash' }), { source: 'manual', fx_rate: 1, paid_from: qi })
  await saveReceipt(completeDraft(sampleDraft({ store: 'Corner' }), { today: '2026-12-30', currency: 'IQD', payment_method: 'cash' }), { source: 'manual', fx_rate: 1 })
  renderAt('/history?q=qi card&kind=spent')
  expect(await screen.findByRole('link', { name: /Mazi/ })).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: /Corner/ })).toBeNull()
})

test('without savings places nothing is asked', async () => {
  await db.savings.clear()
  renderAt('/')
  await userEvent.type(await box(), 'shoes 50000')
  await screen.findByRole('list', { name: 'Preview' })
  expect(screen.queryByLabelText('Paid from')).toBeNull()
})
