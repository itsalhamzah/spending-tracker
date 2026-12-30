import { parseAmount, parseQuantity } from '../domain/money'
import { monthOf } from './calendar'
import { guessCategory } from './categories'
import { dayAt, firstPhrase, isCurrency, isNameWord, isStop, numberAt, phraseAt, split, type Word } from './tokenize'
import { counts } from './times'
import { DOLLAR_WORDS, FILLERS, NEVER_OPENING, NOISE, NOT_SPENDING, PAST_VERBS, PLACES, ROUGHLY, SMALL_NUMBERS, SPEAKER, TENS, UNIT_WORDS } from './words'

/*
 * Repairs what dictation does to a sentence, word by word, before it is read: fractions, spoken punctuation, small numbers heard
 * as other words, "dinner" for "dinar", two numbers run together, clock times, and corrections ("5000 no 6000"). Words are changed
 * only where they can mean one thing; the rest is read as it stands, or marked so that it is reported.
 */

const own = <T>(map: Record<string, T>, key: string | undefined): T | undefined => (key !== undefined && Object.hasOwn(map, key) ? map[key] : undefined)
const SMALLEST_NOTE = 250
const says = (w: Word | undefined, words: string) => !!w && words.split('|').includes(w.lw)
const as = (w: Word, text: string): Word => ({ ...w, w: text, lw: text.toLowerCase() })
/** Marks a place that can't be read, so the piece is reported and never saved. */
const unreadable = (w: Word) => as(w, 'sorry')
const isScale = (w: Word | undefined) => says(w, 'thousand|thousands|hundred|hundreds|million')
export const isDay = (ws: Word[], i: number) => dayAt(ws, i, '2026-01-01') !== null // which day it is doesn't matter here
const isUnit = (w: Word | undefined) => own(UNIT_WORDS, w?.lw) !== undefined
const afterNumber = (ws: Word[], i: number) => {
  const before = ws[i - 1]
  return /^\d[\d.,]*$/.test(before?.w ?? '') || isScale(before) || says(before, 'k') || (!!before && isCurrency(before)) || own(SMALL_NUMBERS, before?.lw) !== undefined || own(TENS, before?.lw) !== undefined
}

const FRACTIONS: Record<string, number> = { '½': 0.5, '¼': 0.25, '¾': 0.75, '1/2': 0.5, '1/4': 0.25, '3/4': 0.75 }
/** "1/2 kilo", "2 1/2 thousand", "2½" and "2 and 1/2" as 0.5 and 2.5, and "1 point 5" as 1.5. "1/2 chicken" stays a name. */
function fractions(ws: Word[]): Word[] {
  const out: Word[] = []
  const digits = (w: Word | undefined) => (/^\d{1,2}$/.test(w?.w ?? '') ? Number(w!.w) : own(SMALL_NUMBERS, w?.lw))
  for (let i = 0; i < ws.length; i++) {
    const before = digits(out.at(-1)), after = digits(ws[i + 1])
    if (says(ws[i], 'point|dot') && before !== undefined && after !== undefined && after < 10) {
      out.push({ ...as(ws[i], `${before}.${after}`), start: out.pop()!.start, end: ws[++i].end })
      continue
    }
    const glued = /^(\d{1,2})([½¼¾])$/.exec(ws[i].w)
    const part = glued ? Number(glued[1]) + FRACTIONS[glued[2]] : own(FRACTIONS, ws[i].w)
    let j = i + 1 // "1/2 of a kilo", "1/2 a million"
    if (says(ws[j], 'of')) j++
    if (says(ws[j], 'a|an')) j++
    const measures = isUnit(ws[j]) || isScale(ws[j])
    const and = says(out.at(-1), 'and')
    const whole = glued ? undefined : /^\d{1,2}$/.exec(out.at(and ? -2 : -1)?.w ?? '')?.[0]
    if (part === undefined || (!glued && !whole && !measures)) { out.push(ws[i]); continue }
    const start = whole ? out.splice(and ? -2 : -1)[0].start : ws[i].start
    out.push({ ...as(ws[i], String(Number(whole ?? 0) + part)), start })
    if (measures) i = j - 1
  }
  return out
}

