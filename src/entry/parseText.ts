import { parseAmount, parseQuantity, round2 } from '../domain/money'
import type { Category, Currency, DraftItem, ParsedDraft, Unit } from '../domain/types'
import { type NumTok, type Tok, tokenize } from './tokenize'
import { FILLERS, niceName, type VerbKind } from './words'

export interface TextEntry { draft: ParsedDraft; problems: string[] } // problems: the segments it couldn't read, as typed

type Read = Omit<DraftItem, 'original_text' | 'category'>
interface Where { start: number; end: number; sentence: number }
/** What one piece of the text says. Pieces of a sentence are put together afterwards. */
type Piece = Where & (
  // An item with its price. `led`: the amount came first ("5000 on bread"); `forAll`: "... for 5000", which may cover a list.
  | { k: 'item'; read: Read; price: NumTok; led: boolean; forAll: boolean }
  // An amount on its own. `said`: with a verb ("I spent 5000"), or for a place ("5000 at KFC"), whose name is `place`.
  | { k: 'amount'; price: NumTok; said: boolean; spent: boolean; place: string | null }
  // Something named without a price. `counted`: with a quantity. `said`: right after "bought" or "paid". `aside`: only the reason for going somewhere ("went for lunch").
  | { k: 'thing'; name: string; quantity: number; unit: Unit; counted: boolean; said: boolean; aside: boolean }
  | { k: 'place'; name: string } // "I went to KFC"
  | { k: 'unread' }
)

const SMALLEST_IQD_NOTE = 250 // so "3 coffees" is a quantity, never a price
const isNum = (t: Tok | undefined): t is NumTok => t?.k === 'num'
const isWord = (t: Tok | undefined, ...words: string[]) => t?.k === 'word' && words.includes(t.w.toLowerCase())
const hasNum = (t: Tok[]) => t.some(isNum)
const capital = (w: string) => w.charAt(0).toUpperCase() + w.slice(1)

export function parseEntryText(text: string, opts: { today: string; categoryFor: (name: string) => Category }): TextEntry {
  const { toks, payment, date, dollarSign } = tokenize(text, opts.today)
  const marked = toks.some((t) => isNum(t) && t.cur === 'USD')
  const currency: Currency = marked || dollarSign ? 'USD' : 'IQD'
  const draft: ParsedDraft = { store: null, date, currency, payment_method: payment, receipt_total: null, items: [], warnings: [] }
  const problems: { start: number; text: string }[] = []
  const amount = (t: NumTok) => (t.value == null ? parseAmount(t.raw, currency)
    : currency === 'USD' ? round2(t.value) : Number.isInteger(t.value) ? t.value : null)
  const numbers: Numbers = {
    amount,
    quantity: (t) => t.value ?? parseQuantity(t.raw),
    isCount: (t) => !t.cur && currency === 'IQD' && (t.value ?? amount(t) ?? SMALLEST_IQD_NOTE) < SMALLEST_IQD_NOTE,
  }

  const pieces: Piece[] = []
  let sentence = 0
  for (const clause of clauses(toks)) {
    if (clause === 'end') { sentence++; continue }
    for (const [i, seg] of clause.entries()) {
      // "me and Ali went to KFC": who went says nothing about the spending.
      const next = clause[i + 1]?.[0]
      if (next?.k === 'verb' && next.verb === 'go' && seg[0].k !== 'verb' && !hasNum(seg)) continue
      const { store, rest } = takeStore(seg, numbers)
      if (store) draft.store = store
      // "5000 at KFC" is money spent there; "at Mazi bread 500" can't be told apart from the place's name.
      const found = readSegment(rest, store, store !== null && isNum(seg[0]), numbers)
      // A segment that says one thing is shown whole, with its place.
      const whole = found.length === 1 ? { start: seg[0].start, end: seg[seg.length - 1].end } : {}
      pieces.push(...found.map((p) => ({ ...p, ...whole, sentence })))
    }
  }

  const report = (p: Where, note = '') => { problems.push({ start: p.start, text: text.slice(p.start, p.end).trim() + note }) }
  const items: { start: number; read: Read }[] = []
  for (const p of combine(pieces, numbers)) {
    if (p.k === 'place' || (p.k === 'thing' && p.aside)) continue
    if (p.k !== 'item') { report(p); continue }
    // One entry has one currency, and an amount with none said is in dinars.
    if (marked && p.price.cur !== 'USD') report(p, ' (add dollars and dinars separately)')
    else items.push(p)
  }
  draft.items = items.sort((a, b) => a.start - b.start).map(({ read }) => ({ ...read, original_text: null, category: opts.categoryFor(read.item) }))
  return { draft, problems: problems.sort((a, b) => a.start - b.start).map((p) => p.text) }
}

