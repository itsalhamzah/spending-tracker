import { addDays } from '../domain/dates'
import { parseAmount, parseQuantity, round2 } from '../domain/money'
import type { Category, Currency, DraftItem, ParsedDraft, PaymentMethod } from '../domain/types'
import { FILLERS, NUMBER_WORDS, niceName, UNIT_WORDS } from './words'

export interface TextEntry { draft: ParsedDraft; problems: string[] } // problems: the segments it couldn't read, as typed

type Tok = { k: 'num'; raw: string; mult: number } | { k: 'unit'; unit: DraftItem['unit'] } | { k: 'x' } | { k: 'each' } | { k: 'word'; w: string }

const PAYMENTS: [RegExp, PaymentMethod][] = [
  [/\bzain\s*cash\b/gi, 'zaincash'], [/\bcash\b/gi, 'cash'], [/\bcard\b/gi, 'card'], [/\bfib\b/gi, 'fib'], [/\bqi\b/gi, 'qi'],
]
const NUM = /^[\d٠-٩۰-۹][\d٠-٩۰-۹.,٬٫]*$/
const GLUED = /^([\d٠-٩۰-۹][\d٠-٩۰-۹.,٬٫]*?)([a-z]+)$/i // "2kg", "1.5l": a number written against its unit

function tokenize(text: string): Tok[] {
  const words = text.replace(/\$/g, ' ').split(/\s+/).filter(Boolean).flatMap((w) => {
    const m = GLUED.exec(w)
    return m && Object.hasOwn(UNIT_WORDS, m[2].toLowerCase()) ? [m[1], m[2]] : [w]
  }).filter((w) => !FILLERS.has(w.toLowerCase()))
  const toks: Tok[] = []
  for (let i = 0; i < words.length; i++) {
    const w = NUMBER_WORDS[words[i].toLowerCase()] ?? words[i]
    const lw = w.toLowerCase()
    if (NUM.test(w)) {
      if (words[i + 1]?.toLowerCase() === 'thousand') { toks.push({ k: 'num', raw: w, mult: 1000 }); i++ }
      else toks.push({ k: 'num', raw: w, mult: 1 })
    } else if (/^[\d٠-٩۰-۹][\d٠-٩۰-۹.,٬٫]*k$/i.test(w)) toks.push({ k: 'num', raw: w.slice(0, -1), mult: 1000 })
    else if (lw === 'x' || lw === '×') toks.push({ k: 'x' })
    else if (lw === 'each') toks.push({ k: 'each' })
    else if (UNIT_WORDS[lw]) toks.push({ k: 'unit', unit: UNIT_WORDS[lw] })
    else toks.push({ k: 'word', w })
  }
  return toks
}

export function parseEntryText(text: string, opts: { today: string; categoryFor: (name: string) => Category }): TextEntry {
  const currency: Currency = text.includes('$') ? 'USD' : 'IQD'
  const draft: ParsedDraft = { store: null, date: null, currency, payment_method: null, receipt_total: null, items: [], warnings: [] }
  const problems: string[] = []

  const amount = (t: Tok): number | null => {
    if (t.k !== 'num') return null
    if (t.mult === 1) return parseAmount(t.raw, currency)
    const n = parseQuantity(t.raw)
    return n == null ? null : round2(n * t.mult)
  }
  const quantity = (t: Tok): number | null => {
    if (t.k !== 'num') return null
    const n = parseQuantity(t.raw)
    return n == null ? null : n * t.mult
  }

  // Hard breaks: new lines and commas (English or Arabic). A comma between two digits is a thousands separator.
  for (const typed of text.split(/\n|،|(?<![\d٠-٩۰-۹]),|,(?![\d٠-٩۰-۹])/)) {
    const original = typed.trim()
    if (!original) continue
    let seg = original
    let payment: PaymentMethod = 'other'
    let masked = seg
    let bestPay = -1
    for (const [re, method] of PAYMENTS) {
      const found = [...masked.matchAll(re)]
      if (found.length === 0) continue
      const last = found[found.length - 1]
      if (last.index > bestPay) { bestPay = last.index; payment = method }
      masked = masked.replace(re, (m) => ' '.repeat(m.length)) // so "zain cash" is not also "cash"
    }
    if (bestPay >= 0) draft.payment_method = payment
    const yes = [...seg.matchAll(/\byesterday\b/gi)].pop(), tod = [...seg.matchAll(/\btoday\b/gi)].pop()
    if (yes || tod) draft.date = (yes?.index ?? -1) > (tod?.index ?? -1) ? addDays(opts.today, -1) : opts.today
    for (const [re] of PAYMENTS) seg = seg.replace(re, ' ')
    seg = seg.replace(/\b(yesterday|today)\b/gi, ' ')
    // The store is read before "and" splits items, so "at Mazi and Sons" stays one name.
    const at = /^(.*)\bat\s+(.+)$/is.exec(seg)
    if (at) {
      // The store ends at an "and" that is followed by a number: what follows is another item ("at Mazi and taxi 5000").
      let store = at[2], rest = ''
      for (const m of at[2].matchAll(/\band\b/gi)) {
        const after = at[2].slice(m.index + 3)
        if (tokenize(after).some((t) => t.k === 'num')) { store = at[2].slice(0, m.index); rest = after; break }
      }
      draft.store = store.trim().split(/\s+/).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')
      seg = rest.trim() ? `${at[1]} and ${rest}` : at[1]
    }
    if (!seg.trim()) continue

    // "and" separates items, unless the part before it has no number at all: then it is part of a name
    // ("fish and chips 7000"). A part with a number that can't be read is reported, never joined.
    const parts = seg.split(/\band\b/i).map((p) => p.trim()).filter(Boolean)
    let carry = ''
    for (let i = 0; i < parts.length; i++) {
      const part = carry ? `${carry} and ${parts[i]}` : parts[i]
      const toks = tokenize(part)
      const item = readItem(toks, amount, quantity)
      if (item) {
        draft.items.push({ ...item, original_text: null, category: opts.categoryFor(item.item) })
        carry = ''
      } else if (i < parts.length - 1 && !toks.some((t) => t.k === 'num')) {
        carry = part
      } else {
        problems.push(parts.length === 1 ? original : part)
        carry = ''
      }
    }
  }
  return { draft, problems }
}

