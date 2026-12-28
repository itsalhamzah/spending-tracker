import { describe, expect, test } from 'vitest'
import { guessCategory } from '../../src/entry/categories'
import { parseEntryText } from '../../src/entry/parseText'

const read = (text: string) => parseEntryText(text, { today: '2026-12-28', categoryFor: (n) => guessCategory(n, new Map()) })
/** "3 pc Fried Chicken 5000", or with @ for a price each. */
const items = (text: string) => read(text).draft.items.map((i) => `${i.quantity} ${i.unit} ${i.item} ${i.line_total ?? `@${i.unit_price}`}`)

describe('his KFC sentence, however it is said', () => {
  test.each([
    'So I went to KFC. I spent 5,000 and bought three pieces of fried chicken.',
    'I went to KFC. I spent 5,000 and bought three pieces of fried chicken',
    'i went to KFC i spent 5000 and bought 3 pieces of fried chicken',
    'I went to KFC, I spent 5,000, and bought three pieces of fried chicken.',
    'I went to KFC and spent 5,000 and bought three pieces of fried chicken',
    'I spent 5,000 at KFC and bought three pieces of fried chicken',
    'I’ve spent like 5,000 dinars at KFC and I bought three pieces of fried chicken',
    'I went to KFC, got three pieces of fried chicken and paid 5000',
    'I bought three pieces of fried chicken at KFC for 5,000',
    'I bought three pieces of fried chicken for five thousand from KFC',
    'I spent 5000 at KFC on three pieces of fried chicken',
    'I spent 5000 on three pieces of fried chicken at KFC',
    'Um, so, I went to a restaurant called KFC, and I spent, like, 5,000 IQD and bought three pieces of fried chicken there.',
  ])('%s', (text) => {
    expect(read(text)).toEqual({
      problems: [],
      draft: {
        store: 'KFC', date: null, currency: 'IQD', payment_method: null, receipt_total: null, warnings: [],
        items: [{ item: 'Fried Chicken', original_text: null, quantity: 3, unit: 'pc', unit_price: null, line_total: 5000, category: 'Food' }],
      },
    })
  })
})