/** "comma", "full stop", "new line" and "period" typed as words. The last two only after a number, because they can start a name. */
function punctuation(ws: Word[]): Word[] {
  const out: Word[] = []
  for (let i = 0; i < ws.length; i++) {
    const w = ws[i], next = ws[i + 1], ended = afterNumber(ws, i)
    if (says(w, 'comma') && i > 0) out.push(as(w, ','))
    else if (says(w, 'newline')) out.push(as(w, '\n'))
    else if (says(w, 'new') && says(next, 'line') && ended && !says(ws[i + 2], 'of')) { out.push({ ...as(w, '\n'), end: next.end }); i++ }
    else if (says(w, 'full') && says(next, 'stop') && i > 0) { out.push({ ...as(w, '.'), end: next.end }); i++ }
    else if (says(w, 'period') && (ended ? !says(next, 'pad|pads|pants|products|cup') : !next && isNameWord(ws[i - 1]))) out.push(as(w, '.'))
    else out.push(w)
  }
  return out
}

/** "Launch at KFC" is lunch, unless it is a kind of launch ("boat launch", "launch party"), and "at car for" is at Carrefour. */
function misheardNames(ws: Word[]): Word[] {
  const out: Word[] = []
  for (let i = 0; i < ws.length; i++) {
    const w = ws[i], next = ws[i + 1], after = ws[i + 2]
    const alone = !isNameWord(ws[i - 1]) && (!isNameWord(next) || PLACES.includes(next.lw))
    const number = says(next, '4|four') && !isUnit(after) && !isNameWord(after) // "at car 4 kg of rice"
    if (says(w, 'launch|launches') && alone) out.push(as(w, 'lunch'))
    else if (says(w, 'car|care') && says(ws[i - 1], 'at|from|to|in') && (says(next, 'for') || number) && !isScale(after)) { out.push({ ...as(w, 'Carrefour'), end: next.end }); i++ }
    else out.push(w)
  }
  return out
}

const HEARD_AS: Record<string, string> = { for: 'four', to: 'two', too: 'two', ate: 'eight', won: 'one', tree: 'three', free: 'three', sex: 'six', sick: 'six', tin: 'ten' }
/** "taxi for thousand" is 4000, and "to kilos" is 2 kilos. */
function homophones(ws: Word[]): Word[] {
  return ws.map((w, i) => {
    const before = ws[i - 1], next = ws[i + 1]
    if (says(w, 'hundreds') && afterNumber(ws, i)) return as(w, 'hundred')
    if (says(w, 'at') && says(next, 'thousand')) return unreadable(w) // "lunch at thousand": 1000 or 8000?
    if (says(w, 'to|too') && isUnit(next) && next.lw.endsWith('s')) return as(w, 'two')
    if (!own(HEARD_AS, w.lw) || !isScale(next) || afterNumber(ws, i)) return w
    if (says(w, 'won') && (SPEAKER.has(before?.lw) || (!isNameWord(before) && says(ws[isCurrency(ws[i + 2]) ? i + 3 : i + 2], 'from|in|at')))) return w // winnings
    if (says(w, 'for') && isNameWord(before) && ws.slice(0, i).some((x) => own(PAST_VERBS, x.lw) === 'buy')) return unreadable(w) // "I bought gum for thousand": 1000 or 4000?
    if (says(w, 'for') && says(next, 'hundred|hundreds') && !says(before, 'spent|spend|cost|costs|was')) {
      const counts = isNameWord(ws[i + 2]) || isUnit(ws[i + 2]) // "for hundred eggs"
      return counts ? w : unreadable(w) // "phone for hundred dollars": 100 or 400?
    }
    return as(w, HEARD_AS[w.lw])
  })
}

