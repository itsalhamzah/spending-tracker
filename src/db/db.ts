import Dexie, { type EntityTable } from 'dexie'
import type { Budget, Capture, Item, Receipt } from '../domain/types'

export const db = new Dexie('spending') as Dexie & {
  receipts: EntityTable<Receipt, 'id'>
  items: EntityTable<Item, 'id'>
  budgets: EntityTable<Budget, 'category'>
  captures: EntityTable<Capture, 'id'>
}

// IndexedDB can't index booleans, so the `deleted` index stays empty: filter on it, never query it.
db.version(1).stores({
  receipts: 'id, date, sync_status, deleted',
  items: 'id, receipt_id, date, item, category',
  budgets: 'category, sync_status',
  captures: 'id, status, created_at',
})
