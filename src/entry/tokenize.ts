import { addDays } from '../domain/dates'
import { parseAmount, parseQuantity } from '../domain/money'
import type { Currency, PaymentMethod, Unit } from '../domain/types'
import { dateAt, daysFrom } from './calendar'
import { withoutCompany } from './company'
import { isNoName, repair } from './speech'
import { ALL_OR_EACH } from './times'
import {
  BACK_REFERENCES, CARD_KINDS, DINAR_WORDS, DOLLAR_WORDS, EMPTY_PHRASES, FILLERS, HELPERS, LINK_PHRASES, LINKS, NEVER_OPENING, NEVER_PHRASES, NEVER_SPENDING, NOISE, NOT_SPENDING, OPENERS, ORDERS,
  PAST_VERBS, PURPOSE, PURPOSE_AFTER_TO, ROUGHLY, SMALL_NUMBERS, SOFT_OPENERS, SOMEONE, SPEAKER, SPOKEN_VERBS, TENS, THING, UNIT_WORDS, WEEKDAYS, type VerbKind,
} from './words'

/** Where a token stands in the typed text, and its text (`w`), so a problem or a store name is shown as typed. */
interface At { start: number; end: number; w: string }
export type NumTok = At & {
  k: 'num'
  raw: string
  /** Set when the number was worked out ("twenty five thousand", "3k"); otherwise `raw` is read as an amount or a quantity. */
  value: number | null
  cur: Currency | null
}
export type VerbTok = At & {
  k: 'verb'
  verb: VerbKind
  /** The verb itself, without "I have just ...". */
  word: string
  /** Whether "I" or "we" did it. */
  spoken: boolean
}
export type Tok = NumTok | VerbTok
  | (At & { k: 'unit'; unit: Unit })
  | (At & { k: 'break'; mark: 'comma' | 'colon' | 'sentence' | 'line' })
  | (At & { k: 'x' | 'each' | 'word' | 'and' | 'link' | 'bad' | 'ask' }) // `ask`: a day or a count that isn't clear

export type Word = At & { lw: string }

const D = '\\d٠-٩۰-۹'
const CHUNK = new RegExp(`\\n|\\$|[،,;!?&]|(?:[^\\s$،,;!?&]|(?<=[${D}]),(?=[${D}]))+`, 'g')
const NUM = new RegExp(`^[${D}][${D}.,٬٫]*$`)
const GLUED = new RegExp(`^([${D}][${D}.,٬٫]*?)([a-z]+)$`, 'i') // "2kg", "3k", "5000iqd": a number written against a word
const ABBREVIATION = /^(dr|mr|mrs|ms|st|no)$/i
const DASH = /^[-–—=]$/
const STOP = /^[\n.…،,;:!?]$/
const own = <T>(map: Record<string, T>, key: string | undefined): T | undefined => (key !== undefined && Object.hasOwn(map, key) ? map[key] : undefined)
const isWord = (t: Tok | undefined, ...words: string[]) => t?.k === 'word' && words.includes(t.w.toLowerCase())

/** The text cut into words, numbers and stops. A stop is one of , ; : ! ? a new line, or a full stop that ends a word. */
export function split(text: string): Word[] {
  const out: Word[] = []
  const push = (start: number, w: string) => { if (w) out.push({ start, end: start + w.length, w, lw: w.toLowerCase().replace(/[’‘]/g, "'") }) }
  for (const m of text.matchAll(CHUNK)) {
    const w = m[0].replace(/(?<=.)[.…:]+$/, '')
    const glued = GLUED.exec(w)
    const tens = /^([a-z]+)-([a-z]+)$/i.exec(w)
    const tail = glued?.[2].toLowerCase() ?? ''
    if (w.length < m[0].length && ABBREVIATION.test(w)) { push(m.index, m[0]); continue }
    if (glued && (tail === 'k' || own(UNIT_WORDS, tail) || DINAR_WORDS.has(tail) || DOLLAR_WORDS.has(tail))) {
      push(m.index, glued[1])
      push(m.index + glued[1].length, glued[2])
    } else if (tens && own(TENS, tens[1].toLowerCase()) && own(SMALL_NUMBERS, tens[2].toLowerCase())) {
      push(m.index, tens[1])
      push(m.index + tens[1].length + 1, tens[2])
    } else push(m.index, w)
    if (w.length < m[0].length) push(m.index + w.length, m[0].endsWith(':') ? ':' : '.')
  }
  return out
}

export const isStop = (w: Word | undefined) => !w || STOP.test(w.w)
export const isCurrency = (w: Word | undefined) => !!w && (DOLLAR_WORDS.has(w.lw) || DINAR_WORDS.has(w.lw))

