import { toIqd } from '../domain/money'
import type { Budget, Category, Item, ParsedDraft, Receipt, Source } from '../domain/types'
import { itemsTotal } from '../domain/validate'
import { isNewer } from '../insights/habits'
import { COUNT_TABLES, keepCounts } from '../money/counts'
import { rateForDinars } from '../money/day-rate'
import { loadSettings } from '../settings'
import { db } from './db'

export interface SaveMeta {
  id?: string
  source: Source
  fx_rate: number
  note?: string
  local_image?: Blob | null
  paid_from?: string
  recurring_id?: string | null
  trip?: string // '' for none; left out, the receipt keeps the one it has
}

/** What a write to a receipt has open: its items, and the counts that had it in them (money/counts.ts). */
const RECEIPT_TABLES = ['receipts', 'items', ...COUNT_TABLES]
const counted = (before: Receipt | undefined, after: Receipt) =>
  keepCounts([{ before: before && { table: 'receipts', row: before }, after: { table: 'receipts', row: after } }])

/**
 * Creates a receipt, or replaces the one with `meta.id`, in one transaction.
 * The draft must already be completed (see completeDraft). Old item rows are replaced with new ones.
 */
export async function saveReceipt(draft: ParsedDraft, meta: SaveMeta): Promise<Receipt> {
  const { date, currency, payment_method } = draft
  if (!date || !currency || !payment_method ||
      draft.items.some((i) => i.quantity == null || i.unit_price == null || i.line_total == null))
    throw new Error('saveReceipt needs a completed draft')

  return db.transaction('rw', RECEIPT_TABLES, async () => {
    const id = meta.id ?? crypto.randomUUID()
    const existing = meta.id ? await db.receipts.get(meta.id) : undefined
    const now = new Date().toISOString()
    const paid_from = meta.paid_from ?? existing?.paid_from ?? 'everyday'
    const fx_rate = currency === 'IQD' ? rateForDinars(await db.savings.get(paid_from), existing?.fx_rate, loadSettings().usdToIqd) : meta.fx_rate

    const trip = meta.trip ?? existing?.trip
    const receipt: Receipt = {
      id,
      date,
      store: (draft.store ?? '').trim(),
      currency,
      fx_rate,
      payment_method,
      items_total: itemsTotal(draft.items, currency),
      receipt_total: draft.receipt_total,
      source: meta.source,
      // A newly attached file replaces the Drive image: clear the old link so the upload is not skipped.
      receipt_image: meta.local_image ? null : (existing?.receipt_image ?? null),
      note: meta.note ?? existing?.note ?? '',
      paid_from,
      recurring_id: meta.recurring_id !== undefined ? meta.recurring_id : (existing?.recurring_id ?? null),
      ...(trip && { trip }),
      created_at: existing?.created_at ?? now,
      updated_at: now,
      sync_status: 'pending',
      deleted: false,
      local_image: meta.local_image !== undefined ? meta.local_image : (existing?.local_image ?? null),
    }

    const items: Item[] = draft.items.map((d, line) => ({
      id: crypto.randomUUID(),
      receipt_id: id,
      date,
      store: receipt.store,
      category: d.category,
      item: d.item.trim(),
      original_text: d.original_text?.trim() || null,
      quantity: d.quantity!,
      unit: d.unit,
      unit_price: d.unit_price!,
      line_total: d.line_total!,
      currency,
      amount_iqd: toIqd(d.line_total!, currency, fx_rate),
      payment_method,
      receipt_image: receipt.receipt_image,
      updated_at: now,
      line,
    }))

    await db.items.where('receipt_id').equals(id).delete()
    await db.receipts.put(receipt)
    await db.items.bulkPut(items)
    await counted(existing, receipt)
    return receipt
  })
}

/** Removes the items and keeps the receipt as a deletion marker until the Sheet confirms it. */
export async function deleteReceipt(id: string): Promise<void> {
  await db.transaction('rw', RECEIPT_TABLES, async () => {
    const receipt = await db.receipts.get(id)
    if (!receipt) return
    await db.items.where('receipt_id').equals(id).delete()
    const deleted: Receipt = {
      ...receipt,
      deleted: true,
      sync_status: 'pending',
      local_image: null,
      updated_at: new Date().toISOString(),
    }
    await db.receipts.put(deleted)
    await counted(receipt, deleted)
  })
}

