import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { saveRecord } from '../../src/db/records'
import { loadSettings, saveSettings } from '../../src/settings'
import { copyStopped, lastTryFailed, type SyncFailing, type SyncReason, syncStopped } from '../../src/sync/stopped'
import { installSyncTriggers, pullAll, syncNow, trySync } from '../../src/sync/sync'
import { day, Internet, refused, URL_OF_SCRIPT } from './internet'

let net: Internet
beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  vi.useFakeTimers({ toFake: ['Date'] })
  day('2026-12-01')
  saveSettings({ apiUrl: URL_OF_SCRIPT, token: 'secret' })
  net = new Internet()
  vi.stubGlobal('fetch', net.fetch)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})
const failing = () => loadSettings().syncFailing
const gift = () => saveRecord('income', { date: '2026-12-01', amount: 5000, currency: 'IQD', fx_rate: 1, amount_iqd: 5000, note: 'Gift' })
const says = (code: string, message: string) => () => ({ ok: false, code, message })
/** Every wait of ten seconds or more is over at once: only the limits on requests are that long. */
const hurry = () => {
  const wait = globalThis.setTimeout
  vi.spyOn(globalThis, 'setTimeout').mockImplementation(((job: () => void, ms = 0) => wait(job, ms >= 10_000 ? 5 : ms)) as typeof setTimeout)
}
const visibility = (value: string) => {
  Object.defineProperty(document, 'visibilityState', { value, configurable: true })
  document.dispatchEvent(new Event('visibilitychange'))
}

describe('what is kept about a failing sync', () => {
  test('the first day and the newest, until one works', async () => {
    expect(await trySync()).toBe('worked')
    expect(failing()).toBeUndefined()
    day('2026-12-03')
    saveSettings({ token: 'old' })
    await expect(syncNow()).rejects.toMatchObject({ code: 'AUTH' })
    await vi.waitFor(() => expect(failing()).toEqual({ since: '2026-12-03', last: '2026-12-03', reason: 'token', said: 'Wrong or missing token.' }))
    day('2026-12-08')
    expect(await trySync()).toBe('failed')
    expect(failing()).toMatchObject({ since: '2026-12-03', last: '2026-12-08' })
    expect(lastTryFailed()).toBe(true)
    saveSettings({ token: 'secret' })
    expect(await trySync()).toBe('worked')
    expect(failing()).toBeUndefined()
    expect(lastTryFailed()).toBe(false)
  })

  test('the same failure on the same day isn\'t saved twice, because every save refreshes the screens', async () => {
    saveSettings({ token: 'old' })
    await trySync()
    const before = loadSettings()
    await trySync()
    expect(loadSettings()).toBe(before)
  })

  test('a clock that was wrong doesn\'t keep the first day in the future', async () => {
    saveSettings({ token: 'old', syncFailing: { since: '2031-01-01', last: '2031-01-01', reason: 'token', said: '' } })
    await trySync()
    expect(failing()).toMatchObject({ since: '2026-12-01', last: '2026-12-01' })
  })

  test('without a URL and a token nothing fails', async () => {
    saveSettings({ apiUrl: '', token: '' })
    expect(await trySync()).toBe('waits')
    expect(failing()).toBeUndefined()
  })

  test('a script that is only too old for debts isn\'t a failure: the rest is synced', async () => {
    await saveRecord('debts', { date: '2026-12-01', person: 'Ali', type: 'lent', amount: 5000, currency: 'IQD', fx_rate: 1, amount_iqd: 5000, due: null, paid_from: null, note: '' } as never)
    net.instead = (action) => (action === 'saveRecords' ? { ok: false, code: 'BAD_REQUEST', message: 'tab must be one of Income, Savings, Moves, Recurring.' } : null)
    expect(await trySync()).toBe('worked')
    expect(loadSettings()).toMatchObject({ scriptOutdated: true, lastSyncAt: expect.any(String) })
    expect(failing()).toBeUndefined()
  })
})

describe('being offline is never a failure', () => {
  test('when the phone says so', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    net.up = false
    expect(await trySync()).toBe('waits')
    expect(net.probes).toEqual([])
    expect(failing()).toBeUndefined()
  })

  test('nor when the phone thinks it is online but nothing gets through', async () => {
    net.up = false
    expect(await trySync()).toBe('waits')
    expect(net.probes).toEqual([`HEAD ${import.meta.env.BASE_URL} cors`, `GET ${URL_OF_SCRIPT} no-cors`])
    expect(failing()).toBeUndefined()
  })

  test('nor when everything hangs', async () => {
    hurry()
    vi.stubGlobal('fetch', (_url: string, init: RequestInit) => new Promise((_, reject) => { init.signal!.addEventListener('abort', () => reject(new Error('Aborted'))) }))
    expect(await trySync()).toBe('waits')
    expect(failing()).toBeUndefined()
  })

  test('it leaves a real failure from before as it was, and the line away', async () => {
    saveSettings({ token: 'old' })
    await trySync()
    const before = failing()
    day('2026-12-05')
    net.up = false
    expect(await trySync()).toBe('waits')
    expect(failing()).toEqual(before)
    expect(lastTryFailed()).toBe(false)
  })
})

