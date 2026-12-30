import { expect, test } from 'vitest'
import { categoryList, cleanName, freeColor, MAX_NAME, movedPositions, nameProblem, newId, nextPosition, PALETTE, withoutHidden } from '../../src/categories/list'
import { CATEGORIES, type OwnCategory } from '../../src/domain/types'
import { CATEGORY_COLORS, MORE_COLORS } from '../../src/insights/colors'
import { CATEGORY_ICONS, COLOR_NAMES } from '../../src/screens/components/category-icons'

const own = (id: string, over: Partial<OwnCategory> = {}): OwnCategory => ({
  id, name: id, color: '#0488a6', icon: 'school', position: 80, hidden: false, created_at: '', updated_at: '', sync_status: 'synced', deleted: false, ...over,
})
const names = (list: Array<{ name: string }>) => list.map((c) => c.name)

test('without any rows the eight are there as they always were', () => {
  const list = categoryList()
  expect(names(list.shown)).toEqual([...CATEGORIES])
  expect(list.all.map((c) => [c.id, c.color])).toEqual(Object.entries(CATEGORY_COLORS))
  for (const c of list.all) expect(CATEGORY_ICONS).toHaveProperty(c.icon)
})

test('new ones come after the eight and before Other, which stays last', () => {
  const list = categoryList([own('Travel', { position: 90 }), own('Education'), own('Other', { position: 5, name: 'Rest' })])
  expect(names(list.shown).slice(6)).toEqual(['Bills', 'Education', 'Travel', 'Rest'])
  expect(nextPosition(list)).toBe(100)
})

test('a new name is shown for what is stored under the old one', () => {
  const list = categoryList([own('Café', { name: 'Coffee', position: 60 })])
  expect(list.of('Café')).toMatchObject({ id: 'Café', name: 'Coffee' })
  expect(names(list.shown)[5]).toBe('Coffee')
})

test('a hidden one is offered no more, only kept where it is chosen already; Other can not be hidden', () => {
  const list = categoryList([own('Café', { hidden: true, position: 60 }), own('Other', { hidden: true })])
  expect(names(list.shown)).not.toContain('Café')
  expect(names(list.shown)).toContain('Other')
  expect(names(list.choices('Food'))).toEqual(names(list.shown))
  expect(names(list.choices('Café'))).toEqual([...names(list.shown), 'Café'])
})

test('one the list does not have goes by its own name, looks like Other and is sorted to the end', () => {
  const list = categoryList([own('Travel')])
  const { id: _id, name: _name, ...other } = list.of('Other')
  expect(list.of('Restaurant')).toEqual({ ...other, id: 'Restaurant', name: 'Restaurant' })
  expect(names(list.choices('Restaurant')).at(-1)).toBe('Restaurant')
  expect(names(list.sort(['Zoo', 'Other', 'Restaurant', 'Travel', 'Food']))).toEqual(['Food', 'Travel', 'Other', 'Restaurant', 'Zoo'])
  expect(list.of('constructor').name).toBe('constructor')
})

test('names: what is refused, and why', () => {
  const list = categoryList([own('Travel'), own('Pets', { hidden: true })])
  expect(nameProblem('  ', list)).toBe('Enter a name')
  expect(nameProblem('x'.repeat(MAX_NAME + 1), list)).toMatch('20 letters')
  for (const taken of ['travel', ' T ravel ', 'TRAVEL', 'cafe']) expect(nameProblem(taken, list)).toMatch(/You have (Travel|Café) already/)
  expect(nameProblem('pets', list)).toBe('You have Pets already, but it is hidden')
  for (const sum of ['=1+1', '+5', '-Pets', '@home', "'x"]) expect(nameProblem(sum, list)).toBe('Start with a letter or a number')
  for (const fine of ['Education', 'سفر وسياحة', 'خوێندن', '🎓 School', '2nd car', 'Kids & school']) expect(nameProblem(fine, list)).toBeNull()
  // Its own name, written another way, is no other category's.
  expect(nameProblem('TRAVEL', list, 'Travel')).toBeNull()
  expect(nameProblem('Food', list, 'Travel')).toMatch('You have Food already')
})

test('a name is kept without extra spaces and invisible marks', () => {
  expect(cleanName('  Kids   and\nschool ')).toBe('Kids and school')
  expect(cleanName('\u200fسفر\u200e')).toBe('سفر')
  expect(cleanName('Cafe\u0301s')).toBe('Cafés')
})

test('what is stored is the name, with a number when something else is stored under it', () => {
  const list = categoryList([own('Food', { name: 'Eating out', position: 10 })])
  expect(nameProblem('Food', list)).toBeNull()
  expect([newId('Travel', list), newId('Food', list), newId('food', list)]).toEqual(['Travel', 'Food 2', 'food 2'])
  expect(newId('Food', categoryList([own('Food', { name: 'Eating out' }), own('Food 2', { name: 'Snacks' })]))).toBe('Food 3')
})

test('each new category gets a colour that nothing near it has, and all can be picked by name', () => {
  const rows: OwnCategory[] = []
  for (let n = 0; n < 20; n++) {
    const list = categoryList(rows)
    const color = freeColor(list)
    if (n < MORE_COLORS.length) expect(list.all.map((c) => c.color)).not.toContain(color)
    expect(list.shown.slice(-2).map((c) => c.color)).not.toContain(color)
    rows.push(own(`New ${n}`, { color, position: nextPosition(list) }))
  }
  expect(COLOR_NAMES.map(([color]) => color).sort()).toEqual([...PALETTE].sort())
  expect(new Set(COLOR_NAMES.map(([, name]) => name)).size).toBe(PALETTE.length)
})

test('one place up or down changes only the positions it has to', () => {
  const list = categoryList([own('Travel')])
  expect(movedPositions(list, 'Travel', -1)).toEqual(new Map([['Travel', 70], ['Bills', 80]]))
  expect([movedPositions(list, 'Food', -1).size, movedPositions(list, 'Travel', 1).size, movedPositions(list, 'Other', -1).size]).toEqual([0, 0, 0])
  // It jumps over a hidden one, and equal positions typed into the Sheet are put right.
  const hidden = categoryList([own('Bills', { hidden: true, position: 70 }), own('Travel')])
  expect(movedPositions(hidden, 'Travel', -1)).toEqual(new Map([['Travel', 60], ['Café', 70], ['Bills', 80]]))
  const equal = categoryList([own('A'), own('B'), own('C')])
  expect(movedPositions(equal, 'C', -1)).toEqual(new Map([['C', 90], ['B', 100]]))
})

test('nothing is put in a hidden category', () => {
  const list = categoryList([own('Café', { hidden: true, position: 60 }), own('Treats', { hidden: true })])
  const line = (item: string, category: string) => ({ item, original_text: null, quantity: 1, unit: 'pc' as const, unit_price: 1, line_total: 1, category })
  const draft = { store: null, date: null, currency: null, payment_method: null, receipt_total: null, warnings: [], items: [line('Coffee', 'Café'), line('Pizza', 'Treats'), line('Taxi', 'Transport')] }
  expect(withoutHidden(draft, list).items.map((i) => i.category)).toEqual(['Other', 'Food', 'Transport'])
  expect(withoutHidden(draft, categoryList())).toBe(draft)
})