interface Numbers {
  amount: (t: NumTok) => number | null
  quantity: (t: NumTok) => number | null
  /** Too small to be a price. */
  isCount: (t: NumTok) => boolean
}

/** The text cut at commas and sentence ends, and each cut again before every verb. 'end' marks the end of a sentence or line. */
function* clauses(toks: Tok[]): Generator<Tok[][] | 'end'> {
  let clause: Tok[][] = [[]]
  const trimmed = () => clause.map((seg) => {
    let a = 0, b = seg.length
    while (seg[a]?.k === 'and') a++
    while (b > a && seg[b - 1].k === 'and') b--
    return seg.slice(a, b)
  }).filter((seg) => seg.length > 0)
  for (const t of toks) {
    if (t.k === 'break') {
      yield trimmed()
      if (t.strong) yield 'end'
      clause = [[]]
    } else if (t.k === 'verb') clause.push([t])
    else clause[clause.length - 1].push(t)
  }
  yield trimmed()
}

/** Finds "at KFC", "from Mazi", "went to the gym" in a segment, and returns the place and the segment without it. */
function takeStore(seg: Tok[], numbers: Numbers): { store: string | null; rest: Tok[] } {
  const verb: VerbKind | null = seg[0]?.k === 'verb' ? seg[0].verb : null
  let store: string | null = null
  let rest = seg

  const opensStore = (i: number): boolean => {
    const t = rest[i], next = rest[i + 1]
    if (!next) return false
    const before = rest.slice(0, i), after = rest.slice(i + 1)
    // "eggs at 200 each", "bread at 500" are prices, not places.
    if (isWord(t, 'at')) return !(isNum(next) && (rest[i + 2]?.k === 'each' || (after.length === 1 && !hasNum(before))))
    if (isWord(t, 'from')) return !after.some((a) => isWord(a, 'to')) // not "a taxi from home to work"
    if (isWord(t, 'in')) return isNum(rest[i - 1]) || (verb !== null && (isWord(next, 'the') || /^\p{Lu}/u.test(next.w)))
    if (isWord(t, 'to')) return verb === 'go' && !hasNum(before)
    return t.k === 'verb' && /visited$/i.test(t.w)
  }

  for (let i = 0; i < rest.length; i++) {
    if (!opensStore(i)) continue
    const keep = rest[i].k === 'verb' ? i + 1 : i
    const before = rest.slice(0, keep)
    // After a finished item ("bread 500 at ...") everything belongs to the name of the place.
    const said = readPart(before.slice(before.findLastIndex((t) => t.k === 'and' || t.k === 'verb') + 1), numbers)
    const finished = said !== 'nothing' && said?.k === 'item'
    let from = i + 1, to = from
    for (; to < rest.length; to++) {
      const t = rest[to]
      if (to > from && opensStore(to)) break
      if (t.k === 'bad') break
      if (t.k === 'and' && (hasNum(rest.slice(to + 1)) || to === rest.length - 1)) break
      if (isWord(t, 'called')) { from = to + 1; continue }
      if (finished || to === from) continue
      if (isWord(t, 'for', 'on', 'with')) break
      if (isNum(t) && !(to === rest.length - 1 && [t, ...before].some((b) => isNum(b) && (b === t) === numbers.isCount(b)))) break // "at Cafe 11"
    }
    let after = rest.slice(to)
    if (isWord(after[0], 'with')) { // "at KFC with my friends"
      const end = after.findIndex((t) => isNum(t) || isWord(t, 'for', 'on'))
      after = end < 0 ? [] : after.slice(end)
    }
    while (isWord(rest[from], 'a', 'an') && from < to - 1) from++
    const name = rest.slice(from, to).map((t) => t.w).join(' ')
    if (name) store = name.split(/\s+/).map(capital).join(' ')
    rest = [...before, ...after]
    i = keep - 1
  }
  return { store, rest }
}

type Priced = { read: Read; price: NumTok }
type Thing = { name: string; quantity: number; unit: Unit; counted: boolean }
type Part = ({ k: 'item'; led: boolean; forAll: boolean } & Priced) | { k: 'amount'; price: NumTok } | ({ k: 'thing' } & Thing)
type LoosePiece = Piece extends infer P ? (P extends Piece ? Omit<P, 'sentence'> : never) : never

