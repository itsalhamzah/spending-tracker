import { CATEGORIES, type Budget, type Category, type Item } from '../domain/types'

/**
 * ok: on or behind pace · ahead: spending faster than the month is passing · warn: 80% used, or more than 20% ahead of pace
 * · over: the limit is reached.
 */
export type BudgetLevel = 'ok' | 'ahead' | 'warn' | 'over'

export interface MonthBudget {
  category: Category
  spent_iqd: number
  limit_iqd: number
  ratio: number
  level: BudgetLevel
  /** How much of the month has passed, 0–1 (1 for a past month). */
  day_share: number
  /** Days left in the month, today included (0 for a past month). */
  days_left: number
}

const WARN_AT = 0.8
const OVER_AT = 1
const AHEAD_BY = 1.2 // more than 20% ahead of pace is a warning
const MIN_PACE_RATIO = 0.2 // early in the month, a single purchase shouldn't raise a pace warning
const EARLY_DAYS = 3 // in a month's first days a pace warning needs at least half the limit used
const EARLY_MIN_RATIO = 0.5

/**
 * Spending against a monthly limit. `dayShare` is how much of the month has passed (default: all of it), so
 * 50% used on day 10 of 30 is ahead of pace. No limit counts as fine. `day` (1-based, when known) lets the first
 * 3 days of a month skip the pace warning unless at least half the limit is used; 80% and over always warn.
 */
export function budgetStatus(spentIqd: number, limitIqd: number, dayShare = 1, day = Infinity): { ratio: number; level: BudgetLevel } {
  const ratio = limitIqd > 0 ? spentIqd / limitIqd : 0
  const share = Math.min(1, Math.max(0, dayShare))
  let level: BudgetLevel = 'ok'
  if (ratio >= OVER_AT) level = 'over'
  else if (ratio >= WARN_AT || (ratio >= (day <= EARLY_DAYS ? EARLY_MIN_RATIO : MIN_PACE_RATIO) && ratio > share * AHEAD_BY)) level = 'warn'
  else if (ratio > 0 && ratio > share) level = 'ahead'
  return { ratio, level }
}

function daysIn(month: string): number {
  const [y, m] = month.split('-').map(Number)
  return new Date(y, m, 0).getDate()
}

/** How far through `month` the day `today` is: share of the month passed and days left, today included. */
export function monthProgress(month: string, today: string): { day_share: number; days_left: number; day: number; days: number } {
  const days = daysIn(month)
  const now = today.slice(0, 7)
  if (now > month) return { day_share: 1, days_left: 0, day: days, days }
  if (now < month) return { day_share: 0, days_left: days, day: 0, days }
  const day = Number(today.slice(8, 10))
  return { day_share: day / days, days_left: days - day + 1, day, days }
}

/** This month's spending for every category that has a limit: the eight in their order, then the others. */
export function monthBudgets(items: Item[], budgets: Budget[], month: string, today?: string): MonthBudget[] {
  const spent = new Map<Category, number>()
  for (const i of items) if (i.date.slice(0, 7) === month) spent.set(i.category, (spent.get(i.category) ?? 0) + i.amount_iqd)
  const limits = new Map(budgets.map((b) => [b.category, b.monthly_limit_iqd]))
  const { day_share, days_left, day } = today ? monthProgress(month, today) : { day_share: 1, days_left: 0, day: Infinity }
  return [...new Set([...CATEGORIES, ...limits.keys()])].filter((c) => (limits.get(c) ?? 0) > 0).map((category) => {
    const spent_iqd = spent.get(category) ?? 0
    const limit_iqd = limits.get(category)!
    return { category, spent_iqd, limit_iqd, ...budgetStatus(spent_iqd, limit_iqd, day_share, day), day_share, days_left }
  })
}

/** "Groceries: 85% of budget used", "Café: over budget (112%)" or "Food: 45% used, ahead of pace"; null when fine. */
export function budgetAlert(b: MonthBudget, name = b.category): string | null {
  // Rounded down, so 99.6% never reads as 100% while still under the limit.
  const percent = Math.floor(b.ratio * 100 + 1e-9)
  if (b.level === 'over') return `${name}: over budget (${percent}%)`
  if (b.level === 'warn' && b.ratio >= WARN_AT) return `${name}: ${percent}% of budget used`
  if (b.level === 'warn') return `${name}: ${percent}% used, ahead of pace`
  return null
}

/**
 * What is left to spend per day for the rest of the month, rounded down to the nearest 250 IQD (the exact whole figure when that
 * would be 0 and money is left), or null when there
 * is nothing left or the month is over. A rounded figure, not an exact one: exact "money left" figures tend to
 * invite spending up to them.
 */
export function perDayLeft(b: Pick<MonthBudget, 'spent_iqd' | 'limit_iqd' | 'days_left'>): number | null {
  const left = b.limit_iqd - b.spent_iqd
  if (left <= 0 || b.days_left <= 0) return null
  const perDay = left / b.days_left
  const rounded = Math.floor(perDay / 250) * 250
  return rounded > 0 ? rounded : Math.max(1, Math.round(perDay))
}
