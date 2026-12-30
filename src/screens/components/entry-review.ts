import { useLayoutEffect, useState } from 'react'
import { clearEntry, type EntryDraft, entryDraft, putBack, setEntry } from './entry-draft'

/*
 * Edit hands the text of the entry box to Review. It is in one place at a time: in Review while that is open, back in the
 * box when Review is left without saving, and nowhere once it is saved. So it isn't lost, and can't be added twice.
 */

/** What was in the box, for Review. It travels with the address, so it is still there after the page is read again. */
export type ReviewedEntry = EntryDraft & { id: string }

const saved = new Set<string>()
/** The ones that went back into the box: what the box held then, with it and without it. */
const returned = new Map<string, { box: EntryDraft; without: EntryDraft }>()
const leftWhileSaving = new Set<string>()

/** Takes what is in the box out of it, for Review. */
export function takeToReview(): ReviewedEntry {
  const entry = { ...entryDraft(), id: crypto.randomUUID() }
  clearEntry()
  return entry
}

function giveBack({ id, ...draft }: ReviewedEntry) {
  if (saved.has(id)) return void leftWhileSaving.add(id)
  const without = entryDraft()
  putBack(draft)
  returned.set(id, { box: entryDraft(), without })
}

/** Whether Review can have it: not when it was saved, or was added or changed in the box after it went back there. */
function isGone(entry: ReviewedEntry | undefined): boolean {
  if (!entry) return false
  const last = returned.get(entry.id)
  return saved.has(entry.id) || (!!last && entryDraft() !== last.box)
}

/** Review was opened with it again, by going forward: it leaves the box. */
function takeAgain({ id }: ReviewedEntry) {
  const last = returned.get(id)
  if (!last) return
  returned.delete(id)
  setEntry(last.without)
}

/** For Review: keeps the entry there while it is open, and gives it back after. Returns whether it is still there to be saved. */
export function useReviewedEntry(entry: ReviewedEntry | undefined): boolean {
  const id = entry?.id
  const [opened, setOpened] = useState(() => ({ id, gone: isGone(entry) }))
  if (opened.id !== id) setOpened({ id, gone: isGone(entry) })
  useLayoutEffect(() => {
    if (!entry || opened.gone) return
    takeAgain(entry)
    return () => giveBack(entry)
  // The address can be read again as a copy: the id says whether it is another entry.
  // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [id, opened.gone])
  return !opened.gone
}

/** Saves the entry Review has. When that fails after Review was left, the text goes back into the box. */
export async function savingReviewed<T>(entry: ReviewedEntry | undefined, save: () => Promise<T>): Promise<T> {
  if (!entry) return save()
  saved.add(entry.id)
  try {
    return await save()
  } catch (e) {
    saved.delete(entry.id)
    if (leftWhileSaving.delete(entry.id)) giveBack(entry)
    throw e
  }
}
