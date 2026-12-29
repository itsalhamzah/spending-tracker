import { describe, expect, test } from 'vitest'
import type { Item, Receipt } from '../../src/domain/types'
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
    ['taxi 200 mi', 'taxi 200 Milk '], // may be 200 of them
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

test('a price that is there already is not added again', () => {
  expect(first('I spent 5000 on mi')).toBe('I spent 5000 on Milk ')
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
  for (let i = 0; i < 20; i++) suggest('I went out and bought some mil', all)
  expect((performance.now() - started) / 20).toBeLessThan(50)
})
