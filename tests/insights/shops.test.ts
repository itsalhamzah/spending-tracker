import { describe, expect, test } from 'vitest'
import type { Item } from '../../src/domain/types'
import { shopKey, whereItWent } from '../../src/insights/shops'
import { monthlySummary } from '../../src/insights/summary'
import { yearSpending } from '../../src/insights/year'
import { item } from './fixtures'

const NONE = new Set<string>()
const at = (store: string, amount_iqd: number, over: Partial<Item> = {}) => item({ store, amount_iqd, line_total: amount_iqd, unit_price: amount_iqd, ...over })
const month = (items: Item[], payments = NONE) => whereItWent(items, payments, '2026-11')
const rows = (items: Item[], payments = NONE) => month(items, payments).shops.map((s) => [s.name, s.times, s.total_iqd])

describe('shops', () => {
  test('come largest first, with how often something was bought there: a receipt is one time, however many lines it has', () => {
    expect(rows([
      at('Mazi', 1000, { receipt_id: 'a' }), at('Zara', 30000), at('Mazi', 2000, { receipt_id: 'a', line: 1 }), at('Mazi', 500), at('', 9000),
    ])).toEqual([['Zara', 1, 30000], ['Mazi', 2, 3500]])
  })
  test('are the same without regard to capitals and to spaces at the ends, and shown as they are written most', () => {
    expect(rows([at('mazi', 1), at(' Mazi ', 2), at('MAZI', 3), at('Mazi', 4)])).toEqual([['Mazi', 4, 10]])
    // A receipt counts once for its spelling, not once for each of its lines.
    const long = [0, 1, 2].map((line) => at('MAZI', 1, { receipt_id: 'long', line }))
    expect(rows([...long, at('Mazi', 1), at('Mazi', 1)])).toEqual([['Mazi', 3, 5]])
    expect(shopKey('  KFC Mansour ')).toBe('kfc mansour')
  })
  test('of two spellings used equally often the newest is shown, whatever order they come in', () => {
    const items = [at('mazi', 1, { date: '2026-11-02' }), at('Mazi', 1, { date: '2026-11-20' }), at('MAZI', 1, { date: '2026-11-09' })]
    expect(rows(items)[0][0]).toBe('Mazi')
    expect(rows([...items].reverse())[0][0]).toBe('Mazi')
    const sameDay = [at('Mazi', 1, { updated_at: '2026-11-15T10:00:00.000Z' }), at('mazi', 1, { updated_at: '2026-11-15T18:00:00.000Z' })]
    expect(rows(sameDay)[0][0]).toBe('mazi')
    expect(rows([...sameDay].reverse())[0][0]).toBe('mazi')
  })
  test('with other words in the name, or a space inside it, are other shops', () => {
    expect(rows([at('KFC', 3), at('KFC Mansour', 2), at('K FC', 1)]).map(([name]) => name)).toEqual(['KFC', 'KFC Mansour', 'K FC'])
  })
  test('with an Arabic name, or the name of a category or of something every object has, are shops like the others', () => {
    expect(rows([at('مخبز بغداد', 5000), at(' مخبز بغداد', 1000), at('Food', 2000, { category: 'Food' }), at('constructor', 100), at('__proto__', 50)]))
      .toEqual([['مخبز بغداد', 2, 6000], ['Food', 1, 2000], ['constructor', 1, 100], ['__proto__', 1, 50]])
  })
  test('are lowered by a refund, which isn\'t a time he bought there; one with more refunded than spent comes last', () => {
    expect(rows([at('Zara', 50000), at('Zara', -20000), at('H&M', -4000), at('Mazi', 1000)])).toEqual([['Zara', 1, 30000], ['Mazi', 1, 1000], ['H&M', 0, -4000]])
  })
  test('count a receipt with a discount, or one that was free, as a time', () => {
    expect(rows([at('Zara', 50000, { receipt_id: 'a' }), at('Zara', -5000, { receipt_id: 'a', item: 'Discount', line: 1 }), at('Zara', 0)])).toEqual([['Zara', 2, 45000]])
  })
  test('that got all of it back are left out, as categories are', () => {
    expect(rows([at('Zara', 50000), at('Zara', -50000), at('Mazi', 1000)])).toEqual([['Mazi', 1, 1000]])
  })
  test('are none when nothing was bought in one', () => {
    expect(month([at('', 1000), at('  ', 2000)])).toMatchObject({ shops: [], without_iqd: 3000 })
    expect(month([at('', 1000), at('Zara', -5000)]).shops).toEqual([]) // only money that came back
    expect(month([])).toEqual({ shops: [], without_iqd: 0, payments_iqd: 0, biggest: [] })
  })
  test('of the same amount stand in a fixed order: the one he goes to more often, then by name', () => {
    const items = [at('B', 1000), at('A', 1000), at('C', 500), at('C', 500)]
    expect(rows(items).map(([name]) => name)).toEqual(['C', 'A', 'B'])
    expect(rows([...items].reverse()).map(([name]) => name)).toEqual(['C', 'A', 'B'])
  })
  test('count dollars in dinars, at the rate they were saved with', () => {
    const usd = { currency: 'USD', line_total: 10, unit_price: 10 } as const
    expect(rows([at('Amazon', 13100, usd), at('amazon', 14000, usd), at('Amazon', 0)])).toEqual([['Amazon', 3, 27100]])
  })
  test('know what was bought there, by category', () => {
    const [shop] = month([at('Carrefour', 3000, { category: 'Food' }), at('carrefour', 5000), at('Carrefour', 1000, { category: 'Food' })]).shops
    expect([...shop.byCategory]).toEqual([['Food', 4000], ['Groceries', 5000]])
  })
})

