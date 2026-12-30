import { expect, test } from 'vitest'
import { guessCategory } from '../../src/entry/categories'
import { parseEntryText } from '../../src/entry/parseText'

/*
 * Made-up lists with full and short prices, counts with an x, people who came along, misplaced commas and a day, put together in many
 * ways. Any of them may be refused, but one that is read must have the right amounts, counts and day.
 */
const TODAY = '2027-01-03'
const NAMES = ['taxi', 'bread', 'milk', 'kebab', 'coffee', 'lunch', 'tomato', 'cola', 'shampoo', 'haircut', 'rice', 'fuel', 'orange juice', 'sim card']
const DAYS: [string, string][] = [
  ['yest', '2027-01-02'], ['25/12', '2026-12-25'], ['on 25/12', '2026-12-25'], ['25-12', '2026-12-25'], ['25.12', '2026-12-25'], ['28 Dec', '2026-12-28'], ['Dec 28', '2026-12-28'], ['4 march', '2026-03-04'],
  ['the 25th', '2026-12-25'], ['on the 2nd', '2027-01-02'], ['25/12/2025', '2025-12-25'], ['December 5th', '2026-12-05'], ['7/8', '2026-08-07'], ['12/25', '2026-12-25'],
]

let seed = 20270103
const random = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
const pick = <T>(all: readonly T[]) => all[Math.floor(random() * all.length)]

// In parts, because a slow machine needs longer for all of them than one test may take.
test.each([1, 2, 3, 4, 5, 6])('no made-up list is read wrong, part %i of 6', () => {
  let accepted = 0
  const wrong: string[] = []
  for (let n = 0; n < 1000; n++) {
    const prices = pick(['full', 'short', 'mixed'])
    const lines = Array.from({ length: 1 + Math.floor(random() * 3) }, () => {
      const name = pick(NAMES), full = prices === 'full' || (prices === 'mixed' && random() < 0.5)
      const price = full ? 250 * (4 + Math.floor(random() * 300)) : 1 + Math.floor(random() * 90)
      const p = full && random() < 0.5 ? price.toLocaleString('en-US') : String(price), count = pick([2, 3, 4, 12])
      if (random() < 0.05) return { text: `${name} ${pick([20, 40, 90])}${pick([',00', ',10', ',0000'])}`, total: null, count: 1 }
      const [text, total, q] = pick([
        [`${name} ${p}`, price, 1], [`${name} for ${p}`, price, 1], [`${name} x${count} ${p}`, price, count], [`${count}x ${name} ${p}`, price, count], [`${name} ${count}x ${p}`, price, count],
        [`${name} x${count} ${p} each`, price * count, count], [`${name} ${count} x ${p}`, price * count, count], [`${name} ${p} with Ali and Sara`, price, 1], [`${name} with my family ${p}`, price, 1],
      ] as const)
      return { text, total, count: q }
    })
    const list = lines.map((l) => l.text).join(pick(['\n', ', ', ' and ', ' ']))
    const [day, date] = random() < 0.5 ? pick(DAYS) : ['', null]
    const text = pick([`${day} ${list}`, `${list} ${day}`, `${day}\n${list}`]).trim()
    const { draft, problems } = parseEntryText(text, { today: TODAY, categoryFor: (name) => guessCategory(name, new Map()) })
    if (problems.length > 0) continue
    accepted++
    const right = draft.date === date && draft.items.length === lines.length
      && draft.items.every((i, k) => i.quantity === lines[k].count && lines[k].total === (i.line_total ?? i.quantity * i.unit_price!))
    if (!right) wrong.push(text)
  }
  expect(wrong).toEqual([])
  expect(accepted).toBeGreaterThan(660)
})
