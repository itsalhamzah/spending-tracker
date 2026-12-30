import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'

/** Everything saved on the phone but not yet in the Sheet: receipts, budgets and the record tables, deletions included. */
export function usePendingCount(): number {
  return useLiveQuery(async () => {
    const counts = await Promise.all(
      [db.receipts, db.budgets, db.income, db.savings, db.moves, db.recurring, db.debts, db.categories, db.trips, db.paydays].map((t) => t.where('sync_status').equals('pending').count()),
    )
    return counts.reduce((a, b) => a + b, 0)
  }, [], 0)
}
