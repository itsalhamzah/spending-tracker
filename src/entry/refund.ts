import type { TextEntry } from './parseText'

const BEFORE = /^(?:(?:i|we) (?:have )?)?(?:(?:got|received|had) )?(?:(?:back|an?|the|my|full) )*(?:refund(?:ed)?|money back)(?: (?:for|of|on))?[:,]? +(?=\S)/i
// "returned home", "returned by taxi" are about him, not about something he gave back.
const RETURNED = /^(?:(?:i|we) (?:have )?)?returned (?!(?:home|back|from|to|by|in|on|at|with|and)\b)/i
const AFTER = /(?<=\p{L}.*?|^\d{1,4}[-/.]\d.*?)[ ,]+refund(?:ed)?(?=[ ,:]|$)/iu

/**
 * Reads "refund shoes 15,000", "shoes refund 15,000", "returned shoes 15,000" or only "refund 15,000", or returns null when it
 * isn't clearly the refund of one thing. The amounts come out as typed, above zero. `read` reads a text as a purchase.
 */
export function readRefund<T extends TextEntry>(text: string, read: (text: string) => T): T | null {
  const said = text.trim()
  if (said.includes('\n')) return null
  const rest = [BEFORE, RETURNED, AFTER].map((words) => said.replace(words, '')).find((left) => left !== said)
  if (rest === undefined) return null
  // Without a name it is called what it is.
  for (const purchase of [rest, `Money back ${rest}`]) {
    const entry = read(purchase)
    if (entry.draft.items.length === 1 && entry.problems.length === 0) return entry
    if (entry.problems.some((p) => p.endsWith('(which day?)'))) return null // or the "7th" would be part of a name
  }
  return null
}
