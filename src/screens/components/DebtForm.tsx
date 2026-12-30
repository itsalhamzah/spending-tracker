import { useState } from 'react'
import { addDays, shortDate, weekdayDate } from '../../domain/dates'
import { formatForInput, parseAmount } from '../../domain/money'
import type { Currency, Debt, DebtType } from '../../domain/types'
import { tooSmall } from '../../domain/validate'
import { type DebtData, useDebts } from '../../hooks/useDebts'
import { useSave } from '../../hooks/useSave'
import { useSettings } from '../../hooks/useSettings'
import { convert, deleteDebt, inOtherCurrency, knownName, type PaybackAnswer, peopleOf, saveDebt, startsIn, withoutIt } from '../../money/debt-actions'
import { debtTitle, describeDebt, plain, withoutWords } from '../../money/debt-words'
import { whyItStays } from '../../money/counts'
import type { DebtInput } from '../../money/debts'
import { addMonthsKeepingDay } from '../../money/schedule'
import { AmountInput } from './AmountInput'
import { debtDetail, showUndoable } from './debt-toast'
import { Alert, Ask, Choices, PersonField, Say, SaveButtons, WhereField } from './debt-ui'
import { Sheet } from './Sheet'
import { dangerButton, Field, inputClass, secondaryButton } from './ui'

/** What a new entry starts from. With a person, who and which way are already known, and aren't asked. */
export interface DebtStart {
  type: DebtType
  person?: string
  currency?: Currency
  amount?: number
}
type Props = { existing?: Debt; start?: DebtStart; onClose: () => void }

/** The sheet for a debt or a payback: a new one, or an old one to change or delete. */
export function DebtForm(props: Props) {
  const data = useDebts()
  return data ? <Form {...props} data={data} /> : null
}

const DUE_CHOICES = [{ value: 'none', text: 'No date' }, { value: 'week', text: '1 week' }, { value: 'month', text: '1 month' }, { value: 'day', text: 'Pick a day' }] as const
type DueChoice = (typeof DUE_CHOICES)[number]['value']

function directions(type: DebtType, let_go: boolean): Array<{ value: DebtType; text: string }> {
  if (let_go) return [{ value: 'got_back', text: 'I let them off' }, { value: 'paid_back', text: 'They let me off' }]
  if (type === 'got_back' || type === 'paid_back') return [{ value: 'got_back', text: 'They paid me back' }, { value: 'paid_back', text: 'I paid them back' }]
  return [{ value: 'lent', text: 'I lent' }, { value: 'borrowed', text: 'I borrowed' }]
}

function titleFor(existing: Debt | undefined, start: DebtStart, person: string): string {
  if (existing) return 'Edit'
  if (!start.person) return 'Lent or borrowed'
  return { lent: `Lend to ${person}`, borrowed: `Borrow from ${person}`, got_back: `Payback from ${person}`, paid_back: `Payback to ${person}` }[start.type]
}

