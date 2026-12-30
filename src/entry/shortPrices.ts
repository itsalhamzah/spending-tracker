import type { DraftItem, ParsedDraft } from '../domain/types'
import { tooSmall } from '../domain/validate'
import { westernDigits } from '../domain/money'
import type { LastPrice } from '../insights/habits'

/** Nobody pays 500 dinars for these: "rent 500" is 500,000. */
const EXPENSIVE = /^(?:(?:house|apartment|flat|car|shop|office) rent|rent|tuition|(?:school|university|college|course|tuition) fees?|laptop|macbook|computer|(?:mobile |smart ?)?phone|iphone(?: \d+)?(?: pro)?(?: max)?|ipad|tablet|tv|television|playstation(?: \d)?|ps ?5|xbox|fridge|refrigerator|freezer|washing machine|dishwasher|oven|air conditioner|sofa|couch|mattress|furniture|carpet|flight|visa|hotel|car|motorcycle|shoes?|boots|jacket|coat|suit|chair|table|bed)$/i

/**
 * The lines of a draft whose price is typed in thousands, by index: "taxi 7", "5 shirts 50 each", "rent 500", and "electricity 300" when
 * it was 90,000 the last time. `stays` has the ones that are as typed all the same, because he paid just that the last time or they add
 * up to a printed total. `text` is what he typed, `read` is the draft as it was read and `typed` the same one completed.
 */
export function shortPrices(text: string, read: ParsedDraft, typed: ParsedDraft, lastOf: (i: DraftItem) => LastPrice | undefined): { short: Set<number>; stays: Set<number> } {
  const short = new Set<number>(), stays = new Set<number>()
  if (typed.currency === 'USD') return { short, stays }
  // "Shoes 0.5" is 500 already.
  const isWritten = (price: number) => new RegExp(`(?<![\\d.,٫])${price}(?![\\d.,٫]*\\d|k)`, 'i').test(westernDigits(text))
  typed.items.forEach((i, n) => {
    const { line_total, unit_price } = read.items[n]
    const price = line_total ?? unit_price
    if (price === null || i.unit_price === null) return
    const last = lastOf(i)
    const before = last && last.unit === i.unit && last.currency === typed.currency ? last.unit_price : null
    // Not "0.2 kg cheese at 1000 each", which only comes to little, and not "30 eggs at 200 each".
    const small = tooSmall(price, typed.currency) && (tooSmall(i.line_total, typed.currency) || price < 100)
    const cheap = price > 0 && price < 1000 && isWritten(price) && (EXPENSIVE.test(i.item) || (before !== null && before >= 100 * i.unit_price))
    if (!small && !cheap) return
    short.add(n)
    if (before === i.unit_price) stays.add(n)
  })
  const total = typed.receipt_total
  if (total !== null && (!tooSmall(total, typed.currency) || stays.size > 0)) short.forEach((n) => stays.add(n))
  return { short, stays }
}
