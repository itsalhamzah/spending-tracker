import { parseAmount, parseQuantity, round2, westernDigits } from '../domain/money'
import type { Category, Currency, DraftItem, ParsedDraft, Unit } from '../domain/types'
import { commaSlip } from './commaSlip'
import { cardPurchase, isBankMessage, plainTotals, type SummaryLine, summaryLines, withoutLines } from './pasted'
import { withoutPauses } from './speech'
import { ALL_OR_EACH } from './times'
import { type NumTok, type Tok, tokenize, type VerbTok } from './tokenize'
import { COMMON, COUNTED, DAY_NAME, EDIBLE, FILLERS, FROM_SOMEONE, GIVER, HIDDEN_NUMBER, isNumbered, MEAL, MEASURES, MONEY_FROM, niceName, NO_ITEM, NOT_SHOPS, NOT_SPENT, PLACES, PLANS, RIDES, TECHNICAL, VERB_NOUNS, type VerbKind } from './words'

/** `problems`: the segments it couldn't read, as typed. `company`: who came along ("with Ali"), which isn't saved. */
export interface TextEntry { draft: ParsedDraft; problems: string[]; company?: string }

type Read = Omit<DraftItem, 'original_text' | 'category'>
interface Thing {
  name: string
  quantity: number
  unit: Unit
  /** With a quantity ("3 coffees"). */
  counted: boolean
}
interface Priced { read: Read; price: NumTok }
interface Where { start: number; end: number; sentence: number; line: number }
/** What one piece of the text says. Pieces of a sentence are put together afterwards. */
type Piece = Where & (
  // An item with its price. `led`: the amount came first ("5000 on bread"); `forAll`: "... for 5000", which may cover a list.
  | ({ k: 'item'; led: boolean; forAll: boolean } & Priced)
  // An amount on its own. `said`: with a verb ("I spent 5000"), or for a place ("5000 at KFC"), whose name is `place`.
  | { k: 'amount'; price: NumTok; each: boolean; said: boolean; spent: boolean; place: string | null }
  // Something named without a price. `said`: right after "bought" or "paid". `aside`: only the reason for going somewhere ("went for lunch").
  | ({ k: 'thing'; said: boolean; aside: boolean; known: boolean } & Thing)
  | { k: 'place'; name: string } // "I went to KFC"
  | { k: 'unread' }
)
type LoosePiece = Piece extends infer P ? (P extends Piece ? Omit<P, 'sentence' | 'line'> : never) : never
type Part = ({ k: 'item'; led: boolean; forAll: boolean } & Priced) | { k: 'amount'; price: NumTok; each: boolean } | ({ k: 'thing' } & Thing)

interface Numbers {
  amount: (t: NumTok) => number | null
  quantity: (t: NumTok) => number | null
  /** Too small to be a price, so "3 coffees" is a quantity. */
  isCount: (t: NumTok) => boolean
  /** Whether this is the name of something people buy, or that he bought before. */
  isThing: (name: string) => boolean
  isFood: (name: string) => boolean
}

const SMALLEST_IQD_NOTE = 250
const isNum = (t: Tok | undefined): t is NumTok => t?.k === 'num'
const isWord = (t: Tok | undefined, ...words: string[]) => t?.k === 'word' && words.includes(t.w.toLowerCase())
const inSet = (t: Tok | undefined, set: Set<string>) => t?.k === 'word' && set.has(t.w.toLowerCase())
const hasNum = (t: Tok[]) => t.some(isNum)
const onlyWords = (t: Tok[]) => t.every((x) => x.k === 'word' || x.k === 'and')
const verbOf = (seg: Tok[]): VerbTok | null => (seg[0]?.k === 'verb' ? seg[0] : null)
const capital = (w: string) => w.charAt(0).toUpperCase() + w.slice(1)
const placeName = (toks: Tok[]) => toks.flatMap((t) => t.w.split(/\s+/)).map(capital).join(' ')

export interface ReadOptions {
  today: string
  categoryFor: (name: string) => Category
  /** Places he has bought from before, so "lunch 8000 Mazi" finds the place without "at". */
  places?: string[]
  /** Whether he has bought something of this name before. */
  bought?: (name: string) => boolean
}

export function parseEntryText(typed: string, opts: ReadOptions): TextEntry {
  const text = unglued(typed, opts)
  return isBankMessage(text) ? readMessage(text, opts) : readReceipt(text, opts) ?? readTyped(plainTotals(text), opts, text)
}

const lastWord = (name: string) => name.toLowerCase().split(' ').at(-1)!
const isFood = (name: string, { categoryFor }: ReadOptions) => /^(?:Food|Groceries|Café)$/.test(categoryFor(name)) || EDIBLE.has(lastWord(name))
const isThing = (name: string, opts: ReadOptions) => opts.categoryFor(name) !== 'Other' || isFood(name, opts) || COMMON.has(lastWord(name)) || !!opts.bought?.(name)

/** "taxi7 milk 3" and "taxi 7milk 3" miss a space. Only for things he can mean, so "PS5" and "B12" stay. */
function unglued(text: string, opts: ReadOptions): string {
  const spaced = (joined: string, a: string, b: string) => (isThing(niceName([/\d/.test(a) ? b : a]), opts) ? `${a} ${b}` : joined)
  return text.replace(/(\d)(?=(?:thousand|alf)\b)/gi, '$1 ')
    .replace(/(?<![\p{L}\p{N}])(\p{L}{3,})-?(\d{1,6}k?)(?![\p{L}\p{N}])/gu, spaced)
    .replace(/(?<![\p{L}\p{N}.,])(\d{1,6})-?(\p{L}{3,})(?![\p{L}\p{N}])/gu, spaced)
}

const noDraft = (over: Partial<ParsedDraft>): ParsedDraft => ({ store: null, date: null, currency: 'IQD', payment_method: null, receipt_total: null, items: [], warnings: [], ...over })
const lineOf = (item: string, total: number, opts: ReadOptions): DraftItem => ({ ...priced(oneOf(item), total), original_text: null, category: opts.categoryFor(item) })

/** A bank's message is one purchase, named after the shop, or it isn't read at all. */
function readMessage(text: string, opts: ReadOptions): TextEntry {
  const bought = cardPurchase(text, opts.today)
  if (!bought) return { draft: noDraft({}), problems: [text.trim()] }
  const { shop, amount, currency, date, payment } = bought
  return { draft: noDraft({ store: shop, date, currency, payment_method: payment, items: [lineOf(shop, amount, opts)] }), problems: [] }
}

/**
 * A receipt ends with lines that are no items ("TOTAL IQD 10,250", "Cash 15,000", "Change 4,750"): they say what the items must
 * come to. When they don't, the total is reported and kept, so Review shows the difference. Null when there are no such lines.
 */
