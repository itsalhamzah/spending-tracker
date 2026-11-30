import type { Currency, PaymentMethod } from './domain/types'

export interface Settings {
  apiUrl: string
  token: string
  usdToIqd: number | null
  defaultCurrency: Currency
  defaultPayment: PaymentMethod
  lastSyncAt: string | null
  sheetUrl: string | null
  sheetId: string | null
  skippedRows: number
}

const KEY = 'spending.settings'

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
}

/** Settings live in localStorage on this device only. Missing or unreadable storage gives the defaults. */
export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY)
    const stored: unknown = raw ? JSON.parse(raw) : null
    return stored && typeof stored === 'object' ? { ...DEFAULTS, ...(stored as Partial<Settings>) } : { ...DEFAULTS }
  } catch {
    return { ...DEFAULTS }
  }
}

export function saveSettings(patch: Partial<Settings>): Settings {
  const next = { ...loadSettings(), ...patch }
  try {
    localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    // Storage full or blocked: keep working with the values in memory for this call.
  }
  return next
}
