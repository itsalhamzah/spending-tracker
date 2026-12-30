import { parseQuantity, roundMoney } from '../domain/money'
import type { Currency, Item, Receipt, Unit } from '../domain/types'
import { isOddPrice } from '../domain/validate'
import { entryText, isNewer } from '../insights/habits'
import { isNameWord, type NumTok, type Tok, tokenize } from './tokenize'
import type { Tapped } from './usualNames'
import { PLACES, SOFT_OPENERS } from './words'

/** Everything bought before, by its newest purchase, and the places, each with the most frequent first. */
export interface Bought { items: Item[]; places: string[] }

/** What can end the text he is typing. */
export interface Suggestion {
  /** "2 kg", "Tomato" and 3000. A place has only a name: "at Mazi". */
  amount: string
  name: string
  price: number | null
  currency: Currency
  /** The whole text of the box with it. */
  text: string
  /** The item, so that its name stays as it is. */
  tapped: Tapped | null
}

const key = (name: string) => name.trim().toLowerCase()

/** Counts by name, most frequent first; the newest breaks ties. Regular payments are left out: they are added by themselves. */
export function boughtBefore(items: Item[], receipts: Receipt[]): Bought {
  const payments = new Set(receipts.filter((r) => r.recurring_id).map((r) => r.id))
  const names = new Map<string, { newest: Item; count: number }>()
  for (const i of items) {
    if (i.line_total <= 0 || payments.has(i.receipt_id)) continue
    const seen = names.get(key(i.item))
    if (!seen) names.set(key(i.item), { newest: i, count: 1 })
    else { seen.count++; if (isNewer(i, seen.newest)) seen.newest = i }
  }
  const places = new Map<string, { name: string; count: number }>()
  for (const r of receipts) {
    const name = r.store.trim()
    if (r.deleted || r.recurring_id || !name) continue
    const seen = places.get(key(name))
    if (seen) seen.count++
    else places.set(key(name), { name, count: 1 })
  }
  return {
    items: [...names.values()].sort((a, b) => b.count - a.count || (isNewer(a.newest, b.newest) ? -1 : 1)).map((n) => n.newest),
    places: [...places.values()].sort((a, b) => b.count - a.count).map((p) => p.name),
  }
}

/** "I spent 5000 on ...": the price is there already. */
const PAID = /(?:[\d٠-٩۰-۹]k?|thousand|dinars?|iqd|dollars?|usd)\s+(?:on|for)\s+[^\d٠-٩۰-۹]*$/i
const DEBT = /\b(?:lent|lend|loaned|borrowed|owes?)\b/i
/** Only the words matter here, not which day "yesterday" is. */
const ANY_DAY = '2026-01-01'

const says = (t: Tok | undefined, words: RegExp) => t?.k === 'word' && words.test(t.w)
const FOR = /^(?:on|for)$/i
/** What follows is a place or a person, not something bought. */
const WHERE = /^(?:at|from|in|to|with)$/i
const NO_NAME = /^(?:another|extra|more|other|plus)$/i
const isName = (t: Tok) => isNameWord({ ...t, lw: t.w.toLowerCase() }) && !SOFT_OPENERS.has(t.w.toLowerCase()) && !says(t, NO_NAME)
/** "5,000" is a price, not 5 of something. */
const quantityOf = (t: NumTok) => t.value ?? (/[.,٬٫][\d٠-٩۰-۹]{3}/.test(t.raw) ? null : parseQuantity(t.raw))
const isFullPrice = (t: NumTok) => t.cur !== null || (quantityOf(t) ?? 250) >= 250

/** The last word of the place that starts at `i`. Where the name of a new place ends isn't clear, so it takes every word up to a number. */
function placeEnd(toks: Tok[], i: number, text: string, places: string[]): number {
  if (says(toks[i], /^(?:the|an?)$/i)) i++
  const start = toks[i]?.start ?? text.length
  const rest = text.slice(start).toLowerCase()
  const known = Math.max(0, ...[...PLACES, ...places.map(key)].filter((p) => rest.startsWith(`${p} `)).map((p) => p.length))
  const inside = (t: Tok | undefined) => (known > 0 ? !!t && t.end <= start + known : t?.k === 'word' && !says(t, FOR) && !says(t, WHERE))
  while (inside(toks[i])) i++
  return i - 1
}

interface Before {
  /** The text before the name, with a comma after the price of something else: "taxi 7, ", "taxi 7 at Mazi, 2 ". */
  text: string
  /** How much of it he wrote: "2 kg of", "three". */
  count: { quantity: number; unit: Unit } | null
  /** Its price came first: "I spent 5000 on". */
  paid: boolean
}

/**
 * What the words before the name say about it. A small number after the name of something is the price of that, in thousands
 * ("taxi 7 mi"). After anything else it says how many: "2 mi", "I bought 2 mi", "taxi 7 2 mi", "at Mazi 2 mi". `from` is where the
 * part of the text begins that he is typing.
 */
