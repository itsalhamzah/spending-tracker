import { type ReactNode, useState } from 'react'
import { formatForInput, parseAmount } from '../../domain/money'
import type { Currency, SavingsPlace } from '../../domain/types'
import { AmountInput } from './AmountInput'
import { Sheet } from './Sheet'
import { inCurrency } from './typing'
import { Field, inputClass, primaryButton, selectClass } from './ui'

export interface NewPlace {
  name: string
  currency: Currency
  goal: number | null
  /** 0 when empty. */
  start: number
}

/** Adds a savings place, or changes the name and goal of an `existing` one. `children` go under the form. */
export function SavingsForm({ existing, busy, onSave, onClose, children }: {
  existing?: SavingsPlace; busy: boolean; onSave: (place: NewPlace) => void; onClose: () => void; children?: ReactNode
}) {
  const [name, setName] = useState(existing?.name ?? '')
  const [currency, setCurrency] = useState<Currency>(existing?.currency ?? 'IQD')
  const [goalText, setGoalText] = useState(existing?.goal ? formatForInput(existing.goal, existing.currency) : '')
  const [startText, setStartText] = useState('')
  const [typed, setTyped] = useState(false)

  const goal = goalText.trim() === '' ? null : parseAmount(goalText, currency)
  const start = startText.trim() === '' ? 0 : parseAmount(startText, currency)
  const goalBad = goalText.trim() !== '' && (goal === null || goal <= 0)
  const startBad = start === null || start < 0
  const valid = name.trim() !== '' && !goalBad && !startBad

  const choose = (next: Currency) => {
    setCurrency(next)
    setGoalText(inCurrency(goalText, next))
    setStartText(inCurrency(startText, next))
  }

  return (
    <Sheet title={existing ? existing.name : 'Add savings place'} typed={typed} onClose={onClose}>
      <form
        aria-label={existing ? 'Name and goal' : 'Add savings place'}
        className="space-y-4"
        onChange={() => setTyped(true)}
        onSubmit={(e) => {
          e.preventDefault()
          if (valid && !busy) onSave({ name: name.trim(), currency, goal, start: start ?? 0 })
        }}
      >
        <Field label="Name"><input className={inputClass} placeholder={existing ? undefined : 'Emergency fund, trip…'} value={name} onChange={(e) => setName(e.target.value)} /></Field>
        {!existing && (
          <Field label="Currency">
            <select className={selectClass} value={currency} onChange={(e) => choose(e.target.value as Currency)}>
              <option value="IQD">IQD</option>
              <option value="USD">USD</option>
            </select>
          </Field>
        )}
        <AmountInput label="Goal (optional)" value={goalText} currency={currency} onChange={setGoalText} />
        {!existing && <AmountInput label="Starting balance (optional)" value={startText} currency={currency} onChange={setStartText} />}
        {(goalBad || startBad) && <p role="alert" className="text-sm text-bad">Check the amounts</p>}
        <button type="submit" className={`${primaryButton} w-full`} disabled={!valid || busy}>Save</button>
      </form>
      {children}
    </Sheet>
  )
}
