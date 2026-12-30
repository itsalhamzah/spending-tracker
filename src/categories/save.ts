import { db } from '../db/db'
import { saveRecord } from '../db/records'
import type { Category } from '../domain/types'
import { type CategoryInfo, categoryList, cleanName, movedPositions, nameProblem, newId, nextPosition, OTHER } from './list'

export type Look = Pick<CategoryInfo, 'name' | 'color' | 'icon'>

/** Read again inside the saving, so that a second tap can't make a second category. */
const inOne = <T>(work: (list: ReturnType<typeof categoryList>) => Promise<T>) =>
  db.transaction('rw', db.categories, async () => work(categoryList(await db.categories.toArray())))

const check = (name: string, list: ReturnType<typeof categoryList>, id?: Category) => {
  const problem = nameProblem(name, list, id)
  if (problem) throw new Error(problem)
  return cleanName(name)
}

/** Adds a category and returns what to store for it. `id` is given for one that entries have already, but the list doesn't. */
export const addCategory = (look: Look, id?: Category): Promise<Category> => inOne(async (list) => {
  const name = check(look.name, list)
  const key = id ?? newId(name, list)
  await saveRecord('categories', { ...look, name, id: key, position: nextPosition(list), hidden: false })
  return key
})

export const changeCategory = (id: Category, change: Partial<Look & { hidden: boolean }>): Promise<void> => inOne(async (list) => {
  if (change.hidden && id === OTHER) throw new Error('Other is always there, for what fits nowhere else')
  const now = list.of(id)
  const renamed = change.name !== undefined && change.name !== now.name
  await saveRecord('categories', { ...now, ...change, name: renamed ? check(change.name!, list, id) : now.name })
})

/** One place up or down in the list. */
export const moveCategory = (id: Category, by: -1 | 1): Promise<void> => inOne(async (list) => {
  for (const [key, position] of movedPositions(list, id, by)) await saveRecord('categories', { ...list.of(key), position })
})
