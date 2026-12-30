import { db } from '../db/db'
import type { Move, Receipt, SavingsPlace } from '../domain/types'
import { loadSettings } from '../settings'
import { type Change, COUNT_TABLES, type CountPlan, keepCounts, planCounts } from './counts'
import { rateForDinars } from './day-rate'
import { methodOf } from './paid-from'
import { EVERYDAY } from './pots'

/*
 * Before a purchase said where it was paid from, one by Qi Card was taken from everyday money, and the place "QI Card" never
 * went down. This finds those of a place and moves them there together, when asked to.
 */

/**
 * The purchases by a place's way of paying that were taken from everyday money, in the order given. Not the regular
 * payments: those have always had a "Paid from" of their own.
 */
export function oldPurchases(place: SavingsPlace, receipts: Receipt[]): Receipt[] {
  const method = methodOf(place)
  return method === null ? [] : receipts.filter((r) => !r.deleted && r.payment_method === method && r.paid_from === EVERYDAY && !r.recurring_id)
}

const change = (before: Receipt, after: Receipt): Change => ({ before: { table: 'receipts', row: before }, after: { table: 'receipts', row: after } })
const movedTo = (place: SavingsPlace, r: Receipt, usdToIqd: number | null): Receipt =>
  ({ ...r, paid_from: place.id, fx_rate: r.currency === 'IQD' ? rateForDinars(place, r.fx_rate, usdToIqd) : r.fx_rate })

/** What moving them would do to the balances and the counts. Throws without a dollar rate that is needed. */
export function planOldPurchases(place: SavingsPlace, chosen: Receipt[], moves: Move[], places: SavingsPlace[], usdToIqd: number | null): CountPlan {
  return planCounts(chosen.map((r) => change(r, movedTo(place, r, usdToIqd))), moves, places, usdToIqd)
}

/** Rewrites purchases as they are now, together with the counts that had them in them. Returns them as they were. */
async function rewrite(ids: string[], to: (r: Receipt) => Receipt | null): Promise<Receipt[]> {
  return db.transaction('rw', ['receipts', ...COUNT_TABLES], async () => {
    const updated_at = new Date().toISOString()
    const changes = (await db.receipts.bulkGet(ids)).flatMap((r) => {
      const next = r && !r.deleted ? to(r) : null
      return r && next ? [{ before: r, after: { ...next, updated_at, sync_status: 'pending' as const } }] : []
    })
    await db.receipts.bulkPut(changes.map((c) => c.after))
    await keepCounts(changes.map((c) => change(c.before, c.after)))
    return changes.map((c) => c.before)
  })
}

/** Takes these purchases from the place instead of from everyday money, all or none. One that was changed meanwhile is left alone. */
export async function moveOldPurchases(place: SavingsPlace, ids: string[]): Promise<{ moved: number; undo: () => Promise<void> }> {
  const { usdToIqd } = loadSettings()
  const before = await rewrite(ids, (r) => (oldPurchases(place, [r]).length ? movedTo(place, r, usdToIqd) : null))
  const rates = new Map(before.map((r) => [r.id, r.fx_rate]))
  return {
    moved: before.length,
    undo: async () => { await rewrite([...rates.keys()], (r) => (r.paid_from === place.id ? { ...r, paid_from: EVERYDAY, fx_rate: rates.get(r.id)! } : null)) },
  }
}

/** Money moved by hand from the place to everyday money since a day, in the place's currency: it may have been for these purchases. */
export const movedBack = (place: SavingsPlace, moves: Move[], since: string): number =>
  moves.filter((m) => !m.deleted && m.type === 'from_savings' && m.savings_id === place.id && m.date >= since).reduce((sum, m) => sum + m.amount, 0)
