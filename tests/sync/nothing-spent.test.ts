import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { saveRecord } from '../../src/db/records'
import { loadSettings, saveSettings } from '../../src/settings'
import { pullAll, syncNow } from '../../src/sync/sync'
import { Google } from '../apps-script/google'

const BEFORE = 'tests/apps-script/before-categories' // a script whose pull takes nothing along
let google: Google
let asked: unknown[] // what came with each pull
/** Runs once, while the script is answering. */
let meanwhile: (() => void) | null

function startWith(scripts?: string) {
  google = new Google(scripts)
  asked = []
  meanwhile = null
  vi.stubGlobal('fetch', async (url: string, init: { body: string }) => {
    const { action, data } = JSON.parse(init.body)
    if (action === 'pull') asked.push(data)
    const reply = await google.fetch(url, init)
    meanwhile?.()
    meanwhile = null
    return reply
  })
}
const income = () => saveRecord('income', { date: '2026-12-26', amount: 1000, currency: 'IQD', fx_rate: 1, amount_iqd: 1000, note: 'Salary' })

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  saveSettings({ apiUrl: 'https://example.invalid/exec', token: 'secret' })
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-26T12:00:00+03:00'))
})
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

test('the day goes along with a pull, and the email counts from it', async () => {
  startWith()
  await income()
  await syncNow()
  expect(asked).toEqual([undefined]) // as before this was there
  saveSettings({ nothingUntil: '2026-12-29' })
  await syncNow()
  expect(asked).toEqual([undefined, { nothingUntil: '2026-12-29' }])
  expect(google.props.NOTHING_UNTIL).toBe('2026-12-29')
  google.props.LAST_BACKUP = '9999-01-01'
  for (const day of ['2026-12-29', '2026-12-31', '2027-01-01']) { google.now = new Date(`${day}T08:00:00+03:00`); google.dailyCheck() }
  expect(google.mail.map((m) => m.subject)).toEqual(['Nothing added since Tue 29 Dec 2026'])
})

test('said while a sync is waiting for its answer, it is sent in the same sync', async () => {
  startWith()
  await income()
  await syncNow()
  asked = []
  meanwhile = () => { saveSettings({ nothingUntil: '2026-12-30' }) }
  await pullAll()
  expect(asked).toEqual([undefined, { nothingUntil: '2026-12-30' }])
  expect(google.props.NOTHING_UNTIL).toBe('2026-12-30')
  expect(await db.income.count()).toBe(1)
})

test('a script from before ignores it, and everything syncs', async () => {
  startWith(BEFORE)
  saveSettings({ nothingUntil: '2026-12-26' })
  const salary = await income()
  await expect(syncNow()).resolves.toEqual({ pushed: 1, failed: 0, skipped: 0 })
  expect(asked).toEqual([{ nothingUntil: '2026-12-26' }])
  expect(google.log.filter((l) => l.includes('failed'))).toEqual([])
  expect(google.props.NOTHING_UNTIL).toBeUndefined()
  expect(await db.income.get(salary.id)).toMatchObject({ sync_status: 'synced', note: 'Salary' })
  expect(loadSettings().lastSyncAt).not.toBeNull()
})

test('a phone from before sends nothing, and a script that remembers a day keeps it', async () => {
  startWith()
  google.props.NOTHING_UNTIL = '2026-12-20'
  await income()
  await expect(syncNow()).resolves.toEqual({ pushed: 1, failed: 0, skipped: 0 })
  expect(asked).toEqual([undefined])
  expect(google.props.NOTHING_UNTIL).toBe('2026-12-20')
})
