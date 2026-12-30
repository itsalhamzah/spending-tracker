import { useState } from 'react'
import { db } from '../../db/db'
import { deleteRecord, restoreRecord, saveRecord } from '../../db/records'
import { formatForInput, parseAmount } from '../../domain/money'
import { type Currency, EVERY_MONTHS, type Payday } from '../../domain/types'
import { useSave } from '../../hooks/useSave'
import { useSettings } from '../../hooks/useSettings'
import { RATE_MESSAGE } from '../../money/moves'
import { resumePayday, skipPayday, stopPayday } from '../../money/paydays'
import { AmountInput } from './AmountInput'
import { useEvery } from './every-form'
import { EveryField, MonthsField } from './EveryFields'
import { KindChips } from './KindChips'
import { paydayChanged } from './payday-words'
import { deletedWithUndo } from './saved-toast'
import { Sheet } from './Sheet'
import { showToast, type ToastMessage } from './toast-store'
import { inCurrency } from './typing'
import { dangerButton, Field, inputClass, primaryButton, secondaryButton, selectClass } from './ui'

const AGAIN = EVERY_MONTHS.filter((m) => m > 0)

/** Add or change income that comes again. Skipping, stopping and deleting happen at once, with Undo. */
export function PaydayForm({ existing, today, onClose }: { existing?: Payday; today: string; onClose: () => void }) {
  const { usdToIqd } = useSettings()
  const { busy, failure, run } = useSave()
  const [name, setName] = useState(existing?.name ?? '')
  const [kind, setKind] = useState(existing?.kind ?? '')
  const [currency, setCurrency] = useState<Currency>(existing?.currency ?? 'IQD')
  const [text, setText] = useState(existing ? formatForInput(existing.amount, existing.currency) : '')
  // "Once" can only have been typed into the Sheet.
  const schedule = useEvery(existing?.every_months ?? 1, existing?.every_months === 0 ? EVERY_MONTHS : AGAIN)
  const [next, setNext] = useState(existing?.next_due ?? '')
  // A new, empty form doesn't open with a list of errors: they show once something has been changed.
  const [touched, setTouched] = useState(false)

  const amount = parseAmount(text, currency)
  const errors: string[] = []
  if (!name.trim()) errors.push('Enter a name')
  if (amount === null || amount <= 0) errors.push('Enter an amount above 0')
  if (schedule.error) errors.push(schedule.error)
  if (!next) errors.push('Pick the next day')
  if (currency === 'USD' && !(usdToIqd !== null && usdToIqd > 0)) errors.push(RATE_MESSAGE)

  async function act(action: () => Promise<string | ToastMessage>) {
    if (await run(async () => showToast(await action()))) onClose()
  }
  const save = () => act(async () => {
    await saveRecord('paydays', {
      id: existing?.id, name: name.trim(), kind, amount: amount!, currency, every_months: schedule.every,
      // As for a payment: pay on the 31st that is due on 28 Feb is still for the 31st, unless the date was changed here.
      due_day: existing && next === existing.next_due ? existing.due_day : Number(next.slice(8, 10)), next_due: next, active: existing?.active ?? true,
    })
    return 'Saved'
  })
  const remove = (id: string) => act(async () => {
    const before = (await db.paydays.get(id)) ?? existing!
    await deleteRecord('paydays', id)
    return deletedWithUndo(before.name, () => restoreRecord('paydays', before))
  })
  const choose = (to: Currency) => {
    setCurrency(to)
    setText(inCurrency(text, to))
  }

  return (
    <Sheet title={existing ? 'Edit income' : 'Income that comes again'} typed={touched} onClose={onClose}>
      <form className="space-y-4" noValidate onChange={() => setTouched(true)} onSubmit={(e) => { e.preventDefault(); if (errors.length === 0 && !busy) void save() }}>
        <Field label="Name"><input className={inputClass} dir="auto" placeholder={existing ? undefined : 'Office, flat rent…'} value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <KindChips value={kind} own={existing?.kind} onChange={(k) => { setKind(k); setTouched(true) }} />
        <AmountInput label="Amount" value={text} currency={currency} onChange={(t) => { setText(t); setTouched(true) }} />
        <div className="grid grid-cols-2 gap-3">
          <EveryField label="Schedule" schedule={schedule} />
          <Field label="Next expected">
            <input type="date" className={inputClass} value={next} min={existing ? undefined : today} onChange={(e) => setNext(e.target.value)} />
          </Field>
          <MonthsField schedule={schedule} />
          <Field label="Currency">
            <select className={selectClass} value={currency} onChange={(e) => choose(e.target.value as Currency)}>
              <option value="IQD">IQD</option>
              <option value="USD">USD</option>
            </select>
          </Field>
        </div>
        {errors.length > 0 && (touched || !!existing) && <ul role="alert" className="space-y-1 text-sm text-bad">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
        {failure && <p role="alert" className="text-sm text-bad">{failure}</p>}
        <button type="submit" className={`${primaryButton} w-full`} disabled={errors.length > 0 || busy}>Save</button>
      </form>

      {existing && (
        <div className="mt-4 grid grid-cols-2 gap-3 border-t border-line pt-4">
          {existing.active ? (
            <>
              <button type="button" className={secondaryButton} disabled={busy} onClick={() => void act(async () => paydayChanged('Skipped', await skipPayday(existing, today), today))}>Not this time</button>
              <button type="button" className={secondaryButton} disabled={busy} onClick={() => void act(async () => paydayChanged('Stopped', await stopPayday(existing.id), today))}>It doesn't come any more</button>
            </>
          ) : (
            <button type="button" className={`${secondaryButton} col-span-2`} disabled={busy} onClick={() => void act(async () => paydayChanged('Started again', await resumePayday(existing.id, today), today))}>It comes again</button>
          )}
          <button type="button" className={`${dangerButton} col-span-2`} disabled={busy} onClick={() => void remove(existing.id)}>Delete</button>
        </div>
      )}
    </Sheet>
  )
}
