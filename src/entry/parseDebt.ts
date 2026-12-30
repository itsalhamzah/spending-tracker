import { addDays, localDate } from '../domain/dates'
import { parseAmount } from '../domain/money'
import type { Currency, DebtType } from '../domain/types'
import { addMonthsKeepingDay } from '../money/schedule'
import { guessCategory } from './categories'
import { commaSlip } from './commaSlip'
import { repair } from './speech'
import { dayAt, firstPhrase, isStop, numberAt, phraseAt, split, type Word } from './tokenize'
import { DINAR_WORDS, DOLLAR_WORDS, EMPTY_PHRASES, NOISE, OPENERS, ROUGHLY, SMALL_NUMBERS, WEEKDAYS } from './words'

export interface DebtDraft {
  type: DebtType
  person: string
  amount: number
  currency: Currency
  date: string | null
  due: string | null
  /** Empty for a debt that is only described ("Ali owes me 50,000"): no money moves now. */
  paid_from: 'everyday' | ''
  note: string
}

const I = '(?:(?:I|we|I\'ve|we\'ve|I have|we have) )?'
const N = '(?<who>[\\p{L}\'-]+(?: [\\p{L}\'-]+){0,3}?)'
const ME = '(?:me|us)'

/** Every way a debt is said, with # for the amount. The first that fits the whole sentence wins. */
const SHAPES: [DebtType, string, 'existing'?][] = [
  ['got_back', `${N} (?:paid|payed|gave|returned|repaid|pays|sent) (?:${ME} )?(?:back )?(?:to ${ME} )?(?:the |my )?#(?: back)?(?: to ${ME})?`],
  ['got_back', `${I}(?:got|received|took) (?:back )?(?:the |my )?#(?: back)? from ${N}`],
  ['paid_back', `${I}(?:paid|payed|gave|returned|repaid) ${N} (?:back )?(?:the |his |her |their )?#(?: back)?`],
  ['paid_back', `${I}(?:paid|payed|gave|returned|repaid) back ${N} (?:the |his |her |their )?#`],
  ['paid_back', `${I}(?:paid|payed|gave|returned|repaid) (?:back )?(?:the )?#(?: back)? to ${N}`],
  ['lent', `${I}(?:lent|loaned|lend|lended|loan) ${N} #`],
  ['lent', `${I}(?:lent|loaned|lend|lended|loan) # to ${N}`],
  ['lent', `${I}gave ${N} # as an? (?:loan|debt)`],
  ['lent', `${I}gave # to ${N} as an? (?:loan|debt)`],
  ['lent', `${I}gave ${N} an? loan of #`],
  ['lent', `${N} (?:borrowed|borrow) # from ${ME}`],
  ['borrowed', `${I}(?:borrowed|borrow) # from ${N}`],
  ['borrowed', `${I}(?:borrowed|borrow) from ${N} #`],
  ['borrowed', `${N} (?:lent|loaned|lend|lended) ${ME} #`],
  ['borrowed', `${N} (?:lent|loaned|lend|lended) # to ${ME}`],
  ['borrowed', `${I}(?:took|got) an? loan of # from ${N}`],
  ['borrowed', `${I}(?:took|got) # from ${N} as an? (?:loan|debt)`],
  ['borrowed', `${N} gave ${ME} # as an? (?:loan|debt)`],
  ['lent', `${N} (?:owes|owe|owed) ${ME} #`, 'existing'],
  ['borrowed', `(?:I|we) (?:owe|owes|owed) ${N} #`, 'existing'],
  ['borrowed', `(?:I|we) (?:owe|owes|owed) # to ${N}`, 'existing'],
]
const PATTERNS = SHAPES.map(([type, shape, existing]) => ({ type, existing: !!existing, pattern: new RegExp(`^${shape}(?:,? (?:for|because of) (?<note>[^#,]+))?$`, 'iu') }))
/** "Ali paid me 20,000" may be for anything; only "back", "returned" or "repaid" makes it a debt. */
const PAID_BACK = /\b(back|returned|repaid)\b/i

/** Not a person: a pronoun, a small word that belongs to the sentence, or a word that says it hasn't happened. */
const NOT_A_NAME = new Set(('i we me us him her them it you he she they someone somebody nobody everyone the a an this that for to from back and or as of on in at with money cash loan debt '
  + 'no not sorry oops wait never didn\'t don\'t won\'t will would should can could did does do if when how what who').split(' '))