/** A price: "5000", "$5", "6 thousand dinars", "12 dollars and 50 cents", "200 each". Below `least` a number alone is a count. */
interface Price { at: number; next: number; value: number; money: 'USD' | 'IQD' | null; each: boolean }
function priceAt(ws: Word[], at: number, least = SMALLEST_NOTE): Price | null {
  const first = isCurrency(ws[at]) ? at + 1 : at
  const n = isStop(ws[first]) ? null : numberAt(ws, first)
  if (!n) return null
  let next = says(ws[n.next], 'us|american|iraqi') && isCurrency(ws[n.next + 1]) ? n.next + 1 : n.next
  const said = first > at ? ws[at] : isCurrency(ws[next]) ? ws[next++] : null
  const money = !said ? null : DOLLAR_WORDS.has(said.lw) ? 'USD' : 'IQD'
  const value = n.value ?? parseAmount(n.raw, money ?? 'IQD')
  const more = says(ws[next], 'and') ? next + 1 : next
  const cents = money === 'USD' && !isStop(ws[more]) ? numberAt(ws, more)?.next : undefined
  if (cents && says(ws[cents], 'cent|cents')) next = cents + 1
  const each = says(ws[next], 'each')
  if (value === null || isUnit(ws[next]) || !(money || each || value >= least)) return null
  return { at, next: each ? next + 1 : next, value, money, each }
}
function pricesBefore(ws: Word[], end: number): Price[] {
  const out: Price[] = []
  for (let i = 0; i < end; i++) {
    const p = priceAt(ws, i)
    if (p && p.next <= end) { out.push(p); i = p.next - 1 }
  }
  return out
}

/** Whether a price is still to come before the next stop. */
function priceFollows(ws: Word[], i: number): boolean {
  for (let at = i; !isStop(ws[at]); at++) if (priceAt(ws, at)) return true
  return false
}
/** Whether nothing more is said about the price that ends at `i`, but when, where or how it was paid. */
const ends = (ws: Word[], i: number) => isStop(ws[i]) || isDay(ws, i) || says(ws[i], 'cash|card|fib|qi|zaincash|zain|by|with|using|via|at|from') || cueAt(ws, i) !== null

/** "Taxi 5000 dinner" is 5000 dinars, when something is named already and no price of its own follows. */
function dinars(ws: Word[]): Word[] {
  const prices = pricesBefore(ws, ws.length)
  const isDinner = (p: Price) => !p.money && says(ws[p.next], 'dinner|dinners')
  const everywhere = prices.filter(isDinner).length > 1 // "bread 500 dinner milk 1000 dinner"
  const out = [...ws]
  for (const p of prices) {
    const w = ws[p.next], after = p.next + 1
    let thing = after + 1
    while (FILLERS.has(ws[thing]?.lw)) thing++
    const known = says(ws[after], 'for') && isNameWord(ws[thing]) && guessCategory(ws[thing].lw, new Map()) !== 'Other' // "5000 dinner for a taxi", not "for Ali"
    const spentOn = says(ws[after], 'on') && !isDay(ws, after)
    const unpriced = ends(ws, after) && !says(ws[after], 'at|from|with') && !priceFollows(ws, after)
    const clause = ws.slice(0, p.at).findLastIndex((x) => isStop(x)) + 1
    const nameFirst = isNameWord(ws[prices.find((x) => x.at >= clause)!.at - 1]) // not "1250 for soap 1500 dinner"
    const meant = isDinner(p) && (known || spentOn || (nameFirst && (everywhere || unpriced)))
    if (meant || says(w, 'denar|denars|deenar|deenars|dinero')) out[p.next] = as(w, 'dinars')
  }
  return out
}

