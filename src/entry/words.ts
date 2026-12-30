import type { Unit } from '../domain/types'

/** Spoken numbers below 20, and the tens. */
export const SMALL_NUMBERS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
}
export const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 }

export const DOLLAR_WORDS = new Set(['$', 'dollar', 'dollars', 'buck', 'bucks', 'usd'])
export const DINAR_WORDS = new Set(['dinar', 'dinars', 'iqd'])
export const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']

/** Small words left out of item names. */
export const FILLERS = new Set(['of', 'for', 'a', 'an', 'the', 'my', 'our', 'some'])
/** Words that carry nothing in a spoken sentence, wherever they stand. */
export const NOISE = new Set([
  'um', 'umm', 'uh', 'uhh', 'uhm', 'erm', 'hmm', 'like', 'just', 'also', 'basically', 'actually', 'there', 'altogether', 'afterwards', 'please', 'thanks',
  'yeah', 'yep', 'okay', 'ok', 'literally', 'honestly',
])
/** Words that only open a sentence ("so I went ..."). */
export const OPENERS = new Set(['so', 'ok', 'okay', 'well', 'yeah', 'yes', 'and', 'but', 'hey', 'hi', 'hello', 'oh', 'alright', 'right', 'listen', 'look', 'what', 'buy'])
/** Words that open a sentence when somebody or a verb follows ("first I took ..."), and otherwise may start a name ("first aid kit"). */
export const SOFT_OPENERS = new Set(['first', 'firstly', 'finally', 'next', 'later', 'now', 'earlier', 'when', 'if'])
/** Words that only soften the amount after them ("about 5000"). */
export const ROUGHLY = new Set(['about', 'around', 'approximately', 'roughly', 'almost', 'nearly', 'only', 'maybe', 'exactly', 'all'])
/** What a sentence calls something it has already named ("paid 5000 for it"). */
export const BACK_REFERENCES = new Set(['it', 'them', 'that', 'this', 'those', 'these', 'everything', 'me', 'us', 'myself', 'ourselves', 'him', 'her'])

/**
 * Phrases that say nothing about the spending. `a|b` is a choice and `a?` may be missing.
 */
export const EMPTY_PHRASES = [
  'for example', 'i think|guess|believe|mean|suppose', 'you know', 'something like', 'as well', 'or so', 'or something', 'in total', 'a? total of', 'right now', 'thank you',
  "let's say", 'more or less', 'by the way', 'on my|the way to work|school|university|home', 'on my|the way home|back|there|here', 'on my|the way',
  'after|before work|class|school|university|college', 'in the morning|afternoon|evening|night', 'at night|noon|midnight',
  'an|one hour ago', 'just now', 'let me see|think|check', 'what else', 'what was it', "that's|thats it|everything|all", 'that is it|all|everything', 'this week|month|year', 'a few minutes|hours ago', 'a pair of', 'from me|us', "that|which|that's is? all", 'all together',
  'add|save|record|write it|this|that down?',
]
/** "Add 5000 for a taxi", "can you please record ...", "I want to add ...": an order to the app, not part of the entry. */
export const ORDERS = ['please? can|could you please? add|record|log|write|note|register down?|that? that?', 'i|we want|need|would|have like? to add|record|log|write|note|register down?|that? that?', 'please? add|record|log|write down?|that? that?']

export const SPEAKER = new Set(['i', "i've", "i'd", 'ive', 'we', "we've", "we'd", "i'm", 'im', "we're", "i'll", "we'll"])
export const THING = new Set(['it', 'that', 'this', 'which', 'they', "it's", "that's"])
export const SOMEONE = new Set(['he', 'she', 'they', "he's", "she's"])
/** Words that may stand between the speaker and the verb ("I have just paid", "I had to pay"). */
export const HELPERS = new Set(['have', 'had', 'did', 'already', 'to', 'only', 'finally', 'really', 'recently', 'even', 'then', 'got'])

/** `spend` names an amount, `buy` a thing, `go` a place, and `do` says nothing about money ("I woke up", "I met Ali"). */
export type VerbKind = 'spend' | 'buy' | 'go' | 'do'
const verbs = (kinds: Partial<Record<VerbKind, string>>): Record<string, VerbKind> =>
  Object.fromEntries(Object.entries(kinds).flatMap(([kind, words]) => words.split(' ').map((w) => [w, kind as VerbKind])))
