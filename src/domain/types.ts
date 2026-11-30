// Shared types and the fixed lists from spec §7.2. Field names match the Sheet columns (§7.3).

export const CATEGORIES = ['Food', 'Groceries', 'Transport', 'Shopping', 'Health', 'Café', 'Bills', 'Other'] as const
export const UNITS = ['pc', 'kg', 'g', 'l', 'ml', 'pack'] as const
export const PAYMENT_METHODS = ['cash', 'card', 'fib', 'zaincash', 'qi', 'other'] as const
export const CURRENCIES = ['IQD', 'USD'] as const
export const SOURCES = ['photo', 'file', 'voice', 'manual'] as const

export type Category = (typeof CATEGORIES)[number]
export type Unit = (typeof UNITS)[number]
export type PaymentMethod = (typeof PAYMENT_METHODS)[number]
export type Currency = (typeof CURRENCIES)[number]
export type Source = (typeof SOURCES)[number]
export type NormUnit = 'kg' | 'l' | 'pc' | 'pack'

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: 'Cash',
  card: 'Card',
  fib: 'FIB',
  zaincash: 'ZainCash',
  qi: 'Qi Card',
  other: 'Other',
}

export interface Receipt {
  id: string
  date: string
  store: string
  currency: Currency
  fx_rate: number
  payment_method: PaymentMethod
  items_total: number
  receipt_total: number | null
  source: Source
  receipt_image: string | null
  note: string
  created_at: string
  updated_at: string
  // Phone only: never sent to the Sheet.
  sync_status: 'pending' | 'synced'
  deleted: boolean
  local_image: Blob | null
}

export interface Item {
  id: string
  receipt_id: string
  date: string
  store: string
  category: Category
  item: string
  original_text: string | null
  quantity: number
  unit: Unit
  unit_price: number
  line_total: number
  currency: Currency
  amount_iqd: number
  payment_method: PaymentMethod
  receipt_image: string | null
  updated_at: string
  // Phone only: position on the receipt (0-based), so lines keep their order. Never sent to the Sheet.
  line: number
}

export interface Budget {
  category: Category
  monthly_limit_iqd: number
  updated_at: string
  sync_status: 'pending' | 'synced' // phone only
}

export interface DraftItem {
  item: string
  original_text: string | null
  quantity: number | null
  unit: Unit
  unit_price: number | null
  line_total: number | null
  category: Category
}

export interface ParsedDraft {
  store: string | null
  date: string | null
  currency: Currency | null
  payment_method: PaymentMethod | null
  receipt_total: number | null
  items: DraftItem[]
  warnings: string[]
}

export interface Capture {
  id: string
  kind: 'photo' | 'file' | 'voice'
  blob: Blob
  mime: string
  created_at: string
  status: 'queued' | 'parsing' | 'ready' | 'failed'
  draft: ParsedDraft | null
  error: string | null
}