type Read = Omit<DraftItem, 'original_text' | 'category'>

function readItem(t: Tok[], amount: (t: Tok) => number | null, quantity: (t: Tok) => number | null): Read | null {
  const isNum = (x?: Tok) => x?.k === 'num'
  const nameOf = (parts: Tok[]) => (parts.length > 0 && parts.every((p) => p.k === 'word')
    ? niceName(parts.map((p) => (p as { w: string }).w)) : null)
  const n = t.length
  const base = { quantity: 1, unit: 'pc' as const, unit_price: null, line_total: null }

  // <name> <qty> x <price>   and   <name> <qty> <price> each
  const unitPriced = (nameToks: Tok[], q: Tok, p: Tok): Read | null => {
    const name = nameOf(nameToks), qty = quantity(q), price = amount(p)
    return name && qty != null && price != null ? { ...base, item: name, quantity: qty, unit_price: price } : null
  }
  if (n >= 4 && t[n - 2].k === 'x' && isNum(t[n - 3]) && isNum(t[n - 1])) return unitPriced(t.slice(0, n - 3), t[n - 3], t[n - 1])
  if (n >= 4 && t[n - 1].k === 'each' && isNum(t[n - 2]) && isNum(t[n - 3])) return unitPriced(t.slice(0, n - 3), t[n - 3], t[n - 2])

  // <qty> <unit>? <name> <amount>
  if (n >= 3 && isNum(t[0]) && isNum(t[n - 1])) {
    const unit = t[1].k === 'unit' ? t[1].unit : null
    const name = nameOf(t.slice(unit ? 2 : 1, n - 1)), qty = quantity(t[0]), total = amount(t[n - 1])
    return name && qty != null && total != null ? { ...base, item: name, quantity: qty, unit: unit ?? 'pc', line_total: total } : null
  }
  // <name> <qty> <unit> <amount>
  if (n >= 4 && isNum(t[n - 1]) && t[n - 2].k === 'unit' && isNum(t[n - 3])) {
    const name = nameOf(t.slice(0, n - 3)), qty = quantity(t[n - 3]), total = amount(t[n - 1])
    return name && qty != null && total != null ? { ...base, item: name, quantity: qty, unit: (t[n - 2] as { unit: DraftItem['unit'] }).unit, line_total: total } : null
  }
  // <name> <unit> <amount>: one of the unit ("tea pack 1500")
  if (n >= 3 && isNum(t[n - 1]) && t[n - 2].k === 'unit' && !isNum(t[n - 3])) {
    const name = nameOf(t.slice(0, n - 2)), total = amount(t[n - 1])
    return name && total != null ? { ...base, item: name, unit: (t[n - 2] as { unit: DraftItem['unit'] }).unit, line_total: total } : null
  }
  // <name> <amount>   and   <amount> <name>
  const nameFirst = isNum(t[n - 1])
  const name = nameOf(nameFirst ? t.slice(0, -1) : t.slice(1))
  const total = amount(nameFirst ? t[n - 1] : t[0])
  if (n < 2 || !name || total == null || (!nameFirst && !isNum(t[0]))) return null
  return { ...base, item: name, line_total: total }
}
