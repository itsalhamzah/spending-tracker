import 'fake-indexeddb/auto'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { saveRecord } from '../../src/db/records'
import { saveDebt } from '../../src/money/debt-actions'
import type { DebtInput } from '../../src/money/debts'
import { saveSettings } from '../../src/settings'
import { renderAt } from './helpers'

// Debts on the screens that are about more than debts: Home, History and Money.

vi.mock('../../src/sync/sync', async (real) => ({ ...(await real<object>()), pushPending: vi.fn(async () => {}) }))

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  saveSettings({ usdToIqd: 1310 })
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-18T12:00:00+03:00'))
  await saveRecord('income', { date: '2026-12-01', amount: 500_000, currency: 'IQD', amount_iqd: 500_000, fx_rate: 1, note: 'Salary' })
})
afterEach(() => { vi.useRealTimers() })

async function had(over: Partial<DebtInput> = {}) {
  const { saved } = await saveDebt({ date: '2026-12-10', person: 'Ali', type: 'lent', amount: 30_000, currency: 'IQD', due: null, paid_from: 'everyday', note: '', usdToIqd: 1310, ...over })
  vi.advanceTimersByTime(1000)
  return saved
}
const box = () => screen.findByLabelText('What did you buy?')
const debts = () => db.debts.filter((d) => !d.deleted).toArray()