/** Verbs that read as one on their own ("spent 5000 on taxi"). */
export const PAST_VERBS = verbs({
  spend: 'spent paid gave spended payed tipped donated lost',
  buy: 'bought buyed got had ate ordered purchased took grabbed drank picked rented renewed subscribed recharged topped refilled fixed repaired washed cleaned '
    + 'printed booked reserved hired played parked filled fueled refueled watched upgraded replaced shopped treated',
  go: 'went visited',
  do: 'stopped arrived woke forgot',
})
/** Verbs that may also be part of a name or say something else, so they count only after "I" or "we". */
export const SPOKEN_VERBS = verbs({
  spend: 'spend pay give used',
  buy: 'buy get eat order take put made cut charged tried joined changed downloaded registered',
  go: 'go was were been am',
  do: 'left met finished walked came stayed drove sat worked studied slept wake',
})
/** "8,000 to buy lunch", "8,000 buying lunch": what the money was for follows. */
export const PURPOSE = new Set(['buy', 'get', 'eat', 'have', 'pay', 'order', 'buying', 'getting', 'eating', 'having', 'paying', 'ordering', 'fixing', 'repairing'])
/** The same, but only after "to": without it these are names ("paid rent"). */
export const PURPOSE_AFTER_TO = new Set(['fix', 'repair', 'clean', 'wash', 'print', 'rent', 'see', 'watch', 'renew', 'fill'])
/** Used as the item when the verb is all there is ("I donated 5,000"). */
export const VERB_NOUNS: Record<string, string> = {
  donated: 'Donation', lost: 'Lost Money', parked: 'Parking', tipped: 'Tip', printed: 'Printing', shopped: 'Shopping', ate: 'Food', washed: 'Washing', refueled: 'Fuel', fueled: 'Fuel',
}
/** "lunch was 8000", "the taxi cost me 5000". */
export const LINKS = new Set(['was', 'were', 'is', 'are', 'cost', 'costs', 'costed'])
export const LINK_PHRASES = ['came|comes|come out|up? to', 'charged me|us', 'took me|us']
/** Money coming in, money moved, nothing bought, not yet, or a slip: never read as spending. */
export const NOT_SPENDING = new Set([
  'sold', 'saved', 'won', 'no', 'budget',
])
export const NEVER_SPENDING = new Set([
  'tomorrow', 'will', 'would', 'should', 'gonna', 'owe', 'owes', 'owed', 'salary', 'paycheck', 'refund', 'refunded', 'cashback', 'sorry', 'oops', 'wait', 'or', 'euro', 'euros', 'pounds', 'lira', 'riyal', 'riyals', 'dirham', 'dirhams',
  'received', 'earned', 'borrowed', 'lent', 'transferred', 'withdrew', 'deposited', 'not', 'never', "didn't", 'didnt', "don't", 'dont',
  'twice', 'returned', 'sent', 'stole', 'cancelled', 'canceled', 'remind',
  'thousand', 'thousands', 'million', // without its number: "taxi tree thousand"
  'صرفت', 'دفعت', 'اشتريت', 'شريت', 'رحت', 'اخذت',
])

/** The same, for words that mean it only together, or only at the start of a sentence. */
export const NEVER_PHRASES = ['balance|budget|dollar is|was', 'discount of', 'price is|was', "i'll|we'll", 'thinking of|about', 'planning|going|supposed|about to', 'is|are due', 'i|we was|were paid|given', 'oh|owns|own me|us', 'out of the? bank|atm|savings', 'eid money', 'budget for|is']
export const NEVER_OPENING = ['next week|month|year', 'delete|undo|remove|cancel', 'need|have|want|got to', 'must|gotta|to pay|buy', 'last week|month|year', 'is|are|should|can|could|do|does|did|how|why|where|who|will|would']

/**
 * An item with only this for a name is money coming in, put aside or not paid yet, unless he says he paid it: "income 500000",
 * "December wage 50000", "profit from the shop", "rent due 300,000". "Income tax", "bonus card" and "savings account fee" are bought.
 */