/** Matches "on my|the way home?" at `i`; returns where it ends, or null. */
export function phraseAt(ws: Word[], i: number, phrase: string): number | null {
  let j = i
  for (const part of phrase.split(' ')) {
    const optional = part.endsWith('?')
    if (ws[j] && part.replace('?', '').split('|').includes(ws[j].lw)) j++
    else if (!optional) return null
  }
  return j > i ? j : null
}
export function firstPhrase(ws: Word[], i: number, phrases: string[]): number | null {
  for (const p of phrases) { const end = phraseAt(ws, i, p); if (end) return end }
  return null
}

// "alf" and "alaf" are how a thousand is said in Iraq ("taxi 5 alf").
const SCALES: Record<string, number> = { thousand: 1000, thousands: 1000, alf: 1000, alaf: 1000, ألف: 1000, الف: 1000, آلاف: 1000, الاف: 1000, million: 1_000_000 }

/** 1–99 in words at `i`: "five", "fifteen", "twenty five". */
function belowHundred(ws: Word[], i: number): { value: number; next: number } | null {
  const tens = own(TENS, ws[i]?.lw)
  if (tens !== undefined) {
    const unit = own(SMALL_NUMBERS, ws[i + 1]?.lw)
    return unit !== undefined && unit < 10 ? { value: tens + unit, next: i + 2 } : { value: tens, next: i + 1 }
  }
  const small = own(SMALL_NUMBERS, ws[i]?.lw)
  return small === undefined ? null : { value: small, next: i + 1 }
}

const SMALL_WORDS = new Set([
  ...FILLERS, ...NOISE, ...ROUGHLY, ...LINKS, ...SPEAKER, ...THING, ...SOMEONE, ...BACK_REFERENCES, ...HELPERS, ...Object.keys(PAST_VERBS), ...Object.keys(SPOKEN_VERBS),
  ...Object.keys(SMALL_NUMBERS), ...Object.keys(TENS), ...Object.keys(SCALES), ...Object.keys(UNIT_WORDS), ...DINAR_WORDS, ...DOLLAR_WORDS, ...NEVER_SPENDING,
  ...'and but so because then no on at from in with by to worth each per hundred k grand lend lended loaned borrow back repaid'.split(' '),
])
/** Whether a word may be part of the name of a thing, a place or a person, and not one that only holds the sentence together. */
export const isNameWord = (w: Word | undefined): w is Word => !!w && /^\p{L}/u.test(w.w) && !SMALL_WORDS.has(w.lw)

export interface Reading { raw: string; value: number | null; next: number }

/**
 * A number at `i`: digits, or a spoken number like "twenty five thousand" or "two hundred and fifty".
 * After a hundred or a thousand, more is added only when it can't be the next item's quantity:
 * "five hundred and two coffees" is 500 and then 2 coffees.
 */
