import { useLiveQuery } from 'dexie-react-hooks'
import { ChevronRight, Plus } from 'lucide-react'
import { useState } from 'react'
import { type CategoryInfo, OTHER } from '../categories/list'
import { movePast, namesOutside, pastOf } from '../categories/past'
import { addCategory, changeCategory, type Look, moveCategory } from '../categories/save'
import { db } from '../db/db'
import type { Category } from '../domain/types'
import { useCategories } from '../hooks/useCategories'
import { useSave } from '../hooks/useSave'
import { CategoryForm } from './components/CategoryForm'
import { CategoryDisc } from './components/discs'
import { RowBody, rowClass } from './components/Row'
import { deletedWithUndo } from './components/saved-toast'
import { Screen } from './components/Screen'
import { Sheet } from './components/Sheet'
import { showToast } from './components/toast-store'
import { cardClass, Field, inputClass, secondaryButton, SectionTitle } from './components/ui'

/** What is open: a category, or a new one; with an `id` it is one that entries have already but the list doesn't. */
type Open = { edit: Category } | { add: Category | null } | null

/** The categories in the order in which they are offered: change one, add one, or hide one that is no longer used. */
export function CategoriesScreen() {
  const list = useCategories()
  const used = useLiveQuery(async () => (await db.items.orderBy('category').uniqueKeys()) as Category[], [], [])
  const [open, setOpen] = useState<Open>(null)
  const known = new Set(list.all.map((c) => c.id))
  const unknown = list.sort(used.filter((c) => !known.has(c)))
  const hidden = list.all.filter((c) => c.hidden)
  const close = () => setOpen(null)

  const rows = (categories: CategoryInfo[], onOpen: (c: CategoryInfo) => void, label: string) => (
    <ul aria-label={label} className={`${cardClass} divide-y divide-line overflow-hidden`}>
      {categories.map((c) => (
        <li key={c.id}>
          <button type="button" className={rowClass} onClick={() => onOpen(c)}>
            <RowBody disc={<CategoryDisc category={c.id} />} title={c.name} sub={c.name !== c.id && <span className="truncate">{`${c.id} in the Sheet`}</span>}>
              <ChevronRight size={18} className="shrink-0 text-muted" aria-hidden="true" />
            </RowBody>
          </button>
        </li>
      ))}
    </ul>
  )

  return (
    <Screen title="Categories" back={{ to: '/settings', label: 'Settings' }}>
      {rows(list.shown, (c) => setOpen({ edit: c.id }), 'Categories')}
      <button type="button" className={`${secondaryButton} mt-3 w-full`} onClick={() => setOpen({ add: null })}><Plus size={16} aria-hidden="true" />New category</button>
      {unknown.length > 0 && (
        <>
          <SectionTitle>Not in your list</SectionTitle>
          <p className="-mt-1 mb-2 text-sm text-muted">Some purchases have these, from the Sheet. Tap one to add it.</p>
          {rows(unknown, (c) => setOpen({ add: c.id }), 'Not in your list')}
        </>
      )}
      {hidden.length > 0 && (
        <>
          <SectionTitle>Hidden</SectionTitle>
          {rows(hidden, (c) => setOpen({ edit: c.id }), 'Hidden')}
        </>
      )}
      {open && 'edit' in open && <EditSheet category={list.of(open.edit)} onClose={close} />}
      {open && 'add' in open && <AddSheet id={open.add} onClose={close} />}
    </Screen>
  )
}

function AddSheet({ id, onClose }: { id: Category | null; onClose: () => void }) {
  const { busy, failure, run } = useSave()
  const [typed, setTyped] = useState(false)
  const add = async (look: Look) => {
    if (await run(async () => { await addCategory(look, id ?? undefined) })) { showToast('Saved'); onClose() }
  }
  return (
    <Sheet title="New category" typed={typed} onClose={onClose}>
      <CategoryForm name={id ?? undefined} busy={busy} onSave={(look) => void add(look)} onTyped={() => setTyped(true)} />
      {failure && <p role="alert" className="mt-3 text-sm text-bad">{failure}</p>}
    </Sheet>
  )
}