/** Undo for deleteReceipt: the receipt, its items and its photo go back as they were, also after the Sheet dropped them. */
export async function restoreReceipt({ receipt, items }: { receipt: Receipt; items: Item[] }): Promise<void> {
  await db.transaction('rw', RECEIPT_TABLES, async () => {
    const now = await db.receipts.get(receipt.id)
    const restored: Receipt = { ...receipt, deleted: false, sync_status: 'pending', updated_at: new Date().toISOString() }
    await db.items.where('receipt_id').equals(receipt.id).delete()
    await db.receipts.put(restored)
    await db.items.bulkPut(items)
    await counted(now, restored)
  })
}

export async function getReceipt(id: string): Promise<{ receipt: Receipt; items: Item[] } | undefined> {
  return db.transaction('r', db.receipts, db.items, async () => {
    const receipt = await db.receipts.get(id)
    if (!receipt || receipt.deleted) return undefined
    const items = await db.items.where('receipt_id').equals(id).toArray()
    items.sort((a, b) => a.line - b.line)
    return { receipt, items }
  })
}

const desc = (a: string, b: string) => (a < b ? 1 : a > b ? -1 : 0)

/**
 * Receipts that aren't deleted, in no useful order. Here and in listRecords the whole table is read and then filtered:
 * a filter inside the query makes the database hand over the rows one by one, which takes about twice as long.
 */
const keptReceipts = async () => (await db.receipts.toArray()).filter((r) => !r.deleted)

/** Receipts that aren't deleted: newest date first, then most recently created. */
export async function listReceipts(): Promise<Receipt[]> {
  const receipts = await keptReceipts()
  return receipts.sort((a, b) => desc(a.date, b.date) || desc(a.created_at, b.created_at))
}

/** Items dated from `from` to `to`, both included (YYYY-MM-DD). */
export async function itemsBetween(from: string, to: string): Promise<Item[]> {
  return db.items.where('date').between(from, to, true, true).toArray()
}

/** Ids of the receipts dated from `from` to `to` that paid a regular payment. An item has the date of its receipt. */
export async function paymentsBetween(from: string, to: string): Promise<Set<string>> {
  const receipts = await db.receipts.where('date').between(from, to, true, true).toArray()
  return new Set(receipts.filter((r) => !r.deleted && r.recurring_id).map((r) => r.id))
}

function mostFrequent(names: Iterable<string>, limit: number): string[] {
  const counts = new Map<string, number>()
  for (const name of names) if (name) counts.set(name, (counts.get(name) ?? 0) + 1)
  return [...counts]
    .sort(([a, x], [b, y]) => y - x || (a < b ? -1 : a > b ? 1 : 0))
    .slice(0, limit)
    .map(([name]) => name)
}

export async function knownItemNames(limit = 300): Promise<string[]> {
  return mostFrequent((await db.items.toArray()).map((i) => i.item), limit)
}

/** Lower-case item name → category of its most recent item (by date, then updated_at). */
export async function categoryHistory(): Promise<Map<string, Category>> {
  const latest = new Map<string, Item>()
  for (const i of await db.items.toArray()) {
    const name = i.item.trim().toLowerCase()
    const before = latest.get(name)
    if (!before || !isNewer(before, i)) latest.set(name, i)
  }
  return new Map([...latest].map(([name, i]) => [name, i.category]))
}

export async function knownStores(limit = 100): Promise<string[]> {
  const receipts = await keptReceipts()
  return mostFrequent(receipts.map((r) => r.store), limit)
}

export async function setBudget(category: Category, monthlyLimitIqd: number): Promise<void> {
  await db.budgets.put({
    category,
    monthly_limit_iqd: Math.round(monthlyLimitIqd),
    updated_at: new Date().toISOString(),
    sync_status: 'pending',
  })
}

export async function listBudgets(): Promise<Budget[]> {
  return db.budgets.toArray()
}
