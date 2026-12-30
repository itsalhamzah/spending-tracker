import { describe, expect, test } from 'vitest'
import { guessCategory } from '../../src/entry/categories'
import { parseDebtText } from '../../src/entry/parseDebt'
import { parseEntryText } from '../../src/entry/parseText'
import { readRefund } from '../../src/entry/refund'

const TODAY = '2026-12-28' // a Monday
const options = (today: string) => ({ today, categoryFor: (name: string) => guessCategory(name, new Map()), places: ['Mazi'] })
const read = (text: string, today = TODAY) => parseEntryText(text, options(today))
/** "Taxi 5000 on 2026-12-25", or what couldn't be read. */
const said = (text: string, today = TODAY) => {
  const { draft, problems } = read(text, today)
  if (problems.length) return `? ${problems.join(' | ')}`
  return draft.items.map((i) => `${i.quantity === 1 && i.unit === 'pc' ? '' : `${i.quantity} `}${i.item} ${i.line_total ?? `${i.unit_price} each`}`).join(' + ') + (draft.date ? ` on ${draft.date}` : '')
}

describe('a day in the text is the day of the purchase', () => {
  test.each([
    // short for yesterday
    ['yest taxi 5000', 'Taxi 5000 on 2026-12-27'], ['yday taxi 5000', 'Taxi 5000 on 2026-12-27'], ['taxi 5000 yest', 'Taxi 5000 on 2026-12-27'], ['yest evening taxi 5000', 'Taxi 5000 on 2026-12-27'],
    // day before month
    ['25/12 taxi 5000', 'Taxi 5000 on 2026-12-25'], ['25/12 taxi 5', 'Taxi 5 on 2026-12-25'], ['taxi 5000 25/12', 'Taxi 5000 on 2026-12-25'], ['on 25/12 taxi 5000', 'Taxi 5000 on 2026-12-25'],
    ['taxi 5000 on 25/12', 'Taxi 5000 on 2026-12-25'], ['taxi 25/12 5000', 'Taxi 5000 on 2026-12-25'], ['25-12 taxi 5000', 'Taxi 5000 on 2026-12-25'], ['25.12 taxi 5000', 'Taxi 5000 on 2026-12-25'], ['25.12. taxi 5000', 'Taxi 5000 on 2026-12-25'],
    ['taxi 5000 25.12', 'Taxi 5000 on 2026-12-25'], ['٢٥/١٢ taxi 5000', 'Taxi 5000 on 2026-12-25'], ['25/12: taxi 5000', 'Taxi 5000 on 2026-12-25'], ['25/12 - taxi 5000', 'Taxi 5000 on 2026-12-25'], ['25.12, taxi 5000', 'Taxi 5000 on 2026-12-25'], ['24.07 taxi 5000', 'Taxi 5000 on 2026-07-24'], ['24/7: taxi 5000', 'Taxi 5000 on 2026-07-24'], ['24-07: taxi 5000', 'Taxi 5000 on 2026-07-24'], ['haircut 05-07 9000', 'Haircut 9000 on 2026-07-05'], ['25/12\ntaxi 5000\nmilk 1000', 'Taxi 5000 + Milk 1000 on 2026-12-25'],
    ['6/12 taxi 5000', 'Taxi 5000 on 2026-12-06'], ['12/6 taxi 5000', 'Taxi 5000 on 2026-06-12'], ['on 1/2 taxi 5000', 'Taxi 5000 on 2026-02-01'], ['1/2 taxi 5000', 'Taxi 5000 on 2026-02-01'], ['5-12 taxi 5000', 'Taxi 5000 on 2026-12-05'], ['5-12 chicken 5000', 'Chicken 5000 on 2026-12-05'], ['04-07 chicken 5000', 'Chicken 5000 on 2026-07-04'], ['04/07 chicken 5000', 'Chicken 5000 on 2026-07-04'],
    ['12/25 taxi 5000', 'Taxi 5000 on 2026-12-25'], ['taxi 5000 12/25', 'Taxi 5000 on 2026-12-25'],
    // with a year
    ['25/12/2025 taxi 5000', 'Taxi 5000 on 2025-12-25'], ['taxi 5000 25/12/2025', 'Taxi 5000 on 2025-12-25'], ['25.12.2025 taxi 5000', 'Taxi 5000 on 2025-12-25'], ['25-12-25 taxi 5000', 'Taxi 5000 on 2025-12-25'],
    ['2025-12-25 taxi 5000', 'Taxi 5000 on 2025-12-25'], ['12/25/2025 taxi 5000', 'Taxi 5000 on 2025-12-25'], ['25 Dec 2025 taxi 5000', 'Taxi 5000 on 2025-12-25'], ['December 25, 2025 taxi 5000', 'Taxi 5000 on 2025-12-25'],
    ['Date: 25/12/2026\nMilk 3000\nTotal 3000', 'Milk 3000 on 2026-12-25'],
    // the month by name
    ['28 Dec tomato 3000', 'Tomato 3000 on 2026-12-28'], ['Dec 28 tomato 3000', 'Tomato 3000 on 2026-12-28'], ['25 dec taxi 5', 'Taxi 5 on 2026-12-25'], ['25dec taxi 5000', 'Taxi 5000 on 2026-12-25'], ['dec25 taxi 5000', 'Taxi 5000 on 2026-12-25'],
    ['tomato 28 Dec 3000', 'Tomato 3000 on 2026-12-28'], ['tomato Dec 28 3000', 'Tomato 3000 on 2026-12-28'], ['taxi 5000 on 25 December', 'Taxi 5000 on 2026-12-25'], ['taxi 5000 on December 25th', 'Taxi 5000 on 2026-12-25'],
    ['taxi 5000 on the 25th of December', 'Taxi 5000 on 2026-12-25'], ['on December 25 I spent 5000 on a taxi', 'Taxi 5000 on 2026-12-25'], ['Dec. 25 taxi 5000', 'Taxi 5000 on 2026-12-25'], ['25 dec 3 coffees 6000', '3 Coffee 6000 on 2026-12-25'],
    ['taxi 5 28 dec', 'Taxi 5 on 2026-12-28'], ['5 may taxi 5000', 'Taxi 5000 on 2026-05-05'], ['3 march lunch 9000', 'Lunch 9000 on 2026-03-03'],
    // the day alone
    ['the 25th taxi 5000', 'Taxi 5000 on 2026-12-25'], ['on the 25th taxi 5000', 'Taxi 5000 on 2026-12-25'], ['taxi 5000 on the 25th', 'Taxi 5000 on 2026-12-25'], ['taxi 5000 the 2nd', 'Taxi 5000 on 2026-12-02'], ['taxi 5000 25th', 'Taxi 5000 on 2026-12-25'],
    ['25th taxi 5000', 'Taxi 5000 on 2026-12-25'], ['on the 25th I bought bread for 500', 'Bread 500 on 2026-12-25'], ['I bought bread on the 25th for 500', 'Bread 500 on 2026-12-25'], ['taxi 5000 on the 25', 'Taxi 5000 on 2026-12-25'],
    ['on the 2nd, taxi 5000', 'Taxi 5000 on 2026-12-02'], ['taxi 5000 on the 25th at Mazi', 'Taxi 5000 on 2026-12-25'], ['on the 25th of last month taxi 5000', 'Taxi 5000 on 2026-11-25'],
    // said twice, the same day
    ['Friday 25/12 taxi 5000', 'Taxi 5000 on 2026-12-25'], ['Friday 18/12 taxi 5000', 'Taxi 5000 on 2026-12-18'], ['taxi 5000 on Friday 18 December', 'Taxi 5000 on 2026-12-18'], ['Fri 18 Dec taxi 5000', 'Taxi 5000 on 2026-12-18'],
  ])('%s', (text, want) => { expect(said(text)).toBe(want) })

  test('one that is still to come was the last time', () => {
    expect(said('28 Dec tomato 3000', '2027-01-03')).toBe('Tomato 3000 on 2026-12-28')
    expect(said('28/12 tomato 3000', '2027-01-03')).toBe('Tomato 3000 on 2026-12-28')
    expect(said('29 Dec taxi 5000')).toBe('Taxi 5000 on 2025-12-29')
    expect(said('the 30th taxi 5000')).toBe('Taxi 5000 on 2026-11-30')
    expect(said('the 31st taxi 5000', '2026-12-05')).toBe('Taxi 5000 on 2026-10-31') // November has no 31st
    expect(said('the 28th taxi 5000')).toBe('Taxi 5000 on 2026-12-28')
    expect(said('29/2 taxi 5000', '2028-03-01')).toBe('Taxi 5000 on 2028-02-29')
  })
})