export const NOT_SPENT = /(?:^|\s)(?:income|wage|allowance|bonus|profit|stipend|scholarship|pension|revenue|earning|saving|save|due)$/i
export const MONEY_FROM = /\bpocket money\b|\b(?:income|profits?|wages?|bonus|allowance) (?:from|of|for|on)\b/i
const MONTHS = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?'
/** "25 dec taxi 5" and "25/12 taxi 5" are about another day, which can't be read yet; "taxi 7/milk 3" and "taxi:7 milk 3" hide a price. */
export const DAY_NAME = /^(?:jan(?:uary)?|feb(?:ruary)?|apr(?:il)?|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s/i
export const HIDDEN_NUMBER = /\d[/+:=()~*']|\d\.\p{L}|[/+:=(~*]\d|(?:^|\s)[-.]\d/u
/** The first can be a word for the second: "dinner 2 burgers 14". */
export const MEAL = /^(?:breakfast|brunch|lunch|dinner|supper|iftar|suhoor)$/i
/** What a number can stand after without being a purchase: "change 750", "discount 500", "taxi 5 correction 6", "December 25". */
export const NO_ITEM = new RegExp(`^(?:(?:sub)?total|change|discount|money|sum|correction|rather|actually|${MONTHS})$`, 'i')
/** "50000 from dad" and "gift from dad 50000" are money coming in, unlike "5000 from KFC". */
const RELATION = '(?:my |the |a )?(?:dad|mom|mum|father|mother|brother|sister|uncle|aunt|cousin|friend|boss|company|work|job|client|customer)'
export const GIVER = new RegExp(`^(?:gift|${RELATION})$`, 'i')
export const FROM_SOMEONE = new RegExp(`\\bfrom ${RELATION}\\b`, 'i')
/** Where he was rather than where he bought something: "coffee at work 2000, lunch at KFC 8000" has one shop. */
export const NOT_SHOPS = /^(?:home|work|(?:the )?(?:office|university|college|school|class)|erbil|hawler|baghdad|sulaimani|sulaymaniyah|sulaimaniyah|slemani|duhok|kirkuk|mosul|basra|najaf|karbala|halabja|iraq|kurdistan)$/i
/** "To buy: milk 1000, bread 500" is a plan, not a shop. */
export const PLANS = /^(?:to (?:buy|pay|get)|(?:i )?need|wish ?list|(?:shopping|grocery) list|plan|budget)$/i

/** Words before "card" that make it something you buy, not a way to pay. */
export const CARD_KINDS = new Set(['phone', 'sim', 'gift', 'recharge', 'memory', 'sd', 'asiacell', 'korek', 'zain', 'id', 'business', 'birthday', 'greeting', 'game', 'bus', 'graphics', 'scratch', 'internet', 'balance', 'bonus', 'discount', 'loyalty', 'membership'])
/** Words that take a number into their name ("iPhone 15"), up to this one: "Samsung 200" is a price. */
const NUMBERED: Record<string, number> = {
  iphone: 20, ipad: 20, samsung: 30, galaxy: 30, redmi: 20, pixel: 20, airpods: 4, playstation: 5, ps: 5, xbox: 1, windows: 11, fifa: 30, size: 60, number: 249, level: 249, room: 249,
}
export const isNumbered = (word: string, n: number) => Object.hasOwn(NUMBERED, word.toLowerCase()) && n <= NUMBERED[word.toLowerCase()]
/** What a number before it measures, and never something bought: "generator 10 amp 80", "hotel 1 night 60". */
export const MEASURES = new Set(('amp amps amper ampers ampere amperes volt volts watt watts gb mb inch inches cm mm mg km hour hours day days week weeks month months year years '
  + 'minute minutes min mins night nights person people persons times street').split(' '))
/** The ones that also go with a full number or a decimal: "panadol 500 mg 2", "wire 2.5 mm 15". */
export const TECHNICAL = new Set(['amp', 'amper', 'ampere', 'watt', 'watts', 'gb', 'mb', 'inch', 'cm', 'mm', 'mg'])
/** What can be counted before a full price ("cinema 2 tickets 16000"), but can also be bought: "taxi 7 tickets 16" is refused. */
export const COUNTED = new Set('ticket tickets bag bags bottle bottles box boxes can cans cup cups plate plates roll rolls sheet sheets room rooms page pages trip trips kids friends guys shirts'.split(' '))
/** Common purchases that the word lists for categories don't have. With his own history they are what can stand in a row: "taxi 7 water 1". */
export const EDIBLE = new Set(('water snack snacks chocolate chip chips ice salt butter honey jam fish beef lamb kebab kubba biryani dolma soup salad cake sweet sweets dessert cream ayran '
  + 'biscuit cookie banana apple orange lemon watermelon grape date nut samoon naan hummus tikka up حليب خبز بيض ماء غداء عشاء فطور قهوة شاي').split(' '))
export const COMMON = new Set(('haircut barber gym gum cigarette cigarettes battery batteries charger cable laundry cleaning tip toy book pen notebook cinema wash repair '
  + 'jacket trousers jeans dress socks hat watch perfume toothpaste razor diaper diapers wifi card credit delivery lighter netflix spotify youtube icloud football game games party hotel bill '
  + 'تكسي بنزين').split(' '))
export const RIDES = new Set(['taxi', 'careem', 'uber', 'bus', 'car', 'train', 'cab'])
/** Places known by name from the start; the places in his own history are added to these. */
export const PLACES = ['kfc', "mcdonald's", 'mcdonalds', 'burger king', 'pizza hut', "hardee's", 'hardees', 'starbucks', 'carrefour', 'talabat', 'subway']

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
    if (/[’']s$/.test(raw)) return raw.charAt(0).toUpperCase() + raw.slice(1) // friend's
    let w = raw.toLowerCase()
    if (KEEP_PLURAL.has(w)) { /* keep */ }
    else if (w === 'shoes' || w === 'taxis') w = w.slice(0, -1)
    else if (w === 'buses') w = 'bus'
    else if (IE_WORDS.has(w)) w = w.slice(0, -1)
    else if (w.length > 3 && /oes$/.test(w)) w = w.slice(0, -2)
    else if (w.length > 3 && /ies$/.test(w)) w = w.slice(0, -3) + 'y'
    else if (w.length > 4 && /(ch|sh|x|ss|zz)es$/.test(w)) w = w.slice(0, -2)
    else if (w.length > 3 && /s$/.test(w) && !/(ss|us|is)$/.test(w)) w = w.slice(0, -1)
    return w.charAt(0).toUpperCase() + w.slice(1)
  }).join(' ')
}
