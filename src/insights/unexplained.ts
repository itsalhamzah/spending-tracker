import type { Income, Move } from '../domain/types'

const inMonth = (date: string, month: string) => date.slice(0, 7) === month

/**
 * What balance updates changed in a month ('YYYY-MM'), in IQD: below zero, money went that was never written down. The first
 * balance he gave for everyday money or a place isn't in it, because that says what he had, not what went missing.
 */
export function unexplainedIn(month: string, moves: Move[], income: Income[]): number {
  const kept = moves.filter((m) => !m.deleted)
  const starts = startingBalances(kept, income.filter((i) => !i.deleted))
  return kept.filter((m) => m.type === 'update' && !starts.has(m.id) && inMonth(m.date, month)).reduce((sum, m) => sum + m.amount_iqd, 0)
}

/** The first update of each balance, unless the app already knew of money in it by then: from that point on, an update is a correction. */
function startingBalances(moves: Move[], income: Income[]): Set<string> {
  const known = new Map<string | null, string>() // since when, by place; null is everyday money
  const learn = (pot: string | null, at: string) => { if (!known.has(pot) || at < known.get(pot)!) known.set(pot, at) }
  for (const i of income) learn(null, i.created_at)
  const first = new Map<string | null, Move>()
  for (const m of moves) {
    if (m.type !== 'update') {
      learn(null, m.created_at)
      learn(m.savings_id, m.created_at)
    } else if (!first.has(m.savings_id) || m.created_at < first.get(m.savings_id)!.created_at) first.set(m.savings_id, m)
  }
  return new Set([...first].filter(([pot, m]) => !(known.has(pot) && known.get(pot)! < m.created_at)).map(([, m]) => m.id))
}
