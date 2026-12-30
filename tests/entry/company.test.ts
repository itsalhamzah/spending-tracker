import { describe, expect, test } from 'vitest'
import { guessCategory } from '../../src/entry/categories'
import { parseEntryText } from '../../src/entry/parseText'
import { readRefund } from '../../src/entry/refund'

const read = (text: string) => parseEntryText(text, { today: '2026-12-28', categoryFor: (name) => guessCategory(name, new Map()), places: ['Mazi'] })
const said = (text: string) => {
  const { draft, problems } = read(text)
  if (problems.length) return `? ${problems.join(' | ')}`
  return draft.items.map((i) => `${i.quantity === 1 && i.unit === 'pc' ? '' : `${i.quantity} `}${i.item} ${i.line_total}`).join(' + ') + (draft.store ? ` at ${draft.store}` : '')
}

describe('who came along is no part of the name', () => {
  test.each([
    ['dinner 45000 with Ali', 'Dinner 45000'], ['dinner with Ali 45000', 'Dinner 45000'], ['dinner 45000 with Ali and Sara', 'Dinner 45000'], ['dinner with Ali and Sara 45000', 'Dinner 45000'],
    ['dinner with Ali, Sara and Omar 45000', 'Dinner 45000'], ['dinner 45000 with friends', 'Dinner 45000'], ['dinner with friends 45000', 'Dinner 45000'], ['dinner 45000 with my family', 'Dinner 45000'],
    ['dinner with my family 45000', 'Dinner 45000'], ['dinner 45000 with my friend Ali', 'Dinner 45000'], ['dinner with 3 friends 45000', 'Dinner 45000'], ['dinner 45 with Ali', 'Dinner 45'], ['dinner with ali 45000', 'Dinner 45000'],
    ['with Ali, dinner 45000', 'Dinner 45000'], ['45000 dinner with Ali', 'Dinner 45000'], ['I had dinner with Ali for 45000', 'Dinner 45000'], ['I spent 45000 on dinner with my brother', 'Dinner 45000'],
    ['dinner 45000 with Ali yesterday', 'Dinner 45000'], ['dinner with friends yest 45000', 'Dinner 45000'], ['dinner with Ali at KFC 45000', 'Dinner 45000 at KFC'], ['dinner at KFC with Ali 45000', 'Dinner 45000 at KFC'], ['dinner 45000 at KFC with Ali', 'Dinner 45000 at KFC'],
    ['dinner 45000 with Ali at KFC', 'Dinner 45000 at KFC'], ['cinema 16000 with the kids', 'Cinema 16000'], ['taxi 5000 with Ali, lunch 9000', 'Taxi 5000 + Lunch 9000'], ['dinner 45000 with Ali taxi 5000', 'Dinner 45000 + Taxi 5000'],
    ['dinner 45000 with Ali and taxi 5000', 'Dinner 45000 + Taxi 5000'], ['lunch 8 with Ali taxi 5', 'Lunch 8 + Taxi 5'], ['burger 5000 with Ali', 'Burger 5000'], ['2 pizzas 10000 with Ali and Sara juice 2000', '2 Pizza 10000 + Juice 2000'], ['zorblat 10000 with my family milk 3000', 'Zorblat 10000 + Milk 3000'],
    ['2 coffees with Ali 6000', '2 Coffee 6000'], ['2 coffees 6000 with Ali', '2 Coffee 6000'], ['yest dinner 45000 with Ali', 'Dinner 45000'],
    // someone the app has no name for: a capital letter, and something people do together
    ['dinner 45000 with Zorblan', 'Dinner 45000'], ['dinner with Zorblan 45000', 'Dinner 45000'],
  ])('%s', (text, want) => { expect(said(text)).toBe(want) })
  test('it is handed on, so that nothing is dropped in silence', () => {
    expect(read('dinner 45000 with Ali and Sara').company).toBe('with Ali and Sara')
    expect(read('dinner with my family 45000').company).toBe('with my family')
    expect(read('burger with fries 5000').company).toBeUndefined()
  })
  test('the price for each stays the price for each', () => {
    expect(read('2 coffees 3000 each with Ali')).toMatchObject({ problems: [], draft: { items: [{ item: 'Coffee', quantity: 2, unit_price: 3000 }] } })
  })
  test('and the day after it is a day', () => {
    for (const day of ['November 25th', 'Wednesday', 'on 25/11', '25 Nov']) expect(read(`dinner 45000 with 2 friends ${day}`), day).toMatchObject({ problems: [], draft: { date: day === 'Wednesday' ? '2026-12-23' : '2026-11-25', items: [{ item: 'Dinner', line_total: 45000 }] } })
  })
  test('in a refund too', () => {
    expect(readRefund('refund dinner 45000 with Ali', read)?.draft.items).toMatchObject([{ item: 'Dinner', line_total: 45000 }])
  })
})

describe('something he bought with it stays', () => {
  test.each([
    ['burger with fries 5000', 'Burger With Fries 5000'], ['chicken with rice 7000', 'Chicken With Rice 7000'], ['lunch with salad 8000', 'Lunch With Salad 8000'], ['lunch with Pepsi 8000', 'Lunch With Pepsi 8000'],
    ['lunch with Fanta 8000', 'Lunch With Fanta 8000'], ['lunch with zorblat 8000', 'Lunch With Zorblat 8000'], ['burger with Zorblan 5000', 'Burger With Zorblan 5000'], ['coffee with milk 3000', 'Coffee With Milk 3000'],
    ['burger with kids meal 9000', 'Burger With Kid Meal 9000'], ['Burger With Zorblan 5000', 'Burger With Zorblan 5000'], ['phone with charger 200000', 'Phone With Charger 200000'], ['room with view 50000', 'Room With View 50000'],
    ['dinner with Ali and coffee 45000', 'Dinner And Coffee 45000'], ['coffee with no sugar 2000', 'Coffee With No Sugar 2000'],
  ])('%s', (text, want) => { expect(said(text)).toBe(want) })
  test.each(['burger 5000 with fries', 'burger 5000 with Zorblan', 'lunch 8000 with zorblat', 'lunch 8000 with Fanta', 'dinner 45000 with Ali 20000'])('or is asked about: %s', (text) => {
    expect(read(text).problems).not.toEqual([])
  })
  test('another purchase after "and" is not company', () => {
    expect(said('dinner 45000 with Ali and Zorblan 20000')).toBe('Dinner 45000 + Zorblan 20000')
    expect(said('dinner 45000 with Ali, bread 1000')).toBe('Dinner 45000 + Bread 1000')
    expect(said('taxi 5000 with my card')).toBe('Taxi 5000')
    expect(read('taxi 5000 with my card').draft.payment_method).toBe('card')
  })
})

test('a long pasted text stays quick', () => {
  const started = performance.now()
  for (const text of ['with ', 'two hundred with ', 'dinner 45000 with Ali and Sara ', 'kebab x3 9000 with my family\n']) read(text.repeat(Math.ceil(8000 / text.length)))
  expect(performance.now() - started).toBeLessThan(3000)
})
