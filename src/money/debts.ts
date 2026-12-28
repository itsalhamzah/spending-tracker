import { saveRecord } from '../db/records'
import { roundMoney, toIqd } from '../domain/money'
import { CURRENCIES, type Currency, type Debt, type DebtType } from '../domain/types'
import { RATE_MESSAGE } from './moves'
import { daysUntil } from './schedule'

/** + for money he hands over, which counts toward him; − for money he is given. */
export const DEBT_SIGN: Record<DebtType, 1 | -1> = { lent: 1, paid_back: 1, borrowed: -1, got_back: -1 }

export interface OpenDebt {
  debt: Debt
  remaining: number // above 0, in the row's currency
}

/** Where he stands with one person in one currency. */
export interface PersonBalance {
  key: string // the same for every spelling of the name, and in both currencies
  person: string // the newest spelling
  currency: Currency
  balance: number // above 0 they owe him, below 0 he owes them, 0 is settled
  balance_iqd: number // at the current rate; 0 for dollars without one
  open: OpenDebt[] // oldest first
  due: string | null // the earliest due date of the open rows
  dueInDays: number | null // days until `due`, negative when late
  lastActivity: string // date of the newest row
}

export interface DebtSummary {
  people: PersonBalance[]
  owedToYou: number // both totals are in IQD and never below 0
  youOwe: number
}

/** Names match without regard to capitals or extra spaces. */
export const personKey = (person: string) => person.trim().replace(/\s+/g, ' ').toLowerCase()

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

/**
 * The rows still open, from rows in date order. Open rows are all of one sign: a row of that sign joins them, and one of
 * the other sign uses them up from the oldest. Whatever is left of it opens the other side. Rounding at every step
 * keeps the cents exact, so a settled debt is 0 and not a tiny fraction.
 */
function openRows(rows: Debt[]): Array<{ debt: Debt; left: number }> {
  const open: Array<{ debt: Debt; left: number }> = []
  for (const debt of rows) {
    let left = DEBT_SIGN[debt.type] * roundMoney(debt.amount, debt.currency)
    while (left !== 0 && open.length > 0 && Math.sign(open[0].left) !== Math.sign(left)) {
      const sum = roundMoney(open[0].left + left, debt.currency)
      if (Math.sign(sum) === Math.sign(open[0].left)) {
        open[0].left = sum
        left = 0
      } else {
        open.shift()
        left = sum
      }
    }
    if (left !== 0) open.push({ debt, left })
  }
  return open
}

function balanceOf(person: string, currency: Currency, rows: Debt[], today: string, usdToIqd: number | null): PersonBalance {
  const open = openRows(rows)
  const balance = roundMoney(open.reduce((s, o) => s + o.left, 0), currency)
  const due = open.map((o) => o.debt.due).filter((d) => d !== null).sort()[0] ?? null
  return {
    key: personKey(person), person, currency, balance,
    balance_iqd: toIqd(balance, currency, usdToIqd ?? 0),
    open: open.map(({ debt, left }) => ({ debt, remaining: Math.abs(left) })),
    due, dueInDays: due === null ? null : daysUntil(due, today),
    lastActivity: rows[rows.length - 1].date,
  }
}

/** Late first (the latest of them on top), then the largest amount, with settled ones last. */
function byUrgency(a: PersonBalance, b: PersonBalance): number {
  const late = (p: PersonBalance) => Math.min(p.dueInDays ?? 0, 0)
  const settled = (p: PersonBalance) => Number(p.balance === 0)
  return settled(a) - settled(b) || late(a) - late(b) || Math.abs(b.balance_iqd) - Math.abs(a.balance_iqd) || cmp(a.key, b.key)
}

/** Everyone he has lent to or borrowed from, one entry per person and currency, and the two totals. */
export function personBalances(debts: Debt[], today: string, usdToIqd: number | null): DebtSummary {
  const byPerson = new Map<string, Debt[]>()
  const inOrder = debts.filter((d) => !d.deleted).sort((a, b) => cmp(a.date, b.date) || cmp(a.created_at, b.created_at))
  for (const d of inOrder) {
    const rows = byPerson.get(personKey(d.person))
    if (rows) rows.push(d)
    else byPerson.set(personKey(d.person), [d])
  }

  const people = [...byPerson.values()].flatMap((rows) => {
    const person = rows[rows.length - 1].person.trim()
    return CURRENCIES
      .map((currency) => ({ currency, own: rows.filter((d) => d.currency === currency) }))
      .filter(({ own }) => own.length > 0)
      .map(({ currency, own }) => balanceOf(person, currency, own, today, usdToIqd))
  }).sort(byUrgency)

  return {
    people,
    owedToYou: people.reduce((s, p) => s + Math.max(p.balance_iqd, 0), 0),
    youOwe: people.reduce((s, p) => s + Math.max(-p.balance_iqd, 0), 0),
  }
}

export const DEBT_PERSON_MESSAGE = 'Enter a name'
export const DEBT_AMOUNT_MESSAGE = 'Enter an amount above 0'
export const DEBT_DUE_MESSAGE = 'Only money lent or borrowed can have a due date'

export interface DebtInput {
  /** The row being edited. It keeps its place in the list and, in dollars, the rate it was saved with. */
  existing?: Debt
  date: string
  person: string
  type: DebtType
  amount: number
  currency: Currency
  due: string | null
  from_everyday: boolean
  note: string
  usdToIqd: number | null
}

/** The one place a debt is written: checks it, works out the rate and the IQD value, and saves it. */
export async function recordDebt({ existing, date, person, type, amount, currency, due, from_everyday, note, usdToIqd }: DebtInput): Promise<Debt> {
  const rounded = roundMoney(amount, currency)
  if (!person.trim()) throw new Error(DEBT_PERSON_MESSAGE)
  if (!Number.isFinite(rounded) || rounded <= 0) throw new Error(DEBT_AMOUNT_MESSAGE)
  if (due !== null && type !== 'lent' && type !== 'borrowed') throw new Error(DEBT_DUE_MESSAGE)
  const rate = existing?.currency === 'USD' ? existing.fx_rate : usdToIqd
  if (currency === 'USD' && (rate === null || rate <= 0)) throw new Error(RATE_MESSAGE)
  const fx = currency === 'USD' ? (rate ?? 1) : 1
  return saveRecord('debts', {
    ...(existing && { id: existing.id }),
    date, person: person.trim(), type, amount: rounded, currency, fx_rate: fx, amount_iqd: toIqd(rounded, currency, fx),
    due, from_everyday, note: note.trim(),
  })
}