export function numberAt(ws: Word[], i: number): Reading | null {
  const scaleAt = (j: number) => own(SCALES, ws[j]?.lw)
  const says = (j: number, ...words: string[]) => words.every((w, n) => w.split('|').includes(ws[j + n]?.lw))
  const skipA = (j: number) => (says(j, 'a|an') ? j + 1 : j)

  // "half a kilo", "a quarter of a kilo", "half a million", "half a dozen", "a couple of"
  const part = says(skipA(i), 'half') ? 0.5 : says(skipA(i), 'quarter') ? 0.25 : null
  if (part) {
    let j = skipA(i) + 1
    if (says(j, 'of')) j++
    j = skipA(j)
    if (scaleAt(j)) return { raw: '', value: scaleAt(j)! * part, next: j + 1 }
    if (says(j, 'dozen')) return { raw: '', value: 12 * part, next: j + 1 }
    return own(UNIT_WORDS, ws[j]?.lw) ? { raw: '', value: part, next: j } : null
  }
  if (says(skipA(i), 'dozen')) return { raw: '', value: 12, next: skipA(i) + 1 }
  if (says(i, 'a', 'couple')) return { raw: '', value: 2, next: i + 2 }

  const digits = NUM.test(ws[i].w)
  let j = i
  let group: number // the part being read, below a thousand
  if (digits) {
    const n = parseQuantity(ws[i].w)
    if (n == null) return { raw: ws[i].w, value: null, next: i + 1 }
    group = n
    j = i + 1
  } else {
    const first = belowHundred(ws, i)
    if (first) { group = first.value; j = first.next }
    // "a thousand", "hundred eggs". A bare "thousand" after a name has lost its number ("taxi fine thousand"): it is no 1,000.
    else if (says(skipA(i), 'hundred') || (scaleAt(skipA(i)) && !(says(i, 'thousand|thousands|million') && isNameWord(ws[i - 1])))) { group = 1; j = skipA(i) }
    else return null
  }
  if (says(j, 'k|grand')) return { raw: '', value: group * 1000, next: j + 1 }
  if (says(j, 'dozen')) return { raw: '', value: group * 12, next: j + 1 }
  if (says(j, 'and', 'a', 'half')) { group += 0.5; j += 3 }
  else if (digits && !says(j, 'hundred') && !scaleAt(j)) return { raw: ws[i].w, value: null, next: j }

  const hundreds = (value: number, at: number): { value: number; next: number } => {
    if (!says(at, 'hundred')) return { value, next: at }
    const rest = belowHundred(ws, at + (says(at + 1, 'and') ? 2 : 1))
    if (rest && (rest.value % 50 === 0 || scaleAt(rest.next) || isCurrency(ws[rest.next]))) return { value: value * 100 + rest.value, next: rest.next }
    return { value: value * 100, next: at + 1 }
  }
  let total = 0
  ;({ value: group, next: j } = hundreds(group, j))
  while (scaleAt(j)) {
    const scale = scaleAt(j)!
    total += group * scale
    group = 0
    j++
    if (says(j, 'and', 'a', 'half')) { total += scale / 2; j += 3; break }
    // "2 thousand 500"
    const digitsAfter = ws[j] && /^\d{3}$/.test(ws[j].w) ? Number(ws[j].w) : 0
    if (scale === 1000 && digitsAfter && digitsAfter % 50 === 0 && !says(j + 1, 'each') && !own(UNIT_WORDS, ws[j + 1]?.lw)) { group = digitsAfter; j++; break }
    const joined = says(j, 'and')
    const more = belowHundred(ws, j + (joined ? 1 : 0))
    if (!more) break
    const h = hundreds(more.value, more.next)
    const ends = isStop(ws[h.next]) || isCurrency(ws[h.next]) || says(h.next, 'for|on|at|from|in')
    if (scaleAt(h.next) || (h.next > more.next && (!joined || ends))) { group = h.value; j = h.next }
    else break
  }
  return { raw: '', value: total + group, next: j }
}

const PAYMENTS: Record<string, PaymentMethod> = { zaincash: 'zaincash', cash: 'cash', card: 'card', fib: 'fib', qi: 'qi' }
const DAYS: [string, number][] = [
  ['earlier today', 0], ['a couple of? days ago', -2], ['the? day before yesterday', -2], ['yesterday|yest|yday morning|afternoon|evening|night?', -1], ['last night', -1], ['a day ago', -1], ['a week ago', -7],
  ["today|tonight|today's|tonight's", 0], ["yesterday's", -1], ['this morning|afternoon|evening|noon', 0],
]
const DAY_NAME = 'sunday|monday|tuesday|wednesday|thursday|friday|saturday'

const SHORT_DAY = 'sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat'
/** What the word after "sun" or "mon" says that they are no day: "sun cream", "Sun tablets", "Mon Cheri". */
const NO_DAY = /^(?:cheri|creams?|screens?|glass(?:es)?|block|flowers?|lotion|hats?|shades?|visors?|oil|tan|dress|roof|light|dried|beds?|umbrellas?|spf|protection|tablets?|powder|detergent|dishwasher|liquid|soap|chips|cola)$/
/** Whether "fri" from `i` to `next` is a day there, and no part of a name ("black fri tv") or a day to come ("by fri"). */
function isShortDay(ws: Word[], i: number, next: number): boolean {
  const before = ws[i - 1], after = ws[next]
  if (!isStop(after) && NO_DAY.test(after.lw)) return false
  if (next - 2 >= i && /^(?:last|this)$/.test(ws[next - 2].lw)) return true
  if (ws[i].lw === 'on') return isStop(before) || isStop(after) || /^\d/.test(after.w)
  return isStop(before) ? !isStop(after) : /^\d/.test(before.w) || isCurrency(before)
}

