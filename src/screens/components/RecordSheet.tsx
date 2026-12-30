import { useLiveQuery } from 'dexie-react-hooks'
import { useRef, useState } from 'react'
import { db } from '../../db/db'
import { deleteRecord, restoreRecord, saveRecord } from '../../db/records'
import { dayLabel } from '../../domain/dates'
import { formatAmount, formatForInput, parseAmount, toIqd } from '../../domain/money'
import type { Debt, Income, Move } from '../../domain/types'
import { useToday } from '../../hooks/useToday'
import { whyItStays } from '../../money/counts'
import { removeIncome } from '../../money/paydays'
import { pushPending } from '../../sync/sync'
import { Amount } from './Amount'
import { AmountInput } from './AmountInput'
import { DebtForm } from './DebtForm'
import { incomeTitle, moveDetails, moveTitle } from './history-entry'
import { KindChips } from './KindChips'
import { againWords } from './payday-words'
import { deletedWithUndo, signedAmount } from './saved-toast'
import { Sheet } from './Sheet'
import type { ToastMessage } from './toast-store'
import { dangerButton, Field, inputClass, primaryButton } from './ui'

export type Target = { kind: 'income'; income: Income } | { kind: 'move'; move: Move } | { kind: 'debt'; debt: Debt }

interface Props<T> {
  record: T
  onClose: () => void
  onMessage: (message: string | ToastMessage) => void
}

/** What one entry of History was, how much and when. Money in and debts can be corrected; all can be deleted, with Undo. */
export function RecordSheet({ target, ...rest }: { target: Target } & Omit<Props<never>, 'record'>) {
  if (target.kind === 'debt') return <DebtForm existing={target.debt} onClose={rest.onClose} />
  return target.kind === 'income' ? <IncomeSheet record={target.income} {...rest} /> : <MoveSheet record={target.move} {...rest} />
}

/** Runs one save or delete, then closes. A second tap while it runs is ignored, and a failure is said and leaves the sheet open. */
function useOnce({ onClose, onMessage }: Omit<Props<never>, 'record'>) {
  const [busy, setBusy] = useState(false)
  const inFlight = useRef(false)
  const run = async (action: () => Promise<string | ToastMessage>) => {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    try {
      const done = await action()
      pushPending().catch(() => {})
      onMessage(done)
      onClose()
    } catch (e) {
      onMessage(e instanceof Error ? e.message : 'Something went wrong')
      inFlight.current = false
      setBusy(false)
    }
  }
  return { busy, run }
}

function IncomeSheet({ record: rec, onClose, onMessage }: Props<Income>) {
  const today = useToday()
  const [text, setText] = useState(formatForInput(rec.amount, rec.currency))
  const [kind, setKind] = useState(rec.kind ?? '')
  const [note, setNote] = useState(rec.note)
  const [date, setDate] = useState(rec.date)
  const [typed, setTyped] = useState(false)
  const { busy, run } = useOnce({ onClose, onMessage })
  const amount = parseAmount(text, rec.currency)

  const save = () => run(async () => {
    const { sync_status: _s, deleted: _d, created_at: _c, updated_at: _u, kind: _k, ...fields } = rec // its payday_id stays
    const saved = await saveRecord('income', { ...fields, date, amount: amount!, amount_iqd: toIqd(amount!, rec.currency, rec.fx_rate), note: note.trim(), ...(kind && { kind }) })
    return { text: 'Saved', note: await whyItStays({ before: { table: 'income', row: rec }, after: { table: 'income', row: saved } }) }
  })
  const remove = () => run(async () => {
    // Read again, so Undo brings back what was there now and not when the sheet was opened.
    const before = (await db.income.get(rec.id)) ?? rec
    const { again, undo } = await removeIncome(before)
    const why = await whyItStays({ before: { table: 'income', row: before } })
    return {
      ...deletedWithUndo(`${incomeTitle(before)} · +${formatAmount(before.amount, before.currency)}`, undo),
      note: [why, again && againWords(again, today)].filter(Boolean).join(' ') || undefined,
    }
  })

  return (
    <Sheet title="Money in" typed={typed} onClose={onClose}>
      <form className="space-y-4" onChange={() => setTyped(true)}
        onSubmit={(e) => { e.preventDefault(); if (amount !== null && amount > 0 && date) void save() }}>
        <AmountInput label="Amount" value={text} currency={rec.currency} onChange={(t) => { setText(t); setTyped(true) }} />
        <KindChips value={kind} own={rec.kind} onChange={(k) => { setKind(k); setTyped(true) }} />
        <Field label="Note"><input className={inputClass} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <Field label="Date"><input type="date" className={inputClass} value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <div className="flex gap-3">
          <button type="button" className={`${dangerButton} flex-1`} disabled={busy} onClick={() => void remove()}>Delete</button>
          <button type="submit" className={`${primaryButton} flex-1`} disabled={amount === null || amount <= 0 || !date || busy}>Save</button>
        </div>
      </form>
    </Sheet>
  )
}

function MoveSheet({ record: rec, onClose, onMessage }: Props<Move>) {
  const today = useToday()
  const { busy, run } = useOnce({ onClose, onMessage })
  const place = useLiveQuery(async () => (rec.savings_id ? (await db.savings.get(rec.savings_id))?.name : undefined), [rec.savings_id])
    ?? (rec.type === 'update' && rec.savings_id === null ? 'Everyday' : 'Savings')
  const title = moveTitle(rec, place)

  const remove = () => run(async () => {
    const before = (await db.moves.get(rec.id)) ?? rec
    await deleteRecord('moves', rec.id)
    const { amount, currency } = before
    const note = await whyItStays({ before: { table: 'moves', row: before } })
    return { ...deletedWithUndo(`${title} · ${rec.type === 'update' ? signedAmount(amount, currency) : formatAmount(amount, currency)}`, () => restoreRecord('moves', before)), note }
  })

  return (
    <Sheet title={title} label="Move" onClose={onClose}>
      <p className="text-[28px] font-semibold leading-tight">
        {rec.type === 'update' && rec.amount > 0 && '+'}<Amount value={rec.amount} currency={rec.currency} />
      </p>
      {rec.currency === 'USD' && <p className="amount text-sm text-muted tabular-nums">{formatAmount(rec.amount_iqd, 'IQD')}</p>}
      <p className="mt-1 text-sm text-muted">{[dayLabel(rec.date, today), ...moveDetails(rec, place)].join(' · ')}</p>
      <p className="mt-4 text-sm text-muted">If something is wrong, delete it and enter it again.</p>
      <button type="button" className={`${dangerButton} mt-3 w-full`} disabled={busy} onClick={() => void remove()}>Delete</button>
    </Sheet>
  )
}