/** "Loan payment 200,000" and "loan bank 200,000" pay off a loan: after a bare "loan" these aren't people. */
const PAYS_A_LOAN = /^loan (?:.* )?(?:payments?|repayments?|instal?lments?|interest|fees?|bank)\b/i
const RELATION = /^(?:my|our) (?:friend|brother|sister|cousin|uncle|aunt|neighbou?r|colleague|roommate|boss|dad|mom|father|mother|wife|husband|son|daughter) (?=\S)/i

const capital = (w: string) => w.charAt(0).toUpperCase() + w.slice(1)

function personFrom(said: string): string | null {
  const name = said.replace(RELATION, '')
  const words = name.split(' ')
  const own = /^(my|our)$/i.test(words[0]) ? words.slice(1) : words
  if (own.length === 0 || own.some((w) => NOT_A_NAME.has(w.toLowerCase()))) return null
  if (guessCategory(name, new Map()) !== 'Other') return null // "I paid back rent 300,000"
  return own === words ? words.map(capital).join(' ') : capital(words.join(' ')) // "My brother", "Ali Hassan"
}

const MONTH_NAMES = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']
const dayOfWeek = (date: string) => { const [y, m, d] = date.split('-').map(Number); return new Date(y, m - 1, d).getDay() }
const ordinal = (w: Word | undefined) => { const m = /^(\d{1,2})(?:st|nd|rd|th)?$/i.exec(w?.w ?? ''); return m && Number(m[1]) >= 1 && Number(m[1]) <= 31 ? Number(m[1]) : null }

/** A day still to come at `i`: "tomorrow", "Friday", "next month", "two weeks", "the 15th", "5 January". */
function futureDayAt(ws: Word[], i: number, today: string): { due: string; next: number } | null {
  const [year, month, day] = today.split('-').map(Number)
  const lastOf = (y: number, m: number) => new Date(y, m, 0).getDate() // m is 1–12
  const at = (y: number, m: number, d: number) => localDate(new Date(y, m - 1, Math.min(d, lastOf(y, m))))
  const says = (phrase: string) => phraseAt(ws, i, phrase)

  let next = says('tomorrow')
  if (next) return { due: addDays(today, 1), next }
  if ((next = says('next week'))) return { due: addDays(today, 7), next }
  if ((next = says('next month'))) return { due: addMonthsKeepingDay(today, 1, day), next }
  if ((next = says('the? end of the? month'))) return { due: at(year, month, 31), next }
  if ((next = says(`next? ${WEEKDAYS.join('|')}`))) return { due: addDays(today, ((WEEKDAYS.indexOf(ws[next - 1].lw) - dayOfWeek(today) + 6) % 7) + 1), next }

  const count = says('a|an') ? 1 : SMALL_NUMBERS[ws[i]?.lw] ?? (/^\d{1,2}$/.test(ws[i]?.w ?? '') ? Number(ws[i].w) : null)
  if (count && (next = phraseAt(ws, i + 1, 'day|days|week|weeks|month|months'))) {
    const unit = ws[next - 1].lw
    return { due: unit.startsWith('month') ? addMonthsKeepingDay(today, count, day) : addDays(today, count * (unit.startsWith('week') ? 7 : 1)), next }
  }
  const start = says('the') ?? i
  const first = ordinal(ws[start]), named = MONTH_NAMES.indexOf(ws[first ? (phraseAt(ws, start + 1, 'of') ?? start + 1) : start]?.lw)
  if (named >= 0) { // "5 January", "January 5"
    const d = first ?? ordinal(ws[start + 1])
    if (!d) return null
    const due = at(year, named + 1, d)
    return { due: due < today ? at(year + 1, named + 1, d) : due, next: first ? (phraseAt(ws, start + 1, 'of') ?? start + 1) + 1 : start + 2 }
  }
  if (first && (start > i || /\D/.test(ws[start].w))) { // "the 15th"
    const due = at(year, month, first)
    return { due: due < today ? at(month === 12 ? year + 1 : year, (month % 12) + 1, first) : due, next: start + 1 }
  }
  return null
}

const WILL_PAY = ["and? he'll|she'll|they'll pay|return|give me|him|her|them|it? back? it? me|him|her|them? back?", "and? he|she|they|i will pay|return|give me|him|her|them|it? back? it? me|him|her|them? back?", "and? i'll pay|return|give him|her|them|it? back? it? him|her|them? back?"]

