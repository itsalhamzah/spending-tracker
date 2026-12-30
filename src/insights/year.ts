import { MONTHS } from '../domain/dates'
import type { Category, Debt, Income, Item, Move, Receipt, SavingsPlace } from '../domain/types'
import { computeBalances } from '../money/balances'
import { unexplainedIn } from './unexplained'

const pad = (n: number) => String(n).padStart(2, '0')
export const yearOf = (date: string) => Number(date.slice(0, 4))
/** The twelve months of a year, as 'YYYY-MM'. */
export const monthsOf = (year: number) => Array.from({ length: 12 }, (_, i) => `${year}-${pad(i + 1)}`)
/** "Mar": enough where the year is known. */
export const monthName = (month: string) => MONTHS[Number(month.slice(5, 7)) - 1]

/** The last day that counts in a comparison, as 'MM-DD': today for the year that isn't over. 29 Feb takes in 28 Feb of a shorter year. */
const lastDay = (year: number, today: string) => (yearOf(today) === year ? today.slice(5) : '12-31')

/** What `year` is compared with: "1 Jan – 18 Nov 2025" while it is the current one, "2025" once it is over. */
export function comparedYear(year: number, today: string): string {
  const [m, d] = lastDay(year, today).split('-').map(Number)
  if (m === 12 && d === 31) return `${year - 1}`
  const day = Math.min(d, new Date(year - 1, m, 0).getDate())
  if (m === 1) return `${day === 1 ? '1' : `1–${day}`} Jan ${year - 1}`
  return `1 Jan – ${day} ${MONTHS[m - 1]} ${year - 1}`
}

export interface YearSpending {
  year: number
  total_iqd: number
  /** How much more was spent than last year by the same day; null when last year isn't here from its start. */
  change_iqd: number | null
  /** The first purchase of last year, when it comes too late in it to compare with. */
  lateStart: string | null
  /** Any purchase last year. */
  hasBefore: boolean
  /** The first purchase, when the entries begin in the middle of this year. */
  startsOn: string | null
  /** `before` is the same month of last year; for the current month only as far as today. */
  months: Array<{ month: string; total_iqd: number; before_iqd: number }>
  /** Largest first; one that was only bought last year has 0, and one with more refunded than spent is below 0. */
  byCategory: Array<{ category: Category; total_iqd: number; before_iqd: number }>
}

const START_BY = '01-07' // a year whose first purchase is in its first week is all there

/** The first day whose purchases yearSpending needs: December of the year before last says whether last year was kept from its start. */
export const neededFrom = (year: number) => `${year - 2}-12-01`

/** A year of spending next to the year before it. `items` may hold more than those years. */
export function yearSpending(items: Item[], year: number, today: string): YearSpending {
  const until = lastDay(year, today)
  const thisMonth = today.slice(0, 7)
  const months = monthsOf(year).map((month) => ({ month, total_iqd: 0, before_iqd: 0 }))
  const byCategory = new Map<Category, { total_iqd: number; before_iqd: number }>()
  let total_iqd = 0
  let soFar = 0
  let before = 0
  let first = '' // of last year
  let own = '' // of this one
  let keptBefore = false // December of the year before last has purchases
  for (const i of items) {
    const y = yearOf(i.date)
    if (y !== year && y !== year - 1) {
      if (y === year - 2 && i.date >= neededFrom(year)) keptBefore = true
      continue
    }
    const day = i.date.slice(5)
    const m = months[Number(day.slice(0, 2)) - 1]
    if (y === year - 1 && (!first || i.date < first)) first = i.date
    const counts = day <= until
    let c = byCategory.get(i.category)
    if (!c) byCategory.set(i.category, (c = { total_iqd: 0, before_iqd: 0 }))
    if (y === year) {
      if (!own || i.date < own) own = i.date
      total_iqd += i.amount_iqd
      if (counts) soFar += i.amount_iqd
      m.total_iqd += i.amount_iqd
      c.total_iqd += i.amount_iqd
    } else {
      if (counts) {
        before += i.amount_iqd
        c.before_iqd += i.amount_iqd
      }
      if (counts || m.month !== thisMonth) m.before_iqd += i.amount_iqd
    }
  }
  const whole = first !== '' && (keptBefore || first.slice(5) <= START_BY)
  return {
    year, total_iqd, months,
    change_iqd: whole ? soFar - before : null,
    lateStart: first && !whole ? first : null,
    hasBefore: first !== '',
    startsOn: !first && !keptBefore && own.slice(5) > START_BY ? own : null,
    byCategory: [...byCategory].map(([category, c]) => ({ category, ...c }))
      .filter((c) => c.total_iqd !== 0 || (whole && c.before_iqd !== 0))
      .sort((a, b) => b.total_iqd - a.total_iqd || b.before_iqd - a.before_iqd),
  }
}

/** Sums by month ('YYYY-MM'), in IQD, of everything there is: read once, and each year is a few additions. */
export interface MoneyByMonth {
  spent: Map<string, number>
  received: Map<string, number>
  unexplained: Map<string, number>
}