test.each([
  // the amount first or last, with or without the small words
  ['I spent 5000 on a taxi', ['1 pc Taxi 5000']],
  ['I bought bread for 500', ['1 pc Bread 500']],
  ['I paid 25000 for internet', ['1 pc Internet 25000']],
  ['taxi cost me 5000', ['1 pc Taxi 5000']],
  ['lunch was 8000', ['1 pc Lunch 8000']],
  ['um I spent like 5000 on taxi', ['1 pc Taxi 5000']],
  ['I took a taxi and it cost 5000', ['1 pc Taxi 5000']],
  ['I bought a shirt and paid 20,000 for it', ['1 pc Shirt 20000']],
  ['I had to pay 5000 for parking', ['1 pc Parking 5000']],
  ['I paid my phone bill, 25,000', ['1 pc Phone Bill 25000']],
  ['Bought groceries for 45,000 at Carrefour using my card', ['1 pc Grocery 45000']],
  ['I took a taxi from home to work for 5000', ['1 pc Taxi From Home To Work 5000']],
  ['I spent 15,000 on shawarma for me and my friends', ['1 pc Shawarma 15000']],
  ['at Mazi bread 500', ['1 pc Bread 500']],
  // quantities
  ['I got 3 coffees for 6000', ['3 pc Coffee 6000']],
  ['I got 3 coffees and paid 6000', ['3 pc Coffee 6000']],
  ['I bought 3 coffees for 2000 each', ['3 pc Coffee @2000']],
  ['I bought 30 eggs for 200 each at Mazi', ['30 pc Egg @200']],
  ['three pieces of fried chicken from KFC 5000', ['3 pc Fried Chicken 5000']],
  ['I bought 2 kilos of tomatoes for 3000 from Mazi', ['2 kg Tomato 3000']],
  ['half a kilo of cheese 4000', ['0.5 kg Cheese 4000']],
  ['a kilo and a half of meat for 20000', ['1.5 kg Meat 20000']],
  ['a kilo of tomatoes 1500', ['1 kg Tomato 1500']],
  // several things
  ['paid 5000 for taxi and 3000 for lunch', ['1 pc Taxi 5000', '1 pc Lunch 3000']],
  ['taxi 5000 then coffee 2000', ['1 pc Taxi 5000', '1 pc Coffee 2000']],
  ['I spent 5000 on taxi. Then 3000 on coffee.', ['1 pc Taxi 5000', '1 pc Coffee 3000']],
  ['spent 250 on water, 1000 on gum', ['1 pc Water 250', '1 pc Gum 1000']],
  ['lunch was 8000 and the taxi was 5000', ['1 pc Lunch 8000', '1 pc Taxi 5000']],
  ['I spent 5000 at KFC and 3000 on a taxi', ['1 pc KFC 5000', '1 pc Taxi 3000']],
  // one amount for several things stays one line
  ['I spent 5000 on bread, milk and eggs', ['1 pc Bread And Milk And Egg 5000']],
  ['I spent 5000 on parking and fuel', ['1 pc Parking And Fuel 5000']],
  ['I bought bread, milk and eggs for 5000', ['1 pc Bread And Milk And Egg 5000']],
  ['I got 2 coffees and a cake for 9000', ['1 pc Coffee And Cake 9000']],
  ['I spent 9000 and bought fried chicken and a pepsi', ['1 pc Fried Chicken And Pepsi 9000']],
  // only a place and an amount: the line is named after the place
  ['I spent 5000 at KFC', ['1 pc KFC 5000']],
  ['KFC 5000', ['1 pc KFC 5000']],
  ['I ate at KFC and paid 8000', ['1 pc KFC 8000']],
  ['I spent 5,000 at KFC. I bought three pieces of fried chicken. Then I took a taxi for 4,000.', ['3 pc Fried Chicken 5000', '1 pc Taxi 4000']],
  ['I went to the gym and paid 50,000', ['1 pc Gym 50000']],
  ['I went for lunch at KFC and spent 8000', ['1 pc Lunch 8000']],
  // a total that matches the lines isn't counted twice
  ['I spent 3500 at Mazi, bread 500 and cheese 3000', ['1 pc Bread 500', '1 pc Cheese 3000']],
  ['bread 500, cheese 3000, total 3500', ['1 pc Bread 500', '1 pc Cheese 3000']],
])('%s', (text, want) => {
  expect(read(text).problems).toEqual([])
  expect(items(text)).toEqual(want)
})

test.each([
  ['taxi twenty five thousand', 25000],
  ['taxi twenty-five thousand', 25000],
  ['taxi a hundred and twenty thousand', 120000],
  ['taxi one hundred twenty five thousand', 125000],
  ['taxi two and a half thousand', 2500],
  ['taxi two thousand five hundred', 2500],
  ['taxi two hundred and fifty', 250],
  ['taxi 25 thousand dinars', 25000],
  ['taxi a thousand', 1000],
  ['rent half a million', 500000],
  ['taxi fifteen hundred', 1500],
])('spoken amount: %s', (text, amount) => {
  expect(read(text).problems).toEqual([])
  expect(read(text).draft.items.map((i) => i.line_total)).toEqual([amount])
})
test('a spoken amount stops before the next item', () => {
  expect(items('bread five hundred and two coffees 6000')).toEqual(['1 pc Bread 500', '2 pc Coffee 6000'])
  expect(items('coffee three thousand and two sandwiches 4000')).toEqual(['1 pc Coffee 3000', '2 pc Sandwich 4000'])
})

