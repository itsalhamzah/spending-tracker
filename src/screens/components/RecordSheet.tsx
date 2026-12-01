import { useRef, useState } from 'react'
import { deleteRecord, saveRecord } from '../../db/records'
import { formatForInput, parseAmount, toIqd } from '../../domain/money'
import type { Income, Move } from '../../domain/types'
import { pushPending } from '../../sync/sync'
import { Field, inputClass, primaryButton, secondaryButton } from './ui'

export type Target = { kind: 'income'; income: Income } | { kind: 'move'; move: Move }

/** A small bottom sheet for an income or a move: edit an income, or delete either. */
export function RecordSheet({ target, onClose, onMessage }: { target: Target; onClose: () => void; onMessage: (text: string) => void }) {
  const income = target.kind === 'income' ? target.income : null
  const rec = income ?? (target as { move: Move }).move
  const [text, setText] = useState(formatForInput(rec.amount, rec.currency))
  const [note, setNote] = useState(rec.note)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const inFlight = useRef(false)
  const amount = parseAmount(text, rec.currency)

  async function run(action: () => Promise<void>, done: string) {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    try {
      await action()
      pushPending().catch(() => {})
      onMessage(done)
      onClose()
    } catch (e) {
      onMessage(e instanceof Error ? e.message : 'Something went wrong')
      inFlight.current = false
      setBusy(false)
    }
  }

  const save = () => run(async () => {
    const { sync_status: _s, deleted: _d, created_at: _c, updated_at: _u, ...fields } = income!
    await saveRecord('income', { ...fields, amount: amount!, amount_iqd: toIqd(amount!, income!.currency, income!.fx_rate), note: note.trim() })
  }, 'Saved')
  const remove = () => run(() => deleteRecord(target.kind === 'income' ? 'income' : 'moves', rec.id), 'Deleted')

  const shell = 'fixed inset-0 flex items-end justify-center bg-black/60 p-4 pb-[calc(env(safe-area-inset-bottom)+16px)]'
  return (
    <>
      <div role="dialog" aria-modal="true" aria-label={income ? 'Money in' : 'Move'} className={`${shell} z-40`}>
        <div className="w-full max-w-[448px] space-y-4 rounded-2xl border border-line bg-surface p-5">
          {income && (
            <>
              <Field label="Amount"><input className={inputClass} inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} /></Field>
              <Field label="Note"><input className={inputClass} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
            </>
          )}
          <div className="flex gap-3">
            {income && <button type="button" className={`${primaryButton} flex-1`} disabled={amount === null || amount <= 0 || busy} onClick={() => void save()}>Save</button>}
            <button type="button" className={`${secondaryButton} flex-1`} disabled={busy} onClick={() => setConfirming(true)}>Delete</button>
            <button type="button" className={secondaryButton} onClick={onClose}>Close</button>
          </div>
        </div>
      </div>
      {confirming && (
        <div role="dialog" aria-modal="true" aria-labelledby="record-delete-question" className={`${shell} z-50`}>
          <div className="w-full max-w-[448px] rounded-2xl border border-line bg-surface p-5">
            <p id="record-delete-question" className="font-medium">Delete this? It will also be removed from the Sheet.</p>
            <div className="mt-5 flex gap-3">
              <button type="button" className={`${secondaryButton} flex-1`} onClick={() => setConfirming(false)}>Cancel</button>
              <button type="button" disabled={busy} className="flex-1 rounded-xl bg-red-600 px-4 py-3 font-semibold text-white active:opacity-80" onClick={() => void remove()}>Delete</button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
