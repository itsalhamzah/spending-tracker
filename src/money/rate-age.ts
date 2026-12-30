import { db } from '../db/db'
import { listRecords } from '../db/records'
import { addDays } from '../domain/dates'
import type { Settings } from '../settings'
import { personBalances } from './debts'
import { daysUntil } from './schedule'

const OLD_AFTER_DAYS = 30
const IN_USE_DAYS = 60

export interface RateAge {
  /** The day the rate was saved; null for one from before the app kept that day. */
  setOn: string | null
  days: number | null
  /** More than 30 days old. With an unknown day that is certain only 30 days after the app noticed. */
  old: boolean
}

/** How old the dollar rate is; null when there is none. */
export function rateAge({ usdToIqd, rateSetOn, rateNoticedOn }: Pick<Settings, 'usdToIqd' | 'rateSetOn' | 'rateNoticedOn'>, today: string): RateAge | null {
  if (usdToIqd === null || usdToIqd <= 0) return null
  const atLeast = daysUntil(today, rateSetOn ?? rateNoticedOn ?? today)
  return { setOn: rateSetOn ?? null, days: rateSetOn ? atLeast : null, old: atLeast > OLD_AFTER_DAYS }
}

/** Whether the rate matters to him now: a dollar place, payment or open debt, or dollars spent or received in the last 60 days. */
export async function usesDollars(today: string): Promise<boolean> {
  const [places, payments, debts] = await Promise.all([listRecords('savings'), listRecords('recurring'), listRecords('debts')])
  if (places.some((p) => p.currency === 'USD' && !p.archived) || payments.some((p) => p.currency === 'USD' && p.active)) return true
  if (personBalances(debts, today, null).people.some((p) => p.currency === 'USD' && p.balance !== 0)) return true
  const since = addDays(today, -IN_USE_DAYS)
  const inDollars = (r: { currency: string; deleted: boolean }) => r.currency === 'USD' && !r.deleted
  const counts = await Promise.all([
    db.receipts.where('date').aboveOrEqual(since).filter(inDollars).count(), db.income.where('date').aboveOrEqual(since).filter(inDollars).count(),
  ])
  return counts.some((n) => n > 0)
}