test('a regular payment is no shop and no purchase, also when a shop has its name', () => {
  const items = [at('Netflix', 15000, { receipt_id: 'pay' }), at('Netflix', 2000), at('Rent', 400000, { receipt_id: 'rent' }), ...[1, 2, 3, 4].map((n) => at('', n))]
  const { shops, payments_iqd, without_iqd, biggest } = month(items, new Set(['pay', 'rent']))
  expect(shops.map((s) => [s.name, s.times, s.total_iqd])).toEqual([['Netflix', 1, 2000]])
  expect({ payments_iqd, without_iqd }).toEqual({ payments_iqd: 415000, without_iqd: 10 })
  expect(biggest.map((i) => i.amount_iqd)).toEqual([2000, 4, 3, 2, 1])
  expect(month(items.slice(0, 1), new Set(['pay']))).toEqual({ shops: [], without_iqd: 0, payments_iqd: 15000, biggest: [] })
})

test('a month and a year hold their first and last day and nothing beside them, 29 February too', () => {
  const days = ['2027-12-31', '2028-01-01', '2028-01-31', '2028-02-01', '2028-02-29', '2028-03-01', '2028-12-31', '2029-01-01']
  const items = days.map((date, i) => at('Mazi', 10 ** i, { date }))
  const total = (period: string) => whereItWent(items, NONE, period).shops.map((s) => s.total_iqd)
  expect(total('2028-02')).toEqual([11000])
  expect(total('2028-01')).toEqual([110])
  expect(total('2028')).toEqual([1111110])
  expect(total('2027-12')).toEqual([1])
  expect(total('2027')).toEqual([1])
  expect(total('2026')).toEqual([])
})

describe('the biggest purchases', () => {
  const some = (...amounts: number[]) => amounts.map((n) => at('Mazi', n, { item: `Thing ${n}` }))
  test('are the five largest lines, not whole receipts', () => {
    const receipt = [3000, 4000, 1000].map((n, line) => at('Zara', n, { receipt_id: 'one', line }))
    expect(month([...receipt, ...some(2000, 5000, 500, 100)]).biggest.map((i) => i.amount_iqd)).toEqual([5000, 4000, 3000, 2000, 1000])
  })
  test('need five purchases; refunds, discounts, free things and payments don\'t count as one', () => {
    expect(month(some(1, 2, 3, 4)).biggest).toEqual([])
    expect(month([...some(1, 2, 3, 4, -9000, 0), at('Rent', 400000, { receipt_id: 'rent' })], new Set(['rent'])).biggest).toEqual([])
    expect(month([...some(1, 2, 3, 4, 5), at('Mazi', 9000, { date: '2026-10-31' })]).biggest).toHaveLength(5)
  })
  test('leave a refund out, and keep what it was for', () => {
    expect(month([...some(1, 2, 3, 4), at('Zara', 50000), at('Zara', -50000)]).biggest[0].amount_iqd).toBe(50000)
  })
  test('are compared in dinars', () => {
    const usd = at('', 28000, { currency: 'USD', line_total: 20, unit_price: 20 })
    expect(month([...some(27000, 29000, 1, 2), usd]).biggest.slice(0, 3).map((i) => i.line_total)).toEqual([29000, 20, 27000])
  })
  test('of the same price come newest first, and the lines of one receipt in its order', () => {
    const same = [
      at('', 1000, { item: 'old', date: '2026-11-01' }), at('', 1000, { item: 'second', receipt_id: 'r', line: 1 }), at('', 1000, { item: 'first', receipt_id: 'r', line: 0 }),
      at('', 1000, { item: 'later', updated_at: '2026-11-15T20:00:00.000Z' }), at('', 1000, { item: 'new', date: '2026-11-30' }), at('', 1000, { item: 'oldest', date: '2026-11-01', updated_at: '2026-11-01T01:00:00.000Z' }),
    ]
    const names = ['new', 'later', 'first', 'second', 'old']
    expect(month(same).biggest.map((i) => i.item)).toEqual(names)
    expect(month([...same].reverse()).biggest.map((i) => i.item)).toEqual(names)
  })
})

test('shops, what has no shop and regular payments add up to the total at the top, for any month and year', () => {
  let seed = 11
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const pick = <T,>(list: T[]) => list[Math.floor(random() * list.length)]
  const payments = new Set(['r3', 'r7', 'r41', 'r150', 'r222'])
  const receipts = Array.from({ length: 300 }, (_, i) => ({
    receipt_id: `r${i}`, store: pick(['Mazi', 'mazi ', 'Zara', '', '', ' ', 'متجر', 'Food', 'KFC', 'Pharmacy', 'Shop 9']), refund: random() < 0.1,
    date: `${pick(['2025', '2026'])}-${pick(['01', '02', '11', '12'])}-${pick(['01', '15', '28'])}`,
  }))
  const items = receipts.flatMap(({ refund, ...r }) => Array.from({ length: 1 + Math.floor(random() * 3) }, (_, line) => at(r.store, Math.round(random() * 50000) * (refund ? -1 : 1), { ...r, line })))
  const sum = (period: string) => {
    const { shops, without_iqd, payments_iqd } = whereItWent(items, payments, period)
    expect(shops.length).toBeGreaterThan(3)
    return shops.reduce((n, s) => n + s.total_iqd, 0) + without_iqd + payments_iqd
  }
  for (const m of ['2025-01', '2026-02', '2026-11', '2026-12']) expect(sum(m)).toBe(monthlySummary(items, m).total_iqd)
  for (const y of [2025, 2026]) expect(sum(String(y))).toBe(yearSpending(items, y, '2026-12-30').total_iqd)
})
