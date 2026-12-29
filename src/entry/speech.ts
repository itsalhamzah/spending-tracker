import { parseAmount } from '../domain/money'
import { isStop, numberAt, type Word } from './tokenize'
import { DINAR_WORDS, DOLLAR_WORDS, SMALL_NUMBERS, UNIT_WORDS } from './words'

/*
 * Repairs what dictation does to a sentence, word by word, before it is read: fractions, spoken punctuation, small numbers heard
 * as other words, "dinner" for "dinar", two numbers run together, clock times, and corrections ("5000 no 6000").
 */

const own = <T>(map: Record<string, T>, key: string | undefined): T | undefined => (key !== undefined && Object.hasOwn(map, key) ? map[key] : undefined)
const SMALLEST_NOTE = 250
const says = (w: Word | undefined, words: string) => !!w && words.split('|').includes(w.lw)
const as = (w: Word, text: string): Word => ({ ...w, w: text, lw: text.toLowerCase() })
/** Marks a place that can't be read, so the piece is reported and never saved. */
const unreadable = (w: Word) => as(w, 'sorry')

const FRACTIONS: Record<string, number> = { '½': 0.5, '¼': 0.25, '¾': 0.75, '1/2': 0.5, '1/4': 0.25, '3/4': 0.75 }
/** "½", "1/2", "2 1/2", "2½" and "2 and 1/2" as 0.5 and 2.5. */
function fractions(ws: Word[]): Word[] {
  const out: Word[] = []
  for (let i = 0; i < ws.length; i++) {
    const glued = /^(\d+)([½¼¾])$/.exec(ws[i].w)
    const part = glued ? Number(glued[1]) + FRACTIONS[glued[2]] : own(FRACTIONS, ws[i].w)
    if (part === undefined) { out.push(ws[i]); continue }
    const and = says(out.at(-1), 'and') && /^\d{1,3}$/.test(out.at(-2)?.w ?? '')
    const whole = and ? out.at(-2) : out.at(-1)
    if (!glued && whole && /^\d{1,3}$/.test(whole.w)) {
      out.length -= and ? 2 : 1
      out.push({ ...as(ws[i], String(Number(whole.w) + part)), start: whole.start })
    } else out.push(as(ws[i], String(part)))
    let j = i + 1 // "1/2 of a kilo"
    if (says(ws[j], 'of')) j++
    if (says(ws[j], 'a|an')) j++
    if (own(UNIT_WORDS, ws[j]?.lw)) i = j - 1
  }
  return out
}

const isNumber = (ws: Word[], i: number) => i >= 0 && i < ws.length && !isStop(ws[i]) && numberAt(ws, i) !== null
const afterNumber = (ws: Word[], i: number) => /\d/.test(ws[i - 1]?.w ?? '') || says(ws[i - 1], 'thousand|hundred|k|million|dinar|dinars|iqd|dollar|dollars') || own(SMALL_NUMBERS, ws[i - 1]?.lw) !== undefined

/** "comma", "new line", "period" typed as words. The last two only after a number, because they can be names. */
function punctuation(ws: Word[]): Word[] {
  const out: Word[] = []
  for (let i = 0; i < ws.length; i++) {
    const w = ws[i], next = ws[i + 1]
    if (says(w, 'comma')) out.push(as(w, ','))
    else if (says(w, 'newline')) out.push(as(w, '\n'))
    else if (says(w, 'new|next') && says(next, 'line|paragraph')) { out.push({ ...as(w, '\n'), end: next.end }); i++ }
    else if (says(w, 'full') && says(next, 'stop') && i > 0) { out.push({ ...as(w, '.'), end: next.end }); i++ }
    else if (says(w, 'period|dot') && afterNumber(ws, i)) out.push(as(w, '.'))
    else if (says(w, 'colon') && isNumber(ws, i + 1)) continue
    else out.push(w)
  }
  return out
}