/** `back`: how many days ago, below zero, or null when it isn't clear which day is meant. `dated`: said by its date. */
export interface Day { back: number | null; next: number; dated?: boolean }
/** A day at `i` ("last night", "two days ago", "on Friday", "25/12"): how many days back, and where it ends. */
export function dayAt(ws: Word[], i: number, today: string): Day | null {
  for (const [phrase, back] of DAYS) { const next = phraseAt(ws, i, phrase); if (next) return { back, next } }
  const dated = (date: string | null, next: number): Day => ({ back: date === null ? null : daysFrom(today, date), next, dated: true })
  const found = dateAt(ws, i, today)
  if (found) return dated(found.date, found.next)
  const n = own(SMALL_NUMBERS, ws[i].lw) ?? (/^\d{1,2}$/.test(ws[i].w) ? Number(ws[i].w) : null)
  if (n && phraseAt(ws, i + 1, 'days ago')) return { back: -n, next: i + 3 }
  const weekday = (date: string) => { const [y, m, d] = date.split('-').map(Number); return new Date(y, m - 1, d).getDay() }
  /** "Friday 25/12" and "Friday, 18 December", when that day was a Friday. The words start at `i` and the date at `at`. */
  const alsoDated = (at: number, named: number): Day | null => {
    const more = ws[at]?.w === ',' ? at + 1 : at
    const same = isStop(ws[more]) ? null : dateAt(ws, more, today, i)
    return same?.date && weekday(same.date) === named ? dated(same.date, same.next) : null
  }
  const last = phraseAt(ws, i, `on? last ${DAY_NAME}|${SHORT_DAY}`) !== null
  const next = phraseAt(ws, i, `on? last|this? ${DAY_NAME}|${SHORT_DAY} morning|afternoon|evening|night?`)
  if (!next) return null
  const said = ws.slice(i, next).find((w) => /^(?:sun|mon|tue|wed|thu|fri|sat)/.test(w.lw))!.lw
  const named = WEEKDAYS.findIndex((d) => d.startsWith(said.slice(0, 3)))
  const both = alsoDated(next, named)
  if (both) return both
  if (!WEEKDAYS.includes(said) && !isShortDay(ws, i, next)) return null
  const back = (weekday(today) - named + 7) % 7
  return { back: -(back === 0 && last ? 7 : back) + 0, next }
}

/** `twoDays`: two different days were said, and one entry has one day. `dated`: a day was said by its date. `company`: "with Ali", as typed. */
export interface Tokens { toks: Tok[]; payment: PaymentMethod | null; date: string | null; dollarSign: boolean; twoDays: boolean; dated: boolean; company: string | null }

