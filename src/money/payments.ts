import { db } from '../db/db'
import { saveRecord } from '../db/records'
import { deleteReceipt, saveReceipt } from '../db/repo'
import type { Receipt, Recurring } from '../domain/types'
import { completeDraft } from '../domain/validate'
import { loadSettings } from '../settings'
import { COUNT_TABLES } from './counts'
import { RATE_MESSAGE } from './moves'
import { nextDueAfter } from './schedule'

const tables = () => ['receipts', 'items', 'recurring', ...COUNT_TABLES]

async function load(id: string): Promise<Recurring> {
  const r = await db.recurring.get(id)
  if (!r || r.deleted) throw new Error('Payment not found')
  return r
}

/** Saves the recurring record again with its next due date moved on (a one-time payment ends instead). */
function advance(r: Recurring) {
  const next = nextDueAfter(r)
  return saveRecord('recurring', { ...r, next_due: next ?? r.next_due, active: next !== null && r.active })
}

/** Records one payment as a receipt and moves the due date on, together. */
export async function payRecurring(id: string, opts: { amount: number; date: string; fxRate: number }): Promise<Receipt> {
  if (!Number.isFinite(opts.amount) || opts.amount <= 0) throw new Error('Check the amount')
  return db.transaction('rw', tables(), async () => {
    const r = await load(id)
    if (r.currency === 'USD' && !(Number.isFinite(opts.fxRate) && opts.fxRate > 0)) throw new Error(RATE_MESSAGE)
    const settings = loadSettings()
    const draft = completeDraft({
      store: r.name, date: opts.date, currency: r.currency, payment_method: settings.defaultPayment,
      receipt_total: null, warnings: [],
      items: [{ item: r.name, original_text: null, quantity: 1, unit: 'pc', unit_price: opts.amount, line_total: opts.amount, category: r.category }],
    }, { today: opts.date, currency: r.currency, payment_method: settings.defaultPayment })
    const receipt = await saveReceipt(draft, {
      source: 'recurring', fx_rate: r.currency === 'IQD' ? 1 : opts.fxRate, recurring_id: r.id, paid_from: r.pay_from, note: r.note,
    })
    await advance(r)
    return receipt
  })
}

/** Moves the due date on without recording anything. */
export async function skipRecurring(id: string): Promise<void> {
  await db.transaction('rw', db.recurring, async () => {
    await advance(await load(id))
  })
}

/**
 * Undo for Paid or Skip: removes the receipt that was made and puts the payment back as it was before. Both count as new
 * changes, so the Sheet follows even when it already has the payment.
 */
export async function undoPayment(before: Recurring, receiptId?: string): Promise<void> {
  await db.transaction('rw', tables(), async () => {
    if (receiptId) await deleteReceipt(receiptId)
    await db.recurring.put({ ...before, sync_status: 'pending', updated_at: new Date().toISOString() })
  })
}

export async function endRecurring(id: string): Promise<void> {
  await db.transaction('rw', db.recurring, async () => {
    await saveRecord('recurring', { ...(await load(id)), active: false })
  })
}
