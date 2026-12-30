import { monthOf } from './calendar'
import { guessCategory } from './categories'
import { isDay } from './speech'
import { isNameWord, isStop, numberAt, type Word } from './tokenize'
import { COMMON, EDIBLE, MEAL, PLACES, niceName } from './words'

/*
 * Who came along ("dinner 45000 with Ali and Sara") is no part of what was bought: with it in the name, the prices of Dinner would be
 * spread over many names. Something bought with it stays ("burger with fries"), and so does a word that can be either.
 */

const KIN = new RegExp('^(?:family|friends?|brothers?|sisters?|mom|mum|mother|dad|father|parents|wife|husband|kids?|child|children|sons?|daughters?|cousins?|uncles?|aunts?|nephews?|nieces?|colleagues?|co-?workers?|classmates?'
  + '|roommates?|neighbou?rs?|boss|team|guys|girls|boys|people|everyone|everybody|someone|group|girlfriend|boyfriend|fianc[eé]e?|grandma|grandpa|grandmother|grandfather|relatives?|guests?)$')
const BEFORE_KIN = new Set('my our the some a an his her their all of'.split(' '))
/** "Kids meal", "family size": not the kids or the family. */
const COMPOUND = /^(?:meals?|menu|pack|packs|size|box|boxes|food|platter|bucket|offer|combo|tickets?|toys?|clothes|discount)$/
/** Common first names, so that one in small letters is known too. None that is also something to eat or to buy. */
const FIRST_NAMES = new Set(('ali ahmed ahmad mohammed muhammad mohamed mohammad mahmood mahmoud mustafa hassan hasan hussein husain omar osman othman yousif yusuf youssef ibrahim ismail khalid karim kareem salim samir sami saad saeed '
  + 'abbas abdullah abdulla abdulrahman anas ameer amir ayad azad bilal dara dlshad haider hayder hawre hemin hiwa karwan kawa laith mariwan marwan murtadha nawzad rebin rebwar sarkawt shwan soran tariq taha twana zaid ziad zana zanyar '
  + 'sara sarah fatima fatma zainab zaynab maryam mariam aya huda hala dina dalia lina layla leila rania reem rana shilan tara lana narin nermin nazdar nigar rezan rawan sozan '
  + 'john david sam tom mike adam alex anna emma jack james maria michael peter daniel george lisa laura kate').split(' '))
/** What people do together: after it, a capital letter is enough ("dinner with Zorblan"). */
const TOGETHER = /^(?:cinema|movie|theater|theatre|concert|taxi|trip|picnic|party|food|drink|restaurant|cafe|café|coffee|tea|game|football|bowling|gym|swimming|shisha|hookah|barbecue|bbq)$/
const BRANDS = /^(?:fanta|sprite|mirinda|miranda|coca|coke|redbull|red|nescafe|lipton|nutella|heinz|baileys|ayran|zain|cash|card|visa|mastercard|master|credit|debit|fib|qi)$/
/** The amount may not be all his, or no purchase at all. */
const SHARED = /^(?:split|shared?|sharing|half|divided|debt|loan|bet|deal|exchanged?|change)$/

const bare = (w: Word) => w.lw.replace(/'s$/, '')
const singular = (word: string) => niceName([word]).toLowerCase()
const isGoods = (w: Word) => [w.lw, singular(w.lw)].some((name) => guessCategory(name, new Map()) !== 'Other' || EDIBLE.has(name) || COMMON.has(name))
const isTogether = (w: Word) => MEAL.test(w.lw) || TOGETHER.test(singular(w.lw))

/** The words without "with Ali and Sara", and those parts as they stand in the text. */
export function withoutCompany(ws: Word[]): { ws: Word[]; company: { start: number; end: number }[] } {
  const company: { start: number; end: number }[] = []
  let left = ws
  for (let i = ws.length - 1; i >= 0; i--) {
    const next = ws[i].lw === 'with' ? companyEnd(ws, i) : null
    if (next === null) continue
    company.unshift({ start: ws[i].start, end: ws[next - 1].end })
    left = [...left.slice(0, i), ...left.slice(next)]
  }
  return { ws: left, company }
}

/** Where the people named after "with" at `i` end, or null when they aren't clearly people. */
function companyEnd(ws: Word[], i: number): number | null {
  const opens = isStop(ws[i - 1])
  if (ws[i].w === 'With' && !opens) return null // "Burger With Fries" is a name
  let from = i
  while (!isStop(ws[from - 1]) && i - from < 40) from-- // enough to know what was bought, and pasted text stays quick
  const before = ws.slice(from, i)
  if (before.some((w) => SHARED.test(w.lw))) return null
  const together = ws[i].w === 'with' && before.some(isTogether)
  /** Whether the price has been said, so that a name after the people starts something else: "dinner 45000 with Ali taxi 5000". */
  const priced = before.some((w, n) => { const read = numberAt(ws, from + n); return w.lw === 'each' || (!!read && (read.next === i || /\d{3}|k$/.test(ws[from + n].w) || (read.value ?? 0) >= 250)) })
  const known = (w: Word | undefined) => !!w && FIRST_NAMES.has(bare(w))
  const capital = (at: number) => { const w = ws[at] as Word | undefined; return isNameWord(w) && /^\p{Lu}/u.test(w.w) && monthOf(w.lw) === null && !isDay(ws, at) && !isGoods(w) && !BRANDS.test(bare(w)) && !PLACES.some((p) => p.split(' ')[0] === w.lw) }

  /** One of them at `j`: "Ali", "my friend Ali", "3 friends", "Ali's family". `sure`: a capital letter alone isn't enough. */
  const someone = (j: number, sure: boolean): number | null => {
    const kinAt = (k: number) => {
      while (k < j + 4 && ws[k] && (BEFORE_KIN.has(ws[k].lw) || /^\d{1,2}$/.test(ws[k].w) || (numberAt(ws, k)?.value ?? 99) < 20)) k++
      return ws[k] && !isStop(ws[k]) && KIN.test(ws[k].lw) ? k : null
    }
    const kin = kinAt(j)
    let end: number
    if (kin !== null) {
      end = kin + 1
      if (ws[end]?.lw === 'of' && /^(?:mine|ours)$/.test(ws[end + 1]?.lw)) end += 2
      if (known(ws[end]) || capital(end)) end++
    } else if (/^(?:him|her|them)$/.test(ws[j]?.lw)) end = j + 1
    else if (known(ws[j]) || (!sure && together && capital(j))) {
      end = j + 1
      if (/'s$/.test(ws[j].lw)) {
        if (!KIN.test(ws[end]?.lw ?? '')) return null
        end++
      } else if (capital(end)) end++ // "Ali Hassan"
    } else return null
    if (isStop(ws[end]) || !isNameWord(ws[end]) || isDay(ws, end)) return end
    return priced && !COMPOUND.test(ws[end].lw) ? end : null
  }

  let end = someone(i + 1, false)
  if (end === null) return null
  for (;;) {
    const comma = ws[end]?.w === ',' || ws[end]?.w === '،'
    if (!comma && ws[end]?.lw !== 'and' && ws[end]?.lw !== '&') return end
    const at: number = ws[end + 1]?.lw === 'and' ? end + 2 : end + 1
    const next: number | null = someone(at, comma)
    // "dinner 45000 with Ali and Zorblan 20000": something else he bought
    if (next === null || (priced && ws[next] && !isStop(ws[next]) && numberAt(ws, next) && !(known(ws[next - 1]) && !comma))) return end
    end = next
  }
}