/** Reads the words, takes out the payment method, the day, who came along and the words that say nothing, and marks numbers, units and verbs. */
export function tokenize(text: string, today: string, keepCompany = false): Tokens {
  const said = repair(split(text))
  const { ws, company } = keepCompany ? { ws: said, company: [] } : withoutCompany(said)
  const toks: Tok[] = []
  let twoDays = false, dated = false
  let payment: PaymentMethod | null = null
  let date: string | null = null
  const span = (i: number, next: number): At => ({ start: ws[i].start, end: ws[next - 1].end, w: next === i + 1 ? ws[i].w : text.slice(ws[i].start, ws[next - 1].end) }) // a repaired word as it was meant
  const prev = () => toks[toks.length - 1] as Tok | undefined
  const atStart = () => !prev() || prev()!.k === 'break'
  const clause = () => toks.slice(toks.findLastIndex((t) => t.k === 'break') + 1)
  const isPrice = (t: Tok) => t.k === 'num' && (!!t.cur || (t.value ?? parseAmount(t.raw, 'IQD') ?? 0) >= 250)
  const add = (i: number, next: number, k: 'x' | 'each' | 'word' | 'and' | 'link' | 'bad' | 'ask') => { toks.push({ ...span(i, next), k }); return next }

  for (let i = 0; i < ws.length;) {
    const { lw, w } = ws[i]
    const after = ws[i + 1]
    const nearNumber = prev()?.k === 'num' || (after && !isStop(after) && numberAt(ws, i + 1) !== null)

    // Stops
    const price = w === ':' && isCurrency(after) ? numberAt(ws, i + 2) : null // "Taxi: IQD 5,000", not "Mazi: IQD 5,000 for bread"
    if (w === ':' && !isStop(after) && (numberAt(ws, i + 1) || after.w === '$' || (price && ws[price.next]?.lw !== 'for'))) { i++; continue } // "Taxi: 5000"
    if (DASH.test(w) && nearNumber && prev()?.k !== 'num') { i++; continue } // "taxi - 5000"
    if (isStop(ws[i]) || DASH.test(w)) {
      toks.push({ ...span(i, i + 1), k: 'break', mark: w === '\n' ? 'line' : w === ':' ? 'colon' : w === ',' || w === '،' || DASH.test(w) ? 'comma' : 'sentence' })
      i++
      continue
    }
    const pause = phraseAt(ws, i, 'then') ?? phraseAt(ws, i, 'after that')
    if (pause) { toks.push({ ...span(i, pause), k: 'break', mark: 'line' }); i = pause; continue }
    if (lw === 'so' && !atStart() && SPEAKER.has(after?.lw)) { // "my phone broke, so I paid ...": the reason goes, unless it names a price
      if (!clause().some(isPrice) && clause()[0].k !== 'verb') toks.length -= clause().length
      else toks.push({ ...span(i, i + 1), k: 'break', mark: 'comma' })
      i++
      continue
    }
    if (lw === 'because' || lw === 'cause') { while (!isStop(ws[i]) && ws[i].lw !== 'and' && ws[i].lw !== 'so') i++; continue }

    // When and how it was paid
    const day = dayAt(ws, i, today)
    if (day) {
      if (day.back === null) { i = add(i, day.next, 'ask'); continue }
      if (day.dated) dated = true
      const said = addDays(today, day.back)
      if (date && date !== said) twoDays = true
      date = said
      i = day.next
      continue
    }
    const zain = phraseAt(ws, i, 'zain cash')
    const method = zain ? 'zaincash' : own(PAYMENTS, lw)
    if (lw === 'card' && ws[i - 1]?.lw === 'qi') { i++; continue } // "Qi card"
    if (method && !(lw === 'card' && isCardBought(clause(), isPrice))) {
      payment = method
      for (const before of [['credit', 'debit', 'bank', 'visa', 'master'], ['my', 'a', 'the'], ['by', 'with', 'in', 'using', 'via', 'on', 'through', 'from']]) if (isWord(prev(), ...before)) toks.pop()
      i = zain ?? i + 1
      continue
    }

    // Words that say nothing
    if (lw === 'when' && prev()?.k === 'num' && SPEAKER.has(after?.lw)) { i = add(i, i + 1, 'and'); continue } // "5000 when I had lunch"
    if (atStart()) {
      const order = firstPhrase(ws, i, ORDERS)
      if (order && !isStop(ws[order])) { i = order; continue }
    }
    if (lw === 'new' && /^(expense|spending|entry)$/.test(after?.lw)) { i += 2; continue } // "New expense: lunch 6000"
    if (/^(expense|spending|entry)$/.test(lw) && atStart() && isStop(after)) { i++; continue }
    if (lw === 'put' && atStart() && !isStop(after) && ws[numberAt(ws, i + 1)?.next ?? -1]?.lw === 'for') { i++; continue } // "Put 6000 for lunch"
    if ((lw === 'only' || lw === 'something') && prev()?.k === 'num') { i++; continue } // "5000 only on lunch"
    const wrong = firstPhrase(ws, i, NEVER_PHRASES) ?? (atStart() && !lastBill(ws, i) ? firstPhrase(ws, i, NEVER_OPENING) : null)
    if (wrong && !isStop(ws[wrong])) { i = add(i, wrong, 'bad'); continue }
    const empty = firstPhrase(ws, i, EMPTY_PHRASES)
    if (empty) { i = empty; continue }
    if (lw === 'for' && ['me', 'us', 'myself', 'everyone', 'ourselves'].includes(after?.lw)) { // "for me and my friends"
      i += phraseAt(ws, i + 2, 'and my') && !isStop(ws[i + 4]) ? 5 : 2
      continue
    }
    if (NOISE.has(lw) || (OPENERS.has(lw) && atStart())) { i++; continue }
    if (SOFT_OPENERS.has(lw) && (atStart() || lw === 'now') && (isStop(after) || SPEAKER.has(after.lw) || own(PAST_VERBS, after.lw))) { i++; continue }
    if ((lw === 'money' || lw === 'amount') && (nearNumber || prev()?.k === 'verb' || SPEAKER.has(after?.lw))) { if (isWord(prev(), 'the')) toks.pop(); i++; continue }

    // Numbers and currency
    // "7 Up" is a drink, not 7 of something.
    if (phraseAt(ws, i, '7|seven up|ups')) { add(i, i + 1, 'word'); i = add(i + 1, i + 2, 'word'); continue }
    const moved = cashMoved(ws, i, clause(), isPrice)
    if (moved) { i = add(i, moved, 'bad'); continue }
    const number = numberAt(ws, i)
    if (number) {
      toks.push({ ...span(i, number.next), k: 'num', raw: number.raw, value: number.value, cur: null })
      i = number.next
      continue
    }
    if (isCurrency(ws[i])) { i = currency(ws, i, toks, span); continue }
    if (/^cents?$/.test(lw) && prev()?.k === 'num') { i = cents(ws, i, toks); continue }
    if ((lw === 'a' || lw === 'an') && after) {
      // "a dollar", "a kilo of tomatoes"
      if (own(UNIT_WORDS, after.lw) || (DOLLAR_WORDS.has(after.lw) && after.w !== '$')) {
        toks.push({ ...span(i, i + 1), k: 'num', raw: '1', value: null, cur: null })
        i++
        continue
      }
    }

    // Verbs
    const forWhat = isWord(prev(), 'to', 'for') && ['num', 'verb'].includes(toks[toks.length - 2]?.k)
    if ((PURPOSE.has(lw) && (forWhat || prev()?.k === 'num' || prev()?.k === 'verb')) || (PURPOSE_AFTER_TO.has(lw) && forWhat && isWord(prev(), 'to'))) { // "8,000 to buy lunch"
      if (forWhat) toks.pop()
      toks.push({ ...span(i, i + 1), k: 'word', w: 'for' })
      i++
      continue
    }
    const verb = verbAt(ws, i, toks)
    if (verb) {
      if (verb.kind === 'bad') toks.push({ ...span(i, verb.next), k: 'bad' })
      else if (verb.kind === 'link') toks.push({ ...span(i, verb.next), k: 'link' })
      else if (verb.kind) toks.push({ ...span(i, verb.next), k: 'verb', verb: verb.kind, word: ws[verb.at].lw, spoken: SPEAKER.has(lw) })
      i = verb.next
      if (verb.kind && phraseAt(ws, i, 'up|out|off|down') && !isStop(ws[i + 1])) i++ // "filled up the car"
      continue
    }

    // Units and the rest
    const unit = own(UNIT_WORDS, lw)
    if (lw === 'per' && after && (own(UNIT_WORDS, after.lw) || ['one', 'person'].includes(after.lw))) { i = add(i, i + 2, 'each'); continue }
    if (unit) {
      const before = prev()
      toks.push({ ...span(i, i + 1), k: 'unit', unit })
      i++
      if (before?.k === 'num' && phraseAt(ws, i, 'and a half')) { // "a kilo and a half"
        before.value = (before.value ?? parseQuantity(before.raw) ?? 0) + 0.5
        i += 3
      }
      continue
    }
    const link = firstPhrase(ws, i, LINK_PHRASES)
    if (link) { i = add(i, link, 'link'); continue }
    if (w === ALL_OR_EACH) { i = add(i, i + 1, 'ask'); continue }
    if (lw === 'x' || lw === '×') { i = add(i, i + 1, 'x'); continue }
    if (lw === 'each') { i = add(i, phraseAt(ws, i, 'each one|way|time') ?? i + 1, 'each'); continue }
    const plus = lw === '+' || (lw === 'plus' && !!prev() && isPrice(prev()!))
    if (lw === 'and' || lw === '&' || plus) { i = add(i, i + 1, 'and'); continue }
    if (lw === 'is' && clause().some((t) => isWord(t, 'price'))) { i = add(i, i + 1, 'bad'); continue } // "the price of the phone is 200,000"
    if (LINKS.has(lw)) { i = add(i, i + 1, 'link'); continue }
    if (NEVER_SPENDING.has(lw) || (NOT_SPENDING.has(lw) && atStart() && !isNoName(ws, i))) {
      const paidOut = /^(salary|refund)$/.test(lw) && clause().some((t) => t.k === 'verb' && t.verb === 'spend')
      i = add(i, i + 1, paidOut ? 'word' : 'bad')
      continue
    }
    if (lw === 'total' && !isStop(after) && (LINKS.has(after.lw) || numberAt(ws, i + 1))) {
      toks.push({ ...span(i, i + 1), k: 'verb', verb: 'spend', word: 'total', spoken: true })
      i++
      continue
    }
    if (lw === 'left' && prev()?.k === 'num') { i = add(i, i + 1, 'bad'); continue } // "5000 left"
    if (lw === 'total' && prev()?.k === 'num') { i++; continue } // "5000 total"
    const nearly = phraseAt(ws, i, 'close to') ?? phraseAt(ws, i, 'more|less than')
    if (nearly && !isStop(ws[nearly]) && numberAt(ws, nearly)) { i = nearly; continue }
    const softens = ROUGHLY.has(lw) && !isStop(after) && (numberAt(ws, i + 1) || ROUGHLY.has(after.lw) || after.w === '$' || (lw === 'all' && after.lw === 'for'))
    if (BACK_REFERENCES.has(lw) || softens) { i++; continue }
    i = add(i, i + 1, 'word')
  }
  // "apples, 3 kilos, 4,500": the measure belongs to the name before it.
  const joined = toks.filter((t, i) => !(t.k === 'break' && t.mark === 'comma' && toks[i - 1]?.k === 'word' && toks[i + 1]?.k === 'num' && toks[i + 2]?.k === 'unit' && (!toks[i + 3] || toks[i + 3].k === 'break')))
  return { toks: joined, payment, date, dollarSign: text.includes('$'), twoDays, dated, company: company.map((c) => text.slice(c.start, c.end)).join(', ') || null }
}

