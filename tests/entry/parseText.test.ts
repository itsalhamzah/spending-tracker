import { describe, expect, test } from 'vitest'
import { guessCategory } from '../../src/entry/categories'
import { parseDebtText } from '../../src/entry/parseDebt'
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

test.each([
  ['milk 1.5', 'Milk 1500'], ['yogurt 1.25', 'Yogurt 1250'], ['fuel 27.5', 'Fuel 27500'], ['lunch 2.5', 'Lunch 2500'], ['coffee 0.5', 'Coffee 500'], ['milk 1,5', 'Milk 1500'], ['milk ١٫٥', 'Milk 1500'], ['milk ١,٥', 'Milk 1500'],
  ['milk 1.5 IQD', 'Milk 1500'], ['milk 1.5k', 'Milk 1500'], ['milk 2.5 thousand', 'Milk 2500'], ['coffee 3.000', 'Coffee 3000'], ['coffee ٣٫٠٠٠', 'Coffee 3000'], ['lunch 23,500.00 IQD', 'Lunch 23500'],
  ['I bought milk for 1.5', 'Milk 1500'], ['I spent 2.5 on lunch', 'Lunch 2500'], ['I paid 1.5 for milk', 'Milk 1500'], ['lunch was 2.5', 'Lunch 2500'], ['3 coffees 4.5', '3 Coffee 4500'],
  ['milk 1.5, bread 0.5', 'Milk 1500 + Bread 500'], ['milk 1.5 bread 2.5', 'Milk 1500 + Bread 2500'], ['milk 1.5\nbread 2.5\ntotal 4.0', 'Milk 1500 + Bread 2500'],
  ['2.5 kg tomato 3000', '2.5 Tomato 3000'], ['2.5 tomato 3000', '2.5 Tomato 3000'], ['tomato 2.5 kg 3000', '2.5 Tomato 3000'], ['at Mazi 2.5 tomato 3000', '2.5 Tomato 3000'], ['1.5 kg meat 27.5', '1.5 Meat 27500'],
])('a decimal in dinars is thousands, unless it measures something: %s', (text, want) => {
  expect(read(text)).toMatchObject({ problems: [], draft: { currency: 'IQD' } })
  expect(lines(text).map(([name, quantity, , , total]) => `${quantity === 1 ? '' : `${quantity} `}${name} ${total}`).join(' + ')).toBe(want)
})
test('a decimal in dollars stays as it is, and one that can be read two ways is reported', () => {
  expect(read('milk $1.5')).toMatchObject({ problems: [], draft: { currency: 'USD', items: [{ line_total: 1.5 }] } })
  expect(read('eggs 30 0.25 each').draft.items).toMatchObject([{ quantity: 30, unit_price: 250 }])
  for (const text of ['1.5 milk', 'lunch 500.00']) expect(read(text)).toMatchObject({ problems: [text], draft: { items: [] } })
  expect(read('taxi 1,0000')).toMatchObject({ problems: ['1,0000 (1,000 or 10,000?)'], draft: { items: [] } })
})

test('the same in debts', () => {
  for (const said of ['1.5', '1,5', '١٫٥', '1.5k', '1.5 thousand', '1.500']) expect(parseDebtText(`I lent Ali ${said}`, { today: '2026-12-28' })).toMatchObject({ amount: 1500, currency: 'IQD' })
  expect(parseDebtText('I lent Ali $1.5', { today: '2026-12-28' })).toMatchObject({ amount: 1.5, currency: 'USD' })
})
test('a currency right after a colon', () => {
  expect(read('taxi: IQD 5,000, the market: shampoo: IQD 3,000')).toMatchObject({ problems: [], draft: { items: [{ item: 'Taxi', line_total: 5000 }, { item: 'Shampoo', line_total: 3000 }] } })
  expect(read('Mazi: IQD 5,000 for bread')).toMatchObject({ problems: [], draft: { store: 'Mazi', items: [{ item: 'Bread', line_total: 5000 }] } })
})

