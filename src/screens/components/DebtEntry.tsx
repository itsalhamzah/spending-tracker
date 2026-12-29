import { type ReactNode, useState } from 'react'
import { dayLabel, shortDate, weekdayDate } from '../../domain/dates'
import { formatForInput, parseAmount } from '../../domain/money'
import type { Currency, DebtType } from '../../domain/types'
import { tooSmall } from '../../domain/validate'
import type { DebtDraft } from '../../entry/parseDebt'
import { type DebtData, useDebts } from '../../hooks/useDebts'
import { useSave } from '../../hooks/useSave'
import { convert, inOtherCurrency, knownName, type PaybackAnswer, saveDebt, startsIn } from '../../money/debt-actions'
import { clearsWords, describeDebt } from '../../money/debt-words'
import { balanceWith, type DebtInput } from '../../money/debts'
import { AmountInput } from './AmountInput'
import { debtDetail, showUndoable } from './debt-toast'
import { Say, SaveButtons } from './debt-ui'

const SWAPPED: Record<DebtType, DebtType> = { lent: 'borrowed', borrowed: 'lent', got_back: 'paid_back', paid_back: 'got_back' }

/** What he changed about the sentence below the box. It belongs to what he typed, so typing something else drops it. */
interface Fixes {
  about: string
  swapped: boolean
  paid_from: 'everyday' | '' | null // null: as read
  separate: boolean // a payback that isn't for the debt in the other currency
  clears: string | null // how much of a debt in the other currency it clears
}
const noFixes = (about: string): Fixes => ({ about, swapped: false, paid_from: null, separate: false, clears: null })

/**
 * A debt typed in the entry box, said back in words before it is added: "You lent Ali 20,000 IQD. Everyday money goes
 * down by 20,000. Ali will owe you 70,000 IQD in all." It saves by itself and shows Saved with Undo; `onSaved` is for
 * clearing the box. `rested`: the typing has paused, so a question doesn't flash between the digits of "20,000".
 */
export function DebtEntry(props: { draft: DebtDraft; rested: boolean; onSaved: () => void }) {
  const data = useDebts()
  return data ? <Entry data={data} {...props} /> : null
}

function Entry({ draft, data, rested, onSaved }: { draft: DebtDraft; data: DebtData; rested: boolean; onSaved: () => void }) {
  const { debts, corrected, usdToIqd, today } = data
  const { busy, failure, run } = useSave()
  const about = [draft.type, draft.paid_from, draft.person].join('|')
  const [stored, setFixes] = useState(() => noFixes(about))
  const fixes = stored.about === about ? stored : noFixes(about)
  const fix = (change: Partial<Fixes>) => setFixes({ ...fixes, ...change })
  // Answers about an amount hold for that amount only.
  const [thousandsOf, setThousandsOf] = useState<number | null>(null)
  const [keptAs, setKeptAs] = useState<number | null>(null)

  const type = fixes.swapped ? SWAPPED[draft.type] : draft.type
  const payback = type === 'got_back' || type === 'paid_back'
  const person = knownName(debts, draft.person)
  const amount = thousandsOf === draft.amount ? draft.amount * 1000 : draft.amount
  const date = draft.date ?? today
  const asRead = draft.paid_from === '' ? '' : startsIn(date, corrected)
  const paid_from = fixes.paid_from ?? asRead
  const small = tooSmall(amount, draft.currency) && keptAs !== amount ? amount : null

  // "Ali paid me back 75,000" when what Ali owes is in dollars: it clears dollars.
  const owedIn = (c: Currency) => { const left = balanceWith(debts, person, c); return Math.max(type === 'got_back' ? left : -left, 0) }
  const other: Currency = draft.currency === 'USD' ? 'IQD' : 'USD'
  const crossed = payback && !fixes.separate && owedIn(draft.currency) === 0 && owedIn(other) > 0
  const worth = convert(amount, draft.currency, usdToIqd)
  const clearsText = fixes.clears ?? (worth ? formatForInput(worth, other) : '')
  const clears = crossed ? parseAmount(clearsText, other) : amount

  const input: DebtInput = { date, person, type, amount: clears ?? 0, currency: crossed ? other : draft.currency, due: payback ? null : draft.due, paid_from, note: draft.note, usdToIqd }
  const toSave = crossed ? inOtherCurrency(input, amount) : input
  const ready = clears !== null && clears > 0
  const description = ready ? describeDebt(data, toSave, crossed ? { amount, currency: draft.currency } : undefined) : null

  const save = (answer?: PaybackAnswer) => void run(async () => {
    const { saved, undo } = await saveDebt(toSave, answer)
    showUndoable({ text: 'Saved', ...debtDetail(saved), undo, undone: 'Removed' })
  }).then((ok) => { if (ok) onSaved() })

  const readToo = [draft.date && dayLabel(draft.date, today), input.due && `Due ${weekdayDate(input.due)}`].filter(Boolean).join(' · ')
  return (
    <div role="group" aria-label="Debt" className="space-y-3">
      <div className="rounded-xl border border-line bg-bg px-3 pt-3">
        {crossed && (
          <div className="mb-3 space-y-3">
            <p className="font-medium [overflow-wrap:anywhere]"><Say words={clearsWords(person, balanceWith(debts, person, other), other, amount)} /></p>
            <AmountInput label={other === 'USD' ? 'Dollars this clears' : 'Dinars this clears'} value={clearsText} currency={other} onChange={(clears) => fix({ clears })} />
          </div>
        )}
        <p aria-live="polite" className="[overflow-wrap:anywhere]">{description && <Say words={description.words} />}</p>
        {(readToo || draft.note) && (
          <p aria-label="Also read" className="mt-1 text-sm text-muted [overflow-wrap:anywhere]">{readToo}{readToo && draft.note && ' · '}{draft.note && <bdi>{draft.note}</bdi>}</p>
        )}
        {paid_from === '' && asRead === '' && draft.paid_from !== '' && (
          <p className="mt-1 text-sm text-muted">{`You corrected your everyday money on ${shortDate(corrected!, today)}, after this, so it is already counted.`}</p>
        )}
        <div className="flex flex-wrap gap-x-5">
          <Fix onClick={() => fix({ swapped: !fixes.swapped, clears: null, separate: false })}>Wrong way round? <u>Swap</u></Fix>
          {paid_from === '' && <Fix onClick={() => fix({ paid_from: 'everyday' })}><u>{movesNow(type, draft.paid_from === '')}</u></Fix>}
          {paid_from !== '' && asRead === '' && <Fix onClick={() => fix({ paid_from: null })}><u>It's already counted</u></Fix>}
          {crossed && <Fix onClick={() => fix({ separate: true })}><u>It's for something else</u></Fix>}
        </div>
      </div>
      <SaveButtons label="Add" description={rested ? description : description && { ...description, ask: null }} ready={ready && rested} small={rested ? small : null} busy={busy} failure={failure}
        onThousands={() => setThousandsOf(draft.amount)} onKeep={() => setKeptAs(amount)} onSave={save} />
    </div>
  )
}

/** The link for money that changes hands after all. `described`: he only said who owes whom. */
function movesNow(type: DebtType, described: boolean): string {
  const hands = type === 'lent' || type === 'paid_back'
  if (described) return hands ? "I'm handing it over now" : "I'm getting it now"
  return hands ? 'Take it from everyday money' : 'Add it to everyday money'
}

function Fix({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return <button type="button" className="min-h-11 text-sm text-muted active:text-text" onClick={onClick}><span className="[&_u]:text-text [&_u]:underline-offset-2">{children}</span></button>
}
