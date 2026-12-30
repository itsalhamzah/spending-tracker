import { describe, expect, test } from 'vitest'
import { guessCategory } from '../../src/entry/categories'
import { parseEntryText } from '../../src/entry/parseText'

// "Taxi 7" means 7,000 and is saved without a question, so a short price must never vanish into a name. The reader gives it as
// typed; the entry box makes it thousands.
const read = (text: string) => parseEntryText(text, { today: '2026-12-28', categoryFor: (name) => guessCategory(name, new Map()), places: ['Mazi'] })
const items = (text: string) => read(text).draft.items.map((i) => `${i.quantity === 1 && i.unit === 'pc' ? '' : `${i.quantity} ${i.unit} `}${i.item} ${i.line_total ?? `${i.unit_price} each`}`)

describe('several short prices with nothing between them', () => {
  test.each([
    ['taxi 7 milk 3', ['Taxi 7', 'Milk 3']],
    ['meat 18 rice 6 oil 4', ['Meat 18', 'Rice 6', 'Oil 4']],
    ['taxi 7 milk 3 at Mazi', ['Taxi 7', 'Milk 3']],
    ['yesterday taxi 7 milk 3', ['Taxi 7', 'Milk 3']],
    ['lunch 9 at KFC taxi 4', ['Lunch 9', 'Taxi 4']],
    ['taxi was 7 milk was 3', ['Taxi 7', 'Milk 3']],
    ['taxi ٧ milk ٣', ['Taxi 7', 'Milk 3']],
    ['taxi for 7 milk for 3', ['Taxi 7', 'Milk 3']],
    ['taxi 7 milk 2.5', ['Taxi 7', 'Milk 2500']],
    ['lunch 12500 taxi 5', ['Lunch 12500', 'Taxi 5']],
    ['taxi 7 generator 10 amp 80', ['Taxi 7', 'Generator 10 Amp 80']],
    ['cafe 12 taxi 4', ['Cafe 12', 'Taxi 4']],
    ['taxi 7 day cream 3', ['Taxi 7', 'Day Cream 3']],
    ['taxi7 milk 3', ['Taxi 7', 'Milk 3']],
    ['taxi 7milk 3', ['Taxi 7', 'Milk 3']],
    ['taxi 7-milk 3', ['Taxi 7', 'Milk 3']],
  ])('%s', (text, want) => {
    expect(items(text)).toEqual(want)
    expect(read(text).problems).toEqual([])
  })
})

describe('numbers that say how many, or belong to the name, are no prices', () => {
  test.each([
    ['a box of 30 eggs 6', ['Box 30 Egg 6']],
    ['iphone 15 case 10', ['Iphone 15 Case 10']],
    ['generator 10 amp 80', ['Generator 10 Amp 80']],
    ['internet 30 days 35', ['Internet 30 Day 35']],
    ['generator 10 amp 80000', ['Generator 10 Amp 80000']],
    ['3 coffees at 2 each', ['3 pc Coffee 2 each']],
    ['eggs 30 at 200 each', ['30 pc Egg 200 each']],
    ['lunch 8 at Cafe 11', ['Lunch 8']],
    ['hotel 1 night 60', ['Hotel 1 Night 60']],
    ['taxi to 60 street 5', ['Taxi 60 Street 5']],
    ['wire 2.5 mm 15', ['Wire 2.5 Mm 15']],
    ['panadol 500 mg 2', ['Panadol 500 Mg 2']],
    ['cinema 2 tickets 16000', ['Cinema 2 Ticket 16000']],
    ['airpods 50', ['Airpod 50']],
    ['samsung 200', ['Samsung 200']],
    ['cafe 5', ['Cafe 5']],
    ['at Mazi 2 milk 2500', ['2 pc Milk 2500']],
    ['2 burgers 2 pepsi 14000', ['2 pc Burger 2 Pepsi 14000']],
    ['lunch 3 shawarma 9000', ['Lunch 3 Shawarma 9000']],
    ['cable 2 meters 4000\ntaxi 7', ['Cable 2 Meter 4000', 'Taxi 7']],
    ['internet 50 mbps 45000', ['Internet 50 Mbp 45000']],
    ['burger and 2 pepsi 9', ['Burger And 2 Pepsi 9']],
  ])('%s', (text, want) => {
    expect(items(text)).toEqual(want)
    expect(read(text).problems).toEqual([])
  })
})

const LINE = '(what was this for? Put each thing on its own line)'
test.each([
  ['taxi 7 milk 3000', `7 ${LINE}`], // 7 milks, or 7,000?
  ['eggs 6 bread 500', `6 ${LINE}`],
  ['tomato for 6 rice for 14000', `6 ${LINE}`], ['coffee 38 haircut for 33500', `38 ${LINE}`], ['wall paint 25 fuel 36500, taxi 5', `25 ${LINE}`],
  ['30 eggs 6 bread 500', `6 ${LINE}`],
  ['dinner 2 burgers 14', `2 ${LINE}`],
  ['taxi 7/milk 3', `taxi 7/milk 3 ${LINE}`],
  ['taxi 25 dec 5', 'taxi 25 dec 5 (which day?)'], // 25,000 on the 5th, or 5,000 on the 25th?
  ['eggs 6/12 5000', `eggs 6/12 5000 ${LINE}`],
  ['taxi 7 at Mazi burger 3000', `7 ${LINE}`],
  ['burger 2 pepsi 8000', `2 ${LINE}`],
  ['KFC 9 taxi 4', `9 ${LINE}`],
  ['30 eggs 6 bread 1', `6 ${LINE}`],
  ['2 burgers 2 pepsi 14', `2 ${LINE}`],
  ['huawei 9 case 5', `9 ${LINE}`],
  ['taxi 7 tickets 16', `7 ${LINE}`],
  ['cinema 2 tickets 16', `2 ${LINE}`],
  ['I spent 5 at KFC and 3 on a taxi', `3 ${LINE}`],
  ['eggs 30 at 6', `6 ${LINE}`],
  ['taxi 7 milk 3 dollars', `7 ${LINE}`],
  ['taxi 5 correction 6', `5 ${LINE}`],
  ['burger 2 14 fries 3', 'burger 2 14 fries 3'],
  ['eggs 30 for 6 milk 2', 'eggs 30 for 6 milk 2'],
  ['taxi 7 3 coffees 6', 'taxi 7 3 coffees 6'],
  ['iphone 15', 'iphone 15 (how much was it?)'],
  ['shoes size 42', 'shoes size 42 (how much was it?)'],
  ['December 25', 'December 25'],
  ['taxi 5003 coffees 6', 'taxi 5003 coffees 6'],
  ['3 coffees', '3 coffees'],
])('not added, because it can mean something else: %s', (text, problem) => {
  expect(read(text).problems).toEqual([problem])
})

test('things he bought before can stand in a row too', () => {
  const text = 'taxi 7 zorblat 3'
  expect(read(text).problems).toEqual([`7 ${LINE}`])
  const knowing = parseEntryText(text, { today: '2026-12-28', categoryFor: (name) => guessCategory(name, new Map()), bought: (name) => name === 'Zorblat' })
  expect(knowing.draft.items.map((i) => [i.item, i.line_total])).toEqual([['Taxi', 7], ['Zorblat', 3]])
  expect(knowing.problems).toEqual([])
})