describe('the entry box', () => {
  test('a debt is said back and added as a debt, not as spending, and Undo takes it back', async () => {
    renderAt('/')
    await userEvent.type(await box(), 'I lent Ali 20,000')
    expect(await screen.findByRole('group', { name: 'Debt' })).toHaveTextContent('You lent Ali 20,000 IQD. Everyday money goes down by 20,000')
    expect(screen.queryByRole('list', { name: 'Preview' })).toBeNull()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Add' })).toBeEnabled())
    await userEvent.click(screen.getByRole('button', { name: 'Add' }))
    await waitFor(async () => expect(await box()).toHaveValue(''))
    expect(await debts()).toMatchObject([{ type: 'lent', person: 'Ali', amount: 20_000, paid_from: 'everyday' }])
    expect(await db.receipts.count()).toBe(0)
    const recent = await screen.findByRole('region', { name: 'Recent' })
    expect(await within(recent).findByRole('button', { name: /^Lent to Ali, 20,000 IQD/ })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(async () => expect(await debts()).toEqual([]))
  })

  test('nothing is asked and nothing can be added while the amount is still being typed', async () => {
    renderAt('/')
    await userEvent.type(await box(), 'I lent Ali 20')
    await screen.findByRole('group', { name: 'Debt' })
    expect(screen.queryByText(/Did you mean/)).toBeNull()
    expect(screen.getByRole('button', { name: 'Add' })).toBeDisabled()
    // Once the typing rests, 20 dinars is questioned, and only once.
    expect(await screen.findAllByText(/Did you mean/)).toHaveLength(1)
  })

  test('typing something bought brings the spending preview back', async () => {
    renderAt('/')
    await userEvent.type(await box(), 'I lent Ali 20,000')
    await screen.findByRole('group', { name: 'Debt' })
    await userEvent.clear(await box())
    await userEvent.type(await box(), 'taxi 5,000')
    expect(await screen.findByRole('list', { name: 'Preview' })).toHaveTextContent('Taxi')
    expect(screen.queryByRole('group', { name: 'Debt' })).toBeNull()
  })

  test('money given may be a loan: one tap makes it a debt', async () => {
    renderAt('/')
    await userEvent.type(await box(), 'I gave Ali 20,000')
    await userEvent.click(await screen.findByRole('button', { name: 'Did you lend it? Make it a debt' }))
    expect(await box()).toHaveValue('I lent Ali 20,000')
    expect(await screen.findByRole('group', { name: 'Debt' })).toHaveTextContent('You lent Ali 20,000 IQD.')
    await userEvent.clear(await box())
    await userEvent.type(await box(), 'Ali gave me 20,000')
    await userEvent.click(await screen.findByRole('button', { name: 'Did you borrow it? Make it a debt' }))
    expect(await screen.findByRole('group', { name: 'Debt' })).toHaveTextContent('You borrowed 20,000 IQD from Ali.')
  })

  test('Lent or borrowed opens the form', async () => {
    renderAt('/')
    await userEvent.click(await screen.findByRole('link', { name: 'Lent or borrowed' }))
    expect(await screen.findByRole('dialog', { name: 'Lent or borrowed' })).toBeInTheDocument()
  })
})

test('Due soon mixes debts with payments, the latest first, and leaves out what is far away', async () => {
  await saveRecord('recurring', {
    name: 'Generator', category: 'Bills', amount: 45_000, varies: false, currency: 'IQD', every_months: 1, due_day: 17, next_due: '2026-12-17', pay_from: 'everyday', active: true,
  })
  await had({ due: '2026-12-15' })
  await had({ person: 'Hassan', type: 'borrowed', amount: 250_000, due: '2027-01-14' })
  await had({ person: 'Sara', due: '2027-03-01' })
  renderAt('/')
  const due = await screen.findByRole('region', { name: 'Due soon' })
  const more = within(due).queryByRole('button', { name: /more/ })
  if (more) await userEvent.click(more)
  const rows = within(due).getAllByRole('listitem').map((r) => r.textContent)
  expect(rows[0]).toContain('Ali owes you')
  expect(rows[1]).toContain('Generator')
  expect(rows[2]).toContain('You owe Hassan')
  expect(due).not.toHaveTextContent('Sara')
  expect(within(due).getByRole('link', { name: /Ali owes you/ })).toHaveAttribute('href', '/debts/ali')
})

describe('History', () => {
  test('shows debts with their own filter, and search finds the person and the note', async () => {
    await had({ note: 'Dinner' })
    await had({ person: 'Sara', type: 'borrowed', amount: 50, currency: 'USD' })
    renderAt('/history')
    expect(await screen.findByRole('button', { name: /^Lent to Ali, 30,000 IQD, Dinner/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Received, |^Salary/ })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Debts' }))
    expect(screen.queryByRole('button', { name: /^Salary/ })).toBeNull()
    expect(screen.getByLabelText('Filtered total')).toHaveTextContent('2 entries')
    // Lent and borrowed money is neither spent nor received.
    expect(screen.getByLabelText('Filtered total')).not.toHaveTextContent(/spent|received/)
    await userEvent.type(screen.getByLabelText('Search history'), 'dinner')
    expect(screen.getByLabelText('Filtered total')).toHaveTextContent('1 entry')
    await userEvent.clear(screen.getByLabelText('Search history'))
    await userEvent.type(screen.getByLabelText('Search history'), 'sara')
    expect(screen.getByRole('button', { name: /^Borrowed from Sara, \$50\.00/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Ali/ })).toBeNull()
  })

  test('a debt opens in its form, and a change shows in the list', async () => {
    await had()
    renderAt('/history')
    await userEvent.click(await screen.findByRole('button', { name: /^Lent to Ali/ }))
    const form = await screen.findByRole('dialog')
    const amount = within(form).getByLabelText('Amount')
    await userEvent.clear(amount)
    await userEvent.type(amount, '45000')
    await userEvent.click(within(form).getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('button', { name: /^Lent to Ali, 45,000 IQD/ })).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('Money', () => {
  const row = () => screen.findByRole('link', { name: /Debts/ })

  test('Debts says what it is for while there are none', async () => {
    renderAt('/money')
    expect(await row()).toHaveTextContent('Money you lent or borrowed')
  })

  test('and then with how many people something is open, late ones first', async () => {
    await had({ due: '2026-12-15' })
    await had({ amount: 50, currency: 'USD' })
    await had({ person: 'Hassan', type: 'borrowed', amount: 250_000 })
    renderAt('/money')
    expect(await row()).toHaveTextContent('Debts1 late · 2 people')
    expect(await row()).toHaveAttribute('href', '/debts')
  })

  test('and that everyone is settled', async () => {
    await had()
    await had({ type: 'got_back' })
    renderAt('/money')
    expect(await row()).toHaveTextContent('Everyone is settled')
  })
})
