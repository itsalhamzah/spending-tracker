import type { Table } from 'dexie'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { addDays } from '../domain/dates'
import { type Added, lastDayAdded, QUIET_AFTER, type QuietDays, quietDays } from '../entry/quiet'
import { useSettings } from './useSettings'
import { useToday } from './useToday'

const TABLES = ['receipts', 'income', 'moves', 'debts']

/**
 * The day something was last added. No index says when a row was made, only which day it is for. So the rows of the last days
 * are read first, and on most days that settles it. Everything is read only after some days without an entry for them.
 */
async function lastAdded(today: string): Promise<string | null> {
  const read = async (rows: (table: Table<Added, string>) => Promise<Added[]>) =>
    lastDayAdded((await Promise.all(TABLES.map((name) => rows(db.table(name))))).flat(), today)
  const from = addDays(today, 1 - QUIET_AFTER)
  const recent = await read((table) => table.where('date').aboveOrEqual(from).toArray())
  return recent !== null && recent >= from ? recent : read((table) => table.toArray())
}

/** Whether nothing was added for some days: null when there is nothing to say, undefined until that is known. */
export function useQuietDays(): QuietDays | null | undefined {
  const today = useToday()
  const { nothingUntil } = useSettings()
  const last = useLiveQuery(() => lastAdded(today), [today])
  return last === undefined ? undefined : quietDays(last, nothingUntil, today)
}
