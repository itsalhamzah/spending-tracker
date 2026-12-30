import { type ReactNode, useState } from 'react'
import { type CategoryInfo, freeColor, MAX_NAME, nameProblem } from '../../categories/list'
import type { Look } from '../../categories/save'
import { useCategories } from '../../hooks/useCategories'
import { useSettings } from '../../hooks/useSettings'
import { CATEGORY_ICONS, COLOR_NAMES, iconOf } from './category-icons'
import { Disc } from './discs'
import { Field, inputClass, primaryButton } from './ui'

const choice = 'relative flex h-11 cursor-pointer items-center justify-center rounded-xl has-focus-visible:outline-2 has-focus-visible:outline-accent'

/** One of a few pictures or colours. Each has a name to be heard. */
function Choices({ label, name, options, value, onChange }: {
  label: string; name: string; options: Array<{ value: string; label: string; shown: ReactNode }>; value: string; onChange: (value: string) => void
}) {
  return (
    <div>
      <span aria-hidden="true" className="mb-1 block text-xs font-medium text-muted">{label}</span>
      <div role="radiogroup" aria-label={label} className="grid grid-cols-[repeat(auto-fill,minmax(44px,1fr))] gap-1">
        {options.map((o) => (
          <label key={o.value} className={`${choice} ${value === o.value ? 'bg-line text-text ring-2 ring-inset ring-text' : 'text-muted'}`}>
            <input type="radio" name={name} aria-label={o.label} className="sr-only" checked={value === o.value} onChange={() => onChange(o.value)} />
            {o.shown}
          </label>
        ))}
      </div>
    </div>
  )
}

const ICONS = Object.entries(CATEGORY_ICONS).map(([value, { label, Icon }]) => ({ value, label, shown: <Icon size={20} aria-hidden="true" /> }))
const COLORS = COLOR_NAMES.map(([value, label]) => ({ value, label, shown: <span aria-hidden="true" className="h-6 w-6 rounded-full" style={{ background: value }} /> }))

/** The name, icon and colour of a category: of an `existing` one, or of a new one, which is offered a colour of its own. */
export function CategoryForm({ existing, name: given = '', busy, onSave, onTyped }: {
  existing?: CategoryInfo; name?: string; busy: boolean; onSave: (look: Look) => void; onTyped?: () => void
}) {
  const list = useCategories()
  const { ownCategories } = useSettings()
  const [name, setName] = useState(existing?.name ?? given)
  const [icon, setIcon] = useState(existing?.icon ?? 'tag')
  const [picked, setPicked] = useState<string | null>(existing?.color.toLowerCase() ?? null)
  const color = picked ?? freeColor(list)
  const kept = name === existing?.name // also when the Sheet gave it a name that couldn't be typed here
  const problem = kept ? null : nameProblem(name, list, existing?.id)
  const Icon = iconOf(icon)
  return (
    <form aria-label={existing ? 'Edit category' : 'New category'} className="space-y-4" onChange={onTyped}
      onSubmit={(e) => { e.preventDefault(); if (!problem && !busy) onSave({ name, icon, color }) }}>
      <div className="flex items-end gap-3">
        <span className="pb-1"><Disc color={color}><Icon size={18} /></Disc></span>
        <Field label="Name" className="min-w-0 flex-1">
          <input className={inputClass} dir="auto" autoComplete="off" maxLength={kept ? undefined : MAX_NAME} placeholder={existing ? undefined : 'Education, travel…'}
            value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
      </div>
      {problem && name.trim() !== '' && <p role="alert" className="text-sm text-bad">{problem}</p>}
      <Choices label="Icon" name="category-icon" options={ICONS} value={icon} onChange={setIcon} />
      <Choices label="Colour" name="category-color" options={COLORS} value={color} onChange={setPicked} />
      {!existing && ownCategories === false && (
        <p className="text-sm text-muted">Your Google script needs an update for this. Until then the category and what you put in it stay on this phone.</p>
      )}
      <button type="submit" className={`${primaryButton} w-full`} disabled={problem !== null || busy}>{existing ? 'Save' : 'Add category'}</button>
    </form>
  )
}
