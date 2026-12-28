import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { listRecords, saveRecord } from '../../db/records'
import { db } from '../../db/db'
import { categoryHistory, deleteReceipt, saveReceipt } from '../../db/repo'
import { dayLabel } from '../../domain/dates'
import { formatAmount, parseAmount } from '../../domain/money'
import { type Category, type Currency, type MoveType, PAYMENT_METHOD_LABELS, type Unit } from '../../domain/types'
import { completeDraft, draftErrors } from '../../domain/validate'
import { guessCategory } from '../../entry/categories'
import { parseEntryText } from '../../entry/parseText'
import { useSettings } from '../../hooks/useSettings'
import { RATE_MESSAGE, recordMove } from '../../money/moves'
import { pushPending } from '../../sync/sync'
import { type LastPrice, lastPrices, priceChange, usualItems } from '../../insights/habits'
import { savedRecordWithUndo, savedWithUndo, signedAmount } from './saved-toast'
import { showToast } from './toast-store'
import { Field, inputClass, primaryButton, secondaryButton } from './ui'
import { useToday } from '../../hooks/useToday'

const MODES = ['Spent', 'Received', 'Move'] as const

function Hint({ item, currency, last }: { item: { item: string; unit: Unit; unit_price: number | null }; currency: Currency; last: Map<string, LastPrice> }) {
  if (item.unit_price === null) return null
  const pct = priceChange({ unit_price: item.unit_price, unit: item.unit, currency }, last.get(item.item.trim().toLowerCase()))
  return pct === null ? null : <>{' '}<PriceHint pct={pct} /></>
}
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

/** Things bought often, the price each item was last bought at, and the places bought from, for shortcuts, price hints and reading the text. */
async function memory(today: string) {
  const [items, receipts] = await Promise.all([db.items.toArray(), db.receipts.filter((r) => !r.deleted).toArray()])
  const payments = new Set(receipts.filter((r) => r.recurring_id).map((r) => r.id))
  // A regular payment's "store" is its own name ("Internet"), not a place.
  const stores = [...new Set(receipts.filter((r) => !r.recurring_id).map((r) => r.store.trim()).filter(Boolean))]
  return { usual: usualItems(items, today, 6, payments), last: lastPrices(items), stores }
}
const NO_MEMORY = { usual: [], last: new Map(), stores: [] as string[] } as Awaited<ReturnType<typeof memory>>

/** "+20%" or "−10%" against the last price paid, coloured: dearer in orange, cheaper in green. */
function PriceHint({ pct }: { pct: number }) {
  const up = pct > 0
  return (
    <span aria-label={`${Math.abs(pct)}% ${up ? 'more' : 'less'} than last time`}
      className={`rounded px-1 text-xs font-medium ${up ? 'bg-orange-500/15 text-orange-300' : 'bg-emerald-500/15 text-emerald-300'}`}>
      {up ? '▲' : '▼'}{Math.abs(pct)}%
    </span>
  )
}

export function QuickEntry({ onSaved, autoFocus = false }: { onSaved?: () => void; autoFocus?: boolean } = {}) {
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
  const box = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { if (autoFocus) box.current?.focus() }, [autoFocus])

  const usdRateSet = settings.usdToIqd !== null && settings.usdToIqd > 0
  const today = useToday()
  const remembered = useLiveQuery(() => memory(today), [today], NO_MEMORY)
  const defaults = { today, currency: settings.defaultCurrency, payment_method: settings.defaultPayment }
  const entry = parseEntryText(text, { today, categoryFor: (name) => guessCategory(name, history), places: remembered.stores })
  const completed = completeDraft(entry.draft, defaults)
  const spentErrors = draftErrors(completed, { usdRateSet })
  const hasItems = completed.items.length > 0
  // The place, day and payment read from the text, so a wrong guess shows before Add.
  const readToo = [
    entry.draft.store && `at ${entry.draft.store}`,
    entry.draft.date && dayLabel(entry.draft.date, today),
    entry.draft.payment_method && PAYMENT_METHOD_LABELS[entry.draft.payment_method],
  ].filter(Boolean).join(' · ')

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
      onSaved?.()
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Something went wrong')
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
        const receipt = await saveReceipt(completed, { source: 'text', fx_rate: currency === 'USD' ? (rate ?? 1) : 1, paid_from: 'everyday' })
        setText('')
        const count = completed.items.length
        showToast(savedWithUndo(
          `${count === 1 ? completed.items[0].item : `${count} items`} · ${formatAmount(receipt.items_total, receipt.currency)}`,
          () => deleteReceipt(receipt.id),
        ))
      } else if (mode === 'Received') {
        if (amount === null || amount <= 0) throw new Error('Check the amount')
        const saved = await saveRecord('income', { date: today, amount, currency: 'IQD', fx_rate: 1, amount_iqd: amount, note: note.trim() })
        showToast(savedRecordWithUndo('income', saved.id, `${note.trim() || 'Money in'} · ${signedAmount(amount, 'IQD')}`))
        setAmountText('')
        setNote('')
      } else {
        if (!place || amount === null || amount <= 0) throw new Error('Check the amount')
        const saved = await recordMove({ type: direction, place, amount, note, usdToIqd: settings.usdToIqd, date: today })
        showToast(savedRecordWithUndo('moves', saved.id,
          `${direction === 'to_savings' ? 'To' : 'From'} ${place.name} · ${formatAmount(amount, place.currency)}`))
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
          <textarea ref={box} className={inputClass} rows={2} aria-label="What did you buy?" enterKeyHint="done" placeholder="I spent 5,000 on lunch at KFC, or just: taxi 5000"
            value={text} onChange={(e) => setText(e.target.value)} />
          {remembered.usual.length > 0 && (
            <div role="group" aria-label="Usual purchases" className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-0.5">
              {remembered.usual.map((u) => (
                <button key={u.text} type="button" title={u.text}
                  className="shrink-0 rounded-full border border-line bg-bg px-3 py-1.5 text-sm text-text active:bg-line"
                  onClick={() => {
                    setText((t) => (t.trim() ? `${t.trim().replace(/,$/, '')}, ${u.text}` : u.text))
                    box.current?.focus()
                  }}>
                  {`+ ${u.item}`}
                </button>
              ))}
            </div>
          )}
          {hasItems && (
            <ul aria-label="Preview" className="space-y-1 text-sm">
              {completed.items.map((it, i) => (
                <li key={i} className="flex items-baseline justify-between gap-2">
                  <span className="min-w-0 truncate font-medium">{it.item}</span>
                  <span className="shrink-0 text-muted">
                    {!(it.quantity === 1 && it.unit === 'pc') && `${it.quantity} ${it.unit} `}
                    <span className="tabular-nums text-text">{formatAmount(it.line_total!, completed.currency!)}</span>
                    {' '}{it.category}
                    <Hint item={it} currency={completed.currency!} last={remembered.last} />
                  </span>
                </li>
              ))}
            </ul>
          )}
          {hasItems && readToo && <p aria-label="Also read" className="text-sm text-muted">{readToo}</p>}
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
