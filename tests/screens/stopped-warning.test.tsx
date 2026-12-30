import 'fake-indexeddb/auto'
import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { saveRecord } from '../../src/db/records'
import { loadSettings, saveSettings } from '../../src/settings'
import type { SyncReason } from '../../src/sync/stopped'
import { trySync } from '../../src/sync/sync'
import { day, Internet, refused, URL_OF_SCRIPT } from '../sync/internet'
import { renderAt } from './helpers'

let net: Internet
beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  vi.useFakeTimers({ toFake: ['Date'] })
  day('2026-12-01')
  saveSettings({ apiUrl: URL_OF_SCRIPT, token: 'secret', sheetUrl: 'https://docs.google.com/spreadsheets/d/x' })
  net = new Internet()
  vi.stubGlobal('fetch', net.fetch)
  await saveRecord('income', { date: '2026-12-01', amount: 5000, currency: 'IQD', fx_rate: 1, amount_iqd: 5000, note: 'Gift' })
  await trySync() // works, and every test starts from here
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
const home = async () => {
  const shown = renderAt('/')
  await screen.findByRole('region', { name: 'Recent' })
  return shown
}
const NOT_SYNCED = /^Not synced since/
const line = (name: string | RegExp) => screen.findByRole('button', { name })
const none = () => expect(screen.queryByRole('button', { name: /synced|Syncing|monthly copy/ })).toBeNull()
const dialog = async (name = 'Syncing has stopped') => within(await screen.findByRole('dialog', { name }))
const tries = async (date: string) => { day(date); return act(trySync) }

test('syncing that fails is said from the second day on, and no longer once it works', async () => {
  await home()
  none()
  saveSettings({ token: 'old' })
  await tries('2026-12-02')
  none()
  await tries('2026-12-03')
  expect(await line('Not synced since 1 Dec')).toBeInTheDocument()
  saveSettings({ token: 'secret' })
  await tries('2026-12-03')
  none()
})