/** "Last month rent", "last month electricity bill": which bill it is, not the day it was paid. */
const lastBill = (ws: Word[], i: number) => phraseAt(ws, i, 'last week|month|year') !== null && isNameWord(ws[i + 2])
  && [ws[i + 2], ws[i + 3]].some((w) => /^(rent|bills?|electricity|internet|wifi|generator|subscription|tuition|installments?|fees?)$/.test(w?.lw ?? ''))

/**
 * Cash from the bank is moved, not spent: "I took 100,000 out (of the bank)", "cash from the ATM", "withdrawal 50,000". Returns where
 * those words end. A fee for it is spent, and so is "I paid 5,000 from my account for internet".
 */
function cashMoved(ws: Word[], i: number, clause: Tok[], isPrice: (t: Tok) => boolean): number | null {
  const { lw } = ws[i]
  const verb = clause.find((t): t is VerbTok => t.k === 'verb'), said = clause.filter((t) => t !== verb)
  const went = verb?.verb === 'go'
  if (verb && !went && !/^(took|take|got|get)$/.test(verb.word)) return null
  const onlyMoney = !went && said.every(isPrice) && (said.length > 0 || !!verb || /^(cash|money)$/.test(ws[i - 1]?.lw))
  if (onlyMoney && (lw === 'out' || phraseAt(ws, i, 'from my|the? bank|atm|account|savings|saving'))) return i + 1
  if (/^withdraw(al|als|n)?$/.test(lw)) return /^(fees?|charges?)$/.test(ws[i + 1]?.lw) ? null : i + 1
  let after = i + 1
  while (after < ws.length && isStop(ws[after])) after++
  return lw === 'atm' && ws[after] && numberAt(ws, after) ? i + 1 : null // "ATM 100,000", "I went to the ATM, 100,000"
}

