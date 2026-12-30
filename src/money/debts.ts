import { db } from '../db/db'
import { saveRecord } from '../db/records'
import { roundMoney, toIqd } from '../domain/money'
import { CURRENCIES, type Currency, type Debt, type DebtType } from '../domain/types'
import { rateForDinars } from './day-rate'
import { RATE_MESSAGE } from './moves'
import { DEBT_SIGN } from './pots'
import { daysUntil } from './schedule'

export { DEBT_SIGN }

export interface OpenDebt {
  debt: Debt
  remaining: number // above 0, in the row's currency
  remaining_iqd: number // dollars at the current rate, or at the row's own without one
}

/** Where he stands with one person in one currency. */
export interface PersonBalance {
  key: string // the same for every spelling of the name, and in both currencies
  person: string // the newest spelling
  currency: Currency
  balance: number // above 0 they owe him, below 0 he owes them, 0 is settled
  balance_iqd: number // what the open rows come to in IQD, with the same sign
  open: OpenDebt[] // in the order a payback clears them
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

/** What is left with one person in one currency: above 0 they owe him, below 0 he owes them. The sum of the open rows. */
export const balanceWith = (debts: Debt[], person: string, currency: Currency) =>
  debts.filter((d) => !d.deleted && d.currency === currency && personKey(d.person) === personKey(person))
    .reduce((sum, d) => roundMoney(sum + DEBT_SIGN[d.type] * roundMoney(d.amount, currency), currency), 0)

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

interface Open {
  debt: Debt
  left: number // signed
}

/**
 * Which open row a payback clears first: the earliest due date, so a repaid loan can't show as late; then money that
 * went through his accounts, so repaying it doesn't go to an old debt instead; then the rest. Ties stay in date order.
 */
function byClearing({ debt: a }: Open, { debt: b }: Open): number {
  const rank = (d: Debt) => (d.due !== null ? 0 : d.paid_from !== '' ? 1 : 2)
  return rank(a) - rank(b) || cmp(a.due ?? '', b.due ?? '')
}

/**
 * The rows still open, from rows in date order. Open rows are all of one sign: a row of that sign joins them, and one of
 * the other sign uses them up. Whatever is left of it opens the other side. Rounding at every step keeps the cents
 * exact, so a settled debt is 0 and not a tiny fraction.
 */
function openRows(rows: Debt[]): Open[] {
  const open: Open[] = []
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
    open.sort(byClearing)
  }
  return open
}

function balanceOf(person: string, currency: Currency, rows: Debt[], today: string, usdToIqd: number | null): PersonBalance {
  const rowsLeft = openRows(rows)
  const balance = roundMoney(rowsLeft.reduce((s, o) => s + o.left, 0), currency)
  const open = rowsLeft.map(({ debt, left }) => {
    const remaining = Math.abs(left)
    return { debt, remaining, remaining_iqd: toIqd(remaining, currency, usdToIqd || debt.fx_rate) }
  })
  const due = open[0]?.debt.due ?? null // dated rows come first, the earliest on top
  return {
    key: personKey(person), person, currency, balance,
    balance_iqd: Math.sign(balance) * open.reduce((s, o) => s + o.remaining_iqd, 0),
    open, due, dueInDays: due === null ? null : daysUntil(due, today),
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
export const DEBT_LET_GO_MESSAGE = 'Only a payback can be let go'
export const DEBT_MOVED_MESSAGE = 'Enter the dinars paid for a dollar debt'

export interface DebtInput {
  /** The row being edited. It keeps its place in the list and, in dollars, the rate it was saved with. */
  existing?: Debt
  date: string
  person: string
  type: DebtType
  amount: number
  currency: Currency
  due: string | null
  /** 'everyday', a savings place's id, or '' when no money he holds changed. A debt let go is always ''. */
  paid_from: string
  let_go?: boolean
  note: string
  usdToIqd: number | null
  /** For a dollar debt paid in dinars: the dinars that really moved. The amount stays in dollars, as what it clears. */
  iqdMoved?: number
}

/**
 * The rate a debt is saved with, or null when there is none. The rate that moved dinars imply is kept unrounded:
 * amount × rate then gives back exactly those dinars, here, on a later edit and when a pull recalculates amount_iqd.
 */
export function debtRate({ amount, currency, existing, iqdMoved, usdToIqd }: Pick<DebtInput, 'amount' | 'currency' | 'existing' | 'iqdMoved' | 'usdToIqd'>): number | null {
  if (currency === 'IQD') return 1
  const rate = iqdMoved !== undefined ? roundMoney(iqdMoved, 'IQD') / roundMoney(amount, 'USD') : existing?.currency === 'USD' ? existing.fx_rate : usdToIqd
  return rate !== null && rate > 0 ? rate : null
}

/** The one place a debt is written: checks it, works out the rate and the IQD value, and saves it. */
export async function recordDebt(input: DebtInput): Promise<Debt> {
  const { existing, date, type, currency, due, let_go = false } = input
  const person = input.person.trim()
  const amount = roundMoney(input.amount, currency)
  const moved = input.iqdMoved === undefined ? null : roundMoney(input.iqdMoved, 'IQD')
  const positive = (n: number) => Number.isFinite(n) && n > 0
  const payback = type === 'got_back' || type === 'paid_back'
  if (!person) throw new Error(DEBT_PERSON_MESSAGE)
  if (!positive(amount)) throw new Error(DEBT_AMOUNT_MESSAGE)
  if (due !== null && payback) throw new Error(DEBT_DUE_MESSAGE)
  if (let_go && !payback) throw new Error(DEBT_LET_GO_MESSAGE)
  if (moved !== null && (currency !== 'USD' || !positive(moved))) throw new Error(DEBT_MOVED_MESSAGE)

  const paid_from = let_go ? '' : input.paid_from
  const fx_rate = currency === 'IQD' ? rateForDinars(await db.savings.get(paid_from), existing?.fx_rate, input.usdToIqd) : debtRate(input)
  if (fx_rate === null) throw new Error(RATE_MESSAGE)
  return saveRecord('debts', {
    ...(existing && { id: existing.id }),
    date, person, type, amount, currency, fx_rate, amount_iqd: toIqd(amount, currency, fx_rate),
    due, paid_from, let_go, note: input.note.trim(),
  })
}

/** Whether someone else already has this name, so renaming to it would join the two. A new spelling of his own is fine. */
export function isNameTaken(debts: Debt[], fromKey: string, newName: string): boolean {
  const key = personKey(newName)
  return key !== fromKey && debts.some((d) => !d.deleted && personKey(d.person) === key)
}

/** Rewrites the name on all of a person's rows. A name someone else has joins the two: ask first (isNameTaken). */
export async function renamePerson(fromKey: string, newName: string): Promise<void> {
  const person = newName.trim()
  if (!person) throw new Error(DEBT_PERSON_MESSAGE)
  await db.transaction('rw', db.debts, async () => {
    const rows = await db.debts.filter((d) => !d.deleted && personKey(d.person) === fromKey).toArray()
    const updated_at = new Date().toISOString()
    await db.debts.bulkPut(rows.map((d) => ({ ...d, person, sync_status: 'pending' as const, updated_at })))
  })
}
