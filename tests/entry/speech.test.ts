import { describe, expect, test } from 'vitest'
import { guessCategory } from '../../src/entry/categories'
import { parseEntryText } from '../../src/entry/parseText'

/** What would be saved, as "Taxi 6000 + 3 Coffee each2000 at KFC", or "no" when it can't be added. */
function read(text: string): string {
  const { draft, problems } = parseEntryText(text, { today: '2026-12-28', categoryFor: (n) => guessCategory(n, new Map()) })
  if (problems.length > 0 || draft.items.length === 0) return 'no'
  const lines = draft.items.map((i) => [
    i.quantity !== 1 || i.unit !== 'pc' ? `${i.quantity}${i.unit === 'pc' ? '' : i.unit} ` : '', i.item, ` ${draft.currency === 'USD' ? '$' : ''}${i.line_total ?? `each${i.unit_price}`}`,
  ].join(''))
  return [lines.join(' + '), draft.store && `at ${draft.store}`, draft.date?.slice(5), draft.payment_method].filter(Boolean).join(' ')
}
const each = (cases: [string, string][]) => test.each(cases)('%s => %s', (text, want) => { expect(read(text)).toBe(want) })

describe('a corrected price', () => {
  each([
    ['taxi 5000 no 6000', 'Taxi 6000'],
    ['taxi 5000 sorry 6000', 'Taxi 6000'],
    ['taxi 5000 oops 6000', 'Taxi 6000'],
    ['taxi 5000 wait 6000', 'Taxi 6000'],
    ['taxi 5000 actually 6000', 'Taxi 6000'],
    ['taxi 5000 I mean 6000', 'Taxi 6000'],
    ['taxi 5000 no wait 6000', 'Taxi 6000'],
    ['taxi 5000 no I mean 6000', 'Taxi 6000'],
    ['taxi 5000 oh no 6000', 'Taxi 6000'],
    ['taxi 5000 no no no 6000', 'Taxi 6000'],
    ['taxi 5000 or rather 6000', 'Taxi 6000'],
    ['taxi 5000 scratch that 6000', 'Taxi 6000'],
    ['taxi 5000 cancel that 6000', 'Taxi 6000'],
    ['taxi 5000 make it 6000', 'Taxi 6000'],
    ['taxi 5000 change that to 6000', 'Taxi 6000'],
    ['taxi 5000 no it was 6000', 'Taxi 6000'],
    ["taxi 5000 no it's 6000", 'Taxi 6000'],
    ['taxi 5000 no I paid 6000', 'Taxi 6000'],
    ['taxi 5000 no um like 6000', 'Taxi 6000'],
    ['taxi 5000 and no 6000', 'Taxi 6000'],
    ['taxi five thousand no six thousand', 'Taxi 6000'],
    ['5000 no 6000 taxi', 'Taxi 6000'],
    ['I spent 5000, sorry, 6000 on a taxi', 'Taxi 6000'],
    // with commas and full stops
    ['taxi 5,000, no, 6,000', 'Taxi 6000'],
    ['Taxi 5,000. No wait, 6,000.', 'Taxi 6000'],
    ['Taxi, 5,000. Sorry. 6,000.', 'Taxi 6000'],
    // the price isn't right before it, but there is only one
    ['I spent 5000 on a taxi, sorry, 6000', 'Taxi 6000'],
    ['I spent 5000 on a taxi no 6000', 'Taxi 6000'],
    ['5000 on taxi yesterday no 6000 at KFC', 'Taxi 6000 at KFC 12-27'],
    // the day, the place or how it was paid may follow
    ['taxi 5000 no 6000 yesterday', 'Taxi 6000 12-27'],
    ['taxi 5000 no 6000 cash', 'Taxi 6000 cash'],
    ['lunch 5000 no 6000 at KFC', 'Lunch 6000 at KFC'],
    // two in a row
    ['taxi 5000 no 6000 no 7000', 'Taxi 7000'],
    ['taxi 5000, sorry, 6000, sorry, 7000', 'Taxi 7000'],
    ['taxi 5000 no 6000 actually 7000', 'Taxi 7000'],
  ])
})