test.each([
  ['I spent $1 for a phone', 1], ['I spent 1 dollar on a phone', 1], ['spent a dollar on a phone', 1], ['1 dollar phone', 1],
  ['a phone for 200 dollars', 200], ['phone 200$', 200], ['phone 12.50 usd', 12.5], ['a phone for a hundred and twenty dollars', 120],
])('dollars: %s', (text, amount) => {
  expect(read(text)).toMatchObject({ problems: [], draft: { currency: 'USD' } })
  expect(items(text)).toEqual([`1 pc Phone ${amount}`])
})
test('IQD when no currency is said, and never dollars and dinars in one entry', () => {
  expect(read('I spent 5000 on a taxi').draft.currency).toBe('IQD')
  expect(read('IQD 5,000 taxi').draft).toMatchObject({ currency: 'IQD', items: [expect.objectContaining({ item: 'Taxi', line_total: 5000 })] })
  expect(read('netflix $12, coffee 3000').problems).toEqual(['coffee 3000 (add dollars and dinars separately)'])
  expect(read('netflix $12, coffee 3000').draft.items.map((i) => i.item)).toEqual(['Netflix'])
})

test('store, payment and day are picked out of a sentence', () => {
  expect(read('yesterday I spent 10000 on groceries at Mazi by card')).toMatchObject({
    problems: [], draft: { store: 'Mazi', date: '2026-12-27', payment_method: 'card', items: [expect.objectContaining({ item: 'Grocery', line_total: 10000 })] },
  })
  expect(read('coffee 2500 and a sandwich 4000 by card')).toMatchObject({ problems: [], draft: { payment_method: 'card' } })
  expect(read('last night I bought pizza for 12000 with cash').draft).toMatchObject({ date: '2026-12-27', payment_method: 'cash' })
  expect(read('the day before yesterday I spent 5000 on a taxi').draft.date).toBe('2026-12-26')
  expect(read('I spent 5000 in the supermarket').draft.store).toBe('The Supermarket')
  expect(read('I went to KFC with my friends and spent 5000').draft.store).toBe('KFC')
})
test('names that contain small words stay whole', () => {
  expect(read('fish and chips 7000 at House for Bread')).toMatchObject({ problems: [], draft: { store: 'House For Bread', items: [expect.objectContaining({ item: 'Fish And Chips' })] } })
  expect(read('bread 500 at House of Burger').draft.store).toBe('House Of Burger')
  expect(read('tea 1000 at Cafe 11')).toMatchObject({ problems: [], draft: { store: 'Cafe 11' } })
  expect(read('3 coffees at Cafe 11')).toMatchObject({ problems: ['3 coffees at Cafe 11'], draft: { store: 'Cafe 11', items: [] } })
  expect(read('bread 500 at Dr. Burger')).toMatchObject({ problems: [], draft: { store: 'Dr. Burger' } })
})

test.each([
  ['I spent 5000', ['I spent 5000']],                                   // on what?
  ['I bought bread', ['I bought bread']],                               // for how much?
  ['I bought 3 coffees', ['I bought 3 coffees']],                       // 3 is not a price
  ['3 coffees', ['3 coffees']],
  ['I spent 5000 5000 on taxi', ['I spent 5000 5000 on taxi']],
  ['taxi 5000 and I spent 3000', ['I spent 3000']],
  ['I spent 10000 at Mazi, bread 500 and cheese 3000', ['I spent 10000 at Mazi']], // the lines don't add up to it
  ['bread 500, cheese 3000, total 9000', ['total 9000']],
  // not spending
  ['I received 50000 from dad', ['I received 50000 from dad']],
  ['received 50000 from dad', ['received 50000 from dad']],
  ['I got 50000 from dad', ['I got 50000 from dad']],
  ['I got paid 50000 at work', ['I got paid 50000 at work']],
  ['my brother gave me 50000', ['my brother gave me 50000']],
  ["I didn't buy bread for 500", ["I didn't buy bread for 500"]],
  ['I want to buy a phone for 200000', ['I want to buy a phone for 200000']],
])('reported, not guessed: %s', (text, problems) => {
  expect(read(text).problems).toEqual(problems)
})
test('a half-typed sentence that only names a place shows no error', () => {
  expect(read('I went to KFC')).toMatchObject({ problems: [], draft: { store: 'KFC', items: [] } })
})

test.each([
  ['taxi 5 alf', '1 pc Taxi 5000'],
  ['I spent 25 alf on lunch', '1 pc Lunch 25000'],
  ['taxi 5 ألف', '1 pc Taxi 5000'],
])('thousands said the Iraqi way: %s', (text, want) => { expect(items(text)).toEqual([want]) })
