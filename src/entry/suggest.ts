import { parseQuantity, roundMoney } from '../domain/money'
import type { Currency, Item, Receipt, Unit } from '../domain/types'
import { isOddPrice } from '../domain/validate'
import { entryText, isNewer } from '../insights/habits'
import type { Tapped } from './usualNames'
import { SMALL_NUMBERS, UNIT_WORDS } from './words'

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
const own = <T>(map: Record<string, T>, k: string): T | undefined => (Object.hasOwn(map, k) ? map[k] : undefined)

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

/** How much he wrote right before the name: "2 kg of", "2kg", "three". */
function amountBefore(words: string[]): { quantity: number; unit: Unit } | null {
  let at = words.length - 1
  if (words[at] === 'of') at--
  const glued = /^([\d٠-٩۰-۹.,]+)([a-z]+)$/.exec(words[at] ?? '')
  const unit = own(UNIT_WORDS, glued?.[2] ?? words[at] ?? '')
  if (unit && !glued) at--
  const said = (unit && glued?.[1]) || (words[at] ?? '')
  // "5,000" is a price, not 5 of something.
  const quantity = own(SMALL_NUMBERS, said) ?? (/[.,٬٫][\d٠-٩۰-۹]{3}/.test(said) ? null : parseQuantity(said))
  return quantity && (unit || quantity < 250) ? { quantity, unit: unit ?? 'pc' } : null // "500 g", but "taxi 500" is a price
}

/** "I spent 5000 on ...": the price is there already. */
const PAID = /(?:[\d٠-٩۰-۹]k?|thousand|dinars?|iqd|dollars?|usd)\s+(?:on|for)\s+[^\d٠-٩۰-۹]*$/i
const DEBT = /\b(?:lent|lend|loaned|borrowed|owes?)\b/i

function ofItem(i: Item, before: string, words: string[]): Suggestion {
  const said = amountBefore(words)
  let price: number | null = i.line_total
  if (PAID.test(before)) price = null
  else if (said) {
    // As much as it was the last time, for this many. Without a price that can be paid, he types it.
    const likely = said.unit !== 'pc' || said.quantity <= 50 // in "taxi 200 mi" the 200 may be a price
    const total = said.unit === i.unit && likely ? roundMoney(i.unit_price * said.quantity, i.currency) : null
    price = total !== null && total > 0 && !isOddPrice(total, i.currency) ? total : null
  }
  const typed = said || price === null ? `${i.item}${price === null ? '' : ` ${i.currency === 'USD' ? '$' : ''}${price}`}` : entryText(i)
  // "bread 500 mil" becomes "bread 500, Milk 1000"
  const start = !said && price !== null && /[\d٠-٩۰-۹][ \t]+$/.test(before) ? `${before.trimEnd()}, ` : before
  return {
    amount: said || price === null || (i.quantity === 1 && i.unit === 'pc') ? '' : `${i.quantity} ${i.unit}`,
    name: i.item, price, currency: i.currency, text: `${start}${typed} `, tapped: { item: i.item, text: entryText(i) },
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
    const all = [
      ...[...starts, ...inside].map((i) => ofItem(i, before, words.slice(0, k))).filter((s) => s.price !== null || key(s.name) !== typed),
      ...shops.map((p) => place(p, before, 'at ')),
    ]
    if (all.length > 0) return all.slice(0, limit)
  }
  return []
}