/** "Taxi five thousand three coffees" written as "taxi 5003 coffees": every dinar price ends in 000, 250, 500 or 750, so it is 5000 and 3 coffees. */
function mergedNumbers(ws: Word[]): Word[] {
  const digits = (w: Word) => (/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(w.w) ? Number(w.w.replaceAll(',', '')) : 0)
  return ws.flatMap((w, i) => {
    const n = digits(w), count = n % SMALLEST_NOTE, next = ws[i + 1]
    const follows = (isUnit(next) && !says(next, 'g|gram|grams|ml')) || isNameWord(next) // "cheese 525 grams"
    const priced = ws.slice(i + 2).some((x) => digits(x) >= SMALLEST_NOTE)
    const named = isNameWord(ws[says(ws[i - 1], 'for') ? i - 2 : i - 1]) && !monthOf(ws[i - 1].lw) // "a shirt for 25,002 pairs of socks for 4000", not "25 Dec 2025 taxi 5000"
    return n > SMALLEST_NOTE && count > 0 && count < 50 && named && follows && priced ? [as(w, String(n - count)), as(w, String(count))] : [w]
  })
}

/** Leaves out "at 3 PM", "at 8:30", "at 2 o'clock" and "at 9 in the morning". */
function clockTimes(ws: Word[]): Word[] {
  const out: Word[] = []
  for (let i = 0; i < ws.length; i++) {
    const at = says(ws[i], 'at|around|about|by') ? i + 1 : i
    const time = /^(\d{1,2})(:[0-5]\d)?(am|pm)?$/i.exec(ws[at]?.w ?? '')
    const hour = time ? Number(time[1]) : own(SMALL_NUMBERS, ws[at]?.lw)
    const marked = phraseAt(ws, at + 1, "am|pm|a.m|p.m|o'clock") ?? (time?.[3] ? at + 1 : null)
    const next = marked ?? (at === i ? null : phraseAt(ws, at + 1, 'in the morning|afternoon|evening|night') ?? (time?.[2] ? at + 1 : null))
    if (hour && hour <= 12 && next) i = next - 1
    else out.push(ws[i])
  }
  return out
}

/** "No sugar cola", "No Name chips": a name of its own. */
export const isNoName = (ws: Word[], i: number) => says(ws[i], 'no') && says(ws[i + 1], 'sugar|salt|fat|name|alcohol|gluten|caffeine|added') && isNameWord(ws[i + 2])
/** Words that take something back wherever they stand, and words that do so only between two prices. */
const TAKES_BACK = ['no|nope|sorry|oops|wait', 'oh no|sorry|wait', 'i mean|meant', 'or rather', 'scratch|cancel|delete|remove|forget that|it', 'make it|that', 'change it|that to']
const BETWEEN_PRICES = ['actually|correction|oh']
const isPause = (w: Word | undefined) => !!w && (says(w, ',|.') || NOISE.has(w.lw))
const skipPauses = (ws: Word[], i: number) => { while (isPause(ws[i])) i++; return i }
const skipPausesBack = (ws: Word[], i: number) => { while (isPause(ws[i - 1])) i--; return i }
/** Where the words end that take something back at `i` ("no wait, sorry"); `sure` when they can't be about anything else. */
function cueAt(ws: Word[], i: number): { next: number; sure: boolean } | null {
  let next = i, sure = false
  for (let k = i; ; k = skipPauses(ws, next)) {
    const cue = firstPhrase(ws, k, TAKES_BACK)
    const end = cue ?? firstPhrase(ws, k, BETWEEN_PRICES)
    if (!end || (k > i && isNoName(ws, k))) return next > i ? { next, sure } : null
    next = end
    sure ||= cue !== null
  }
}

/** What a thing can be without: "coffee no sugar", "burger no onions". */
const WITHOUT = 'sugar|salt|fat|milk|ice|cream|cheese|onion|onions|tomato|tomatoes|pickles|sauce|mayo|ketchup|spice|spices|meat|alcohol|gluten|caffeine'

/** Whether "no" at `i`, with a word right after it, belongs to a name or to nothing said before it, and takes nothing back. */
function isPlainNo(ws: Word[], i: number): boolean {
  if (isNoName(ws, i)) return pricesOf(ws, itemAt(ws, i + 1)?.name, i).length === 0 // not "salt bread 500 no salt bread 750"
  if (isNameWord(ws[i - 1]) && (says(ws[i + 1], WITHOUT) || (numberAt(ws, i + 1) && !priceAt(ws, i + 1)))) return true // "Chanel No 5"
  const end = skipPausesBack(ws, i), before = ws[end - 1]
  const answersIt = isStop(before) || isNameWord(before) || isUnit(before) || says(before, 'each') || afterNumber(ws, end) || (says(before, 'and') && priceAt(ws, i + 1))
  return !answersIt // "there was no bus"
}

