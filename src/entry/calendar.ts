import { addMonths, localDate } from '../domain/dates'
import { parseAmount, westernDigits } from '../domain/money'
import { guessCategory } from './categories'
import { isCurrency, isNameWord, isStop, numberAt, phraseAt, type Word } from './tokenize'
import { MEAL, MEASURES, NOISE, OPENERS, UNIT_WORDS } from './words'

/*
 * Days said by their date: "25/12", "28 Dec", "December 25th", "the 25th". The day comes before the month, as in Iraq. A number that can
 * be something else ("eggs 6/12 5000", "1/2 chicken") is left alone, and one that is a day but not clearly which ("taxi 7 dec rent 300")
 * is given back without a date, so that it is asked about.
 */

export interface Dated { date: string | null; next: number }

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const MONTH = /^(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)$/
export const monthOf = (w: string | undefined): number | null => (w && MONTH.test(w) ? MONTHS.indexOf(w.slice(0, 3)) + 1 : null)
const dayOf = (w: Word | undefined) => {
  const m = /^(\d{1,2})(st|nd|rd|th)?$/i.exec(westernDigits(w?.w ?? ''))
  return m && Number(m[1]) > 0 ? { n: Number(m[1]), suffix: !!m[2] } : null
}

const pad = (n: number) => String(n).padStart(2, '0')
/** The day if there is one like that and it has come already, or null. */
function exactly(y: number, m: number, d: number, today: string): string | null {
  const said = `${y}-${pad(m)}-${pad(d)}`
  return localDate(new Date(y, m - 1, d)) === said && said <= today ? said : null
}
/** The last time it was this day of this month: in January "28 Dec" is last year's. */
const lastTime = (m: number, d: number, today: string) => {
  const year = Number(today.slice(0, 4))
  return exactly(year, m, d, today) ?? exactly(year - 1, m, d, today)
}
/** The last month that had this day. */
function lastOf(d: number, today: string): string | null {
  for (let back = 0; back < 3; back++) {
    const [y, m] = addMonths(today.slice(0, 7), -back).split('-').map(Number)
    const found = exactly(y, m, d, today)
    if (found) return found
  }
  return null
}

/** Until when, or what for, and not when it was bought. */
const NOT_WHEN = /^(?:until|till|by|before|after|from|since|for|to|at|due|of)$/
/** "The 2nd floor", "a 25th anniversary cake". */
const COUNTED_ONES = /^(?:floor|street|st|road|avenue|ave|anniversary|birthday|century|edition|grade|class|hand|aid|place|party|row|round|time|gen|generation|year|month|week|item|one|piece|degree|ring)$/
/** What nobody buys a part of, or several to choose from: "1/2 taxi" is about the 1st of February. */
const isWhole = (w: Word) => MEAL.test(w.lw) || /^(?:Transport|Bills|Health)$/.test(guessCategory(w.lw, new Map()))

/** Where the words of a date stand: `on` before it, `starts` its part of the text, `after` it. */
interface Place { ws: Word[]; from: number; on: boolean; the: boolean; starts: boolean; before: Word | undefined; today: string }

const isPriceEnd = (w: Word | undefined) => !!w && (isCurrency(w) || /^(?:k|thousand|alf|each)$/.test(w.lw) || (/^\d/.test(westernDigits(w.w)) && (parseAmount(w.w, 'IQD') ?? 0) >= 250))
const isPlainNumber = (w: Word | undefined) => /^\d/.test(westernDigits(w?.w ?? ''))
const namesNext = (ws: Word[], next: number) => !isStop(ws[next]) && isNameWord(ws[next])
/** Whether the same part of the text has another number. */
function otherNumber({ ws, from }: Place, next: number): boolean {
  for (let i = from - 1; i >= 0 && !isStop(ws[i]); i--) if (numberAt(ws, i)) return true
  for (let i = next; !isStop(ws[i]); i++) if (numberAt(ws, i)) return true
  return false
}

