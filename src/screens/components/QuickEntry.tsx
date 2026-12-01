import { useLiveQuery } from 'dexie-react-hooks'
import { useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { listRecords, saveRecord } from '../../db/records'
import { categoryHistory, saveReceipt } from '../../db/repo'
import { localDate } from '../../domain/dates'
import { formatAmount, parseAmount, toIqd } from '../../domain/money'
import type { Category, Currency, MoveType } from '../../domain/types'
import { completeDraft, draftErrors } from '../../domain/validate'
import { guessCategory } from '../../entry/categories'
import { parseEntryText } from '../../entry/parseText'
import { useSettings } from '../../hooks/useSettings'
import { pushPending } from '../../sync/sync'
import { Field, inputClass, primaryButton, secondaryButton } from './ui'

const RATE_MESSAGE = 'Set the USD → IQD rate in Settings first'
const MODES = ['Spent', 'Received', 'Move'] as const
type Mode = (typeof MODES)[number]
const EMPTY_HISTORY = new Map<string, Category>()

function Radio({ name, label, checked, onChange }: { name: string; label: string; checked: boolean; onChange: () => void }) {
  return (
    <label className={`flex-1 cursor-pointer rounded-lg px-3 py-2 text-center text-sm font-medium ${checked ? 'bg-accent text-black' : 'text-muted'}`}>
      <input type="radio" name={name} className="sr-only" checked={checked} onChange={onChange} />
      {label}
    </label>
  )
}

export function QuickEntry({ onMessage }: { onMessage: (text: string) => void }) {
  const settings = useSettings()
  const navigate = useNavigate()
  const history = useLiveQuery(() => categoryHistory(), [], EMPTY_HISTORY)
  const places = useLiveQuery(() => listRecords('savings'), [], [])
  const [mode, setMode] = useState<Mode>('Spent')
  const [text, setText] = useState('')
  const [amountText, setAmountText] = useState('')
  const [note, setNote] = useState('')
  const [direction, setDirection] = useState<MoveType>('to_savings')
  const [placeId, setPlaceId] = useState('')
  const [busy, setBusy] = useState(false)
  const inFlight = useRef(false)

  const usdRateSet = settings.usdToIqd !== null && settings.usdToIqd > 0
  const today = localDate()
  const defaults = { today, currency: settings.defaultCurrency, payment_method: settings.defaultPayment }
  const entry = parseEntryText(text, { today, categoryFor: (name) => guessCategory(name, history) })
  const completed = completeDraft(entry.draft, defaults)
  const spentErrors = draftErrors(completed, { usdRateSet })
  const hasItems = completed.items.length > 0

  const activePlaces = places.filter((p) => !p.archived)
  const place = activePlaces.find((p) => p.id === placeId) ?? activePlaces[0]
  const amount = parseAmount(amountText, mode === 'Move' && place ? place.currency : 'IQD')
  const moveNeedsRate = mode === 'Move' && place?.currency === 'USD' && !usdRateSet

  let canAdd = false
  if (mode === 'Spent') canAdd = entry.problems.length === 0 && hasItems && spentErrors.length === 0
  else if (mode === 'Received') canAdd = amount !== null && amount > 0
  else canAdd = amount !== null && amount > 0 && !!place && !moveNeedsRate

  /** Runs one save; a second tap while it runs is ignored, and a failure is reported. */
  async function guarded(action: () => Promise<void>) {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    try {
      await action()
      pushPending().catch(() => {})
      onMessage('Saved')
    } catch (e) {
      onMessage(e instanceof Error ? e.message : 'Something went wrong')
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  async function add() {
    if (!canAdd) return
    await guarded(async () => {
      if (mode === 'Spent') {
        const currency: Currency = completed.currency ?? settings.defaultCurrency
        const rate = settings.usdToIqd
        if (currency === 'USD' && (rate === null || rate <= 0)) throw new Error(RATE_MESSAGE)
        await saveReceipt(completed, { source: 'text', fx_rate: currency === 'USD' ? (rate ?? 1) : 1, paid_from: 'everyday' })
        setText('')
      } else if (mode === 'Received') {
        if (amount === null || amount <= 0) throw new Error('Check the amount')
        await saveRecord('income', { date: today, amount, currency: 'IQD', fx_rate: 1, amount_iqd: amount, note: note.trim() })
        setAmountText('')
        setNote('')
      } else {
        if (!place || amount === null || amount <= 0) throw new Error('Check the amount')
        const rate = settings.usdToIqd
        if (place.currency === 'USD' && (rate === null || rate <= 0)) throw new Error(RATE_MESSAGE)
        const fx = place.currency === 'USD' ? (rate ?? 1) : 1
        await saveRecord('moves', {
          date: today, type: direction, savings_id: place.id, amount, currency: place.currency, fx_rate: fx,
          amount_iqd: toIqd(amount, place.currency, fx), note: note.trim(),
        })
        setAmountText('')
        setNote('')
      }
    })
  }

  function editFirst() {
    if (mode === 'Spent' && hasItems) navigate('/review', { state: { draft: completed, source: 'text' } })
    else navigate('/review')
  }

  return (
    <section aria-label="Quick entry" className="mt-6 rounded-2xl border border-line bg-surface p-3">
      <div role="radiogroup" aria-label="Kind of entry" className="flex gap-1 rounded-xl bg-bg p-1">
        {MODES.map((m) => <Radio key={m} name="quick-mode" label={m} checked={mode === m} onChange={() => setMode(m)} />)}
      </div>

      {mode === 'Spent' && (
        <div className="mt-3 space-y-3">
          <textarea className={inputClass} rows={2} aria-label="What did you buy?" enterKeyHint="done" placeholder="2 kg tomato 3000, taxi 5000 at Mazi"
            value={text} onChange={(e) => setText(e.target.value)} />
          {hasItems && (
            <ul aria-label="Preview" className="space-y-1 text-sm">
              {completed.items.map((it, i) => (
                <li key={i} className="flex items-baseline justify-between gap-2">
                  <span className="min-w-0 truncate font-medium">{it.item}</span>
                  <span className="shrink-0 text-muted">
                    {!(it.quantity === 1 && it.unit === 'pc') && `${it.quantity} ${it.unit} `}
                    <span className="tabular-nums text-text">{formatAmount(it.line_total!, completed.currency!)}</span>
                    {' '}{it.category}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {entry.problems.length > 0 && (
            <ul className="space-y-1 text-sm text-red-300">
              {entry.problems.map((p, i) => <li key={i}>{`Couldn't read: ${p}`}</li>)}
            </ul>
          )}
          {text.trim() !== '' && spentErrors.includes(RATE_MESSAGE) && <p role="alert" className="text-sm text-red-300">{RATE_MESSAGE}</p>}
        </div>
      )}

      {mode !== 'Spent' && (
        <div className="mt-3 space-y-3">
          {mode === 'Move' && (
            activePlaces.length === 0 ? (
              <Link to="/savings" className="block text-sm text-accent underline">Add a savings place first</Link>
            ) : (
              <>
                <div role="radiogroup" aria-label="Direction" className="flex gap-1 rounded-xl bg-bg p-1">
                  <Radio name="quick-direction" label="To savings" checked={direction === 'to_savings'} onChange={() => setDirection('to_savings')} />
                  <Radio name="quick-direction" label="From savings" checked={direction === 'from_savings'} onChange={() => setDirection('from_savings')} />
                </div>
                <Field label="Savings place">
                  <select className={inputClass} value={place?.id ?? ''} onChange={(e) => setPlaceId(e.target.value)}>
                    {activePlaces.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.currency})</option>)}
                  </select>
                </Field>
              </>
            )
          )}
          <Field label="Amount">
            <input className={inputClass} inputMode="decimal" value={amountText} onChange={(e) => setAmountText(e.target.value)} />
          </Field>
          <Field label="Note">
            <input className={inputClass} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
          {moveNeedsRate && <p role="alert" className="text-sm text-red-300">{RATE_MESSAGE}</p>}
        </div>
      )}

      <div className="mt-3 flex gap-2">
        {mode === 'Spent' && (
          <button type="button" className={`${secondaryButton} flex-1`} onClick={editFirst}>Edit before saving</button>
        )}
        <button type="button" className={`${primaryButton} flex-1`} disabled={!canAdd || busy} onClick={() => void add()}>Add</button>
      </div>
    </section>
  )
}