function EditSheet({ category, onClose }: { category: CategoryInfo; onClose: () => void }) {
  const list = useCategories()
  const { busy, failure, run } = useSave()
  const [typed, setTyped] = useState(false)
  const [moving, setMoving] = useState(false)
  const { id, name, hidden } = category
  const order = list.shown.filter((c) => c.id !== OTHER).map((c) => c.id)
  const at = order.indexOf(id)

  const save = async (look: Look) => {
    if (await run(() => changeCategory(id, look))) { showToast('Saved'); onClose() }
  }
  const hide = async () => {
    if (!(await run(() => changeCategory(id, { hidden: !hidden })))) return
    showToast(hidden ? 'Shown again' : deletedWithUndo(name, () => changeCategory(id, { hidden: false }), 'Hidden'))
    onClose()
  }

  if (moving) return <PastSheet category={category} onClose={onClose} />
  return (
    <Sheet title="Edit category" typed={typed} onClose={onClose}>
      <CategoryForm existing={category} busy={busy} onSave={(look) => void save(look)} onTyped={() => setTyped(true)} />
      {failure && <p role="alert" className="mt-3 text-sm text-bad">{failure}</p>}
      <div className="mt-4 grid grid-cols-2 gap-3 border-t border-line pt-4">
        {at >= 0 && (
          <>
            <button type="button" className={secondaryButton} disabled={busy || at === 0} onClick={() => void run(() => moveCategory(id, -1))}>Move up</button>
            <button type="button" className={secondaryButton} disabled={busy || at === order.length - 1} onClick={() => void run(() => moveCategory(id, 1))}>Move down</button>
          </>
        )}
        <button type="button" className={`${secondaryButton} col-span-2`} disabled={busy} onClick={() => setMoving(true)}>Move past purchases here</button>
        {id !== OTHER && <button type="button" className={`${secondaryButton} col-span-2`} disabled={busy} onClick={() => void hide()}>{hidden ? 'Show again' : 'Hide'}</button>}
      </div>
      {id !== OTHER && <p className="mt-2 text-sm text-muted">{hidden ? 'It is no longer offered. What is in it stays.' : 'Hiding stops offering it. What is in it stays.'}</p>}
    </Sheet>
  )
}

/** Every past purchase of one thing, moved here at once. */
function PastSheet({ category: { id, name }, onClose }: { category: CategoryInfo; onClose: () => void }) {
  const { busy, failure, run } = useSave()
  const [item, setItem] = useState('')
  const names = useLiveQuery(() => namesOutside(id), [id], [])
  const found = useLiveQuery(async () => (item.trim() ? { item, count: (await pastOf(item, id)).length } : null), [item, id])
  const count = found?.item === item ? found.count : 0
  const move = () => run(async () => {
    const { count, undo } = await movePast(item, id)
    showToast(deletedWithUndo(`${item.trim()} · ${count}`, undo, `Moved to ${name}`))
    onClose()
  })
  return (
    <Sheet title={`Move to ${name}`} typed={item !== ''} onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (count > 0 && !busy) void move() }}>
        <Field label="Item">
          <input className={inputClass} dir="auto" autoComplete="off" autoCapitalize="words" list="outside-names" placeholder="Haircut" value={item} onChange={(e) => setItem(e.target.value)} />
        </Field>
        <datalist id="outside-names">{names.map((n) => <option key={n} value={n} />)}</datalist>
        <p className="text-sm text-muted">Every past purchase with this name moves here. Prices and days stay as they are.</p>
        {failure && <p role="alert" className="text-sm text-bad">{failure}</p>}
        <button type="submit" className={`${secondaryButton} w-full`} disabled={count === 0 || busy}>
          {count > 0 ? `Move ${count} ${count === 1 ? 'purchase' : 'purchases'}` : item.trim() && found?.item === item ? 'Nothing with this name to move' : 'Move'}
        </button>
      </form>
    </Sheet>
  )
}