function Form({ existing, start = { type: 'lent' }, onClose, data }: Props & { data: DebtData }) {
  const { debts, places, corrected, usdToIqd, today } = data
  const { defaultCurrency } = useSettings()
  const { busy: saving, failure, run } = useSave()
  const [done, setDone] = useState(false)
  const busy = saving || done // the sheet can take a moment to close, and a second tap must not save again
  const close = (ok: boolean) => { if (ok) { setDone(true); onClose() } }
  const [type, setType] = useState(existing?.type ?? start.type)
  const [name, setName] = useState(existing?.person ?? start.person ?? '')
  const [currency, setCurrency] = useState<Currency>(existing?.currency ?? start.currency ?? defaultCurrency)
  const [text, setText] = useState(() => { const n = existing?.amount ?? start.amount; return n === undefined ? '' : formatForInput(n, currency) })
  const [handedText, setHandedText] = useState<string | null>(null) // typed only for a payback in the other currency
  const [clearsTyped, setClearsTyped] = useState(false)
  const [date, setDate] = useState(existing?.date ?? today)
  const [dueChoice, setDueChoice] = useState<DueChoice>(existing?.due ? 'day' : 'none')
  const [dueDay, setDueDay] = useState(existing?.due ?? '')
  const [picked, setPicked] = useState(existing?.paid_from ?? null) // where the money went, once he has chosen
  const [note, setNote] = useState(existing?.note ?? '')
  const [meant, setMeant] = useState<number | null>(null) // a small amount he said is right
  const [deleting, setDeleting] = useState(false)

  const let_go = existing?.let_go ?? false
  const opens = type === 'lent' || type === 'borrowed'
  const hands = type === 'lent' || type === 'paid_back' // money he hands over
  const others = existing ? debts.filter((d) => d.id !== existing.id) : debts
  const person = knownName(others, name)
  const amount = parseAmount(text, currency)

  const other: Currency = currency === 'USD' ? 'IQD' : 'USD'
  const crossed = handedText !== null && !opens && !let_go
  const handed = crossed ? parseAmount(handedText, other) : null
  function payIn(paid: Currency) {
    if (paid === currency) return setHandedText(null)
    // A dollar payback saved before knows its own dinars, which may have been the ones handed over.
    const worth = existing?.currency === 'USD' && amount === existing.amount ? existing.amount_iqd : convert(amount ?? 0, currency, usdToIqd)
    setHandedText(worth ? formatForInput(worth, other) : '')
  }
  function typeHanded(typed: string) {
    setHandedText(typed)
    const clears = convert(parseAmount(typed, other) ?? 0, other, usdToIqd)
    if (!clearsTyped && clears) setText(formatForInput(clears, currency))
  }

  // Dinars can't go into a place that counts dollars as the same dollars.
  const offered = places.filter((p) => (!p.archived || p.id === existing?.paid_from) && !(crossed && currency === 'USD' && p.currency === 'USD'))
  const chosen = picked === null || picked === '' || picked === 'everyday' || offered.some((p) => p.id === picked) ? picked : null
  const paid_from = let_go ? '' : chosen ?? startsIn(date, corrected)

  const due = !opens || dueChoice === 'none' || !date ? null
    : dueChoice === 'week' ? addDays(date, 7) : dueChoice === 'month' ? addMonthsKeepingDay(date, 1, Number(date.slice(8))) : dueDay
  const dueWrong = due !== null && due !== '' && due < date

  const positive = (n: number | null): n is number => n !== null && n > 0
  const ready = !!person && positive(amount) && !!date && due !== '' && !dueWrong && (!crossed || positive(handed))
  const plainInput: DebtInput = { existing, date, person, type, amount: amount ?? 0, currency, due, paid_from, let_go, note, usdToIqd }
  const input = crossed && handed ? inOtherCurrency(plainInput, handed) : plainInput
  const description = ready ? describeDebt(data, input, crossed && handed ? { amount: handed, currency: other } : undefined) : null

  // The dinars he typed. What was filled in for him is right, however small.
  const dinars = crossed ? (other === 'IQD' ? handed : null) : currency === 'IQD' ? amount : null
  const small = tooSmall(dinars, 'IQD') && dinars !== meant && dinars !== existing?.amount && dinars !== start.amount ? dinars : null

  const save = (answer?: PaybackAnswer) => void run(async () => {
    const { saved, undo } = await saveDebt(input, answer)
    showUndoable({ text: 'Saved', ...debtDetail(saved), undo, undone: existing ? 'Changed back' : 'Removed' })
  }).then(close)

  const without = existing && withoutIt(debts, existing)
  const remove = () => void run(async () => {
    const undo = await deleteDebt(existing!)
    showUndoable({ text: 'Deleted', ...debtDetail(existing!), note: await whyItStays({ before: { table: 'debts', row: existing! } }), undo, undone: 'Put back' })
  }).then(close)

  return (
    <Sheet title={titleFor(existing, start, person)} label={existing ? `Edit: ${plain(debtTitle(existing))}` : undefined} onClose={onClose}>
      {/* noValidate: `min` and `max` are only what the calendar offers. */}
      <form className="space-y-4" noValidate onSubmit={(e) => { e.preventDefault(); if (description && !description.ask && small === null && !deleting && !busy) save() }}>
        {(existing || !start.person) && (
          <>
            <Choices label="Which way" options={directions(type, let_go)} value={type} onChange={setType} />
            <PersonField people={peopleOf(others)} value={name} onChange={setName} />
          </>
        )}
        {crossed && <AmountInput label={`${other === 'IQD' ? 'Dinars' : 'Dollars'} handed over`} value={handedText} currency={other} onChange={typeHanded} />}
        <AmountInput label={crossed ? `${currency === 'IQD' ? 'Dinars' : 'Dollars'} this clears` : 'Amount'} value={text} currency={currency}
          onChange={(t) => { setText(t); setClearsTyped(true) }} />
        {opens ? (
          <Choices label="Currency" options={[{ value: 'IQD', text: 'Dinars' }, { value: 'USD', text: 'Dollars' }]} value={currency} onChange={setCurrency} />
        ) : !let_go && (
          <Choices label="Paid in" options={[{ value: 'IQD', text: 'Paid in dinars' }, { value: 'USD', text: 'Paid in dollars' }]} value={crossed ? other : currency} onChange={payIn} />
        )}
        {opens && (
          <div>
            <p className="mb-1 text-xs font-medium text-muted">To be paid back</p>
            <Choices label="To be paid back" options={[...DUE_CHOICES]} value={dueChoice} onChange={setDueChoice} />
            {dueChoice === 'day' && <input type="date" aria-label="Day to be paid back" className={`${inputClass} mt-2`} value={dueDay} min={date} onChange={(e) => setDueDay(e.target.value)} />}
            {dueWrong ? <p role="alert" className="mt-2 text-sm text-bad">That is before the day of the debt.</p>
              : due && dueChoice !== 'day' && <p className="mt-2 text-sm text-muted">{`By ${weekdayDate(due)}`}</p>}
          </div>
        )}
        <div className={let_go ? '' : 'grid grid-cols-[3fr_4fr] gap-2'}>
          <Field label="Date"><input type="date" className={inputClass} value={date} max={today} onChange={(e) => setDate(e.target.value)} /></Field>
          {!let_go && <WhereField label={hands ? 'Taken from' : 'Added to'} places={offered} value={paid_from} onChange={setPicked} />}
        </div>
        {!existing && chosen === null && paid_from === '' && (
          <p className="text-sm text-muted">{`You corrected your everyday money on ${shortDate(corrected!, today)}, after this, so it is already counted.`}</p>
        )}
        <Field label="Note (optional)"><input className={inputClass} dir="auto" value={note} onChange={(e) => setNote(e.target.value)} /></Field>

        {/* Stays in view while the rest scrolls, and covers the sheet's own padding below it. */}
        <div className="sticky -bottom-[calc(env(safe-area-inset-bottom)+16px)] -mx-4 -mb-[calc(env(safe-area-inset-bottom)+16px)] space-y-3 border-t border-line bg-raised px-4 pb-[calc(env(safe-area-inset-bottom)+16px)] pt-3">
          {deleting && existing && without ? (
            <>
              {failure && <Alert>{failure}</Alert>}
              <Ask question={<Say words={withoutWords(existing.person, without.balance, existing.currency)} />}>
                <button type="button" className={`${dangerButton} flex-1`} disabled={busy} onClick={remove}>Delete it</button>
                <button type="button" className={`${secondaryButton} flex-1`} onClick={() => setDeleting(false)}>Keep it</button>
              </Ask>
            </>
          ) : (
            <>
              <p aria-live="polite" className="text-sm [overflow-wrap:anywhere]">
                {description ? <Say words={description.words} /> : <span className="text-muted">{hintFor(!!person, positive(amount))}</span>}
              </p>
              <SaveButtons label="Save" description={description} ready={ready} small={small} busy={busy} failure={failure} onKeep={() => setMeant(small)} onSave={save}
                onThousands={() => (crossed ? typeHanded : setText)(formatForInput(small! * 1000, 'IQD'))}
                beside={existing && <button type="button" className={dangerButton} disabled={busy} onClick={() => (without?.flips ? setDeleting(true) : remove())}>Delete</button>} />
            </>
          )}
        </div>
      </form>
    </Sheet>
  )
}

/** Why Save is still grey. Nothing once the reason is said elsewhere. */
function hintFor(person: boolean, amount: boolean): string {
  if (!person && !amount) return 'Say who it is and how much.'
  if (!person) return 'Say who it is.'
  return amount ? '' : 'Enter an amount.'
}
