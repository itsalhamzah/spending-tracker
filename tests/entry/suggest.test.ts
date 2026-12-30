import { describe, expect, test } from 'vitest'
import type { Item, Receipt } from '../../src/domain/types'
import { guessCategory } from '../../src/entry/categories'
import { parseEntryText } from '../../src/entry/parseText'
import { boughtBefore, suggest } from '../../src/entry/suggest'

let n = 0
const item = (name: string, line_total: number, over: Partial<Item> = {}): Item => {
  const quantity = over.quantity ?? 1
  return {
    id: `i${++n}`, receipt_id: 'r1', line: 1, date: '2026-12-01', item: name, category: 'Other', quantity, unit: 'pc',
    unit_price: Math.round((line_total / quantity) * 100) / 100, line_total, amount_iqd: line_total, currency: 'IQD', store: '', payment_method: 'cash', updated_at: `2026-12-01T10:00:${String(n % 60).padStart(2, '0')}Z`, ...over,
  } as Item
}
const receipt = (id: string, store: string, over: Partial<Receipt> = {}) => ({ id, store, deleted: false, ...over }) as Receipt

const ITEMS = [
  item('Milk', 1000), item('Milk', 1250, { date: '2026-12-20' }), item('Milk', 1000, { date: '2026-12-10' }), item('Milk Powder', 7500), item('Taxi', 5000), item('Taxi', 5000),
  item('Tomato', 4500, { quantity: 3, unit: 'kg' }), item('Tea', 500), item('Lunch At Work', 8000), item('Netflix', 12, { currency: 'USD' }), item('Bread', 500), item('Cheese', 2000, { quantity: 250, unit: 'g' }),
  item('Internet', 35000, { receipt_id: 'pay' }), item('Milk Discount', -500), item('Phone Recharge', 5750), item('Toilet Paper', 3500), item('Pen', 1000, { quantity: 3 }),
]
const RECEIPTS = [receipt('r1', 'Mazi'), receipt('r2', 'Family Mall'), receipt('r3', 'Family Mall'), receipt('r4', 'Majidi', { deleted: true }), receipt('pay', 'Internet', { recurring_id: 'x' } as Partial<Receipt>)]
const bought = boughtBefore(ITEMS, RECEIPTS)
const shown = (text: string) => suggest(text, bought).map((s) => [s.amount, s.name, s.price].filter((x) => x !== '' && x !== null).join(' '))
const first = (text: string) => suggest(text, bought)[0]?.text

test('what was bought most often comes first, at its latest price; payments, discounts and deleted places are left out', () => {
  expect(shown('mi')).toEqual(['Milk 1250', 'Milk Powder 7500'])
  expect(shown('in')).toEqual([])
  expect(shown('ma')).toEqual(['at Mazi'])
  expect(bought.places).toEqual(['Family Mall', 'Mazi'])
})

describe('the words being typed are replaced', () => {
  test.each([
    ['mi', 'Milk 1250 '],
    ['Milk', 'Milk 1250 '],
    ['milk ', 'Milk 1250 '],
    ['taxi 5000, mi', 'taxi 5000, Milk 1250 '],
    ['taxi 5,000 mi', 'taxi 5,000, Milk 1250 '],
    ['taxi 5.000 mi', 'taxi 5.000, Milk 1250 '],
    ['taxi 200 mi', 'taxi 200, Milk 1250 '],
    ['taxi 5000\nmi', 'taxi 5000\nMilk 1250 '],
    ['bread 500,tom', 'bread 500, 3 kg Tomato 4500 '],
    ['I bought mi', 'I bought Milk 1250 '],
    ['bread 500 and mi', 'bread 500 and Milk 1250 '],
    ['tom', '3 kg Tomato 4500 '],
    ['netf', 'Netflix $12 '],
    ['recharge', 'Phone Recharge 5750 '], // a word further on in the name
    ['lunch at w', 'Lunch At Work 8000 '],
  ])('%j => %j', (text, want) => { expect(first(text)).toBe(want) })
})