function readReceipt(text: string, opts: ReadOptions): TextEntry | null {
  const worth = (l: SummaryLine, currency: Currency) => parseAmount(l.num, l.cur ?? currency) ?? 0
  const all = summaryLines(text)
  const empty = all.filter((l) => l.kind === 'other' || worth(l, 'USD') === 0) // "Items: 3", "Tax 0"
  const lines = all.filter((l) => !empty.includes(l))
  const last = lines.findLast((l) => l.kind === 'total' || l.kind === 'net')
  if (!last && !lines.some((l) => l.kind === 'paid')) return null

  const { draft, problems } = readTyped(withoutLines(text, all), opts)
  const currency = draft.currency ?? 'IQD'
  const sum = (kind: SummaryLine['kind']) => lines.filter((l) => l.kind === kind).reduce((s, l) => s + worth(l, currency), 0)
  const paid = sum('paid') - sum('change')
  const due = !last ? paid : last.cur && last.cur !== currency ? null : worth(last, currency)
  const withTotal = (e: TextEntry): TextEntry => ({ ...e, draft: { ...e.draft, receipt_total: last && e.draft.items.length > 0 ? due : null } })

  const typed = readTyped(plainTotals(withoutLines(text, empty)), opts, text)
  if (last?.kind === 'net' && !lines.some((l) => l.kind === 'total')) {
    // "taxi 4000, net 35000" is the internet, unless it is what several things above it come to.
    const isTotal = draft.items.length > 1 && totalOf(draft.items) === due && !/\d/.test(withoutLines(text, all).slice(last.end))
    if (!isTotal) return typed
  } else if (typed.problems.length === 0) return withTotal(typed)
  if (draft.items.length === 0) return last ? readTyped(plainTotals(withoutLines(text, all.filter((l) => l !== last))), opts, text) : typed

  const extras = lines.filter((l) => l.kind === 'tax' || l.kind === 'off')
  const ways = [[], extras, extras.filter((l) => l.kind === 'tax'), extras.filter((l) => l.kind === 'off')]
    .map((some) => some.map((l) => lineOf(niceName(l.label.split(/\s+/)), l.kind === 'off' ? -worth(l, currency) : worth(l, currency), opts)))
  const added = ways.find((some) => totalOf([...draft.items, ...some]) === due)
  if (!added) return last ? withTotal({ draft, problems: [...problems, text.slice(last.start, last.end).trim()] }) : typed
  // "Total 10,000, tax 500": is it in the total or not? What he paid may tell.
  const unclear = extras.filter((l) => last && l.start > last.start && paid !== due)
  return withTotal({ draft: { ...draft, items: [...draft.items, ...added] }, problems: [...problems, ...unclear.map((l) => text.slice(l.start, l.end).trim())] })
}

const EACH_SHOP = ' (add each shop separately)'
const ONE_EACH = ' (what was this for? Put each thing on its own line)'

/** `typed` is what he typed, when some words in `text` were made plainer: problems are shown as he wrote them. */
function readTyped(text: string, opts: ReadOptions, typed = text): TextEntry {
  const first = readOnce(text, opts, typed)
  if (first.problems.length === 0 || first.problems.some((p) => p.endsWith(EACH_SHOP))) return first
  // Dictation puts commas at pauses ("Bread 500 milk, 1000 taxi, 5000"): it counts only when everything is read without them.
  const joined = withoutPauses(text)
  const again = joined === text ? first : readOnce(joined, opts, joined)
  return again.problems.length === 0 && again.draft.items.length > 0 ? again : first
}

