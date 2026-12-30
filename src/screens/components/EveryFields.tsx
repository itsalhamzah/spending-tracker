import { scheduleLabel } from '../../money/schedule'
import type { Every } from './every-form'
import { useSelectOnFocus } from './typing'
import { Field, inputClass, selectClass } from './ui'

/** The list of schedules. */
export function EveryField({ label, schedule }: { label: string; schedule: Every }) {
  return (
    <Field label={label}>
      <select className={selectClass} value={schedule.chosen} onChange={(e) => schedule.choose(e.target.value)}>
        {schedule.usual.map((s) => <option key={s} value={s}>{scheduleLabel(s)}</option>)}
        <option value="custom">Custom</option>
      </select>
    </Field>
  )
}

/** The number of months of a custom one, over the whole width; nothing for the others. */
export function MonthsField({ schedule }: { schedule: Every }) {
  const selectOnFocus = useSelectOnFocus()
  if (!schedule.custom) return null
  return (
    <Field label="Every how many months?" className="col-span-2">
      <input className={`${inputClass} tabular-nums`} inputMode="numeric" autoComplete="off" value={schedule.text} {...selectOnFocus} onChange={(e) => schedule.setText(e.target.value)} />
    </Field>
  )
}
