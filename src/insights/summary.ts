import type { Category, Item } from '../domain/types'

export interface MonthlySummary {
  total_iqd: number
  byCategory: Array<{ category: Category; total_iqd: number }> // only non-zero, largest first
  byDay: Array<{ date: string; total_iqd: number }> // every day of the month, zeros included
}

/** Spending in one month ('YYYY-MM'), in IQD. Discount lines lower the totals. */
export function monthlySummary(items: Item[], month: string): MonthlySummary {
  const [year, m] = month.split('-').map(Number)
  const days = new Date(year, m, 0).getDate()
  const byDay = Array.from({ length: days }, (_, i) => ({ date: `${month}-${String(i + 1).padStart(2, '0')}`, total_iqd: 0 }))
  const byCategory = new Map<Category, number>()
  let total = 0

  for (const i of items) {
    if (i.date.slice(0, 7) !== month) continue
    total += i.amount_iqd
    byDay[Number(i.date.slice(8, 10)) - 1].total_iqd += i.amount_iqd
    byCategory.set(i.category, (byCategory.get(i.category) ?? 0) + i.amount_iqd)
  }

  return {
    total_iqd: total,
    byCategory: [...byCategory]
      .filter(([, t]) => t !== 0)
      .map(([category, total_iqd]) => ({ category, total_iqd }))
      .sort((a, b) => b.total_iqd - a.total_iqd),
    byDay,
  }
}