describe('a corrected price in a list', () => {
  each([
    ['bread 500 no 750, milk 1000, eggs 3000', 'Bread 750 + Milk 1000 + Egg 3000'],
    ['bread 500 no 750 milk 1000 eggs 3000', 'Bread 750 + Milk 1000 + Egg 3000'],
    ['bread 500, milk 1000, no, 1250, eggs 3000', 'Bread 500 + Milk 1250 + Egg 3000'],
    ['bread 500 milk 1000 no 1250 eggs 3000', 'Bread 500 + Milk 1250 + Egg 3000'],
    ['bread 500 milk 1000 eggs 3000 no 3500', 'Bread 500 + Milk 1000 + Egg 3500'],
    ['bread 500 no 750 and milk 1000 no 1250', 'Bread 750 + Milk 1250'],
    // said again with its name
    ['bread 500 milk 1000 no milk 1250', 'Bread 500 + Milk 1250'],
    ['bread 500 milk 1000 actually milk 1250', 'Bread 500 + Milk 1250'],
    ['bread 500 milk 1000 no milk was 1250 eggs 3000', 'Bread 500 + Milk 1250 + Egg 3000'],
    ['bread 500 milk 1000 eggs 3000 no bread 750', 'Bread 750 + Milk 1000 + Egg 3000'],
    ['3 coffees 6000 no 4 coffees 8000', '4 Coffee 8000'],
    ['3 coffees 6000 no coffees 7000', '3 Coffee 7000'],
    ['2 kg of tomatoes 3000 no 3 kg of tomatoes 4500', '3kg Tomato 4500'],
    // which one?
    ['5000 on taxi, 3000 on coffee, no, 4000', 'no'],
    ['milk 1000 bread 500 milk 1000 no milk 1250', 'no'],
  ])
})

describe('corrected in thousands, dollars and prices each', () => {
  each([
    ['taxi 5 no 6 thousand', 'Taxi 6000'],
    ['taxi five no six thousand', 'Taxi 6000'],
    ['5 no 6 thousand on taxi', 'Taxi 6000'],
    ['taxi 20 sorry 30k', 'Taxi 30000'],
    ['taxi 5 thousand no 6', 'no'],
    ['taxi 5 no 6000', 'no'],
    // "twenty five, no, six thousand" may be 26,000
    ['taxi twenty five no six thousand', 'no'],
    ['taxi twenty five thousand no six thousand', 'no'],
    ['taxi 2500 no 600', 'no'],
    ['taxi 5000 no 500', 'Taxi 500'],
    ['taxi 5000 no it was like 6000', 'Taxi 6000'],
    ['taxi 5000 Iraqi dinars no 6000 Iraqi dinars', 'Taxi 6000'],
    ['Netflix $12 no $15', 'Netflix $15'],
    ['Netflix 12 dollars no 15 dollars', 'Netflix $15'],
    ['Netflix 12 dollars no 15', 'Netflix $15'],
    ['Netflix 12 no 15 dollars', 'Netflix $15'],
    ['phone 500 dollars no 600', 'Phone $600'],
    ['Netflix 12 dollars and 50 cents no 13 dollars', 'Netflix $13'],
    ['Netflix 12 dollars no 15000', 'no'],
    ['3 coffees 2000 each no 2500 each', '3 Coffee each2500'],
    ['eggs 30 200 each no 250 each', '30 Egg each250'],
    ['3 coffees 6000 no 2000 each', '3 Coffee each2000'],
    ['3 coffees 2000 each no 7000', 'no'],
    ['bread 3 x 250 no 500', '3 Bread each500'],
    ['3 no 4 coffees 8000', '4 Coffee 8000'],
    ['2 kilos no 3 kilos of tomatoes 4500', '3kg Tomato 4500'],
    ['tomatoes 1000 a kilo no 1500 a kilo', 'no'],
  ])
})