test('it stands below the entry box and above the warning about the Sheet, and can\'t be put away', async () => {
  saveSettings({ token: 'old', skippedRows: 1 })
  await tries('2026-12-04')
  await home()
  const warning = await line(NOT_SYNCED)
  expect(screen.getByLabelText('What did you buy?').compareDocumentPosition(warning) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(warning.compareDocumentPosition(await line(/couldn't be read/)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(screen.queryByRole('button', { name: /^Remind me/ })).toBeNull()
})

test('what failed yesterday isn\'t said before today\'s first try has ended', async () => {
  // As it is in storage when the app opens: the last try failed, and in this session none has ended yet.
  saveSettings({ syncFailing: { since: '2026-12-02', last: '2026-12-09', reason: 'token', said: 'Wrong or missing token.' } })
  day('2026-12-10')
  await home()
  none()
  const asked: Array<(answer: unknown) => void> = []
  net.instead = () => new Promise((resolve) => { asked.push(resolve) })
  const trying = trySync()
  await waitFor(() => expect(asked).toHaveLength(1))
  none()
  await act(async () => {
    asked[0]({ ok: true, status: 200, text: async () => JSON.stringify({ ok: false, code: 'AUTH', message: 'Wrong or missing token.' }) })
    await trying
  })
  expect(await line('Not synced since 1 Dec')).toBeInTheDocument()
})

test('weeks without a connection say nothing', async () => {
  await home()
  net.up = false
  await tries('2026-12-10')
  await tries('2026-12-30')
  none()
  expect(loadSettings().syncFailing).toBeUndefined()
})

test('it says since when, why and what to do, and Try again always says how it went', async () => {
  saveSettings({ token: 'old' })
  await tries('2026-12-02')
  await tries('2026-12-04')
  await home()
  await userEvent.click(await line(NOT_SYNCED))
  const sheet = await dialog()
  expect(sheet.getByText('Your Google script doesn\'t accept the app token.')).toBeInTheDocument()
  expect(sheet.getByText('Last synced Tue 1 Dec, failing since Wed 2 Dec.')).toBeInTheDocument()
  expect(sheet.getByText(/^Paste the token again in Settings/)).toBeInTheDocument()
  expect(sheet.getByText(/^Everything you entered is safe on this phone/)).toBeInTheDocument()

  await userEvent.click(sheet.getByRole('button', { name: 'Try again' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Tried just now. It still doesn\'t work.')

  net.up = false
  await userEvent.click(sheet.getByRole('button', { name: 'Try again' }))
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('There is no connection right now. Try again once there is.'))

  net.up = true
  saveSettings({ token: 'secret' })
  await userEvent.click(sheet.getByRole('button', { name: 'Try again' }))
  expect(await screen.findByText('Synced')).toBeInTheDocument()
  expect(screen.queryByRole('dialog')).toBeNull()
  none()
})

test('a script that never answered', async () => {
  localStorage.clear()
  saveSettings({ apiUrl: URL_OF_SCRIPT, token: 'secret' })
  net.instead = () => refused()
  await tries('2026-12-05')
  await home()
  none()
  await tries('2026-12-07')
  await userEvent.click(await line('Syncing doesn\'t work yet'))
  const sheet = await dialog()
  expect(sheet.getByText('There is a connection, but your Google script can\'t be reached.')).toBeInTheDocument()
  expect(sheet.getByText('Never synced, failing since Sat 5 Dec.')).toBeInTheDocument()
})

test('Open Settings goes to the connection when that is what is wrong', async () => {
  const scrolled = vi.fn()
  Element.prototype.scrollIntoView = function () { scrolled(this) }
  saveSettings({ token: 'old' })
  await tries('2026-12-04')
  await home()
  await userEvent.click(await line(NOT_SYNCED))
  await userEvent.click((await dialog()).getByRole('link', { name: 'Open Settings' }))
  const token = await screen.findByLabelText('App token')
  expect(scrolled).toHaveBeenCalledOnce()
  expect(scrolled.mock.calls[0][0]).toContainElement(token)
})

test.each<[SyncReason, string, string, string | null]>([
  ['token', 'Wrong or missing token.', 'Your Google script doesn\'t accept the app token.', null],
  ['address', '', 'There is a connection, but your Google script can\'t be reached.', 'Open the Apps Script URL'],
  ['slow', '', 'Google took more than 30 seconds to answer.', null],
  ['sending', '', 'The connection broke off while your entries were being sent.', null],
  ['left', '', 'The app was closed before syncing had finished.', null],
  ['script', 'Unknown action: pull', 'Your Google script is older than this app.', null],
  ['column', 'Column 3 of Items should be "store" but is "shop".', 'Column 3 of Items should be "store" but is "shop".', 'Open Sheet'],
  ['phone', 'Connection lost', 'This phone couldn\'t read or save its own data: Connection lost', null],
  ['other', 'Lock timeout', 'Your Google script says: Lock timeout', 'Open Sheet'],
])('the reason in words: %s', async (reason, said, why, look) => {
  saveSettings({ token: 'old' })
  await tries('2026-12-04')
  saveSettings({ syncFailing: { since: '2026-12-02', last: '2026-12-04', reason, said } })
  await home()
  await userEvent.click(await line(NOT_SYNCED))
  const sheet = await dialog()
  expect(sheet.getByText(why)).toBeInTheDocument()
  expect(sheet.getAllByRole('link').map((l) => l.textContent)).toEqual([...(look ? [look] : []), 'Open Settings'])
  // When the phone's own storage fails, nobody can promise that.
  expect(sheet.queryByText(/safe on this phone/) !== null).toBe(reason !== 'phone')
})

const makesCopy = (date: string) => { net.google.now = new Date(`${date}T08:00:00+03:00`); net.google.dailyCheck() }

test('monthly copies that stopped are said from the 41st day, with what to do', async () => {
  makesCopy('2026-12-01')
  await home()
  await tries('2027-01-10') // 40 days
  none()
  await tries('2027-01-11')
  await userEvent.click(await line('No monthly copy since 1 Dec 2026'))
  const sheet = await dialog('Monthly copy')
  expect(sheet.getByText('The newest copy of your Sheet is from Tue 1 Dec 2026.')).toBeInTheDocument()
  expect(sheet.getByText(/its daily email says why/)).toBeInTheDocument()
  expect(sheet.getByText(/puts the check back if it is gone/)).toHaveTextContent('choose setup and press Run')
  expect(sheet.getByRole('link', { name: 'Open the copies' })).toHaveAttribute('href', expect.stringContaining('https://drive.google.com/drive/folders/'))
  makesCopy('2027-01-12')
  await tries('2027-01-12')
  none()
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('and that there has never been one, on the 4th day', async () => {
  await home()
  await tries('2026-12-04')
  none()
  await tries('2026-12-05')
  await userEvent.click(await line('No monthly copy of the Sheet yet'))
  const sheet = await dialog('Monthly copy')
  expect(sheet.getByText('There is no copy of your Sheet in Drive yet.')).toBeInTheDocument()
  expect(sheet.queryByRole('link')).toBeNull()
})

test('an app that wasn\'t opened for months doesn\'t blame the copies before it has asked', async () => {
  makesCopy('2026-12-01')
  await tries('2026-12-02')
  day('2027-03-20')
  makesCopy('2027-03-01')
  await home()
  none()
  net.up = false
  await tries('2027-03-20')
  none()
  net.up = true
  await tries('2027-03-20')
  none()
})

test('with both problems only the one about syncing is said', async () => {
  makesCopy('2026-12-01')
  await tries('2027-01-20')
  await home()
  expect(await line('No monthly copy since 1 Dec 2026')).toBeInTheDocument()
  saveSettings({ token: 'old' })
  await tries('2027-01-22')
  expect(await line('Not synced since 20 Jan')).toBeInTheDocument()
  expect(screen.queryByText(/monthly copy/)).toBeNull()
})
