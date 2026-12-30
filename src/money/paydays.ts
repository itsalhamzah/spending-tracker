import { db } from '../db/db'
import { deleteRecord, restoreRecord, saveRecord } from '../db/records'
import { toIqd } from '../domain/money'
import type { Currency, Income, Payday } from '../domain/types'
import { COUNT_TABLES } from './counts'
import { writtenWith } from './due-again'
import { MONEY_IN, sameKind } from './income-kinds'
import { RATE_MESSAGE } from './moves'
import { addMonthsKeepingDay, daysUntil, duesWithin } from './schedule'

/*
 * Income that comes again. Nothing here adds money by itself: a payday is asked about, and becomes a row of Income only when he
 * says that it came. Each function gives back an `undo` that puts everything it wrote back as it was.
 */

/** A payday on a weekend often comes before it: it is asked about from two days ahead, and money that came then is that one. */
const EARLY = 2
/** Income this many days ahead of a payday can already be the one expected. Further off it is something else. */
const EARLIEST = 10

type Schedule = Pick<Payday, 'next_due' | 'every_months' | 'due_day'>

/** How many times it can have come by a day. */
const passed = (p: Schedule, day: string) => duesWithin(p, day, EARLY)
const comesAgain = (p: Schedule) => p.every_months > 0
/** `n` times after the one in next_due. */
const later = (p: Schedule, n: number) => addMonthsKeepingDay(p.next_due, n * p.every_months, p.due_day)

/** When it is expected again, once it came on this day or was let go on it. Null for one that comes only once. */
export const nextAfter = (p: Schedule, day: string): string | null => (comesAgain(p) ? later(p, Math.max(1, passed(p, day))) : null)

export interface PaydayDue {
  payday: Payday
  /** When it was expected: the last time, if more than one has gone by. A row for every month that was missed would only nag. */
  on: string
  /** How many before that weren't entered; the first of them was expected on next_due. */
  missed: number
}

export function dueOf(payday: Payday, today: string): PaydayDue {
  const missed = Math.max(0, passed(payday, today) - 1)
  return { payday, on: missed ? later(payday, missed) : payday.next_due, missed }
}

/** The days it was expected on and may have come: the last one, and the first that wasn't entered. */
export const daysOf = (payday: Payday, today: string): string[] => [dueOf(payday, today).on, payday.next_due]

const expects = (p: Payday, day: string, ahead: number) => p.active && !p.deleted && daysUntil(p.next_due, day) <= ahead

/** What to ask about today, the longest expected first. */
export function paydaysDue(paydays: Payday[], today: string): PaydayDue[] {
  return paydays.filter((p) => expects(p, today, EARLY)).map((p) => dueOf(p, today)).sort((a, b) => daysUntil(a.on, b.on))
}

/** The payday that income typed under Received probably is, by its name or else its kind, so that Home doesn't ask about it once more. */
export function paydayFor(paydays: Payday[], { note, kind, currency, day }: { note: string; kind: string; currency: Currency; day: string }): Payday | undefined {
  const near = paydays.filter((p) => p.currency === currency && expects(p, day, EARLIEST))
  return near.find((p) => note.trim() !== '' && sameKind(p.name, note)) ?? near.find((p) => kind !== '' && sameKind(p.kind, kind))
}

const TABLES = ['paydays', 'income', ...COUNT_TABLES]

async function load(id: string): Promise<Payday> {
  const p = await db.paydays.get(id)
  if (!p || p.deleted) throw new Error("This income isn't in the list any more")
  return p
}

/** As it was when it was shown: a second tap, or an answer on another phone, has moved it on. */
async function loadAsSeen(seen: Payday): Promise<Payday> {
  const p = await load(seen.id)
  if (p.next_due !== seen.next_due || !p.active) throw new Error('This was answered already')
  return p
}

export interface Received {
  amount: number
  currency: Currency
  date: string
  /** Dinars for a dollar; not looked at for dinars. */
  fxRate: number | null
  note: string
  kind: string // '' when it wasn't said
}
export interface Saved { income: Income; payday?: Payday; undo: () => Promise<void> }

function checked({ amount, currency, fxRate }: Received): number {
  if (!Number.isFinite(amount) || amount <= 0) throw new Error('Check the amount')
  if (currency === 'IQD') return 1
  if (fxRate === null || !(fxRate > 0)) throw new Error(RATE_MESSAGE)
  return fxRate
}

async function saveIncome(r: Received, payday_id?: string): Promise<Income> {
  const { amount, currency, date, note, kind } = r
  const fx_rate = checked(r)
  return saveRecord('income', {
    date, amount, currency, fx_rate, amount_iqd: toIqd(amount, currency, fx_rate), note: note.trim(), ...(kind && { kind }), ...(payday_id && { payday_id }),
  })
}