describe('no day in these', () => {
  test.each([
    ['1/2 chicken 7000', '1/2 Chicken 7000'], ['1/2 kilo cheese 4000', '0.5 Cheese 4000'], ['lunch 2 1/2', 'Lunch 2500'], ['5000 on 1/2 chicken', '1/2 Chicken 5000'], ['5-6 eggs 3000', '5-6 Egg 3000'],
    ['2.5 tomato 3000', '2.5 Tomato 3000'], ['1.10 kg tomato 3000', '1.1 Tomato 3000'], ['fuel 25.12', 'Fuel 25120'], ['25.12 for fuel', 'Fuel 25120'], ['netflix $12.10', 'Netflix 12.1'],
    ['1st aid kit 5000', '1st Aid Kit 5000'], ['the 1st aid kit 5000', '1st Aid Kit 5000'], ['25th anniversary cake 30000', '25th Anniversary Cake 30000'],
    ['rent december 300000', 'Rent December 300000'], ['internet for december 35000', 'Internet December 35000'], ['25 marlboro 5000', '25 Marlboro 5000'],
    ['30x40 frame 5000', '30x40 Frame 5000'], ['taxi 5000, 25 eggs 6000', 'Taxi 5000 + 25 Egg 6000'], ['room 25 50000', 'Room 25 50000'],
  ])('%s', (text, want) => { expect(said(text)).toBe(want) })
})

