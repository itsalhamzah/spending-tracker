import { db } from '../db/db'
import type { Category, Item } from '../domain/types'

/** An item's own category can be put right for all the times it was bought, not only from now on. */

const named = (name: string) => { const key = name.trim().toLowerCase(); return (i: Item) => i.item.trim().toLowerCase() === key }

/** The names of what was bought in other categories, the most frequent first. */
export async function namesOutside(category: Category): Promise<string[]> {
  const counts = new Map<string, { name: string; n: number }>()
  for (const i of await db.items.toArray()) {
    if (i.category === category) continue
    const key = i.item.trim().toLowerCase()
    counts.set(key, { name: i.item.trim(), n: (counts.get(key)?.n ?? 0) + 1 })
  }
  return [...counts.values()].sort((a, b) => b.n - a.n || (a.name < b.name ? -1 : 1)).map((c) => c.name)
}

export const pastOf = async (name: string, category: Category): Promise<Item[]> =>
  (await db.items.toArray()).filter((i) => i.category !== category && named(name)(i))

/** Gives items, by id, the category in `wanted`. Their receipts are sent again; prices, days and everything else stay. */
async function setCategories(wanted: Map<string, Category>): Promise<void> {
  await db.transaction('rw', db.receipts, db.items, async () => {
    const now = new Date().toISOString()
    // One that was edited or deleted meanwhile has other items, and is left alone.
    const items = (await db.items.bulkGet([...wanted.keys()])).filter((i) => i !== undefined)
    await db.items.bulkPut(items.map((i) => ({ ...i, category: wanted.get(i.id)!, updated_at: now })))
    const receipts = (await db.receipts.bulkGet([...new Set(items.map((i) => i.receipt_id))])).filter((r) => r !== undefined)
    await db.receipts.bulkPut(receipts.map((r) => ({ ...r, sync_status: 'pending' as const, updated_at: now })))
  })
}

/** Moves every past purchase of `name` to `category`. Returns how many moved and a function that puts each back where it was. */
export async function movePast(name: string, category: Category): Promise<{ count: number; undo: () => Promise<void> }> {
  const items = await pastOf(name, category)
  await setCategories(new Map(items.map((i) => [i.id, category])))
  return { count: items.length, undo: () => setCategories(new Map(items.map((i) => [i.id, i.category]))) }
}