/** Reads one verb and what follows it. "and" separates items, unless the part before it has no number and a later one does ("fish and chips 7000"). */
function readSegment(seg: Tok[], store: string | null, placedAfter: boolean, numbers: Numbers): LoosePiece[] {
  if (seg.length === 0) return []
  const verb: VerbKind | null = seg[0].k === 'verb' ? seg[0].verb : null
  const body = verb ? seg.slice(1) : seg
  const range = (t: Tok[]) => ({ start: t[0].start, end: t[t.length - 1].end })
  if (seg.some((t) => t.k === 'bad')) return [{ ...range(seg), k: 'unread' }]
  if (verb && store && body.length === 0) return [{ ...range(seg), k: 'place', name: store }]

  const parts: Tok[][] = [[]]
  for (const t of body) {
    if (t.k !== 'and') parts[parts.length - 1].push(t)
    else if (parts[parts.length - 1].length > 0) parts.push([])
  }
  const lastNumbered = parts.findLastIndex(hasNum)
  const out: LoosePiece[] = verb === 'go' && store ? [{ ...range(seg), k: 'place', name: store }] : []
  const lead = out.length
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
    const part = readPart(toks, numbers, verb)
    if (part === 'nothing') return
    const where = range(out.length === lead && verb ? [seg[0], ...toks] : toks)
    const received = part?.k === 'amount' && verb === 'buy' && /\bg[oe]t$/i.test(seg[0].w) // "I got 50000 from dad"
    if (!part || received) out.push({ ...where, k: 'unread' })
    else if (part.k === 'item') out.push({ ...where, ...part })
    else if (part.k === 'thing') out.push({ ...where, ...part, said: (verb === 'buy' || verb === 'spend') && out.length === lead, aside: verb === 'go' })
    else out.push({ ...where, ...part, said: verb !== null || store !== null, spent: verb === 'spend' || (verb === null && placedAfter), place: store })
  })
  return out
}