describe('a corrected item', () => {
  each([
    ['taxi sorry bus 5000', 'Bus 5000'],
    ['taxi, no, bus 5000', 'Bus 5000'],
    ['taxi no wait bus 5000', 'Bus 5000'],
    ['I took a taxi I mean a bus for 5000', 'Bus 5000'],
    ['I spent 5000 on a taxi, sorry, a bus', 'Bus 5000'],
    ['bread 500 milk sorry eggs 3000', 'Bread 500 + Egg 3000'],
    ['fried chicken sorry fried rice 7000', 'Fried Rice 7000'],
    ['coffee sorry large coffee 3000', 'Large Coffee 3000'],
    ['lunch at Mazi sorry at Saray 8000', 'Lunch 8000 at Saray'],
    ['taxi 5000 yesterday sorry today', 'Taxi 5000 12-28'],
    // the same price again: only the name was wrong
    ['taxi 5000 no bus 5000', 'Bus 5000'],
    ['bread 500, taxi 5000, sorry, bus 5000', 'Bread 500 + Bus 5000'],
    // one more thing, or instead of the last one?
    ['taxi 5000 no bus 6000', 'no'],
    ['taxi 5000 sorry bus 6000', 'no'],
    ['taxi 5000 I mean bus 6000', 'no'],
    ['taxi 5000 scratch that bus 6000', 'no'],
    // how much of the name?
    ['red shirt sorry blue 20000', 'no'],
    ['bread and red shirt sorry blue 20000', 'no'],
    ['taxi no bus 5000', 'no'],
  ])
})

test.each([
  'taxi 5000 no', 'taxi 5000 sorry', 'taxi 5000 no wait', 'taxi 5000 scratch that', 'taxi 5000 I mean', 'taxi 5000 no 6', 'taxi 5000 no thanks',
  'taxi 5000 not 6000', 'taxi 6000 not 5000', 'taxi not 5000 6000', 'taxi 5000 no not 5000 6000', // "no" and "not" sound alike, and mean opposite prices
  'I spent 5000 on taxi no 3000 on lunch', 'I spent 5000 on taxi no I spent 6000 on taxi', 'I spent 5000 on taxi no lunch', 'taxi 5000 no 6000 for lunch', 'taxi 5000 no 6000 lunch',
  'bread 500 no 3 coffees 6000', 'taxi 5000 no 6000 sorry', 'taxi 5000 no 300 taxi 6000', 'taxi no 5000', 'pepsi 1000 no sugar 1000',
  'milk 12500 actually milk 4500', 'I spent 15 thousand on lunch actually 2 thousand', 'I spent 5000 on taxi sorry lunch 8000', 'milk 1000 no milk 3 for 1250',
  'fish and chips wait rice 5000', 'fish and chips 7000 no burger 7000', // the whole name, or only its end?
  'taxi 5000 6000 no 3 coffees 6000', 'lunch 5 pounds sorry taxi 5000', '3 coffees 2000 each no tea 2000', 'phone 500 dollars no laptop 500', 'phone 12 dollars no 15 coffees 20 dollars',
])('not clear what is taken back: %s', (text) => { expect(read(text)).toBe('no') })

describe('words that are part of a name, not a correction or a stop', () => {
  each([
    ['bread 500 no salt bread 750', 'Bread 500 + No Salt Bread 750'],
    ['cola 1000 no sugar cola 1000', 'Cola 1000 + No Sugar Cola 1000'],
    ['bread 500, no sugar cola 1000', 'Bread 500 + No Sugar Cola 1000'],
    ['No Name chips 750', 'No Name Chips 750'],
    ['no sugar cola 1000', 'No Sugar Cola 1000'],
    ['salt bread 500 no salt bread 750', 'no'], // both can be meant
    ['coffee no sugar 2000', 'Coffee No Sugar 2000'],
    ['coffee with no sugar 2000', 'Coffee With No Sugar 2000'],
    ['burger no onions 5000', 'Burger No Onion 5000'],
    ['there was no bus so I took a taxi for 5000', 'Taxi 5000'],
    ['bread 500 actually milk 1000', 'Bread 500 + Milk 1000'],
    ['bread 500 actually milk 500', 'Bread 500 + Milk 500'],
    ['bread 500 actually no sugar cola 1000', 'Bread 500 + No Sugar Cola 1000'],
    ['500 for bread actually 1000 for milk', 'Bread 500 + Milk 1000'],
    ['taxi 5000 coffee actually 2000', 'Taxi 5000 + Coffee 2000'],
    ['tape 1000, correction tape 1000', 'Tape 1000 + Correction Tape 1000'],
    ['taxi 5000 actually', 'Taxi 5000'],
    ['bread 500 correction pen 1000', 'Bread 500 + Correction Pen 1000'],
    ['taxi I mean 5000', 'Taxi 5000'],
    ['I spent 5000 I mean on a taxi', 'Taxi 5000'],
    ['bread 500 makeup 10000', 'Bread 500 + Makeup 10000'],
    ['taxi 5000 waiting 2000', 'Taxi 5000 + Waiting 2000'],
    ['new line of clothes 20000', 'New Line Clothes 20000'],
    ['bread 500 new line of clothes 20000', 'Bread 500 + New Line Clothes 20000'],
    ['bread 500 period pads 3000', 'Bread 500 + Period Pad 3000'],
    ['polka dot dress 25000', 'Polka Dot Dress 25000'],
    ['free coffee 2000', 'Free Coffee 2000'],
    ['tin of tuna 1500', 'Tin Tuna 1500'],
    ['sick leave form 5000', 'Sick Leave Form 5000'],
    ['1/2 chicken 7000', '1/2 Chicken 7000'],
    ['7 Up 1000', '7 Up 1000'],
  ])
})