function readOnce(text: string, opts: ReadOptions, typed: string): TextEntry {
  const { toks, payment, date, dollarSign, twoDays, dated, company } = tokenize(text, opts.today)
  const marked = toks.some((t) => isNum(t) && t.cur === 'USD')
  const currency: Currency = marked || dollarSign ? 'USD' : 'IQD'
  // In "2,50 kg" the comma can only be a decimal one.
  const slips = new Map(toks.flatMap((t, i): [NumTok, string][] => {
    if (!isNum(t) || t.value != null || (toks[i + 1]?.k === 'unit' && (parseQuantity(t.raw) ?? SMALLEST_IQD_NOTE) < SMALLEST_IQD_NOTE)) return []
    const slip = commaSlip(t.raw, t.cur ?? currency)
    return slip === null ? [] : [[t, slip]]
  }))
  if (currency === 'IQD') shortThousands(toks)
  const draft = noDraft({ date, currency, payment_method: payment })
  const problems: { start: number; text: string }[] = []
  const amount = (t: NumTok) => (slips.has(t) ? null : t.value == null ? parseAmount(t.raw, currency) : currency === 'USD' ? round2(t.value) : Number.isInteger(t.value) ? t.value : null)
  const numbers: Numbers = {
    amount,
    quantity: (t) => t.value ?? parseQuantity(t.raw),
    isThing: (name) => isThing(name, opts),
    isFood: (name) => isFood(name, opts),
    isCount: (t) => !t.cur && (marked || currency === 'IQD') && (t.value ?? parseQuantity(t.raw) ?? SMALLEST_IQD_NOTE) < SMALLEST_IQD_NOTE && !/^[\d٠-٩۰-۹]+[.,٬٫][\d٠-٩۰-۹]{3}$/.test(t.raw),
  }
  const known = (name: string) => opts.categoryFor(name) !== 'Other'
  const places = [...PLACES, ...(opts.places ?? []).filter((p) => p.length > 2 && !known(p))].map((p) => p.toLowerCase().split(/\s+/))

  let pieces: Piece[] = []
  const mentioned: Mention[] = []
  let sentence = 0, line = 0
  for (const { segs, mark } of clauses(toks)) {
    for (let i = 0; i < segs.length; i++) {
      const seg = segs[i], next = verbOf(segs[i + 1] ?? [])
      if (next && !verbOf(seg) && onlyWords(seg)) {
        // "me and Ali went to KFC", "my friend and I paid": who it was says nothing about the spending.
        if (next.verb === 'go' || next.verb === 'do' || (next.spoken && i === 0 && endsWithAnd(toks, seg) && !known(placeName(seg)))) continue
        // "Ali paid 8,000" is somebody else's money; "taxi paid 5000" is his.
        if (!next.spoken && !known(placeName(seg))) {
          pieces.push({ k: 'unread', start: seg[0].start, end: segs[i + 1].at(-1)!.end, sentence, line })
          i++
          continue
        }
      }
      // "Mazi: bread 500, milk 1000"
      if (mark === 'colon' && segs.length === 1 && onlyWords(seg)) {
        const name = placeName(seg), where = { start: seg[0].start, end: seg[seg.length - 1].end, sentence, line }
        if (PLANS.test(name)) pieces.push({ ...where, k: 'unread' })
        else if (!known(name) || isWord(seg[0], 'the') || knownPlaceAt(seg, 0, places) === seg.length) {
          draft.store = name
          mentioned.push({ name, start: where.start, from: where.start })
          pieces.push({ ...where, k: 'place', name })
        }
        continue
      }
      const taken = takeStore(seg, places, numbers)
      const onlyPlace = taken.store && taken.rest.length === 0 && (knownPlaceAt(seg, 1, places) === seg.length - 1 || seg.slice(1).every((t) => /^\p{Lu}/u.test(t.w) || inSet(t, PLACE_NOUNS) || isWord(t, 'the')))
      const found: LoosePiece[] = onlyPlace ? [{ k: 'place', name: taken.store!, start: seg[0].start, end: seg[0].end }] // "At KFC, I spent 5000"
        : readSegment(taken.rest, taken, places, numbers)
      if (taken.store) draft.store = taken.store
      mentioned.push(...taken.mentioned)
      // A segment that says one thing is shown whole, with its place.
      const whole = found.length === 1 ? { start: seg[0].start, end: seg[seg.length - 1].end } : {}
      pieces.push(...found.map((p) => ({ ...p, ...whole, sentence, line })))
    }
    if (mark === 'sentence' || mark === 'line') sentence++
    if (mark === 'line') line++
  }

  // "KFC, fried chicken, 5000": a known place among other things is where they were bought.
  const isPlace = (p: Piece) => p.k === 'thing' && p.known
  if (pieces.some((p) => p.k === 'item' || (p.k === 'thing' && !p.known && !p.aside))) {
    pieces = pieces.map((p) => {
      if (!isPlace(p) || p.k !== 'thing') return p
      draft.store = p.name
      mentioned.push({ name: p.name, start: p.start, from: p.start })
      return { k: 'place', name: p.name, start: p.start, end: p.end, sentence: p.sentence, line: p.line }
    })
  }

  const before = (t: Tok): Tok | undefined => toks[toks.indexOf(t) - 1]
  const reported: { start: number; end: number }[] = []
  const used = new Set<NumTok>()
  const report = (p: { start: number; end: number }, note = '') => {
    reported.push(p)
    const within = (t: Tok) => p.start <= t.start && t.end <= p.end
    const unclear = toks.find((t) => t.k === 'ask' && within(t))
    const why = !unclear ? note : unclear.w === ALL_OR_EACH ? ' (in all, or each?)' : ' (which day?)'
    if (![...slips.keys()].some(within)) problems.push({ start: p.start, text: typed.slice(p.start, p.end).trim() + why })
  }
  for (const [t, note] of slips) problems.push({ start: t.start, text: /[\d٠-٩۰-۹][\d٠-٩۰-۹.,٬٫]*/.exec(typed.slice(t.start, t.end))?.[0] + note })
  const items: ItemPiece[] = []
  const isPurchase = ({ start, end, read: { item, unit } }: ItemPiece) => {
    const said = text.slice(start, end)
    const paid = toks.some((t) => t.k === 'verb' && /^(paid|payed|pay|spent|spend|gave|give)$/.test(t.word) && start <= t.start && t.end <= end)
    return !NO_ITEM.test(item) && !(GIVER.test(item) && FROM_SOMEONE.test(said)) && (paid || unit !== 'pc' || !(NOT_SPENT.test(item) || MONEY_FROM.test(said)))
  }
  const combined = combine(pieces, numbers)
  const lines = combined.filter((p) => p.k === 'item').map((p) => p.read)
  const isPlaceName = (item: string) => places.some((p) => niceName(p).toLowerCase() === item.toLowerCase())
  for (const p of combined) {
    if (p.k === 'place' || (p.k === 'thing' && p.aside)) continue
    if (p.k !== 'item' || !isPurchase(p)) { report(p); continue }
    // One entry has one currency, and an amount with none said is in dinars.
    if (marked && p.price.cur !== 'USD') report(p, ' (add dollars and dinars separately)')
    // "KFC 9000, burger 6000, pepsi 3000": what he spent there, or something more?
    else if (lines.length > 2 && isPlaceName(p.read.item) && totalOf(lines) === 2 * totalOf([p.read])) report(p, ' (is this the total of the others?)')
    // "iPhone 15", "shoes size 42"
    else if (isShort(p.price) && inName(before(p.price), p.price)) report(p, ' (how much was it?)')
    else if (DAY_NAME.test(p.read.item)) report(p, ' (which day?)')
    else if (HIDDEN_NUMBER.test(p.read.item.replace(/^(?:1\/[2-4]|\d\)) /, ''))) report(p, ONE_EACH)
    else { items.push(p); used.add(p.price) }
  }
  /** "At Mazi 2 milk 2500": the place comes first, so the 2 can only say how many. */
  const startsAtPlace = (i: number) => mentioned.some((m) => {
    const from = toks.findIndex((t) => t.start === m.start)
    return from > 0 && from < i && isWord(toks[from - 1], 'at', 'from', 'to') && toks[from - 2]?.k !== 'word' && !isNum(toks[from - 2]) && onlyWords(toks.slice(from, i))
      && i - from === m.name.split(' ').length
  })
  /** "KFC 9 taxi 4", "taxi 7 milk 3000", "3 on a taxi": a small number that is not clearly how many there are, or part of a name. */
  const mayBePrice = (i: number) => {
    const last = toks[i - 1], next = toks[i + 1], t = toks[i] as NumTok
    const own = items.find((p) => p.start <= t.start && t.end <= p.end)
    const isThousands = (p: NumTok): boolean => /k$/i.test(text.slice(p.start, p.end)) || isDecimal(p) || isShort(p)
    const inThousands = own ? isThousands(own.price) : items.some((p) => isShort(p.price))
    if (next?.k === 'unit' || next?.k === 'x' || isNum(next) || inName(last, t)) return false
    if (inThousands ? isMeasured(toks, i) : inSet(next, MEASURES) || inSet(next, COUNTED)) return false
    if (isWord(next, 'at') && isNum(toks[i + 2])) return false // "eggs 30 at 200 each"
    if (isWord(last, 'cafe')) return !mentioned.some((m) => m.name.endsWith(` ${t.raw}`)) // "lunch 8 at Cafe 11"
    if (startsAtPlace(i)) return false
    const named = last?.k === 'word' && !inSet(last, FILLERS) && !isWord(last, 'on', 'at', 'with', 'in', 'to', 'by')
    if (inThousands) return named || isWord(last, 'at', 'for') || isWord(next, 'on', 'for') // also "eggs 30 at 6"
    // With the other prices in full it mostly does say how many ("cable 2 meters 4000"), unless both are things he can mean.
    const start = toks.slice(0, i).findLastIndex((b) => b.k !== 'word') + 1
    const end = toks.findIndex((b, n) => n > i && (b.k !== 'word' || (n > i + 1 && isWord(b, 'for', 'at', 'on')))) // "coffee 38 haircut for 33,500"
    const isFor = isWord(last, 'for')
    const first = niceName(toks.slice(start, isFor ? i - 1 : i).map((b) => b.w)), second = niceName(toks.slice(i + 1, end < 0 ? undefined : end).map((b) => b.w))
    if (!(named || isFor) || next?.k !== 'word') return false
    // "Tomato for 6 rice for 14000", "2x tomato 6 rice 14000", and "paint 25 fuel 36,000" beside another short price
    const timesSaid = toks.some((b) => b.k === 'unit' && b.start === b.end && own && own.start <= b.start && b.end <= own.end)
    if ((isFor || timesSaid || items.some((p) => isShort(p.price))) && numbers.isThing(second)) return true
    if (own && (amount(own.price) ?? 0) < 1000) return true // "eggs 6 bread 500": 500 can't be written shorter
    const opening = toks.find((b) => b.start === own?.start)
    // "2 burgers 2 pepsi 14000", "lunch 3 shawarma 9000"
    const oneMeal = (isNum(opening) || MEAL.test(first) || isPlaceName(first)) && numbers.isFood(second) && numbers.quantity(t)! <= 10
    return !oneMeal && numbers.isThing(first) && numbers.isThing(second)
  }
  // Every price said must be the price of something here, their total, or reported: none may vanish into a shop's name.
  const isPrice = (t: Tok, i: number) => isNum(t) && toks[i + 1]?.k !== 'unit' && !isMeasured(toks, i) && (currency === 'USD' ? t.cur !== null : !numbers.isCount(t) && (amount(t) ?? 0) >= SMALLEST_IQD_NOTE)
  const prices = toks.filter(isPrice) as NumTok[]
  prices.push(...toks.filter((t, i) => isShort(t) && mayBePrice(i)) as NumTok[])
  for (const p of pieces) if (p.k === 'amount') used.add(p.price) // joined to a thing, reported, or the total of the other lines
  for (const t of prices) {
    if (used.has(t) || reported.some((p) => p.start <= t.start && t.end <= p.end)) continue
    report(t, isShort(t) ? ONE_EACH : ' (what was this for?)')
  }
  // "lunch 8000 at KFC and milk 2000 at Carrefour": one entry has one shop.
  const isShop = (m: Mention) => !NOT_SHOPS.test(m.name) && !RIDES.has(m.name.toLowerCase())
  const shops = mentioned.filter(isShop).sort((a, b) => a.start - b.start)
  const other = shops.find((m, i) => shops.slice(0, i).some((b) => {
    if (sameShop(b.name, m.name)) return false
    if (prices.some((t) => b.start < t.start && t.start < m.start)) return true
    // "burger 5000 from KFC and Starbucks coffee 3000", but not "lunch 8000 at KFC at the mall, taxi 4000"
    const apart = toks.some((t) => /^(and|break|verb)$/.test(t.k) && b.start < t.start && t.start < m.start)
    return apart && prices.some((t) => b.from <= t.start && t.start < b.start) && prices.some((t) => t.start > m.start)
  }))
  if (other) problems.push({ start: other.start, text: other.name + EACH_SHOP })
  // The last one said, by its fullest name: "at Family Mall ... at the mall".
  const last = shops.at(-1)
  if (last) draft.store = shops.filter((m) => sameShop(m.name, last.name)).reduce((a, b) => (shopWords(b.name).length > shopWords(a.name).length ? b : a)).name
  if (dated && toks.every((t) => t.k === 'break')) problems.push({ start: 0, text: typed.trim() }) // "December 25" and nothing else
  if (twoDays) problems.push({ start: text.length, text: 'two days (add each day separately)' })
  draft.items = items.sort((a, b) => a.start - b.start).map(({ read }) => ({ ...read, original_text: null, category: opts.categoryFor(read.item) }))
  return { draft, problems: problems.sort((a, b) => a.start - b.start).map((p) => p.text), ...(company && { company }) }
}

