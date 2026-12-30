import 'fake-indexeddb/auto'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { clearEntry } from '../../src/screens/components/entry-draft'
import { renderAt } from './helpers'

vi.mock('../../src/sync/sync', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  pushPending: vi.fn(async () => ({ pushed: 0, failed: 0 })),
}))

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  act(() => clearEntry())
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-30T12:00:00')) // a Wednesday
})
afterEach(() => { vi.useRealTimers() })

const box = () => screen.findByLabelText('What did you buy?')
const day = () => screen.getByRole('button', { name: /^Day: / })
const choices = async () => {
  await userEvent.click(day())
  return within(await screen.findByRole('dialog', { name: 'Day' }))
}
const pick = async (name: string) => userEvent.click((await choices()).getByRole('button', { name }))
const pickDate = async (date: string) => fireEvent.change((await choices()).getByLabelText('Another day'), { target: { value: date } })
const done = () => userEvent.click(screen.getByRole('button', { name: 'Done' }))
const add = async () => {
  await userEvent.click(screen.getByRole('button', { name: 'Add' }))
  await screen.findByText('Saved')
  return (await db.receipts.toArray()).map((r) => r.date)
}

test('a day is chosen in two taps, and the next entry is for today again', async () => {
  renderAt('/')
  await userEvent.type(await box(), 'taxi 5000')
  expect(day()).toHaveTextContent('Today')
  await pick('Yesterday')
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(day()).toHaveAccessibleName('Day: Yesterday')
  await userEvent.type(await box(), ', milk 1000') // typing on keeps it
  expect(day()).toHaveTextContent('Yesterday')
  expect(await add()).toEqual(['2026-12-29'])
  await userEvent.type(await box(), 'bread 500')
  expect(day()).toHaveTextContent('Today')
})

test('the last three days are offered, and any day before, but none to come', async () => {
  renderAt('/')
  await userEvent.type(await box(), 'taxi 5000')
  const sheet = await choices()
  expect(sheet.getAllByRole('button').map((b) => b.textContent)).toEqual(['', 'Today', 'Yesterday', 'Mon 28 Dec', 'Done'])
  const field = sheet.getByLabelText('Another day')
  expect(field).toHaveValue('2026-12-30')
  fireEvent.change(field, { target: { value: '2026-12-31' } })
  expect(sheet.getByRole('alert')).toHaveTextContent('That day is still to come.')
  expect(sheet.getByRole('button', { name: 'Done' })).toBeDisabled()
  expect(day()).toHaveTextContent('Today')
  fireEvent.change(field, { target: { value: '0202-12-05' } }) // a year half typed
  expect(day()).toHaveTextContent('Today')
  fireEvent.change(field, { target: { value: '2025-12-31' } })
  await done()
  expect(day()).toHaveTextContent('Wed 31 Dec 2025')
  expect(await add()).toEqual(['2025-12-31'])
})

test('the day in the text is on the button, a choice wins over it, and another day typed after that wins again', async () => {
  renderAt('/')
  await userEvent.type(await box(), 'yesterday taxi 5000')
  expect(day()).toHaveTextContent('Yesterday')
  await pick('Today')
  expect(day()).toHaveTextContent('Today')
  await userEvent.type(await box(), ', milk 1000')
  expect(day()).toHaveTextContent('Today')
  await userEvent.clear(await box())

  await userEvent.type(await box(), 'taxi 5000')
  await pickDate('2026-12-20')
  await done()
  await userEvent.type(await box(), ' yesterday')
  expect(day()).toHaveTextContent('Yesterday')
  await userEvent.type(await box(), '{Backspace}'.repeat(' yesterday'.length))
  expect(day()).toHaveTextContent('Sun 20 Dec')
  expect(await add()).toEqual(['2026-12-20'])
})

test('the choice goes with the text: into the sheet, to Review and back, and back with Undo', async () => {
  renderAt('/')
  await userEvent.type(await box(), 'taxi 5000')
  await pick('Mon 28 Dec')
  await userEvent.click(screen.getByRole('button', { name: 'Add spending' }))
  const sheet = within(await screen.findByRole('dialog', { name: 'Add spending' }))
  expect(sheet.getByRole('button', { name: 'Day: Mon 28 Dec' })).toBeInTheDocument()
  // Escape in the list of days closes only that.
  await userEvent.click(sheet.getByRole('button', { name: 'Day: Mon 28 Dec' }))
  await userEvent.keyboard('{Escape}')
  expect(screen.queryByRole('dialog', { name: 'Day' })).toBeNull()
  await userEvent.click(sheet.getByRole('button', { name: 'Edit before saving' }))
  expect(await screen.findByLabelText('Date')).toHaveValue('2026-12-28')
  await userEvent.click(screen.getByRole('button', { name: 'Discard' }))
  await box()
  expect(day()).toHaveTextContent('Mon 28 Dec')
  expect(await add()).toEqual(['2026-12-28'])
  await userEvent.click(screen.getByRole('button', { name: 'Undo' }))
  await waitFor(() => expect(day()).toHaveTextContent('Mon 28 Dec'))
})

test('today stays today when midnight passes, and a chosen day stays that day', async () => {
  const midnight = () => act(async () => {
    vi.setSystemTime(new Date('2026-12-31T00:01:00'))
    document.dispatchEvent(new Event('visibilitychange'))
  })
  renderAt('/')
  await userEvent.type(await box(), 'taxi 5000')
  await pick('Yesterday')
  await pick('Today')
  await midnight()
  expect(day()).toHaveTextContent('Today')
  expect(await add()).toEqual(['2026-12-31'])
  vi.setSystemTime(new Date('2026-12-30T23:59:00'))
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
  await userEvent.type(await box(), 'milk 1000')
  await pick('Yesterday')
  await midnight()
  expect(day()).toHaveTextContent('Tue 29 Dec')
})
