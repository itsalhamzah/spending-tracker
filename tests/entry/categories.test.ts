import { expect, test } from 'vitest'
import { guessCategory } from '../../src/entry/categories'

test('guessCategory prefers his own history', () => {
  expect(guessCategory('Tea', new Map([['tea', 'Groceries']]))).toBe('Groceries')
  expect(guessCategory('Tea', new Map())).toBe('Café')
  expect(guessCategory('Socks', new Map())).toBe('Other')
})