describe('how much he wrote stays, with the price for that many', () => {
  test.each([
    ['2 kg tom', '2 kg Tomato 3000 '],
    ['2kg tom', '2kg Tomato 3000 '],
    ['2 kg of tom', '2 kg of Tomato 3000 '],
    ['three tea', 'three Tea 1500 '],
    ['500 g chee', '500 g Cheese 4000 '],
    ['bread 500, 2 mi', 'bread 500, 2 Milk 2500 '],
    ['2 tom', '2 Tomato '], // bought by the kilo before
    ['2 pe', '2 Pen '], // 666.66 can't be paid
  ])('%j => %j', (text, want) => { expect(first(text)).toBe(want) })
})

describe('a small number after the name of something is its price in thousands', () => {
  test.each([
    ['taxi 7 mi', 'taxi 7, Milk 1250 '],
    ['taxi 1.5 mi', 'taxi 1.5, Milk 1250 '],
    ['taxi ٧ mi', 'taxi ٧, Milk 1250 '],
    ['taxi 7 tom', 'taxi 7, 3 kg Tomato 4500 '],
    ['taxi 7 netf', 'taxi 7, Netflix $12 '],
    ['taxi 7 cash mi', 'taxi 7, cash Milk 1250 '],
    ['taxi 7 fresh mi', 'taxi 7, fresh Milk 1250 '],
    ['tomato 2 kg 3 mi', 'tomato 2 kg 3, Milk 1250 '],
    ['3 coffee 6 mi', '3 coffee 6, Milk 1250 '],
    ['I had lunch 8 mi', 'I had lunch 8, Milk 1250 '],
    ['I paid for lunch 8 mi', 'I paid for lunch 8, Milk 1250 '],
    ['lunch at Mazi 7 mi', 'lunch at Mazi 7, Milk 1250 '],
    ['lunch 8 at Mazi mi', 'lunch 8 at Mazi, Milk 1250 '],
    ['lunch total 8 mi', 'lunch total 8, Milk 1250 '],
    ['at mazi bread 2 mi', 'at mazi bread 2, Milk 1250 '],
    ['bread 3 200 each mi', 'bread 3 200 each, Milk 1250 '],
  ])('%j => %j', (text, want) => { expect(first(text)).toBe(want) })
})

describe('after anything else it says how many', () => {
  test.each([
    ['3 mi', '3 Milk 3750 '],
    ['٣ mi', '٣ Milk 3750 '],
    ['a kilo of tom', 'a kilo of Tomato 1500 '],
    ['a pack of 2 pe', 'a pack of 2 Pen '],
    ['I bought 3 mi', 'I bought 3 Milk 3750 '],
    ['I got 3 mi', 'I got 3 Milk 3750 '],
    ['I went to buy 2 mi', 'I went to buy 2 Milk 2500 '],
    ['today 2 mi', 'today 2 Milk 2500 '],
    ['another 2 mi', 'another 2 Milk 2500 '],
    ['bread 1 and 2 mi', 'bread 1 and 2 Milk 2500 '],
    ['taxi 7 then 2 mi', 'taxi 7 then 2 Milk 2500 '],
    ['bread 500 2 mi', 'bread 500, 2 Milk 2500 '], // the number before it is the price
    ['taxi 7 2 mi', 'taxi 7, 2 Milk 2500 '],
    ['taxi ٧ ٢ mi', 'taxi ٧, ٢ Milk 2500 '],
    ['taxi 7 2 kg of tom', 'taxi 7, 2 kg of Tomato 3000 '],
    ['netflix 12 dollars 2 mi', 'netflix 12 dollars, 2 Milk 2500 '],
    ['at Mazi 2 mi', 'at Mazi 2 Milk 2500 '],
    ['at the corner shop 2 mi', 'at the corner shop 2 Milk 2500 '], // a place he hasn't been to
    ['I went to Mazi 2 mi', 'I went to Mazi 2 Milk 2500 '],
    ['lunch 8 at Mazi 2 mi', 'lunch 8 at Mazi, 2 Milk 2500 '],
    ['lunch 8 with Ali 2 mi', 'lunch 8 with Ali, 2 Milk 2500 '],
    ['I spent 5000 on taxi 2 mi', 'I spent 5000 on taxi, 2 Milk 2500 '],
  ])('%j => %j', (text, want) => { expect(first(text)).toBe(want) })
})

