import { Check, ChevronDown } from 'lucide-react'
import { useRef, useState } from 'react'
import { CATEGORIES, type Category } from '../../domain/types'
import { CategoryDisc, CategoryIcon } from './discs'
import { Sheet } from './Sheet'

/** The category of one item in the preview, or null while it isn't known yet: a button that opens the eight to choose from. */
export function CategoryPicker({ item, category, onPick }: { item: string; category: Category | null; onPick: (category: Category) => void }) {
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  // Focus goes back to the button, not to the text: that would bring up the keyboard over Add.
  const close = () => { setOpen(false); button.current?.focus() }
  return (
    <>
      {/* One width for every category, so the amounts beside them line up. */}
      <button ref={button} type="button" aria-label={`Category of ${item}: ${category ?? 'one moment'}`} aria-haspopup="dialog" onClick={() => setOpen(true)}
        className="group flex min-h-11 w-[126px] shrink-0 items-center">
        <span className="flex h-9 w-full items-center gap-1.5 rounded-[10px] bg-line px-2.5 text-sm font-medium group-active:opacity-70">
          {category && <CategoryIcon category={category} />}
          <span className="flex-1 text-left">{category ?? '…'}</span>
          <ChevronDown size={16} className="shrink-0 text-muted" aria-hidden="true" />
        </span>
      </button>
      {open && (
        // The box may itself be in a sheet: Escape closes only this one.
        <div className="contents" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); close() } }}>
          <Sheet title={`Category of ${item}`} onClose={close}>
            <div className="grid grid-cols-2 gap-2">
              {CATEGORIES.map((c) => (
                <button key={c} type="button" aria-pressed={c === category} onClick={() => { onPick(c); close() }}
                  className={`flex min-h-14 items-center gap-3 rounded-xl px-3 text-left font-medium active:opacity-70 ${c === category ? 'bg-line' : 'bg-bg'}`}>
                  <CategoryDisc category={c} />
                  <span className="flex-1">{c}</span>
                  {c === category && <Check size={20} className="shrink-0 text-muted" aria-hidden="true" />}
                </button>
              ))}
            </div>
          </Sheet>
        </div>
      )}
    </>
  )
}