/** Reads the words between two "and"s: an item with its price, only a price, or only a thing. */
function readPart(toks: Tok[], numbers: Numbers, verb: VerbKind | null = null): Part | 'nothing' | null {
  const core: Tok[] = []
  toks.forEach((t, i) => {
    const next = toks[i + 1]
    const beside = core.length === 0 || !next || isNum(core[core.length - 1]) || isNum(next)
    if (isWord(t, ...FILLERS)) return
    if (beside && (t.k === 'link' || isWord(t, 'on', 'to', 'in', 'at', 'with', 'worth'))) return
    core.push(t.k === 'link' ? { ...t, k: 'word' } : t)
  })
  const first = core[0], last = core[core.length - 1]
  if (!first) return 'nothing'
  if (core.length === 1 && isNum(first)) return { k: 'amount', price: first }

  // "5000 on three pieces of chicken", and after "spent" or "paid" also without the small word.
  if (isNum(first)) {
    const cue = isWord(toks[toks.indexOf(first) + 1], 'for', 'on', 'to', 'worth')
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

const priced = (t: Thing, total: number): Read => ({ item: t.name, quantity: t.quantity, unit: t.unit, unit_price: null, line_total: total })

const nameOf = (parts: Tok[]) => (parts.length > 0 && parts.every((p) => p.k === 'word') ? niceName(parts.map((p) => p.w)) : null)

/** Something without its price: "3 pieces of chicken", "tomato 2 kg", "pack of gum", "taxi". A bare count after the name only when `bareCount`. */
function readThing(t: Tok[], numbers: Numbers, bareCount: boolean): Thing | null {
  const n = t.length
  const make = (nameToks: Tok[], q: Tok | null, u: Tok | null): Thing | null => {
    const name = nameOf(nameToks), quantity = q ? (isNum(q) ? numbers.quantity(q) : null) : 1
    return name && quantity != null ? { name, quantity, unit: u?.k === 'unit' ? u.unit : 'pc', counted: q !== null } : null
  }
  if (n === 0) return null
  if (isNum(t[0])) return t[1]?.k === 'unit' ? make(t.slice(2), t[0], t[1]) : make(t.slice(1), t[0], null)
  if (t[n - 1].k === 'unit' && isNum(t[n - 2])) return make(t.slice(0, n - 2), t[n - 2], t[n - 1])
  if (t[0].k === 'unit') return make(t.slice(1), null, t[0])
  if (t[n - 1].k === 'unit') return make(t.slice(0, n - 1), null, t[n - 1])
  if (bareCount && isNum(t[n - 1])) return make(t.slice(0, n - 1), t[n - 1], null)
  return make(t, null, null)
}

/** The written forms, from "taxi 5000" to "2 kg tomato 3000". */
function readItem(t: Tok[], { amount, quantity }: Numbers): Priced | null {
  const n = t.length
  const base = { quantity: 1, unit: 'pc' as const, unit_price: null, line_total: null }

  // <name> <qty> x <price>, <name> <qty> <price> each and <qty> <unit>? <name> <price> each
  const unitPriced = (nameToks: Tok[], q: Tok, p: Tok, unit: Unit = 'pc'): Priced | null => {
    if (!isNum(q) || !isNum(p)) return null
    const name = nameOf(nameToks), qty = quantity(q), price = amount(p)
    return name && qty != null && price != null ? { read: { ...base, item: name, quantity: qty, unit, unit_price: price }, price: p } : null
  }
  if (n >= 4 && t[n - 2].k === 'x' && isNum(t[n - 3]) && isNum(t[n - 1])) return unitPriced(t.slice(0, n - 3), t[n - 3], t[n - 1])
  if (n >= 4 && t[n - 1].k === 'each' && isNum(t[n - 2])) {
    if (isNum(t[n - 3])) return unitPriced(t.slice(0, n - 3), t[n - 3], t[n - 2])
    const unit = t[1].k === 'unit' ? t[1].unit : null
    return unitPriced(t.slice(unit ? 2 : 1, n - 2), t[0], t[n - 2], unit ?? 'pc')
  }

  const total = (nameToks: Tok[], q: Tok | null, unit: Unit, p: Tok): Priced | null => {
    if (!isNum(p) || (q && !isNum(q))) return null
    const name = nameOf(nameToks), qty = q ? quantity(q) : 1, sum = amount(p)
    return name && qty != null && sum != null ? { read: { ...base, item: name, quantity: qty, unit, line_total: sum }, price: p } : null
  }
  // <qty> <unit>? <name> <amount>
  if (n >= 3 && isNum(t[0]) && isNum(t[n - 1])) {
    return t[1].k === 'unit' ? total(t.slice(2, n - 1), t[0], t[1].unit, t[n - 1]) : total(t.slice(1, n - 1), t[0], 'pc', t[n - 1])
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
const across = (ps: Piece[]) => ({ start: Math.min(...ps.map((p) => p.start)), end: Math.max(...ps.map((p) => p.end)), sentence: ps[0].sentence })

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

/** Gives each amount in a run the things named beside it. Without a verb ("tomato", "3000" on two lines) nothing is joined. */
function pairUp(run: Piece[], numbers: Numbers): Piece[] {
  if (!run.some((p) => (p.k === 'amount' || p.k === 'thing') && p.said)) return run
  const isThing = (p: Piece): p is ThingPiece => p.k === 'thing' && !p.aside
  const amounts = run.filter((p): p is AmountPiece => p.k === 'amount')
  const things = run.filter(isThing)
  const join = (a: AmountPiece, ts: ThingPiece[]): Piece[] => {
    const total = numbers.amount(a.price)
    if (ts.length === 0) return [a]
    if (total == null) return [{ ...across([a, ...ts]), k: 'unread' }]
    const thing: Thing = ts.length === 1 ? ts[0] : { name: joinedName(ts.map((t) => t.name)), quantity: 1, unit: 'pc', counted: false }
    return [{ ...across([a, ...ts]), k: 'item', read: priced(thing, total), price: a.price, led: false, forAll: false }]
  }
  const places = run.filter((p) => p.k === 'place')
  if (amounts.length === 0) return run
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
  if (!p.said || total == null) return [p]
  let place = p.place
  for (let i = index - 1; !place && i >= 0; i--) {
    const q = all[i]
    if (q.k === 'place') place = q.name
    else if (q.k !== 'thing') break
  }
  const items = all.filter((q): q is ItemPiece => q.k === 'item')
  const after = items.filter((q) => q.start > p.start && q.sentence === p.sentence)
  const lines = place ? after : items
  const sum = lines.reduce((s, q) => s + (q.read.line_total ?? (q.read.quantity ?? 1) * (q.read.unit_price ?? 0)), 0)
  if (lines.length > 1 && round2(sum) === total) return []
  // "10000 at Mazi, bread 500": is the bread part of it? Better to ask than to count it twice.
  if (!place || !p.spent || after.some((q) => !q.led)) return [p]
  const name = place.replace(/^the /i, '')
  return [{ ...p, k: 'item', read: priced({ name, quantity: 1, unit: 'pc', counted: false }, total), led: false, forAll: false }]
}
