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
  ])('%s', (text, want) => {
    expect(items(text)).toEqual(want)
    expect(read(text).problems).toEqual([])
  })
})

describe('numbers that say how many, or belong to the name, are no prices', () => {
  test.each([
    ['30 eggs 6 bread 1', ['30 pc Egg 6', 'Bread 1']],
    ['taxi 7 3 coffees 6', ['Taxi 7', '3 pc Coffee 6']],
    ['taxi 7 2 kg tomato 3', ['Taxi 7', '2 kg Tomato 3']],
    ['milk 2 kg 3 bread 2', ['2 kg Milk 3', 'Bread 2']],
    ['a box of 30 eggs 6', ['Box 30 Egg 6']],
    ['iphone 15 case 10', ['Iphone 15 Case 10']],
    ['generator 10 amp 80', ['Generator 10 Amp 80']],
    ['internet 30 days 35', ['Internet 30 Day 35']],
    ['generator 10 amp 80000', ['Generator 10 Amp 80000']],
    ['taxi 7 water 12 bottles 3', ['Taxi 7', 'Water 12 Bottle 3']],
    ['3 coffees at 2 each', ['3 pc Coffee 2 each']],
    ['eggs 30 at 200 each', ['30 pc Egg 200 each']],
    ['lunch 8 at Cafe 11', ['Lunch 8']],
  ])('%s', (text, want) => {
    expect(items(text)).toEqual(want)
    expect(read(text).problems).toEqual([])
  })
})

test.each([
  ['taxi 7 milk 3000', '7 (what was this for?)'], // 7 milks, or 7,000?
  ['burger 2 pepsi 8000', '2 (what was this for?)'],
  ['KFC 9 taxi 4', '9 (what was this for?)'],
  ['I spent 5 at KFC and 3 on a taxi', '3 (what was this for?)'],
  ['eggs 30 at 6', '6 (what was this for?)'],
  ['taxi 7 milk 3 dollars', '7 (what was this for?)'],
  ['iphone 15', 'iphone 15 (how much was it?)'],
  ['shoes size 42', 'shoes size 42 (how much was it?)'],
  ['December 25', 'December 25'],
  ['taxi 5 correction 6', 'correction 6'],
  ['taxi 5003 coffees 6', 'taxi 5003 coffees 6'],
  ['3 coffees', '3 coffees'],
])('not added, because it can mean something else: %s', (text, problem) => {
  expect(read(text).problems).toEqual([problem])
})