/** Whether a smaller number may be only the end of the one before: "twenty five, no, six thousand" is 6,000 or 26,000. */
function isTail(was: number, now: number): boolean {
  const size = 10 ** String(Math.trunc(now)).length
  return was > size && was % size !== 0
}

/** The words with the price `was` replaced by `now`, which stands behind it, or null when it isn't clear what the new one is. */
function swapPrice(ws: Word[], was: Price, now: Price, end: number): Word[] | null {
  const sameMoney = !now.money || now.money === (was.money ?? 'IQD')
  if ((was.each && !now.each) || (sameMoney && isTail(was.value, now.value))) return null
  const inDollars = was.money === 'USD' && !now.money // "12 dollars no 15"
  if (inDollars && now.value >= was.value * 10) return null
  const said = ws.slice(now.at, now.next)
  if (inDollars) said.splice(now.each ? -1 : said.length, 0, { ...as(said[0], 'dollars'), start: said.at(-1)!.end, end: said.at(-1)!.end })
  return [...ws.slice(0, was.at), ...said, ...ws.slice(was.next, end), ...ws.slice(now.next)]
}

const sameWords = (a: Word[], b: Word[]) => a.length === b.length && a.every((w, n) => w.lw.replace(/s$/, '') === b[n].lw.replace(/s$/, ''))
/** Where the name ends that has its price at `i` ("milk was 1250"), and where the words before `i` that are only names begin. */
const nameEnd = (ws: Word[], i: number) => { while (i > 0 && !isStop(ws[i - 1]) && !isNameWord(ws[i - 1])) i--; return i }
const nameStart = (ws: Word[], i: number) => { while (isNameWord(ws[i - 1])) i--; return i }
/** Whether the name at `i` may be the end of a longer one: "fish and chips 7000 no burger 7000". */
const inOneName = (ws: Word[], i: number) => says(ws[i - 1], 'and') && !afterNumber(ws, i - 1)
/** Steps back over a quantity: "2 kg of", "three". */
function quantityStart(ws: Word[], i: number): number {
  let at = i
  while (at > 0 && (FILLERS.has(ws[at - 1].lw) || isUnit(ws[at - 1]))) at--
  const n = numberEndingAt(ws, at)
  return n === null ? at : n
}
function numberEndingAt(ws: Word[], end: number): number | null {
  let found: number | null = null
  for (let i = end - 1; i >= Math.max(0, end - 6) && !isStop(ws[i]); i--) if (numberAt(ws, i)?.next === end) found = i
  return found
}

const numberIn = (ws: Word[], from: number, to: number) => ws.slice(from, to).some((_, n) => numberAt(ws, from + n) !== null)

/** An item said at `i`, from its quantity to its price. */
interface Item { counted: boolean; name: Word[]; nameAt: number; price: Price }
function itemAt(ws: Word[], i: number): Item | null {
  const count = isStop(ws[i]) ? null : numberAt(ws, i)
  let nameAt = count?.next ?? i
  while (FILLERS.has(ws[nameAt]?.lw) || isUnit(ws[nameAt])) nameAt++
  let at = nameAt
  while (!isStop(ws[at]) && !priceAt(ws, at)) at++
  const price = isStop(ws[at]) ? null : priceAt(ws, at)
  const end = nameEnd(ws, at)
  if (!price || end <= nameAt || numberIn(ws, end, at)) return null
  return { counted: count !== null || ws.slice(i, nameAt).some(isUnit), name: ws.slice(nameAt, end), nameAt, price }
}
/** The prices before `end` that belong to this name. */
const pricesOf = (ws: Word[], name: Word[] = [], end: number) => pricesBefore(ws, end).filter((p) => {
  const e = nameEnd(ws, p.at)
  return name.length > 0 && e >= name.length && sameWords(ws.slice(e - name.length, e), name)
})