describe('stops said as words', () => {
  each([
    ['bread 500 comma milk 1000', 'Bread 500 + Milk 1000'],
    ['bread 500 new line milk 1000', 'Bread 500 + Milk 1000'],
    ['bread 500 period milk 1000', 'Bread 500 + Milk 1000'],
    ['bread five hundred full stop milk 1000 full stop', 'Bread 500 + Milk 1000'],
    ['I spent 5000 on a taxi period', 'Taxi 5000'],
  ])
})

describe('dinner and dinar', () => {
  each([
    ['taxi 5000 dinner', 'Taxi 5000'],
    ['taxi 5000 dinner yesterday', 'Taxi 5000 12-27'],
    ['bread 500 dinner, milk 1000 dinner', 'Bread 500 + Milk 1000'],
    ['bread 500 dinner milk 1000 dinner', 'Bread 500 + Milk 1000'],
    ['I spent 5000 dinner on taxi', 'Taxi 5000'],
    ['I paid 5000 dinner for a taxi', 'Taxi 5000'],
    ['taxi 5000 deenar', 'Taxi 5000'],
    // a dinner
    ['5000 dinner', 'Dinner 5000'],
    ['I paid 5000 dinner', 'Dinner 5000'],
    ['I spent 15000 dinner on Friday', 'Dinner 15000 12-25'],
    ['15000 dinner for Ali', 'Dinner Ali 15000'],
    ['bread 500 dinner 8000', 'Bread 500 + Dinner 8000'],
    ['bread 500 dinner for 8000', 'Bread 500 + Dinner 8000'],
    ['taxi 5000 dinner at KFC', 'no'],
    ['taxi 5000 dinner yesterday 12000', 'Taxi 5000 + Dinner 12000 12-27'],
    ['taxi 5000 dinner with Ali 12000', 'Taxi 5000 + Dinner With Ali 12000'],
    ['taxi 5000 dinner KFC 12000', 'Taxi 5000 + Dinner 12000 at KFC'],
    ['1250 soap 1500 dinner', 'Soap 1250 + Dinner 1500'],
    ['2 dinners 12000', '2 Dinner 12000'],
  ])
})

describe('two numbers run together', () => {
  each([
    ['taxi 5003 coffees 6000', 'Taxi 5000 + 3 Coffee 6000'],
    ['taxi 5,003 coffees 6,000 bread 500', 'Taxi 5000 + 3 Coffee 6000 + Bread 500'],
    ['bread 5030 eggs 6000', 'Bread 5000 + 30 Egg 6000'],
    ['taxi 5003 kilos of tomatoes 3000', 'Taxi 5000 + 3kg Tomato 3000'],
    ['bread 7502 milk 2000', 'Bread 7500 + 2 Milk 2000'],
    ['taxi 5003 coffees', 'no'],
    ['cheese 525 grams 4000', '525g Cheese 4000'],
  ])
})

describe('fractions and points', () => {
  each([
    ['lunch 2 1/2 thousand', 'Lunch 2500'],
    ['lunch 2½ thousand', 'Lunch 2500'],
    ['lunch 2 and 1/2 thousand', 'Lunch 2500'],
    ['lunch 2 and a half thousand', 'Lunch 2500'],
    ['lunch 2 1/2', 'Lunch 2500'], // like "lunch 2.5"
    ['rent 1/2 a million', 'Rent 500000'],
    ['1/2 a kilo of cheese 4000', '0.5kg Cheese 4000'],
    ['1/2 of a kilo of cheese 4000', '0.5kg Cheese 4000'],
    ['bread 500 1/2 kilo cheese 4000', 'Bread 500 + 0.5kg Cheese 4000'],
    ['rent 1 point 5 million', 'Rent 1500000'],
    ['lunch two point five thousand', 'Lunch 2500'],
    ['lunch 2 dot 5 thousand', 'Lunch 2500'],
  ])
})