/** When it is to be paid back, if that is said at `i`. */
function dueAt(ws: Word[], i: number, today: string): { due: string; next: number } | null {
  const promise = firstPhrase(ws, i, WILL_PAY)
  if (promise) return futureDayAt(ws, phraseAt(ws, promise, 'on|by|in|before|within|after') ?? promise, today)
  const until = phraseAt(ws, i, 'until|till|by|before|due on|by|in?')
  if (until) return futureDayAt(ws, until, today)
  const lasting = phraseAt(ws, i, 'for')
  const found = lasting ? futureDayAt(ws, lasting, today) : null
  return found && /^(day|week|month)s?$/.test(ws[found.next - 1].lw) && ws[lasting!].lw !== 'the' ? found : null // "for two weeks"
}

/** Reads a sentence about money lent or borrowed, or returns null when it isn't clearly one. */
export function parseDebtText(text: string, { today }: { today: string }): DebtDraft | null {
  const ws = repair(split(text))
  const said: string[] = []
  let price: { raw: string; value: number | null } | null = null
  let currency: Currency = 'IQD'
  let date: string | null = null
  let due: string | null = null

  for (let i = 0; i < ws.length;) {
    const { w, lw } = ws[i]
    const paid = phraseAt(ws, i, 'in|by|with|through|via|using cash|card|fib|qi|zaincash')
    if (paid) { i = paid; continue }
    const back = price && dueAt(ws, i, today)
    if (back) { due = back.due; i = back.next; if (said.at(-1) === ',') said.pop(); continue }
    const day = dayAt(ws, i, today)
    if (day) {
      const at = day.back === null ? null : addDays(today, day.back)
      if (!at || (date && date !== at)) return null // not clear which day, or two of them
      date = at
      i = day.next
      continue
    }
    if (isStop(ws[i])) { if (said.length) said.push(','); i++; continue }
    const empty = firstPhrase(ws, i, EMPTY_PHRASES.filter((p) => !p.startsWith('from me')))
    if (empty) { i = empty; continue }
    if (NOISE.has(lw) || lw === 'still' || lw === 'already' || (OPENERS.has(lw) && said.length === 0)) { i++; continue }
    if (ROUGHLY.has(lw) && ws[i + 1] && numberAt(ws, i + 1)) { i++; continue }
    if (DOLLAR_WORDS.has(lw) || DINAR_WORDS.has(lw)) { // "$50", "50 dollars", "20,000 dinars"
      if (DOLLAR_WORDS.has(lw)) currency = 'USD'
      i++
      continue
    }
    const number = numberAt(ws, i)
    if (number) {
      if (price) return null // two amounts: two entries
      price = number
      said.push('#')
      i = number.next
      continue
    }
    said.push(w.replace(/[’‘]/g, "'"))
    i++
  }
  if (!price || PAYS_A_LOAN.test(said.join(' '))) return null
  if (price.value === null && commaSlip(price.raw, currency) !== null) return null // "40,00": the reader of purchases asks
  while (said.at(-1) === ',') said.pop()

  const amount = price.value ?? parseAmount(price.raw, currency)
  if (amount === null || amount <= 0 || (currency === 'IQD' && !Number.isInteger(amount))) return null
  const sentence = said.join(' ').replace(/ ,/g, ',')
  // Dictation puts commas at pauses ("I lent, um, Ali 20,000").
  return match(sentence) ?? match(sentence.replaceAll(',', ''))

  function match(sentence: string): DebtDraft | null {
    for (const { type, existing, pattern } of PATTERNS) {
      const found = pattern.exec(sentence)?.groups
      const person = found && personFrom(found.who)
      if (!person || ((type === 'got_back' || type === 'paid_back') && !PAID_BACK.test(sentence))) continue
      if (/^(?:I |we )?returned [\p{L}'-]+ #/iu.test(sentence) && !/^\p{Lu}/u.test(found.who)) continue // "I returned jacket 65,000"
      const opens = type === 'lent' || type === 'borrowed'
      return { type, person, amount: amount!, currency, date, due: opens ? due : null, paid_from: existing ? '' : 'everyday', note: capital((found.note ?? '').trim()) }
    }
    return null
  }
}

/**
 * "I gave Ali 20,000" may be a present, a payment or a loan, so it isn't read as a debt. This is the same sentence as a
 * loan, to offer him: "I lent Ali 20,000". Null when it says nothing of the kind.
 */
export function asLoan(text: string, { today }: { today: string }): string | null {
  const loan = text.replace(/\bgave\b/i, 'lent')
  return loan !== text && !parseDebtText(text, { today }) && parseDebtText(loan, { today }) ? loan : null
}
