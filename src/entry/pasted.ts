import { localDate } from '../domain/dates'
import { parseAmount, westernDigits } from '../domain/money'
import type { Currency, PaymentMethod } from '../domain/types'
import { commaSlip } from './commaSlip'

/*
 * What he pastes rather than says: the last lines of a receipt ("TOTAL IQD 10,250", "Cash 15,000", "Change 4,750") and a bank's
 * message about his card. Texts that are handed on keep their length, so every place in them is the same as in what he pasted.
 */

const NUM = '\\d(?:[\\d.,٬٫]*\\d)?'
const CUR = '(?:iqd|usd|dinars?|dollars?|\\$)'
const currencyOf = (said: string | undefined): Currency | null => (!said ? null : /usd|dollar|\$/i.test(said) ? 'USD' : 'IQD')
const blank = (text: string, start: number, end: number, by = '') => text.slice(0, start) + by.padEnd(end - start) + text.slice(end)

const TOTAL = '(?:(?:grand|net|sub|bill|invoice|order|final)[ -]?total|total(?: (?:amount|price|cost|bill|due|payable|to pay))*|amount (?:due|payable|to pay)|balance due)'
const COUNTED = '(?:[ \\t]*\\(?\\d{1,3} (?:items?|pcs|pieces)\\)?)?' // "Total (3 items) 10,250"
const LABELS = {
  total: TOTAL,
  net: 'net',
  paid: '(?:amount |cash )?(?:paid|tendered|received|given)|cash|(?:credit |debit |visa |qi )?card|visa|mastercard|fib|qi|zain ?cash',
  change: 'change(?: due)?',
  tax: '(?:total )?(?:sales )?(?:tax|vat)(?: (?:amount|total))?|service(?: (?:charge|fee))?|rounding',
  off: '(?:total )?discount(?: (?:amount|total))?',
  // Says nothing about the price: "Total items: 3", "You saved 500".
  other: '(?:total |no\\.? of |number of )?(?:items?|qty|quantity)(?: sold)?|you saved?|total savings?',
}
export type SummaryKind = keyof typeof LABELS
export interface SummaryLine { kind: SummaryKind; label: string; start: number; end: number; num: string; cur: Currency | null }

const ANY_LABEL = Object.entries(LABELS).map(([kind, label]) => `(?<${kind}>${label})`).join('|')
// Each optional part brings its own spaces: with two patterns for the same ones, a long gap would take seconds to give up on.
const LINE = new RegExp(
  `(?<=^|[\\n,;.،]\\s*|\\d\\s+|${CUR}\\s+)(?:${ANY_LABEL})${COUNTED}(?:[ \\t]*\\(?\\d{1,2}(?:\\.\\d+)?[ \\t]*%\\)?)?(?:[ \\t]*[:=.–-]+)?`
  + `(?:[ \\t]*(?<before>${CUR}))?[ \\t]*[-(]?(?<num>${NUM})\\)?(?:[ \\t]*(?<after>${CUR}))?(?=[ \\t]*(?:$|[\\n;&]|[,.،](?!\\d)|(?:and|${Object.values(LABELS).join('|')})(?![\\p{L}\\d])))`, 'gimu')

/** The lines under a receipt's items, each a label and an amount: "Grand Total: 10,250 IQD", "Tax (5%) 500", "Change 4,750". */
export function summaryLines(text: string): SummaryLine[] {
  return [...westernDigits(text).matchAll(LINE)].map((m) => {
    const g = m.groups!
    const kind = (Object.keys(LABELS) as SummaryKind[]).find((k) => g[k])!
    return { kind, label: g[kind], start: m.index, end: m.index + m[0].length, num: g.num, cur: currencyOf(g.before ?? g.after) }
  })
}

/** The text without these lines. "Cash" and "card" stay, because they say how it was paid. */
export function withoutLines(text: string, lines: SummaryLine[]): string {
  return lines.reduce((rest, l) => blank(rest, l.start, l.end, l.kind === 'paid' ? (/cash|card|fib|qi/i.exec(rest.slice(l.start, l.end))?.[0] ?? '') : ''), text)
}