describe('small numbers heard as other words', () => {
  each([
    ['taxi for thousand', 'Taxi 4000'],
    ['I spent for thousand on taxi', 'Taxi 4000'],
    ['taxi to thousand', 'Taxi 2000'],
    ['taxi won thousand', 'Taxi 1000'],
    ['won thousand on gum', 'Gum 1000'],
    ['taxi tree thousand', 'Taxi 3000'],
    ['taxi sex thousand', 'Taxi 6000'],
    ['taxi 5 hundreds', 'Taxi 500'],
    ['water to hundred and fifty', 'Water 250'],
    ['to kilos of tomatoes 3000', '2kg Tomato 3000'],
    ['bread 500 to kilos of tomatoes 3000', 'Bread 500 + 2kg Tomato 3000'],
    // winnings
    ['I won thousand', 'no'],
    ['won thousand from Ali', 'no'],
    ['won 5000', 'no'],
    // "for" may belong to "bought" as well
    ['I bought gum for thousand', 'no'],
    ['I bought gum for a thousand', 'Gum 1000'],
    // "for hundred" is said for "a hundred" too
    ['phone for hundred dollars', 'no'],
    ['phone for hundred thousand', 'no'],
    ['for hundred eggs 60000', '100 Egg 60000'],
    ['I paid 60000 for hundred eggs', '100 Egg 60000'],
  ])
})

describe('a hundred and a thousand without "a"', () => {
  each([
    ['hundred eggs 60000', '100 Egg 60000'],
    ['rent hundred fifty thousand', 'Rent 150000'],
    ['I spent hundred dollars on shoes', 'Shoe $100'],
    ['I spent thousand on gum', 'Gum 1000'],
    ['thousand for gum', 'Gum 1000'],
    ['gum was thousand', 'Gum 1000'],
    ['taxi fine thousand', 'no'], // "five"? It has lost its number.
  ])
})

describe('7 Up is one thing', () => {
  const lines = (text: string) => parseEntryText(text, { today: '2026-12-28', categoryFor: () => 'Other' }).draft.items.map((i) => [i.quantity, i.item, i.line_total])
  test.each([
    ['7 Up 1000', [[1, '7 Up', 1000]]],
    ['I bought 7 up for 1000', [[1, '7 Up', 1000]]],
    ['I spent 1000 on 7 Up', [[1, '7 Up', 1000]]],
    ['bread 500 7 Up 1000', [[1, 'Bread', 500], [1, '7 Up', 1000]]],
    ['seven up 1000', [[1, 'Seven Up', 1000]]],
    ['2 7 Up 2000', [[2, '7 Up', 2000]]],
    ['7 cups 7000', [[7, 'Cup', 7000]]],
  ])('%s', (text, want) => { expect(lines(text)).toEqual(want) })
})

test.each([
  'I took 100,000 out of the bank', 'took 100,000 out of the bank', 'I took 100k out of the ATM', 'I took a hundred thousand dinars out of my account', 'I took 100,000 in cash out of the bank',
  'I took 100,000 out', 'I got 100,000 out of the bank', 'I took out 100,000 from the bank', 'I took money out of the bank, 100,000', 'I took 100,000 out of my savings for rent', 'I took 100,000 from the bank for rent',
  'I went to the bank and took out 100,000', 'I went to the ATM, 100,000', 'cash from the ATM 100,000', 'ATM 100,000', 'cash withdrawal 100,000', 'withdrawal 100,000', 'I took $100 out of the bank',
  'I took 100,000 out of the bank and spent 5000 on a taxi',
])('cash from the bank is not spending: %s', (text) => { expect(read(text)).toBe('no') })
describe('paid at the bank or for going out', () => {
  each([
    ['ATM fee 1000', 'ATM Fee 1000'],
    ['withdrawal fee 1000', 'Withdrawal Fee 1000'],
    ['I paid 5000 at the bank', 'Bank 5000 at The Bank'],
    ['I took a taxi out of town for 5000', 'Taxi Out Town 5000'],
    ['I took out lunch for 8000', 'Lunch 8000'],
  ])
})