/** "25/12", "25-12", "25.12", "25/12/2025" and "2025-12-25" at `i`. */
function inNumbers(p: Place, i: number): Dated | null {
  const { ws, from, on, starts, before, today } = p
  const s = westernDigits(ws[i].w), next = i + 1, after = ws[next]
  const iso = /^(20\d\d)([-/.])(\d{1,2})\2(\d{1,2})$/.exec(s)
  if (iso) return { date: exactly(Number(iso[1]), Number(iso[3]), Number(iso[4]), today), next }
  const m = /^(\d{1,2})([-–—/.])(\d{1,2})(?:\2(20\d\d|\d\d))?$/.exec(s)
  if (!m) return null
  const mark = m[2], [a, b] = [Number(m[1]), Number(m[3])]
  const dayFirst = a >= 1 && a <= 31 && b >= 1 && b <= 12
  const swapped = mark === '/' && b > 12 && b <= 31 && a >= 1 && a <= 12 // "12/25" can only be this
  const [day, month] = swapped ? [b, a] : [a, b]
  if (m[4]) {
    const year = m[4].length === 2 ? 2000 + Number(m[4]) : Number(m[4])
    return { date: (dayFirst || swapped) && year > Number(today.slice(0, 4)) - 10 ? exactly(year, month, day, today) : null, next }
  }
  if (!dayFirst && !swapped) return null
  if (!isStop(after) && (Object.hasOwn(UNIT_WORDS, after.lw) || MEASURES.has(after.lw) || isCurrency(after))) return null
  const padded = /^0|[-/.]0/.test(s) // nobody writes "04/07" for a part
  if ((before && isCurrency(before)) || (!on && !padded && mark === '/' && a === 24 && b === 7 && !(starts && isStop(after)))) return null
  const said = { date: lastTime(month, day, today), next }
  const name = namesNext(ws, next), priced = isPriceEnd(before)
  // "1/2 chicken", "5/6 eggs" and "5-6 eggs" say how much or how many.
  const maybe = !padded && a < b && (mark === '/' ? b <= 8 || (b === a + 1 && b <= 10) : b - a <= 3)
  if (before && NOT_WHEN.test(before.lw)) return mark !== '.' && (!maybe || mark !== '/') ? { date: null, next } : null

  if (mark === '.') { // mostly a price or a weight
    if (m[3].length < 2) return null
    const plain = m[1].length === 2
    if (on) return !name || starts || plain ? said : null
    if (!starts) return isStop(after) && plain && priced ? said : null
    if (after?.w === '.' && after.start === ws[i].end && !isStop(ws[next + 1])) return { ...said, next: next + 1 } // "25.12. taxi"
    if (isStop(after)) return plain && after && !ws.slice(0, from).some(isStop) ? said : null // "25.12, taxi 5000"
    if (/^(?:for|on|at)$/.test(after.lw) || !otherNumber(p, next)) return null
    return plain || (name && isWhole(after)) ? said : name ? { date: null, next } : null
  }
  if (on) return name && !starts && maybe ? null : said
  if (starts) return !maybe || !name || isWhole(after) ? said : mark === '/' || /s$/.test(after.lw) ? null : { date: null, next } // "5-6 eggs", but "5-6 cheese"?
  if (isStop(after)) return !maybe || (mark === '/' && b > 4 && priced) ? said : null
  if ((a > 12 || padded) && (priced || !name)) return said
  return mark !== '/' ? { date: null, next } : null // "tomato 12-9 5000"
}

/** "25 Dec", "25th of December 2025", "Dec 25", "25dec" at `i`. */
function withMonth(p: Place, i: number): Dated | null {
  const { ws, on, the, starts, before, today } = p
  const glued = /^(\d{1,2})(?:st|nd|rd|th)?[-/.]?([a-z]{3,9})(?:[-/.]?(20\d\d))?$/.exec(westernDigits(ws[i].lw)), turned = /^([a-z]{3,9})[-/.]?(\d{1,2})(?:st|nd|rd|th)?$/.exec(westernDigits(ws[i].lw))
  let day = dayOf(ws[i]), month: number | null = null, next = i + 1, dayFirst = true
  let year = glued?.[3] ? Number(glued[3]) : null
  if (glued && monthOf(glued[2])) { day = { n: Number(glued[1]), suffix: true }; month = monthOf(glued[2]) }
  else if (turned && monthOf(turned[1])) { day = { n: Number(turned[2]), suffix: true }; month = monthOf(turned[1]) }
  else if (day) {
    if (ws[next]?.lw === 'of') next++
    month = monthOf(ws[next++]?.lw)
  } else if ((month = monthOf(ws[i].lw))) {
    dayFirst = false
    if (ws[next]?.w === '.' && ws[next].start === ws[i].end) next++ // "Dec. 25"
    if (ws[next]?.lw === 'the') next++
    day = dayOf(ws[next++])
  }
  if (!day || !month) return null
  const comma = ws[next]?.w === ',' ? 1 : 0, y = /^20\d\d$/.exec(ws[next + comma]?.w ?? '') // 2,000 and 2,250 can be prices
  if (year === null && y && Number(y[0]) % 250 !== 0 && Math.abs(Number(y[0]) - Number(today.slice(0, 4))) < 10) { year = Number(y[0]); next += comma + 1 }

  const unclear = { date: null, next }
  if (before && NOT_WHEN.test(before.lw)) return unclear
  const name = namesNext(ws, next)
  if (!on && !the && !day.suffix && year === null) {
    if (!starts && dayFirst && dayOf(ws[next]) && !isPriceEnd(before)) return unclear // "eggs 10 pcs 19 jul 18"
    if (!starts && isNameWord(before)) {
      if (dayFirst && isStop(ws[next]) && !otherNumber(p, next)) return null // "taxi 28 dec": the price is still to come
      // "Taxi 7 dec rent 300", "taxi 25 dec 5", "internet dec 25": the day, or the price of what stands before it?
      if (name || (!dayFirst && !otherNumber(p, next))) return unclear
    }
    if (starts && dayFirst && dayOf(ws[next])?.n === Number(today.slice(2, 4)) && namesNext(ws, next + 1)) return unclear // "25 dec 26 eggs": the year?
  }
  return { date: year === null ? lastTime(month, day.n, today) : exactly(year, month, day.n, today), next }
}