/** A shop he named. `from`: where its part of the text begins, as "burger 5000" is part of "burger 5000 at KFC". */
interface Mention { name: string; start: number; from: number }
const shopWords = (name: string) => name.toLowerCase().split(' ').filter((w) => !/^(the|a|an)$/.test(w))
/** "Mazi" and "Mazi Market", or "Family Mall" and "the mall". */
function sameShop(a: string, b: string): boolean {
  const [few, many] = [shopWords(a), shopWords(b)].sort((x, y) => x.length - y.length)
  return few.every((w) => many.includes(w))
}

/**
 * "milk 1.5" is 1,500: a decimal with a name before it, or "for", "on" or "at" after it, is a price in thousands. With a unit
 * ("1.5 kg") or first in its part ("1.5 tomato 3000") it says how much there is of something.
 */
function shortThousands(toks: Tok[]) {
  toks.forEach((t, i) => {
    if (!isNum(t) || t.value != null || !isDecimal(t) || isMeasured(toks, i)) return
    const next = toks[i + 1]
    const name = toks.slice(toks.slice(0, i).findLastIndex((b) => b.k !== 'word' && b.k !== 'unit') + 1, i)
    const beforeName = next?.k === 'word' && !isWord(next, 'for', 'on', 'at', 'from', 'in', 'to', 'with')
    const spent = toks[i - 1]?.k === 'verb' && (toks[i - 1] as VerbTok).verb === 'spend'
    if (next?.k === 'unit' || next?.k === 'x' || (beforeName && !spent && (name.length === 0 || isWord(name[0], 'at', 'from')))) return
    t.value = parseAmount(t.raw, 'IQD')
  })
}

const endsWithAnd = (toks: Tok[], seg: Tok[]) => toks[toks.indexOf(seg[seg.length - 1]) + 1]?.k === 'and'

/** The text cut at its stops, and each clause cut again before every verb. `mark` is the stop that ended the clause. */
function* clauses(toks: Tok[]): Generator<{ segs: Tok[][]; mark: string | null }> {
  let clause: Tok[][] = [[]]
  const trimmed = () => clause.map((seg) => {
    let a = 0, b = seg.length
    while (seg[a]?.k === 'and') a++
    while (b > a && seg[b - 1].k === 'and') b--
    return seg.slice(a, b)
  }).filter((seg) => seg.length > 0)
  for (const t of toks) {
    if (t.k === 'break') {
      yield { segs: trimmed(), mark: t.mark }
      clause = [[]]
    } else if (t.k === 'verb') clause.push([t])
    else clause[clause.length - 1].push(t)
  }
  yield { segs: trimmed(), mark: null }
}

/** The length of a known place's name at `i`, or 0. */
function knownPlaceAt(toks: Tok[], i: number, places: string[][]): number {
  return Math.max(0, ...places.filter((p) => p.every((w, n) => isWord(toks[i + n], w))).map((p) => p.length))
}

// Words that end a place's name even in small letters ("Mazi market").
const PLACE_NOUNS = new Set(['market', 'supermarket', 'mall', 'restaurant', 'cafe', 'shop', 'store', 'center', 'centre', 'bakery', 'pharmacy', 'hospital', 'clinic', 'bazaar', 'hotel', 'gym', 'salon', 'station', 'street', 'house', 'university', 'school'])

interface Taken { store: string | null; rest: Tok[]; mentioned: Mention[] }