describe('clock times are left out', () => {
  each([
    ['taxi 5000 at 3 PM', 'Taxi 5000'],
    ["lunch 8000 at two o'clock", 'Lunch 8000'],
    ['at 8:30 I bought a coffee for 3000', 'Coffee 3000'],
    ['lunch at 2 PM 8000', 'Lunch 8000'],
    ['coffee 3000 at 9 in the morning', 'Coffee 3000'],
  ])
})

describe('commas at pauses', () => {
  each([
    ['Bread 500 milk, 1000 taxi, 5000', 'Bread 500 + Milk 1000 + Taxi 5000'],
    ['tomatoes 2 kilos, 3000 bread, 500', '2kg Tomato 3000 + Bread 500'],
    // numbers on both sides of a comma are two numbers
    ['water 250, thousand island sauce 1250', 'no'],
    ['bread, five hundred, fifty eggs 6000, milk', 'no'],
    ['milk, 3 breads 1500', 'no'],
    // a new sentence starts here, and it isn't about spending
    ['taxi 5000, sold phone 100000', 'no'],
    ['lunch 5000, cancel gym 20000', 'no'],
    ['lunch 5000, budget 20000', 'no'],
    ['taxi 5000, and actually sold my phone for 100000', 'no'],
    ['lunch 5000, how much 20000', 'no'],
    ['gas, six pack and pepsi for 2500', 'no'],
    // a price is missing, so nothing may slide to the next name
    ['bread, 500, milk, 1000, eggs', 'no'],
    ['5000 taxi, 3000', 'no'],
    ['lunch, 5000, taxi', 'no'],
  ])
})

describe('a pause between how much and what', () => {
  each([
    ['2 kg, tomatoes 3000', '2kg Tomato 3000'],
    ['2 kg, tomatoes, 3000', '2kg Tomato 3000'],
    ['bread 500, 2 kg, tomatoes 3000', 'Bread 500 + 2kg Tomato 3000'],
    ['apples 2 kg, tomatoes 3000', 'no'],
    ['apples, 2 kg, tomatoes 3000', 'no'],
  ])
})

describe('found in the last check', () => {
  each([
    ['last month rent 200000', 'Last Month Rent 200000'],
    ['last month electricity bill 18000', 'Last Month Electricity Bill 18000'],
    ['bread 500, last month rent 200000', 'Bread 500 + Last Month Rent 200000'],
    ['last week taxi 5000', 'no'], // which day?
    ['last month I paid rent 200000', 'no'],
    ['last month paid rent 200000', 'no'],
    ['lunch at thousand', 'no'], // 1000 or 8000?
    ['lunch ate thousand', 'Lunch 8000'],
    ['10 eggs at a thousand each', '10 Egg each1000'],
    ['a shirt for 25,002 pairs of socks for 4000', 'Shirt 25000 + 2 Pair Sock 4000'],
    ['taxi for 5003 coffees for 6000', 'Taxi 5000 + 3 Coffee 6000'],
  ])
})

describe('names that dictation mishears', () => {
  each([
    ['Launch at KFC 8000', 'Lunch 8000 at KFC'],
    ['launch 8000', 'Lunch 8000'],
    ['launch KFC 8000', 'Lunch 8000 at KFC'],
    ['bread 500 launch 8000', 'Bread 500 + Lunch 8000'],
    ['I spent 8000 on launch', 'Lunch 8000'],
    ['two launches 8000', '2 Lunch 8000'],
    ['boat launch 8000', 'Boat Launch 8000'],
    ['launch party 8000', 'Launch Party 8000'],
    ['I spent 14,000 on groceries at car for', 'Grocery 14000 at Carrefour'],
    ['groceries at car for 14000', 'Grocery 14000 at Carrefour'],
    ['groceries at car for for 14000', 'Grocery 14000 at Carrefour'],
    ['groceries at Car 4 14000', 'Grocery 14000 at Carrefour'],
    ['I went to care for and spent 14000 on groceries', 'Grocery 14000 at Carrefour'],
    ['groceries 14,000 from car four', 'Grocery 14000 at Carrefour'],
    ['groceries 14,000 at car for yesterday', 'Grocery 14000 at Carrefour 12-27'],
    ['car for 200000', 'Car 200000'],
    ['groceries at car for thousand', 'Grocery 4000 at Car'],
    ['petrol for the car for 60000', 'Petrol Car 60000'],
  ])
})
