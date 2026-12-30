import { ApiError, TIMED_OUT, UNEXPECTED } from '../api/client'
import { localDate } from '../domain/dates'
import { daysUntil } from '../money/schedule'
import { loadSettings, saveSettings, type Settings } from '../settings'

/*
 * Notices when what protects the data has stopped: syncing, or the monthly copy of the Sheet. Both run by themselves, so
 * nobody would miss them. Home says it (StoppedWarning.tsx).
 */

const SYNC_DAYS = 2
const COPY_DAYS = 40 // a copy is made in the first days of each month
const FIRST_COPY_DAYS = 3
const REACH_MS = 10_000

export type SyncReason =
  | 'token'
  | 'address' // there is a connection, but what answers isn't the script
  | 'slow'
  | 'sending' // the connection broke off while entries were sent; the download after it worked
  | 'left' // the app was closed before it had finished, and the phone cut it off
  | 'script' // older than this app
  | 'column' // moved or renamed in the Sheet
  | 'phone' // the phone's own storage
  | 'other'

export interface SyncFailing {
  /** The day of the first try that failed since the last one that worked, and the day of the newest. */
  since: string
  last: string
  reason: SyncReason
  /** What the script or the phone said about it. */
  said: string
}

/** One such try may be chance, so these count from their own first day, not from the last sync that worked. */
const MAY_BE_CHANCE: SyncReason[] = ['sending', 'left']

/** How a try ended. 'waits': no connection or not set up yet, which is not a failure. */
export type Outcome = 'worked' | 'failed' | 'waits'

export interface Attempt { left: boolean }
let newest: Attempt = { left: false }

// Whether the newest try since the app opened failed. It isn't kept: what failed yesterday may work by now, and the first try says so soon.
let failed = false
const listeners = new Set<() => void>()
export const lastTryFailed = () => failed
export function onTry(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

function end(outcome: Outcome): Outcome {
  failed = outcome === 'failed'
  listeners.forEach((l) => l())
  return outcome
}

export function startTry(): Attempt {
  newest = { left: document.visibilityState === 'hidden' }
  return newest
}

/** The app went to the background, where an iPhone breaks off its requests. */
export function appLeft() { newest.left = true }

export const noteSuccess = () => end('worked')

function reasonOf(e: unknown): Pick<SyncFailing, 'reason' | 'said'> {
  const said = e instanceof Error ? e.message : String(e)
  const is = (reason: SyncReason) => ({ reason, said })
  if (!(e instanceof ApiError)) return is('phone')
  if (e.code === 'AUTH') return is('token')
  if (said === TIMED_OUT) return is('slow')
  if (e.code === 'NETWORK' || said === UNEXPECTED) return is('address')
  if (/^(Unknown action|tab must be one of)/.test(said)) return is('script')
  return is(/^Column \d/.test(said) ? 'column' : 'other')
}

/**
 * Whether anything answers. A browser doesn't tell a page it may not read, like Google's sign-in page in the place of a web
 * app that is gone, from having no connection; and a phone thinks it is online when nothing gets through. Both the script
 * and the app's own website are asked, because either may be gone one day. Nothing is sent, and what they say isn't read.
 */
async function hasConnection(): Promise<boolean> {
  if (!navigator.onLine) return false
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REACH_MS)
  const ask = async (url: string, init: RequestInit) => { await fetch(url, { ...init, cache: 'no-store', signal: controller.signal }) }
  try {
    await Promise.any([ask(import.meta.env.BASE_URL, { method: 'HEAD' }), ask(loadSettings().apiUrl.trim(), { mode: 'no-cors' })])
    return true
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}

/** What to say about a try he made himself. A browser says "no connection" also when only the script is out of reach. */
export async function wordsFor(error: unknown): Promise<string> {
  const { reason, said } = reasonOf(error)
  if (reason !== 'address' || said === UNEXPECTED || !(await hasConnection())) return said
  return 'There is a connection, but your Google script can\'t be reached. Check the Apps Script URL.'
}

/** Keeps since when and why syncing fails. `pulled`: the download worked, so only the sending failed. */
export async function noteFailure(attempt: Attempt, error: unknown, pulled = false): Promise<Outcome> {
  const code = error instanceof ApiError ? error.code : null
  if (code === 'NOT_CONFIGURED') return end('waits')
  const found = reasonOf(error)
  if (code === 'NETWORK') {
    const connected = pulled || (await hasConnection())
    if (attempt !== newest) return 'waits' // another try has begun meanwhile, and says how things are now
    if (!connected) return end('waits')
    if (attempt.left) found.reason = 'left'
    else if (pulled) found.reason = 'sending'
  }
  const today = localDate()
  const before = loadSettings().syncFailing
  const { reason, said } = before && MAY_BE_CHANCE.includes(found.reason) ? before : found
  const syncFailing: SyncFailing = { since: before && before.since < today ? before.since : today, last: today, reason, said }
  if (JSON.stringify(before) !== JSON.stringify(syncFailing)) saveSettings({ syncFailing }) // every save refreshes the open screens
  return end('failed')
}

const isSetUp = ({ apiUrl, token }: Pick<Settings, 'apiUrl' | 'token'>) => apiUrl !== '' && token !== ''
const dayOf = (iso: string) => localDate(new Date(iso))

/**
 * Whether syncing has failed for so long that Home must say so. It counts up to the newest try that failed, not up to today:
 * after a week without opening the app nothing is known yet. `worked` is the day it last worked, or null.
 */
export function syncStopped(s: Pick<Settings, 'apiUrl' | 'token' | 'lastSyncAt' | 'syncFailing'>): (SyncFailing & { worked: string | null }) | null {
  if (!isSetUp(s) || !s.syncFailing) return null
  const { since, last, reason } = s.syncFailing
  const worked = s.lastSyncAt ? dayOf(s.lastSyncAt) : null
  // A last sync after the first failure comes from a clock that was wrong.
  const from = worked === null || worked > since || MAY_BE_CHANCE.includes(reason) ? since : worked
  return daysUntil(last, from) >= SYNC_DAYS ? { ...s.syncFailing, worked } : null
}

/**
 * Whether the monthly copies have stopped: the newest one, or null when there never was one. Its age counts up to the last
 * sync, because that is when the script said which one is the newest. While syncing fails nothing is known about copies.
 */
export function copyStopped(s: Pick<Settings, 'apiUrl' | 'token' | 'lastSyncAt' | 'syncFailing' | 'lastBackup' | 'noCopySince'>): { newest: { date: string; url: string } | null } | null {
  if (!isSetUp(s) || s.syncFailing || !s.lastSyncAt || s.lastBackup === undefined) return null
  const asked = dayOf(s.lastSyncAt)
  const stopped = s.lastBackup ? daysUntil(asked, s.lastBackup.date) > COPY_DAYS : !!s.noCopySince && daysUntil(asked, s.noCopySince) > FIRST_COPY_DAYS
  return stopped ? { newest: s.lastBackup } : null
}