describe('refused, because it can be something else or no day at all', () => {
  test.each([
    'eggs 6/12 5000', 'taxi 25 5000', '3/4 chicken 7000', '5/6 eggs 3000', '12/24 volt adapter 5000', '24/7 pharmacy 5000', 'taxi 5000 1/2',
    // the price of the one, or the day of the other
    'taxi 5 dec 28 milk 3', 'taxi 25 dec 5', 'taxi 7 dec rent 300000', 'taxi dec 5 coffee 3', 'internet dec 25', 'lunch 8 dec 25',
    // how much of it, or a day?
    '2.10 tomato 3000', 'the 2nd coffee 3000', '2nd coffee 3000', '7th haircut 9000', 'on 25 taxi 5000', 'tomato 12-9 5000', 'eggs 10-12 6000', 'lunch for 24-7 8000', '5-6 cheese 3000', 'eggs 3 pcs 19 jul 18',
    // there is no such day, or it is still to come
    '31/11 taxi 5000', '30 feb taxi 5000', '31-11 taxi 5000', '25/12/2027 taxi 5000', '29 Dec 2026 taxi 5000', 'on the 32nd taxi 5000',
    // until when, not when
    'rent until 25/12 300000', 'internet for 25 dec 35000', 'bread for 11-11 5000', 'hotel from the 25th 90000',
    '25/12 taxi 5000, 26/12 milk 1000', 'yesterday taxi 5000 25/12', 'Friday 26/12 taxi 5000', 'December 25', '25/12',
  ])('%s', (text) => { expect(read(text).problems).not.toEqual([]) })
  test('it says that the day is what is missing', () => {
    expect(said('31/11 taxi 5000')).toBe('? 31/11 taxi 5000 (which day?)')
    expect(said('taxi 7 dec rent 300000')).toBe('? taxi 7 dec rent 300000 (which day?)')
  })
})

