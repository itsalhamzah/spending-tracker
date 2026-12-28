import { useState } from 'react'
import { formatAmount } from '../../domain/money'
import type { Currency, Debt } from '../../domain/types'
import { useSave } from '../../hooks/useSave'
import { knownName, letGo } from '../../money/debt-actions'
import { letGoAsk } from '../../money/debt-words'
import { isNameTaken, type PersonBalance, renamePerson } from '../../money/debts'
import { showUndoable } from './debt-toast'
import { Alert, Ask, Choices, Say, SayLine } from './debt-ui'
import { Sheet } from './Sheet'
import { Field, inputClass, primaryButton, secondaryButton } from './ui'

/** Drops what is open without any money moving. With both currencies open the same way, he chooses one or both. */
export function LetGoSheet({ balances, first, today, onClose }: { balances: PersonBalance[]; first: Currency; today: string; onClose: () => void }) {
  const [which, setWhich] = useState<Currency | 'both'>(first)
  const { busy, failure, run } = useSave()
  const chosen = balances.filter((b) => which === 'both' || b.currency === which)
  const { person, balance } = chosen[0]
  const theyOwe = balance > 0
  const drop = () => void run(async () => {
    showUndoable({ text: 'Saved', detail: theyOwe ? `You let ${person} off` : `${person} let you off`, undo: await letGo(chosen, today), undone: 'Removed' })
  }).then((ok) => { if (ok) onClose() })
  return (
    <Sheet title="Let it go" onClose={onClose}>
      <div className="space-y-4">
        {balances.length > 1 && (
          <Choices label="How much" value={which} onChange={setWhich}
            options={[...balances.map((b) => ({ value: b.currency, text: <span className="amount">{formatAmount(Math.abs(b.balance), b.currency)}</span> })), { value: 'both', text: 'Both' }]} />
        )}
        {failure && <Alert>{failure}</Alert>}
        <Ask question={<Say words={letGoAsk(person, chosen, balances.find((b) => !chosen.includes(b)))} />}>
          <button type="button" className={`${primaryButton} min-w-0 flex-1`} disabled={busy} onClick={drop}>
            {theyOwe ? 'Let it go' : <SayLine words={[{ name: person }, ' let me off']} />}
          </button>
          <button type="button" className={`${secondaryButton} flex-1`} onClick={onClose}>Cancel</button>
        </Ask>
      </div>
    </Sheet>
  )
}

/** Changes the name on all of a person's rows. A name someone else has joins the two, so that is asked first. */
export function RenameSheet({ debts, personKey: key, person, onClose, onRenamed }: {
  debts: Debt[]; personKey: string; person: string; onClose: () => void; onRenamed: (name: string) => void
}) {
  const [name, setName] = useState(person)
  const [joining, setJoining] = useState(false)
  const { busy, failure, run } = useSave()
  const taken = isNameTaken(debts, key, name)
  const known = taken ? knownName(debts, name) : name.trim()
  const rename = () => void run(() => renamePerson(key, known)).then((ok) => { if (ok) onRenamed(known) })
  return (
    <Sheet title="Rename" onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (busy || !name.trim()) return; if (taken) setJoining(true); else rename() }}>
        <Field label="Name"><input className={inputClass} dir="auto" autoCapitalize="words" autoComplete="off" autoFocus value={name} onChange={(e) => { setName(e.target.value); setJoining(false) }} /></Field>
        {failure && <Alert>{failure}</Alert>}
        {joining && taken ? (
          <Ask question={<Say words={['You already have ', { name: known }, '. Join the two? Their debts are added together, and this can\'t be undone.']} />}>
            <button type="button" className={`${primaryButton} flex-1`} disabled={busy} onClick={rename}>Join them</button>
            <button type="button" className={`${secondaryButton} flex-1`} onClick={() => setJoining(false)}>Keep apart</button>
          </Ask>
        ) : (
          <button type="submit" className={`${primaryButton} w-full`} disabled={!name.trim() || busy}>Save</button>
        )}
      </form>
    </Sheet>
  )
}