/** Finds "at KFC", "from Mazi", "went to the gym" in a segment, and returns the place and the segment without it. */
function takeStore(seg: Tok[], places: string[][], numbers: Numbers): Taken {
  const mentioned: Mention[] = []
  const verb = verbOf(seg)
  const first = verb ? 1 : 0
  let store: string | null = null
  let rest = seg

  const opensStore = (i: number): boolean => {
    const t = rest[i], next = rest[i + 1]
    if (!next || next.k === 'link') return false
    const before = rest.slice(0, i), after = rest.slice(i + 1)
    const named = isWord(next, 'the', 'a', 'an') || /^\p{Lu}/u.test(next.w) || knownPlaceAt(rest, i + 1, places) > 0
    const ride = after.slice(0, 2).some((a) => inSet(a, RIDES))
    // "eggs at 200 each", "bread at 500" are prices, not places.
    if (isWord(t, 'at')) return !(isNum(next) && (rest[i + 2]?.k === 'each' || (after.length === 1 && !hasNum(before))))
    if (isWord(t, 'from')) return !after.some((a) => isWord(a, 'to')) // not "a taxi from home to work"
    if (isWord(t, 'in')) return named && !ride && (isNum(rest[i - 1]) || verb !== null)
    if (isWord(t, 'to')) return verb?.verb === 'go' && !hasNum(before)
    // "visited the dentist", and "went KFC" without "to"
    return t === verb && ((t.k === 'verb' && t.word === 'visited') || (verb.verb === 'go' && !isWord(next, 'the', 'a', 'an') && named))
  }

  for (let i = 0; i < rest.length; i++) {
    if (!opensStore(i)) continue
    const keep = rest[i].k === 'verb' ? i + 1 : i
    const before = rest.slice(0, keep)
    // After a finished item ("bread 500 at ...") everything belongs to the name of the place.
    const said = readPart(before.slice(before.findLastIndex((t) => t.k === 'and' || t.k === 'verb') + 1), numbers)
    const finished = said !== 'nothing' && said?.k === 'item'
    let from = i + 1, to = from
    if (inSet(rest[from], PLACE_NOUNS) && knownPlaceAt(rest, from + 1, places) > 0) from++ // "at the restaurant KFC"
    if (isWord(rest[from], 'the', 'a', 'an') && inSet(rest[from + 1], PLACE_NOUNS) && knownPlaceAt(rest, from + 2, places) > 0) from += 2
    const isKnown = knownPlaceAt(rest, isWord(rest[from], 'the', 'a', 'an') ? from + 1 : from, places)
    // "from Mazi bread for 500": the item starts where the small letters do.
    const opens = i === first && !finished && (hasNum(rest.slice(from)) || verb?.verb === 'buy')
    for (; to < rest.length; to++) {
      const t = rest[to]
      if (to > from && opensStore(to)) break
      if (t.k === 'bad' || t.k === 'link' || t.k === 'ask') break
      if (t.k === 'and' && (hasNum(rest.slice(to + 1)) || to === rest.length - 1 || knownPlaceAt(rest, to + 1, places) > 0)) break
      if (isWord(t, 'called')) { from = to + 1; continue }
      if (finished && isKnown && to === from + isKnown && hasNum(rest.slice(to))) break // "coffee 2500 at Starbucks taxi 5000"
      if (finished || to === from) continue
      if (isWord(t, 'for', 'on', 'with') || (isWord(t, 'the', 'my') && !isWord(rest[to - 1], 'of', 'and', 'in'))) break // "the cinema the ticket was 8000"
      if (isNum(t) && !(to === rest.length - 1 && [t, ...before].some((b) => isNum(b) && (b === t) === numbers.isCount(b)))) break // "at Cafe 11"
      if (isKnown && to === from + isKnown && t.k === 'word' && !/^\p{Lu}/u.test(t.w)) break
      if (opens && /^\p{Lu}/u.test(rest[to - 1].w) && t.k === 'word' && !/^\p{Lu}/u.test(t.w) && !isWord(t, 'of', 'and', 'the') && !inSet(t, PLACE_NOUNS)) break
    }
    let after = rest.slice(to)
    if (isWord(after[0], 'with')) { // "at KFC with my friends"
      const end = after.findIndex((t) => isNum(t) || isWord(t, 'for', 'on'))
      after = end < 0 ? [] : after.slice(end)
    }
    while (isWord(rest[from], 'a', 'an') && from < to - 1) from++
    const name = placeName(rest.slice(from, to))
    if (name) {
      store = name
      // "a taxi from the airport" isn't bought there, but a car wash is
      if (!(isWord(rest[i], 'from') && before.some((t) => inSet(t, RIDES) && !isWord(t, 'car')))) mentioned.push({ name, start: rest[from].start, from: seg[0].start })
    }
    rest = [...before, ...after]
    i = keep - 1
  }

  // "lunch 8000 KFC", "paid KFC 5,000 for chicken": a known place beside something else.
  const isPrice = (t: Tok | undefined) => isNum(t) && !numbers.isCount(t) && seg[seg.indexOf(t) + 1]?.k !== 'unit'
  const said = store
  for (let i = first; i < rest.length; i++) {
    const n = knownPlaceAt(rest, i, places)
    if (n === 0) continue
    const name = placeName(rest.slice(i, i + n)), start = rest[i].start
    const others = [...rest.slice(first, i), ...rest.slice(i + n)]
    const and = rest.findIndex((t, at) => at > i && t.k === 'and')
    const several = rest.filter(isPrice).length > 1
    // "KFC 9000 taxi 4000", "taxi 4000 KFC 9000": what he spent there, and something else.
    const opens = i === 0 || isPrice(rest[i - 1]) || rest[i - 1].k === 'and'
    if (several && opens && isPrice(rest[i + n]) && isPrice(rest[(and < 0 ? rest.length : and) - 1])) {
      if (!said) mentioned.push({ name, start, from: seg[0].start }) // "KFC 9000 and taxi 4000 from Talabat" is one shop
      store ??= name
      i += n
      continue
    }
    // A second one: "KFC burger 5000 Starbucks coffee 3000", "fuel 5000 from Carrefour and Starbucks".
    const second = (rest[i - 1]?.k === 'and' && i + n === rest.length) || (several && rest.some((t) => isPrice(t) && t.start < start && mentioned.some((m) => m.start < t.start)))
    if (store ? second : others.some((t) => t.k === 'word' && !FILLERS.has(t.w.toLowerCase()) && !isWord(t, 'on', 'with'))) {
      store = name
      mentioned.push({ name, start, from: seg[0].start })
      rest = [...rest.slice(0, i), ...rest.slice(i + n)]
      i--
    }
  }
  return { store, rest, mentioned }
}

/** Reads one verb and what follows it. "and" separates items, unless the part before it has no number and a later one does ("fish and chips 7000"). */
function readSegment(seg: Tok[], { store, mentioned }: Taken, places: string[][], numbers: Numbers): LoosePiece[] {
  if (seg.length === 0) return []
  const verb = verbOf(seg)
  const kind: VerbKind | null = verb?.verb ?? null
  let body = verb ? seg.slice(1) : seg
  const range = (t: Tok[]) => ({ start: t[0].start, end: t[t.length - 1].end })
  if (seg.some((t) => t.k === 'bad' || t.k === 'ask')) return [{ ...range(seg), k: 'unread' }]
  const place: LoosePiece[] = store && (kind === 'go' || kind === 'do' || (verb && body.length === 0)) ? [{ ...range(seg), k: 'place', name: store }] : []
  if (kind === 'do') return hasNum(body) ? [{ ...range(seg), k: 'unread' }] : place // "I woke up", "I met Ali"
  if (body.length === 0) return place

  // "filled my car with fuel for 30,000" bought the fuel.
  const withAt = body.findIndex((t) => isWord(t, 'with'))
  if (verb && /^(filled|refilled|topped)$/.test(verb.word) && body[withAt + 1]?.k === 'word') body = [...body.slice(0, withAt).filter(isNum), ...body.slice(withAt + 1)]
  const to = body.findIndex((t) => isWord(t, 'to'))
  if (verb?.word === 'treated' && to >= 0) body = body.slice(to + 1) // "treated my friends to lunch"
  if (kind === 'go' && isWord(body[0], 'with')) return place // "went out with my friends"
  // "I put 50,000 in the bank", "got 20,000 back" are not spending.
  const moved = (verb?.word === 'put' && [...body, ...(store ?? '').split(' ').map((w) => ({ k: 'word', w }) as Tok)].some((t) => isWord(t, 'bank', 'saving', 'savings', 'account')))
    || (verb && /^(got|gave|paid)$/.test(verb.word) && hasNum(body) && body.some((t, i) => isWord(t, 'back') || (isWord(t, 'change') && isNum(body[i - 1]) && verb.word === 'got')))
  if (moved) return [{ ...range(seg), k: 'unread' }]

  const parts: Tok[][] = [[]]
  for (const t of body) {
    if (t.k !== 'and') parts[parts.length - 1].push(t)
    else if (parts[parts.length - 1].length > 0) parts.push([])
  }
  const lastNumbered = parts.findLastIndex(hasNum)
  const out: LoosePiece[] = [...place]
  let carry: Tok[] = []
  parts.forEach((own, i) => {
    if (own.length === 0) return
    const toks = [...carry, ...own]
    if (!hasNum(own) && i < lastNumbered) {
      const next = parts[i + 1][0]
      carry = [...toks, { k: 'word', w: 'and', start: next.start, end: next.start }]
      return
    }
    carry = []
    const leads = out.length === place.length
    const where = range(leads && verb ? [seg[0], ...toks] : toks)
    const short = readShortRun(toks, numbers, kind)
    if (short) { out.push(...short); return }
    const part = readPart(toks, numbers, kind)
    if (part === 'nothing') return
    // "I got 50000 from dad" is money in.
    const received = part?.k === 'amount' && !part.each && !!verb && /^(got|get|took|take|had|have)$/.test(verb.word)
    if (received) out.push({ ...where, k: 'unread' })
    else if (!part) {
      const several = readRunOn(toks, numbers, kind)
      out.push(...(several ?? [{ k: 'unread' as const }]).map((p) => ({ ...where, ...p })))
    } else if (part.k === 'item') out.push({ ...where, ...part })
    else if (part.k === 'thing') {
      const isKnown = knownPlaceAt(toks, 0, places) === toks.length
      out.push({ ...where, ...part, name: isKnown ? placeName(toks) : part.name, said: leads && (kind === 'buy' || kind === 'spend'), aside: kind === 'go', known: isKnown })
    } else if (verb && !store && !part.each && Object.hasOwn(VERB_NOUNS, verb.word)) { // "I donated 5,000"
      const total = numbers.amount(part.price)
      out.push(total == null ? { ...where, k: 'unread' } : { ...where, k: 'item', read: priced(oneOf(VERB_NOUNS[verb.word]), total), price: part.price, led: false, forAll: false })
    } else {
      const placed = store !== null && isNum(seg[0]) // "5000 at KFC"; in "at Mazi bread 500" the name isn't clear
      out.push({ ...where, ...part, said: verb !== null || store !== null, spent: verb !== null || placed, place: mentioned.find((m) => m.start > part.price.start)?.name ?? store })
    }
  })
  return out
}