/** "Phone card", "gift card", or any card right after "bought": a thing, not a way to pay. */
function isCardBought(clause: Tok[], isPrice: (t: Tok) => boolean): boolean {
  const before = clause[clause.length - 1]
  if (before?.k !== 'word') return false
  const kind = before.w.toLowerCase()
  if (CARD_KINDS.has(kind)) return true
  const verb = clause.findLast((t) => t.k === 'verb')
  return verb?.k === 'verb' && verb.verb === 'buy' && !clause.some(isPrice) && !['by', 'with', 'using', 'via', 'on', 'my', 'the', 'a', 'credit', 'debit', 'bank', 'visa', 'master', 'qi'].includes(kind)
}

/** Puts a currency word or sign on the number it belongs to. Left alone, "dollar" is a word and the rest are dropped. */
function currency(ws: Word[], i: number, toks: Tok[], span: (i: number, next: number) => At): number {
  const cur: Currency = DOLLAR_WORDS.has(ws[i].lw) ? 'USD' : 'IQD'
  const sign = ws[i].w === '$'
  const goesFirst = sign || ws[i].lw === 'usd' || ws[i].lw === 'iqd'
  const after = goesFirst && !isStop(ws[i + 1]) ? numberAt(ws, i + 1) : null
  const take = (n: Reading) => { toks.push({ ...span(i, n.next), k: 'num', raw: n.raw, value: n.value, cur }); return n.next }
  if (sign && after) return take(after) // "$5"
  if (isWord(toks[toks.length - 1], 'us', 'american', 'iraqi')) toks.pop()
  const number = toks[toks.length - 1]
  if (number?.k === 'num' && !number.cur) {
    number.cur = cur
    number.w += ` ${ws[i].w}`
    number.end = ws[i].end
    return i + 1
  }
  if (after) return take(after)
  if (cur === 'USD' && !sign) toks.push({ ...span(i, i + 1), k: 'word' })
  return i + 1
}

/** "12 dollars and 50 cents" is one amount; "50 cents" is half a dollar. */
function cents(ws: Word[], i: number, toks: Tok[]): number {
  const part = toks.pop() as NumTok
  const joined = toks[toks.length - 1]?.k === 'and'
  const dollars = toks[toks.length - (joined ? 2 : 1)]
  const value = (part.value ?? parseQuantity(part.raw) ?? 0) / 100
  if (dollars?.k === 'num' && dollars.cur === 'USD') {
    if (joined) toks.pop()
    dollars.value = (dollars.value ?? parseAmount(dollars.raw, 'USD') ?? 0) + value
    dollars.end = ws[i].end
  } else toks.push({ ...part, end: ws[i].end, value, cur: 'USD' })
  return i + 1
}

/**
 * "I have just paid", "it cost me", "bought". `bad`: it isn't spending, not yet, or somebody else's; `link`: it only ties a thing
 * to its price ("the taxi charged me 5000"); no kind: words to skip.
 */
