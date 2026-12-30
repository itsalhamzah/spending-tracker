import { expect, test } from 'vitest'
import { completeDraft } from '../../src/domain/validate'
import { guessCategory } from '../../src/entry/categories'
import { parseEntryText } from '../../src/entry/parseText'
import { shortPrices } from '../../src/entry/shortPrices'
import type { LastPrice } from '../../src/insights/habits'

const today = '2026-12-28'
/** Which lines are in thousands, and which of them stay as typed. */
function read(text: string, last: Partial<Record<string, number>> = {}) {
  const { draft } = parseEntryText(text, { today, categoryFor: (name) => guessCategory(name, new Map()) })
  const typed = completeDraft(draft, { today, currency: 'IQD', payment_method: 'cash' })
  const { short, stays } = shortPrices(text, draft, typed, (i) => {
    const unit_price = last[i.item]
    return unit_price === undefined ? undefined : { unit_price, unit: 'pc', currency: 'IQD' } as LastPrice
  })
  return typed.items.map((i, n) => `${i.item} ${!short.has(n) ? 'as typed' : stays.has(n) ? 'stays' : 'thousands'}`)
}

test.each([
  ['taxi 7', ['Taxi thousands']],
  ['taxi 250', ['Taxi as typed']],
  ['5 shirts 50 each', ['Shirt thousands']], // 250 in all, but nobody writes 50 dinars
  ['30 eggs at 200 each', ['Egg as typed']],
  ['0.2 kg cheese at 1000 each', ['Cheese as typed']],
  ['rent 500', ['Rent thousands']],
  ['rent 500 electricity 45', ['Rent thousands', 'Electricity thousands']],
  ['university fees 750', ['University Fee thousands']],
  ['2 shoes 125 each', ['Shoe thousands']],
  ['rent 1500', ['Rent as typed']],
  ['shoes 0.5', ['Shoe as typed']], // read as 500 already
  ['laptop 0.75k', ['Laptop as typed']],
  ['phone card 500', ['Phone Card as typed']],
  ['lunch 7 dollars', ['Lunch as typed']],
])('%s', (text, lines) => {
  expect(read(text)).toEqual(lines)
})

test('an amount far below the last time is in thousands, and one that is the same stays', () => {
  expect(read('electricity 300')).toEqual(['Electricity as typed'])
  expect(read('electricity 300', { Electricity: 90000 })).toEqual(['Electricity thousands'])
  expect(read('electricity 300', { Electricity: 20000 })).toEqual(['Electricity as typed'])
  expect(read('gum 100', { Gum: 100 })).toEqual(['Gum stays'])
  expect(read('gum 500', { Gum: 500 })).toEqual(['Gum as typed'])
})
