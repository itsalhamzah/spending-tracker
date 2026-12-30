import { expect, test } from 'vitest'
import { isRefund, turnedRound } from '../../src/domain/refund'
import type { ParsedDraft } from '../../src/domain/types'
import { readRefund } from '../../src/entry/refund'
import { readKeepingNames } from '../../src/entry/usualNames'

const read = (text: string) => {
  const found = readRefund(text, (t) => readKeepingNames(t, { today: '2026-12-30', categoryFor: () => 'Other', places: ['Mazi'] }, []))
  if (!found) return null
  const { items, store, currency } = found.draft
  return [items[0].item, items[0].line_total, store && `at ${store}`, currency === 'USD' && 'USD'].filter(Boolean).join(' ')
}

test.each([
  ['refund shoes 15000', 'Shoe 15000'], ['Refund shoes 15,000', 'Shoe 15000'], ['refund for the shoes 15000 at Mazi', 'Shoe 15000 at Mazi'], ['Refund: jacket 15000', 'Jacket 15000'],
  ['shoes refund 15000', 'Shoe 15000'], ['shoes 15000 refund', 'Shoe 15000'], ['shoes, refund, 15000', 'Shoe 15000'], ['shoes refunded $20', 'Shoe 20 USD'],
  ['returned shoes 15000', 'Shoe 15000'], ['I returned the shoes for 45,000', 'Shoe 45000'], ['I got a refund for the jacket 65,000', 'Jacket 65000'],
  ['money back for shoes 15000', 'Shoe 15000'], ['got my money back shoes 15000', 'Shoe 15000'],
  ['refund 15000', 'Money Back 15000'], ['I got a refund of 20,000', 'Money Back 20000'], ['money back 15000', 'Money Back 15000'],
])('%s', (text, expected) => { expect(read(text)).toBe(expected) })

test.each([
  'shoes 15000', 'refund', 'refund shoes', 'refund shoes 15000, socks 3000', 'refund shoes 15 socks 3', 'refund taxi 7 milk 3', 'refund shoes 15000\nbread 1000', 'returned home, taxi 5000', 'returned by taxi 5000', 'I returned from work, lunch 9000',
  'refundable deposit 50000', 'I returned the shirt and got 20,000 back', '',
])('not a refund, or not clear which: %s', (text) => { expect(read(text)).toBeNull() })

test('a refund is what is all below zero; a discount among other lines is not', () => {
  const lines = (...totals: (number | null)[]) => totals.map((line_total) => ({ line_total }))
  expect([lines(-5), lines(-5, 0), lines(-5, -6)].map(isRefund)).toEqual([true, true, true])
  expect([lines(5, -1), lines(0), lines(null), []].map(isRefund)).toEqual([false, false, false, false])
})

test('turned round twice it is as it was, and 0 has no minus', () => {
  const draft: ParsedDraft = { store: 'Mazi', date: '2026-12-30', currency: 'IQD', payment_method: 'cash', receipt_total: 7, warnings: [], items: [5, 0, null].map((n) =>
    ({ item: 'x', original_text: null, quantity: 2, unit: 'pc' as const, unit_price: n, line_total: n, category: 'Other' as const })) }
  const back = turnedRound(draft)
  expect(back.receipt_total).toBe(-7)
  expect(back.items.map((i) => i.line_total)).toStrictEqual([-5, 0, null])
  expect(turnedRound(back)).toStrictEqual(draft)
})
