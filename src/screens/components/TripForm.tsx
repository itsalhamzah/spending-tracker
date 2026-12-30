import { useState } from 'react'
import type { Trip } from '../../domain/types'
import { useSave } from '../../hooks/useSave'
import { useSettings } from '../../hooks/useSettings'
import { useToday } from '../../hooks/useToday'
import { lengthOf, MAX_NAME, NO_LAST_DAY, NO_NAME, purchases, type TripFields, tripProblem } from '../../trips/list'
import { addTrip, changeTrip, deleteTrip } from '../../trips/save'
import { Ask } from './debt-ui'
import { deletedWithUndo } from './saved-toast'
import { Sheet } from './Sheet'
import { toastOnNextScreen } from './toast-store'
import { dangerButton, Field, inputClass, primaryButton, secondaryButton } from './ui'

const NO_TRIPS: Trip[] = []

interface Props {
  trips?: Trip[]
  /** The one to change, and how many purchases are in it. */
  existing?: Trip
  count?: number
  /** For one that purchases have already but the list doesn't: its id and their days. */
  given?: TripFields & { id: string }
  onSaved: (trip: Trip) => void
  onDeleted?: () => void
  onClose: () => void
}

/** Makes or changes a trip or an event: its name, its days, and whether purchases go in by themselves. */
export function TripForm({ trips = NO_TRIPS, existing, count = 0, given, onSaved, onDeleted, onClose }: Props) {
  const today = useToday()
  const { tripsAndPaydays } = useSettings()
  const { busy, failure, run } = useSave()
  const from = existing ?? given
  const [name, setName] = useState(from?.name ?? '')
  const [start, setStart] = useState(from?.start ?? today)
  const [end, setEnd] = useState(from?.end ?? '')
  const [auto, setAuto] = useState(from?.auto ?? true)
  const [typed, setTyped] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const fields: TripFields = { name, start, end: end || null, auto }
  const problem = tripProblem(fields, trips.filter((t) => t.id !== existing?.id), name === from?.name)
  const length = start && end >= start ? lengthOf(fields) : null

  const save = async () => {
    let saved: Trip | undefined
    if (await run(async () => { saved = existing ? await changeTrip(existing.id, fields) : await addTrip(fields, given?.id) })) onSaved(saved!)
  }
  const remove = async () => {
    const ok = await run(async () => {
      const { trip, undo } = await deleteTrip(existing!.id)
      toastOnNextScreen(deletedWithUndo(trip.name, undo))
    })
    if (ok) onDeleted?.()
  }

  if (deleting)
    return (
      <Sheet title="Delete" onClose={onClose}>
        <Ask question={<>Delete <bdi>{existing!.name}</bdi>? <span className="font-normal text-muted">{count === 0 ? 'There is nothing in it.' : count === 1 ? 'The purchase in it stays in History.' : `The ${purchases(count)} in it stay in History.`}</span></>}>
          <button type="button" className={`${secondaryButton} flex-1`} onClick={() => setDeleting(false)}>Cancel</button>
          <button type="button" className={`${dangerButton} flex-1`} disabled={busy} onClick={() => void remove()}>Delete</button>
        </Ask>
        {failure && <p role="alert" className="mt-3 text-sm text-bad">{failure}</p>}
      </Sheet>
    )
  return (
    <Sheet title={existing ? 'Edit trip or event' : 'New trip or event'} typed={typed} onClose={onClose}>
      <form className="space-y-4" noValidate onChange={() => setTyped(true)} onSubmit={(e) => { e.preventDefault(); if (!problem && !busy) void save() }}>
        <Field label="Name">
          <input className={inputClass} dir="auto" autoComplete="off" autoCapitalize="words" maxLength={name === from?.name ? undefined : MAX_NAME} placeholder={existing ? undefined : 'Istanbul, wedding…'}
            value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="First day"><input type="date" className={inputClass} value={start} onChange={(e) => setStart(e.target.value)} /></Field>
            <Field label={auto ? 'Last day' : 'Last day (optional)'}><input type="date" className={inputClass} value={end} onChange={(e) => setEnd(e.target.value)} /></Field>
          </div>
          <p className="mt-1.5 text-sm text-muted">{length !== null ? `${length} ${length === 1 ? 'day' : 'days'}` : auto ? NO_LAST_DAY : 'Leave the last day empty until you know it.'}</p>
        </div>
        <div role="radiogroup" aria-label="What goes in it">
          <span aria-hidden="true" className="block text-xs font-medium text-muted">What goes in it</span>
          <Way checked={auto} onChoose={() => setAuto(true)} title="Every purchase of these days" sub="For a trip. You can leave one out when you add it. Regular payments stay out." />
          <Way checked={!auto} onChoose={() => setAuto(false)} title="Only the ones I pick" sub="For a wedding or a move, which can take months." />
        </div>
        {problem && problem !== NO_NAME && problem !== NO_LAST_DAY && <p role="alert" className="text-sm text-bad">{problem}</p>}
        {failure && <p role="alert" className="text-sm text-bad">{failure}</p>}
        {!existing && tripsAndPaydays === false && (
          <p className="text-sm text-muted">Your Google script needs an update for this. Until then trips stay on this phone.</p>
        )}
        <button type="submit" className={`${primaryButton} w-full`} disabled={problem !== null || busy}>{existing ? 'Save' : 'Add'}</button>
      </form>
      {existing && <button type="button" className={`${dangerButton} mt-3 w-full`} disabled={busy} onClick={() => setDeleting(true)}>Delete</button>}
    </Sheet>
  )
}

function Way({ checked, onChoose, title, sub }: { checked: boolean; onChoose: () => void; title: string; sub: string }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-start gap-3 py-2">
      <input type="radio" name="trip-way" className="mt-0.5 h-5 w-5 shrink-0 accent-text" checked={checked} onChange={onChoose} />
      <span className="min-w-0">
        <span className="block font-medium">{title}</span>
        <span className="block text-sm text-muted">{sub}</span>
      </span>
    </label>
  )
}
