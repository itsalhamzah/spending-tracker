import 'fake-indexeddb/auto'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { saveRecord } from '../../src/db/records'
import { loadSettings, saveSettings } from '../../src/settings'
import { renderAt } from './helpers'

vi.mock('../../src/sync/sync', async (original) => ({ ...(await original<object>()), pushPending: vi.fn(async () => ({ pushed: 0, failed: 0 })) }))

/** That day, with nothing to say for the reminders that come before the count: Home shows one at a time. */
const day = (date: string) => {
  vi.setSystemTime(new Date(`${date}T12:00:00+03:00`))
  saveSettings({ nothingUntil: date, copySavedOn: date })
}
beforeAll(async () => { await import('../../src/screens/InsightsScreen') })
beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  vi.useFakeTimers({ toFake: ['Date'] })
  day('2026-12-01')
  await saveRecord('income', { date: '2026-12-01', amount: 500_000, currency: 'IQD', fx_rate: 1, amount_iqd: 500_000, note: '' })
})
afterEach(() => { vi.useRealTimers() })
const reminder = () => screen.findByRole('button', { name: /^Count your cash/ })
const noReminder = async () => {
  await screen.findByLabelText('Safe to spend amount')
  await waitFor(() => expect(screen.queryByRole('button', { name: /^Count your cash/ })).toBeNull())
}

test('after a month Home asks to count; the difference is Unexplained in Insights', async () => {
  day('2026-12-30')
  const first = renderAt('/')
  await noReminder()
  first.unmount()
  day('2026-12-31')
  const home = renderAt('/')
  await userEvent.click(await reminder())
  const dialog = within(await screen.findByRole('dialog', { name: 'Update everyday money' }))
  await userEvent.clear(dialog.getByLabelText(/Actual amount/))
  await userEvent.type(dialog.getByLabelText(/Actual amount/), '455,000')
  await userEvent.click(dialog.getByRole('button', { name: 'Save' }))
  await noReminder()
  home.unmount()

  renderAt('/insights')
  const line = await screen.findByRole('link', { name: /^Unexplained/ })
  expect(line).toHaveTextContent('UnexplainedGone, but not written down-45,000 IQD')
  expect(line).toHaveAttribute('href', '/history?kind=moves&month=2026-12')
})

test('when it matches the count is kept as an entry of 0, and it asks again a month later', async () => {
  day('2026-12-31')
  const home = renderAt('/')
  await userEvent.click(await reminder())
  await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Save' }))
  expect(await screen.findByText('It matches')).toBeInTheDocument()
  await noReminder()
  expect(await db.moves.toArray()).toMatchObject([{ type: 'update', savings_id: null, amount: 0, amount_iqd: 0, date: '2026-12-31' }])
  expect(loadSettings().countedOn).toBe('2026-12-31')
  home.unmount()
  day('2027-01-30')
  renderAt('/')
  expect(await reminder()).toHaveTextContent('Count your cash · last 30 days ago')
})

test('it can wait a week', async () => {
  day('2026-12-31')
  const home = renderAt('/')
  await reminder()
  await userEvent.click(screen.getByRole('button', { name: 'Remind me in a week' }))
  await noReminder()
  home.unmount()
  day('2027-01-07')
  renderAt('/')
  expect(await reminder()).toBeInTheDocument()
})

test('a month without a correction has no such line', async () => {
  renderAt('/insights')
  expect(await screen.findByText('Nothing spent in Dec 2026.')).toBeInTheDocument()
  expect(screen.queryByText('Unexplained')).toBeNull()
})