/** "Milk 1000 no milk 1250", and "taxi 5000 no bus 5000", where only the name was wrong: the item at `j` in place of the one before `end`. */
function itemAgain(ws: Word[], end: number, j: number, bare: boolean): Word[] | null {
  const now = itemAt(ws, j)
  if (!now) return null
  const same = pricesOf(ws, now.name, end), last = pricesBefore(ws, end).at(-1)
  if (same.length === 1 && !now.counted) return swapPrice(ws, same[0], now.price, end)
  const wrongName = same.length === 0 && !(bare && says(now.name[0], WITHOUT)) && last?.next === end && last.value === now.price.value && last.money === now.price.money && last.each === now.price.each
  const was = same.length === 1 ? same[0] : wrongName ? last : null
  if (!was) return null
  const e = nameEnd(ws, was.at)
  const start = wrongName ? nameStart(ws, e) : e - now.name.length
  if (start === e || numberIn(ws, e, was.at) || (wrongName && inOneName(ws, start))) return null
  return [...ws.slice(0, now.counted ? quantityStart(ws, start) : start), ...ws.slice(now.counted ? j : now.nameAt, now.price.next), ...ws.slice(was.next, end), ...ws.slice(now.price.next)]
}

/** "3 no 4 coffees", "5 no 6 thousand" and "12 no 15 dollars": a number that is no price yet, said again at `j`. */
function numberAgain(ws: Word[], end: number, j: number): Word[] | null {
  const measured = isUnit(ws[end - 1])
  const at = numberEndingAt(ws, measured ? end - 1 : end)
  const again = isStop(ws[j]) ? null : numberAt(ws, j)
  if (at === null || !again) return null
  const was = numberAt(ws, at)!, price = priceAt(ws, j)
  const thousands = again.raw === '' && again.value! >= 1000
  if (measured ? !isUnit(ws[again.next]) : price && !price.money && !thousands) return null
  const now = again.value ?? parseQuantity(again.raw) ?? 0
  return isTail(was.value ?? parseQuantity(was.raw) ?? 0, thousands ? now / 1000 : now) ? null : [...ws.slice(0, at), ...ws.slice(j)]
}

/** "Taxi sorry bus 5000": a name of as many words, or with the same last word ("coffee sorry large coffee"). */
function nameAgain(ws: Word[], end: number, j: number): Word[] | null {
  let from = j
  while (FILLERS.has(ws[from]?.lw) || says(ws[from], 'on|at|from|in|to')) from++
  let to = from
  while (isNameWord(ws[to])) to++
  const start = nameStart(ws, end)
  if (start === end || to === from || inOneName(ws, start) || (end - start !== to - from && ws[end - 1].lw !== ws[to - 1].lw)) return null
  return [...ws.slice(0, start), ...ws.slice(from)]
}

/** What was said before `end`, put right by the price, the number, the item or the name at `j`; null when it isn't clear which it takes back. */
function takeBack(ws: Word[], end: number, j: number, bare: boolean): Word[] | null {
  if (bare && isNoName(ws, j - 1)) return null
  const prices = pricesBefore(ws, end), last = prices.at(-1)
  if (last?.next === end) {
    const now = priceAt(ws, j, last.money === 'USD' && !isNameWord(ws[j + 1]) ? 0 : undefined) // "12 dollars no 15"
    const saysNameAgain = now && isNameWord(ws[now.next]) && ws[now.next].lw === ws[nameEnd(ws, last.at) - 1]?.lw // "eggs 5000 no 300 eggs 6000"
    if (now) return saysNameAgain ? null : swapPrice(ws, last, now, end)
  } else {
    const number = numberAgain(ws, end, j)
    if (number) return number
    const now = priceAt(ws, j)
    if (now) return last && prices.length === 1 && ends(ws, now.next) ? swapPrice(ws, last, now, end) : null // "5000 on a taxi, sorry, 6000"
  }
  return itemAgain(ws, end, j, bare) ?? (bare ? null : nameAgain(ws, end, j)) // "taxi no bus" may be a name
}