function verbAt(ws: Word[], i: number, toks: Tok[]): { kind: VerbKind | 'bad' | 'link' | null; at: number; next: number } | null {
  const { lw } = ws[i]
  const skipNoise = (j: number) => { while (ws[j] && NOISE.has(ws[j].lw)) j++; return j }
  const says = (j: number, words: string) => words.split('|').includes(ws[j]?.lw)

  // "it was", "they charged me"; "he bought" is somebody else's money.
  if (THING.has(lw) || SOMEONE.has(lw)) {
    const j = skipNoise(i + 1)
    if (lw === "it's" || lw === "that's" || (ws[j] && LINKS.has(ws[j].lw) && !SOMEONE.has(lw)) || (lw === 'they' && says(j, 'cost|were|are'))) {
      const at = lw.includes("'") ? i : j
      return { kind: 'spend', at, next: at + 1 }
    }
    const phrase = firstPhrase(ws, j, LINK_PHRASES)
    if (phrase) return { kind: 'spend', at: j, next: phrase }
    return SOMEONE.has(lw) ? { kind: 'bad', at: i, next: i + 1 } : null
  }

  const speaker = SPEAKER.has(lw)
  if (!speaker && !own(PAST_VERBS, lw)) {
    // "I go to KFC and spend 5000", "ended up spending"
    const spoken = toks.some((t) => t.k === 'verb' && t.spoken)
    const kind = spoken && toks[toks.length - 1]?.k === 'and' ? own(SPOKEN_VERBS, lw) : undefined
    return kind && kind !== 'do' && !['was', 'were', 'am'].includes(lw) ? { kind, at: i, next: i + 1 } : null
  }
  let j = skipNoise(speaker ? i + 1 : i)
  if (speaker && SPEAKER.has(ws[j]?.lw)) return { kind: null, at: i, next: j } // "I I spent"
  if (speaker && /^(i'm|im|we're)$/.test(lw)) return says(j, 'at|in') ? { kind: 'go', at: i, next: j } : { kind: 'bad', at: i, next: j }
  if (speaker && phraseAt(ws, j, 'ended up')) j += 2
  const ing: Record<string, VerbKind> = { spending: 'spend', paying: 'spend', buying: 'buy', getting: 'buy' }
  let fallback = -1 // "I had a coffee", "I did shopping", "I got a coffee"
  let had = false
  while (ws[j] && HELPERS.has(ws[j].lw)) {
    if (says(j, 'have') && says(skipNoise(j + 1), 'to')) return { kind: 'bad', at: j, next: j + 1 } // not paid yet
    if (says(j, 'had|did|got')) { fallback = j; had = true }
    j = skipNoise(j + 1)
  }
  if (speaker && isStop(ws[j]) && fallback < 0) return { kind: null, at: i, next: j } // "I, um, spent"
  const word = ws[j]?.lw
  const kind = own(PAST_VERBS, word) ?? (speaker || had ? own(SPOKEN_VERBS, word) : undefined) ?? (speaker && ws[j - 1]?.lw === 'up' ? own(ing, word) : undefined)
  if (kind) {
    if (ws[fallback]?.lw === 'got' && word === 'paid') return { kind: 'bad', at: j, next: j + 1 } // money in
    if (/^(gave|paid|charged|give|pay)$/.test(word!) && says(j + 1, 'me|us')) return { kind: 'bad', at: j, next: j + 2 }
    if (word === 'made' && !isStop(ws[j + 1]) && (numberAt(ws, j + 1) && !says(j + 1, 'a|an|one'))) return { kind: 'bad', at: j, next: j + 1 } // "I made 50,000"
    // "the taxi took 5,000"
    if (!speaker && word === 'took' && toks[toks.length - 1]?.k === 'word' && !isStop(ws[j + 1]) && numberAt(ws, j + 1) && !says(j + 1, 'a|an')) return { kind: 'link', at: j, next: j + 1 }
    if (kind === 'go') { // "went to buy", "went out to eat"
      const to = phraseAt(ws, j + 1, 'out|over? to')
      const then = to ? own(SPOKEN_VERBS, ws[to]?.lw) : undefined
      if (to && (then === 'buy' || then === 'spend')) return { kind: then, at: to, next: to + 1 }
      if (to && (PURPOSE.has(ws[to]?.lw) || PURPOSE_AFTER_TO.has(ws[to]?.lw))) return { kind: 'buy', at: to, next: to + 1 }
    }
    return { kind, at: j, next: j + 1 }
  }
  if (fallback >= 0) return { kind: 'buy', at: fallback, next: fallback + 1 }
  return speaker ? { kind: 'bad', at: i, next: j } : null
}
