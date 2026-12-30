import { describe, expect, test } from 'vitest'
import type { Receipt } from '../../src/domain/types'
import { guessCategory } from '../../src/entry/categories'
import { nearShop, type Shop, shopsUsed } from '../../src/entry/nearShop'
import { parseEntryText } from '../../src/entry/parseText'

const SHOPS: Shop[] = [{ name: 'Mazi', count: 9 }, { name: 'Corner Shop', count: 4 }, { name: 'Family Mall', count: 1 }, { name: 'Zed', count: 5 }, { name: 'Branch 12', count: 3 }]
/** The text after a tap on the offer, or null when nothing is offered. */
const meant = (text: string, shops = SHOPS) => {
  const { draft } = parseEntryText(text, { today: '2026-12-28', categoryFor: (name) => guessCategory(name, new Map()), places: shops.map((s) => s.name) })
  return nearShop(text, draft, shops)?.text ?? null
}

describe('one small slip away from a shop he knows', () => {
  test.each([
    ['bread 1000 at Maziy', 'bread 1000 at Mazi'], ['bread 1000 at maziy', 'bread 1000 at Mazi'], ['bread 1000 at mzi', 'bread 1000 at Mazi'], ['bread 1000 at Amzi', 'bread 1000 at Mazi'], ['bread 1000 at Mazo', 'bread 1000 at Mazi'],
    ['bread 1000 from Maziy yesterday', 'bread 1000 from Mazi yesterday'], ['Maziy: bread 1000', 'Mazi: bread 1000'], ['at maziy bread 1000', 'at Mazi bread 1000'], ['bread at maziy 1000', 'bread at Mazi 1000'],
    ['bread 1000 at corner shpo', 'bread 1000 at Corner Shop'], ['bread 1000 at Cornr Shpo', 'bread 1000 at Corner Shop'], ['bread 1000 at family  mal', 'bread 1000 at Family Mall'], ['maziy bread 1000 at maziy', 'maziy bread 1000 at Mazi'],
    ['I went to Maziy and bought bread for 1000', 'I went to Mazi and bought bread for 1000'],
  ])('%s', (text, want) => { expect(meant(text)).toBe(want) })
})

test.each([
  'bread 1000 at Mazi', 'bread 1000 at MAZI', 'bread 1000', 'bread 1000 at Bazaar', 'bread 1000 at Zad', // under 4 letters
  'bread 1000 at Mzo', 'bread 1000 at Branch 13', 'bread 1000 at KFC', 'bread 1000 at', 'bread 1000 at Mazi Cafe', '',
])('nothing is offered: %s', (text) => { expect(meant(text)).toBeNull() })

test('only when it is clearly one shop, and not one that he goes to', () => {
  expect(meant('bread 1000 at Maza', [...SHOPS, { name: 'Mazo', count: 2 }])).toBeNull() // Mazi or Mazo?
  expect(meant('bread 1000 at Maziy', [...SHOPS, { name: 'Maziy', count: 1 }])).toBe('bread 1000 at Mazi') // saved once by mistake
  expect(meant('bread 1000 at Maziy', [...SHOPS, { name: 'Maziy', count: 2 }])).toBeNull()
  expect(meant('bread 1000 at Mazi', [{ name: 'Mazi', count: 1 }, { name: 'Maziy', count: 1 }])).toBeNull()
})

test('the shops and how often', () => {
  const at = (store: string, more: Partial<Receipt> = {}) => ({ store, deleted: false, recurring_id: null, ...more }) as Receipt
  expect(shopsUsed([at('mazi'), at('Mazi '), at('Mazi'), at('Corner Shop'), at('Corner Shop', { deleted: true }), at('Internet', { recurring_id: 'x' }), at('')])).toEqual([{ name: 'Mazi', count: 3 }, { name: 'Corner Shop', count: 1 }])
})