/** "The 25th", "on the 25", "25th" at `i`, without a month. */
function dayAlone(p: Place, i: number): Dated | null {
  const { ws, on, the, starts, before, today } = p
  const day = dayOf(ws[i])
  if (!day) return null
  let next = i + 1
  const after = ws[next], unclear = { date: null, next }, said = { date: lastOf(day.n, today), next }
  if (!isStop(after) && (COUNTED_ONES.test(after.lw) || Object.hasOwn(UNIT_WORDS, after.lw) || MEASURES.has(after.lw) || isCurrency(after))) return null
  const name = namesNext(ws, next)
  if (!day.suffix) {
    // "On the 25 taxi 5000", "taxi 5000 on the 25", but not "5000 on the 2 shirts"
    if (starts && on !== the && name && isWhole(after)) return unclear // "on 25 taxi 5000"
    if (!the || !(on || isPriceEnd(before))) return null
    if (isStop(after)) return said
    if (!on || !starts) return null
    return !name || day.n > 12 || isWhole(after) ? said : unclear
  }
  const month = phraseAt(ws, next, 'of last|this|the|next month')
  if (month) {
    next = month
    const which = ws[month - 2].lw, [y, m] = addMonths(today.slice(0, 7), which === 'last' ? -1 : 0).split('-').map(Number)
    return { date: which === 'next' ? null : exactly(y, m, day.n, today), next }
  }
  if (before && NOT_WHEN.test(before.lw)) return unclear
  if (on) return name && !starts && isPriceEnd(before) ? null : said
  if (!name) return said
  // "The 25th taxi 5000", but "the 2nd coffee" is one more coffee.
  if (starts) return day.n > 12 || (day.n > 5 && (the || isWhole(after))) ? said : unclear
  return isPriceEnd(before) && day.n > 12 ? said : null
}

/** A date at `i`, with "on" and "the" before it. `from` is where the words about the day begin, when more stands before it ("Friday 25/12"). */
export function dateAt(ws: Word[], i: number, today: string, from = i): Dated | null {
  if (/^dated?$/.test(ws[i].lw) && opens(ws, i)) { // "Date: 25/12/2026"
    const at = ws[i + 1]?.w === ':' ? i + 2 : i + 1
    return isPlainNumber(ws[at]) ? dateAt(ws, at, today, i) : null
  }
  let at = i
  const on = ws[at].lw === 'on'
  if (on) at++
  const the = ws[at]?.lw === 'the'
  if (the) at++
  if (!ws[at] || !(isPlainNumber(ws[at]) || monthOf(/^[a-z]+/.exec(ws[at].lw)?.[0]))) return null
  const place: Place = { ws, from, on, the, starts: opens(ws, from), before: ws[from - 1], today }
  return inNumbers(place, at) ?? withMonth(place, at) ?? dayAlone(place, at)
}

/** Whether nothing stands before `i` in its part of the text, but words that say nothing. */
function opens(ws: Word[], i: number): boolean {
  let k = i - 1
  while (k >= 0 && (NOISE.has(ws[k].lw) || OPENERS.has(ws[k].lw))) k--
  return isStop(ws[k])
}

/** How many days `date` is from today: -1 is yesterday. */
export function daysFrom(today: string, date: string): number {
  const at = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d) }
  return Math.round((at(date) - at(today)) / 86_400_000)
}