describe('what a suggestion writes is read back with every item at its price', () => {
  const milk = ['Milk', 1, 1250], milks = ['Milk', 2, 2500], taxi = ['Taxi', 1, 7000]
  test.each<[string, (string | number)[][]]>([
    ['taxi 7 mi', [taxi, milk]],
    ['taxi 7 2 mi', [taxi, milks]],
    ['taxi ٧ mi', [taxi, milk]],
    ['taxi ٧ ٢ mi', [taxi, milks]],
    ['taxi 1.5 mi', [['Taxi', 1, 1500], milk]],
    ['taxi 200 mi', [['Taxi', 1, 200_000], milk]],
    ['taxi 7k 2 mi', [taxi, milks]],
    ['taxi 7 thousand mi', [taxi, milk]],
    ['taxi 7 cash 2 mi', [taxi, milks]],
    ['taxi 7 and 2 mi', [taxi, milks]],
    ['taxi 7 then 2 mi', [taxi, milks]],
    ['taxi 7 tom', [taxi, ['Tomato', 3, 4500]]],
    ['taxi 7 2 kg of tom', [taxi, ['Tomato', 2, 3000]]],
    ['burger 2 cola 1 mi', [['Burger', 1, 2000], ['Cola', 1, 1000], milk]],
    ['30 eggs 6 mi', [['Egg', 30, 6000], milk]],
    ['tomato 2 kg 3 mi', [['Tomato', 2, 3000], milk]],
    ['bread 500 2 mi', [['Bread', 1, 500], milks]],
    ['bread 500, 2 mi', [['Bread', 1, 500], milks]],
    ['bread 500\n2 mi', [['Bread', 1, 500], milks]],
    ['I bought 2 mi', [milks]],
    ['I paid for lunch 8 mi', [['Lunch', 1, 8000], milk]],
    ['at Mazi 2 mi', [milks]],
    ['at mazi bread 2 mi', [['Bread', 1, 2000], milk]],
    ['at the corner shop 2 mi', [milks]],
    ['lunch 8 at Mazi mi', [['Lunch', 1, 8000], milk]],
    ['lunch 8 at Mazi 2 mi', [['Lunch', 1, 8000], milks]],
    ['I spent 5000 on taxi 2 mi', [['Taxi', 1, 5000], milks]],
    ['I spent 5000 on 2 mi', [['Milk', 2, 5000]]],
    ['5000 mi', [['Milk', 1, 5000]]],
  ])('%j', (text, want) => {
    const { draft, problems } = parseEntryText(first(text)!, { today: '2026-12-24', categoryFor: (name) => guessCategory(name, new Map()), places: bought.places })
    const inThousands = (price: number | null) => (price !== null && price < 250 ? price * 1000 : price) // as the entry box does
    expect(problems).toEqual([])
    expect(draft.items.map((i) => [i.item, i.quantity, inThousands(i.line_total)])).toEqual(want)
  })
})

test('a price that is there already is not added again', () => {
  expect(first('I spent 5000 on mi')).toBe('I spent 5000 on Milk ')
  expect(first('I spent 5000 on 2 mi')).toBe('I spent 5000 on 2 Milk ')
  expect(first('5000 mi')).toBe('5000 Milk ')
  expect(first('I paid five thousand for bread and mi')).toBe('I paid five thousand for bread and Milk ')
  expect(suggest('I spent 5000 on bread', bought)).toEqual([])
})

test('places after "at"', () => {
  expect(first('taxi 5000 at m')).toBe('taxi 5000 at Mazi ')
  expect(shown('taxi 5000 at ')).toEqual(['at Family Mall', 'at Mazi'])
  expect(first('taxi 5000 fam')).toBe('taxi 5000 at Family Mall ')
  expect(shown('taxi 5000 at mi')).toEqual([]) // no milk after "at"
  expect(shown('taxi 5000 at mazi')).toEqual([])
})

test('nothing for one letter, a number, a finished price or a debt', () => {
  for (const text of ['', 'm', '5', 'milk 1000', 'milk 1000 ', 'bread 500, ', 'I lent mi', 'zzz', 'at ']) expect(suggest(text, bought), text).toEqual([])
})

test('quick enough for every key, with years of purchases', () => {
  const many = Array.from({ length: 30_000 }, (_, i) => item(`Thing ${i % 4000} milk`, 1000))
  const all = boughtBefore(many, RECEIPTS)
  const started = performance.now()
  for (let i = 0; i < 20; i++) suggest(i % 2 ? 'I went out and bought some mil' : 'lunch 8 at Mazi taxi 7 2 mil', all)
  expect((performance.now() - started) / 20).toBeLessThan(50)
})