export function moneyByMonth(items: Item[], income: Income[], moves: Move[]): MoneyByMonth {
  const spent = new Map<string, number>()
  const received = new Map<string, number>()
  const add = (to: Map<string, number>, { date, amount_iqd }: { date: string; amount_iqd: number }) => {
    const month = date.slice(0, 7)
    to.set(month, (to.get(month) ?? 0) + amount_iqd)
  }
  for (const i of items) add(spent, i)
  for (const i of income) if (!i.deleted) add(received, i)
  const corrected = new Set(moves.filter((m) => m.type === 'update' && !m.deleted).map((m) => m.date.slice(0, 7)))
  return { spent, received, unexplained: new Map([...corrected].map((month) => [month, unexplainedIn(month, moves, income)])) }
}

export interface YearMoney {
  in_iqd: number
  out_iqd: number
  /** What balance updates changed; below zero, money went that was never written down. */
  unexplained_iqd: number
  /** in − out + unexplained: what is really left of the money that came in. Null when no money in was recorded that year. */
  kept_iqd: number | null
  /** That as a part of the money in, 0–1; null when it says nothing: more went than came in, or more is left than came in. */
  share: number | null
  /** The month this counts from, when money in was first recorded in the middle of the year; the months before it can't be judged. */
  since: string | null
  /** Unexplained money of the months that don't count. */
  unexplainedBefore_iqd: number
}

/** Money in, money out and what was kept of it in a year. */
export function yearMoney({ spent, received, unexplained }: MoneyByMonth, year: number): YearMoney {
  const months = monthsOf(year)
  const sum = (of: Map<string, number>, over: string[]) => over.reduce((n, m) => n + (of.get(m) ?? 0), 0)
  let start = '9999'
  for (const month of received.keys()) if (month < start) start = month
  // Before the first money in ever, spending has nothing to stand against: history that was brought in has only purchases.
  const before = months.includes(start) ? months.filter((m) => m < start) : []
  const partial = before.some((m) => spent.get(m) || unexplained.get(m))
  const counted = partial ? months.filter((m) => m >= start) : months
  const in_iqd = sum(received, counted)
  const out_iqd = sum(spent, counted)
  const unexplained_iqd = sum(unexplained, counted)
  const kept_iqd = in_iqd > 0 ? in_iqd - out_iqd + unexplained_iqd : null
  return {
    in_iqd, out_iqd, unexplained_iqd, kept_iqd,
    share: kept_iqd !== null && kept_iqd >= 0 && kept_iqd <= in_iqd ? kept_iqd / in_iqd : null,
    since: partial ? start : null,
    unexplainedBefore_iqd: partial ? sum(unexplained, before) : 0,
  }
}

export interface YearRow {
  year: number
  spent_iqd: number
  /** The month of the first purchase of all, when that isn't a January: this year is not a whole one. */
  startsIn: string | null
  money: YearMoney
}

/** Every year with purchases or money in, up to this one, newest first. */
export function everyYear(months: MoneyByMonth, today: string): YearRow[] {
  const known = new Set([...months.spent.keys(), ...months.received.keys()].map(yearOf))
  const start = [...months.spent.keys()].sort()[0] ?? ''
  return [...known].filter((y) => y <= yearOf(today)).sort((a, b) => b - a).map((year) => ({
    year, spent_iqd: monthsOf(year).reduce((n, m) => n + (months.spent.get(m) ?? 0), 0),
    startsIn: yearOf(start) === year && !start.endsWith('-01') ? start : null, money: yearMoney(months, year),
  }))
}

export interface MoneyRecords {
  receipts: Receipt[]
  income: Income[]
  moves: Move[]
  savings: SavingsPlace[]
  debts: Debt[]
}

/**
 * Everyday money and savings together at the end of the year before `year` and of each of its months: 13 figures, worked out by
 * the same computeBalances as everywhere else from what was entered up to that day. Null where it isn't known: before he had
 * said what he has, and in months still to come. Today's is the total that Money shows.
 */
export function totalMoney(records: MoneyRecords, year: number, today: string, usdToIqd: number | null): Array<{ month: string; total_iqd: number | null }> {
  const thisMonth = today.slice(0, 7)
  // A place that is archived now held money then.
  const opened = records.savings.map((p) => (p.archived ? { ...p, archived: false } : p))
  const counted = records.moves.filter((m) => m.type === 'update' && m.savings_id === null && !m.deleted).map((m) => m.date).sort()[0]
  return [`${year - 1}-12`, ...monthsOf(year)].map((month) => {
    if (month > thisMonth) return { month, total_iqd: null }
    const now = month === thisMonth
    const until = `${month}-31`
    const upTo = <T extends { date: string }>(rows: T[]) => (now ? rows : rows.filter((r) => r.date <= until))
    const { moneyEntered, total } = computeBalances({
      receipts: upTo(records.receipts), income: upTo(records.income), moves: upTo(records.moves), debts: upTo(records.debts),
      savings: now ? records.savings : opened, recurring: [], today, usdToIqd,
    })
    // Less than nothing before he first counted means that something wasn't entered yet, not that he owed it.
    const missing = !moneyEntered || (total < 0 && !now && !(counted && counted <= until))
    return { month, total_iqd: missing ? null : total }
  })
}
