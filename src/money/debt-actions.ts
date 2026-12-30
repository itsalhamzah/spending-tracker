import { db } from '../db/db'
import { deleteRecord, restoreRecord } from '../db/records'
import { formatAmount, roundMoney } from '../domain/money'
import type { Currency, Debt, DebtType, Move } from '../domain/types'
import { COUNT_TABLES } from './counts'
import { balanceWith, type DebtInput, type PersonBalance, personBalances, personKey, recordDebt } from './debts'
import { daysUntil } from './schedule'

// What the debt screens and the entry box do: what a payback should write, letting go, deleting, and undoing each.

/** Every write here can change a count too (counts.ts). */
const TABLES = ['debts', ...COUNT_TABLES]

const isPayback = (type: DebtType) => type === 'got_back' || type === 'paid_back'

/** What he is asked when a payback doesn't fit: more than is owed, or nothing owed at all. */
export interface PaybackQuestion {
  kind: 'too_much' | 'nothing_owed'
  owed: number
  extra: number // what is paid above `owed`
}
/** 'owe': the rest is owed the other way. 'keep': the rest is dropped. 'older': the debt was there, but not in the app. */
export type PaybackAnswer = 'owe' | 'keep' | 'older'

export interface DebtPlan {
  before: number // what is left with this person without this row: above 0 they owe him
  after: number
  question: PaybackQuestion | null
  extra?: Debt // the row that dropped the rest of this payback before this edit, and no longer fits
}

/**
 * The row that dropped the rest of a payback, when he said it was to keep: saved with it, one millisecond later. Without
 * the payback it makes no sense, so it is changed and deleted together with it.
 */
export function extraOf(payback: Debt, debts: Debt[]): Debt | undefined {
  if (!isPayback(payback.type) || payback.let_go) return undefined
  const at = Date.parse(payback.created_at)
  return debts.find((d) => !d.deleted && d.let_go && d.type !== payback.type && d.currency === payback.currency
    && personKey(d.person) === personKey(payback.person) && Date.parse(d.created_at) === at + 1)
}

/** Where a debt would leave him with this person, and whether to ask about it first. */
export function planDebt(debts: Debt[], input: Pick<DebtInput, 'existing' | 'person' | 'type' | 'amount' | 'currency' | 'let_go'>): DebtPlan {
  const { existing, person, type, currency } = input
  const amount = roundMoney(input.amount, currency)
  // A new note or date on a payback that was already asked about doesn't ask again.
  const same = !!existing && existing.type === type && existing.amount === amount && existing.currency === currency && personKey(existing.person) === personKey(person)
  const extra = existing && !same ? extraOf(existing, debts) : undefined
  const before = balanceWith(debts.filter((d) => d.id !== existing?.id && d.id !== extra?.id), person, currency)
  const after = roundMoney(before + (type === 'lent' || type === 'paid_back' ? amount : -amount), currency)
  const owed = Math.max(type === 'got_back' ? before : -before, 0)
  const fits = !isPayback(type) || input.let_go || same || amount <= owed
  return { before, after, question: fits ? null : { kind: owed > 0 ? 'too_much' : 'nothing_owed', owed, extra: roundMoney(amount - owed, currency) }, ...(extra && { extra }) }
}

/** Puts rows back as they were, and removes the ones that were added. */
async function putBack(changed: Debt[], added: string[] = []): Promise<void> {
  await db.transaction('rw', TABLES, async () => {
    for (const d of changed) await restoreRecord('debts', d)
    for (const id of added) await deleteRecord('debts', id)
  })
}

/** A moment just before or after another, so rows of the same day keep their order. */
function shifted(at: string, ms: number): string {
  const time = Date.parse(at)
  return Number.isNaN(time) ? at : new Date(time + ms).toISOString() // the Sheet's owner may have typed over it
}

/** Saves a debt, new or edited, with the row his answer calls for. All of it is saved, or none; Undo takes back all of it. */
export async function saveDebt(input: DebtInput, answer: PaybackAnswer = 'owe'): Promise<{ saved: Debt; undo: () => Promise<void> }> {
  return db.transaction('rw', TABLES, async () => {
    const debts = await db.debts.toArray()
    const { question, extra: outdated } = planDebt(debts, input)
    const kept = input.existing && !outdated ? extraOf(input.existing, debts) : undefined
    const changed = [input.existing, outdated, kept].filter((d) => d !== undefined)
    const added: string[] = []

    const saved = await recordDebt(input)
    if (!input.existing) added.push(saved.id)
    if (outdated) await deleteRecord('debts', outdated.id)
    if (kept) await db.debts.put({ ...kept, date: saved.date, person: saved.person, updated_at: saved.updated_at, sync_status: 'pending' })

    /** A row that belongs with this one. It moves no money. */
    const beside = async (type: DebtType, amount: number, let_go: boolean, ms: number) => {
      const row = await recordDebt({
        date: saved.date, person: saved.person, type, amount, currency: saved.currency, due: null, paid_from: '', let_go, note: '', usdToIqd: saved.fx_rate,
      })
      await db.debts.put({ ...row, created_at: shifted(saved.created_at, ms) })
      added.push(row.id)
    }
    const received = saved.type === 'got_back'
    if (question && answer === 'keep') await beside(received ? 'paid_back' : 'got_back', question.extra, true, 1)
    if (question?.kind === 'nothing_owed' && answer === 'older') await beside(received ? 'lent' : 'borrowed', saved.amount, false, -1)
    return { saved, undo: () => putBack(changed, added) }
  })
}

