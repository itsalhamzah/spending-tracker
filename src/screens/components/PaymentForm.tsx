import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { deleteRecord, listRecords, saveRecord } from '../../db/records'
import { formatForInput, parseAmount } from '../../domain/money'
import { CATEGORIES, type Category, type Currency, type EveryMonths, type Recurring } from '../../domain/types'
import { endRecurring, skipRecurring } from '../../money/payments'
import { scheduleLabel } from '../../money/schedule'
import { useSettings } from '../../hooks/useSettings'
import { pushPending } from '../../sync/sync'
import { Field, inputClass, primaryButton, secondaryButton } from './ui'

const SCHEDULES: EveryMonths[] = [0, 1, 3, 6, 12]

/** Add or edit a recurring payment, in a full-screen dialog. */
export function PaymentForm({ existing, today, onClose }: { existing?: Recurring; today: string; onClose: () => void }) {
  const settings = useSettings()
  const savings = useLiveQuery(() => listRecords('savings'), [])
  const [name, setName] = useState(existing?.name ?? '')
  const [currency, setCurrency] = useState<Currency>(existing?.currency ?? 'IQD')
  const [amountText, setAmountText] = useState(existing ? formatForInput(existing.amount, existing.currency) : '')
  const [varies, setVaries] = useState(existing?.varies ?? false)
  const [category, setCategory] = useState<Category>(existing?.category ?? 'Bills')
  const [every, setEvery] = useState<EveryMonths>(existing?.every_months ?? 1)
  const [nextDue, setNextDue] = useState(existing?.next_due ?? '')
  const [payFrom, setPayFrom] = useState(existing?.pay_from ?? 'everyday')
  const [moreOpen, setMoreOpen] = useState(existing?.currency === 'USD')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  // A new, empty form doesn't open with a list of errors: they show once something has been changed.
  const [touched, setTouched] = useState(!!existing)

  const amount = parseAmount(amountText, currency)
  const errors: string[] = []
  if (!name.trim()) errors.push('Enter a name')
  if (amount === null || amount <= 0) errors.push('Enter an amount above 0')
  if (!nextDue) errors.push('Pick the next due date')
  if (currency === 'USD' && !(settings.usdToIqd !== null && settings.usdToIqd > 0)) errors.push('Set the USD → IQD rate in Settings first')

  const places = (savings ?? []).filter((s) => !s.archived || s.id === payFrom)

  async function run(action: () => Promise<unknown>) {
    setBusy(true)
    setFailure(null)
    try {
      await action()
      pushPending().catch(() => {})
      onClose()
    } catch (e) {
      setFailure(e instanceof Error ? e.message : 'Something went wrong')
    } finally {
      setBusy(false)
    }
  }

  const save = () => run(() => saveRecord('recurring', {
    id: existing?.id, name: name.trim(), category, amount: amount!, varies, currency, every_months: every,
    // The due day is kept unless the date was changed here (a "31st" payment due 28 Feb is still a 31st payment).
    due_day: existing && nextDue === existing.next_due ? existing.due_day : Number(nextDue.slice(8, 10)), next_due: nextDue, pay_from: payFrom, active: existing?.active ?? true,
  }))

  return (
    <div role="dialog" aria-modal="true" aria-label={existing ? 'Edit payment' : 'Add payment'} className="fixed inset-0 z-40 overflow-y-auto bg-bg">
      <div className="mx-auto max-w-[480px] space-y-4 px-4 pb-8 pt-4" onChange={() => setTouched(true)}>
        <h2 className="text-xl font-semibold">{existing ? 'Edit payment' : 'Add payment'}</h2>
        <Field label="Name"><input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Amount">
          <input className={inputClass} inputMode="decimal" value={amountText} onChange={(e) => setAmountText(e.target.value)} />
        </Field>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={varies} onChange={(e) => setVaries(e.target.checked)} />
          The amount changes each time
        </label>
        <Field label="Category">
          <select className={inputClass} value={category} onChange={(e) => setCategory(e.target.value as Category)}>
            {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
          </select>
        </Field>
        <Field label="Schedule">
          <select className={inputClass} value={every} onChange={(e) => setEvery(Number(e.target.value) as EveryMonths)}>
            {SCHEDULES.map((s) => <option key={s} value={s}>{scheduleLabel(s)}</option>)}
          </select>
        </Field>
        <Field label="Next due">
          <input type="date" className={inputClass} value={nextDue} min={existing ? undefined : today} onChange={(e) => setNextDue(e.target.value)} />
        </Field>
        <Field label="Pay from">
          <select className={inputClass} value={payFrom} onChange={(e) => setPayFrom(e.target.value)}>
            <option value="everyday">Everyday money</option>
            {places.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </Field>
        <details open={moreOpen} onToggle={(e) => setMoreOpen(e.currentTarget.open)}>
          <summary className="cursor-pointer text-sm text-muted">More</summary>
          <Field label="Currency" className="mt-2">
            <select className={inputClass} value={currency} onChange={(e) => setCurrency(e.target.value as Currency)}>
              <option value="IQD">IQD</option>
              <option value="USD">USD</option>
            </select>
          </Field>
        </details>

        {errors.length > 0 && touched && <ul role="alert" className="space-y-1 text-sm text-red-300">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
        {failure && <p role="alert" className="text-sm text-red-300">{failure}</p>}
        <div className="flex gap-3">
          <button type="button" className={`${primaryButton} flex-1`} disabled={errors.length > 0 || busy} onClick={() => void save()}>Save</button>
          <button type="button" className={secondaryButton} onClick={onClose}>Cancel</button>
        </div>

        {existing && (
          <div className="flex flex-wrap gap-3 border-t border-line pt-4">
            <button type="button" className={secondaryButton} disabled={busy || !existing.active} onClick={() => void run(() => skipRecurring(existing.id))}>Skip this one</button>
            <button type="button" className={secondaryButton} disabled={busy || !existing.active} onClick={() => void run(() => endRecurring(existing.id))}>End payment</button>
            <button type="button" className={`${secondaryButton} text-red-300`} onClick={() => setConfirmDelete(true)}>Delete</button>
          </div>
        )}
      </div>

      {confirmDelete && existing && (
        <div role="alertdialog" aria-modal="true" aria-label="Delete payment" className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-sm space-y-4 rounded-2xl border border-line bg-surface p-4">
            <p>Delete this payment? Its past payments stay in History.</p>
            <div className="flex gap-3">
              <button type="button" className={`${primaryButton} flex-1`} disabled={busy} onClick={() => { setConfirmDelete(false); void run(() => deleteRecord('recurring', existing.id)) }}>Delete payment</button>
              <button type="button" className={secondaryButton} onClick={() => setConfirmDelete(false)}>Keep it</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