const HEARD_AS: Record<string, string> = { for: 'four', fore: 'four', to: 'two', too: 'two', ate: 'eight', won: 'one', tree: 'three', free: 'three', sex: 'six', sick: 'six', fife: 'five', tin: 'ten' }
/** "taxi for thousand" is 4000, "to kilos" is 2 kilos. */
function homophones(ws: Word[]): Word[] {
  return ws.map((w, i) => {
    const next = ws[i + 1]
    if (says(w, 'hundreds')) return as(w, 'hundred')
    if (says(next, 'thousand|thousands|hundred|hundreds') && own(HEARD_AS, w.lw) && !afterNumber(ws, i)) return as(w, HEARD_AS[w.lw])
    if (says(w, 'to|too|won') && next && own(UNIT_WORDS, next.lw) && (i === 0 || isStop(ws[i - 1]))) return as(w, HEARD_AS[w.lw])
    return w
  })
}

/** "5000 dinner" is 5000 dinars when something was already named and no price of its own follows. */
function dinars(ws: Word[]): Word[] {
  return ws.map((w, i) => {
    if (!afterNumber(ws, i)) return w
    if (says(w, 'denar|denars|deenar|deenars|dinner\'s|dinero')) return as(w, 'dinars')
    const next = ws[i + 1]
    const priced = next && !isStop(next) && (isNumber(ws, i + 1) || says(next, 'for|at|was|is|cost|with|from|in|and|costs'))
    const said = says(next, 'on|for') // "5000 dinner on taxi"
    if (says(w, 'dinner|dinners') && (said || (i >= 2 && !isNumber(ws, 0) && !priced))) return as(w, 'dinars')
    return w
  })
}

/** "taxi five thousand three coffees" written as "taxi 5003 coffees": no dinar price ends in 3, so it is 5000 and 3 coffees. */
function mergedNumbers(ws: Word[]): Word[] {
  if (ws.some((w) => DOLLAR_WORDS.has(w.lw))) return ws
  return ws.flatMap((w, i) => {
    const n = /^\d[\d,]*$/.test(w.w) ? Number(w.w.replaceAll(',', '')) : 0
    const count = n % 50
    const next = ws[i + 1]
    if (n < SMALLEST_NOTE || count === 0 || count > 20) return [w]
    const named = i > 0 && !isStop(ws[i - 1]) && !isNumber(ws, i - 1)
    const follows = next && !isStop(next) && !isNumber(ws, i + 1) && !DINAR_WORDS.has(next.lw) && !says(next, 'for|on|at|from|in|and|each')
    const later = ws.slice(i + 2).some((x) => /^\d[\d,]*$/.test(x.w) && Number(x.w.replaceAll(',', '')) >= SMALLEST_NOTE)
    if (own(UNIT_WORDS, next?.lw) && !named) return [w] // "525 grams of cheese"
    return named && follows && later && (n - count) % SMALLEST_NOTE === 0 ? [as(w, String(n - count)), as(w, String(count))] : [w]
  })
}

const PART_OF_DAY = 'morning|afternoon|evening|night'
/** Leaves out "at 3 PM", "at 8:30", "at 2 o'clock" and "at 9 in the morning". */
function clockTimes(ws: Word[]): Word[] {
  const out: Word[] = []
  for (let i = 0; i < ws.length; i++) {
    let j = says(ws[i], 'at|around|about|by') ? i + 1 : i
    const led = j > i
    const w = ws[j]
    const hour = /^(?:1[0-2]|0?[1-9])(:[0-5]\d)?(am|pm)?$/i.exec(w?.w ?? '') ?? (own(SMALL_NUMBERS, w?.lw) ?? 99) <= 12
    if (w && hour) {
      const [, minutes, half] = Array.isArray(hour) ? hour : []
      j++
      const marked = !!half || says(ws[j], "am|pm|a.m|p.m|o'clock")
      if (!half && marked) j++
      const inThe = says(ws[j], 'in') && says(ws[j + 1], 'the') && says(ws[j + 2], PART_OF_DAY)
      if (marked || (led && (minutes || inThe))) { i = j - 1; continue }
    }
    out.push(ws[i])
  }
  return out
}

