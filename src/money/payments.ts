import { db } from '../db/db'
import { saveRecord } from '../db/records'
import { deleteReceipt, restoreReceipt, saveReceipt } from '../db/repo'
import type { Item, Receipt, Recurring } from '../domain/types'
import { completeDraft } from '../domain/validate'
import { loadSettings } from '../settings'
import { COUNT_TABLES } from './counts'
import { type DueChange, dueChange } from './due-again'
import { RATE_MESSAGE } from './moves'
import { pastPayments } from './past-payments'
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

/**
 * Deletes a receipt. If it paid a regular payment, that is due again when this was the payment that moved its date. Where
 * that isn't certain the answer has kind 'ask', and nothing is deleted until `dueAgain` says it. Null: no payment to put back.
 */
export async function removeReceipt(receipt: Receipt, dueAgain?: boolean): Promise<DueChange | null> {
  return db.transaction('rw', tables(), async () => {
    let change: DueChange | null = null
    if (receipt.recurring_id) {
      const others = (await pastPayments(receipt.recurring_id)).filter((r) => r.id !== receipt.id)
      change = dueChange(receipt, others, await db.recurring.get(receipt.recurring_id))
    }
    if (change?.kind === 'ask') {
      if (dueAgain === undefined) return change
      change = dueAgain ? { ...change, kind: 'back' } : { ...change, kind: 'stays', due: change.payment.next_due }
    }
    await deleteReceipt(receipt.id)
    if (change?.kind === 'back') await saveRecord('recurring', { ...change.payment, next_due: change.due, active: true })
    return change
  })
}

/** Undo for removeReceipt: the receipt comes back and the due date moves on again. The rest of the payment stays as it is by now. */
export async function undoRemove(before: { receipt: Receipt; items: Item[] }, change: DueChange | null): Promise<void> {
  await db.transaction('rw', tables(), async () => {
    await restoreReceipt(before)
    if (change?.kind !== 'back') return
    const { id, next_due, active } = change.payment
    const now = await db.recurring.get(id)
    if (now && !now.deleted) await saveRecord('recurring', { ...now, next_due, active })
  })
}
