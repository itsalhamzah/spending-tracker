import { toIqd } from '../domain/money'
import type { Budget, Category, Item, ParsedDraft, Receipt, Source } from '../domain/types'
import { itemsTotal } from '../domain/validate'
import { db } from './db'

export interface SaveMeta {
  id?: string
  source: Source
  fx_rate: number
  note?: string
  local_image?: Blob | null
  paid_from?: string
  recurring_id?: string | null
}

/**
 * Creates a receipt, or replaces the one with `meta.id`, in one transaction.
 * The draft must already be completed (see completeDraft). Old item rows are replaced with new ones.
 */
export async function saveReceipt(draft: ParsedDraft, meta: SaveMeta): Promise<Receipt> {
  const { date, currency, payment_method } = draft
  if (!date || !currency || !payment_method ||
      draft.items.some((i) => i.quantity == null || i.unit_price == null || i.line_total == null))
    throw new Error('saveReceipt needs a completed draft')

  return db.transaction('rw', db.receipts, db.items, async () => {
    const id = meta.id ?? crypto.randomUUID()
    const existing = meta.id ? await db.receipts.get(meta.id) : undefined
    const now = new Date().toISOString()
    const fx_rate = currency === 'IQD' ? 1 : meta.fx_rate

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
      paid_from: meta.paid_from ?? existing?.paid_from ?? 'everyday',
      recurring_id: meta.recurring_id !== undefined ? meta.recurring_id : (existing?.recurring_id ?? null),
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
    return receipt
  })
}

/** Removes the items and keeps the receipt as a deletion marker until the Sheet confirms it. */
export async function deleteReceipt(id: string): Promise<void> {
  await db.transaction('rw', db.receipts, db.items, async () => {
    const receipt = await db.receipts.get(id)
    if (!receipt) return
    await db.items.where('receipt_id').equals(id).delete()
    await db.receipts.put({
      ...receipt,
      deleted: true,
      sync_status: 'pending',
      local_image: null,
      updated_at: new Date().toISOString(),
    })
  })
}

/** Undo for deleteReceipt: the receipt, its items and its photo go back as they were, also after the Sheet dropped them. */
export async function restoreReceipt({ receipt, items }: { receipt: Receipt; items: Item[] }): Promise<void> {
  await db.transaction('rw', db.receipts, db.items, async () => {
    await db.items.where('receipt_id').equals(receipt.id).delete()
    await db.receipts.put({ ...receipt, deleted: false, sync_status: 'pending', updated_at: new Date().toISOString() })
    await db.items.bulkPut(items)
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

/** Receipts that aren't deleted: newest date first, then most recently created. */
export async function listReceipts(): Promise<Receipt[]> {
  const receipts = await db.receipts.filter((r) => !r.deleted).toArray()
  return receipts.sort((a, b) => desc(a.date, b.date) || desc(a.created_at, b.created_at))
}

/** Items dated from `from` to `to`, both included (YYYY-MM-DD). */
export async function itemsBetween(from: string, to: string): Promise<Item[]> {
  return db.items.where('date').between(from, to, true, true).toArray()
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
  const names = (await db.items.orderBy('item').keys()) as string[]
  return mostFrequent(names, limit)
}

/** Lower-case item name → category of its most recent item (by date, then updated_at). */
export async function categoryHistory(): Promise<Map<string, Category>> {
  const items = await db.items.toArray()
  items.sort((a, b) => a.date.localeCompare(b.date) || a.updated_at.localeCompare(b.updated_at))
  const map = new Map<string, Category>()
  for (const i of items) map.set(i.item.trim().toLowerCase(), i.category)
  return map
}

export async function knownStores(limit = 100): Promise<string[]> {
  const receipts = await db.receipts.filter((r) => !r.deleted).toArray()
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
