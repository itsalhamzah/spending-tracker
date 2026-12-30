import { addDays } from '../domain/dates'
import type { Recurring } from '../domain/types'

const DAY_MS = 86_400_000

function utc(date: string): number {
  const [y, m, d] = date.split('-').map(Number)
  return Date.UTC(y, m - 1, d)
}

const pad = (n: number) => String(n).padStart(2, '0')

/** Move the month by `months` (negative allowed), then set the day to min(dueDay, last day of that month). */
export function addMonthsKeepingDay(date: string, months: number, dueDay: number): string {
  const [y, m] = date.split('-').map(Number)
  const total = y * 12 + (m - 1) + months
  const year = Math.floor(total / 12)
  const month = total - year * 12 // 0-based
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
  return `${year}-${pad(month + 1)}-${pad(Math.min(dueDay, last))}`
}

export function nextDueAfter(r: Pick<Recurring, 'next_due' | 'every_months' | 'due_day'>): string | null {
  if (r.every_months === 0) return null
  return addMonthsKeepingDay(r.next_due, r.every_months, r.due_day)
}

/** How many times a payment falls due by `days` after today: 5 for a monthly one that is four months late. */
export function duesWithin(r: Pick<Recurring, 'next_due' | 'every_months' | 'due_day'>, today: string, days = 30): number {
  const until = addDays(today, days)
  let count = 0
  for (let due = r.next_due; due <= until; due = addMonthsKeepingDay(r.next_due, count * r.every_months, r.due_day)) {
    count++
    if (!(r.every_months > 0)) break // once
  }
  return count
}

/** Whole days from `today` to `date`; negative when `date` is past. */
export function daysUntil(date: string, today: string): number {
  return Math.round((utc(date) - utc(today)) / DAY_MS)
}

export function dueLabel(days: number): string {
  if (days === 0) return 'today'
  if (days === 1) return 'tomorrow'
  if (days > 1) return `in ${days} days`
  const n = -days
  return `${n} ${n === 1 ? 'day' : 'days'} late`
}

export function scheduleLabel(every: number): string {
  switch (every) {
    case 0: return 'Once'
    case 1: return 'Monthly'
    case 12: return 'Yearly'
    default: return `Every ${every} months`
  }
}

/** Active payments due within `days` (default 30) or overdue, overdue first. */
export function dueSoon(recurring: Recurring[], today: string, days = 30): Array<{ recurring: Recurring; days: number }> {
  return recurring
    .filter((r) => r.active && !r.deleted)
    .map((r) => ({ recurring: r, days: daysUntil(r.next_due, today) }))
    .filter((x) => x.days <= days)
    .sort((a, b) => a.days - b.days)
}

