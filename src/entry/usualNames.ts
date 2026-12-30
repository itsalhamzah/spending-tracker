import { parseDebtText } from './parseDebt'
import { parseEntryText, type ReadOptions, type TextEntry } from './parseText'

/** A usual purchase he tapped: its name, and the text the tap put in the box. */
export interface Tapped { item: string; text: string }

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** Whether the text of a tap is read as the item it is for, and nothing else. */
function readsWell({ item, text }: Tapped, opts: ReadOptions): boolean {
  const { draft, problems } = parseEntryText(text, opts)
  return problems.length === 0 && draft.items.length === 1 && same(draft.items[0].item, item)
    && !draft.store && !draft.date && !draft.payment_method && !parseDebtText(text, { today: opts.today })
}

// A made-up word stands in for a name while the text is read, one letter for each name.
const standIn = (i: number) => `Usualq${String.fromCharCode(97 + i)}`
const STAND_IN = /usualq([a-z])/gi

/**
 * Reads the entry box, with the names of the usual purchases he tapped kept as they are: typed out, "Lunch At Work" would
 * be Lunch at the place Work, and "Starbucks" more than one Starbuck. Names that are read well anyway take no part in this.
 * `isDebt` is whether the whole text, read that way, is about money lent or borrowed.
 */
export function readKeepingNames(text: string, opts: ReadOptions, tapped: readonly Tapped[]): TextEntry & { isDebt: boolean } {
  const names = [...new Set(tapped.filter((t) => text.includes(t.item) && !readsWell(t, opts)).map((t) => t.item))]
    .sort((a, b) => b.length - a.length).slice(0, 26) // the longest first, because one can hold another
  const toName = (s: string) => s.replace(STAND_IN, (word, letter: string) => names[letter.toLowerCase().charCodeAt(0) - 97] ?? word)
  let marked = text
  if (names.length) {
    const anyName = names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')
    marked = text.replace(new RegExp(`(?<![\\p{L}\\p{N}])(?:${anyName})(?![\\p{L}\\p{N}])`, 'gu'), (name) => standIn(names.indexOf(name)))
  }
  const { draft, problems, company } = parseEntryText(marked, { ...opts, categoryFor: (name) => opts.categoryFor(toName(name)) })
  // Capitals too: "iPhone Case" would come back as "Iphone Case".
  const ownName = (name: string) => tapped.find((t) => same(t.item, name))?.item ?? name
  return {
    draft: { ...draft, store: draft.store && toName(draft.store), items: draft.items.map((i) => ({ ...i, item: ownName(toName(i.item)) })) },
    problems: problems.map(toName),
    ...(company && { company: toName(company) }),
    isDebt: parseDebtText(marked, { today: opts.today }) !== null,
  }
}

const isStartOf = (typed: string, whole: string) => whole.toLowerCase().startsWith(typed.trim().toLowerCase())
const withComma = (text: string) => { const t = text.trim().replace(/[,،;]$/, ''); return t && `${t}, ` }

/**
 * The text of the box with a usual purchase he taps put into it. It takes the place of its own name half typed ("mil" and
 * Milk). Another purchase that isn't finished stays last, so that he can go on typing it: "Taxi 5000, mil". After anything
 * else it comes last itself. `unread` counts the parts of a text that can't be read.
 */
export function putUsual(text: string, { item, text: usual }: Tapped, unread: (text: string) => number): string {
  // What he typed last, after a line break or a comma, but not the one in "5,000". Nothing, right after a comma.
  const last = text.split(/[\n،;]|,(?![\d٠-٩۰-۹])/).at(-1)!.trimStart()
  const before = withComma(text.slice(0, text.length - last.length))
  if (isStartOf(last, item)) return before + usual

  // "mil" can't be read, and still can't with something after it, as "taxi, 5000" can.
  const after = withComma(text) + usual
  if (unread(last) === 0 || unread(after) <= unread(before + usual)) return after

  // "I bought mil", "bread 500 mil", "2 kg tom"
  for (const { index } of last.matchAll(/\S+/g)) {
    const typed = last.slice(index), finished = last.slice(0, index)
    if ((isStartOf(typed, item) || isStartOf(typed, usual)) && unread(finished) === 0) return before + finished + usual
  }
  return `${before}${usual}, ${last}`
}
