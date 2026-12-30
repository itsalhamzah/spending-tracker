import 'fake-indexeddb/auto'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { saveRecord } from '../../src/db/records'
import { loadSettings, saveSettings } from '../../src/settings'
import { renderAt } from './helpers'

const share = vi.fn(async (_data: { files: File[] }) => {})
const fails = (name: string) => Object.assign(new Error(name), { name })
beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-30T12:00:00'))
  share.mockReset()
  Object.assign(navigator, { share, canShare: () => true })
  await saveRecord('income', { date: '2026-11-30', amount: 5000, currency: 'IQD', fx_rate: 1, amount_iqd: 5000, note: 'Gift' })
})
afterEach(() => {
  vi.useRealTimers()
  Object.assign(navigator, { share: undefined, canShare: undefined })
})
const home = async () => {
  const shown = renderAt('/')
  await screen.findByRole('region', { name: 'Recent' })
  return shown
}
const reminder = () => screen.findByRole('button', { name: /^Save a copy outside Google/ })
const gone = () => expect(screen.queryByText(/Save a copy outside Google/)).toBeNull()

test('one tap makes the copy and hands it over; then the reminder is gone', async () => {
  await home()
  expect(await reminder()).toHaveTextContent(/^Save a copy outside Google$/)
  await userEvent.click(await reminder())
  expect(await screen.findByText('Copy saved')).toBeInTheDocument()
  expect(share).toHaveBeenCalledOnce()
  expect(await share.mock.calls[0][0].files[0].text()).toContain('Gift')
  expect(loadSettings().copySavedOn).toBe('2026-12-30')
  await waitFor(gone)
})

test('it comes back three months after the last one, and says how long that is', async () => {
  const shows = async (copySavedOn: string, words: string | null) => {
    saveSettings({ copySavedOn })
    const { unmount } = await home()
    if (words) expect(await reminder()).toHaveTextContent(words)
    else gone()
    unmount()
  }
  await shows('2026-10-02', null)
  await shows('2026-10-01', 'Save a copy outside Google · last 3 months ago')
  await shows('2026-01-01', 'last 12 months ago')
  await shows('2025-12-30', 'last 1 year ago')
  await shows('2024-01-01', 'last 2 years ago')
})

test('closing the share sheet saves nothing: the reminder stays', async () => {
  share.mockRejectedValueOnce(fails('AbortError'))
  await home()
  await userEvent.click(await reminder())
  await waitFor(() => expect(share).toHaveBeenCalledOnce())
  await waitFor(async () => expect(await reminder()).toBeEnabled())
  expect(loadSettings().copySavedOn).toBeUndefined()
  expect(screen.queryByRole('status')).toBeNull() // no message of any kind
})

test('a phone that wants a fresh tap gets one, with the same file', async () => {
  share.mockRejectedValueOnce(fails('NotAllowedError'))
  await home()
  await userEvent.click(await reminder())
  await userEvent.click(await screen.findByRole('button', { name: 'The copy is ready. Tap once more to save it.' }))
  expect(await screen.findByText('Copy saved')).toBeInTheDocument()
  expect(share.mock.calls[1][0].files[0]).toBe(share.mock.calls[0][0].files[0])
})

test('a failure is said, and nothing counts as saved', async () => {
  share.mockRejectedValueOnce(new Error('Disk full'))
  await home()
  await userEvent.click(await reminder())
  expect(await screen.findByText('Disk full')).toBeInTheDocument()
  expect(loadSettings().copySavedOn).toBeUndefined()
  expect(await reminder()).toBeEnabled()
})

test('the X puts it off for 30 days', async () => {
  const { unmount } = await home()
  await reminder()
  await userEvent.click(screen.getByRole('button', { name: 'Remind me in a month' }))
  gone()
  expect(loadSettings().copyLater).toBe('2027-01-29')
  unmount()
  vi.setSystemTime(new Date('2027-01-28T12:00:00'))
  const second = await home()
  gone()
  second.unmount()
  vi.setSystemTime(new Date('2027-01-29T12:00:00'))
  saveSettings({ nothingUntil: '2027-01-29' }) // days without an entry would come first
  await home()
  expect(await reminder()).toBeInTheDocument()
})

test('a new app isn\'t asked for one', async () => {
  await db.income.clear()
  await saveRecord('income', { date: '2026-12-01', amount: 5000, currency: 'IQD', fx_rate: 1, amount_iqd: 5000, note: 'Gift' })
  await home()
  gone()
})
