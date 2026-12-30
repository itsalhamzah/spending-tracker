import { liveQuery } from 'dexie'
import { useSyncExternalStore } from 'react'
import { type CategoryList, categoryList } from '../categories/list'
import { db } from '../db/db'

// One reading of the list for all who show a category: a long History has thousands of rows, and each asks for a name.
let current = categoryList()
let stop: (() => void) | null = null
const listeners = new Set<() => void>()

function subscribe(onChange: () => void) {
  listeners.add(onChange)
  if (!stop) {
    const reading = liveQuery(() => db.categories.toArray()).subscribe({
      next: (rows) => { current = categoryList(rows); listeners.forEach((l) => l()) },
      error: () => {}, // the eight as they come
    })
    stop = () => reading.unsubscribe()
  }
  return () => {
    listeners.delete(onChange)
    if (listeners.size) return
    stop?.()
    stop = null
  }
}

/** The categories in order, with the names, colours and icons they have now. */
export const useCategories = (): CategoryList => useSyncExternalStore(subscribe, () => current, () => current)
