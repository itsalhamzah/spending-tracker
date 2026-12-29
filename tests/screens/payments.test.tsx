import 'fake-indexeddb/auto'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { saveRecord } from '../../src/db/records'
import { skipRecurring } from '../../src/money/payments'
import { pushPending } from '../../src/sync/sync'
import { renderAt } from './helpers'

vi.mock('../../src/sync/sync', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  pushPending: vi.fn(async () => ({ pushed: 0, failed: 0 })),
}))

vi.mock('../../src/money/payments', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/money/payments')>()
  return { ...actual, skipRecurring: vi.fn(actual.skipRecurring) }
})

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

test('add a monthly payment', async () => {
  renderAt('/payments')
  await userEvent.click(await screen.findByRole('button', { name: 'Add payment' }))
  await userEvent.type(screen.getByLabelText('Name'), 'Internet')
  const amount = screen.getByLabelText('Amount')
  expect(amount).toHaveAttribute('inputmode', 'numeric') // dinars have no decimals
  await userEvent.type(amount, '25000')
  expect(amount).toHaveValue('25,000')
  await userEvent.selectOptions(screen.getByLabelText('Schedule'), 'Monthly')
  await userEvent.selectOptions(screen.getByLabelText('Category'), 'Bills')
  await userEvent.type(screen.getByLabelText('Next due'), '2026-12-03')
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
  const row = await screen.findByRole('button', { name: /Internet/ })
  // The list leaves the unit out; the row still says it aloud.
  expect(within(row).getByText('25,000')).toBeInTheDocument()
  expect(row).toHaveAccessibleName('Internet, 25,000 IQD, Monthly, in 2 days, Bills')
  expect(within(row).getByText(/Monthly/)).toBeInTheDocument()
  expect(within(row).getByText('In 2 days')).toBeInTheDocument()
  const [saved] = await db.recurring.toArray()
  expect(saved).toMatchObject({ name: 'Internet', amount: 25000, every_months: 1, due_day: 3, next_due: '2026-12-03', sync_status: 'pending', currency: 'IQD' })
  expect(pushPending).toHaveBeenCalled()
})

test('Return saves a payment once it is complete, and only once', async () => {
  renderAt('/payments')
  await userEvent.click(await screen.findByRole('button', { name: 'Add payment' }))
  await userEvent.type(screen.getByLabelText('Name'), 'Internet{Enter}')
  expect(screen.getByRole('dialog')).toBeInTheDocument()
  await userEvent.type(screen.getByLabelText('Amount'), '25000')
  await userEvent.type(screen.getByLabelText('Next due'), '2026-11-28') // before today, which the calendar doesn't offer
  await userEvent.type(screen.getByLabelText('Name'), '{Enter}{Enter}')
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(await db.recurring.toArray()).toEqual([expect.objectContaining({ name: 'Internet', amount: 25000, next_due: '2026-11-28' })])
})

test('a varying payment shows ~ and ended ones are collapsed', async () => {
  await saveRecord('recurring', { name: 'Power', category: 'Bills', amount: 25000, varies: true, currency: 'IQD', every_months: 1, due_day: 5, next_due: '2026-12-05', pay_from: 'everyday', active: true })
  await saveRecord('recurring', { name: 'Old gym', category: 'Other', amount: 10000, varies: false, currency: 'IQD', every_months: 1, due_day: 5, next_due: '2026-12-05', pay_from: 'everyday', active: false })
  renderAt('/payments')
  expect(await screen.findByText('~25,000')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /^Power, about 25,000 IQD/ })).toBeInTheDocument()
  expect(screen.queryByText('Old gym')).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'Show ended (1)' }))
  expect(screen.getByText('Old gym')).toBeInTheDocument()
})

test('a USD payment needs a rate first', async () => {
  renderAt('/payments')
  await userEvent.click(await screen.findByRole('button', { name: 'Add payment' }))
  await userEvent.type(screen.getByLabelText('Name'), 'Course')
  await userEvent.type(screen.getByLabelText('Amount'), '20')
  await userEvent.type(screen.getByLabelText('Next due'), '2026-12-10')
  await userEvent.click(screen.getByText('More'))
  await userEvent.selectOptions(screen.getByLabelText('Currency'), 'USD')
  expect(screen.getByText('Set the USD → IQD rate in Settings first')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
})

const undo = async (message: string) => {
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(message))
  await userEvent.click(screen.getByRole('button', { name: 'Undo' }))
  await screen.findByText('Restored')
}