/** Deletes a debt, and the extra that was dropped with it. Returns what undoes it. */
export async function deleteDebt(debt: Debt): Promise<() => Promise<void>> {
  return db.transaction('rw', TABLES, async () => {
    const extra = extraOf(debt, await db.debts.toArray())
    const rows = extra ? [debt, extra] : [debt]
    for (const { id } of rows) await deleteRecord('debts', id)
    return () => putBack(rows)
  })
}

/**
 * What would be left without this row, and whether that turns who owes whom around: money lent and since paid back, say,
 * would leave him owing it. Without a payback the debt is simply open again, which is what he expects.
 */
export function withoutIt(debts: Debt[], debt: Debt): { balance: number; flips: boolean } {
  const extra = extraOf(debt, debts)
  const now = balanceWith(debts, debt.person, debt.currency)
  const balance = balanceWith(debts.filter((d) => d.id !== debt.id && d.id !== extra?.id), debt.person, debt.currency)
  return { balance, flips: balance !== 0 && (now === 0 ? !isPayback(debt.type) : Math.sign(now) !== Math.sign(balance)) }
}

/** Drops what is left of these balances without any money moving. Returns what undoes it. */
export async function letGo(balances: PersonBalance[], date: string): Promise<() => Promise<void>> {
  return db.transaction('rw', TABLES, async () => {
    const added: string[] = []
    for (const { person, currency, balance, balance_iqd } of balances.filter((b) => b.balance !== 0)) {
      const row = await recordDebt({
        date, person, type: balance > 0 ? 'got_back' : 'paid_back', amount: Math.abs(balance), currency, due: null, paid_from: '', let_go: true, note: '',
        usdToIqd: balance_iqd / balance, // what the open rows are counted at, so it needs no rate in Settings
      })
      added.push(row.id)
    }
    return () => putBack([], added)
  })
}

/** An amount in the other currency at this rate, or null without one. */
export function convert(amount: number, from: Currency, usdToIqd: number | null): number | null {
  if (usdToIqd === null || usdToIqd <= 0) return null
  return from === 'IQD' ? roundMoney(amount / usdToIqd, 'USD') : roundMoney(amount * usdToIqd, 'IQD')
}

/**
 * A payback handed over in the other currency. The row stays in the debt's own, as what it clears. For a dollar debt the
 * dinars are kept as what moved; for a dinar debt the dollars are kept in the note.
 */
export const inOtherCurrency = (input: DebtInput, handed: number): DebtInput =>
  input.currency === 'USD' ? { ...input, iqdMoved: handed } : { ...input, note: input.note.trim() || `Paid with ${formatAmount(handed, 'USD')}` }

/** Everyone he has a debt row with, once each and in their newest spelling, the most recent first. */
export function peopleOf(debts: Debt[]): Array<{ key: string; person: string }> {
  const seen = new Map<string, PersonBalance>()
  for (const p of personBalances(debts, '', null).people) if (!seen.has(p.key) || seen.get(p.key)!.lastActivity < p.lastActivity) seen.set(p.key, p)
  return [...seen.values()].sort((a, b) => (a.lastActivity < b.lastActivity ? 1 : a.lastActivity > b.lastActivity ? -1 : 0)).map(({ key, person }) => ({ key, person }))
}

/** A typed name in the spelling he already uses for that person, so "ali" doesn't rename "Ali". */
export const knownName = (debts: Debt[], typed: string) => peopleOf(debts).find((p) => p.key === personKey(typed))?.person ?? typed.trim()

/** Those with nothing open in either currency, once each, the most recent first. */
export const settledPeople = (people: PersonBalance[]) =>
  [...people].sort((a, b) => (a.lastActivity < b.lastActivity ? 1 : a.lastActivity > b.lastActivity ? -1 : 0))
    .filter((p, i, all) => all.every((q) => q.key !== p.key || q.balance === 0) && all.findIndex((q) => q.key === p.key) === i)

/** The address of a person's screen. The name may hold anything, also "/", "%" or only dots. */
export const personPath = (key: string) => `/debts/${encodeURIComponent(key).replace(/\./g, '%2E')}`

/** The day he last corrected his everyday balance, or null. Anything before it is already in that balance. */
export const lastCorrection = (moves: Move[]) =>
  moves.filter((m) => !m.deleted && m.type === 'update' && m.savings_id === null).reduce<string | null>((last, m) => (last === null || m.date > last ? m.date : last), null)

/** Where a debt's money starts out in the form: everyday money, or already counted when it is from before the correction. */
export const startsIn = (date: string, corrected: string | null): 'everyday' | '' => (corrected !== null && date < corrected ? '' : 'everyday')

export interface DebtDue {
  id: string // of the row
  key: string
  person: string
  owesHim: boolean
  amount: number // what is still open of it
  currency: Currency
  days: number // below 0 when late
}

/** Open debts due within `days` (default 30) or late, the latest first, as dueSoon does for payments. */
export const debtsDueSoon = (people: PersonBalance[], today: string, days = 30): DebtDue[] =>
  people.flatMap((p) => p.open.filter((o) => o.debt.due !== null).map((o): DebtDue => ({
    id: o.debt.id, key: p.key, person: p.person, owesHim: p.balance > 0, amount: o.remaining, currency: p.currency, days: daysUntil(o.debt.due!, today),
  }))).filter((d) => d.days <= days).sort((a, b) => a.days - b.days)
