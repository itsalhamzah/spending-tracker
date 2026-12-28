import { addDays } from '../domain/dates'
import { parseQuantity } from '../domain/money'
import type { Currency, PaymentMethod, Unit } from '../domain/types'
import {
  BACK_REFERENCES, BASE_VERBS, DINAR_WORDS, DOLLAR_WORDS, HELPERS, LINKS, NOISE, NOT_SPENDING, OPENERS, PAST_VERBS, ROUGHLY,
  SMALL_NUMBERS, SPEAKER, TENS, THING, UNIT_WORDS, type VerbKind,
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
export type Tok = NumTok
  | (At & { k: 'unit'; unit: Unit })
  | (At & { k: 'verb'; verb: VerbKind })
  | (At & { k: 'break'; strong: boolean }) // strong: a new sentence or line; otherwise a comma
  | (At & { k: 'x' | 'each' | 'word' | 'and' | 'link' | 'bad' })

type Word = At & { lw: string }

const D = '\\d٠-٩۰-۹'
const CHUNK = new RegExp(`\\n|\\$|[،,;!?]|(?:[^\\s$،,;!?]|(?<=[${D}]),(?=[${D}]))+`, 'g')
const NUM = new RegExp(`^[${D}][${D}.,٬٫]*$`)
const GLUED = new RegExp(`^([${D}][${D}.,٬٫]*?)([a-z]+)$`, 'i') // "2kg", "3k", "5000iqd": a number written against a word
const ABBREVIATION = /^(dr|mr|mrs|ms|st|no)$/i
const isWord = (t: Tok | undefined, ...words: string[]) => t?.k === 'word' && words.includes(t.w.toLowerCase())

/** The text cut into words, numbers and stops. A stop is one of , ; ! ? a new line, or a full stop that ends a word. */
function split(text: string): Word[] {
  const out: Word[] = []
  const push = (start: number, w: string) => { if (w) out.push({ start, end: start + w.length, w, lw: w.toLowerCase().replace(/[’‘]/g, "'") }) }
  for (const m of text.matchAll(CHUNK)) {
    const w = m[0].replace(/(?<=.)[.…]+$/, '')
    const glued = GLUED.exec(w)
    const tens = /^([a-z]+)-([a-z]+)$/i.exec(w)
    const tail = glued?.[2].toLowerCase() ?? ''
    if (glued && (tail === 'k' || Object.hasOwn(UNIT_WORDS, tail) || DINAR_WORDS.has(tail) || DOLLAR_WORDS.has(tail))) {
      push(m.index, glued[1])
      push(m.index + glued[1].length, glued[2])
    } else if (tens && Object.hasOwn(TENS, tens[1].toLowerCase()) && Object.hasOwn(SMALL_NUMBERS, tens[2].toLowerCase())) {
      push(m.index, tens[1])
      push(m.index + tens[1].length + 1, tens[2])
    } else if (w.length < m[0].length && ABBREVIATION.test(w)) push(m.index, m[0])
    else {
      push(m.index, w)
      if (w.length < m[0].length) push(m.index + w.length, '.')
    }
  }
  return out
}

const isStop = (w: Word | undefined) => !w || /^[\n.…،,;!?]$/.test(w.w)
const isCurrency = (w: Word | undefined) => !!w && (DOLLAR_WORDS.has(w.lw) || DINAR_WORDS.has(w.lw))
const own = <T>(map: Record<string, T>, key: string | undefined): T | undefined => (key !== undefined && Object.hasOwn(map, key) ? map[key] : undefined)
const SCALES: Record<string, number> = { thousand: 1000, million: 1_000_000 }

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

/**
 * A number at `i`: digits, or a spoken number like "twenty five thousand" or "two hundred and fifty".
 * After a hundred or a thousand, more is added only when it can't be the next item's quantity:
 * "five hundred and two coffees" is 500 and then 2 coffees.
 */
function numberAt(ws: Word[], i: number): { raw: string; value: number | null; next: number } | null {
  const scaleAt = (j: number) => own(SCALES, ws[j]?.lw)
  const skipA = (j: number) => (ws[j]?.lw === 'a' || ws[j]?.lw === 'an' ? j + 1 : j)

  if (ws[i].lw === 'half') {
    const j = skipA(i + 1)
    if (scaleAt(j)) return { raw: '', value: scaleAt(j)! / 2, next: j + 1 }
    return own(UNIT_WORDS, ws[j]?.lw) ? { raw: '', value: 0.5, next: j } : null
  }

  const digits = NUM.test(ws[i].w)
  let j = i
  let group: number // the part being read, below a thousand
  if (digits) {
    const n = parseQuantity(ws[i].w)
    if (n != null && ws[i + 1]?.lw === 'k' && ws[i + 1].start === ws[i].end) return { raw: '', value: n * 1000, next: i + 2 }
    if (n == null) return { raw: ws[i].w, value: null, next: i + 1 }
    group = n
    j = i + 1
  } else {
    const first = belowHundred(ws, i)
    if (first) { group = first.value; j = first.next }
    else if (ws[skipA(i)]?.lw === 'hundred' || scaleAt(skipA(i))) { group = 1; j = skipA(i) }
    else return null
  }
  if (ws[j]?.lw === 'and' && skipA(j + 1) > j + 1 && ws[j + 2]?.lw === 'half') { group += 0.5; j += 3 }
  else if (digits && ws[j]?.lw !== 'hundred' && !scaleAt(j)) return { raw: ws[i].w, value: null, next: j }

  const hundreds = (value: number, at: number): { value: number; next: number } => {
    if (ws[at]?.lw !== 'hundred') return { value, next: at }
    const joined = ws[at + 1]?.lw === 'and'
    const rest = belowHundred(ws, at + (joined ? 2 : 1))
    if (rest && (rest.value % 50 === 0 || scaleAt(rest.next) || isCurrency(ws[rest.next]))) return { value: value * 100 + rest.value, next: rest.next }
    return { value: value * 100, next: at + 1 }
  }
  let total = 0
  ;({ value: group, next: j } = hundreds(group, j))
  while (scaleAt(j)) {
    total += group * scaleAt(j)!
    group = 0
    j++
    const joined = ws[j]?.lw === 'and'
    const more = belowHundred(ws, j + (joined ? 1 : 0))
    if (!more) break
    const h = hundreds(more.value, more.next)
    const ends = isStop(ws[h.next]) || isCurrency(ws[h.next]) || ['for', 'on', 'at', 'from', 'in'].includes(ws[h.next].lw)
    if (scaleAt(h.next) || (h.next > more.next && (!joined || ends))) { group = h.value; j = h.next }
    else break
  }
  return { raw: '', value: total + group, next: j }
}

const PAYMENTS: Record<string, PaymentMethod> = { zaincash: 'zaincash', cash: 'cash', card: 'card', fib: 'fib', qi: 'qi' }
const DAYS: [string[], number][] = [
  [['the', 'day', 'before', 'yesterday'], -2], [['day', 'before', 'yesterday'], -2], [['yesterday'], -1], [['last', 'night'], -1],
  [['today'], 0], [['tonight'], 0], [['this', 'morning'], 0], [['this', 'afternoon'], 0], [['this', 'evening'], 0],
]
const PHRASES = [['for', 'example'], ['i', 'think'], ['i', 'guess'], ['in', 'total'], ['something', 'like'], ['as', 'well'], ['or', 'so']]

export interface Tokens { toks: Tok[]; payment: PaymentMethod | null; date: string | null; dollarSign: boolean }

/** Reads the words, takes out the payment method, the day and the words that say nothing, and marks numbers, units and verbs. */
export function tokenize(text: string, today: string): Tokens {
  const ws = split(text)
  const toks: Tok[] = []
  let payment: PaymentMethod | null = null
  let date: string | null = null
  const says = (i: number, phrase: string[]) => phrase.every((w, n) => ws[i + n]?.lw === w)
  const span = (i: number, next: number): At => ({ start: ws[i].start, end: ws[next - 1].end, w: text.slice(ws[i].start, ws[next - 1].end) })
  const atStart = () => toks.length === 0 || toks[toks.length - 1].k === 'break'

  for (let i = 0; i < ws.length;) {
    const { lw } = ws[i]
    if (isStop(ws[i])) { toks.push({ ...span(i, i + 1), k: 'break', strong: lw !== ',' && lw !== '،' }); i++; continue }
    if (lw === 'then') { toks.push({ ...span(i, i + 1), k: 'break', strong: true }); i++; continue }
    if (says(i, ['after', 'that'])) { toks.push({ ...span(i, i + 2), k: 'break', strong: true }); i += 2; continue }

    const day = DAYS.find(([phrase]) => says(i, phrase))
    if (day) { date = addDays(today, day[1]); i += day[0].length; continue }
    const zain = says(i, ['zain', 'cash'])
    const method = zain ? 'zaincash' : own(PAYMENTS, lw)
    if (method) {
      payment = method
      if (isWord(toks[toks.length - 1], 'my', 'a', 'the')) toks.pop()
      if (isWord(toks[toks.length - 1], 'by', 'with', 'in', 'using', 'via', 'on')) toks.pop()
      i += zain ? 2 : 1
      continue
    }
    const phrase = PHRASES.find((p) => says(i, p))
    if (phrase) { i += phrase.length; continue }
    if (lw === 'for' && ['me', 'us', 'myself', 'everyone'].includes(ws[i + 1]?.lw)) { // "for me and my friends"
      i += says(i + 2, ['and', 'my']) && !isStop(ws[i + 4]) ? 5 : 2
      continue
    }
    if (NOISE.has(lw) || (OPENERS.has(lw) && atStart())) { i++; continue }

    const number = numberAt(ws, i)
    if (number) {
      toks.push({ ...span(i, number.next), k: 'num', raw: number.raw, value: number.value, cur: null })
      i = number.next
      continue
    }
    if (isCurrency(ws[i])) { i = currency(ws, i, toks, span); continue }
    if ((lw === 'a' || lw === 'an') && ws[i + 1]) {
      const unit = own(UNIT_WORDS, ws[i + 1].lw)
      // "a dollar", "a kilo of tomatoes"
      if (unit || (DOLLAR_WORDS.has(ws[i + 1].lw) && ws[i + 1].w !== '$')) {
        toks.push({ ...span(i, i + 1), k: 'num', raw: '1', value: null, cur: null })
        i++
        continue
      }
    }
    const verb = verbAt(ws, i)
    if (verb) {
      if (verb.kind !== 'none') toks.push({ ...span(i, verb.next), ...(verb.kind === 'bad' ? { k: 'bad' } : { k: 'verb', verb: verb.kind }) })
      i = verb.next
      continue
    }
    const unit = own(UNIT_WORDS, lw)
    if (unit) {
      const before = toks[toks.length - 1]
      toks.push({ ...span(i, i + 1), k: 'unit', unit })
      i++
      if (before?.k === 'num' && says(i, ['and', 'a', 'half'])) { // "a kilo and a half"
        before.value = (before.value ?? parseQuantity(before.raw) ?? 0) + 0.5
        i += 3
      }
      continue
    }
    const at = span(i, i + 1)
    if (lw === 'x' || lw === '×') toks.push({ ...at, k: 'x' })
    else if (lw === 'each') toks.push({ ...at, k: 'each' })
    else if (lw === 'and') toks.push({ ...at, k: 'and' })
    else if (LINKS.has(lw)) toks.push({ ...at, k: 'link' })
    else if (NOT_SPENDING.has(lw) && atStart()) toks.push({ ...at, k: 'bad' })
    else if (lw === 'total' && !isStop(ws[i + 1]) && (LINKS.has(ws[i + 1].lw) || numberAt(ws, i + 1))) toks.push({ ...at, k: 'verb', verb: 'spend' })
    else if (lw === 'total' && toks[toks.length - 1]?.k === 'num') { /* "5000 total" */ }
    else if (BACK_REFERENCES.has(lw) || (ROUGHLY.has(lw) && !isStop(ws[i + 1]) && (numberAt(ws, i + 1) || ROUGHLY.has(ws[i + 1].lw) || ws[i + 1].w === '$'))) { /* says nothing */ }
    else toks.push({ ...at, k: 'word' })
    i++
  }
  return { toks, payment, date, dollarSign: text.includes('$') }
}

/** Puts a currency word or sign on the number it belongs to. Left alone, "dollar" is a word and the rest are dropped. */
function currency(ws: Word[], i: number, toks: Tok[], span: (i: number, next: number) => At): number {
  const cur: Currency = DOLLAR_WORDS.has(ws[i].lw) ? 'USD' : 'IQD'
  const goesFirst = ws[i].w === '$' || ws[i].lw === 'usd' || ws[i].lw === 'iqd'
  const before = toks[toks.length - 1]
  const after = goesFirst && !isStop(ws[i + 1]) ? numberAt(ws, i + 1) : null
  const sign = ws[i].w === '$'
  if (sign && after) { // "$5"
    toks.push({ ...span(i, after.next), k: 'num', raw: after.raw, value: after.value, cur })
    return after.next
  }
  if (isWord(before, 'us', 'american', 'iraqi')) toks.pop()
  const number = toks[toks.length - 1]
  if (number?.k === 'num' && !number.cur) {
    number.cur = cur
    number.w += ` ${ws[i].w}`
    number.end = ws[i].end
    return i + 1
  }
  if (after) {
    toks.push({ ...span(i, after.next), k: 'num', raw: after.raw, value: after.value, cur })
    return after.next
  }
  if (cur === 'USD' && !sign) toks.push({ ...span(i, i + 1), k: 'word' })
  return i + 1
}

/** "I have just paid", "it cost me", "bought". `bad`: the speaker did something that isn't spending, or not yet. */
function verbAt(ws: Word[], i: number): { kind: VerbKind | 'bad' | 'none'; next: number } | null {
  const { lw } = ws[i]
  const skipNoise = (j: number) => { while (ws[j] && NOISE.has(ws[j].lw)) j++; return j }
  if (THING.has(lw)) {
    const j = skipNoise(i + 1)
    if (lw.endsWith("'s")) return { kind: 'spend', next: i + 1 }
    return ws[j] && LINKS.has(ws[j].lw) ? { kind: 'spend', next: j + 1 } : null
  }
  const speaker = SPEAKER.has(lw)
  if (!speaker && !own(PAST_VERBS, lw)) return null
  let j = skipNoise(speaker ? i + 1 : i)
  let had = -1
  while (ws[j] && HELPERS.has(ws[j].lw)) {
    if (ws[j].lw === 'had' || ws[j].lw === 'have') had = j
    j = skipNoise(j + 1)
  }
  if (speaker && isStop(ws[j]) && had < 0) return { kind: 'none', next: j } // "I, um, spent"
  const kind = own(PAST_VERBS, ws[j]?.lw) ?? (speaker || had >= 0 ? own(BASE_VERBS, ws[j]?.lw) : undefined)
  const next = ws[j + 1]?.lw
  if ((ws[j]?.lw === 'got' && next === 'paid') || (ws[j]?.lw === 'gave' && (next === 'me' || next === 'us'))) return { kind: 'bad', next: j + 2 } // money in
  if (kind === 'go' && next === 'to' && own(BASE_VERBS, ws[j + 2]?.lw)) return { kind: own(BASE_VERBS, ws[j + 2].lw)!, next: j + 3 } // "went to buy"
  if (kind) return { kind, next: j + 1 }
  if (had >= 0) return { kind: 'buy', next: had + 1 } // "I had a coffee"
  return speaker ? { kind: 'bad', next: j } : null
}