/** The words that income from a payday goes by: its name, unless the kind says the same. */
export const noteFrom = ({ name, kind }: Payday): string => (sameKind(name, kind) || name === MONEY_IN ? '' : name)

const undoOf = (income: Income, before: Payday | null, added?: Payday) => () => db.transaction('rw', TABLES, async () => {
  await deleteRecord('income', income.id)
  if (before) await restoreRecord('paydays', before)
  if (added) await deleteRecord('paydays', added.id)
})

/** Income that is here once. */
export async function receiveOnce(r: Received): Promise<Saved> {
  const income = await saveIncome(r)
  return { income, undo: undoOf(income, null) }
}

/** It came: adds the income and moves the payday on, both or neither. The next time expects what came now. */
export async function receivePayday(seen: Payday, r: Received): Promise<Saved> {
  return db.transaction('rw', TABLES, async () => {
    const before = await loadAsSeen(seen)
    const income = await saveIncome(r, before.id)
    const next = nextAfter(before, r.date)
    const payday = await saveRecord('paydays', { ...before, amount: r.amount, next_due: next ?? before.next_due, active: next !== null })
    return { income, payday, undo: undoOf(income, before) }
  })
}

/**
 * Adds income that will come every month from now on. Ticked again a month later it finds the payday made the first time by its
 * name, so there is never a second one that asks for the same money.
 */
export async function receiveMonthly(r: Received): Promise<Saved> {
  return db.transaction('rw', TABLES, async () => {
    const name = r.note.trim() || r.kind || MONEY_IN
    const known = (await db.paydays.toArray()).find((p) => p.active && !p.deleted && p.every_months === 1 && p.currency === r.currency && sameKind(p.name, name))
    if (known && expects(known, r.date, EARLIEST)) return receivePayday(known, r)
    if (known) {
      const income = await saveIncome(r, known.id)
      return { income, payday: known, undo: undoOf(income, null) }
    }
    const id = crypto.randomUUID()
    const income = await saveIncome(r, id)
    const due_day = Number(r.date.slice(8, 10))
    const payday = await saveRecord('paydays', {
      id, name, kind: r.kind, amount: r.amount, currency: r.currency, every_months: 1, due_day, next_due: addMonthsKeepingDay(r.date, 1, due_day), active: true,
    })
    return { income, payday, undo: undoOf(income, null, payday) }
  })
}

type Changed = Promise<{ payday: Payday; undo: () => Promise<void> }>
const change = (before: Payday, fields: Partial<Payday>): Changed => db.transaction('rw', db.paydays, async () => ({
  payday: await saveRecord('paydays', { ...before, ...fields }), undo: () => restoreRecord('paydays', before),
}))

/** Not this time: the one that is asked about is left out, with any before it, and nothing is added. */
export const skipPayday = (seen: Payday, today: string): Changed => db.transaction('rw', db.paydays, async () => {
  const before = await loadAsSeen(seen)
  const next = nextAfter(before, today)
  return change(before, next === null ? { active: false } : { next_due: next })
})

/** It doesn't come any more. What came stays. */
export const stopPayday = (id: string): Changed => db.transaction('rw', db.paydays, async () => change(await load(id), { active: false }))

/** One that was stopped comes again, from today on: what it missed isn't asked about. */
export const resumePayday = (id: string, today: string): Changed => db.transaction('rw', db.paydays, async () => {
  const before = await load(id)
  if (before.next_due >= today) return change(before, { active: true })
  return change(before, { active: true, next_due: comesAgain(before) ? later(before, duesWithin(before, today, -1)) : today })
})

/**
 * Deletes income. If saying that a payday came was the last thing that happened to it, it is expected again on that day (`again`).
 * Otherwise the payday stays as it is, and asks again at its next time.
 */
export async function removeIncome(income: Income): Promise<{ again: Payday | null; undo: () => Promise<void> }> {
  return db.transaction('rw', TABLES, async () => {
    await deleteRecord('income', income.id)
    const before = income.payday_id ? await db.paydays.get(income.payday_id) : undefined
    if (!before || before.deleted || !writtenWith(income, before) || before.active !== comesAgain(before)) return { again: null, undo: () => restoreRecord('income', income) }
    const again = await saveRecord('paydays', { ...before, active: true, next_due: comesAgain(before) ? later(before, -1) : before.next_due })
    return {
      again,
      undo: () => db.transaction('rw', TABLES, async () => {
        await restoreRecord('income', income)
        await restoreRecord('paydays', before)
      }),
    }
  })
}
