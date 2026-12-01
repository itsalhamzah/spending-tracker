import { useState } from 'react'
import { parseAmount } from '../../domain/money'
import type { Currency } from '../../domain/types'
import { Field, inputClass, primaryButton, secondaryButton } from './ui'

export interface NewPlace {
  name: string
  currency: Currency
  goal: number | null
  /** 0 when empty. */
  start: number
}

/** The "Add savings place" form. */
export function SavingsForm({ busy, onSave, onCancel }: { busy: boolean; onSave: (place: NewPlace) => void; onCancel: () => void }) {
  const [name, setName] = useState('')
  const [currency, setCurrency] = useState<Currency>('IQD')
  const [goalText, setGoalText] = useState('')
  const [startText, setStartText] = useState('')

  const goal = goalText.trim() === '' ? null : parseAmount(goalText, currency)
  const start = startText.trim() === '' ? 0 : parseAmount(startText, currency)
  const goalBad = goalText.trim() !== '' && (goal === null || goal <= 0)
  const startBad = start === null || start < 0
  const valid = name.trim() !== '' && !goalBad && !startBad

  return (
    <form
      aria-label="Add savings place"
      className="mt-4 space-y-3 rounded-2xl border border-line bg-surface p-3"
      onSubmit={(e) => {
        e.preventDefault()
        if (valid && !busy) onSave({ name: name.trim(), currency, goal, start: start ?? 0 })
      }}
    >
      <Field label="Name"><input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <Field label="Currency">
        <select className={inputClass} value={currency} onChange={(e) => setCurrency(e.target.value as Currency)}>
          <option value="IQD">IQD</option>
          <option value="USD">USD</option>
        </select>
      </Field>
      <Field label="Goal (optional)">
        <input className={inputClass} inputMode="decimal" value={goalText} onChange={(e) => setGoalText(e.target.value)} />
      </Field>
      <Field label="Starting balance (optional)">
        <input className={inputClass} inputMode="decimal" value={startText} onChange={(e) => setStartText(e.target.value)} />
      </Field>
      {(goalBad || startBad) && <p role="alert" className="text-sm text-red-300">Check the amounts</p>}
      <div className="flex gap-2">
        <button type="button" className={`${secondaryButton} flex-1`} onClick={onCancel}>Cancel</button>
        <button type="submit" className={`${primaryButton} flex-1`} disabled={!valid || busy}>Save</button>
      </div>
    </form>
  )
}
