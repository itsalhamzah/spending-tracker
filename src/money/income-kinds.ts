import { fold } from '../domain/search'
import type { Income } from '../domain/types'

/** What money can come in for, to choose from. These words are stored, so the Sheet can be read without the app; it may hold any others too. */
export const INCOME_KINDS = ['Salary', 'Side work', 'Gift', 'Other'] as const
/** Income without a kind or a note goes by this. */
export const MONEY_IN = 'Money in'

/** "salary " typed into the Sheet is a salary too. */
export const sameKind = (a: string, b: string): boolean => fold(a) === fold(b)

export interface KindTotal {
  kind: string | null // null: it wasn't said
  total_iqd: number
}

/**
 * What came in during these months ('YYYY-MM'), by what it was for: the most first, and what wasn't said last. The lines add up to
 * everything that came in. One spelled in two ways is one line, in our own word for it or else as it is written in the first row given.
 */
export function incomeByKind(income: Income[], months: string[]): KindTotal[] {
  const wanted = new Set(months)
  const totals = new Map<string, KindTotal>()
  for (const i of income) {
    if (i.deleted || !wanted.has(i.date.slice(0, 7))) continue
    const kind = i.kind?.trim() || null
    const key = kind === null ? '' : fold(kind) || kind // a word of accents only folds to nothing
    const total = totals.get(key) ?? { kind: INCOME_KINDS.find((k) => kind !== null && sameKind(k, kind)) ?? kind, total_iqd: 0 }
    total.total_iqd += i.amount_iqd
    totals.set(key, total)
  }
  return [...totals.values()].filter((t) => t.total_iqd !== 0)
    .sort((a, b) => Number(a.kind === null) - Number(b.kind === null) || b.total_iqd - a.total_iqd)
}
