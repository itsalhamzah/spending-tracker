import { parseAmount } from '../domain/money'
import { guessCategory } from './categories'
import { isDay } from './speech'
import { isNameWord, isStop, numberAt, type Word } from './tokenize'
import { COUNTED, EDIBLE, MEAL, UNIT_WORDS, niceName } from './words'

/** "BMW X5", "size 3x" and "model x3" are names. */
const MODELS = /^(?:bmw|volvo|tesla|iphone|galaxy|xiaomi|poco|oppo|realme|xbox|model|series|type|size|level|version|mark|ddr|zoom|speed)$/
/** Stands for a count that can't be read: is the price in all, or for each? */
export const ALL_OR_EACH = '×?'

const isFood = (w: Word) => { const name = niceName([w.lw]).toLowerCase(); return MEAL.test(name) || EDIBLE.has(name) || /^(?:Groceries|Eating out)$/.test(guessCategory(name, new Map())) }
const countIn = (digits: string) => { const n = Number(digits); return n >= 1 && n < 250 ? n : null }

/** Reads "kebab x3 9000", "3x kebab 9000", "kebab 3x 9000" and "3 x kebab 9000" as "3 pcs". "2x3" and "30x40" are sizes, and "3 x 250" is a price for each. */
export function counts(ws: Word[]): Word[] {
  if (!ws.some((w) => /[x×]/.test(w.lw))) return ws
  const out: Word[] = []
  for (let i = 0; i < ws.length; i++) {
    const w = ws[i], before = out.at(-1)
    const isX = /^[x×]$/.test(w.lw), glued = /^(?:[x×](\d{1,3})|(\d{1,3})[x×])$/.exec(w.lw)
    const digits = (word: Word | undefined) => (/^\d{1,3}$/.test(word?.w ?? '') ? word!.w : '0')
    // The digits, whether the x comes first, and where the count ends.
    const [n, xFirst, next] = glued ? [countIn(glued[1] ?? glued[2]), !!glued[1], i + 1]
      : isX && isNameWord(before) && !isStop(before) && !isStop(ws[i + 2]) && numberAt(ws, i + 2) ? [countIn(digits(ws[i + 1])), true, i + 2]
      : isX && isNameWord(ws[i + 1]) && !isDay(ws, i + 1) ? [countIn(digits(before)), false, i + 1] : [null, false, i]
    const after = ws[next], nameAfter = !isStop(after) && isNameWord(after) && !isDay(ws, next)
    if (n === null || (before && MODELS.test(before.lw))) { out.push(w); continue }

    const named = !isStop(before) && isNameWord(before)
    const price = isStop(after) || !numberAt(ws, next) ? 0 : (numberAt(ws, next)!.value ?? parseAmount(after.w, 'IQD') ?? 0)
    const each = price >= 250 && price < 1000 && price / n < 250 // "bread x4 250": 250 may be what one costs
    if (xFirst && !named && !isStop(before)) { // "kebab 9000 x3"
      out.push(before!.lw === 'each' ? w : { ...w, w: ALL_OR_EACH, lw: ALL_OR_EACH })
      continue
    }
    if (xFirst && (named ? nameAfter && !isFood(before!) : !nameAfter || !isFood(after))) { out.push(w); continue } // "Yaris x3 wash", "x5 wash"
    if (isX && !xFirst) out.pop() // the number before "x kebab"
    const start = isX && !xFirst ? before!.start : w.start, end = ws[next - 1].end
    if (each) { out.push({ start, end, w: ALL_OR_EACH, lw: ALL_OR_EACH }); i = next - 1; continue }
    out.push({ start, end, w: String(n), lw: String(n) })
    if (isStop(after) || !(Object.hasOwn(UNIT_WORDS, after.lw) || COUNTED.has(after.lw))) out.push({ start: end, end, w: 'pcs', lw: 'pcs' })
    i = next - 1
  }
  return out
}
