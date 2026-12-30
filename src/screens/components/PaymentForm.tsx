import { useLiveQuery } from 'dexie-react-hooks'
import { ChevronDown } from 'lucide-react'
import { useState } from 'react'
import { db } from '../../db/db'
import { deleteRecord, listRecords, restoreRecord, saveRecord } from '../../db/records'
import { formatForInput, parseAmount, westernDigits } from '../../domain/money'
import { type Category, type Currency, EVERY_MONTHS, MAX_MONTHS, type Recurring } from '../../domain/types'
import { endRecurring, skipRecurring } from '../../money/payments'
import { scheduleLabel } from '../../money/schedule'
import { useCategories } from '../../hooks/useCategories'
import { useSettings } from '../../hooks/useSettings'
import { pushPending } from '../../sync/sync'
import { AmountInput } from './AmountInput'
import { PastPaymentsButton } from './PastPaymentsButton'
import { deletedWithUndo } from './saved-toast'
import { Sheet } from './Sheet'
import { showToast, type ToastMessage } from './toast-store'
import { inCurrency, useSelectOnFocus } from './typing'
import { dangerButton, Field, inputClass, primaryButton, secondaryButton, selectClass } from './ui'

/** Add or edit a recurring payment. Skipping, ending and deleting happen at once, with Undo. */
export function PaymentForm({ existing, today, onClose }: { existing?: Recurring; today: string; onClose: () => void }) {
  const settings = useSettings()
  const categories = useCategories()
  const savings = useLiveQuery(() => listRecords('savings'), [])
  const [name, setName] = useState(existing?.name ?? '')
  const [note, setNote] = useState(existing?.note ?? '')
  const [currency, setCurrency] = useState<Currency>(existing?.currency ?? 'IQD')
  const [amountText, setAmountText] = useState(existing ? formatForInput(existing.amount, existing.currency) : '')
  const [varies, setVaries] = useState(existing?.varies ?? false)
  const [category, setCategory] = useState<Category>(existing?.category ?? 'Bills')
  const [custom, setCustom] = useState(!!existing && !EVERY_MONTHS.includes(existing.every_months))
  const [listed, setListed] = useState(existing?.every_months ?? 1)
  const [monthsText, setMonthsText] = useState(custom ? String(listed) : '2')
  const selectOnFocus = useSelectOnFocus()
  const [nextDue, setNextDue] = useState(existing?.next_due ?? '')
  const [payFrom, setPayFrom] = useState(existing?.pay_from ?? 'everyday')
  const [moreOpen, setMoreOpen] = useState(existing?.currency === 'USD')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  // A new, empty form doesn't open with a list of errors: they show once something has been changed.
  const [touched, setTouched] = useState(false)

  const amount = parseAmount(amountText, currency)
  const every = custom ? Number(/^\d+$/.exec(westernDigits(monthsText).trim())?.[0]) : listed
  const errors: string[] = []
  if (!name.trim()) errors.push('Enter a name')
  if (amount === null || amount <= 0) errors.push('Enter an amount above 0')
  if (!(every >= (custom ? 1 : 0) && every <= MAX_MONTHS)) errors.push(`Enter the months as a whole number from 1 to ${MAX_MONTHS}`)
  if (!nextDue) errors.push('Pick the next due date')
  if (currency === 'USD' && !(settings.usdToIqd !== null && settings.usdToIqd > 0)) errors.push('Set the USD → IQD rate in Settings first')

  const places = (savings ?? []).filter((s) => !s.archived || s.id === payFrom)

  async function run(action: () => Promise<string | ToastMessage>) {
    setBusy(true)
    setFailure(null)
    try {
      showToast(await action())
      pushPending().catch(() => {})
      onClose()
    } catch (e) {
      setFailure(e instanceof Error ? e.message : 'Something went wrong')
    } finally {
      setBusy(false)
    }
  }

  const save = () => run(async () => {
    await saveRecord('recurring', {
      id: existing?.id, name: name.trim(), category, amount: amount!, varies, currency, every_months: every,
      // The due day is kept unless the date was changed here (a "31st" payment due 28 Feb is still a 31st payment).
      due_day: existing && nextDue === existing.next_due ? existing.due_day : Number(nextDue.slice(8, 10)), next_due: nextDue, pay_from: payFrom, active: existing?.active ?? true, note: note.trim(),
    })
    return 'Saved'
  })
  /** Skip, end or delete, and say so with an Undo that puts the payment back as it was. */
  const change = (text: string, action: (id: string) => Promise<void>) => run(async () => {
    const before = (await db.recurring.get(existing!.id)) ?? existing!
    await action(existing!.id)
    return deletedWithUndo(before.name, () => restoreRecord('recurring', before), text)
  })
  const choose = (next: Currency) => {
    setCurrency(next)
    setAmountText(inCurrency(amountText, next))
  }

  return (
    <Sheet title={existing ? 'Edit payment' : 'Add payment'} typed={touched} onClose={onClose}>
      {existing && <PastPaymentsButton paymentId={existing.id} today={today} disabled={touched} />}
      {/* noValidate: `min` is only what the calendar offers. */}
      <form className="space-y-4" noValidate onChange={() => setTouched(true)} onSubmit={(e) => { e.preventDefault(); if (errors.length === 0 && !busy) void save() }}>
        <Field label="Name"><input className={inputClass} placeholder={existing ? undefined : 'Internet, rent…'} value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Note (optional)"><input className={inputClass} dir="auto" placeholder="Provider or place" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <div>
          <AmountInput label="Amount" value={amountText} currency={currency} onChange={(t) => { setAmountText(t); setTouched(true) }} />
          <label className="mt-1 flex min-h-11 items-center gap-3 text-sm">
            <input type="checkbox" className="h-5 w-5 accent-text" checked={varies} onChange={(e) => setVaries(e.target.checked)} />
            The amount changes each time
          </label>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Schedule">
            <select className={selectClass} value={custom ? 'custom' : listed}
              onChange={(e) => { setCustom(e.target.value === 'custom'); if (e.target.value !== 'custom') setListed(Number(e.target.value)) }}>
              {EVERY_MONTHS.map((s) => <option key={s} value={s}>{scheduleLabel(s)}</option>)}
              <option value="custom">Custom</option>
            </select>
          </Field>
          <Field label="Next due">
            <input type="date" className={inputClass} value={nextDue} min={existing ? undefined : today} onChange={(e) => setNextDue(e.target.value)} />
          </Field>
          {custom && (
            <Field label="Every how many months?" className="col-span-2">
              <input className={`${inputClass} tabular-nums`} inputMode="numeric" autoComplete="off" value={monthsText} {...selectOnFocus} onChange={(e) => setMonthsText(e.target.value)} />
            </Field>
          )}
          <Field label="Category">
            <select className={selectClass} value={category} onChange={(e) => setCategory(e.target.value)}>
              {categories.choices(category).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
          <Field label="Pay from">
            <select className={selectClass} value={payFrom} onChange={(e) => setPayFrom(e.target.value)}>
              <option value="everyday">Everyday</option>
              {places.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </Field>
        </div>
        <details className="group" open={moreOpen} onToggle={(e) => setMoreOpen(e.currentTarget.open)}>
          <summary className="flex min-h-11 cursor-pointer items-center gap-1.5 text-sm font-medium text-muted">
            More<ChevronDown size={16} aria-hidden="true" className="group-open:rotate-180" />
          </summary>
          <Field label="Currency">
            <select className={selectClass} value={currency} onChange={(e) => choose(e.target.value as Currency)}>
              <option value="IQD">IQD</option>
              <option value="USD">USD</option>
            </select>
          </Field>
        </details>

        {errors.length > 0 && (touched || !!existing) && <ul role="alert" className="space-y-1 text-sm text-bad">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
        {failure && <p role="alert" className="text-sm text-bad">{failure}</p>}
        <button type="submit" className={`${primaryButton} w-full`} disabled={errors.length > 0 || busy}>Save</button>
      </form>

      {existing && (
        <div className="mt-4 grid grid-cols-2 gap-3 border-t border-line pt-4">
          {existing.active && (
            <>
              <button type="button" className={secondaryButton} disabled={busy} onClick={() => void change('Skipped', skipRecurring)}>Skip this one</button>
              <button type="button" className={secondaryButton} disabled={busy} onClick={() => void change('Ended', endRecurring)}>End payment</button>
            </>
          )}
          <button type="button" className={`${dangerButton} col-span-2`} disabled={busy} onClick={() => void change('Deleted', (id) => deleteRecord('recurring', id))}>Delete</button>
        </div>
      )}
    </Sheet>
  )
}
