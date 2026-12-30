import { db } from '../db/db'
import { type Budget, CATEGORIES, type Receipt } from '../domain/types'
import { loadSettings } from '../settings'

/*
 * A Google script from before categories could be added knows only the eight. It stores a row with another category and then
 * leaves it out of every answer, so a pull would take a purchase in it off the phone. Such rows wait here, as pending, until an
 * answer of the script has the list of categories in it (Settings.ownCategories). Then they go out by themselves.
 */

const EIGHT = new Set<string>(CATEGORIES)

/** Whether a payment, a budget or a change to the categories themselves has to wait. The row of a deleted payment can always go. */
export const waitsForCategories = (r: object): boolean =>
  !loadSettings().ownCategories && ('category' in r ? !EIGHT.has(r.category as string) && !('deleted' in r && r.deleted) : 'icon' in r)

/** The receipts without those that have to wait: the ones with an item in a category the script may not know. */
export async function sendable(receipts: Receipt[]): Promise<Receipt[]> {
  if (loadSettings().ownCategories) return receipts
  const wait = new Set((await db.items.where('category').noneOf([...EIGHT]).toArray()).map((i) => i.receipt_id))
  return receipts.filter((r) => r.deleted || !wait.has(r.id))
}

/** What waits, in words, or null when nothing does. */
export async function whatWaits(): Promise<string | null> {
  const pending = (table: 'receipts' | 'recurring' | 'budgets' | 'categories') => db.table<Receipt | Budget>(table).where('sync_status').equals('pending').toArray()
  const [receipts, payments, budgets, categories] = await Promise.all([pending('receipts'), pending('recurring'), pending('budgets'), pending('categories')])
  const kept = receipts.length - (await sendable(receipts as Receipt[])).length
  if (kept > 0 || [...payments, ...budgets].some(waitsForCategories)) return 'new categories (with what you put in them)'
  return categories.some(waitsForCategories) ? 'changes to categories' : null
}
