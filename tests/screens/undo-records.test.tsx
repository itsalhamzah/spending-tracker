import 'fake-indexeddb/auto'
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { saveRecord } from '../../src/db/records'
import { pushPending } from '../../src/sync/sync'
import { amounts, renderAt } from './helpers'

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
  vi.setSystemTime(new Date('2026-12-08T12:00:00+03:00'))
})
afterEach(() => {
  vi.useRealTimers()
})

const income = (amount: number) =>
  saveRecord('income', { date: '2026-12-01', amount, currency: 'IQD', fx_rate: 1, amount_iqd: amount, note: '' })
const bank = async (balance: number) => {
  const place = await saveRecord('savings', { name: 'Bank', currency: 'IQD', goal: null, archived: false })
  await saveRecord('moves', { date: '2026-12-01', type: 'update', savings_id: place.id, amount: balance, currency: 'IQD', fx_rate: 1, amount_iqd: balance, note: '' })
  return place
}
const everyday = () => screen.findByLabelText('Everyday and set aside')
const status = () => screen.findByRole('status')

test('Received shows Saved with Undo, and Undo removes the money in', async () => {
  await income(100_000)
  renderAt('/')
  await waitFor(async () => expect(await everyday()).toHaveTextContent('Everyday100,000 IQD'))
  await userEvent.click(screen.getByRole('button', { name: 'Received' }))
  await userEvent.type(screen.getByLabelText('Amount'), '50,000')
  await userEvent.type(screen.getByLabelText('Note'), 'From dad')
  await userEvent.click(screen.getByRole('button', { name: 'Add' }))
  expect(await status()).toHaveTextContent('Saved · From dad · +50,000 IQD')
  await waitFor(async () => expect(await everyday()).toHaveTextContent('Everyday150,000 IQD'))
  vi.mocked(pushPending).mockClear()
  await userEvent.click(screen.getByRole('button', { name: 'Undo' }))
  await screen.findByText('Removed')
  const rows = await db.income.toArray()
  const added = rows.find((r) => r.amount === 50_000)!
  expect(added).toMatchObject({ deleted: true, sync_status: 'pending' })
  await waitFor(async () => expect(await everyday()).toHaveTextContent('Everyday100,000 IQD'))
  expect(pushPending).toHaveBeenCalled()
})

test('Received without a note says Money in', async () => {
  renderAt('/')
  await userEvent.click(await screen.findByRole('button', { name: 'Received' }))
  await userEvent.type(screen.getByLabelText('Amount'), '1,000')
  await userEvent.click(screen.getByRole('button', { name: 'Add' }))
  expect(await status()).toHaveTextContent('Saved · Money in · +1,000 IQD')
})

test('a quick-entry Move shows Saved with Undo, and Undo restores both balances', async () => {
  await income(300_000)
  await bank(500_000)
  renderAt('/')
  await waitFor(async () => expect(await everyday()).toHaveTextContent('Everyday300,000 IQD'))
  await userEvent.click(screen.getByRole('button', { name: 'Move' }))
  await userEvent.type(await screen.findByLabelText('Amount'), '100,000')
  await userEvent.click(screen.getByRole('button', { name: 'Add' }))
  expect(await status()).toHaveTextContent('Saved · To Bank · 100,000 IQD')
  await waitFor(async () => expect(await everyday()).toHaveTextContent('Everyday200,000 IQD'))
  await userEvent.click(screen.getByRole('button', { name: 'Undo' }))
  await screen.findByText('Removed')
  const moves = await db.moves.toArray()
  expect(moves.filter((m) => m.type === 'to_savings')).toHaveLength(1)
  expect(moves.find((m) => m.type === 'to_savings')).toMatchObject({ deleted: true, sync_status: 'pending' })
  await waitFor(async () => expect(await everyday()).toHaveTextContent('Everyday300,000 IQD'))
  cleanup()
  renderAt('/savings')
  await waitFor(() => expect(amounts('500,000 IQD')).toHaveLength(2))
})

test('Savings Move money offers Undo and the place balance returns', async () => {
  await income(300_000)
  await bank(500_000)
  renderAt('/savings')
  await userEvent.click(await screen.findByRole('button', { name: 'Move money' }))
  await userEvent.click(screen.getByRole('radio', { name: 'From savings' }))
  await userEvent.type(screen.getByLabelText('Amount'), '120,000')
  await userEvent.click(screen.getByRole('button', { name: 'Move' }))
  expect(await status()).toHaveTextContent('Saved · From Bank · 120,000 IQD')
  await waitFor(() => expect(amounts('380,000 IQD')).toHaveLength(2)) // the total and the card
  expect(screen.queryByLabelText('Amount')).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'Undo' }))
  await screen.findByText('Removed')
  await waitFor(() => expect(amounts('500,000 IQD')).toHaveLength(2))
  expect(amounts('380,000 IQD')).toHaveLength(0)
})

test('Savings Update balance offers Undo and the place balance returns', async () => {
  await bank(650_000)
  renderAt('/savings')
  await userEvent.click(await screen.findByRole('button', { name: 'Update balance' }))
  await userEvent.type(screen.getByLabelText('Actual balance'), '600,000')
  await userEvent.click(screen.getByRole('button', { name: 'Save balance' }))
  expect(await status()).toHaveTextContent('Saved · Bank balance · -50,000 IQD')
  await waitFor(() => expect(amounts('600,000 IQD')).toHaveLength(2))
  await userEvent.click(screen.getByRole('button', { name: 'Undo' }))
  await screen.findByText('Removed')
  await waitFor(() => expect(amounts('650,000 IQD')).toHaveLength(2))
  expect(amounts('600,000 IQD')).toHaveLength(0)
})

test('Home Everyday update offers Undo and Everyday returns', async () => {
  await income(100_000)
  renderAt('/')
  await userEvent.click(await screen.findByRole('button', { name: /Everyday 100,000 IQD/ }))
  const dialog = await screen.findByRole('dialog', { name: 'Update everyday money' })
  const field = within(dialog).getByLabelText(/Actual amount/)
  await userEvent.clear(field)
  await userEvent.type(field, '130,000')
  await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
  expect(await status()).toHaveTextContent('Saved · Everyday balance · +30,000 IQD')
  await waitFor(async () => expect(await everyday()).toHaveTextContent('Everyday130,000 IQD'))
  await userEvent.click(screen.getByRole('button', { name: 'Undo' }))
  await screen.findByText('Removed')
  await waitFor(async () => expect(await everyday()).toHaveTextContent('Everyday100,000 IQD'))
})

test('an Everyday update of 0 says that it matches and keeps the count', async () => {
  await income(100_000)
  renderAt('/')
  await userEvent.click(await screen.findByRole('button', { name: /Everyday 100,000 IQD/ }))
  const dialog = await screen.findByRole('dialog', { name: 'Update everyday money' })
  await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(await screen.findByRole('status')).toHaveTextContent('It matches')
  expect((await db.moves.toArray()).map((m) => m.amount)).toEqual([0])
})
