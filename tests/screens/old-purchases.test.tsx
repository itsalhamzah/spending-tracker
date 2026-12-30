import 'fake-indexeddb/auto'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { saveRecord } from '../../src/db/records'
import type { SavingsPlace } from '../../src/domain/types'
import { recordMove } from '../../src/money/moves'
import { saveSettings } from '../../src/settings'
import { pushPending } from '../../src/sync/sync'
import { buy, potsNow } from '../money/money-now'
import { renderAt } from './helpers'

vi.mock('../../src/sync/sync', async (original) => ({ ...(await original<object>()), pushPending: vi.fn(async () => ({ pushed: 0, failed: 0 })) }))

let card: SavingsPlace
const qi = { payment_method: 'qi', paid_from: 'everyday' } as const
beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  vi.mocked(pushPending).mockClear()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-01T09:00:00Z'))
  card = await saveRecord('savings', { name: 'QI Card', currency: 'IQD', goal: null, archived: false })
  await recordMove({ type: 'update', place: card, amount: 500_000, note: 'Starting balance', usdToIqd: null, date: '2026-12-01' })
  vi.setSystemTime(new Date('2026-12-10T09:00:00Z'))
})
afterEach(() => { vi.useRealTimers() })

const LINE = /by Qi Card (was|were) taken from everyday money/
const openList = async () => {
  await userEvent.click(await screen.findByRole('button', { name: LINE }))
  return within(await screen.findByRole('dialog', { name: 'Paid by Qi Card' }))
}
const balances = (sheet: ReturnType<typeof within>) => sheet.getByLabelText('Balances now and then').textContent

test('the chosen purchases move to the card, as the balances said, and Undo takes it back', async () => {
  await buy(5000, '2026-12-04', { ...qi, item: 'Taxi' })
  await buy(20_000, '2026-12-09', { ...qi, item: 'Shoes' })
  await buy(-3000, '2026-12-06', { ...qi, item: 'Lamp' })
  renderAt('/savings')
  expect(await screen.findByRole('button', { name: LINE })).toHaveTextContent('3 purchases by Qi Card were taken from everyday money')
  const sheet = await openList()
  const rows = sheet.getAllByRole('listitem')
  expect(rows.map((r) => r.textContent)).toEqual([
    expect.stringMatching(/^Shoes.*20,000 IQD$/), expect.stringMatching(/^LampRefund · .*3,000 IQD$/), expect.stringMatching(/^Taxi.*5,000 IQD$/),
  ])
  expect(sheet.getByRole('checkbox', { name: /^All 3/ })).toBeChecked()
  expect(balances(sheet)).toMatch(/^Everyday money.*22,000 IQD will be 0 IQDQI Card500,000 IQD will be 478,000 IQD$/)

  await userEvent.click(within(rows[0]).getByRole('checkbox'))
  expect(sheet.getByRole('checkbox', { name: /^2 of 3/ })).not.toBeChecked()
  expect(balances(sheet)).toMatch(/QI Card500,000 IQD will be 498,000 IQD$/)
  expect(await potsNow()).toEqual({ everyday: -22_000, [card.id]: 500_000 }) // nothing yet

  await userEvent.click(sheet.getByRole('button', { name: 'Move 2 purchases' }))
  expect(await screen.findByRole('status')).toHaveTextContent('Moved · 2 purchases to QI Card')
  expect(await potsNow()).toEqual({ everyday: -20_000, [card.id]: 498_000 })
  expect(pushPending).toHaveBeenCalledTimes(1)
  await waitFor(() => expect(screen.getByRole('button', { name: LINE })).toHaveTextContent('1 purchase by Qi Card was taken from everyday money')) // it is read again after the move
  await userEvent.click(screen.getByRole('button', { name: 'Undo' }))
  await waitFor(async () => expect(await potsNow()).toEqual({ everyday: -22_000, [card.id]: 500_000 }))
  await waitFor(() => expect(screen.getByRole('button', { name: LINE })).toHaveTextContent('3 purchases'))
})

test('with all of them moved the line is gone, and with none ticked nothing can be moved', async () => {
  await buy(5000, '2026-12-04', qi)
  renderAt('/savings')
  const sheet = await openList()
  await userEvent.click(sheet.getByRole('checkbox', { name: /^All 1/ }))
  expect(sheet.getByRole('button', { name: 'Move 0 purchases' })).toBeDisabled()
  await userEvent.click(sheet.getByRole('checkbox', { name: /^0 of 1/ }))
  await userEvent.click(sheet.getByRole('button', { name: 'Move 1 purchase' }))
  await waitFor(() => expect(screen.queryByRole('button', { name: LINE })).toBeNull())
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('"These are right" hides it for good, and Undo brings it back', async () => {
  await buy(5000, '2026-12-04', qi)
  const first = renderAt('/savings')
  const right = { name: "These are right, don't show this again" }
  await userEvent.click((await openList()).getByRole('button', right))
  await waitFor(() => expect(screen.queryByRole('button', { name: LINE })).toBeNull())
  await userEvent.click(screen.getByRole('button', { name: 'Undo' }))
  await userEvent.click((await openList()).getByRole('button', right))
  first.unmount()
  renderAt('/savings')
  await screen.findByText('QI Card')
  await new Promise((done) => setTimeout(done, 50))
  expect(screen.queryByRole('button', { name: LINE })).toBeNull()
  expect(await potsNow()).toEqual({ everyday: -5000, [card.id]: 500_000 })
})

test('says when a balance was counted after a purchase, and when money was already moved for them', async () => {
  await buy(5000, '2026-11-20', qi) // before the card's balance was entered
  await recordMove({ type: 'from_savings', place: card, amount: 5000, note: '', usdToIqd: null, date: '2026-12-02' })
  renderAt('/savings')
  const sheet = await openList()
  expect(sheet.getByText("A purchase from before you counted a balance doesn't change it: it was in what you counted.")).toBeInTheDocument()
  expect(sheet.getByText(/^You moved/)).toHaveTextContent('You moved 5,000 IQD from QI Card to everyday money since 20 Nov. If that was for these, leave them, or they count twice.')
  expect(balances(sheet)).toMatch(/QI Card495,000 IQD will be 495,000 IQD$/)
})

test('dinars to a dollar card wait for the rate', async () => {
  await saveRecord('savings', { name: 'FIB', currency: 'USD', goal: null, archived: false })
  saveSettings({ usdToIqd: null })
  await buy(5000, '2026-12-04', { payment_method: 'fib', paid_from: 'everyday' })
  renderAt('/savings')
  await userEvent.click(await screen.findByRole('button', { name: /by FIB was taken/ }))
  const sheet = within(await screen.findByRole('dialog'))
  expect(sheet.getByRole('alert')).toHaveTextContent('Set the USD → IQD rate in Settings first')
  expect(sheet.getByRole('button', { name: 'Move 1 purchase' })).toBeDisabled()
})
