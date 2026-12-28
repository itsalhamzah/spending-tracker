import type { Unit } from '../domain/types'

/** Spoken numbers below 20, and the tens. */
export const SMALL_NUMBERS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
}
export const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 }

export const DOLLAR_WORDS = new Set(['$', 'dollar', 'dollars', 'buck', 'bucks', 'usd'])
export const DINAR_WORDS = new Set(['dinar', 'dinars', 'iqd'])

/** Small words left out of item names. */
export const FILLERS = new Set(['of', 'for', 'a', 'an', 'the', 'my', 'our', 'some'])
/** Words that carry nothing in a spoken sentence, wherever they stand. */
export const NOISE = new Set(['um', 'umm', 'uh', 'uhh', 'uhm', 'erm', 'hmm', 'like', 'just', 'also', 'basically', 'actually', 'there', 'altogether', 'afterwards'])
/** Words that only open a sentence ("so I went ..."). */
export const OPENERS = new Set(['so', 'ok', 'okay', 'well', 'yeah', 'yes', 'and', 'but'])
/** Words that only soften the amount after them ("about 5000"). */
export const ROUGHLY = new Set(['about', 'around', 'approximately', 'roughly', 'almost', 'nearly', 'only', 'maybe'])
/** What a sentence calls something it has already named ("paid 5000 for it"). */
export const BACK_REFERENCES = new Set(['it', 'them', 'that', 'this', 'those', 'these', 'everything', 'me', 'us', 'myself'])

export const SPEAKER = new Set(['i', "i've", "i'd", 'ive', 'we', "we've", "we'd"])
export const THING = new Set(['it', 'that', 'this', 'which', 'they', "it's", "that's"])
/** Words that may stand between the speaker and the verb ("I have just paid", "I had to pay"). */
export const HELPERS = new Set(['have', 'had', 'did', 'already', 'to'])

export type VerbKind = 'spend' | 'buy' | 'go'
/** Verbs that read as one on their own ("spent 5000 on taxi"). */
export const PAST_VERBS: Record<string, VerbKind> = {
  spent: 'spend', paid: 'spend', gave: 'spend',
  bought: 'buy', got: 'buy', had: 'buy', ate: 'buy', ordered: 'buy', purchased: 'buy', took: 'buy', grabbed: 'buy', drank: 'buy',
  went: 'go', visited: 'go',
}
/** Verbs that may also be part of a name ("Go Pro"), so they count only after "I" or "we". */
export const BASE_VERBS: Record<string, VerbKind> = {
  spend: 'spend', pay: 'spend', buy: 'buy', get: 'buy', have: 'buy', eat: 'buy', order: 'buy', take: 'buy', go: 'go', was: 'go', were: 'go', been: 'go',
}
/** "lunch was 8000", "the taxi cost me 5000". */
export const LINKS = new Set(['was', 'were', 'is', 'cost', 'costs'])
/** Money coming in, or nothing bought: never read as spending. */
export const NOT_SPENDING = new Set(['received', 'earned', 'borrowed', 'sold', 'saved', 'transferred', 'not', 'never', "didn't", 'didnt'])

export const UNIT_WORDS: Record<string, Unit> = {
  kg: 'kg', kilo: 'kg', kilos: 'kg', kilogram: 'kg', kilograms: 'kg',
  g: 'g', gram: 'g', grams: 'g',
  l: 'l', liter: 'l', liters: 'l', litre: 'l', litres: 'l',
  ml: 'ml',
  pc: 'pc', pcs: 'pc', piece: 'pc', pieces: 'pc',
  pack: 'pack', packs: 'pack', packet: 'pack', packets: 'pack',
}

// Names that are plural in English even for one thing, or whose singular isn't a shop word.
const KEEP_PLURAL = new Set([
  'fries', 'chips', 'clothes', 'news', 'series', 'jeans', 'pants', 'shorts', 'trousers', 'pajamas',
  'scissors', 'headphones', 'earphones', 'earbuds', 'sunglasses', 'glasses',
])
// -ies words whose singular ends in -ie, not -y.
const IE_WORDS = new Set(['cookies', 'movies', 'pies', 'brownies', 'smoothies', 'calories', 'ties', 'selfies'])

/** "tomatoes" → "Tomato", "eggs" → "Egg", "sandwiches" → "Sandwich". Short words and -us/-is/-ss words (gas, bus, hummus) keep their s. */
export function niceName(words: string[]): string {
  return words.map((raw) => {
    if (/^[A-Z]{2,3}$/.test(raw)) return raw // KFC, TV
    let w = raw.toLowerCase()
    if (KEEP_PLURAL.has(w)) { /* keep */ }
    else if (w === 'shoes') w = 'shoe'
    else if (w === 'buses') w = 'bus'
    else if (IE_WORDS.has(w)) w = w.slice(0, -1)
    else if (w.length > 3 && /oes$/.test(w)) w = w.slice(0, -2)
    else if (w.length > 3 && /ies$/.test(w)) w = w.slice(0, -3) + 'y'
    else if (w.length > 4 && /(ch|sh|x|ss|zz)es$/.test(w)) w = w.slice(0, -2)
    else if (w.length > 3 && /s$/.test(w) && !/(ss|us|is)$/.test(w)) w = w.slice(0, -1)
    return w.charAt(0).toUpperCase() + w.slice(1)
  }).join(' ')
}
