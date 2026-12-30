import { localDate } from './domain/dates'
import type { Currency, PaymentMethod } from './domain/types'
import type { SheetTrouble } from './sync/missing'
import type { SyncFailing } from './sync/stopped'

export interface Settings {
  apiUrl: string
  token: string
  usdToIqd: number | null
  /** The day the rate was saved, set by saveSettings; missing for a rate from before this was kept. */
  rateSetOn?: string
  /** The day the app first saw a rate without one, so it is at least that old. */
  rateNoticedOn?: string
  defaultCurrency: Currency
  defaultPayment: PaymentMethod
  lastSyncAt: string | null
  /** Since when and why syncing fails; missing while it works. Being offline doesn't count. */
  syncFailing?: SyncFailing
  sheetUrl: string | null
  sheetId: string | null
  skippedRows: number
  /** Entries that are missing from the Sheet and rows in it that can't be read, as the last pull found them. */
  sheetTrouble: SheetTrouble | null
  /** The newest monthly copy of the Sheet in Drive; null before the first one, undefined until a Google script that makes them has said. */
  lastBackup?: { date: string; url: string } | null
  /** The day a script that makes monthly copies first said that there is none yet. */
  noCopySince?: string
  /** The day a copy was last saved outside Google, and until when the reminder to do so stays away. */
  copySavedOn?: string
  copyLater?: string
  /** The day he last compared everyday money with what he has, also when it matched; and until when the reminder to do so stays away. */
  countedOn: string | null
  countLater: string | null
  /** The day up to which nothing is missing, by "Nothing spent" (QuietReminder.tsx). Each pull tells the Google script, for its email. */
  nothingUntil?: string
  /** Whether Insights opens with a month or a year: what he chose last. Missing is the month. */
  insightsBy?: 'month' | 'year'
  /** Savings places whose old purchases from everyday money are right as they are (OldPurchases.tsx). */
  purchasesRight?: string[]
  /** Blurs every amount, for when someone else can see the screen. */
  hideAmounts: boolean
  scriptOutdated: boolean // the Google script is from before debts: they wait on the phone until it is updated
  /** Whether the Google script knows custom schedules and notes of payments, as its last answer said; null before the first one. */
  paymentDetails: boolean | null
  /** Whether it reads any category, and keeps the list of them, as its last answer said; null before the first one. */
  ownCategories: boolean | null
  /** Whether it knows trips and paydays, the trip of a purchase and the kind of income, as its last answer said; null before the first one. */
  tripsAndPaydays: boolean | null
}

const KEY = 'spending.settings'
/** Fired on window after every saveSettings, so open screens can refresh. */
export const SETTINGS_EVENT = 'spending:settings'

const DEFAULTS: Settings = {
  apiUrl: '',
  token: '',
  usdToIqd: null,
  defaultCurrency: 'IQD',
  defaultPayment: 'cash',
  lastSyncAt: null,
  sheetUrl: null,
  sheetId: null,
  skippedRows: 0,
  sheetTrouble: null,
  countedOn: null,
  countLater: null,
  hideAmounts: false,
  scriptOutdated: false,
  paymentDetails: null,
  ownCategories: null,
  tripsAndPaydays: null,
}

// The last text read from storage and what it meant: while the text is the same, every component shares one object.
let last: { raw: string | null; settings: Settings } = { raw: null, settings: DEFAULTS }

/** Settings live in localStorage on this device only. Missing or unreadable storage gives the defaults. */
export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw !== last.raw) last = { raw, settings: read(raw) }
    return last.settings
  } catch {
    return DEFAULTS
  }
}

function read(raw: string | null): Settings {
  try {
    const stored: unknown = raw ? JSON.parse(raw) : null
    return stored && typeof stored === 'object' ? { ...DEFAULTS, ...(stored as Partial<Settings>) } : DEFAULTS
  } catch {
    return DEFAULTS
  }
}

export function saveSettings(patch: Partial<Settings>): Settings {
  // Saving the same rate again says that it is still right, so that counts as setting it.
  const rateDay = 'usdToIqd' in patch && { rateSetOn: patch.usdToIqd ? localDate() : undefined, rateNoticedOn: undefined }
  const next = { ...loadSettings(), ...rateDay, ...patch }
  try {
    localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    // Storage full or blocked: keep working with the values in memory for this call.
  }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(SETTINGS_EVENT))
  return next
}
