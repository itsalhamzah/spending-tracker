import 'fake-indexeddb/auto'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { listRecords, saveRecord } from '../../src/db/records'
import type { Payday } from '../../src/domain/types'
import { RATE_MESSAGE } from '../../src/money/moves'
import { saveSettings } from '../../src/settings'
import { potsNow } from '../money/money-now'
import { renderAt } from './helpers'

vi.mock('../../src/sync/sync', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  pushPending: vi.fn(async () => ({ pushed: 0, failed: 0 })),
}))

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-30T12:00:00+03:00')) // a Wednesday
})
afterEach(() => { vi.useRealTimers() })

const open = async () => {
  renderAt('/')
  await userEvent.click(await screen.findByRole('button', { name: 'Received' }))
}
const amount = () => screen.getByLabelText('Amount')
const chip = (name: string) => within(screen.getByRole('group', { name: 'What for' })).getByRole('button', { name })
const chips = () => within(screen.getByRole('group', { name: 'What for' })).getAllByRole('button').map((b) => [b.textContent, b.getAttribute('aria-pressed')])
const day = () => screen.getByRole('button', { name: /^Day: / })
const pickDate = async (date: string) => {
  await userEvent.click(day())
  const sheet = within(await screen.findByRole('dialog', { name: 'Day' }))
  fireEvent.change(sheet.getByLabelText('Another day'), { target: { value: date } })
  await userEvent.click(sheet.getByRole('button', { name: 'Done' }))
}
const add = () => userEvent.click(screen.getByRole('button', { name: 'Add' }))
const status = () => screen.findByRole('status')
/** The line below the message. */
const note = () => screen.queryByRole('note')?.textContent
const payday = (over: Partial<Payday> = {}) => saveRecord('paydays', { name: 'Office', kind: 'Salary', amount: 900_000, currency: 'IQD', every_months: 1, due_day: 1, next_due: '2027-01-01', active: true, ...over })

test('the amount is first and in use, and one tap on Add is enough: today, and nothing said', async () => {
  await open()
  expect(amount()).toHaveFocus()
  expect(chips()).toEqual([['Salary', 'false'], ['Side work', 'false'], ['Gift', 'false'], ['Other', 'false']])
  await userEvent.type(amount(), '5000')
  await add()
  expect(await status()).toHaveTextContent('Saved · Money in · +5,000 IQD')
  const [saved] = await db.income.toArray()
  expect(saved).toMatchObject({ date: '2026-12-30', amount: 5000, note: '' })
  expect('kind' in saved || 'payday_id' in saved).toBe(false)
  expect(await db.paydays.count()).toBe(0)
})

test('the day and what it was for are saved, and the next one is for today again with nothing chosen', async () => {
  await open()
  await userEvent.type(amount(), '5000')
  await userEvent.click(chip('Gift'))
  await pickDate('2026-12-24')
  expect(day()).toHaveAccessibleName('Day: Thu 24 Dec')
  await add()
  expect(await status()).toHaveTextContent('Saved · Gift · +5,000 IQD')
  expect(await db.income.toArray()).toEqual([expect.objectContaining({ date: '2026-12-24', kind: 'Gift', note: '' })])
  expect(day()).toHaveAccessibleName('Day: Today')
  expect(chip('Gift')).toHaveAttribute('aria-pressed', 'false')
  expect(amount()).toHaveValue('')
})

test('a kind can be changed for another one, or taken back', async () => {
  await open()
  await userEvent.click(chip('Salary'))
  await userEvent.click(chip('Side work'))
  expect(chips().filter(([, on]) => on === 'true')).toEqual([['Side work', 'true']])
  await userEvent.click(chip('Side work'))
  expect(chips().filter(([, on]) => on === 'true')).toEqual([])
  await userEvent.type(amount(), '5000')
  await add()
  await status()
  expect('kind' in (await db.income.toArray())[0]).toBe(false)
})

test('a day to come is refused', async () => {
  await open()
  await userEvent.click(day())
  const sheet = within(await screen.findByRole('dialog', { name: 'Day' }))
  fireEvent.change(sheet.getByLabelText('Another day'), { target: { value: '2026-12-31' } })
  expect(sheet.getByText('That day is still to come.')).toBeInTheDocument()
  await userEvent.keyboard('{Escape}')
  expect(day()).toHaveAccessibleName('Day: Today')
})

test('Return in the field for another day is Done, and adds nothing yet', async () => {
  await open()
  await userEvent.type(amount(), '5000')
  await userEvent.click(day())
  const field = within(await screen.findByRole('dialog', { name: 'Day' })).getByLabelText('Another day')
  fireEvent.change(field, { target: { value: '2026-12-20' } })
  expect(fireEvent.keyDown(field, { key: 'Enter' })).toBe(false) // it doesn't reach the form
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(day()).toHaveAccessibleName('Day: Sun 20 Dec')
  expect(await db.income.count()).toBe(0)
})

test('money from a day before the last balance update leaves the balance, and says why; from that day on it counts', async () => {
  await saveRecord('moves', { date: '2026-12-29', type: 'update', savings_id: null, amount: 100_000, currency: 'IQD', fx_rate: 1, amount_iqd: 100_000, note: '' })
  vi.setSystemTime(new Date('2026-12-30T13:00:00+03:00'))
  await open()
  await userEvent.type(amount(), '5000')
  await pickDate('2026-12-28')
  await add()
  await status()
  expect(note()).toBe('Everyday money stays the same: you counted it on 29 Dec.')
  expect((await potsNow()).everyday).toBe(100_000)
  await userEvent.click(screen.getByRole('button', { name: 'Undo' }))
  await screen.findByText('Removed')
  expect((await potsNow()).everyday).toBe(100_000)
  await userEvent.type(amount(), '5000')
  await add()
  await waitFor(async () => expect((await potsNow()).everyday).toBe(105_000))
  await status()
  expect(note()).toBeUndefined()
})

