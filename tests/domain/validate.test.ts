import { expect, test } from 'vitest'
import type { DraftItem, ParsedDraft } from '../../src/domain/types'
import { completeDraft, draftErrors, draftWarnings, inThousands, isOddPrice, payable, tooSmall } from '../../src/domain/validate'

function draft(items: Partial<DraftItem>[], overrides: Partial<ParsedDraft> = {}): ParsedDraft {
  return {
    store: 'Corner Shop',
    date: '2026-11-30',
    currency: 'IQD',
    payment_method: null,
    receipt_total: null,
    warnings: [],
    ...overrides,
    items: items.map((i) => ({
      item: 'Tomato',
      original_text: null,
      quantity: 1,
      unit: 'pc',
      unit_price: 1000,
      line_total: 1000,
      category: 'Groceries',
      ...i,
    })),
  }
}

const defaults = { today: '2026-11-30', currency: 'IQD', payment_method: 'cash' } as const

test('completeDraft fills gaps', () => {
  const d = completeDraft(draft([{ quantity: 2, unit_price: 1500, line_total: null },
                                 { quantity: 2, unit_price: null, line_total: 3000 },
                                 { quantity: null, unit_price: null, line_total: 500 }], { date: null, currency: null }),
                          defaults)
  expect(d.items.map(i => [i.quantity, i.unit_price, i.line_total])).toEqual([[2,1500,3000],[2,1500,3000],[1,500,500]])
  expect(d.date).toBe('2026-11-30'); expect(d.currency).toBe('IQD'); expect(d.payment_method).toBe('cash')
})

test('completeDraft rounds unit prices to 2 decimals and line totals to the currency', () => {
  const iqd = completeDraft(draft([{ quantity: 3, unit_price: null, line_total: 1000 },
                                   { quantity: 0.5, unit_price: 1999, line_total: null }]), defaults)
  expect(iqd.items.map(i => [i.unit_price, i.line_total])).toEqual([[333.33, 1000], [1999, 1000]])
  const usd = completeDraft(draft([{ quantity: 3, unit_price: 0.333, line_total: null }], { currency: 'USD' }), defaults)
  expect(usd.items[0].line_total).toBe(1)
})

test('completeDraft keeps what is already there and does not change its input', () => {
  const input = draft([{ quantity: 2, unit_price: null, line_total: 3000 }], { payment_method: 'fib', currency: 'USD' })
  const d = completeDraft(input, defaults)
  expect(d.payment_method).toBe('fib')
  expect(d.currency).toBe('USD')
  expect(input.items[0].unit_price).toBeNull()
})

test('draftWarnings', () => {
  expect(draftWarnings(draft([{ quantity: 2, unit_price: 1500, line_total: 3500 }])))
    .toContain('Line 1: 2 × 1,500 IQD = 3,000 IQD, not 3,500 IQD')
  expect(draftWarnings(draft([{ quantity: 1, unit_price: 3, line_total: 3 }])))
    .toContain('Line 1: 3 IQD looks too small. Did you mean 3,000 IQD?')
  expect(draftWarnings(draft([{ quantity: 1, unit_price: -500, line_total: -500 }]))).toEqual([])
  expect(draftWarnings(draft([{ quantity: 1, unit_price: 3500, line_total: 3500 }], { receipt_total: 4000 })))
    .toContain('Items add up to 3,500 IQD but the receipt says 4,000 IQD')
})

test('draftWarnings allows 1 IQD or 1 cent of rounding', () => {
  expect(draftWarnings(draft([{ quantity: 3, unit_price: 333.33, line_total: 1000 }]))).toEqual([])
  expect(draftWarnings(draft([{ quantity: 1, unit_price: 1.11, line_total: 1.12 }], { currency: 'USD' }))).toEqual([])
  expect(draftWarnings(draft([{ quantity: 1, unit_price: 1.11, line_total: 1.13 }], { currency: 'USD' })))
    .toEqual(['Line 1: 1 × $1.11 = $1.11, not $1.13'])
})

test('draftWarnings gives at most one small-amount warning per line and none for USD', () => {
  expect(draftWarnings(draft([{ quantity: 2, unit_price: 3, line_total: 6 }])))
    .toEqual(['Line 1: 6 IQD looks too small. Did you mean 6,000 IQD?'])
  expect(draftWarnings(draft([{ quantity: 1, unit_price: 3, line_total: 3 }], { currency: 'USD' }))).toEqual([])
})

test('draftErrors', () => {
  expect(draftErrors(draft([{ item: '' }]), { usdRateSet: true })).toContain('Line 1: item name is empty')
  expect(draftErrors(draft([{ quantity: 0 }]), { usdRateSet: true })).toContain('Line 1: quantity must be more than 0')
  expect(draftErrors(draft([{ line_total: null }]), { usdRateSet: true })).toContain('Line 1: line total is missing')
  expect(draftErrors(draft([{}], { currency: 'USD' }), { usdRateSet: false })).toContain('Set the USD → IQD rate in Settings first')
})

test('draftErrors passes a good draft and blocks one with no items', () => {
  expect(draftErrors(draft([{}]), { usdRateSet: false })).toEqual([])
  expect(draftErrors(draft([{ item: '   ' }]), { usdRateSet: true })).toEqual(['Line 1: item name is empty'])
  expect(draftErrors(draft([]), { usdRateSet: true })).toEqual(['Add at least one item'])
})

test('prices below the smallest note become thousands; real ones and dollars stay', () => {
  const d = draft([{ unit_price: 5, line_total: 5 }, { unit_price: 1000, line_total: 2000, quantity: 2 }])
  expect(inThousands(d).items.map((i) => [i.unit_price, i.line_total])).toEqual([[5000, 5000], [1000, 2000]])
  expect(tooSmall(249, 'IQD')).toBe(true)
  expect(tooSmall(250, 'IQD')).toBe(false)
  expect(tooSmall(5, 'USD')).toBe(false)
  expect(tooSmall(0, 'IQD')).toBe(false)
})

test('odd prices: only dinars that no notes add up to', () => {
  expect([5003, 1240, 251].map((n) => isOddPrice(n, 'IQD'))).toEqual([true, true, true])
  expect([250, 5000, 12750, 100, -1025, null].map((n) => isOddPrice(n, 'IQD'))).toEqual([false, false, false, false, false, false])
  expect(isOddPrice(300, 'USD')).toBe(false)
  expect([5003, 1205, 2505, 23480].map(payable)).toEqual([5000, 1250, 2500, 23500])
})