/** Whether "actually" at `i` stands between two prices of one thing, unlike in "taxi 5000 coffee actually 2000" and "bread 500 actually milk 1000". */
function saidAgain(ws: Word[], i: number, end: number, j: number): boolean {
  const now = priceAt(ws, j), last = pricesBefore(ws, end).at(-1)
  if (!now) return says(ws[i], 'actually') && pricesOf(ws, itemAt(ws, j)?.name, end).length > 0
  return !!last && (last.next === end || (ends(ws, now.next) && !(isNameWord(ws[last.at - 1]) && isNameWord(ws[end - 1]))))
}

/**
 * "Taxi 5000 no 6000" is 6000: what is said after the cue takes the place of the last thing like it. Where it isn't clear what is
 * taken back ("taxi 5000 no bus 6000"), the place is marked and reported.
 */
function corrections(ws: Word[]): Word[] {
  for (let i = 1; i < ws.length; i++) {
    const cue = cueAt(ws, i)
    if (!cue) continue
    const bare = cue.next === i + 1 && says(ws[i], 'no') && !isStop(ws[cue.next]) && !isPause(ws[cue.next]) // it may be part of a name
    if (bare && isPlainNo(ws, i)) continue
    const end = skipPausesBack(ws, i), said = skipPauses(ws, cue.next)
    let j = firstPhrase(ws, said, ['it|that was|is', "it's|that's", 'i|we paid|spent|gave']) ?? said
    while (isPause(ws[j]) || ROUGHLY.has(ws[j]?.lw)) j++
    const now = priceAt(ws, j), prices = pricesBefore(ws, end)
    if (!cue.sure && !saidAgain(ws, i, end, j)) continue
    const fixed = takeBack(ws, end, j, bare)
    if (fixed) return corrections(fixed)
    const filler = says(ws[i], 'i') && (now ? prices.length === 0 : !isStop(ws[said]) && !isNameWord(ws[said])) // "taxi I mean 5000", "5000 I mean on a taxi"
    if (!filler) return [...ws.slice(0, i), unreadable(ws[i]), ...ws.slice(i + 1)]
    i = cue.next - 1
  }
  return ws
}

export function repair(ws: Word[]): Word[] {
  return [fractions, punctuation, misheardNames, homophones, dinars, mergedNumbers, clockTimes, corrections, counts].reduce((words, step) => step(words), ws)
}

/**
 * The text without the commas between a price and words, for when dictation put them at pauses ("Bread 500 milk, 1000 taxi, 5000").
 * One between two names stays, because "bread, milk 1000" may be two things, and so does one between two numbers: "bread five
 * hundred, fifty eggs" isn't 550. In "taxi 5000, sold phone 100000" the comma starts something that isn't spending.
 */
export function withoutPauses(text: string): string {
  const ws = split(text)
  const pauses = ws.filter((w, i) => {
    if (!says(w, ',')) return false
    const priceEnds = pricesBefore(ws, i).at(-1)?.next === i
    let first = i + 1
    while (says(ws[first], 'and') || NOISE.has(ws[first]?.lw)) first++
    if (isStop(ws[first]) || NOT_SPENDING.has(ws[first].lw) || firstPhrase(ws, first, NEVER_OPENING)) return false
    const count = numberEndingAt(ws, isUnit(ws[i - 1]) ? i - 1 : i)
    if (count !== null && !priceEnds && isStop(ws[count - 1]) && isNameWord(ws[first])) return true // "2 kg, tomatoes 3000", but not "apples 2 kg, tomatoes 3000"
    return priceEnds ? !numberAt(ws, i + 1) : priceAt(ws, i + 1) !== null && numberEndingAt(ws, i) === null
  })
  return pauses.reduceRight((left, comma) => left.slice(0, comma.start) + left.slice(comma.end), text)
}
