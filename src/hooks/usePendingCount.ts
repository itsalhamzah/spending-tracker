import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'

/** Receipts (including deletions) and budgets saved on the phone but not yet in the Sheet. */
export function usePendingCount(): number {
  return useLiveQuery(
    async () => (await db.receipts.where('sync_status').equals('pending').count()) + (await db.budgets.where('sync_status').equals('pending').count()),
    [], 0)
}