/** An item read from a part of the text, and where it stands. */
type ItemRead = { k: 'item'; led: boolean; forAll: boolean; start: number; end: number } & Priced

/** Several items with nothing between them: "bread 500 milk 1000", "5000 on taxi 3000 on coffee". */
function readRunOn(toks: Tok[], numbers: Numbers, kind: VerbKind | null): ItemRead[] | null {
  const isPrice = (t: Tok) => isNum(t) && !numbers.isCount(t)
  if (toks.filter(isPrice).length < 2) return null
  const led = isPrice(toks[0])
  const groups: Tok[][] = [[]]
  for (const t of toks) {
    if (led && isPrice(t) && groups[groups.length - 1].length > 0) groups.push([])
    groups[groups.length - 1].push(t)
    if (!led && isPrice(t)) groups.push([])
  }
  const read = groups.filter((g) => g.length > 0).map((g) => ({ g, part: readPart(g, numbers, kind) }))
  const out = read.flatMap(({ g, part }) => (part !== 'nothing' && part?.k === 'item' ? [{ ...part, start: g[0].start, end: g[g.length - 1].end }] : []))
  return out.length === read.length ? out : null
}

/** "7", which is a price in thousands or says how many. */
const isShort = (t: Tok | undefined): t is NumTok => isNum(t) && !t.cur && t.value == null && /^[\d٠-٩۰-۹]{1,3}$/.test(t.raw) && (parseQuantity(t.raw) ?? SMALLEST_IQD_NOTE) < SMALLEST_IQD_NOTE
const isDecimal = (t: NumTok) => /^\D*\d+[.,٫٬]\d{1,2}$/.test(westernDigits(t.raw))
/** The 15 of "iPhone 15". */
const inName = (before: Tok | undefined, t: NumTok) => before?.k === 'word' && isNumbered(before.w, parseQuantity(t.raw) ?? Infinity)
/** The 10 of "generator 10 amp 80", when a price follows, and the 500 of "panadol 500 mg". */
function isMeasured(toks: Tok[], i: number): boolean {
  const t = toks[i], after = toks[i + 2]
  if (!isShort(t)) return inSet(toks[i + 1], TECHNICAL)
  return inSet(toks[i + 1], MEASURES) && (isNum(after) || ((after?.k === 'link' || isWord(after, 'for')) && isNum(toks[i + 3])))
}

/**
 * Several things with their prices in thousands and nothing between them: "taxi 7 milk 3". Only things he can mean, each with its
 * price right after its name. Everything else is refused, because the number can say how many or which one: "2 burgers 2 pepsi 14",
 * "burger 2 pepsi 8000", "huawei 9 case 5".
 */
function readShortRun(toks: Tok[], numbers: Numbers, kind: VerbKind | null): ItemRead[] | null {
  const groups: Tok[][] = [[]], prices: NumTok[] = []
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i], group = groups[groups.length - 1], last = group.at(-1)
    group.push(t)
    if (!isNum(t)) {
      if ((t.k !== 'word' && t.k !== 'link') || isWord(t, 'and', 'with', 'plus')) return null
    } else if (!isMeasured(toks, i) && !inName(last, t)) {
      if (!last || isNum(last) || parseQuantity(t.raw) === 0 || isWord(last, 'on', 'at', 'in', 'to', 'by') || inSet(toks[i + 1], COUNTED) || (inSet(last, FILLERS) && !isWord(last, 'for'))) return null
      prices.push(t)
      groups.push([])
    }
  }
  if (groups.pop()!.length > 0 || prices.length < 2 || !prices.some(isShort)) return null
  const inThousands = (t: NumTok) => isShort(t) || isDecimal(t)
  if (prices.some((t, i) => i > 0 && inThousands(prices[i - 1]) && !inThousands(t))) return null
  if (prices.some((t) => !inThousands(t) && (numbers.isCount(t) || numbers.amount(t)! % SMALLEST_IQD_NOTE !== 0))) return null // "taxi 5003 coffees 6"
  const read = groups.flatMap((g) => {
    const part = readPart(g, numbers, kind)
    const ok = part !== 'nothing' && part?.k === 'item' && part.read.quantity === 1 && numbers.isThing(part.read.item.replace(/ \d.*/, ''))
    return ok ? [{ ...part, start: g[0].start, end: g[g.length - 1].end }] : []
  })
  // "lunch 3 shawarma 9" can be one lunch for 9,000
  if (read.some((r, i) => i > 0 && MEAL.test(read[i - 1].read.item) && !MEAL.test(r.read.item) && numbers.quantity(read[i - 1].price)! <= 10 && numbers.isFood(r.read.item))) return null
  return read.length === groups.length ? read : null
}

