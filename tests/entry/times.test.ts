import { describe, expect, test } from 'vitest'
import { guessCategory } from '../../src/entry/categories'
import { parseEntryText } from '../../src/entry/parseText'
import { readRefund } from '../../src/entry/refund'

const read = (text: string) => parseEntryText(text, { today: '2026-12-28', categoryFor: (name) => guessCategory(name, new Map()) })
const said = (text: string) => {
  const { draft, problems } = read(text)
  if (problems.length) return `? ${problems.join(' | ')}`
  return draft.items.map((i) => `${i.quantity === 1 && i.unit === 'pc' ? '' : `${i.quantity}${i.unit === 'pc' ? '' : i.unit} `}${i.item} ${i.line_total ?? `${i.unit_price} each`}`).join(' + ')
}

describe('a count with an x, and the price of them all', () => {
  test.each([
    ['kebab x3 9000', '3 Kebab 9000'], ['3x kebab 9000', '3 Kebab 9000'], ['kebab 3x 9000', '3 Kebab 9000'], ['2x coffee 6000', '2 Coffee 6000'], ['x3 kebab 9000', '3 Kebab 9000'], ['x2 coffee 6000', '2 Coffee 6000'], ['x2 pizza 9000', '2 Pizza 9000'], ['kebab ×3 9000', '3 Kebab 9000'],
    ['3 x kebab 9000', '3 Kebab 9000'], ['kebab x 3 9000', '3 Kebab 9000'], ['kebab x٣ 9000', '3 Kebab 9000'], ['Kebab X3 9000', '3 Kebab 9000'], ['kebab x3 for 9000', '3 Kebab 9000'], ['kebab x3 9', '3 Kebab 9'],
    ['kebab x3 9000 cola x2 2000', '3 Kebab 9000 + 2 Cola 2000'], ['3x kebab 9000 2x cola 2000', '3 Kebab 9000 + 2 Cola 2000'], ['3x kebab 9000, 2x cola 2000', '3 Kebab 9000 + 2 Cola 2000'], ['bread x4 1000', '4 Bread 1000'], ['bread x2 500', '2 Bread 500'],
    ['eggs x30 6000', '30 Egg 6000'], ['cola x1 1000', 'Cola 1000'], ['taxi x2 10000', '2 Taxi 10000'], ['chicken burger x2 8000', '2 Chicken Burger 8000'], ['kebab x3 $9', '3 Kebab 9'], ['I bought kebab x3 for 9000', '3 Kebab 9000'], ['haircut x2 yesterday 10000', '2 Haircut 10000'], ['haircut x2 25 dec 10000', '2 Haircut 10000'],
  ])('%s', (text, want) => { expect(said(text)).toBe(want) })
})

test.each([
  ['kebab x3 at 3000 each', '3 Kebab 3000 each'], ['kebab x3 3000 each', '3 Kebab 3000 each'], ['3x kebab at 3000 each', '3 Kebab 3000 each'], ['kebab 3 x 3000', '3 Kebab 3000 each'], ['bread 3 x 250', '3 Bread 250 each'], ['eggs 30 x 250', '30 Egg 250 each'], ['water 30 x yesterday 500', '30 Water 500 each'],
])('the price for each: %s', (text, want) => { expect(said(text)).toBe(want) })

test.each([
  ['30x40 frame 5000', '30x40 Frame 5000'], ['frame 30x40 5000', 'Frame 30x40 5000'], ['4x4 rental 50000', '4x4 Rental 50000'], ['BMW X5 wash 10000', 'BMW X5 Wash 10000'], ['shirt 3xl 20000', 'Shirt 3xl 20000'], ['water 20 bottles 5000', 'Water 20 Bottle 5000'],
  ['water 6x1.5l 3000', 'Water 6x1.5l 3000'],
])('no count, but part of the name: %s', (text, want) => { expect(said(text)).toBe(want) })

test.each([
  ['kebab 9000 x3', '? kebab 9000 x3 (in all, or each?)'], ['bread x4 250', '? bread x4 250 (in all, or each?)'], ['kebab 9000 x3 cola 2000', '? kebab 9000 x3 cola 2000 (in all, or each?)'],
])('asked: %s', (text, want) => { expect(said(text)).toBe(want) })
test.each(['coffee 2x3', 'kebab 3x3000', 'kebab x3', 'kebab x3 cola 2000', 'bread x3 milk 2000', 'kebab x3 cola x2 11000', '3x kebab 2x cola 11000', '2x tomato 9 water 56750', 'lunch 2 water 4x 57000', 'iphone x 500000', '9000 kebab x3', 'iphone x'])('refused: %s', (text) => { expect(read(text).problems).not.toEqual([]) })

test('in a refund, with a day and with company', () => {
  expect(readRefund('refund kebab x3 9000', read)?.draft.items).toMatchObject([{ item: 'Kebab', quantity: 3, line_total: 9000 }])
  expect(read('25/12 kebab x3 9000 with Ali')).toMatchObject({ problems: [], draft: { date: '2026-12-25', items: [{ item: 'Kebab', quantity: 3, line_total: 9000 }] } })
})
