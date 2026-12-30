import { ChevronDown } from 'lucide-react'
import { useRef, useState } from 'react'
import { addDays, dayLabel } from '../../domain/dates'
import { Sheet } from './Sheet'
import { Field, inputClass, primaryButton } from './ui'

const FIRST_DAY = '2000-01-01' // a year half typed ("0202") isn't a day to save on

interface Props {
  day: string
  today: string
  /** Days before these three that are likely too, such as the one a salary was expected on. */
  also?: string[]
  onPick: (day: string) => void
}

/** The day an entry is saved on, as a quiet button: "Today ⌄". It opens the last three days and a field for any day before. */
export function DayPicker({ day, today, also, onPick }: Props) {
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  // As for the category: focus on the text would bring up the keyboard over Add.
  const close = () => { setOpen(false); button.current?.focus() }
  return (
    <>
      <button ref={button} type="button" aria-label={`Day: ${dayLabel(day, today)}`} aria-haspopup="dialog" onClick={() => setOpen(true)}
        className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-lg text-sm font-medium text-text active:opacity-70">
        {dayLabel(day, today)}
        <ChevronDown size={16} aria-hidden="true" className="text-muted" />
      </button>
      {open && (
        // The box may itself be in a sheet: Escape closes only this one.
        <div className="contents" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); close() } }}>
          <Sheet title="Day" onClose={close}>
            <Days day={day} today={today} also={also} onPick={onPick} onDone={close} />
          </Sheet>
        </div>
      )}
    </>
  )
}

function Days({ day, today, also = [], onPick, onDone }: Props & { onDone: () => void }) {
  const [typed, setTyped] = useState(day)
  // The phone's own calendar can offer days that `max` leaves out.
  const future = typed > today
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-2">
        {[...new Set([...[0, -1, -2].map((n) => addDays(today, n)), ...also.filter((d) => d <= today)])].map((d) => (
          <button key={d} type="button" aria-pressed={d === day} onClick={() => { onPick(d); onDone() }}
            className={`min-h-14 rounded-xl px-1 text-sm font-medium active:opacity-70 ${d === day ? 'bg-line' : 'bg-bg'}`}>
            {dayLabel(d, today)}
          </button>
        ))}
      </div>
      <Field label="Another day">
        {/* Each change counts at once, and the sheet stays: the iPhone's calendar says a day as soon as it opens. */}
        <input type="date" className={inputClass} max={today} value={typed}
          // Return is Done here, and not Add on the form that this sheet was opened from.
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (!future) onDone() } }}
          onChange={(e) => { setTyped(e.target.value); if (e.target.value >= FIRST_DAY && e.target.value <= today) onPick(e.target.value) }} />
      </Field>
      {future && <p role="alert" className="text-sm text-warn">That day is still to come.</p>}
      <button type="button" className={`${primaryButton} w-full`} disabled={future} onClick={onDone}>Done</button>
    </div>
  )
}