test.each([
  'income 500000', 'my income is 500,000', 'monthly income 500000', 'income from the shop 50000', 'wage 50000', 'wages: 50000', 'my wage was 50000', 'allowance 20000', 'my allowance 20000', 'I got my allowance, 20000',
  'pocket money 20000', 'I had 20000 pocket money', 'profit', 'profit 50000', 'profit from selling my phone 50000', 'bonus 50000', 'I got a bonus of 50,000', 'scholarship 100000', 'savings 50000',
  'I was paid 300,000 for a project', 'we were paid 300,000', '50000 from dad', '50000 from a friend', 'money from dad 50000', 'gift from dad 50000',
  'need to pay rent 300,000', 'need 300,000 for rent', 'must pay rent 300,000', 'gotta buy bread 500', 'to buy: milk 1000, bread 500', 'to pay rent 300,000', 'rent due 300,000',
])('money that was not spent is refused: %s', (text) => { expect(read(text).problems).not.toEqual([]) })
test.each([
  ['income tax 50000', 'Income Tax', 50000], ['bonus card 5000', 'Bonus Card', 5000], ['bonus pack 3000', 'Bonus', 3000], ['paid wages 50000', 'Wage', 50000], ["I paid the cleaner's wage 50000", "Cleaner's Wage", 50000],
  ['gave my brother an allowance 20000', 'Brother Allowance', 20000], ['pocket knife 5000', 'Pocket Knife', 5000], ['profit protein bar 2000', 'Profit Protein Bar', 2000], ['savings account fee 5000', 'Saving Account Fee', 5000],
  ['I paid 300,000 for rent', 'Rent', 300000], ['paid 300,000 for a project', 'Project', 300000], ['I paid the rent due 300,000', 'Rent Due', 300000], ['gift for dad 50000', 'Gift Dad', 50000], ['5000 from KFC', 'KFC', 5000],
  ['money transfer fee 5000', 'Money Transfer Fee', 5000], ['I had to pay 5000 for parking', 'Parking', 5000],
])('what only sounds like it is still bought: %s', (text, item, line_total) => {
  expect(read(text)).toMatchObject({ problems: [], draft: { items: [{ item, line_total }] } })
})

describe('a place with its own price beside something else', () => {
  test.each(['KFC 9000 taxi 4000', 'KFC 9000 and taxi 4000', 'KFC 9.0 taxi 4.0'])('%s', (text) => {
    expect(read(text)).toMatchObject({ problems: [], draft: { store: 'KFC', items: [{ item: 'KFC', quantity: 1, line_total: 9000 }, { item: 'Taxi', quantity: 1, line_total: 4000 }] } })
  })
  test('in another order', () => {
    expect(read('taxi 4000 KFC 9000')).toMatchObject({ problems: [], draft: { store: 'KFC', items: [{ item: 'Taxi', line_total: 4000 }, { item: 'KFC', line_total: 9000 }] } })
    expect(read('lunch KFC 9000 taxi 4000')).toMatchObject({ problems: [], draft: { store: 'KFC', items: [{ item: 'Lunch', line_total: 9000 }, { item: 'Taxi', line_total: 4000 }] } })
    expect(read('KFC 9000 burger 1000 pepsi')).toMatchObject({ problems: [], draft: { store: 'KFC', items: [{ item: 'Burger', line_total: 9000 }, { item: 'Pepsi', line_total: 1000 }] } })
  })
  test('the place may be what the rest comes to', () => {
    for (const text of ['KFC 9000 burger 6000 pepsi 3000', 'KFC 9000, burger 6000, pepsi 3000']) expect(read(text).problems).toEqual(['KFC 9000 (is this the total of the others?)'])
    expect(read('KFC 9000, burger 5000, pepsi 3000').problems).toEqual([])
  })
  test('a weight is no price', () => {
    expect(read('KFC: 500g cheese was 12,500')).toMatchObject({ problems: [], draft: { store: 'KFC', items: [{ item: 'Cheese', quantity: 500, unit: 'g', line_total: 12500 }] } })
    expect(read('KFC 9000 burger and pepsi 3000')).toMatchObject({ problems: [], draft: { store: 'KFC', items: [{ item: 'Burger', line_total: 9000 }, { item: 'Pepsi', line_total: 3000 }] } })
  })
  test.each(['9000 taxi 4000', '300 eggs 60000', '300 eggs 200 each', 'I spent 5000 on 9000 taxi'])('250 or more is never a count: %s', (text) => {
    expect(read(text)).toMatchObject({ problems: [text], draft: { items: [] } })
  })
  test('but it can be a weight', () => {
    expect(lines('500 g cheese 4000')).toEqual([['Cheese', 500, 'g', null, 4000, 'Groceries']])
    expect(lines('249 eggs 60000')).toEqual([['Egg', 249, 'pc', null, 60000, 'Groceries']])
  })
})

