import type { Category, Debt, Income, Move, Receipt } from '../../domain/types'
import { MONEY_IN, sameKind } from '../../money/income-kinds'

export interface Stats {
  count: number
  iqd: number
  names: string[] // item names in receipt order
  byCategory: Map<Category, number> // IQD spent per category on this receipt
}

/** One line of History. A new kind also needs its line in KINDS, `wordsOf` and `EntryRow` (HistoryScreen): the build says where. */
export type Entry =
  | { kind: 'receipt'; id: string; date: string; created_at: string; receipt: Receipt }
  | { kind: 'income'; id: string; date: string; created_at: string; income: Income }
  | { kind: 'move'; id: string; date: string; created_at: string; move: Move }
  | { kind: 'debt'; id: string; date: string; created_at: string; debt: Debt }

/** "Taxi", "Tomato, Bread" or "Tomato, Bread +3": what a receipt with no store bought. */
function itemsSummary(names: string[]): string {
  if (names.length <= 2) return names.join(', ')
  return `${names.slice(0, 2).join(', ')} +${names.length - 2}`
}

export const receiptTitle = (r: Receipt, stats: Stats) => r.store || itemsSummary(stats.names) || 'No store'
export const incomeTitle = (i: Income) => i.note || i.kind || MONEY_IN
/** The quiet line of money in: what it was for, unless the title says that already. */
export const incomeDetails = (i: Income) =>
  [i.note || i.kind ? 'Received' : '', i.note && i.kind && !sameKind(i.note, i.kind) ? i.kind : ''].filter(Boolean)
export const moveTitle = (m: Move, place: string) =>
  m.type === 'update' ? 'Balance update' : m.type === 'to_savings' ? `To ${place}` : `From ${place}`
/** The quiet line of a move: which way the money went, or whose balance was corrected, and the note if it adds something. */
export const moveDetails = (m: Move, place: string) =>
  [m.type === 'update' ? place : m.type === 'to_savings' ? 'Moved to savings' : 'Moved from savings', m.note === 'Balance update' ? '' : m.note].filter(Boolean)

/** The category most of the money went to: it gives a mixed receipt its disc. */
export function mainCategory(byCategory: Map<Category, number>): Category {
  let main: Category = 'Other'
  let most = -Infinity
  for (const [category, iqd] of byCategory) if (iqd > most) { main = category; most = iqd }
  return main
}
