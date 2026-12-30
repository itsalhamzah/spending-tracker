import 'fake-indexeddb/auto'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { listRecords, saveRecord } from '../../src/db/records'
import type { Income, Payday } from '../../src/domain/types'
import { RATE_MESSAGE } from '../../src/money/moves'
import { saveSettings } from '../../src/settings'
import { renderAt } from './helpers'

vi.mock('../../src/sync/sync', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  pushPending: vi.fn(async () => ({ pushed: 0, failed: 0 })),
}))

beforeAll(async () => { await import('../../src/screens/IncomeScreen') })
beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-03T12:00:00+03:00'))
})
afterEach(() => { vi.useRealTimers() })

const payday = (over: Partial<Payday> = {}) => saveRecord('paydays', { name: 'Office', kind: 'Salary', amount: 900_000, currency: 'IQD', every_months: 1, due_day: 1, next_due: '2027-01-01', active: true, ...over })
const got = (date: string, amount: number, over: Partial<Income> = {}) => saveRecord('income', { date, amount, currency: 'IQD', fx_rate: 1, amount_iqd: amount, note: '', ...over })
const names = (list: string) => within(screen.getByRole('list', { name: list })).getAllByRole('button').map((b) => b.getAttribute('aria-label'))
const open = async (name: RegExp) => {
  await userEvent.click(await screen.findByRole('button', { name }))
  return within(await screen.findByRole('dialog'))
}
const status = () => screen.findByRole('status')
const undo = async () => {
  await userEvent.click(screen.getByRole('button', { name: 'Undo' }))
  await screen.findByText('Restored')
}
const chip = (sheet: ReturnType<typeof within>, name: string) => within(sheet.getByRole('group', { name: 'What for' })).getByRole('button', { name })

