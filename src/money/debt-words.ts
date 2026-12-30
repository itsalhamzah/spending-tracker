import { shortDate } from '../domain/dates'
import { formatAmount, formatPlain, toIqd } from '../domain/money'
import type { Currency, Debt, DebtType, Move, SavingsPlace } from '../domain/types'
import { type CountPlan, planCounts, whyStays } from './counts'
import { convert, type PaybackAnswer, type PaybackQuestion, planDebt } from './debt-actions'
import { DEBT_SIGN, type DebtInput, debtRate, type PersonBalance } from './debts'
import { EVERYDAY } from './pots'
import { daysUntil } from './schedule'

/**
 * A sentence in pieces, so a screen can blur its amounts, shorten only the name, and keep an Arabic name from
 * reordering the digits beside it.
 */
export type Words = Array<string | { name: string } | { amount: string }>

const words = (text: TemplateStringsArray, ...pieces: Array<Words[number] | Words>): Words =>
  text.flatMap((t, i) => [t, ...(i < pieces.length ? [pieces[i]].flat() : [])]).filter((p) => p !== '')
const money = (value: number, currency: Currency) => ({ amount: formatAmount(value, currency) })
const plainMoney = (value: number, currency: Currency) => ({ amount: formatPlain(value, currency) })
const named = (name: string) => ({ name })

const RIGHT_TO_LEFT = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/
/** The sentence as text, for labels and messages. */
export const plain = (all: Words) =>
  all.map((p) => (typeof p === 'string' ? p : 'amount' in p ? p.amount : RIGHT_TO_LEFT.test(p.name) ? `\u2068${p.name}\u2069` : p.name)).join('')

/** "Ali owes you", "You owe Ali" or "You're settled with Ali". */
export const owesWords = (person: string, balance: number): Words =>
  balance > 0 ? words`${named(person)} owes you` : balance < 0 ? words`You owe ${named(person)}` : words`You're settled with ${named(person)}`

type Direction = Pick<Debt, 'type' | 'person' | 'let_go'>
const letGoWords = ({ type, person }: Direction) => (type === 'got_back' ? words`You let ${named(person)} off` : words`${named(person)} let you off`)

/** A row where many people are listed together: "Lent to Ali", "Ali paid you back". */
export function debtTitle(d: Direction): Words {
  if (d.let_go) return letGoWords(d)
  switch (d.type) {
    case 'lent': return words`Lent to ${named(d.person)}`
    case 'borrowed': return words`Borrowed from ${named(d.person)}`
    case 'got_back': return words`${named(d.person)} paid you back`
    case 'paid_back': return words`Paid ${named(d.person)} back`
  }
}

/** A row on the person's own screen: "You lent", "Ali paid you back". */
export function personRowTitle(d: Direction): Words {
  if (d.let_go) return letGoWords(d)
  switch (d.type) {
    case 'lent': return ['You lent']
    case 'borrowed': return ['You borrowed']
    case 'got_back': return words`${named(d.person)} paid you back`
    case 'paid_back': return words`You paid ${named(d.person)} back`
  }
}

const placeName = (id: string, places: SavingsPlace[]) => places.find((p) => p.id === id)?.name ?? 'savings'

