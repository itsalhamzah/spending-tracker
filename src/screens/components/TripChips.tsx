import { Check, Flag, Luggage, Plus } from 'lucide-react'
import type { Trip } from '../../domain/types'
import { daysLabel, nearestTo } from '../../trips/list'
import { Disc } from './discs'
import { Field, selectClass } from './ui'

/** A suitcase for a trip, a flag for what he picks himself: a wedding, but it can be an illness as well. */
export const TripDisc = ({ trip }: { trip?: Trip }) => <Disc color="#0488a6">{trip?.auto ? <Luggage size={18} /> : <Flag size={18} />}</Disc>

/** In the entry box: the trips and events of that day, the one that the purchase goes in with a tick. A tap puts it in or takes it out. */
export function TripChips({ offered, trip, onTap }: { offered: Trip[]; trip: string; onTap: (id: string) => void }) {
  if (!offered.length) return null
  return (
    // A tap leaves the box in use, as for the buttons below: the keyboard would close and move them.
    <div role="group" aria-label="Trips and events" className="flex flex-wrap gap-x-1.5" onMouseDown={(e) => e.preventDefault()}>
      {offered.map(({ id, name }) => {
        const on = id === trip
        const Icon = on ? Check : Plus
        return (
          <button key={id} type="button" aria-pressed={on} aria-label={`In ${name}`} onClick={() => onTap(id)} className="group flex min-h-11 max-w-full items-center">
            <span className={`flex min-w-0 items-center gap-1.5 rounded-full py-1.5 pl-2.5 pr-3 text-sm ring-1 ring-inset group-active:opacity-70 ${on ? 'bg-line text-text ring-line' : 'text-muted ring-field'}`}>
              <Icon size={14} aria-hidden="true" className="shrink-0" />
              <span className="truncate">{on && 'In '}<bdi>{name}</bdi></span>
            </span>
          </button>
        )
      })}
    </div>
  )
}

/** In Review: all of them, the nearest to the purchase's day first. Nothing while there are none. */
export function TripField({ trips, day, value, onChange }: { trips: Trip[]; day: string; value: string; onChange: (trip: string) => void }) {
  if (!trips.length && !value) return null
  return (
    <Field label="Trip or event">
      <select className={selectClass} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">None</option>
        {/* The name is kept apart from the digits of the days, which an Arabic one would turn round. */}
        {nearestTo(day, trips).map((t) => <option key={t.id} value={t.id}>{`\u2068${t.name}\u2069 · ${daysLabel(t, day)}`}</option>)}
        {value && !trips.some((t) => t.id === value) && <option value={value}>{value}</option>}
      </select>
    </Field>
  )
}