const TOTAL_AMOUNT = new RegExp(`(?<![\\p{L}\\d-])(${TOTAL}${COUNTED}(?:[ \\t]*[:=.]+[ \\t]*|[ \\t]+))(?:(${CUR})([ \\t]*))?(${NUM})`, 'giu')
const TOTAL_WAS = new RegExp(`(?<![\\p{L}\\d-])${TOTAL}(?=[ \\t]+(?:is|was|came|comes)\\b)`, 'giu')
/** Every way a receipt says its total, as the word the reader knows: "GRAND TOTAL: IQD 10,250" becomes "total        10,250 IQD". */
export function plainTotals(text: string): string {
  return westernDigits(text)
    .replace(TOTAL_AMOUNT, (_, label: string, cur = '', gap = '', num: string) => 'total'.padEnd(label.length) + num + gap + cur)
    .replace(TOTAL_WAS, (label) => 'total'.padEnd(label.length))
}

/** One purchase told by a bank. */
export interface CardPurchase { shop: string; amount: number; currency: Currency; date: string | null; payment: PaymentMethod | null }

const MONEY = `(?:${CUR}[ \\t]*${NUM}|${NUM}[ \\t]*${CUR})`
const BALANCE = `(?:(?:your|the|new|current|remaining|available|avail|avl|account|card|ending|closing)\\.?\\s+)*(?:balance|bal|limit)\\b`
const any = (...parts: string[]) => new RegExp(parts.join('|'), 'iu')
const BALANCE_TOLD = any(
  `\\b(?:available|avail|avl|remaining|current|closing|your|account|card)\\.?\\s+(?:balance|bal|limit)\\b[^\\n\\d]{0,20}\\d`,
  `(?:[.;]\\s*|\\n\\s*)bal(?:ance)?\\b\\W*(?:is\\s+)?${MONEY}`,
)
const ABOUT_A_CARD = any(
  '\\byour\\s+(?:[\\p{L}]+\\s+){0,2}(?:card|account|a/c|wallet)\\b[^.\\n]*\\d',
  '\\b(?:card|account|a/c)\\s+(?:no\\.?\\s*|number\\s*)?(?:ending|[*x•]{2,}\\s*\\d)',
  '\\b(?:was|has been|have been)\\s+(?:charged|debited|credited|deducted)\\b[^.\\n]*\\d',
  "\\byou(?:'ve|\\s+have)?\\s+(?:paid|spent|received|sent|withdrew|transferred|purchased)\\b[^.\\n]*\\d",
  `(?:^|[:.\\n]\\s*)(?:pos\\s+|card\\s+|online\\s+)*(?:purchase|transaction)\\s+(?:of\\s+|for\\s+)?${MONEY}`,
  '^\\W*approved\\b[^.\\n]*\\d|\\b(?:otp|verification code)\\b',
)
const HIS_OWN = /\b(?:i|we|my|our)\b/i
/** Whether a bank wrote this to him. "The taxi charged me 5,000" and "Asiacell balance 5000" are his own words. */
export function isBankMessage(message: string): boolean {
  const text = westernDigits(message)
  return BALANCE_TOLD.test(text) || (ABOUT_A_CARD.test(text) && !HIS_OWN.test(text))
}

/** Money coming in or moved, not taken after all, or no message about a purchase. */
const NO_PURCHASE = any(
  '\\b(?:credited|received?|deposit\\w*|salary|wages?|refund\\w*|revers\\w*|cash\\s?back|declined|failed|rejected|unsuccessful|insufficient|cancell?ed|not|otp|code|password|pin|withdraw\\w*|withdrew|atm|transfer\\w*'
  + '|sent|top\\s?-?up|cash\\s?-?out|savings?|pending|will|due|request\\w*|loan|offer|earned|yesterday|i|we|my|eur|euros?|gbp|aed|sar|try|kwd|jod)\\b', '[€£₺]')
