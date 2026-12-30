import type { Income, Move } from '../domain/types'
import { lastCorrection } from './debt-actions'
import { daysUntil } from './schedule'

const EVERY_DAYS = 30

/**
 * Whether it is time to compare everyday money with what he really has, and how many days ago he last did (null: never).
 * `countedOn` is the last time on this phone; a count that matched before it left an entry of 0 is only there. Null when it isn't time yet.
 */
export function countDue(moves: Move[], income: Income[], countedOn: string | null, today: string): { days: number | null } | null {
  const last = [lastCorrection(moves), countedOn].reduce((a, b) => (a && b ? (a > b ? a : b) : a ?? b))
  const since = last ?? [...income, ...moves].filter((r) => !r.deleted).map((r) => r.date).sort()[0]
  if (!since || daysUntil(today, since) < EVERY_DAYS) return null
  return { days: last ? daysUntil(today, last) : null }
}
