import 'fake-indexeddb/auto'
import { File as NodeFile } from 'node:buffer'
import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { makeCopy } from '../../src/backup/backup'
import { db } from '../../src/db/db'
import { saveRecord } from '../../src/db/records'
import { loadSettings, saveSettings } from '../../src/settings'
import { pushPending } from '../../src/sync/sync'
import { renderAt } from './helpers'

vi.mock('../../src/sync/sync', async (original) => ({ ...(await original<object>()), pushPending: vi.fn(async () => ({ pushed: 0, failed: 0 })) }))

const share = vi.fn(async (_data: { files: File[] }) => {})
const refused = (name: string) => Object.assign(new Error(name), { name })
beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  share.mockReset()
  Object.assign(navigator, { share, canShare: () => true })
  await saveRecord('income', { date: '2026-12-01', amount: 5000, currency: 'IQD', fx_rate: 1, amount_iqd: 5000, note: 'Gift' })
})
afterEach(() => { Object.assign(navigator, { share: undefined, canShare: undefined }) })
const save = async () => userEvent.click(await screen.findByRole('button', { name: 'Save a copy' }))
const pick = async (file: File) => userEvent.upload(await screen.findByLabelText('Copy to add back from'), file)

test('Save a copy opens the phone\'s share sheet with the file', async () => {
  renderAt('/settings')
  await save()
  await waitFor(() => expect(share).toHaveBeenCalledOnce())
  const [file] = share.mock.calls[0][0].files
  expect(file.name).toMatch(/^Spending Tracker \d{4}-\d\d-\d\d\.json$/)
  expect(await file.text()).toContain('Gift')
})

test('closing the share sheet says nothing; a phone that wants another tap gets one', async () => {
  renderAt('/settings')
  share.mockRejectedValueOnce(refused('AbortError'))
  await save()
  await waitFor(() => expect(share).toHaveBeenCalledTimes(1))
  expect(screen.queryByRole('alert')).toBeNull()

  share.mockRejectedValueOnce(refused('NotAllowedError'))
  await save()
  expect(await screen.findByText('The copy is ready. Tap once more to save it.')).toBeInTheDocument()
  await save()
  await waitFor(() => expect(share).toHaveBeenCalledTimes(3))
  expect(share.mock.calls[2][0].files[0]).toBe(share.mock.calls[1][0].files[0])
  expect(screen.queryByText(/Tap once more/)).toBeNull()
})

test('without a share sheet the file is downloaded', async () => {
  Object.assign(navigator, { canShare: () => false })
  URL.createObjectURL = vi.fn(() => 'blob:copy')
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  renderAt('/settings')
  await save()
  await waitFor(() => expect(click).toHaveBeenCalledOnce())
  expect(click.mock.contexts[0]).toMatchObject({ href: 'blob:copy', download: expect.stringContaining('Spending Tracker') })
  click.mockRestore()
})

test('Settings says when the last copy was saved, and a closed share sheet doesn\'t count', async () => {
  renderAt('/settings')
  expect(await screen.findByText('Never saved')).toBeInTheDocument()
  share.mockRejectedValueOnce(refused('AbortError'))
  await save()
  await waitFor(() => expect(share).toHaveBeenCalledTimes(1))
  expect(screen.getByText('Never saved')).toBeInTheDocument()
  expect(loadSettings().copySavedOn).toBeUndefined()
  await save()
  expect(await screen.findByText('Last saved today')).toBeInTheDocument()
  act(() => { saveSettings({ copySavedOn: '2025-12-31' }) })
  expect(screen.getByText('Last saved Wed 31 Dec 2025')).toBeInTheDocument()
})

test('Add back from a copy asks with the number, adds them and sends them', async () => {
  const file = await makeCopy()
  renderAt('/settings')
  await pick(file)
  expect(await screen.findByText('Everything in this copy is already on this phone.')).toBeInTheDocument()
  await db.income.clear()
  await pick(file)
  const dialog = within(await screen.findByRole('dialog', { name: 'Add back from a copy' }))
  expect(dialog.getByText('Add 1 entry that is in this copy but not on this phone?')).toBeInTheDocument()
  expect(dialog.getByText(/^Made Today\. Entries you deleted since then come back too/)).toBeInTheDocument()
  expect(await db.income.count()).toBe(0)
  await userEvent.click(dialog.getByRole('button', { name: 'Add' }))
  expect(await screen.findByText('Added 1 entry.')).toBeInTheDocument()
  expect(await db.income.toArray()).toMatchObject([{ note: 'Gift', sync_status: 'pending' }])
  expect(pushPending).toHaveBeenCalled()
})

test('another file is refused in words', async () => {
  renderAt('/settings')
  await pick(new NodeFile(['hello'], 'x.json', { type: 'application/json' }) as unknown as File)
  expect(await screen.findByRole('alert')).toHaveTextContent('This file is not a copy made by this app.')
})

test('the newest monthly copy is shown once the Google script makes them', async () => {
  const { unmount } = renderAt('/settings')
  await screen.findByText('Last sync')
  expect(screen.queryByText('Monthly copy in Drive')).toBeNull()
  unmount()
  saveSettings({ lastBackup: null })
  const second = renderAt('/settings')
  expect(await screen.findByText('None yet')).toBeInTheDocument()
  second.unmount()
  saveSettings({ lastBackup: { date: '2025-12-01', url: 'https://drive.google.com/drive/folders/x' } })
  renderAt('/settings')
  expect(await screen.findByRole('link', { name: 'Mon 1 Dec 2025' })).toHaveAttribute('href', 'https://drive.google.com/drive/folders/x')
})