const PAID = /\b(?:purchased?|payment|paid|spent|charged|debited|deducted|used|transaction|approved|pos)\b/i
const REFERENCE = /\b(?:ref(?:erence)?|auth|approval|trace|rrn|txn|trx|(?:transaction|order|receipt|invoice)\s+(?:id|no|number|ref))\b[\s.:#]*(?:(?:id|no|number)\b[\s.:#]*)?[a-z]*\d+/gi
const ACCOUNT = /(?:\b(?:ending|ends)\s+(?:in\s+|with\s+)?|[*x•]{2,}[\s-]*)\d{2,6}\b/gi
const CLOCK = /(?:\bat\s+)?\b\d{1,2}:\d{2}(?::\d{2})?(?:\s*[ap]m\b)?/gi
const DAY = /(?:\bon\s+)?\b(?:(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})|(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2}))\b/i
const SHOP = /(?:\b(?:at|to|from)|@)\s+(?!(?:your|my|the\s+(?:card|account)|card|account)\b)(\p{L}.*?)(?=\s+(?:on|using|with|via|by|for|in|at|from|to|has|was|is|dated|today|and)\b|[,;:(\n]|\.(?:\s|$)|\s+-\s|\s*$)/giu

/** The day a message names, as 28/12/2026 or 2026-12-28. `null` when it names none, `undefined` when it can't be read or is still to come. */
function dayOf(text: string, today: string): string | null | undefined {
  const m = DAY.exec(text)
  if (!m) return null
  const [y, month, d] = (m[1] ? [m[1], m[2], m[3]] : [m[6].padStart(4, '20'), m[5], m[4]]).map(Number)
  const date = localDate(new Date(y, month - 1, d))
  return date === [y, String(month).padStart(2, '0'), String(d).padStart(2, '0')].join('-') && date <= today ? date : undefined
}

/** "CARREFOUR ERBIL" → "Carrefour Erbil"; "KFC" stays. */
const shopName = (said: string) => said.trim().split(/\s+/).map((w) => (/^\p{Lu}{4,}/u.test(w) && w === w.toUpperCase() ? w.charAt(0) + w.slice(1).toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1))).join(' ')

/**
 * The purchase in "Your card was charged 23,500 IQD at Carrefour. Available balance 410,250 IQD": the one amount beside the balance,
 * and the one shop. Null when there is any doubt, so a salary or a transfer never becomes spending.
 */
export function cardPurchase(message: string, today: string): CardPurchase | null {
  const text = westernDigits(message)
  if (NO_PURCHASE.test(text) || !PAID.test(text)) return null
  const date = dayOf(text, today)
  const rest = text.replace(new RegExp(`${BALANCE}[^\\n\\d]{0,20}?(?:${MONEY}|${NUM})`, 'giu'), '.').replace(REFERENCE, '').replace(ACCOUNT, '').replace(DAY, ' , ').replace(CLOCK, ' , ')
  const amounts = [...rest.matchAll(new RegExp(MONEY, 'gi'))].map((m) => m[0])
  const shops = [...new Set([...rest.matchAll(SHOP)].map((m) => shopName(m[1])))]
  const others = amounts.reduce((left, a) => left.replace(a, ''), shops.length ? rest.replace(SHOP, '') : rest)
  if (date === undefined || amounts.length !== 1 || shops.length !== 1 || /\d/.test(others)) return null
  const currency = currencyOf(amounts[0])!
  const num = new RegExp(NUM).exec(amounts[0])![0].replace(/(?<=,\d{3})\.000$/, '') // the fils may have three digits
  const amount = parseAmount(num, currency)
  if (amount === null || commaSlip(num, currency) !== null || amount < (currency === 'IQD' ? 250 : 0.01)) return null
  const payment: PaymentMethod | null = /\bqi\b/i.test(text) ? 'qi' : /\bfib\b/i.test(text) ? 'fib' : /\bzain\s?cash\b/i.test(text) ? 'zaincash' : /\b(?:card|visa|mastercard|pos)\b/i.test(text) ? 'card' : null
  return { shop: shops[0], amount, currency, date, payment }
}
