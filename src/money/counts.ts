import { db } from '../db/db'
import { localDate, shortDate } from '../domain/dates'
import { roundMoney, toIqd } from '../domain/money'
import type { Move, SavingsPlace } from '../domain/types'
import { loadSettings } from '../settings'
import { effectsOf, type Entry, EVERYDAY } from './pots'

/*
 * A count is a balance that was looked up by hand: the cash, or what the bank says. It is saved as an `update` move with the
 * difference from what the app thought. Right after a count the balance is what was counted, and that stays so when an entry
 * from before it is corrected, added late or deleted: the money was already in what was counted. So the count changes by as
 * much, the other way, and what it says is missing changes with it. Rows that come from the Sheet never change a count.
 */

/** One entry as it was and as it is now. Without `before` it is new, without `after` it is deleted. */
export interface Change { before?: Entry; after?: Entry }

export interface CountPlan {
  by: Map<string, number> // how much each count changes, by its id and in its pot's currency
  net: Map<string, number> // what the balance of each pot changes by in the end
  stays: Map<string, Move> // the pots that would have changed without their count, with that count
}

/** The tables a write has to have open for keepCounts, besides its own. */
export const COUNT_TABLES = ['moves', 'savings'] as const

const isCount = (m: Move) => m.type === 'update' && !m.deleted
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
const potOf = (count: Move) => count.savings_id ?? EVERYDAY

/**
 * Whether the count had this entry in it. A debt written down after the count is only in it when that is said ("Already
 * counted"): with a place chosen, the money moves now.
 */
const comesBefore = ({ table, row }: Entry, count: Move): boolean =>
  row.created_at < count.created_at ? row.date <= count.date : table !== 'debts' && row.date < count.date

/** What these changes do to the counts after them. The first count after an entry takes it in, so every later one stays right too. */
export function planCounts(changes: Change[], moves: Move[], places: SavingsPlace[], usdToIqd: number | null): CountPlan {
  const counts = moves.filter(isCount).sort((a, b) => cmp(a.date, b.date) || cmp(a.created_at, b.created_at))
  const plan: CountPlan = { by: new Map(), net: new Map(), stays: new Map() }
  const add = (to: Map<string, number>, key: string, amount: number, pot: string) => {
    const currency = places.find((p) => p.id === pot)?.currency ?? 'IQD'
    to.set(key, roundMoney((to.get(key) ?? 0) + amount, currency))
  }
  for (const { before, after } of changes) {
    for (const [entry, sign] of [[before, -1], [after, 1]] as const) {
      if (!entry) continue
      for (const { pot, amount } of effectsOf(entry, places, usdToIqd)) {
        const count = counts.find((c) => potOf(c) === pot && comesBefore(entry, c))
        if (count) add(plan.by, count.id, -sign * amount, pot)
        add(plan.net, pot, count ? 0 : sign * amount, pot)
      }
    }
  }
  for (const c of counts) if (plan.by.get(c.id) && plan.net.get(potOf(c)) === 0) plan.stays.set(potOf(c), c)
  return plan
}

/** A count changed by an amount in its pot's currency. Everyday money is counted in dinars. */
function changedBy(count: Move, by: number): Move {
  if (count.savings_id === null) {
    const iqd = count.amount_iqd + by
    return { ...count, amount: iqd, amount_iqd: iqd, currency: 'IQD', fx_rate: 1 }
  }
  const amount = roundMoney(count.amount + by, count.currency)
  return { ...count, amount, amount_iqd: toIqd(amount, count.currency, count.fx_rate) }
}

const read = async () => ({ moves: await db.moves.toArray(), places: await db.savings.toArray(), usdToIqd: loadSettings().usdToIqd })

/** Corrects the counts that had these entries in them. Call it in the transaction that writes the entries, with COUNT_TABLES in it. */
export async function keepCounts(changes: Change[]): Promise<void> {
  const { moves, places, usdToIqd } = await read()
  const { by } = planCounts(changes, moves, places, usdToIqd)
  const updated_at = new Date().toISOString()
  const changed = moves.filter((m) => by.get(m.id)).map((m) => ({ ...changedBy(m, by.get(m.id)!), updated_at, sync_status: 'pending' as const }))
  if (changed.length) await db.moves.bulkPut(changed)
}

/** For each pot that stays as it was because of a count, the name of the place, or null for everyday money, and why. */
export function whyStays({ stays }: CountPlan, places: SavingsPlace[], today: string): Array<{ place: string | null; why: string }> {
  return [...stays].map(([pot, { date }]) => {
    const when = date === today ? 'today' : `on ${shortDate(date, today)}`
    return pot === EVERYDAY ? { place: null, why: `stays the same: you counted it ${when}` }
      : { place: places.find((p) => p.id === pot)?.name ?? 'Savings', why: `stays the same: you updated its balance ${when}` }
  })
}

/**
 * Why a balance didn't move with what has just been saved or deleted, for the message about it: "Everyday money stays the
 * same: you counted it on 5 Dec." Undefined when there is nothing to explain, or when it can't be read: the entry is saved by then.
 */
export async function whyItStays(change: Change): Promise<string | undefined> {
  try {
    const { moves, places, usdToIqd } = await read()
    const all = whyStays(planCounts([change], moves, places, usdToIqd), places, localDate())
    return all.map(({ place, why }) => `${place ?? 'Everyday money'} ${why}.`).join(' ') || undefined
  } catch {
    return undefined
  }
}
