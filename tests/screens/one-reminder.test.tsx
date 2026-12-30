import 'fake-indexeddb/auto'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { saveRecord } from '../../src/db/records'
import { saveSettings } from '../../src/settings'
import { renderAt } from './helpers'

vi.mock('../../src/sync/sync', async (original) => ({
  ...(await original<object>()),
  pushPending: vi.fn(async () => ({ pushed: 0, failed: 0 })), syncNow: vi.fn(async () => { throw new Error('No connection') }),
}))

const REMINDERS = /Nothing added since|Save a copy outside Google|Count your cash/g
const shown = () => document.body.textContent?.match(REMINDERS) ?? []
// Everything Home has shown, also for a moment.
let seen: string[] = []
const watcher = new MutationObserver(() => { for (const r of document.body.textContent?.match(REMINDERS) ?? []) if (!seen.includes(r)) seen.push(r) })

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-01T12:00:00'))
  await saveRecord('income', { date: '2026-11-01', amount: 500_000, currency: 'IQD', fx_rate: 1, amount_iqd: 500_000, note: '' })
  vi.setSystemTime(new Date('2026-12-30T12:00:00')) // all three are due
  seen = []
  watcher.observe(document.body, { childList: true, subtree: true, characterData: true })
})
afterEach(() => {
  watcher.disconnect()
  vi.useRealTimers()
})

test('three are due, and Home shows them one after the other', async () => {
  renderAt('/')
  await userEvent.type(await screen.findByLabelText('What did you buy?'), 'taxi 5000')
  await waitFor(() => expect(shown()).toEqual(['Nothing added since']))
  await userEvent.click(screen.getByRole('button', { name: 'Add' }))
  await waitFor(() => expect(shown()).toEqual(['Save a copy outside Google']))
  await userEvent.click(screen.getByRole('button', { name: 'Remind me in a month' }))
  await waitFor(() => expect(shown()).toEqual(['Count your cash']))
  await userEvent.click(screen.getByRole('button', { name: 'Remind me in a week' }))
  await waitFor(() => expect(shown()).toEqual([]))
})

test('one that has to wait for its turn never flashes up', async () => {
  const first = renderAt('/')
  await waitFor(() => expect(shown()).toEqual(['Nothing added since']))
  await new Promise((done) => setTimeout(done, 100))
  expect(seen).toEqual(['Nothing added since'])
  first.unmount()
  saveSettings({ nothingUntil: '2026-12-30' })
  seen = []
  renderAt('/')
  await waitFor(() => expect(shown()).toEqual(['Save a copy outside Google']))
  await new Promise((done) => setTimeout(done, 100))
  expect(seen).toEqual(['Save a copy outside Google'])
})

test('before any money was entered it doesn\'t ask to count it', async () => {
  await db.income.clear()
  vi.setSystemTime(new Date('2026-11-01T12:00:00'))
  const place = await saveRecord('savings', { name: 'Box', currency: 'IQD', goal: null, archived: false })
  await saveRecord('moves', { date: '2026-11-01', type: 'update', savings_id: place.id, amount: 1000, currency: 'IQD', fx_rate: 1, amount_iqd: 1000, note: '' })
  vi.setSystemTime(new Date('2026-12-30T12:00:00'))
  saveSettings({ nothingUntil: '2026-12-30', copySavedOn: '2026-12-30' })
  renderAt('/')
  await screen.findByRole('region', { name: 'Recent' })
  await new Promise((done) => setTimeout(done, 100))
  expect(seen).toEqual([])
})
