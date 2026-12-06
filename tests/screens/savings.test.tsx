import 'fake-indexeddb/auto'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { saveRecord } from '../../src/db/records'
import { saveSettings } from '../../src/settings'
import { recordMove } from '../../src/money/moves'
import { pushPending } from '../../src/sync/sync'
import { renderAt } from './helpers'

vi.mock('../../src/money/moves', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/money/moves')>()
  return { ...actual, recordMove: vi.fn(actual.recordMove) }
})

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

const place = (over: object = {}) => saveRecord('savings', { name: 'Tuition fund', currency: 'IQD', goal: null, archived: false, ...over })
const update = (id: string, amount: number, currency: 'IQD' | 'USD' = 'IQD', fx = 1) =>
  saveRecord('moves', { date: '2026-11-30', type: 'update', savings_id: id, amount, currency, fx_rate: fx, amount_iqd: Math.round(amount * fx), note: '' })
const payment = (over: object = {}) =>
  saveRecord('recurring', { name: 'Spring tuition', category: 'Other', amount: 1500000, varies: false, currency: 'IQD', every_months: 1, due_day: 1, next_due: '2027-03-01', pay_from: 'x', active: true, ...over })

test('add a savings place with a starting balance and a goal', async () => {
  renderAt('/savings')
  await userEvent.click(await screen.findByRole('button', { name: 'Add savings place' }))
  await userEvent.type(screen.getByLabelText('Name'), 'Tuition fund')
  await userEvent.type(screen.getByLabelText('Goal (optional)'), '1,500,000')
  await userEvent.type(screen.getByLabelText('Starting balance (optional)'), '650,000')
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByText('Tuition fund')).toBeInTheDocument()
  expect(await screen.findByText('650,000 of 1,500,000')).toBeInTheDocument()
  expect((await screen.findAllByText('650,000 IQD')).length).toBeGreaterThan(0)
  expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '650000')
  const moves = await db.moves.toArray()
  expect(moves).toHaveLength(1)
  expect(moves[0]).toMatchObject({ type: 'update', amount: 650000, currency: 'IQD' })
  expect(pushPending).toHaveBeenCalled()
})

test('an empty starting balance saves no move', async () => {
  renderAt('/savings')
  await userEvent.click(await screen.findByRole('button', { name: 'Add savings place' }))
  await userEvent.type(screen.getByLabelText('Name'), 'Empty')
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
  await screen.findByText('Empty')
  expect(await db.moves.count()).toBe(0)
})

test('a dollar place shows dollars and IQD', async () => {
  saveSettings({ usdToIqd: 1310 })
  renderAt('/savings')
  await userEvent.click(await screen.findByRole('button', { name: 'Add savings place' }))
  await userEvent.type(screen.getByLabelText('Name'), 'Dollars')
  await userEvent.selectOptions(screen.getByLabelText('Currency'), 'USD')
  await userEvent.type(screen.getByLabelText('Starting balance (optional)'), '1,000')
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByText('$1,000.00')).toBeInTheDocument()
  expect(await screen.findByText('≈ 1,310,000 IQD')).toBeInTheDocument()
})

test('payments paid from a place warn when it is short', async () => {
  const p = await place()
  await update(p.id, 650000)
  await payment({ pay_from: p.id })
  await payment({ name: 'Ended one', pay_from: p.id, active: false })
  renderAt('/savings')
  const line = await screen.findByText(/Spring tuition/)
  expect(line).toHaveTextContent('Spring tuition 1,500,000 IQD due 1 Mar')
  expect(screen.getAllByText('Not enough yet')).toHaveLength(1)
  expect(screen.queryByText(/Ended one/)).toBeNull()
})

test('no warning when the place has enough', async () => {
  const p = await place()
  await update(p.id, 2000000)
  await payment({ pay_from: p.id })
  renderAt('/savings')
  await screen.findByText(/Spring tuition/)
  expect(screen.queryByText('Not enough yet')).toBeNull()
})

test('update balance records the difference', async () => {
  const p = await place()
  await update(p.id, 650000)
  renderAt('/savings')
  await userEvent.click(await screen.findByRole('button', { name: 'Update balance' }))
  await userEvent.type(screen.getByLabelText('Actual balance'), '600,000')
  await userEvent.click(screen.getByRole('button', { name: 'Save balance' }))
  await waitFor(async () => expect(await db.moves.count()).toBe(2))
  const moves = await db.moves.toArray()
  expect(moves.find((m) => m.amount === -50000)).toMatchObject({ type: 'update', savings_id: p.id })
  expect(await screen.findAllByText('600,000 IQD')).not.toHaveLength(0)
})

