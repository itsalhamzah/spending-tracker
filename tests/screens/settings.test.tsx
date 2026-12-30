import 'fake-indexeddb/auto'
import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { ApiError, callApi } from '../../src/api/client'
import { db } from '../../src/db/db'
import { saveRecord } from '../../src/db/records'
import { loadSettings, saveSettings } from '../../src/settings'
import { pullAll, syncNow } from '../../src/sync/sync'
import { renderAt } from './helpers'

vi.mock('../../src/api/client', async (importOriginal) => ({ ...(await importOriginal<object>()), callApi: vi.fn() }))
vi.mock('../../src/sync/sync', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  syncNow: vi.fn(),
  pullAll: vi.fn(),
  pushPending: vi.fn(async () => ({ pushed: 0, failed: 0 })),
}))

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  vi.clearAllMocks()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function connect() {
  await userEvent.type(await screen.findByLabelText('Apps Script URL'), 'https://script.google.com/macros/s/abc/exec')
  await userEvent.type(screen.getByLabelText('App token'), 'secret-token')
  await userEvent.tab()
}

test('Test connection saves the sheet link', async () => {
  vi.mocked(callApi).mockResolvedValueOnce({ sheetId: 'abc', sheetUrl: 'https://docs.google.com/spreadsheets/d/abc', folderUrl: 'https://drive/f' })
  renderAt('/settings')
  await connect()
  expect(loadSettings()).toMatchObject({ apiUrl: 'https://script.google.com/macros/s/abc/exec', token: 'secret-token' })
  await userEvent.click(screen.getByRole('button', { name: 'Test connection' }))
  expect(await screen.findByText('Connected')).toBeInTheDocument()
  expect(callApi).toHaveBeenCalledWith('ping')
  expect(screen.getByRole('link', { name: 'Download as Excel' }))
    .toHaveAttribute('href', 'https://docs.google.com/spreadsheets/d/abc/export?format=xlsx')
  expect(screen.getByRole('link', { name: 'Open Sheet' })).toHaveAttribute('href', 'https://docs.google.com/spreadsheets/d/abc')
  expect(loadSettings()).toMatchObject({ sheetId: 'abc', sheetUrl: 'https://docs.google.com/spreadsheets/d/abc' })
})