test('editing: pay from a savings place, skip, end and delete, each with Undo', async () => {
  const sav = await saveRecord('savings', { name: 'Tuition fund', currency: 'IQD', goal: null, archived: false })
  const r = await saveRecord('recurring', { name: 'Rent', category: 'Bills', amount: 100000, varies: false, currency: 'IQD', every_months: 1, due_day: 5, next_due: '2026-12-05', pay_from: 'everyday', active: true })
  renderAt('/payments')
  await userEvent.click(await screen.findByRole('button', { name: /Rent/ }))
  await screen.findByRole('option', { name: 'Tuition fund' })
  await userEvent.selectOptions(screen.getByLabelText('Pay from'), sav.id)
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(async () => expect((await db.recurring.get(r.id))!.pay_from).toBe(sav.id))

  await userEvent.click(await screen.findByRole('button', { name: /Rent/ }))
  await userEvent.click(screen.getByRole('button', { name: 'Skip this one' }))
  await waitFor(async () => expect((await db.recurring.get(r.id))!.next_due).toBe('2027-01-05'))
  await undo('Skipped · Rent')
  await waitFor(async () => expect((await db.recurring.get(r.id))!.next_due).toBe('2026-12-05'))

  await userEvent.click(await screen.findByRole('button', { name: /Rent/ }))
  await userEvent.click(screen.getByRole('button', { name: 'End payment' }))
  await waitFor(async () => expect((await db.recurring.get(r.id))!.active).toBe(false))
  await undo('Ended · Rent')
  await waitFor(async () => expect((await db.recurring.get(r.id))!.active).toBe(true))

  await userEvent.click(await screen.findByRole('button', { name: /Rent/ }))
  await userEvent.click(screen.getByRole('button', { name: 'Delete' }))
  await waitFor(async () => expect((await db.recurring.get(r.id))!.deleted).toBe(true))
  await undo('Deleted · Rent')
  await waitFor(async () => expect(await db.recurring.get(r.id)).toMatchObject({ deleted: false, sync_status: 'pending', created_at: r.created_at, pay_from: sav.id }))
  expect(await screen.findByRole('button', { name: /^Rent/ })).toBeInTheDocument()
  expect(pushPending).toHaveBeenCalled()
})

test('editing only the name keeps the original due day', async () => {
  const r = await saveRecord('recurring', { name: 'Rent', category: 'Bills', amount: 100000, varies: false, currency: 'IQD', every_months: 1, due_day: 31, next_due: '2027-02-28', pay_from: 'everyday', active: true })
  renderAt('/payments')
  await userEvent.click(await screen.findByRole('button', { name: /Rent/ }))
  const name = screen.getByLabelText('Name')
  await userEvent.clear(name)
  await userEvent.type(name, 'Flat rent')
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(async () => expect((await db.recurring.get(r.id))!.name).toBe('Flat rent'))
  expect(await db.recurring.get(r.id)).toMatchObject({ due_day: 31, next_due: '2027-02-28' })
})

test('changing the next due date sets the due day from it', async () => {
  const r = await saveRecord('recurring', { name: 'Rent', category: 'Bills', amount: 100000, varies: false, currency: 'IQD', every_months: 1, due_day: 31, next_due: '2027-02-28', pay_from: 'everyday', active: true })
  renderAt('/payments')
  await userEvent.click(await screen.findByRole('button', { name: /Rent/ }))
  fireEvent.change(screen.getByLabelText('Next due'), { target: { value: '2027-03-10' } })
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(async () => expect((await db.recurring.get(r.id))!.due_day).toBe(10))
})