/** A price at `i`, with its currency: what it is worth and where it ends. */
function priceAt(ws: Word[], i: number): { value: number; next: number } | null {
  if (!ws[i] || isStop(ws[i])) return null
  const n = numberAt(ws, i)
  const value = n && (n.value ?? parseAmount(n.raw, 'IQD'))
  if (!n || value == null) return null
  const next = DINAR_WORDS.has(ws[n.next]?.lw) || DOLLAR_WORDS.has(ws[n.next]?.lw) ? n.next + 1 : n.next
  return value >= SMALLEST_NOTE || next > n.next ? { value, next } : null
}

const CUES = [['change', 'it|that', 'to'], ['i', 'mean|meant'], ['scratch', 'that|it'], ['make', 'that|it'], ['oh', 'no|sorry|wait'], ['no|nope|sorry|oops|wait|actually|rather|correction']]
/** Where the words that take something back end ("no wait, sorry"), or `i` when there are none. */
function cuesEnd(ws: Word[], i: number): number {
  let j = i
  for (;;) {
    let k = j
    while (ws[k] && (says(ws[k], ',|.|um|uh') || ws[k].w === '…')) k++
    const cue = CUES.find((c) => c.every((word, n) => says(ws[k + n], word)))
    if (!cue) return j
    j = k + cue.length
  }
}

/** "taxi 5000 no 6000" is 6000, and "milk 1000 no milk 1250" is 1250. A correction that isn't as clear as that is reported. */
function corrections(ws: Word[]): Word[] {
  for (let i = 0; i < ws.length; i++) {
    const first = priceAt(ws, i)
    if (!first) continue
    if (says(ws[first.next], 'not')) { // "15,000 not 50,000"
      const wrong = priceAt(ws, first.next + 1)
      if (wrong && (isStop(ws[wrong.next]))) return corrections([...ws.slice(0, first.next), ...ws.slice(wrong.next)])
    }
    const cue = cuesEnd(ws, first.next)
    if (cue === first.next) { i = first.next - 1; continue }
    let j = cue
    while (ws[j] && says(ws[j], ',|.|um|uh')) j++
    if (says(ws[j], 'it') && says(ws[j + 1], 'was|is')) j += 2
    else if (says(ws[j], "it's|that's")) j++
    const second = priceAt(ws, j)
    if (second && (isStop(ws[second.next]) || says(ws[second.next], 'for|on|at|from|and') || i === 0 || !named(ws, i))) return corrections([...ws.slice(0, i), ...ws.slice(j)])
    for (let k = Math.min(4, i); k > 0; k--) { // the same name again, with its new price
      if (ws.slice(i - k, i).every((w, n) => !isStop(w) && w.lw === ws[j + n]?.lw) && priceAt(ws, j + k)) return corrections([...ws.slice(0, i), ...ws.slice(j + k)])
    }
    const only = ws.slice(first.next, cue).map((w) => w.lw).join(' ')
    if (only === 'actually') { i = first.next - 1; continue } // "bread 500 actually milk 1000"
    return [...ws.slice(0, first.next), unreadable(ws[cue - 1]), ...ws.slice(cue)]
  }
  return ws
}
/** Whether something is named right before the price at `i` ("bread 500"), and not a verb's amount ("I paid 500"). */
const named = (ws: Word[], i: number) => i > 0 && !isStop(ws[i - 1]) && !says(ws[i - 1], 'spent|paid|gave|spend|pay')

export function repair(ws: Word[]): Word[] {
  return [fractions, punctuation, homophones, dinars, mergedNumbers, clockTimes, corrections].reduce((words, step) => step(words), ws)
}

/**
 * The text without the commas that stand beside a number, for when dictation put them at pauses ("Bread 500 milk, 1000 taxi, 5000").
 * A comma between two names stays: "bread, milk 1000" may be two things.
 */
export function withoutPauses(text: string): string {
  const digitOrWord = '(?:\\d[\\d,.]*|a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\\w+teen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|kilos?|kg|liters?)'
  return text
    .replace(new RegExp(`(\\b${digitOrWord})\\s*,(?=\\s)`, 'gi'), '$1')
    .replace(new RegExp(`,(?=\\s+${digitOrWord}\\b)`, 'gi'), '')
}
