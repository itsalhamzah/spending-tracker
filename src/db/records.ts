import type { Debt, Income, Move, OwnCategory, Recurring, SavingsPlace } from '../domain/types'
import { db } from './db'

export type RecordTable = 'income' | 'savings' | 'moves' | 'recurring' | 'debts' | 'categories'
interface RecordMap {
  income: Income
  savings: SavingsPlace
  moves: Move
  recurring: Recurring
  debts: Debt
  categories: OwnCategory
}
export type RecordOf<T extends RecordTable> = RecordMap[T]
export type NewRecord<T extends RecordTable> = Omit<
  RecordOf<T>,
  'id' | 'created_at' | 'updated_at' | 'sync_status' | 'deleted'
> & { id?: string }

// One generic table handle: the record tables share the id, timestamps and sync fields used here.
type AnyRecord = RecordOf<RecordTable>
const tableOf = (table: RecordTable) => db.table<AnyRecord, string>(table)

/** Creates a record, or replaces the one with `fields.id` (keeping its created_at). It is pending afterwards. */
export async function saveRecord<T extends RecordTable>(table: T, fields: NewRecord<T>): Promise<RecordOf<T>> {
  const t = tableOf(table)
  return db.transaction('rw', t, async () => {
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
    return record
  })
}

/** Keeps the record as a deletion marker until the Sheet confirms it. */
export async function deleteRecord(table: RecordTable, id: string): Promise<void> {
  const t = tableOf(table)
  await db.transaction('rw', t, async () => {
    const record = await t.get(id)
    if (!record) return
    await t.put({ ...record, deleted: true, sync_status: 'pending', updated_at: new Date().toISOString() })
  })
}

/**
 * Undo for a deletion or a change: the record goes back as it was, with its id and created_at. It works after the Sheet
 * has confirmed the deletion too, when the row is gone from the phone; being pending, it is sent to the Sheet again.
 */
export async function restoreRecord<T extends RecordTable>(table: T, record: RecordOf<T>): Promise<void> {
  await tableOf(table).put({ ...record, deleted: false, sync_status: 'pending', updated_at: new Date().toISOString() })
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

/** Records that aren't deleted. Income, moves and debts: newest first. Savings: by name. Recurring: by next due date, then name. */
export async function listRecords<T extends RecordTable>(table: T): Promise<RecordOf<T>[]> {
  const rows = (await tableOf(table).toArray()).filter((r) => !r.deleted)
  const sorted = (compare: (a: AnyRecord, b: AnyRecord) => number) => rows.sort(compare) as RecordOf<T>[]
  if (table === 'savings')
    return sorted((a, b) => cmp((a as SavingsPlace).name, (b as SavingsPlace).name))
  if (table === 'recurring')
    return sorted((a, b) => cmp((a as Recurring).next_due, (b as Recurring).next_due) || cmp((a as Recurring).name, (b as Recurring).name))
  const dated = (r: AnyRecord) => (r as Income | Move | Debt).date
  return sorted((a, b) => cmp(dated(b), dated(a)) || cmp(b.created_at, a.created_at))
}
