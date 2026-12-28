import { expect, test } from 'vitest'
import { guessCategory } from '../../src/entry/categories'

test('guessCategory prefers his own history', () => {
  expect(guessCategory('Tea', new Map([['tea', 'Groceries']]))).toBe('Groceries')
  expect(guessCategory('Tea', new Map())).toBe('Café')
  expect(guessCategory('Socks', new Map())).toBe('Other')
})
test('guessCategory matches whole words only', () => {
  for (const n of ['Steak', 'Toilet Brush', 'Cabbage', 'Headphones']) expect(guessCategory(n, new Map())).toBe('Other')
  expect(guessCategory('Water Bill', new Map())).toBe('Bills')
  expect(guessCategory('Café Latte', new Map())).toBe('Café')
})
test('everyday shop items land in Groceries', () => {
  for (const name of ['Pepsi', 'Indomie', 'Ketchup', 'Mayo Sauce', 'Fries', 'Tissue', 'Wipe', 'Toilet Paper'])
    expect(guessCategory(name, new Map())).toBe('Groceries')
  expect(guessCategory('Sandwich', new Map())).toBe('Food')
  expect(guessCategory('Fried Chicken', new Map())).toBe('Food')
  expect(guessCategory('Chicken', new Map())).toBe('Groceries')
})