test('a failed skip shows the error and keeps the form open', async () => {
  await saveRecord('recurring', { name: 'Rent', category: 'Bills', amount: 100000, varies: false, currency: 'IQD', every_months: 1, due_day: 5, next_due: '2026-12-05', pay_from: 'everyday', active: true })
  vi.mocked(skipRecurring).mockRejectedValueOnce(new Error('Disk is full'))
  renderAt('/payments')
  await userEvent.click(await screen.findByRole('button', { name: /Rent/ }))
  await userEvent.click(screen.getByRole('button', { name: 'Skip this one' }))
  expect(await screen.findByText('Disk is full')).toBeInTheDocument()
  expect(screen.getByRole('dialog', { name: 'Edit payment' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled()
})

test('the list shows what repeating payments cost a month on average', async () => {
  const base = { category: 'Bills', varies: false, currency: 'IQD', due_day: 5, next_due: '2026-12-20', pay_from: 'everyday', active: true } as const
  await saveRecord('recurring', { ...base, name: 'Internet', amount: 35000, every_months: 1 })
  await saveRecord('recurring', { ...base, name: 'Tuition', amount: 1200000, every_months: 6 })
  await saveRecord('recurring', { ...base, name: 'Visa fee', amount: 90000, every_months: 0 })
  renderAt('/payments')
  expect(await screen.findByLabelText('Monthly cost')).toHaveTextContent('About 235,000 IQD a month')
})

test('a new payment form opens without errors; they appear once you start filling it', async () => {
  renderAt('/payments')
  await userEvent.click(await screen.findByRole('button', { name: 'Add payment' }))
  expect(screen.queryByRole('alert')).toBeNull()
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
  await userEvent.type(screen.getByLabelText('Name'), 'Gym')
  expect(screen.getByRole('alert')).toHaveTextContent('Enter an amount above 0')
})

test('switching a dollar amount to dinars does not turn its cents into hundreds', async () => {
  renderAt('/payments')
  await userEvent.click(await screen.findByRole('button', { name: 'Add payment' }))
  await userEvent.click(screen.getByText('More'))
  await userEvent.selectOptions(screen.getByLabelText('Currency'), 'USD')
  await userEvent.type(screen.getByLabelText('Amount'), '12.50')
  await userEvent.selectOptions(screen.getByLabelText('Currency'), 'IQD')
  expect(screen.getByLabelText('Amount')).toHaveValue('12')
})

test('a custom schedule: every 2 months, paid, then changed', async () => {
  renderAt('/payments')
  await userEvent.click(await screen.findByRole('button', { name: 'Add payment' }))
  await userEvent.type(screen.getByLabelText('Name'), 'Filter')
  await userEvent.type(screen.getByLabelText('Amount'), '30000')
  await userEvent.type(screen.getByLabelText('Next due'), '2026-12-31')
  expect(screen.queryByLabelText('Every how many months?')).toBeNull()
  await userEvent.selectOptions(screen.getByLabelText('Schedule'), 'Custom')
  const months = screen.getByLabelText('Every how many months?')
  expect(months).toHaveValue('2')
  for (const bad of ['0', '1.5', 'two', '121', '-2']) {
    await userEvent.clear(months)
    await userEvent.type(months, bad)
    expect(screen.getByText('Enter the months as a whole number from 1 to 120')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
  }
  await userEvent.clear(months)
  await userEvent.type(months, '٢') // an Arabic keyboard
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByRole('button', { name: 'Filter, 30,000 IQD, Every 2 months, in 30 days, Bills' })).toBeInTheDocument()
  expect(screen.getByLabelText('Monthly cost')).toHaveTextContent('About 15,000 IQD a month')

  await userEvent.click(screen.getByRole('button', { name: /^Filter/ }))
  expect(screen.getByLabelText('Schedule')).toHaveValue('custom')
  expect(screen.getByLabelText('Every how many months?')).toHaveValue('2')
  await userEvent.click(screen.getByRole('button', { name: 'Skip this one' }))
  await waitFor(async () => expect((await db.recurring.toArray())[0]).toMatchObject({ every_months: 2, next_due: '2027-02-28', due_day: 31 }))

  await userEvent.click(await screen.findByRole('button', { name: /^Filter/ }))
  await userEvent.selectOptions(screen.getByLabelText('Schedule'), 'Monthly')
  expect(screen.queryByLabelText('Every how many months?')).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(async () => expect((await db.recurring.toArray())[0].every_months).toBe(1))
})

test('a note says who or where: in the list, on Home, in History, and it can be changed', async () => {
  const { unmount } = renderAt('/payments')
  await userEvent.click(await screen.findByRole('button', { name: 'Add payment' }))
  await userEvent.type(screen.getByLabelText('Name'), 'Cellular plan')
  await userEvent.type(screen.getByLabelText('Note (optional)'), ' Asiacell ')
  await userEvent.type(screen.getByLabelText('Amount'), '30000')
  await userEvent.type(screen.getByLabelText('Next due'), '2026-12-03')
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
  const row = await screen.findByRole('button', { name: 'Cellular plan, Asiacell, 30,000 IQD, Monthly, in 2 days, Bills' })
  expect(within(row).getByText('Asiacell')).toBeInTheDocument()
  unmount()

  const home = renderAt('/')
  const due = within(await screen.findByRole('region', { name: 'Due soon' }))
  expect(due.getByText('Asiacell')).toBeInTheDocument()
  expect(due.getByRole('button', { name: 'Skip Cellular plan, Asiacell' })).toBeInTheDocument()
  await userEvent.click(due.getByRole('button', { name: 'Paid' }))
  await waitFor(async () => expect((await db.receipts.toArray()).map((r) => [r.store, r.note])).toEqual([['Cellular plan', 'Asiacell']]))
  home.unmount()

  const history = renderAt('/history')
  expect(await screen.findByRole('link', { name: /^Cellular plan, .*Paid, Asiacell, Bills/ })).toBeInTheDocument()
  history.unmount()

  renderAt('/payments')
  await userEvent.click(await screen.findByRole('button', { name: /^Cellular plan/ }))
  const note = screen.getByLabelText('Note (optional)')
  expect(note).toHaveValue('Asiacell')
  await userEvent.clear(note)
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByRole('button', { name: /^Cellular plan, 30,000 IQD/ })).toBeInTheDocument()
  expect((await db.recurring.toArray())[0].note).toBe('')
  expect((await db.receipts.toArray())[0].note).toBe('Asiacell') // what was paid before stays as it was
})
