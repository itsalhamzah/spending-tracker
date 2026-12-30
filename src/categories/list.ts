import { fold } from '../domain/search'
import { CATEGORIES, type Category, type OwnCategory, type ParsedDraft } from '../domain/types'
import { guessCategory } from '../entry/categories'
import { CATEGORY_COLORS, MORE_COLORS } from '../insights/colors'

/*
 * The categories, in order: the eight, as they come or as they were changed, and the ones that were added. Everything that shows
 * a category or offers a choice of them asks here. What is stored with a purchase is only the `id`.
 */

export interface CategoryInfo {
  id: Category
  name: string
  color: string
  /** A key of CATEGORY_ICONS (screens/components/category-icons.ts). */
  icon: string
  position: number
  hidden: boolean
}

export interface CategoryList {
  /** Hidden ones too. */
  all: CategoryInfo[]
  /** The ones to choose from. */
  shown: CategoryInfo[]
  /** One that isn't in the list, typed into the Sheet by hand, goes by its own name and looks like Other. */
  of: (id: Category) => CategoryInfo
  /** To choose from when `current` is chosen already, which may be hidden or unknown by now. */
  choices: (current: Category) => CategoryInfo[]
  /** These ones in the order of the list, unknown ones at the end. */
  sort: (ids: Iterable<Category>) => CategoryInfo[]
}

export const OTHER = 'Other'
export const MAX_NAME = 20

const ICONS = ['food', 'basket', 'bus', 'bag', 'health', 'coffee', 'bill', 'tag'] // of the eight, in their order
const STEP = 10
const BUILT_IN: CategoryInfo[] = CATEGORIES.map((id, i) => ({
  id, name: id, color: CATEGORY_COLORS[id], icon: ICONS[i], position: (i + 1) * STEP, hidden: false,
}))

/** Other is always the last one, and always there: it takes what fits nowhere else. */
const place = (c: CategoryInfo) => (c.id === OTHER ? Infinity : c.position)

/** A row as the app uses it. The Sheet can be edited by hand, so a cell may be empty or hold something that is no colour. */
function infoOf(row: OwnCategory, original: CategoryInfo | undefined, other: CategoryInfo): CategoryInfo {
  return {
    id: row.id,
    name: row.name?.trim() || row.id,
    color: /^#[0-9a-f]{6}$/i.test(row.color) ? row.color : (original ?? other).color,
    icon: row.icon || (original ?? other).icon,
    position: row.position ?? original?.position ?? CATEGORIES.length * STEP,
    hidden: !!row.hidden && row.id !== OTHER,
  }
}

export function categoryList(rows: OwnCategory[] = []): CategoryList {
  const byId = new Map(BUILT_IN.map((c) => [c.id, c]))
  for (const row of rows) if (!row.deleted) byId.set(row.id, infoOf(row, byId.get(row.id), byId.get(OTHER)!))
  const all = [...byId.values()].sort((a, b) => place(a) - place(b) || (a.name < b.name ? -1 : 1))
  const shown = all.filter((c) => !c.hidden)
  const other = byId.get(OTHER)!
  const of = (id: Category) => byId.get(id) ?? { ...other, id, name: id }
  return {
    all, shown, of,
    choices: (current) => (shown.some((c) => c.id === current) ? shown : [...shown, of(current)]),
    sort: (ids) => {
      const wanted = new Set(ids)
      return [...all.filter((c) => wanted.has(c.id)), ...[...wanted].filter((id) => !byId.has(id)).sort().map(of)]
    },
  }
}

/**
 * The same purchases, none in a hidden category: what was bought in one the last time is guessed anew from its name. The text is
 * read before this, because what a thing is also tells whether a number is its price.
 */
export function withoutHidden(d: ParsedDraft, list: CategoryList): ParsedDraft {
  if (!d.items.some((i) => list.of(i.category).hidden)) return d
  const guess = (name: string) => { const id = guessCategory(name, new Map()); return list.of(id).hidden ? OTHER : id }
  return { ...d, items: d.items.map((i) => (list.of(i.category).hidden ? { ...i, category: guess(i.item) } : i)) }
}

/** Spaces as they show, and no invisible marks that say which way the text runs. */
export const cleanName = (text: string) => text.normalize('NFC').replace(/[\u200e\u200f\u061c\u202a-\u202e\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim()

/** Capitals, accents and spaces don't make another name. */
const sameName = (a: string, b: string) => fold(a).replace(/\s/g, '') === fold(b).replace(/\s/g, '')

/** What is wrong with a name for the category `id`, or for a new one; null when nothing is. */
export function nameProblem(text: string, list: CategoryList, id?: Category): string | null {
  const name = cleanName(text)
  if (!name) return 'Enter a name'
  if ([...name].length > MAX_NAME) return `Use ${MAX_NAME} letters or fewer`
  // The Sheet would take "=…" or "+…" for a sum.
  if (!/^[\p{L}\p{N}\p{Extended_Pictographic}]/u.test(name)) return 'Start with a letter or a number'
  const taken = list.all.find((c) => c.id !== id && sameName(c.name, name))
  if (!taken) return null
  return taken.hidden ? `You have ${taken.name} already, but it is hidden` : `You have ${taken.name} already`
}

/**
 * What to store for a new category: its name, so that the Sheet can be read. When one of the eight has that name underneath
 * (Food, renamed to Eating out), a number after it keeps the two apart.
 */
export function newId(name: string, list: CategoryList): Category {
  const taken = (id: string) => list.all.some((c) => sameName(c.id, id))
  for (let n = 1; ; n++) {
    const id = n === 1 ? name : `${name} ${n}`
    if (!taken(id)) return id
  }
}

export const PALETTE: readonly string[] = [...CATEGORIES.map((c) => CATEGORY_COLORS[c]), ...MORE_COLORS]

/** A colour for a new category: one that is used least, and never that of its neighbours in the list. */
export function freeColor(list: CategoryList): string {
  const uses = (color: string) => list.all.filter((c) => c.color.toLowerCase() === color).length
  const neighbours = list.shown.slice(-2).map((c) => c.color.toLowerCase())
  const free = [...MORE_COLORS, ...PALETTE].filter((c) => !neighbours.includes(c))
  return free.reduce((best, c) => (uses(c) < uses(best) ? c : best))
}

/** Where a new category stands: after all the others, before Other. */
export const nextPosition = (list: CategoryList) => Math.max(0, ...list.all.filter((c) => c.id !== OTHER).map((c) => c.position)) + STEP

/** The positions that change when a category moves one place up (-1) or down (1) among those that are shown. */
export function movedPositions(list: CategoryList, id: Category, by: -1 | 1): Map<Category, number> {
  const order = list.shown.filter((c) => c.id !== OTHER)
  const from = order.findIndex((c) => c.id === id), to = from + by
  if (from < 0 || to < 0 || to >= order.length) return new Map()
  const all = list.all.filter((c) => c.id !== OTHER)
  const next = all.filter((c) => c.id !== id)
  next.splice(next.indexOf(order[to]) + (by === 1 ? 1 : 0), 0, order[from])
  return new Map(next.map((c, i) => [c.id, (i + 1) * STEP] as const).filter(([key, position]) => list.of(key).position !== position))
}
