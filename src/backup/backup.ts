import type { Table } from 'dexie'
import { db } from '../db/db'
import { localDate } from '../domain/dates'

/*
 * A copy of everything on the phone in one file that he can keep anywhere, without Google. It is plain text (JSON) with the
 * same names as the Sheet's columns, so it can be read without this app. Photos aren't in it: they are in Drive.
 */

const APP = 'spending-tracker'
const VERSION = 3 // 2: with the categories, and entries in ones that an older app doesn't know. 3: with trips and paydays
/** The tables whose rows stand for one entry each. A receipt's items go with it. */
const ENTRIES = ['receipts', 'budgets', 'income', 'savings', 'moves', 'recurring', 'debts', 'categories', 'trips', 'paydays'] as const
type EntryTable = (typeof ENTRIES)[number]
type AnyRow = Record<string, unknown>
type Tables = Record<EntryTable | 'items', AnyRow[]>
export interface Copy { made_at: string; tables: Tables }

const keyOf = (table: EntryTable) => (table === 'budgets' ? 'category' : 'id')
const tableOf = (table: EntryTable | 'items') => db.table(table) as Table<AnyRow, string>
const ALL = [...ENTRIES, 'items'] as const
const readAll = () => db.transaction('r', ALL.map(tableOf), async () =>
  Object.fromEntries(await Promise.all(ALL.map(async (t) => [t, await tableOf(t).toArray()]))) as Tables)

/** Works without a connection. What waits to be sent is in it too; what was deleted isn't. */
export async function makeCopy(): Promise<File> {
  const tables = await readAll()
  const kept = new Set(tables.receipts.filter((r) => !r.deleted).map((r) => r.id))
  for (const t of ENTRIES) {
    // The fields that only say where a row stands between this phone and the Sheet stay behind.
    tables[t] = tables[t].filter((r) => !r.deleted).map(({ sync_status: _s, deleted: _d, local_image: _l, ...row }) => row)
  }
  tables.items = tables.items.filter((i) => kept.has(i.receipt_id))
  const text = JSON.stringify({ app: APP, version: VERSION, made_at: new Date().toISOString(), tables }, null, 1)
  return new File([text], `Spending Tracker ${localDate()}.json`, { type: 'application/json' })
}

const isRow = (r: unknown): r is AnyRow => typeof r === 'object' && r !== null
const hasKey = (r: unknown, key: string) => isRow(r) && typeof r[key] === 'string' && r[key] !== ''

/** Reads a file made by makeCopy, or throws an Error with a message to show. */
export function readCopy(text: string): Copy {
  let copy: unknown
  try { copy = JSON.parse(text) } catch { /* the message below says it */ }
  if (!isRow(copy) || copy.app !== APP || !isRow(copy.tables)) throw new Error('This file is not a copy made by this app.')
  if (typeof copy.version !== 'number' || copy.version > VERSION) throw new Error('This copy was made by a newer version of the app. Close and open the app to update it, then try again.')
  const given = copy.tables
  const tables = {} as Tables
  for (const t of ALL) {
    const rows = given[t] ?? [] // a table that came after this copy was made
    if (!Array.isArray(rows) || !rows.every((r) => hasKey(r, t === 'items' ? 'receipt_id' : keyOf(t)) && (t !== 'items' || hasKey(r, 'id'))))
      throw new Error('This copy is damaged, so nothing was added.')
    tables[t] = rows
  }
  return { made_at: String(copy.made_at ?? ''), tables }
}

/** What the copy holds that the phone doesn't, by id. An entry that is on the phone stays as it is there. */
async function missingFrom(copy: Copy): Promise<Tables> {
  const missing = { items: [] as AnyRow[] } as Tables
  for (const t of ENTRIES) {
    const key = keyOf(t)
    const here = new Set(await tableOf(t).toCollection().primaryKeys())
    missing[t] = copy.tables[t].filter((r) => !here.has(r[key] as string))
  }
  const receipts = new Set(missing.receipts.map((r) => r.id))
  missing.items = copy.tables.items.filter((i) => receipts.has(i.receipt_id))
  return missing
}

export async function countMissing(copy: Copy): Promise<number> {
  const missing = await missingFrom(copy)
  return ENTRIES.reduce((n, t) => n + missing[t].length, 0)
}

/** Adds what is missing and marks it to be sent, so the Sheet gets it back too. Returns how many entries were added. */
export async function addMissing(copy: Copy): Promise<number> {
  return db.transaction('rw', ALL.map(tableOf), async () => {
    const missing = await missingFrom(copy)
    let added = 0
    for (const t of ENTRIES) {
      const phoneOnly = { sync_status: 'pending', ...(t !== 'budgets' && { deleted: false }), ...(t === 'receipts' && { local_image: null }) }
      await tableOf(t).bulkAdd(missing[t].map((r) => ({ ...r, ...phoneOnly })))
      added += missing[t].length
    }
    await tableOf('items').bulkPut(missing.items)
    return added
  })
}