test('Test connection explains a failure', async () => {
  vi.mocked(callApi).mockRejectedValueOnce(new ApiError('AUTH', 'Wrong or missing token.'))
  renderAt('/settings')
  await connect()
  await userEvent.click(screen.getByRole('button', { name: 'Test connection' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Wrong or missing token.')
  expect(screen.queryByRole('link', { name: 'Download as Excel' })).toBeNull()
})

test('USD rate accepts "1,310"', async () => {
  renderAt('/settings')
  const rate = await screen.findByLabelText('USD → IQD rate')
  await userEvent.type(rate, '1,310')
  await userEvent.tab()
  expect(loadSettings().usdToIqd).toBe(1310)
  expect(rate).toHaveValue('1,310')
})

test('a rate that looks wrong is not saved', async () => {
  saveSettings({ usdToIqd: 1310 })
  renderAt('/settings')
  const rate = await screen.findByLabelText('USD → IQD rate')
  await userEvent.clear(rate)
  await userEvent.type(rate, '1.31')
  await userEvent.tab()
  expect(await screen.findByRole('alert')).toHaveTextContent('IQD for 1 USD')
  expect(loadSettings().usdToIqd).toBe(1310)
})

test('defaults for new entries are saved', async () => {
  renderAt('/settings')
  await userEvent.selectOptions(await screen.findByLabelText('Default currency'), 'USD')
  await userEvent.selectOptions(screen.getByLabelText('Default payment'), 'zaincash')
  expect(loadSettings()).toMatchObject({ defaultCurrency: 'USD', defaultPayment: 'zaincash' })
})

test('shows skipped rows', async () => {
  saveSettings({ skippedRows: 3 })
  renderAt('/settings')
  expect(await screen.findByText("3 rows in the Sheet couldn't be read")).toBeInTheDocument()
})

test('Sync now shows the outcome, the last sync time and what is waiting', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-30T14:05:00'))
  saveSettings({ apiUrl: 'https://x/exec', token: 't' })
  vi.mocked(syncNow).mockImplementationOnce(async () => {
    saveSettings({ lastSyncAt: new Date().toISOString() })
    return { pushed: 2, failed: 0, skipped: 0 }
  })
  renderAt('/settings')
  expect(await screen.findByText('Never')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Sync now' }))
  expect(await screen.findByText('Today 14:05')).toBeInTheDocument()
  expect(screen.getByRole('status')).toHaveTextContent('Synced 2 entries.')
  expect(screen.getByText('Nothing waiting')).toBeInTheDocument()
})

test('a failed sync says why', async () => {
  vi.stubGlobal('fetch', async () => { throw new TypeError('Load failed') })
  vi.mocked(syncNow).mockRejectedValueOnce(new ApiError('NETWORK', 'No connection. It will be tried again.'))
  renderAt('/settings')
  await userEvent.click(await screen.findByRole('button', { name: 'Sync now' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('No connection. It will be tried again.')
})

test('with a connection it isn\'t blamed: the script is out of reach', async () => {
  const none = new ApiError('NETWORK', 'No connection. It will be tried again.')
  const asked = vi.fn(async (_url: string, _init: RequestInit) => ({}))
  vi.stubGlobal('fetch', asked)
  vi.mocked(syncNow).mockRejectedValueOnce(none)
  vi.mocked(callApi).mockRejectedValueOnce(none)
  saveSettings({ apiUrl: 'https://example.invalid/exec', token: 'secret' })
  renderAt('/settings')
  for (const name of ['Sync now', 'Test connection']) {
    await userEvent.click(await screen.findByRole('button', { name }))
    expect(await screen.findByText(/^There is a connection, but your Google script can't be reached/)).toBeInTheDocument()
    vi.mocked(syncNow).mockResolvedValueOnce({ pushed: 0, failed: 0, skipped: 0 })
    await userEvent.click(screen.getByRole('button', { name: 'Sync now' }))
    await screen.findByText('Up to date.')
  }
  // Only whether something answers: the token stays here.
  expect(JSON.stringify(asked.mock.calls)).not.toContain('secret')
})

test('Restore from Sheet asks first, then pulls', async () => {
  vi.mocked(pullAll).mockResolvedValueOnce({ skipped: 0 })
  renderAt('/settings')
  await userEvent.click(await screen.findByRole('button', { name: 'Restore from Sheet' }))
  const dialog = screen.getByRole('dialog')
  expect(dialog).toHaveTextContent("Entries waiting to sync are kept")
  await userEvent.click(within(dialog).getByRole('button', { name: 'Restore' }))
  await waitFor(() => expect(pullAll).toHaveBeenCalled())
  expect(await screen.findByRole('status')).toHaveTextContent('Restored from the Sheet.')
})

test('says when the Google script is too old for debts, and Money points there', async () => {
  saveSettings({ scriptOutdated: true })
  renderAt('/money')
  const link = await screen.findByRole('link', { name: /^Settings/ })
  expect(link).toHaveTextContent('Your Google script needs an update')
  await userEvent.click(link)
  expect(await screen.findByText('Your Google script needs an update before debts reach the Sheet. Everything else is synced.')).toBeInTheDocument()
})

test('says when payments with a custom schedule wait for a newer Google script', async () => {
  const filter = { name: 'Filter', category: 'Bills', amount: 30000, varies: false, currency: 'IQD', due_day: 5, next_due: '2026-12-05', pay_from: 'everyday', active: true } as const
  await saveRecord('recurring', { ...filter, every_months: 1 })
  saveSettings({ paymentDetails: false })
  renderAt('/settings')
  expect(await screen.findByText('1 entry')).toBeInTheDocument()
  expect(screen.queryByText(/needs an update/)).toBeNull()
  await saveRecord('recurring', { ...filter, every_months: 2 })
  expect(await screen.findByText('Your Google script needs an update before payments with a custom schedule reach the Sheet. Everything else is synced.')).toBeInTheDocument()
  act(() => { saveSettings({ scriptOutdated: true }) })
  expect(await screen.findByText(/before debts and payments with a custom schedule reach/)).toBeInTheDocument()
  act(() => { saveSettings({ scriptOutdated: false, paymentDetails: true }) })
  await waitFor(() => expect(screen.queryByText(/needs an update/)).toBeNull())
  await saveRecord('recurring', { ...filter, every_months: 1, note: 'Housing' })
  act(() => { saveSettings({ scriptOutdated: true, paymentDetails: false }) })
  expect(await screen.findByText(/before debts, payments with a custom schedule and notes on payments reach/)).toBeInTheDocument()
})