test('update balance with no difference says No change', async () => {
  const p = await place()
  await update(p.id, 650000)
  renderAt('/savings')
  await userEvent.click(await screen.findByRole('button', { name: 'Update balance' }))
  await userEvent.type(screen.getByLabelText('Actual balance'), '650,000')
  await userEvent.click(screen.getByRole('button', { name: 'Save balance' }))
  expect(await screen.findByText('No change')).toBeInTheDocument()
  expect(await db.moves.count()).toBe(1)
})

test('move money to savings', async () => {
  const p = await place()
  renderAt('/savings')
  await userEvent.click(await screen.findByRole('button', { name: 'Move money' }))
  await userEvent.click(screen.getByRole('radio', { name: 'To savings' }))
  await userEvent.type(screen.getByLabelText('Amount'), '25,000')
  await userEvent.click(screen.getByRole('button', { name: 'Move' }))
  await waitFor(async () => expect(await db.moves.count()).toBe(1))
  expect((await db.moves.toArray())[0]).toMatchObject({ type: 'to_savings', amount: 25000, savings_id: p.id })
})

test('a place with money cannot be archived', async () => {
  const p = await place()
  await update(p.id, 1000)
  renderAt('/savings')
  expect(await screen.findByText('To archive this place, move the money out first.')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Archive' })).toBeNull()
})

test('an empty place can be archived and disappears', async () => {
  const p = await place()
  renderAt('/savings')
  await userEvent.click(await screen.findByRole('button', { name: 'Archive' }))
  await waitFor(async () => expect((await db.savings.get(p.id))!.archived).toBe(true))
  await waitFor(() => expect(screen.queryByText('Tuition fund')).toBeNull())
  expect(pushPending).toHaveBeenCalled()
})

test('the total is shown on top', async () => {
  const p = await place()
  await update(p.id, 650000)
  renderAt('/savings')
  const total = await screen.findByLabelText('Savings total')
  await waitFor(() => expect(within(total).getByText('650,000 IQD')).toBeInTheDocument())
})

test('the Move panel closes after a successful move so a second tap cannot repeat it', async () => {
  await place()
  renderAt('/savings')
  await userEvent.click(await screen.findByRole('button', { name: 'Move money' }))
  await userEvent.type(screen.getByLabelText('Amount'), '25,000')
  await userEvent.click(screen.getByRole('button', { name: 'Move' }))
  await waitFor(() => expect(screen.queryByLabelText('Amount')).toBeNull())
  expect(screen.queryByRole('button', { name: 'Move' })).toBeNull()
  expect(await db.moves.count()).toBe(1)
})

test('the Update balance panel closes after a successful save', async () => {
  const p = await place()
  await update(p.id, 650000)
  renderAt('/savings')
  await userEvent.click(await screen.findByRole('button', { name: 'Update balance' }))
  await userEvent.type(screen.getByLabelText('Actual balance'), '600,000')
  await userEvent.click(screen.getByRole('button', { name: 'Save balance' }))
  await waitFor(() => expect(screen.queryByLabelText('Actual balance')).toBeNull())
  expect(await db.moves.count()).toBe(2)
})

test('a place that an active payment is paid from cannot be archived', async () => {
  const p = await place()
  await payment({ pay_from: p.id })
  renderAt('/savings')
  await userEvent.click(await screen.findByRole('button', { name: 'Archive' }))
  expect(await screen.findByText('A payment is paid from here')).toBeInTheDocument()
  expect((await db.savings.get(p.id))!.archived).toBe(false)
})

test('an ended payment does not block archiving', async () => {
  const p = await place()
  await payment({ pay_from: p.id, active: false })
  renderAt('/savings')
  await userEvent.click(await screen.findByRole('button', { name: 'Archive' }))
  await waitFor(async () => expect((await db.savings.get(p.id))!.archived).toBe(true))
})

test('if the starting balance fails to save, the place is not saved either, so Save can be tapped again', async () => {
  vi.mocked(recordMove).mockRejectedValueOnce(new Error('Disk full'))
  renderAt('/savings')
  await userEvent.click(await screen.findByRole('button', { name: 'Add savings place' }))
  await userEvent.type(screen.getByLabelText('Name'), 'Tuition fund')
  await userEvent.type(screen.getByLabelText('Starting balance (optional)'), '650,000')
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByText('Disk full')).toBeInTheDocument()
  expect(await db.savings.count()).toBe(0)
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(async () => expect(await db.moves.count()).toBe(1))
  expect(await db.savings.count()).toBe(1)
})
