import { describe, expect, test } from 'vitest'
import { addDays } from '../../src/domain/dates'
import type { ParsedDraft } from '../../src/domain/types'
import { guessCategory } from '../../src/entry/categories'
import { parseEntryText } from '../../src/entry/parseText'
import list from './spoken.txt?raw'

/*
 * spoken.txt holds one sentence a line with what it must be read as:
 *   sentence => 3 Fried Chicken 5000 + 2kg Tomato each1000 ; at KFC ; yesterday ; card ; USD
 * "each" is a price for one, | separates names that are all fine, -2 is two days ago, and "no" means it must not be savable.
 */
const TODAY = '2026-12-28' // a Monday
const PAYMENTS = ['cash', 'card', 'fib', 'qi', 'zaincash']
const read = (text: string) => parseEntryText(text, { today: TODAY, categoryFor: (n) => guessCategory(n, new Map()) })

function matches(draft: ParsedDraft, want: string): boolean {
  const [names, ...rest] = want.split(' ; ')
  const store = rest.find((r) => r.startsWith('at '))?.slice(3) ?? null
  const day = rest.find((r) => /^(yesterday|today|-\d+)$/.test(r))
  const back = day === undefined || day === 'today' ? 0 : day === 'yesterday' ? -1 : Number(day)
  const lines = names.split(' + ')
  return (draft.store?.toLowerCase() ?? null) === (store?.toLowerCase() ?? null)
    && (draft.date ?? TODAY) === addDays(TODAY, back)
    && draft.payment_method === (rest.find((r) => PAYMENTS.includes(r)) ?? null)
    && draft.currency === (rest.includes('USD') ? 'USD' : 'IQD')
    && draft.items.length === lines.length
    && lines.every((line, i) => {
      const [, quantity = '1', unit = 'pc', name, each, price] = /^(?:(\d+(?:\.\d+)?)(kg|g|l|ml|pack)?\s+)?(.+?)\s+(each)?(\d+(?:\.\d+)?)$/.exec(line)!
      const item = draft.items[i]
      return name.toLowerCase().split('|').includes(item.item.toLowerCase()) && item.quantity === Number(quantity) && item.unit === unit
        && (each ? item.unit_price === Number(price) && item.line_total === null : item.line_total === Number(price))
    })
}
/** The sentences that aren't read as wanted, with what came out instead. */
const misread = (sentences: [string, string][]) => sentences.flatMap(([text, want]) => {
  const { draft, problems } = read(text)
  const savable = draft.items.length > 0 && problems.length === 0
  return (want === 'no' ? !savable : savable && matches(draft, want)) ? [] : [{ text, want, got: draft.items, store: draft.store, problems }]
})

describe('every sentence in the list', () => {
  const sections = list.split(/^# /m).slice(1).map((s) => {
    const [title, ...lines] = s.trim().split('\n')
    return [title, lines.map((l): [string, string] => [l.slice(0, l.lastIndexOf(' => ')), l.slice(l.lastIndexOf(' => ') + 4)])] as const
  }).filter(([, sentences]) => sentences.length > 0)
  test.each(sections)('%s', (_, sentences) => expect(misread(sentences)).toEqual([]))
  test('typed in small letters without thousands commas', () => {
    // Without capitals nothing shows where the shop's name ends.
    const needsCapitals = /^(From Mazi bread|I bought from Mazi bread)/
    const plain = sections.flatMap(([, s]) => s).filter(([text]) => !needsCapitals.test(text))
    expect(misread(plain.map(([text, want]) => [text.toLowerCase().replace(/(\d),(?=\d{3})/g, '$1'), want]))).toEqual([])
  })
})

describe('the same few things said in many shapes', () => {
  const things = [['a taxi', 'Taxi'], ['lunch', 'Lunch'], ['two coffees', '2 Coffee'], ['three pieces of fried chicken', '3 Fried Chicken'], ['2 kg of tomatoes', '2kg Tomato'], ['a kilo of rice', '1kg Rice'], ['a phone card', 'Phone Card'], ['the oil change', 'Oil Change']]
  const amounts = [['5,000', '5000'], ['twenty five thousand', '25000'], ['5k', '5000'], ['7,500 IQD', '7500'], ['$12', '12 USD']]
  const tails = [['', ''], [' yesterday', ' ; yesterday'], [' two days ago in cash', ' ; -2 ; cash']]
  test.each([
    'I spent {a} on {t} at KFC', 'I paid {a} for {t} at KFC', '{a} for {t} at KFC', 'I bought {t} at KFC for {a}', 'I bought {t} for {a} from KFC', 'I ordered {t} from KFC and paid {a}',
    'I bought {t} at KFC, it was {a}', 'I bought {t} at KFC. It cost me {a}.', 'I spent {a} and bought {t} at KFC', '{t} {a} at KFC', '{t} was {a} at KFC', 'I went to KFC. I spent {a} and bought {t}',
    'I went to KFC and spent {a} on {t}', 'I was at KFC and I bought {t} for {a}', 'At KFC I bought {t} for {a}', 'So I went to KFC, I bought {t}, and it was {a}',
  ])('%s', (shape) => {
    expect(misread(things.flatMap(([thing, name]) => amounts.flatMap(([amount, value]) => tails.map(([tail, flags]): [string, string] => {
      const [price, usd] = value.split(' ')
      return [shape.replace('{t}', thing).replace('{a}', amount) + tail, `${name} ${price} ; at KFC${flags}${usd ? ' ; USD' : ''}`]
    }))))).toEqual([])
  })
})

test('places he has bought from before are known without "at" or capitals', () => {
  const known = (text: string) => parseEntryText(text, { today: TODAY, categoryFor: (n) => guessCategory(n, new Map()), places: ['Mazi', 'Corner Shop', 'Bread'] })
  for (const text of ['from mazi bread 500', 'bread 500 mazi', 'mazi, bread, 500', 'I paid Mazi 500 for bread'])
    expect(known(text)).toMatchObject({ problems: [], draft: { store: 'Mazi', items: [{ item: 'Bread', line_total: 500 }] } })
  expect(known('corner shop milk 1000').draft).toMatchObject({ store: 'Corner Shop', items: [{ item: 'Milk' }] })
  expect(known('bread 500').draft).toMatchObject({ store: null, items: [{ item: 'Bread' }] }) // a thing he buys is no place
})
