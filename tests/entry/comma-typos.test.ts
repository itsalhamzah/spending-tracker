import { expect, test } from 'vitest'
import { guessCategory } from '../../src/entry/categories'
import { parseDebtText } from '../../src/entry/parseDebt'
import { parseEntryText } from '../../src/entry/parseText'

const read = (text: string) => parseEntryText(text, { today: '2026-12-28', categoryFor: (name) => guessCategory(name, new Map()) })
const said = (text: string) => read(text).draft.items.map((i) => `${i.quantity === 1 && i.unit === 'pc' ? '' : `${i.quantity} ${i.unit} `}${i.item} ${i.line_total ?? `${i.unit_price} each`}`).join(' + ')

test.each([
  ['taxi 40,00', '40,00 (4,000 or 40,000?)'], ['40,00 taxi', '40,00 (4,000 or 40,000?)'], ['I spent 40,00 on a taxi', '40,00 (4,000 or 40,000?)'], ['40,00 taxi 5000', '40,00 (4,000 or 40,000?)'],
  ['lunch 12,50', '12,50 (1,250 or 12,500?)'], ['gum 5,00', '5,00 (500 or 5,000?)'], ['rent 50,0', '50,0 (500 or 50,000?)'], ['taxi 1,23', '1,23 (123 or 1,230?)'],
  ['taxi 4,0000', '4,0000 (4,000 or 40,000?)'], ['taxi 40,00,0', '40,00,0 (40,000?)'], ['rent 1,00,000', '1,00,000 (100,000?)'],
  ['bread 500,3 milk 2000', '500,3 (500 or 500,300?)'], ['bread 500,3 kg tomato 3000', '500,3 (500 or 500,300?)'],
  ['taxi 40,00 IQD', '40,00 (4,000 or 40,000?)'], ['bread 3 x 2,50', '2,50 (250 or 2,500?)'], ['3 coffees 2,00 each', '2,00 (200 or 2,000?)'],
  // Arabic digits, with either comma and the Arabic mark for thousands
  ['taxi ٤٠,٠٠', '٤٠,٠٠ (4,000 or 40,000?)'], ['taxi ٤٠٬٠٠', '٤٠٬٠٠ (4,000 or 40,000?)'],
  ['netflix $1,5', '1,5 ($1.50 or $15.00?)'], ['phone $4,0000', '4,0000'], ['phone $1.250,00', '1.250,00'],
  ['I lent Ali 40,00', '40,00 (4,000 or 40,000?)'],
])('a comma in the wrong place is not guessed: %s', (text, problem) => {
  expect(read(text).problems).toEqual([problem])
  expect(parseDebtText(text, { today: '2026-12-28' })).toBeNull()
})

test('nothing with that price is handed on, and the rest is', () => {
  expect(said('taxi 40,00')).toBe('')
  expect(said('taxi 40,00\nmilk 1000')).toBe('Milk 1000')
  expect(read('taxi 40,00 milk 1000').problems).toEqual(['40,00 (4,000 or 40,000?)'])
})

test.each([
  ['taxi 40,000', 'Taxi 40000'], ['rent 1,250,000', 'Rent 1250000'], ['taxi ٤٠٬٠٠٠', 'Taxi 40000'],
  // a decimal comma, as with a dot
  ['milk 1,5', 'Milk 1500'], ['milk 1,25', 'Milk 1250'], ['fuel 27,5', 'Fuel 27500'], ['gum 0,50', 'Gum 500'], ['milk 1,5k', 'Milk 1500'], ['milk ١,٥', 'Milk 1500'],
  ['2,5 kg tomato 3000', '2.5 kg Tomato 3000'], ['tomato 2,50 kg 3000', '2.5 kg Tomato 3000'], ['netflix $12,50', 'Netflix 12.5'], ['fuel 40.00', 'Fuel 40000'],
  ['bread 500,milk 1000', 'Bread 500 + Milk 1000'], ['taxi 5,003 coffees 6,000', 'Taxi 5000 + 3 pc Coffee 6000'],
])('read as before: %s', (text, want) => {
  expect(read(text).problems).toEqual([])
  expect(said(text)).toBe(want)
})