/** Reads the words between two "and"s: an item with its price, only a price, or only a thing. */
function readPart(toks: Tok[], numbers: Numbers, verb: VerbKind | null = null): Part | 'nothing' | null {
  // Small words go, and the ones that only tie a name to a number ("5000 on taxi", "lunch was 8000").
  const bare = withoutVague(toks.filter((t) => !inSet(t, FILLERS)))
  let core: Tok[] = []
  bare.forEach((t, i) => {
    const next = bare[i + 1]
    const beside = core.length === 0 || !next || isNum(core[core.length - 1]) || isNum(next) || next.k === 'link'
    if (beside && (t.k === 'link' || isWord(t, 'on', 'to', 'in', 'at', 'with', 'worth', 'by'))) return
    core.push(t.k === 'link' ? { ...t, k: 'word' } : t)
  })
  const eachAt = core.findIndex((t) => t.k === 'each')
  if (eachAt >= 0 && isNum(core[eachAt + 1])) core = [...core.slice(0, eachAt), core[eachAt + 1], core[eachAt], ...core.slice(eachAt + 2)] // "each 2,000"
  core = perUnit(core, numbers)
  if (isNum(core[0]) && core.length > 2 && core[1].k !== 'unit' && core[core.length - 1].k === 'unit' && core.filter(isNum).length === 1) core.pop() // "3 fried chicken pieces"
  if (isNum(core[0]) && core.length > 3 && core[1].k === 'word' && core[core.length - 2].k === 'unit' && isNum(core[core.length - 1])) core.splice(core.length - 2, 1)
  const first = core[0], last = core[core.length - 1]
  if (!first) return 'nothing'
  if (isNum(first) && (core.length === 1 || (core.length === 2 && last.k === 'each'))) return { k: 'amount', price: first, each: core.length === 2 }

  // "5000 on three pieces of chicken", and after "spent" or "paid" also without the small word.
  if (isNum(first)) {
    // "1000 for Pepsi 500 for gum" is two items.
    if (toks.some((t, i) => t !== first && isNum(t) && !numbers.isCount(t) && isWord(toks[i + 1], 'for', 'on'))) return null
    const cue = isWord(toks[toks.indexOf(first) + 1], 'for', 'on', 'to', 'of', 'worth') && !numbers.isCount(first)
    const second = core[1]
    if ((cue || (verb === 'spend' && !numbers.isCount(first))) && !(isNum(second) && !numbers.isCount(second))) {
      const thing = readThing(core.slice(1), numbers, true)
      const total = numbers.amount(first)
      if (thing && total != null) return { k: 'item', read: priced(thing, total), price: first, led: true, forAll: false }
    }
  }
  const item = readItem(core, numbers)
  // "3 coffees" and "bought eggs 30" say how many, not how much.
  if (item && !(item.read.line_total != null && numbers.isCount(item.price) && (item.price === first || verb === 'buy'))) {
    const lastAt = toks.indexOf(last)
    const listed = toks.some((t) => t.start === t.end) // names joined by "and"
    return { k: 'item', ...item, led: false, forAll: item.price === last && (listed || isWord(toks[lastAt - 1], 'for')) }
  }
  const thing = readThing(core, numbers, item != null)
  return thing && { k: 'thing', ...thing }
}

/** "A lot of things", "stuff": names nothing. */
function withoutVague(toks: Tok[]): Tok[] {
  const named = toks.filter((t) => !isWord(t, 'lot', 'lots', 'few', 'many', 'thing', 'things', 'stuff', 'something', 'for', 'on'))
  return named.length < toks.length && named.every((t) => t.k !== 'word') ? named : toks
}

/** "2 kg tomato 1500 a kilo" is a price each; "tomato 1500 a kilo" is one kilo. */
function perUnit(core: Tok[], numbers: Numbers): Tok[] {
  const n = core.length
  const [price, one, unit] = core.slice(n - 3)
  if (n < 4 || !isNum(price) || numbers.isCount(price) || !isNum(one) || numbers.quantity(one) !== 1 || unit.k !== 'unit') return core
  const counted = core.slice(0, n - 3).some((t, i) => isNum(t) && core[i + 1]?.k === 'unit')
  return counted ? [...core.slice(0, n - 3), price, { ...unit, k: 'each' }] : [...core.slice(0, n - 3), one, unit, price]
}

const oneOf = (name: string): Thing => ({ name, quantity: 1, unit: 'pc', counted: false })
const totalOf = (lines: Read[]) => round2(lines.reduce((s, l) => s + (l.line_total ?? (l.quantity ?? 1) * (l.unit_price ?? 0)), 0))
const priced = (t: Thing, total: number): Read => ({ item: t.name, quantity: t.quantity, unit: t.unit, unit_price: null, line_total: total })

/** The name in these words, or null. A number counts as part of it inside ("iPhone 15 case") or after a word that takes one ("iPhone 15"). */
function nameOf(parts: Tok[]): string | null {
  if (parts[0]?.k !== 'word') return null
  const fits = parts.every((p, i) => p.k === 'word' || (isNum(p) && !p.cur && ((inSet(parts[i + 1], TECHNICAL) && i > 0)
    || (/^\d{1,3}$/.test(p.raw) && Number(p.raw) < SMALLEST_IQD_NOTE && (inName(parts[i - 1], p) || (parts[i - 1].k === 'word' && parts[i + 1]?.k === 'word'))))))
  return fits ? niceName(parts.map((p) => p.w)) : null
}

/** Something without its price: "3 pieces of chicken", "tomato 2 kg", "pack of gum", "taxi". A bare count after the name only when `bareCount`. */
function readThing(t: Tok[], numbers: Numbers, bareCount: boolean): Thing | null {
  const n = t.length
  const make = (nameToks: Tok[], q: Tok | null, u: Tok | null): Thing | null => {
    const name = nameOf(nameToks), quantity = q ? (isNum(q) ? numbers.quantity(q) : null) : 1
    return name && quantity != null ? { name, quantity, unit: u?.k === 'unit' ? u.unit : 'pc', counted: q !== null } : null
  }
  if (n === 0) return null
  if (isNum(t[0])) return t[1]?.k === 'unit' ? make(t.slice(2), t[0], t[1]) : numbers.isCount(t[0]) ? make(t.slice(1), t[0], null) : null
  if (t[n - 1].k === 'unit' && isNum(t[n - 2])) return make(t.slice(0, n - 2), t[n - 2], t[n - 1])
  if (t[0].k === 'unit') return make(t.slice(1), null, t[0])
  if (t[n - 1].k === 'unit') return make(t.slice(0, n - 1), null, t[n - 1])
  if (bareCount && isNum(t[n - 1]) && !inName(t[n - 2], t[n - 1] as NumTok)) return make(t.slice(0, n - 1), t[n - 1], null)
  return make(t, null, null)
}

/** The written forms, from "taxi 5000" to "2 kg tomato 3000". */
function readItem(t: Tok[], { amount, quantity, isCount }: Numbers): Priced | null {
  const n = t.length
  const base = { quantity: 1, unit: 'pc' as const, unit_price: null, line_total: null }

  // <name> <qty> x <price>, <name> <qty> <unit>? <price> each and <qty> <unit>? <name> <price> each
  const unitPriced = (nameToks: Tok[], q: Tok, p: Tok, unit: Unit = 'pc'): Priced | null => {
    if (!isNum(q) || !isNum(p)) return null
    const name = nameOf(nameToks), qty = quantity(q), price = amount(p)
    return name && qty != null && price != null ? { read: { ...base, item: name, quantity: qty, unit, unit_price: price }, price: p } : null
  }
  if (n >= 4 && t[n - 2].k === 'x' && isNum(t[n - 3]) && isNum(t[n - 1])) return unitPriced(t.slice(0, n - 3), t[n - 3], t[n - 1])
  if (n >= 4 && t[n - 1].k === 'each' && isNum(t[n - 2])) {
    if (isNum(t[n - 3])) return unitPriced(t.slice(0, n - 3), t[n - 3], t[n - 2])
    const before = t[n - 3]
    if (before.k === 'unit' && isNum(t[n - 4])) return unitPriced(t.slice(0, n - 4), t[n - 4], t[n - 2], before.unit)
    const unit = t[1].k === 'unit' ? t[1].unit : null
    return !unit && isNum(t[0]) && !isCount(t[0]) ? null : unitPriced(t.slice(unit ? 2 : 1, n - 2), t[0], t[n - 2], unit ?? 'pc')
  }

  const total = (nameToks: Tok[], q: Tok | null, unit: Unit, p: Tok): Priced | null => {
    if (!isNum(p) || (q && !isNum(q)) || (p.raw === '' && isCount(p))) return null // a spoken "one" is no price
    const name = nameOf(nameToks), qty = q ? quantity(q) : 1, sum = amount(p)
    return name && qty != null && sum != null ? { read: { ...base, item: name, quantity: qty, unit, line_total: sum }, price: p } : null
  }
  // <qty> <unit>? <name> <amount>
  if (n >= 3 && isNum(t[0]) && isNum(t[n - 1])) {
    if (t[1].k === 'unit') return total(t.slice(2, n - 1), t[0], t[1].unit, t[n - 1])
    return isCount(t[0]) ? total(t.slice(1, n - 1), t[0], 'pc', t[n - 1]) : null // "9000 taxi 4000" isn't 9,000 taxis
  }
  const unit = n >= 3 && isNum(t[n - 1]) ? t[n - 2] : null
  if (unit?.k === 'unit') {
    // <name> <qty> <unit> <amount>, or <name> <unit> <amount>: one of the unit ("tea pack 1500")
    return isNum(t[n - 3]) ? total(t.slice(0, n - 3), t[n - 3], unit.unit, t[n - 1]) : total(t.slice(0, n - 2), null, unit.unit, t[n - 1])
  }
  // <name> <amount>   and   <amount> <name>
  return isNum(t[n - 1]) ? total(t.slice(0, -1), null, 'pc', t[n - 1]) : total(t.slice(1), null, 'pc', t[0])
}