describe('one entry has one shop and one day', () => {
  const problems = (text: string) => parseEntryText(text, { today: '2026-12-01', categoryFor: (n) => guessCategory(n, new Map()), places: ['Mazi', 'Corner Shop', 'Careem'] }).problems
  test.each([
    'At KFC burger 5000, at Starbucks coffee 3000', 'burger 5000 from KFC and coffee 3000 from Starbucks', 'I spent 9000 at KFC and 5000 at Starbucks', 'lunch 8000 at KFC, 3000 at Starbucks',
    'KFC: burger 5000\nStarbucks: coffee 3000', 'KFC\nburger 5000\nStarbucks\ncoffee 3000', 'KFC, burger 5000, Starbucks, coffee 3000', 'KFC burger 5000 Starbucks coffee 3000', 'KFC burger 5000 and Starbucks coffee 3000',
    'burger 5000 KFC, coffee 3000 Starbucks', 'KFC 9000 Starbucks 5000', 'KFC 9000 and Starbucks 5000', 'mazi bread 500, Starbucks coffee 3000', 'Mazi: bread 500\nStarbucks: coffee 3000',
    'I went to KFC and bought a burger for 9000. Then coffee at Starbucks for 5000.', 'burger 5000 from KFC, then Starbucks coffee 3000', 'I bought a burger for 5000 from KFC and at Starbucks I bought coffee for 3000',
    'I bought a burger for 5000 from KFC and Starbucks I bought a coffee for 3000', 'mazi fuel 5000, at Starbucks, coffee 3000',
  ])('two shops: %s', (text) => { expect(problems(text)).toEqual(['Starbucks (add each shop separately)']) })
  test.each([
    ['burger 5000 at KFC, pepsi 1000 at KFC', 'KFC'], ['burger 5000 at KFC, pepsi 1000 from the kfc', 'KFC'], ['KFC: burger 5000, pepsi 1000 at KFC', 'KFC'], ['KFC\nburger 5000\npepsi 1000 at KFC', 'KFC'],
    ['bread 500 at Mazi, milk 1000 at Mazi Market', 'Mazi Market'], ['At Family Mall shirt 20000, shoes 45000 at the mall', 'Family Mall'], ['mazi bread 500, milk 1000 mazi', 'Mazi'],
    ['I went to the mall and ate at KFC for 8000', 'KFC'], ['taxi 5000, I went to the mall and ate at KFC for 8000', 'KFC'], ['lunch 8000 at KFC at the mall, taxi 4000', 'The Mall'], ['KFC 12000, Talabat', 'Talabat'], ['I ordered KFC from Talabat for 12,000', 'Talabat'], ['KFC 9000, careem 4000', null], ['KFC 9000, Starbucks 5000', null], ['KFC 9000 and taxi 4000 from Talabat', 'Talabat'],
    ['took a taxi from home for 4000 and had lunch at KFC for 8000', 'KFC'], ['lunch 8000 at KFC, taxi from the airport 20000', 'KFC'], ['coffee at work 2000, lunch at KFC 8000', 'KFC'], ['lunch 8000 at KFC, taxi 5000 in Erbil', 'KFC'],
  ])('one shop: %s', (text, store) => {
    expect(problems(text)).toEqual([])
    expect(read(text.replace(/mazi/g, 'at Mazi')).draft.store).toBe(store)
  })
  test.each([
    'yesterday I bought bread 500, this morning milk 1000', 'bread 500 yesterday, milk 1000 today', 'on Friday lunch 8000, on Saturday dinner 9000', 'two days ago lunch 8000\nyesterday lunch 9000',
  ])('two days: %s', (text) => { expect(problems(text)).toEqual(['two days (add each day separately)']) })
  test.each([
    'yesterday bread 500, milk 1000 yesterday', 'yesterday morning bread 500, yesterday evening milk 1000', 'this morning bread 500, tonight dinner 9000', 'on Monday lunch 8000, yesterday dinner 9000',
  ])('one day: %s', (text) => { expect(problems(text)).toEqual([]) })
})