describe('why', () => {
  const fails = async (instead: Internet['instead']) => {
    net.instead = instead
    expect(await trySync()).toBe('failed')
    return failing()!
  }

  test.each<[string, SyncReason, Internet['instead']]>([
    ['a page the browser may not read, in the place of a web app that is gone', 'address', () => refused()],
    ['a sign-in page', 'address', () => '<!doctype html><title>Sign in</title>'],
    ['a script from before an action', 'script', says('BAD_REQUEST', 'Unknown action: pull')],
    ['a script from before a tab', 'script', says('BAD_REQUEST', 'tab must be one of Income, Savings.')],
    ['a column that was moved', 'column', says('SERVER', 'Column 3 of Items should be "store" but is "shop". Move your own columns to the right of the app\'s columns.')],
    ['anything else the script says', 'other', says('SERVER', 'Lock timeout')],
  ])('%s', async (_, reason, instead) => {
    expect((await fails(instead)).reason).toBe(reason)
  })

  test('the real script about a column that was renamed', async () => {
    await trySync()
    net.google.tab('Items').rows[0][3] = 'shop'
    expect(await fails(null)).toMatchObject({ reason: 'column', said: expect.stringMatching(/^Column 4 of Items should be ".+" but is "shop"/) })
  })

  test('a download that takes too long', async () => {
    hurry()
    expect(await fails(() => 'never')).toMatchObject({ reason: 'slow' })
  })

  test('the phone\'s own storage', async () => {
    vi.spyOn(db.receipts, 'where').mockImplementation(() => { throw new Error('Connection to Indexed Database server lost') })
    expect(await fails(null)).toMatchObject({ reason: 'phone', said: 'Connection to Indexed Database server lost' })
  })

  test('entries that are refused while the download works', async () => {
    await gift()
    expect(await fails((action) => (action === 'saveRecords' ? says('SERVER', 'The storage quota has been exceeded.')() : null))).toMatchObject({ reason: 'other', said: 'The storage quota has been exceeded.' })
    expect(loadSettings().lastSyncAt).toBeNull()
  })

  test('entries that don\'t get through while the download works, without asking whether there is a connection', async () => {
    await gift()
    expect(await fails((action) => (action === 'saveRecords' ? refused() : null))).toMatchObject({ reason: 'sending' })
    expect(net.probes).toEqual([])
  })

  test('leaving the app breaks a sync off; what is known to be wrong stays the reason', async () => {
    const stop = installSyncTriggers()
    const leave = () => { visibility('hidden'); return refused() }
    try {
      expect((await fails(leave)).reason).toBe('left')
      visibility('visible')
      net.instead = null
      saveSettings({ token: 'old' })
      await vi.waitFor(() => expect(failing()).toMatchObject({ reason: 'token' }))
      expect((await fails(leave)).reason).toBe('token')
    } finally {
      stop()
      visibility('visible')
    }
  })

  test('a newer try has the last word over one that is still being looked into', async () => {
    let answer = () => {}
    const waiting = new Promise<object>((resolve) => { answer = () => resolve({}) })
    vi.stubGlobal('fetch', (url: string, init: RequestInit) => (init.method === 'POST' ? net.fetch(url, init) : waiting))
    net.instead = () => refused()
    await syncNow().catch(() => {})
    net.instead = null
    expect(await trySync()).toBe('worked')
    answer()
    await new Promise((r) => setTimeout(r, 20))
    expect(failing()).toBeUndefined()
    expect(lastTryFailed()).toBe(false)
  })
})

const set = { apiUrl: URL_OF_SCRIPT, token: 'secret' }
const noon = (date: string) => new Date(`${date}T12:00:00`).toISOString()

