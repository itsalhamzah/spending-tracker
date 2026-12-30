import { expect, test } from 'vitest'
import type { SavingsPlace } from '../../src/domain/types'
import { methodOf, placeFor, takePlace } from '../../src/money/paid-from'

const place = (name: string, over: Partial<SavingsPlace> = {}): SavingsPlace => ({
  id: name, name, currency: 'IQD', goal: null, archived: false, created_at: '', updated_at: '', sync_status: 'synced', deleted: false, ...over,
})

test.each([
  ['QI Card', 'qi'], ['Qi', 'qi'], ['My QiCard', 'qi'], ['FIB', 'fib'], ['FIB savings', 'fib'], ['Zain Cash', 'zaincash'], ['ZainCash', 'zaincash'],
  ['Card', 'card'], ['Bank card', 'card'], ['Safe', null], ['Qian trip', null], ['Fiber', null], ['Cash box', null], ['Card games', null],
])('the place %s stands for %s', (name, method) => expect(methodOf(place(name))).toBe(method))

test('a way of paying takes the money of its own place, and is never a guess between two', () => {
  const qi = place('QI Card'), safe = place('Safe')
  expect(placeFor('qi', [safe, qi])).toBe(qi)
  expect(placeFor('card', [safe, qi])).toBeNull()
  expect(placeFor('cash', [safe, qi])).toBeNull()
  expect(placeFor(null, [qi])).toBeNull()
  expect(placeFor('qi', [place('QI Card', { archived: true })])).toBeNull()
  expect(placeFor('fib', [place('FIB'), place('FIB dollars', { currency: 'USD' })])).toBeNull()
})

test.each([
  ['shoes 50000 from Safe', 'shoes 50000 ', 'Safe'],
  ['shoes 50000 from my safe at Mazi', 'shoes 50000 at Mazi', 'Safe'],
  ['from the safe 50000 for shoes', '50000 for shoes', 'Safe'],
  ['rent 300000 out of  north  bank', 'rent 300000 ', 'North Bank'],
  ['bread 1000 from Safeway', 'bread 1000 from Safeway', undefined],
  ['a safe 90000', 'a safe 90000', undefined],
  ['tea 1000 from Old', 'tea 1000 from Old', undefined],
])('%s', (said, text, name) => {
  const found = takePlace(said, [place('Safe'), place('North Bank'), place('Old', { archived: true })])
  expect([found.text, found.place?.name]).toEqual([text, name])
})
