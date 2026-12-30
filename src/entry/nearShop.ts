import type { ParsedDraft, Receipt } from '../domain/types'
import { PLACES } from './words'

/** A shop he has bought from, and how often. */
export interface Shop { name: string; count: number }

const plain = (name: string) => name.toLowerCase().replace(/[’'`.]/g, '').replace(/\s+/g, ' ').trim()
const digits = (name: string) => name.replace(/\D/g, '')

/** The shops of all receipts, each as it is written most. A regular payment's "store" is its own name, not a place. */
export function shopsUsed(receipts: Receipt[]): Shop[] {
  const shops = new Map<string, Map<string, number>>()
  for (const { store, deleted, recurring_id } of receipts) {
    const name = store.trim()
    if (deleted || recurring_id || !name) continue
    const spelled = shops.get(plain(name)) ?? new Map<string, number>()
    shops.set(plain(name), spelled.set(name, (spelled.get(name) ?? 0) + 1))
  }
  return [...shops.values()].map((spelled) => {
    const [[name]] = [...spelled].sort((a, b) => b[1] - a[1])
    return { name, count: [...spelled.values()].reduce((sum, n) => sum + n, 0) }
  })
}

/** How many letters are missing, extra, wrong or swapped with the next one, or `most` + 1 when there are more than that. */
function slips(a: string, b: string, most: number): number {
  if (Math.abs(a.length - b.length) > most) return most + 1
  let before: number[] = [], last = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const row = [i]
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(last[j] + 1, row[j - 1] + 1, last[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1)
    }
    before = last
    last = row
  }
  return Math.min(last[b.length], most + 1)
}

/** The one shop that `typed` is a small slip away from, unless it is a shop itself. */
function meantBy(typed: string, shops: Shop[]): Shop | null {
  const said = plain(typed)
  const used = shops.find((s) => plain(s.name) === said)?.count ?? 0
  if (!said || used > 1 || PLACES.includes(said)) return null
  const near = shops.filter(({ name, count }) => {
    const known = plain(name), letters = known.replace(/[^\p{L}]/gu, '').length
    if (known === said || count <= used || letters < 4 || digits(known) !== digits(said)) return false // "Branch 12" isn't "Branch 13"
    const most = letters < 8 ? 1 : 2
    return slips(said, known, most) <= most
  })
  return near.length === 1 ? near[0] : null
}

/** "Did you mean Mazi?" for "bread 1000 at Maziy": the shop, and the text with its name in it. Only an offer. */
export function nearShop(text: string, { store, items }: ParsedDraft, shops: Shop[]): { name: string; text: string } | null {
  if (!store) return null
  // "At maziy bread 1000" is read as "Maziy Bread" from "Maziy Bread", because the shop isn't known.
  const words = store.split(' ')
  const names = items.some((i) => i.item.toLowerCase() === store.toLowerCase()) ? words.map((_, i) => words.slice(0, words.length - i).join(' ')) : [store]
  for (const typed of names) {
    const shop = meantBy(typed, shops)
    const place = shop && lastSaid(text, typed)
    if (place) return { name: shop.name, text: text.slice(0, place.start) + shop.name + text.slice(place.end) }
  }
  return null
}

/** Where the name stands in the text as he typed it: after "at" when it is there more than once. */
function lastSaid(text: string, name: string): { start: number; end: number } | null {
  const words = name.split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+')
  const found = [...text.matchAll(new RegExp(`(?<![\\p{L}\\p{N}])${words}(?![\\p{L}\\p{N}])`, 'giu'))]
  const said = found.length > 1 ? found.filter((m) => /(?:^|\s)(?:at|from|to|in|@)\s+(?:the\s+)?$/i.test(text.slice(0, m.index))) : found
  return said.length === 1 ? { start: said[0].index, end: said[0].index + said[0][0].length } : null
}
