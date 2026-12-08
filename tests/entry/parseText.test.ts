import { expect, test } from 'vitest'
import { guessCategory } from '../../src/entry/categories'
import { parseEntryText } from '../../src/entry/parseText'

const read = (text: string) => parseEntryText(text, { today: '2026-12-01', categoryFor: (n) => guessCategory(n, new Map()) })
const lines = (text: string) => read(text).draft.items.map((i) => [i.item, i.quantity, i.unit, i.unit_price, i.line_total, i.category])

test('the forms from the design', () => {
  expect(lines('2 kg tomato 3000')).toEqual([['Tomato', 2, 'kg', null, 3000, 'Groceries']])
  expect(lines('bread 3 x 250')).toEqual([['Bread', 3, 'pc', 250, null, 'Groceries']])
  expect(lines('eggs 30 200 each')).toEqual([['Egg', 30, 'pc', 200, null, 'Groceries']])
  expect(lines('taxi 5000')).toEqual([['Taxi', 1, 'pc', null, 5000, 'Transport']])
  expect(lines('5000 taxi')).toEqual([['Taxi', 1, 'pc', null, 5000, 'Transport']])
})
test('parseEntryText reads Iraqi and spoken numbers', () => {
  expect(lines('coffee 3k, rice 1.5k, gas 3 thousand, milk 1.000').map((l) => l[4])).toEqual([3000, 1500, 3000, 1000])
  expect(lines('0.5 kg cheese 4000')).toEqual([['Cheese', 0.5, 'kg', null, 4000, 'Groceries']])
  expect(lines('Two kilos of tomatoes for 3000')).toEqual([['Tomato', 2, 'kg', null, 3000, 'Groceries']])
})
test('store, payment, date and currency apply to the whole entry', () => {
  const e = read('2 kg tomato 3000, bread 500 and tea 1000 at corner shop card yesterday')
  expect(e.draft).toMatchObject({ store: 'Corner Shop', payment_method: 'card', date: '2026-11-30', currency: 'IQD' })
  expect(e.draft.items).toHaveLength(3)
  expect(read('netflix $12.50').draft).toMatchObject({ currency: 'USD', items: [expect.objectContaining({ line_total: 12.5 })] })
})
test('words match whole words only, and the last one wins', () => {
  expect(read('cardamom 2000').draft).toMatchObject({ payment_method: null, items: [expect.objectContaining({ item: 'Cardamom' })] })
  expect(read('taxi 5000 cash qi at a at b').draft).toMatchObject({ payment_method: 'qi', store: 'B' })
  expect(read('taxi 5000 zain cash today').draft).toMatchObject({ payment_method: 'zaincash', date: '2026-12-01' })
})
test('lines it cannot read are reported, not guessed', () => {
  expect(read('tomato\n3000\ntaxi 5000')).toMatchObject({ problems: ['tomato', '3000'], draft: { items: [expect.objectContaining({ item: 'Taxi' })] } })
  expect(read('   ')).toMatchObject({ problems: [], draft: { items: [] } })
})
test('the last payment or date word in the text wins', () => {
  expect(read('taxi 5000 qi cash').draft.payment_method).toBe('cash')
  expect(read('taxi 5000 cash qi').draft.payment_method).toBe('qi')
  expect(read('taxi 5000 today yesterday').draft.date).toBe('2026-11-30')
  expect(read('taxi 5000 yesterday today').draft.date).toBe('2026-12-01')
  expect(read('taxi 5000 card, tea 1000 cash').draft.payment_method).toBe('cash')
})
test('original_text is null for typed entries', () => {
  expect(read('2 kg tomato 3000').draft.items[0].original_text).toBeNull()
})
test('a number written against its unit reads as if a space were there', () => {
  expect(lines('2kg tomato 3000')).toEqual([['Tomato', 2, 'kg', null, 3000, 'Groceries']])
  expect(lines('500g cheese 4000')).toEqual([['Cheese', 500, 'g', null, 4000, 'Groceries']])
  expect(lines('1.5l milk 2000')).toEqual([['Milk', 1.5, 'l', null, 2000, 'Groceries']])
  expect(lines('3pcs eggs 600')).toEqual([['Egg', 3, 'pc', null, 600, 'Groceries']])
  expect(lines('2packs tea 3000')).toEqual([['Tea', 2, 'pack', null, 3000, 'Café']])
  expect(lines('2kilos tomato 3000')).toEqual([['Tomato', 2, 'kg', null, 3000, 'Groceries']])
  expect(lines('2KG tomato 3000')).toEqual([['Tomato', 2, 'kg', null, 3000, 'Groceries']])
  expect(lines('tomato 2kg 3000')).toEqual([['Tomato', 2, 'kg', null, 3000, 'Groceries']])
})
test('numbers that are not against a unit word are left alone', () => {
  expect(lines('coffee 3k').map((l) => l[4])).toEqual([3000])
  expect(lines('rice 1.5k').map((l) => l[4])).toEqual([1500])
  expect(lines('tomato 3,000').map((l) => l[4])).toEqual([3000])
  expect(lines('5star hotel 20000')).toEqual([['5star Hotel', 1, 'pc', null, 20000, expect.any(String)]])
})
test('the Arabic comma separates items', () => {
  expect(lines('bread 500، tea 1000').map((l) => [l[0], l[4]])).toEqual([['Bread', 500], ['Tea', 1000]])
})
test('a comma between Arabic digits is a thousands separator, not a new item', () => {
  expect(lines('coffee ٣,٠٠٠').map((l) => l[4])).toEqual([3000])
  expect(read('coffee ٣,٠٠٠').problems).toEqual([])
})
test('plural names become singular without a stray e', () => {
  expect(['sandwiches 1', 'peaches 1', 'dishes 1', 'boxes 1', 'glasses 1', 'buses 1', 'fries 1', 'tomatoes 1', 'batteries 1', 'tissues 1']
    .map((t) => lines(t)[0][0])).toEqual(['Sandwich', 'Peach', 'Dish', 'Box', 'Glasses', 'Bus', 'Fries', 'Tomato', 'Battery', 'Tissue'])
})
test('a unit with no quantity means one of it', () => {
  expect(lines('tea pack 1500')).toEqual([['Tea', 1, 'pack', null, 1500, 'Café']])
  expect(lines('chicken kg 8000')).toEqual([['Chicken', 1, 'kg', null, 8000, 'Groceries']])
})
test('"and" inside a store name or an item name does not split it', () => {
  const e = read('bread 500 at mazi and sons')
  expect(e).toMatchObject({ problems: [], draft: { store: 'Mazi And Sons' } })
  expect(lines('fish and chips 7000').map((l) => [l[0], l[4]])).toEqual([['Fish And Chips', 7000]])
  expect(lines('bread 500 and tea 1000').map((l) => [l[0], l[4]])).toEqual([['Bread', 500], ['Tea', 1000]])
})
test('a store before "and" no longer swallows the next item', () => {
  const a = read('bread 500 at Mazi and taxi 5000')
  expect(a).toMatchObject({ problems: [], draft: { store: 'Mazi' } })
  expect(a.draft.items.map((i) => [i.item, i.line_total])).toEqual([['Bread', 500], ['Taxi', 5000]])
  const b = read('coffee 2000 at Starbucks and lunch 8000')
  expect(b).toMatchObject({ problems: [], draft: { store: 'Starbucks' } })
  expect(b.draft.items.map((i) => [i.item, i.line_total])).toEqual([['Coffee', 2000], ['Lunch', 8000]])
  // no number after "and": it is still part of the store name
  const c = read('tea 1000 at Tom and Jerry')
  expect(c).toMatchObject({ problems: [], draft: { store: 'Tom And Jerry' } })
  expect(c.draft.items.map((i) => [i.item, i.line_total])).toEqual([['Tea', 1000]])
})
test('a line that is only a name with no price is still reported', () => {
  expect(read('tomato\ntaxi 5000').problems).toEqual(['tomato'])
})
test('-ie words and words that stay plural', () => {
  expect(['cookies 1', 'jeans 1', 'chips 1', 'houses 1', 'taxes 1'].map((t) => lines(t)[0][0])).toEqual(['Cookie', 'Jeans', 'Chips', 'House', 'Tax'])
})
test('a part with an unreadable number is reported, not joined into the next item', () => {
  expect(read('3000 and taxi 5000')).toMatchObject({ problems: ['3000'], draft: { items: [expect.objectContaining({ item: 'Taxi', line_total: 5000 })] } })
})
