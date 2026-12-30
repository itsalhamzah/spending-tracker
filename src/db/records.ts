import type { Debt, Income, Move, OwnCategory, Payday, Recurring, SavingsPlace, Trip } from '../domain/types'
import { type Change, COUNT_TABLES, keepCounts } from '../money/counts'
import type { Entry } from '../money/pots'
import { db } from './db'

export type RecordTable = 'income' | 'savings' | 'moves' | 'recurring' | 'debts' | 'categories' | 'trips' | 'paydays'
interface RecordMap {
  income: Income
  savings: SavingsPlace
  moves: Move
  recurring: Recurring
  debts: Debt
  categories: OwnCategory
  trips: Trip
  paydays: Payday
}
export type RecordOf<T extends RecordTable> = RecordMap[T]
export type NewRecord<T extends RecordTable> = Omit<
  RecordOf<T>,
  'id' | 'created_at' | 'updated_at' | 'sync_status' | 'deleted'
> & { id?: string }

// One generic table handle: the record tables share the id, timestamps and sync fields used here.
type AnyRecord = RecordOf<RecordTable>
const tableOf = (table: RecordTable) => db.table<AnyRecord, string>(table)

/** Writes a record in one transaction with the counts that had it in them (money/counts.ts). */
function write<R>(table: RecordTable, action: (counted: (before: AnyRecord | undefined, after: AnyRecord) => Promise<void>) => Promise<R>): Promise<R> {
  const movesMoney = table === 'income' || table === 'moves' || table === 'debts'
  const entry = (row: AnyRecord | undefined) => row && ({ table, row } as Entry)
  return db.transaction('rw', movesMoney ? [...new Set([table, ...COUNT_TABLES])] : [table], () =>
    action(async (before, after) => { if (movesMoney) await keepCounts([{ before: entry(before), after: entry(after) } satisfies Change]) }))
}

/** Creates a record, or replaces the one with `fields.id` (keeping its created_at). It is pending afterwards. */
export async function saveRecord<T extends RecordTable>(table: T, fields: NewRecord<T>): Promise<RecordOf<T>> {
  const t = tableOf(table)
  return write(table, async (counted) => {
    const id = fields.id ?? crypto.randomUUID()
    const existing = fields.id ? await t.get(fields.id) : undefined
    const now = new Date().toISOString()
    const record = {
      ...fields,
      id,
      created_at: existing?.created_at ?? now,
      updated_at: now,
      sync_status: 'pending',
      deleted: false,
    } as RecordOf<T>
    await t.put(record)
    await counted(existing, record)
    return record
  })
}

/** Keeps the record as a deletion marker until the Sheet confirms it. */
export async function deleteRecord(table: RecordTable, id: string): Promise<void> {
  const t = tableOf(table)
  await write(table, async (counted) => {
    const record = await t.get(id)
    if (!record) return
    const deleted = { ...record, deleted: true, sync_status: 'pending' as const, updated_at: new Date().toISOString() }
    await t.put(deleted)
    await counted(record, deleted)
  })
}

/**
 * Undo for a deletion or a change: the record goes back as it was, with its id and created_at. It works after the Sheet
 * has confirmed the deletion too, when the row is gone from the phone; being pending, it is sent to the Sheet again.
 */
export async function restoreRecord<T extends RecordTable>(table: T, record: RecordOf<T>): Promise<void> {
  const t = tableOf(table)
  await write(table, async (counted) => {
    const now = await t.get(record.id)
    const restored = { ...record, deleted: false, sync_status: 'pending' as const, updated_at: new Date().toISOString() }
    await t.put(restored)
    await counted(now, restored)
  })
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

/** Records that aren't deleted. Income, moves and debts: newest first. Savings: by name. Recurring and paydays: by next due date, then name. Trips: latest first. */
export async function listRecords<T extends RecordTable>(table: T): Promise<RecordOf<T>[]> {
  const rows = (await tableOf(table).toArray()).filter((r) => !r.deleted)
  const sorted = (compare: (a: AnyRecord, b: AnyRecord) => number) => rows.sort(compare) as RecordOf<T>[]
  if (table === 'savings')
    return sorted((a, b) => cmp((a as SavingsPlace).name, (b as SavingsPlace).name))
  if (table === 'recurring' || table === 'paydays')
    return sorted((a, b) => cmp((a as Recurring | Payday).next_due, (b as Recurring | Payday).next_due) || cmp((a as Recurring | Payday).name, (b as Recurring | Payday).name))
  if (table === 'trips')
    return sorted((a, b) => cmp((b as Trip).start, (a as Trip).start) || cmp(b.created_at, a.created_at))
  const dated = (r: AnyRecord) => (r as Income | Move | Debt).date
  return sorted((a, b) => cmp(dated(b), dated(a)) || cmp(b.created_at, a.created_at))
}