test('Money has a row for it, which says what comes, or how many are expected', async () => {
  const first = renderAt('/money')
  expect(await screen.findByRole('link', { name: /^Income/ })).toHaveTextContent('A salary, a rent you get, and what came in')
  first.unmount()
  const p = await payday()
  await payday({ name: 'Flat rent', next_due: '2027-01-05' })
  await payday({ name: 'Old job', active: false })
  const second = renderAt('/money')
  expect(await screen.findByRole('link', { name: /^Income/ })).toHaveTextContent('IncomeOffice, Flat rent')
  second.unmount()
  await saveRecord('paydays', { ...p, next_due: '2026-12-05' })
  renderAt('/money')
  const row = await screen.findByRole('link', { name: /^Income/ })
  expect(row).toHaveTextContent('Income1 expected')
  await userEvent.click(row)
  expect(await screen.findByRole('heading', { name: 'Income' })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Back to Money' })).toHaveAttribute('href', '/money')
})

test('the list has the next date, the schedule and the amount of each; the stopped ones wait behind a button', async () => {
  await payday()
  await payday({ name: 'Flat rent', amount: 400, currency: 'USD', every_months: 3, next_due: '2026-08-05', due_day: 5 })
  await payday({ name: 'Old job', active: false })
  renderAt('/income')
  await screen.findByRole('button', { name: /Office/ })
  expect(names('Comes again')).toEqual(['Flat rent, $400.00, On 5 Nov, Every 3 months', 'Office, 900,000 IQD, On 1 Jan 2027, Monthly'])
  await userEvent.click(screen.getByRole('button', { name: 'Show stopped (1)' }))
  expect(names('Stopped')).toEqual(['Old job, 900,000 IQD, Stopped, Monthly'])
})

test('with nothing yet it says what this is for, and one can be added', async () => {
  renderAt('/income')
  expect(await screen.findByText('Nothing here comes again yet. Add a salary or a rent you get, and Home asks when it is due.')).toBeInTheDocument()
  const sheet = await open(/Add income that comes again/)
  expect(sheet.queryByRole('alert')).toBeNull() // a new form doesn't open with a list of errors
  expect(within(sheet.getByLabelText('Schedule')).getAllByRole('option').map((o) => o.textContent)).toEqual(['Monthly', 'Every 3 months', 'Every 6 months', 'Yearly', 'Custom'])
  await userEvent.type(sheet.getByLabelText('Name'), ' Flat rent ')
  expect(sheet.getByRole('alert')).toHaveTextContent('Enter an amount above 0Pick the next day')
  await userEvent.click(chip(sheet, 'Other'))
  await userEvent.type(sheet.getByLabelText('Amount'), '400000')
  await userEvent.selectOptions(sheet.getByLabelText('Schedule'), 'Every 3 months')
  fireEvent.change(sheet.getByLabelText('Next expected'), { target: { value: '2027-01-31' } })
  await userEvent.click(sheet.getByRole('button', { name: 'Save' }))
  expect(await status()).toHaveTextContent('Saved')
  expect(await listRecords('paydays')).toEqual([expect.objectContaining({
    name: 'Flat rent', kind: 'Other', amount: 400_000, currency: 'IQD', every_months: 3, due_day: 31, next_due: '2027-01-31', active: true, sync_status: 'pending',
  })])
  expect(await db.income.count()).toBe(0)
})

test('all of it can be changed; the 31st stays the 31st unless the date is changed', async () => {
  const p = await payday({ next_due: '2027-02-28', due_day: 31 })
  renderAt('/income')
  let sheet = await open(/Office/)
  await userEvent.clear(sheet.getByLabelText('Name'))
  await userEvent.type(sheet.getByLabelText('Name'), 'Studio')
  await userEvent.click(chip(sheet, 'Salary')) // taken back
  await userEvent.selectOptions(sheet.getByLabelText('Schedule'), 'Custom')
  await userEvent.clear(sheet.getByLabelText('Every how many months?'))
  await userEvent.type(sheet.getByLabelText('Every how many months?'), '٢')
  await userEvent.click(sheet.getByRole('button', { name: 'Save' }))
  await status()
  expect(await db.paydays.get(p.id)).toMatchObject({ name: 'Studio', kind: '', every_months: 2, due_day: 31, next_due: '2027-02-28' })
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  sheet = await open(/Studio/)
  expect(sheet.getByLabelText('Every how many months?')).toHaveValue('2')
  fireEvent.change(sheet.getByLabelText('Next expected'), { target: { value: '2027-02-15' } })
  await userEvent.click(sheet.getByRole('button', { name: 'Save' }))
  await waitFor(async () => expect(await db.paydays.get(p.id)).toMatchObject({ due_day: 15, next_due: '2027-02-15' }))
})

test('dollars need a rate here too', async () => {
  await payday()
  renderAt('/income')
  const sheet = await open(/Office/)
  await userEvent.selectOptions(sheet.getByLabelText('Currency'), 'USD')
  expect(sheet.getByRole('alert')).toHaveTextContent(RATE_MESSAGE)
  expect(sheet.getByRole('button', { name: 'Save' })).toBeDisabled()
  saveSettings({ usdToIqd: 1500 })
  await waitFor(() => expect(sheet.getByRole('button', { name: 'Save' })).toBeEnabled())
})

test('a kind and a schedule from the Sheet that are not on our lists stay', async () => {
  const p = await payday({ kind: 'Scholarship', every_months: 0 })
  renderAt('/income')
  const sheet = await open(/Office/)
  expect(chip(sheet, 'Scholarship')).toHaveAttribute('aria-pressed', 'true')
  expect(sheet.getByLabelText('Schedule')).toHaveValue('0')
  await userEvent.click(sheet.getByRole('button', { name: 'Save' }))
  await status()
  expect(await db.paydays.get(p.id)).toMatchObject({ kind: 'Scholarship', every_months: 0 })
})

test('skip, stop, start again and delete, each with Undo', async () => {
  const p = await payday()
  const now = () => db.paydays.get(p.id)
  renderAt('/income')

  await userEvent.click((await open(/Office/)).getByRole('button', { name: 'Not this time' }))
  expect(await status()).toHaveTextContent('Skipped · Office')
  expect(screen.getByRole('note')).toHaveTextContent('The next one is expected on 1 Feb 2027.')
  await undo()
  expect(await now()).toMatchObject({ next_due: '2027-01-01' })

  await userEvent.click((await open(/Office/)).getByRole('button', { name: "It doesn't come any more" }))
  expect(await status()).toHaveTextContent('Stopped · Office')
  await userEvent.click(await screen.findByRole('button', { name: 'Show stopped (1)' }))
  const sheet = await open(/Office/)
  expect(sheet.queryByRole('button', { name: 'Not this time' })).toBeNull()
  await userEvent.click(sheet.getByRole('button', { name: 'It comes again' }))
  expect(await status()).toHaveTextContent('Started again · Office')
  await undo()
  expect(await now()).toMatchObject({ active: false })

  await userEvent.click((await open(/Office/)).getByRole('button', { name: 'Delete' }))
  expect(await status()).toHaveTextContent('Deleted · Office')
  expect(await now()).toMatchObject({ deleted: true })
  await undo()
  expect(await now()).toMatchObject({ deleted: false, active: false })
})

test('this year by kind, which adds up, and the way to it in History', async () => {
  await got('2026-11-01', 900_000, { kind: 'Salary' })
  await got('2026-10-01', 100_000)
  await got('2025-10-01', 7, { kind: 'Gift' })
  await got('2026-09-01', 150_000, { kind: 'Side work', amount: 100, currency: 'USD', fx_rate: 1500 })
  renderAt('/income')
  const year = await screen.findByRole('region', { name: '2026 so far' })
  expect(year.querySelector('dl')).toHaveTextContent('Came in1,150,000 IQDSalary900,000 IQDSide work150,000 IQDNot said100,000 IQD')
  await userEvent.click(within(year).getByRole('link', { name: 'See it in History' }))
  expect(await screen.findByRole('heading', { name: 'History' })).toBeInTheDocument()
  expect(await screen.findByText(/3 entries/)).toBeInTheDocument()
})

test('while no kind was ever said only the total shows, and in a year without income nothing', async () => {
  const { id } = await got('2026-10-01', 100_000)
  const first = renderAt('/income')
  expect((await screen.findByRole('region', { name: '2026 so far' })).querySelector('dl')).toHaveTextContent(/^Came in100,000 IQD$/)
  first.unmount()
  await db.income.delete(id)
  renderAt('/income')
  await screen.findByRole('button', { name: /Add income/ })
  expect(screen.queryByRole('region', { name: '2026 so far' })).toBeNull()
})
