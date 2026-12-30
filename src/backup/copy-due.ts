import { db } from '../db/db'
import { daysUntil } from '../money/schedule'
import type { Settings } from '../settings'

const EVERY_DAYS = 90
const FIRST_AFTER_DAYS = 30

/** How many days ago a copy was last saved; null when there never was one. */
export interface CopyDue { days: number | null }

/**
 * Whether it is time to save a copy outside Google. Everything that is copied by itself is in one Google account, so a copy
 * somewhere else is the only one that is left when that account is lost. `oldest` is the day of the oldest entry.
 */
export function copyDue({ copySavedOn, copyLater }: Pick<Settings, 'copySavedOn' | 'copyLater'>, oldest: string | null, today: string): CopyDue | null {
  if (copyLater && today < copyLater) return null
  if (copySavedOn) {
    const days = daysUntil(today, copySavedOn)
    return days >= EVERY_DAYS ? { days } : null
  }
  return oldest && daysUntil(today, oldest) >= FIRST_AFTER_DAYS ? { days: null } : null
}

/** The day of the oldest entry on this phone; null without any. */
export async function oldestEntry(): Promise<string | null> {
  const firsts = await Promise.all(['receipts', 'income', 'moves', 'debts'].map((t) =>
    db.table<{ date: string; deleted: boolean }>(t).orderBy('date').filter((r) => !r.deleted).first()))
  return firsts.flatMap((r) => (r ? [r.date] : [])).sort()[0] ?? null
}