/** How the money moved: "From everyday", "To Travel", "Already counted". */
export function movedWords(d: Pick<Debt, 'type' | 'let_go' | 'paid_from'>, places: SavingsPlace[]): Words {
  if (d.let_go) return ['No money moved']
  if (d.paid_from === '') return ['Already counted']
  const place = d.paid_from === EVERYDAY ? 'everyday' : placeName(d.paid_from, places)
  return DEBT_SIGN[d.type] > 0 ? words`From ${named(place)}` : words`To ${named(place)}`
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

/** "Due Friday", "Due 15 Jan", "3 days late". The year only when it is far off. */
export function dueWords(due: string, today: string): string {
  const days = daysUntil(due, today)
  if (days < 0) return `${-days} ${days === -1 ? 'day' : 'days'} late`
  if (days === 0) return 'Due today'
  if (days === 1) return 'Due tomorrow'
  const [y, m, d] = due.split('-').map(Number)
  if (days < 7) return `Due ${WEEKDAYS[new Date(y, m - 1, d).getDay()]}`
  return `Due ${shortDate(due, days < 200 ? due : today)}`
}

/** The most pressing date of what is open: "Due Friday", or "20,000 IQD of it is 3 days late" when the rest isn't due then. */
export function dueLine({ due, open, balance, currency }: PersonBalance, today: string): Words {
  if (due === null) return []
  const when = dueWords(due, today)
  const amount = open.filter((o) => o.debt.due === due).reduce((s, o) => s + o.remaining, 0)
  return Math.abs(balance) - amount < 0.005 ? [when] : words`${money(amount, currency)} of it is ${when.replace('Due', 'due')}`
}

/** Asked before a debt is dropped. `rest` is what stays open in the other currency. */
export function letGoAsk(person: string, balances: PersonBalance[], rest?: PersonBalance): Words {
  const who = named(person)
  const much = balances.flatMap((b, i): Words => [...(i ? [' and '] : []), money(Math.abs(b.balance), b.currency)])
  const theyOwe = balances[0].balance > 0
  const left = rest && money(Math.abs(rest.balance), rest.currency)
  return theyOwe
    ? words`Let ${who} off ${much}? No money moves, and ${left ? words`${who} will still owe you ${left}` : words`${who} won't owe you anything`}.`
    : words`${who} let you off ${much}? No money moves, and ${left ? words`you will still owe ${who} ${left}` : words`you won't owe ${who} anything`}.`
}

export interface DebtPreview {
  type: DebtType
  person: string
  amount: number
  currency: Currency
  paid_from: string
  let_go: boolean
  amount_iqd: number
  handed?: { amount: number; currency: Currency } // a payback handed over in the other currency
  before: number // what is left without this row, as in DebtPlan
  after: number
  open?: boolean // a question decides the result, so it isn't said yet
  old?: Debt // the row being edited
  date?: string
  counts?: Move[] // the balances he counted, which an edit of something from before them leaves alone
  today?: string
  places: SavingsPlace[]
  usdToIqd: number | null
}

function happened({ type, person, amount, currency, paid_from, let_go, handed }: DebtPreview): Words {
  const who = named(person), much = money(amount, currency)
  if (let_go) return words`${letGoWords({ type, person, let_go })} ${much}`
  const cash = handed ? words` with ${money(handed.amount, handed.currency)}` : []
  switch (type) {
    case 'lent': return paid_from ? words`You lent ${who} ${much}` : words`${who} owes you ${much}`
    case 'borrowed': return paid_from ? words`You borrowed ${much} from ${who}` : words`You owe ${who} ${much}`
    case 'got_back': return words`${who} paid you back ${much}${cash}`
    case 'paid_back': return words`You paid ${who} back ${much}${cash}`
  }
}

/** What a row does to the money he holds. For an edit, only the difference it makes; one that is new moves money now, so no count had it. */
function changesOf({ old, type, amount, currency, amount_iqd, paid_from, date = old?.date ?? '', counts = [], places, usdToIqd }: DebtPreview): CountPlan {
  const row = { ...old, type, amount, currency, amount_iqd, paid_from, date, fx_rate: old?.fx_rate ?? 1, created_at: old?.created_at ?? '', deleted: false } as Debt
  return planCounts([{ before: old && { table: 'debts', row: old }, after: { table: 'debts', row } }], old ? counts : [], places, usdToIqd)
}

/** "Everyday money goes down by 20,000." For an edit, only the difference it makes. */
function moneyWords(p: DebtPreview): Words {
  if (p.let_go) return p.old ? [] : [' No money moves.']
  const plan = changesOf(p)
  const moved = [...plan.net].filter(([, value]) => value !== 0)
  const stays = whyStays(plan, p.places, p.today ?? '').flatMap(({ place, why }) => words` ${place === null ? 'Everyday money' : named(place)} ${why}.`)
  if (moved.length === 0) return p.old ? stays : [" Everyday money doesn't change."]
  // Borrowed money isn't his to spend, except where it pays back what they owe him.
  const heldBack = p.type === 'borrowed' && p.paid_from === EVERYDAY && !p.old && p.before <= 0
  return [...moved.flatMap(([place, value]) => {
    const currency = p.places.find((x) => x.id === place)?.currency ?? 'IQD'
    const much = (currency === p.currency && !p.handed ? plainMoney : money)(Math.abs(value), currency)
    return words` ${place === EVERYDAY ? 'Everyday money' : named(placeName(place, p.places))} goes ${value > 0 ? 'up' : 'down'} by ${much}${heldBack ? ', which is held back from Safe to spend' : ''}.`
  }), ...stays]
}

function resultWords({ type, person, paid_from, let_go, before, after, currency }: DebtPreview): Words {
  const who = named(person)
  if (after === 0) return words` You will be settled with ${who}.`
  const opens = type === 'lent' || type === 'borrowed'
  if (opens && paid_from === '' && before === 0) return [] // "Ali owes you 50,000" has just been said
  const sameSide = Math.sign(before) === Math.sign(after)
  const still = sameSide && Math.abs(after) < Math.abs(before) ? 'still ' : ''
  const inAll = sameSide && opens && !let_go && !still ? ' in all' : ''
  const much = money(Math.abs(after), currency)
  return after > 0 ? words` ${who} will ${still}owe you ${much}${inAll}.` : words` You will ${still}owe ${who} ${much}${inAll}.`
}

/** What is about to be saved, in words: what happened, what it does to his money, and who then owes whom. */
export const previewWords = (p: DebtPreview): Words => [...happened(p), '.', ...moneyWords(p), ...(p.open ? [] : resultWords(p))]

/** The question a payback raises, and its answers. */
export function askWords({ type, person, currency, amount, question: q }: {
  type: DebtType; person: string; currency: Currency; amount: number; question: PaybackQuestion
}): { text: Words; answers: Array<{ answer: PaybackAnswer; text: Words }> } {
  const who = named(person), received = type === 'got_back'
  if (q.kind === 'nothing_owed')
    return {
      text: received ? words`There's no debt from ${who} here.` : words`There's no debt to ${who} here.`,
      answers: [{ answer: 'older', text: ['It was an older debt'] }, { answer: 'owe', text: received ? words`I owe ${who} this now` : words`${who} owes me this now` }],
    }
  const owed = plainMoney(q.owed, currency), gave = plainMoney(amount, currency), extra = plainMoney(q.extra, currency)
  return {
    text: received ? words`${who} owed you ${owed} and gave you ${gave}.` : words`You owed ${who} ${owed} and gave ${gave}.`,
    answers: [
      { answer: 'owe', text: received ? words`I owe ${who} ${extra}` : words`${who} owes me ${extra}` },
      { answer: 'keep', text: received ? ['Mine to keep'] : words`${who} can keep it` },
    ],
  }
}

/** Asked before a deletion that turns who owes whom around. */
export const withoutWords = (person: string, balance: number, currency: Currency): Words =>
  balance < 0 ? words`Without this, you'd owe ${named(person)} ${money(-balance, currency)}. Delete it?` : words`Without this, ${named(person)} would owe you ${money(balance, currency)}. Delete it?`

/** Asked when they owe in one currency and hand over the other: "Ali owes you $100.00. How much do these 75,000 IQD clear?" */
export const clearsWords = (person: string, balance: number, currency: Currency, handed: number): Words =>
  words`${owesWords(person, balance)} ${money(Math.abs(balance), currency)}. How much ${currency === 'USD' ? 'do these' : 'does this'} ${money(handed, currency === 'USD' ? 'IQD' : 'USD')} clear?`

export interface DebtDescription {
  words: Words
  ask: ReturnType<typeof askWords> | null
}

/** What the form or the entry box is about to save: the sentence, and the question to answer first. Null when it needs the dollar rate. */
export function describeDebt(data: { debts: Debt[]; places: SavingsPlace[]; usdToIqd: number | null; counts?: Move[]; today?: string }, input: DebtInput, handed?: DebtPreview['handed']): DebtDescription | null {
  const { existing, type, amount, currency, paid_from, let_go = false } = input
  const { places, usdToIqd, counts, today } = data
  const rate = debtRate(input)
  const dollarPlace = places.find((p) => p.id === paid_from)?.currency === 'USD'
  if (rate === null || (dollarPlace && currency === 'IQD' && convert(1, 'USD', usdToIqd) === null)) return null
  const { before, after, question } = planDebt(data.debts, input)
  const person = input.person.trim()
  return {
    words: previewWords({ type, person, amount, currency, paid_from, let_go, amount_iqd: toIqd(amount, currency, rate), handed, before, after, open: !!question, old: existing, date: input.date, counts, today, places, usdToIqd }),
    ask: question && askWords({ type, person, currency, amount, question }),
  }
}
