import { Check, ChevronDown, Plus } from 'lucide-react'
import { useRef, useState } from 'react'
import { addCategory, type Look } from '../../categories/save'
import type { Category } from '../../domain/types'
import { useCategories } from '../../hooks/useCategories'
import { useSave } from '../../hooks/useSave'
import { CategoryForm } from './CategoryForm'
import { CategoryDisc, CategoryIcon, Disc } from './discs'
import { Sheet } from './Sheet'

/** The category of one item in the preview, or null while it isn't known yet: a button that opens all of them to choose from, and a way to add one. */
export function CategoryPicker({ item, category, onPick }: { item: string; category: Category | null; onPick: (category: Category) => void }) {
  const list = useCategories()
  const name = category === null ? null : list.of(category).name
  const [open, setOpen] = useState<false | 'choose' | 'new'>(false)
  const [typed, setTyped] = useState(false)
  const { busy, failure, run } = useSave()
  const button = useRef<HTMLButtonElement>(null)
  // Focus goes back to the button, not to the text: that would bring up the keyboard over Add.
  const close = () => { setOpen(false); setTyped(false); button.current?.focus() }
  const add = (look: Look) => run(async () => { onPick(await addCategory(look)); close() })
  return (
    <>
      {/* One width for every category, so the amounts beside them line up. */}
      <button ref={button} type="button" aria-label={`Category of ${item}: ${name ?? 'one moment'}`} aria-haspopup="dialog" onClick={() => setOpen('choose')}
        className="group flex min-h-11 w-[126px] shrink-0 items-center">
        <span className="flex h-9 w-full items-center gap-1.5 rounded-[10px] bg-line px-2.5 text-sm font-medium group-active:opacity-70">
          {category && <CategoryIcon category={category} />}
          <span className="min-w-0 flex-1 truncate text-left">{name ?? '…'}</span>
          <ChevronDown size={16} className="shrink-0 text-muted" aria-hidden="true" />
        </span>
      </button>
      {open === 'new' && (
        <div className="contents" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); if (!typed) close() } }}>
          <Sheet title="New category" typed={typed} onClose={close}>
            <CategoryForm busy={busy} onSave={(look) => void add(look)} onTyped={() => setTyped(true)} />
            {failure && <p role="alert" className="mt-3 text-sm text-bad">{failure}</p>}
          </Sheet>
        </div>
      )}
      {open === 'choose' && (
        // The box may itself be in a sheet: Escape closes only this one.
        <div className="contents" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); close() } }}>
          <Sheet title={`Category of ${item}`} onClose={close}>
            <div className="grid grid-cols-2 gap-2">
              {list.shown.map(({ id: c, name }) => (
                <button key={c} type="button" aria-pressed={c === category} onClick={() => { onPick(c); close() }}
                  className={`relative flex min-h-14 items-center gap-2 rounded-xl px-2 text-left font-medium active:opacity-70 min-[360px]:gap-3 min-[360px]:px-3 ${c === category ? 'bg-line' : 'bg-bg'}`}>
                  <CategoryDisc category={c} />
                  <span className="line-clamp-2 min-w-0 flex-1 leading-snug [overflow-wrap:anywhere]">{name}</span>
                  {c === category && <Check size={16} className="absolute top-1 right-1 text-muted" aria-hidden="true" />}
                </button>
              ))}
              <button type="button" onClick={() => setOpen('new')} className="col-span-2 flex min-h-14 items-center gap-2 rounded-xl px-2 text-left min-[360px]:gap-3 min-[360px]:px-3 font-medium text-muted active:opacity-70">
                <Disc><Plus size={18} /></Disc>New category
              </button>
            </div>
          </Sheet>
        </div>
      )}
    </>
  )
}
