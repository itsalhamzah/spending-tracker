import Dexie, { type EntityTable } from 'dexie'
import type { Budget, Debt, Income, Item, Move, OwnCategory, Payday, Receipt, Recurring, SavingsPlace, Trip } from '../domain/types'

export const db = new Dexie('spending') as Dexie & {
  receipts: EntityTable<Receipt, 'id'>
  items: EntityTable<Item, 'id'>
  budgets: EntityTable<Budget, 'category'>
  income: EntityTable<Income, 'id'>
  savings: EntityTable<SavingsPlace, 'id'>
  moves: EntityTable<Move, 'id'>
  recurring: EntityTable<Recurring, 'id'>
  debts: EntityTable<Debt, 'id'>
  categories: EntityTable<OwnCategory, 'id'>
  trips: EntityTable<Trip, 'id'>
  paydays: EntityTable<Payday, 'id'>
}

// IndexedDB can't index booleans, so the `deleted` index stays empty: filter on it, never query it.
db.version(1).stores({
  receipts: 'id, date, sync_status, deleted',
  items: 'id, receipt_id, date, item, category',
  budgets: 'category, sync_status',
  captures: 'id, status, created_at',
})

db.version(2)
  .stores({
    income: 'id, date, sync_status',
    savings: 'id, sync_status',
    moves: 'id, date, savings_id, sync_status',
    recurring: 'id, next_due, sync_status',
    captures: null,
  })
  .upgrade((tx) =>
    tx.table('receipts').toCollection().modify((r) => {
      r.paid_from ??= 'everyday'
      r.recurring_id ??= null
    }),
  )

db.version(3).stores({ debts: 'id, date, sync_status' })

db.version(4).stores({ categories: 'id, sync_status' })

// Only receipts of a trip have the field, so its index holds no others.
db.version(5).stores({ receipts: 'id, date, sync_status, deleted, trip', trips: 'id, sync_status', paydays: 'id, sync_status' })