function readBefore(text: string, from: number, places: string[]): Before {
  const part = text.slice(from)
  const { toks } = tokenize(part, ANY_DAY, true)
  let count: Before['count'] = null
  let named = false // something without its price yet
  let led = false // a price came first: "5000 on taxi"
  let comma: number | null = null // the end of something with its price
  let place = -1 // the last word of a place
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i], next = toks[i + 1]
    if (t.k === 'unit' || t.k === 'link' || says(t, /^of$/i)) continue
    count = null
    if (t.k === 'num') {
      // "2 kg", "3 x 250", "eggs 30 at 200 each": the price comes later
      const measures = next?.k === 'unit' || next?.k === 'x' || (named && !isFullPrice(t) && says(next, /^(?:at|for)$/i) && toks[i + 2]?.k === 'num')
      if (!measures && (named || isFullPrice(t) || says(next, FOR))) {
        led = !named && (led || comma === null)
        comma = led ? null : t.end
        named = false
      } else {
        const quantity = quantityOf(t)
        if (quantity) count = { quantity, unit: next?.k === 'unit' ? next.unit : 'pc' }
      }
    } else if (t.k === 'each') {
      named = led = false
      comma = t.end
    } else if (t.k === 'x') named = true
    else if (t.k !== 'word') { // "and", a verb or a stop: something new begins
      named = t.k === 'verb' && t.word === 'total' // "lunch total 8 mi"
      led = false
      comma = null
      if (t.k === 'verb' && t.verb === 'go') i = place = placeEnd(toks, i + 1, part, places)
    } else if (isName(t)) {
      if (led) comma = t.end
      else named = true
    } else if (led && says(t, FOR)) comma = null // "5000 at Mazi on"
    else if (says(t, WHERE) || (says(t, FOR) && !named && comma !== null)) { // after a price also "taxi 7 for Ali 2 mi"
      const end = placeEnd(toks, i + 1, part, places)
      if (end > i && !named && (led || comma !== null)) comma = toks[end].end
      i = place = end
    }
  }
  const paid = PAID.test(text) || (led && (comma === null || (!count && place !== toks.length - 1)))
  return { text: paid || comma === null ? text : `${text.slice(0, from + comma)}, ${part.slice(comma).trimStart()}`, count, paid }
}

function ofItem(i: Item, { text, count, paid }: Before): Suggestion {
  let price: number | null = i.line_total
  if (paid) price = null
  else if (count) {
    // As much as it was the last time, for this many. Without a price that can be paid, he types it.
    const likely = count.unit !== 'pc' || count.quantity <= 50 // in "200 mi" the 200 may be a price
    const total = count.unit === i.unit && likely ? roundMoney(i.unit_price * count.quantity, i.currency) : null
    price = total !== null && total > 0 && !isOddPrice(total, i.currency) ? total : null
  }
  const typed = count || price === null ? `${i.item}${price === null ? '' : ` ${i.currency === 'USD' ? '$' : ''}${price}`}` : entryText(i)
  return {
    amount: count || price === null || (i.quantity === 1 && i.unit === 'pc') ? '' : `${i.quantity} ${i.unit}`,
    name: i.item, price, currency: i.currency, text: `${text}${typed} `, tapped: { item: i.item, text: entryText(i) },
  }
}

/**
 * What the last words of the text can be the start of, taken from everything he bought before: "mi" is Milk at its last price, and
 * "at m" is Mazi. The longest run of words that fits counts, so "lunch at w" is Lunch At Work and not a place.
 */
export function suggest(text: string, { items, places }: Bought, limit = 6): Suggestion[] {
  if (DEBT.test(text)) return []
  const last = text.split(/[\n،;]|,(?![\d٠-٩۰-۹])/).at(-1)!
  const offset = text.length - last.length
  const found = [...last.matchAll(/\S+/g)]
  const words = found.map((w) => w[0].toLowerCase())
  const place = (name: string, before: string, at: string): Suggestion => ({ amount: '', name: `at ${name}`, price: null, currency: 'IQD', text: `${before}${at}${name} `, tapped: null })

  if (/^(?:at|from)$/.test(words.at(-1) ?? '') && /\s$/.test(text) && words.length > 1) return places.slice(0, limit).map((p) => place(p, text, ''))
  for (let k = Math.max(0, words.length - 5); k < words.length; k++) {
    const typed = words.slice(k).join(' ')
    if (!/\p{L}/u.test(typed)) continue
    const before = text.slice(0, offset + found[k].index).replace(/([,،;])$/, '$1 ') // "bread 500,tom": "500,3 kg" would be another price
    const afterAt = k > 0 && /^(?:at|from)$/.test(words[k - 1])
    if (!afterAt && typed.length < 2) continue
    const shops = places.filter((p) => key(p).startsWith(typed) && key(p) !== typed)
    if (afterAt) {
      if (shops.length > 0) return shops.slice(0, limit).map((p) => place(p, before, ''))
      continue
    }
    const starts = items.filter((i) => key(i.item).startsWith(typed))
    const inside = typed.length < 3 ? [] : items.filter((i) => !key(i.item).startsWith(typed) && key(i.item).includes(` ${typed}`))
    const matches = [...starts, ...inside]
    const said = matches.length > 0 ? readBefore(before, offset, places) : null
    const all = [
      ...matches.map((i) => ofItem(i, said!)).filter((s) => s.price !== null || key(s.name) !== typed),
      ...shops.map((p) => place(p, before, 'at ')),
    ]
    if (all.length > 0) return all.slice(0, limit)
  }
  return []
}