describe('when syncing has stopped', () => {
  const fail = (since: string, last: string, reason: SyncReason = 'token'): SyncFailing => ({ since, last, reason, said: '' })

  test('from the second day after the last sync that worked', () => {
    const at = (last: string) => syncStopped({ ...set, lastSyncAt: noon('2026-12-10'), syncFailing: fail('2026-12-10', last) })
    expect(at('2026-12-10')).toBeNull()
    expect(at('2026-12-11')).toBeNull()
    expect(at('2026-12-12')).toMatchObject({ worked: '2026-12-10', since: '2026-12-10' })
    expect(syncStopped({ ...set, lastSyncAt: noon('2026-12-10'), syncFailing: fail('2026-12-12', '2026-12-12') })).toMatchObject({ worked: '2026-12-10' })
  })

  test('when it never worked, from the second day after the first failure', () => {
    const at = (last: string) => syncStopped({ ...set, lastSyncAt: null, syncFailing: fail('2026-12-10', last) })
    expect(at('2026-12-11')).toBeNull()
    expect(at('2026-12-12')).toMatchObject({ worked: null })
  })

  test('not while it works, and not without a URL and a token', () => {
    const long = { lastSyncAt: noon('2026-10-01'), syncFailing: fail('2026-10-02', '2026-12-12') }
    expect(syncStopped({ ...set, ...long })).not.toBeNull()
    expect(syncStopped({ ...set, ...long, syncFailing: undefined })).toBeNull()
    expect(syncStopped({ ...set, ...long, apiUrl: '' })).toBeNull()
    expect(syncStopped({ ...set, ...long, token: '' })).toBeNull()
  })

  test('what may be chance counts from its own first day', () => {
    for (const reason of ['sending', 'left'] as const) {
      expect(syncStopped({ ...set, lastSyncAt: noon('2026-12-01'), syncFailing: fail('2026-12-10', '2026-12-11', reason) })).toBeNull()
      expect(syncStopped({ ...set, lastSyncAt: noon('2026-12-01'), syncFailing: fail('2026-12-10', '2026-12-12', reason) })).toMatchObject({ worked: '2026-12-01' })
    }
  })

  test('a last sync in the future, from a clock that was wrong, hides nothing', () => {
    expect(syncStopped({ ...set, lastSyncAt: noon('2031-01-01'), syncFailing: fail('2026-12-10', '2026-12-12') })).not.toBeNull()
  })
})

describe('when the monthly copies have stopped', () => {
  const backup = { date: '2026-11-01', url: 'https://drive.google.com/drive/folders/x' }

  test('from the 41st day after the newest', () => {
    const at = (date: string) => copyStopped({ ...set, lastSyncAt: noon(date), lastBackup: backup })
    expect(at('2026-12-11')).toBeNull() // 40 days
    expect(at('2026-12-12')).toEqual({ newest: backup })
  })

  test('without any, from the 4th day after the script first said so', () => {
    const at = (date: string) => copyStopped({ ...set, lastSyncAt: noon(date), lastBackup: null, noCopySince: '2026-12-10' })
    expect(at('2026-12-13')).toBeNull()
    expect(at('2026-12-14')).toEqual({ newest: null })
    expect(copyStopped({ ...set, lastSyncAt: noon('2026-12-14'), lastBackup: null })).toBeNull()
  })

  test('never for a script from before them, before the first sync, or while syncing fails', () => {
    const old = { ...set, lastSyncAt: noon('2027-03-01'), lastBackup: backup }
    expect(copyStopped(old)).not.toBeNull()
    expect(copyStopped({ ...old, lastBackup: undefined })).toBeNull()
    expect(copyStopped({ ...old, lastSyncAt: null })).toBeNull()
    expect(copyStopped({ ...old, apiUrl: '' })).toBeNull()
    expect(copyStopped({ ...old, syncFailing: { since: '2027-03-01', last: '2027-03-01', reason: 'other', said: '' } })).toBeNull()
  })

  test('the day the script first said there is none is kept until there is one, and forgotten with an older script', async () => {
    await pullAll()
    expect(loadSettings()).toMatchObject({ lastBackup: null, noCopySince: '2026-12-01' })
    day('2026-12-05')
    await syncNow()
    expect(loadSettings().noCopySince).toBe('2026-12-01')
    expect(copyStopped(loadSettings())).toEqual({ newest: null })
    net.google.now = new Date('2026-12-06T08:00:00+03:00')
    net.google.dailyCheck()
    day('2026-12-06')
    await syncNow()
    expect(loadSettings()).toMatchObject({ lastBackup: { date: '2026-12-06' } })
    expect(loadSettings().noCopySince).toBeUndefined()
    expect(copyStopped(loadSettings())).toBeNull()

    saveSettings({ noCopySince: '2026-12-01' })
    net.instead = () => ({ ok: true, data: { receipts: [], items: [], budgets: [], skipped: 0 } })
    await pullAll()
    expect(loadSettings().noCopySince).toBeUndefined()
    expect(loadSettings().lastBackup).toBeUndefined()
  })
})