test('debts read the same days', () => {
  const debt = (text: string, today = TODAY) => { const d = parseDebtText(text, { today }); return d && [d.type, d.person, d.amount, d.date, d.due] }
  for (const day of ['on 25/12', '25/12', 'on 25 December', 'on the 25th', 'on Dec 25', 'on Friday']) expect(debt(`I lent Ali 20,000 ${day}`), day).toEqual(['lent', 'Ali', 20000, '2026-12-25', null])
  expect(debt('yest I lent Ali 20,000')).toEqual(['lent', 'Ali', 20000, '2026-12-27', null])
  expect(debt('25/12 Ali paid me back 20,000')).toEqual(['got_back', 'Ali', 20000, '2026-12-25', null])
  expect(debt('I lent Ali 20,000 on 28/12', '2027-01-03')).toEqual(['lent', 'Ali', 20000, '2026-12-28', null])
  expect(debt('I lent Ali 20,000 on 20 December until 5 January')).toEqual(['lent', 'Ali', 20000, '2026-12-20', '2027-01-05'])
  for (const text of ['I lent Ali 20,000 until 25/12', 'I lent Ali 20,000 yesterday on 25/12', 'I lent Ali 20,000 on 31/11']) expect(debt(text), text).toBeNull()
})

test('and so do refunds', () => {
  const refund = (text: string) => { const e = readRefund(text, (t) => read(t)); return e && [e.draft.items[0].item, e.draft.items[0].line_total, e.draft.date] }
  for (const text of ['yest refund shoes 15000', 'refund shoes 15000 yest']) expect(refund(text), text).toEqual(['Shoe', 15000, '2026-12-27'])
  for (const text of ['25/12 refund shoes 15000', 'refund shoes 15000 25/12', 'refund shoes 15000 on the 25th', '25 dec refund for the shoes 15000', 'refund 25/12 shoes 15000']) expect(refund(text), text).toEqual(['Shoe', 15000, '2026-12-25'])
  expect(refund('7th, refund haircut 9000')).toBeNull()
  for (const text of ['yest refund 15000', '25 dec refund 15000', '25/12 refund 15000']) expect(refund(text)?.slice(0, 2), text).toEqual(['Money Back', 15000])
})

test('a long pasted list of days stays quick', () => {
  const started = performance.now()
  read(Array.from({ length: 400 }, (_, i) => `${(i % 28) + 1} dec taxi ${i}000`).join(' '))
  read(Array.from({ length: 400 }, () => '25/12 taxi 5000').join('\n'))
  expect(performance.now() - started).toBeLessThan(2000)
})

test('short names of days count, where they stand as a day', () => {
  const on = (text: string) => { const { draft, problems } = read(text, '2026-12-30'); return problems.length ? problems[0] : [draft.date, ...draft.items.map((i) => `${i.item} ${i.line_total}`)].join(' ') }
  expect(on('fri taxi 5000')).toBe('2026-12-25 Taxi 5000')
  expect(on('taxi 5000 fri')).toBe('2026-12-25 Taxi 5000')
  expect(on('lunch 9000 on sat')).toBe('2026-12-26 Lunch 9000')
  expect(on('last tue taxi 5000')).toBe('2026-12-29 Taxi 5000')
  expect(on('sat night dinner 20000')).toBe('2026-12-26 Dinner 20000')
  expect(on('sun taxi 5000')).toBe('2026-12-27 Taxi 5000')
  expect(on('fri taxi 5000\nmilk 1000')).toBe('2026-12-25 Taxi 5000 Milk 1000')
  for (const two of ['mon taxi 5000, thu milk 1000', 'mon taxi 5000 thu milk 1000', 'monday taxi 5000\nthu milk 1000']) expect(on(two)).toMatch(/^two days/)
  for (const [text, name] of [['sun cream 5000', 'Sun Cream'], ['spent 5000 on sun cream', 'Sun Cream'], ['taxi 5000 sun glasses 15000', 'Sun Glasses'], ['mon cheri 3000', 'Mon Cheri'], ['black fri tv 5000', 'Black Fri Tv']]) {
    const { draft, problems } = read(text, '2026-12-30')
    expect([draft.date, problems, draft.items.at(-1)!.item]).toEqual([null, [], name])
  }
})
