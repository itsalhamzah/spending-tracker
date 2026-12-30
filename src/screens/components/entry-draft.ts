import { useSyncExternalStore } from 'react'
import type { Category } from '../../domain/types'
import { putUsual, type Tapped } from '../../entry/usualNames'

// What is typed in the entry box lives outside React, like the toast: Home and the add sheet show the same text, and
// closing the sheet or changing screen keeps it until it is added or cleared.

/** What he changed about a debt read from the text. It belongs to who and which way it was, so another sentence drops it. */
export interface DebtFixes {
  about: string
  swapped: boolean
  paid_from: 'everyday' | '' | null // null: as read
  separate: boolean // a payback that isn't for the debt in the other currency
  clears: string | null // how much of a debt in the other currency it clears
}

export interface EntryDraft {
  text: string
  /** Categories he picked in the preview, by item name. A changed name has no pick yet, so it is guessed again. */
  picked: ReadonlyMap<string, Category>
  /** The usual purchases he tapped, so that their names stay as they are. */
  tapped: readonly Tapped[]
  /** His answer about prices below the smallest note. Changing the text asks again. */
  small: 'thousands' | 'typed' | null
  /** His answers about odd prices like 5,003: the price typed, and the one he meant. They count until the box is empty. */
  prices: ReadonlyMap<number, number>
  fixes: DebtFixes | null
  /** Where he said the money comes from, 'everyday' or a savings id. Null: as the text says. */
  paidFrom: string | null
}

const EMPTY: EntryDraft = { text: '', picked: new Map(), tapped: [], small: null, prices: new Map(), fixes: null, paidFrom: null }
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
/** Puts a usual purchase into the text. `unread` counts the parts of a draft that can't be read. */
export function tapUsual({ item, text }: Tapped, unread: (draft: EntryDraft) => number) {
  const next: EntryDraft = { ...current, tapped: [...current.tapped.filter((t) => t.item !== item), { item, text }], small: null }
  set({ ...next, text: putUsual(current.text, { item, text }, (text) => unread({ ...next, text })) })
}
/** Puts a suggestion in place of the words he was typing: the text with it, and the item, so that its name stays as it is. */
export const takeSuggestion = (text: string, item: Tapped | null) => {
  typeEntry(text)
  if (item) set({ ...current, tapped: [...current.tapped.filter((t) => t.item !== item.item), item] })
}
export const pickCategory = (item: string, category: Category) => set({ ...current, picked: new Map(current.picked).set(key(item), category) })
export const pickedCategory = (draft: EntryDraft, item: string) => draft.picked.get(key(item))
export const readSmallAs = (small: EntryDraft['small']) => set({ ...current, small })
export const meantPrices = (answers: [number, number][]) => set({ ...current, prices: new Map([...current.prices, ...answers]) })
export const payFrom = (paidFrom: string) => set({ ...current, paidFrom })
export const fixDebt = (fixes: DebtFixes) => set({ ...current, fixes })
export const clearEntry = () => set(EMPTY)

/**
 * Takes what is in the box out of it while `save` runs, so it can't be added again, on Home as well as in the sheet, or
 * edited meanwhile. What he types on stays. When it can't be saved it is put back, before what he typed since.
 */
export async function savingEntry<T>(save: () => Promise<T>): Promise<T> {
  const taken = current
  clearEntry()
  try {
    return await save()
  } catch (e) {
    const { text, picked, tapped, prices } = current
    set(text.trim()
      ? { ...taken, text: `${taken.text}, ${text}`, picked: new Map([...taken.picked, ...picked]), tapped: [...taken.tapped, ...tapped], prices: new Map([...taken.prices, ...prices]), small: null }
      : taken)
    throw e
  }
}
