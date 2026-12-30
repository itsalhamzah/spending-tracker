import 'fake-indexeddb/auto'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { saveRecord } from '../../src/db/records'
import { saveSettings } from '../../src/settings'
import { syncNow } from '../../src/sync/sync'
import { Google } from '../apps-script/google'
import { renderAt } from './helpers'

let google: Google
beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  saveSettings({ apiUrl: 'https://example.invalid/exec', token: 'secret', sheetUrl: 'https://docs.google.com/spreadsheets/d/x' })
  google = new Google()
  vi.stubGlobal('fetch', google.fetch)
  for (let n = 1; n <= 7; n++) await saveRecord('income', { date: '2026-12-01', amount: n * 1000, currency: 'IQD', fx_rate: 1, amount_iqd: n * 1000, note: `Gift ${n}` })
  await syncNow()
})
afterEach(() => { vi.unstubAllGlobals() })
const line = (name: RegExp) => screen.findByRole('button', { name })
const dialog = async () => within(await screen.findByRole('dialog', { name: 'Your Google Sheet' }))

test('nothing is said while all is well', async () => {
  renderAt('/')
  await screen.findByRole('region', { name: 'Recent' })
  expect(screen.queryByText(/in the Sheet|from the Sheet/)).toBeNull()
})

test('entries missing from the Sheet are asked about on Home, and put back', async () => {
  google.tab('Income').rows.length = 1
  await syncNow()
  renderAt('/')
  await userEvent.click(await line(/^7 entries are missing from the Sheet/))
  expect((await dialog()).getByText('7 entries on this phone are no longer in the Sheet. Did you delete them there?')).toBeInTheDocument()
  await userEvent.click((await dialog()).getByRole('button', { name: 'No, put them back in the Sheet' }))
  expect(await screen.findByText('Put back in the Sheet')).toBeInTheDocument()
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.queryByText(/missing from the Sheet/)).toBeNull()
  expect(google.tab('Income').rows).toHaveLength(8)
  expect(await db.income.count()).toBe(7)
})

test('or removed here too, and never more than the number he saw', async () => {
  google.tab('Income').rows.length = 2
  await syncNow()
  renderAt('/settings')
  await userEvent.click(await line(/^6 entries are missing/))
  google.tab('Income').rows.length = 1
  const remove = { name: 'Yes, remove them here too' }
  await userEvent.click((await dialog()).getByRole('button', remove))
  expect(await screen.findByRole('alert')).toHaveTextContent('More entries are missing by now')
  expect(await db.income.count()).toBe(7)
  await userEvent.click((await dialog()).getByRole('button', remove))
  await waitFor(async () => expect(await db.income.count()).toBe(0))
  expect(await screen.findByText('Removed here too')).toBeInTheDocument()
})

test('a row that can\'t be read is named, and his own copy repairs it', async () => {
  const [first] = await db.income.toArray()
  google.type('Income', first.id, 'date', 'yesterday')
  await syncNow()
  renderAt('/')
  await userEvent.click(await line(/^1 row in the Sheet couldn't be read/))
  expect((await dialog()).getByText(/^Income, row \d: check the date$/)).toBeInTheDocument()
  expect((await dialog()).getByText(/^This phone kept its own copy of 1 entry, so your balance is as it was/)).toBeInTheDocument()
  expect((await dialog()).getByRole('link', { name: 'Open Sheet' })).toHaveAttribute('href', 'https://docs.google.com/spreadsheets/d/x')
  await userEvent.click((await dialog()).getByRole('button', { name: 'Put my copy in the Sheet' }))
  await waitFor(() => expect(screen.queryByText(/couldn't be read/)).toBeNull())
  expect(google.row('Income', first.id)![1]).toBe('2026-12-01')
})

test('without a connection it says so and keeps the question', async () => {
  google.tab('Income').rows.length = 1
  await syncNow()
  renderAt('/')
  await userEvent.click(await line(/missing from the Sheet/))
  vi.stubGlobal('fetch', async () => { throw new TypeError('offline') })
  await userEvent.click((await dialog()).getByRole('button', { name: 'No, put them back in the Sheet' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('No connection')
  expect((await dialog()).getByRole('button', { name: 'No, put them back in the Sheet' })).toBeEnabled()
})
