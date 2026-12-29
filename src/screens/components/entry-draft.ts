import { useSyncExternalStore } from 'react'
import type { Category } from '../../domain/types'
import type { Tapped } from '../../entry/usualNames'

// What is typed in the entry box lives outside React, like the toast: Home and the add sheet show the same text, and
// closing the sheet or changing screen keeps it until it is added or cleared.

export interface EntryDraft {
  text: string
  /** Categories he picked in the preview, by item name. A changed name has no pick yet, so it is guessed again. */
  picked: ReadonlyMap<string, Category>
  /** The usual purchases he tapped, so that their names stay as they are. */
  tapped: readonly Tapped[]
  /** His answer about prices below the smallest note. Changing the text asks again. */
  small: 'thousands' | 'typed' | null
}

const EMPTY: EntryDraft = { text: '', picked: new Map(), tapped: [], small: null }
let current = EMPTY
const listeners = new Set<() => void>()
function set(next: EntryDraft) {
  current = next
  listeners.forEach((l) => l())
}
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => { listeners.delete(l) }
}
const key = (item: string) => item.trim().toLowerCase()

/** What is in the box now, for code that waited for something and may have been drawn with older text. */
export const entryDraft = () => current
export const useEntryDraft = () => useSyncExternalStore(subscribe, () => current, () => EMPTY)

export const typeEntry = (text: string) => set(text.trim() ? { ...current, text, small: null } : { ...EMPTY, text })
/** Puts a usual purchase after what is in the box. */
export function tapUsual({ item, text }: Tapped) {
  const before = current.text.trim().replace(/,$/, '')
  set({ ...current, text: before ? `${before}, ${text}` : text, tapped: [...current.tapped.filter((t) => t.item !== item), { item, text }], small: null })
}
export const pickCategory = (item: string, category: Category) => set({ ...current, picked: new Map(current.picked).set(key(item), category) })
export const pickedCategory = (draft: EntryDraft, item: string) => draft.picked.get(key(item))
export const readSmallAs = (small: EntryDraft['small']) => set({ ...current, small })
export const clearEntry = () => set(EMPTY)