test('"Comes every month" adds it now and says when Home asks again; Undo takes back both', async () => {
  await open()
  await userEvent.type(amount(), '900000')
  await userEvent.click(chip('Salary'))
  await userEvent.type(screen.getByLabelText('Note'), 'Office')
  await userEvent.click(screen.getByLabelText('Comes every month'))
  expect(screen.getByText('Home asks when the next one is due. Nothing is added by itself.')).toBeInTheDocument()
  await add()
  expect(await status()).toHaveTextContent('Saved · Office · +900,000 IQD')
  expect(note()).toBe('The next one is expected on 30 Jan 2027.')
  const [made] = await listRecords('paydays')
  expect(made).toMatchObject({ name: 'Office', kind: 'Salary', amount: 900_000, every_months: 1, due_day: 30, next_due: '2027-01-30', active: true })
  expect(await db.income.toArray()).toEqual([expect.objectContaining({ payday_id: made.id, note: 'Office', kind: 'Salary' })])
  expect(screen.getByLabelText('Comes every month')).not.toBeChecked()
  expect(screen.queryByRole('region', { name: 'Expected income' })).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'Undo' }))
  await screen.findByText('Removed')
  expect([await listRecords('income'), await listRecords('paydays')]).toEqual([[], []])
})

test('a salary typed here while it is expected is taken to be it: Home no longer asks, and there is no second payday', async () => {
  const p = await payday()
  await open()
  expect(await screen.findByRole('region', { name: 'Expected income' })).toHaveTextContent('Office')
  await userEvent.type(amount(), '950000')
  expect(screen.getByLabelText('Comes every month')).toBeInTheDocument()
  await userEvent.click(chip('Salary'))
  expect(screen.getByLabelText("It's Office, expected in 2 days")).toBeChecked()
  expect(screen.queryByLabelText('Comes every month')).toBeNull()
  await add()
  expect(await status()).toHaveTextContent('Saved · Office · +950,000 IQD')
  expect(note()).toBe('The next one is expected on 1 Feb 2027.')
  expect(await db.income.toArray()).toEqual([expect.objectContaining({ payday_id: p.id, note: 'Office', kind: 'Salary', amount: 950_000 })])
  expect(await listRecords('paydays')).toEqual([expect.objectContaining({ id: p.id, amount: 950_000, next_due: '2027-02-01' })])
  await waitFor(() => expect(screen.queryByRole('region', { name: 'Expected income' })).toBeNull())
  await userEvent.click(screen.getByRole('button', { name: 'Undo' }))
  await screen.findByText('Removed')
  expect(await listRecords('paydays')).toEqual([expect.objectContaining({ amount: 900_000, next_due: '2027-01-01' })])
  expect(await screen.findByRole('region', { name: 'Expected income' })).toBeInTheDocument()
})

test('unticked, it is other money: Office is still expected', async () => {
  const p = await payday()
  await open()
  await userEvent.type(amount(), '5000')
  await userEvent.click(chip('Salary'))
  await userEvent.click(await screen.findByLabelText("It's Office, expected in 2 days"))
  expect(screen.getByLabelText('Comes every month')).not.toBeChecked()
  await add()
  expect(await status()).toHaveTextContent('Saved · Salary · +5,000 IQD')
  expect('payday_id' in (await db.income.toArray())[0]).toBe(false)
  expect(await db.paydays.get(p.id)).toEqual(p)
})

test('the days it was expected on are offered too', async () => {
  await payday({ next_due: '2026-10-05', due_day: 5 })
  await open()
  await userEvent.click(chip('Salary'))
  await screen.findByLabelText("It's Office, expected on 5 Dec")
  await userEvent.click(day())
  const days = within(await screen.findByRole('dialog', { name: 'Day' })).getAllByRole('button').map((b) => b.textContent)
  expect(days).toEqual(['', 'Today', 'Yesterday', 'Mon 28 Dec', 'Sat 5 Dec', 'Mon 5 Oct', 'Done'])
})

test('dollars wait for a rate, with the same words as before; then they come every month too', async () => {
  await open()
  await userEvent.click(screen.getByRole('radio', { name: 'USD' }))
  await userEvent.type(amount(), '1000')
  expect(screen.getByRole('alert')).toHaveTextContent(RATE_MESSAGE)
  expect(screen.getByRole('button', { name: 'Add' })).toBeDisabled()
  saveSettings({ usdToIqd: 1500 })
  await waitFor(() => expect(screen.getByRole('button', { name: 'Add' })).toBeEnabled())
  await userEvent.click(screen.getByLabelText('Comes every month'))
  await add()
  expect(await status()).toHaveTextContent('Saved · Money in · +$1,000.00')
  expect(await db.income.toArray()).toEqual([expect.objectContaining({ amount: 1000, currency: 'USD', fx_rate: 1500, amount_iqd: 1_500_000 })])
  expect(await listRecords('paydays')).toEqual([expect.objectContaining({ name: 'Money in', kind: '', amount: 1000, currency: 'USD' })])
})

test('two quick taps on Add save it once', async () => {
  await open()
  await userEvent.type(amount(), '5000')
  await userEvent.click(screen.getByLabelText('Comes every month'))
  const button = screen.getByRole('button', { name: 'Add' })
  fireEvent.click(button)
  fireEvent.click(button)
  await status()
  expect([await db.income.count(), await db.paydays.count()]).toEqual([1, 1])
})
