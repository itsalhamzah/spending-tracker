import 'fake-indexeddb/auto'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { saveRecord } from '../../src/db/records'
import { recordDebt } from '../../src/money/debts'
import { buy, potsNow } from '../money/money-now'
import { renderAt } from './helpers'

vi.mock('../../src/sync/sync', async (original) => ({ ...(await original<object>()), pushPending: vi.fn(async () => ({ pushed: 0, failed: 0 })) }))

const day = (date: string) => vi.setSystemTime(new Date(`${date}T09:00:00Z`))
const update = (savings_id: string | null, amount: number, date: string) =>
  saveRecord('moves', { date, type: 'update', savings_id, amount, currency: 'IQD', fx_rate: 1, amount_iqd: amount, note: 'Balance update' })
let taxi: string
beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  vi.useFakeTimers({ toFake: ['Date'] })
  day('2026-12-01')
  await saveRecord('income', { date: '2026-12-01', amount: 100_000, currency: 'IQD', fx_rate: 1, amount_iqd: 100_000, note: 'Salary' })
  day('2026-12-03')
  taxi = (await buy(5000, '2026-12-03')).id
  await recordDebt({ date: '2026-12-03', person: 'Ali', type: 'lent', amount: 10_000, currency: 'IQD', due: null, paid_from: 'everyday', note: '', usdToIqd: null })
  day('2026-12-10')
  await update(null, -12_000, '2026-12-10') // 73,000 counted
  day('2026-12-17')
})
afterEach(() => { vi.useRealTimers() })

const BECAUSE = 'Everyday money stays the same: you counted it on 10 Dec.'
const why = () => screen.findByRole('note')

test('a forgotten purchase from before the count says why the balance stays, and Undo takes it back', async () => {
  vi.setSystemTime(new Date('2026-12-10T15:00:00Z'))
  renderAt('/')
  await userEvent.type(await screen.findByLabelText('What did you buy?'), 'yesterday milk 3000')
  await userEvent.click(await screen.findByRole('button', { name: 'Add' }))
  expect(await screen.findByText('Everyday money stays the same: you counted it today.')).toBeInTheDocument()
  expect(screen.getByRole('status')).toHaveTextContent('Saved · Milk · 3,000 IQD')
  expect(await potsNow()).toEqual({ everyday: 73_000 })
  await userEvent.click(screen.getByRole('button', { name: 'Undo' }))
  await screen.findByText('Removed')
  expect((await db.moves.toArray()).map((m) => m.amount)).toEqual([-12_000])
})

test('one from after it lowers the balance, and nothing is explained', async () => {
  renderAt('/')
  await userEvent.type(await screen.findByLabelText('What did you buy?'), 'milk 3000')
  await userEvent.click(await screen.findByRole('button', { name: 'Add' }))
  expect(await screen.findByRole('status')).toHaveTextContent('Saved · Milk · 3,000 IQD')
  expect(screen.queryByRole('note')).toBeNull()
  expect(await potsNow()).toEqual({ everyday: 70_000 })
})

test('correcting and deleting an old purchase in Review', async () => {
  const first = renderAt(`/review?receipt=${taxi}`)
  const total = await screen.findByLabelText('Item 1 line total')
  await userEvent.clear(total)
  await userEvent.type(total, '7,000')
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(await why()).toHaveTextContent(BECAUSE)
  expect(await potsNow()).toEqual({ everyday: 73_000 })
  first.unmount()

  renderAt(`/review?receipt=${taxi}`)
  await userEvent.click(await screen.findByRole('button', { name: 'Delete receipt' }))
  expect(await why()).toHaveTextContent(BECAUSE)
  await userEvent.click(screen.getByRole('button', { name: 'Undo' }))
  await screen.findByText('Restored')
  expect(await potsNow()).toEqual({ everyday: 73_000 })
  expect((await db.moves.toArray()).map((m) => m.amount)).toEqual([-10_000])
})

test('money received, and debts', async () => {
  renderAt('/history')
  await userEvent.click(await screen.findByRole('button', { name: /^Salary/ }))
  const amount = within(await screen.findByRole('dialog')).getByLabelText('Amount')
  await userEvent.clear(amount)
  await userEvent.type(amount, '110,000')
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(await why()).toHaveTextContent(BECAUSE)

  await userEvent.click(await screen.findByRole('button', { name: /^Lent to Ali/ }))
  const sheet = within(await screen.findByRole('dialog'))
  await userEvent.clear(sheet.getByLabelText('Amount'))
  await userEvent.type(sheet.getByLabelText('Amount'), '15,000')
  await waitFor(() => expect(sheet.getByText(/You lent/)).toHaveTextContent(`${BECAUSE} Ali will owe you 15,000 IQD.`))
  await userEvent.click(sheet.getByRole('button', { name: 'Delete' }))
  await waitFor(async () => expect(await why()).toHaveTextContent(BECAUSE))
  expect(await potsNow()).toEqual({ everyday: 73_000 })
})
