// Shared types and the fixed lists from spec §7.2. Field names match the Sheet columns (§7.3).

export const CATEGORIES = ['Food', 'Groceries', 'Transport', 'Shopping', 'Health', 'Café', 'Bills', 'Other'] as const
export const UNITS = ['pc', 'kg', 'g', 'l', 'ml', 'pack'] as const
export const PAYMENT_METHODS = ['cash', 'card', 'fib', 'zaincash', 'qi', 'other'] as const
export const CURRENCIES = ['IQD', 'USD'] as const
export const SOURCES = ['photo', 'file', 'voice', 'manual', 'text', 'recurring'] as const
/** The schedules a payment offers in its list; every other whole number of months is a custom one. */
export const EVERY_MONTHS: readonly number[] = [0, 1, 3, 6, 12]
export const MAX_MONTHS = 120 // apps-script/Sheet.js reads no more
export const DEBT_TYPES = ['lent', 'borrowed', 'got_back', 'paid_back'] as const

export type BuiltInCategory = (typeof CATEGORIES)[number]
/** What is stored with an item, a payment or a budget: one of the eight, or the name a category of your own was made with. It never changes. */
export type Category = string
export type Unit = (typeof UNITS)[number]
export type PaymentMethod = (typeof PAYMENT_METHODS)[number]
export type Currency = (typeof CURRENCIES)[number]
export type Source = (typeof SOURCES)[number]
export type DebtType = (typeof DEBT_TYPES)[number]
export type MoveType = 'to_savings' | 'from_savings' | 'update'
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
  fx_rate: number // dinars for a dollar; 1 for dinars, unless they came out of a dollar place (money/day-rate.ts)
  payment_method: PaymentMethod
  items_total: number
  receipt_total: number | null
  source: Source
  receipt_image: string | null
  note: string
  paid_from: string // 'everyday' or a savings id
  recurring_id: string | null
  trip?: string // the id of a Trip; missing when it belongs to none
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

interface Synced {
  sync_status: 'pending' | 'synced' // phone only
  deleted: boolean // phone only
}

export interface Income extends Synced {
  id: string
  date: string
  amount: number
  currency: Currency
  fx_rate: number
  amount_iqd: number
  note: string
  kind?: string // salary, a gift and so on, in words; missing when it wasn't said
  payday_id?: string // the Payday it came from; missing when it came from none
  created_at: string
  updated_at: string
}

export interface SavingsPlace extends Synced {
  id: string
  name: string
  currency: Currency
  goal: number | null
  archived: boolean
  created_at: string
  updated_at: string
}

export interface Move extends Synced {
  id: string
  date: string
  type: MoveType
  savings_id: string | null
  amount: number
  currency: Currency
  fx_rate: number
  amount_iqd: number
  note: string
  created_at: string
  updated_at: string
}

export interface Recurring extends Synced {
  id: string
  name: string
  category: Category
  amount: number
  varies: boolean
  currency: Currency
  every_months: number // 0 = once
  due_day: number
  next_due: string
  pay_from: string
  active: boolean
  note?: string // the provider or the place; missing on payments from before notes
  created_at: string
  updated_at: string
}

/** A category that was added, or one of the eight that was changed; the eight have no row until then (categories/list.ts). */
export interface OwnCategory extends Synced {
  id: Category
  name: string // what is shown; a new name leaves `id`, and with it everything stored, as it is
  color: string
  icon: string
  position: number
  hidden: boolean // no longer offered; what is in it stays
  created_at: string
  updated_at: string
}

/** A trip or an event that purchases belong to, to see what it cost altogether. */
export interface Trip extends Synced {
  id: string // the name it was made with, as for a category, so the Sheet can be read without the app; a new name leaves it as it is
  name: string // what is shown
  start: string
  end: string | null // null while it isn't known
  auto: boolean // from start to end a new purchase goes in it by itself: a trip, not a wedding that takes months
  created_at: string
  updated_at: string
}

/** Income that comes again, such as a salary. It becomes money only when he says that it came, as a row of Income. */
export interface Payday extends Synced {
  id: string
  name: string
  kind: string // as in Income; '' when it wasn't said
  amount: number // what is expected, in `currency`
  currency: Currency
  every_months: number
  due_day: number
  next_due: string
  active: boolean
  created_at: string
  updated_at: string
}

/** One thing that happened between him and a person. What is left is worked out from the rows (money/debts.ts). */
export interface Debt extends Synced {
  id: string
  date: string
  person: string
  type: DebtType
  amount: number
  currency: Currency
  fx_rate: number
  amount_iqd: number
  due: string | null // only for lent and borrowed
  paid_from: string // where the money came from or went to: 'everyday', a savings id, or '' when no money he holds changed
  let_go: boolean // dropped instead of paid: only for got_back and paid_back, with paid_from ''
  note: string
  created_at: string
  updated_at: string
}