type ItemPiece = Extract<Piece, { k: 'item' }>
type AmountPiece = Extract<Piece, { k: 'amount' }>
type ThingPiece = Extract<Piece, { k: 'thing' }>

const joinedName = (names: string[]) => names.join(' And ')
const across = (ps: Piece[]) => ({ start: Math.min(...ps.map((p) => p.start)), end: Math.max(...ps.map((p) => p.end)), sentence: ps[0].sentence, line: ps[0].line })

/** Puts a sentence's pieces together: "I spent 5000" + "bought three pieces of chicken" is one item. What is left over is a problem. */
function combine(pieces: Piece[], numbers: Numbers): Piece[] {
  const out: Piece[] = []
  let run: Piece[] = []
  for (const p of [...oneAmountForAList(pieces), null]) {
    if (p && p.k !== 'item' && p.k !== 'unread') { run.push(p); continue }
    out.push(...pairUp(run, numbers))
    run = []
    if (p) out.push(p)
  }
  return out.flatMap((p, i) => (p.k === 'amount' ? loneAmount(p, i, out, numbers) : [p]))
}

/** "5000 on bread, milk and eggs" and "bought bread, milk and eggs for 5000": one line that names them all, since their own prices aren't known. */
function oneAmountForAList(pieces: Piece[]): Piece[] {
  const out: Piece[] = []
  const merge = (item: ItemPiece, things: ThingPiece[], thingsFirst: boolean): ItemPiece => {
    const names = things.map((t) => t.name)
    return { ...item, ...across([item, ...things]), read: { ...item.read, quantity: 1, unit: 'pc', item: joinedName(thingsFirst ? [...names, item.read.item] : [item.read.item, ...names]) } }
  }
  for (let i = 0; i < pieces.length; i++) {
    const p = pieces[i]
    if (p.k !== 'item' || p.read.line_total == null) { out.push(p); continue }
    const sameList = (q: Piece | undefined): q is ThingPiece => q?.k === 'thing' && !q.aside && q.sentence === p.sentence
    let item = p
    if (p.forAll) {
      let from = out.length
      while (sameList(out[from - 1])) from--
      const things = out.slice(from) as ThingPiece[]
      if (things.some((t) => t.said || t.counted) && out[from - 1]?.k !== 'amount') {
        out.length = from
        item = merge(p, things, true)
      }
    }
    if (p.led) {
      const things: ThingPiece[] = []
      for (let q = pieces[i + 1]; sameList(q) && !q.said; q = pieces[i + 1 + things.length]) things.push(q)
      if (things.length > 0 && pieces[i + 1 + things.length]?.k !== 'amount') {
        item = merge(item, things, false)
        i += things.length
      }
    }
    out.push(item)
  }
  return out
}

/**
 * Gives each amount in a run the things named beside it. With no verb at all, only on one line, and only when it is
 * clear which is which ("taxi, 5000"; not "tomato", "3000" on two lines).
 */
function pairUp(run: Piece[], numbers: Numbers): Piece[] {
  const amounts = run.filter((p): p is AmountPiece => p.k === 'amount')
  const isThing = (p: Piece): p is ThingPiece => p.k === 'thing' && !p.aside
  const things = run.filter(isThing)
  if (amounts.length === 0) return run
  if (!amounts.some((a) => a.said) && !things.some((t) => t.said)) {
    const spelled = run.filter((p) => p.k !== 'place').map((p) => (p.k === 'amount' ? 'A' : 'T')).join('')
    const clear = /^(T+A|AT+|(TA)+|(AT)+)$/.test(spelled) && run.every((p) => p.line === run[0].line) && !amounts.some((a) => numbers.isCount(a.price))
    if (!clear && !(spelled === 'A' && run.length > 1)) return run
  }
  const join = (a: AmountPiece, ts: ThingPiece[]): Piece[] => {
    const total = numbers.amount(a.price)
    if (ts.length === 0) return [a]
    if (total == null || (a.each && ts.length > 1)) return [{ ...across([a, ...ts]), k: 'unread' }]
    const thing = ts.length === 1 ? ts[0] : oneOf(joinedName(ts.map((t) => t.name)))
    const read = a.each ? { ...priced(thing, total), unit_price: total, line_total: null } : priced(thing, total)
    return [{ ...across([a, ...ts]), k: 'item', read, price: a.price, led: false, forAll: false }]
  }
  const places = run.filter((p) => p.k === 'place')
  if (amounts.length === 1) {
    const asides = run.filter((p): p is ThingPiece => p.k === 'thing' && p.aside)
    return [...places, ...join(amounts[0], things.length > 0 ? things : asides)]
  }
  // Several amounts: each takes the things after it, or before it when a thing came first.
  const out: Piece[] = [...places]
  const thingsFirst = things.length > 0 && things[0].start < amounts[0].start
  let amount: AmountPiece | null = null
  let held: ThingPiece[] = []
  for (const p of run) {
    if (isThing(p)) held.push(p)
    if (p.k !== 'amount') continue
    if (thingsFirst) { out.push(...join(p, held)); held = [] }
    else {
      if (amount) { out.push(...join(amount, held)); held = [] }
      amount = p
    }
  }
  if (amount) out.push(...join(amount, held))
  else out.push(...held)
  return out
}

/** An amount with nothing named beside it: the total of the other lines, or money spent at a place ("5000 at KFC"). */
function loneAmount(p: AmountPiece, index: number, all: Piece[], numbers: Numbers): Piece[] {
  const total = numbers.amount(p.price)
  if (total == null || p.each) return [p]
  let place = p.place
  for (let i = index - 1; !place && i >= 0; i--) {
    const q = all[i]
    if (q.k === 'place') place = q.name
    else if (q.k !== 'thing') break
  }
  if (!p.said && !place) return [p]
  const items = all.filter((q): q is ItemPiece => q.k === 'item')
  const after = items.filter((q) => q.start > p.start && q.sentence === p.sentence)
  const lines = place ? after : items
  if (lines.length > 1 && totalOf(lines.map((q) => q.read)) === total) return []
  // "10000 at Mazi, bread 500": is the bread part of it? Better to ask than to count it twice.
  if (!place || (p.said && !p.spent) || numbers.isCount(p.price) || after.some((q) => !q.led)) return [p]
  return [{ ...p, k: 'item', read: priced(oneOf(place.replace(/^the /i, '')), total), led: false, forAll: false }]
}
