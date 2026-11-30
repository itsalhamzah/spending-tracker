import { CATEGORIES, type Budget, type Category, type Item } from '../domain/types'

export type BudgetLevel = 'ok' | 'warn' | 'over'

export interface MonthBudget {
  category: Category
  spent_iqd: number
  limit_iqd: number
  ratio: number
  level: BudgetLevel
}

const WARN_AT = 0.8
const OVER_AT = 1

/** Spending against a monthly limit: a warning from 80%, "over" from 100%. No limit counts as fine. */
export function budgetStatus(spentIqd: number, limitIqd: number): { ratio: number; level: BudgetLevel } {
  const ratio = limitIqd > 0 ? spentIqd / limitIqd : 0
  return { ratio, level: ratio >= OVER_AT ? 'over' : ratio >= WARN_AT ? 'warn' : 'ok' }
}

/** This month's spending for every category that has a limit, in the fixed category order. */
export function monthBudgets(items: Item[], budgets: Budget[], month: string): MonthBudget[] {
  const spent = new Map<Category, number>()
  for (const i of items) if (i.date.slice(0, 7) === month) spent.set(i.category, (spent.get(i.category) ?? 0) + i.amount_iqd)
  const limits = new Map(budgets.map((b) => [b.category, b.monthly_limit_iqd]))
  return CATEGORIES.filter((c) => (limits.get(c) ?? 0) > 0).map((category) => {
    const spent_iqd = spent.get(category) ?? 0
    const limit_iqd = limits.get(category)!
    return { category, spent_iqd, limit_iqd, ...budgetStatus(spent_iqd, limit_iqd) }
  })
}

/** "Groceries: 85% of budget used" or "Café: over budget (112%)"; null when the category is fine. */
export function budgetAlert(b: MonthBudget): string | null {
  // Rounded down, so 99.6% never reads as 100% while still under the limit.
  const percent = Math.floor(b.ratio * 100 + 1e-9)
  if (b.level === 'over') return `${b.category}: over budget (${percent}%)`
  if (b.level === 'warn') return `${b.category}: ${percent}% of budget used`
  return null
}
