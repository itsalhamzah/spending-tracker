import { addDays, localDate } from '../domain/dates'
import { daysUntil } from '../money/schedule'

/** So many days without an entry, and Home says so. The Google script writes after as many (apps-script/Quiet.js). */
export const QUIET_AFTER = 3
const DAYS_OFFERED = 7

/** What tells the day of an entry, on every table that counts here. */
export interface Added { created_at: string; date: string; deleted: boolean }

export interface QuietDays {
  /** The last day something was added, or up to which nothing is missing, by "Nothing spent". */
  since: string
  /** The days after it up to today, newest first, and at most the last seven. */
  days: string[]
}

/**
 * The day something was last added, whatever day it was for: catching up counts as adding. An entry without a time that can be
 * right, as one typed into the Sheet by hand, counts by its date. A day still to come, from a clock that was wrong, never counts.
 */
export function lastDayAdded(entries: Added[], today: string): string | null {
  let last: string | null = null
  for (const { created_at, date, deleted } of entries) {
    if (deleted) continue
    const made = new Date(created_at)
    const day = [Number.isNaN(made.getTime()) ? '' : localDate(made), date].find((d) => d !== '' && d <= today)
    if (day && (last === null || day > last)) last = day
  }
  return last
}

/** What Home says when nothing was added for a while; null while there is nothing to say, as before the very first entry. */
export function quietDays(lastAdded: string | null, nothingUntil: string | undefined, today: string): QuietDays | null {
  if (lastAdded === null) return null
  // Tomorrow can be right, after a flight to the west. A later day comes from a clock that was wrong.
  const said = nothingUntil && nothingUntil <= addDays(today, 1) ? nothingUntil : ''
  const since = said > lastAdded ? said : lastAdded
  const count = daysUntil(today, since)
  if (count < QUIET_AFTER) return null
  return { since, days: Array.from({ length: Math.min(count, DAYS_OFFERED) }, (_, n) => addDays(today, -n)) }
}
