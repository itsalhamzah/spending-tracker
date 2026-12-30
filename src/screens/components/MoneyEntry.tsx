import { useLiveQuery } from 'dexie-react-hooks'
import { ChevronLeft } from 'lucide-react'
import { type ReactNode, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { listRecords } from '../../db/records'
import { formatAmount, parseAmount } from '../../domain/money'
import type { Currency, MoveType, Payday } from '../../domain/types'
import { useSettings } from '../../hooks/useSettings'
import { useToday } from '../../hooks/useToday'
import { RATE_MESSAGE, recordMove } from '../../money/moves'
import { daysOf, dueOf, noteFrom, paydayFor, receiveMonthly, receiveOnce, receivePayday } from '../../money/paydays'
import { AmountInput } from './AmountInput'
import { DayPicker } from './DayPicker'
import { useExchange } from './exchange-form'
import { ExchangeFields, FarPrice } from './ExchangeFields'
import { useGuardedSave } from './guarded-save'
import { useKeyboardRoom } from './keyboard-room'
import { KindChips } from './KindChips'
import { expectedWords, incomeSaved } from './payday-words'
import { savedRecordWithUndo } from './saved-toast'
import { Segments } from './Segments'
import { showToast } from './toast-store'
import { groupWhileTyping, inCurrency } from './typing'
import { Field, inputClass, primaryButton, secondaryButton, selectClass } from './ui'

const CURRENCY_OPTIONS = [{ value: 'IQD', label: 'IQD' }, { value: 'USD', label: 'USD' }] as const
const DIRECTIONS = [{ value: 'to_savings', label: 'To savings' }, { value: 'from_savings', label: 'From savings' }] as const

interface FormProps { onBack: () => void; onDone?: () => void }

function Heading({ title, onBack, children }: { title: string; onBack: () => void; children?: ReactNode }) {
  return (
    <div className="flex min-h-12 items-center">
      <button type="button" aria-label="Back to what you bought" onClick={onBack}
        className="-ml-3 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted active:bg-line">
        <ChevronLeft size={24} aria-hidden="true" />
      </button>
      <h2 className="flex-1 font-semibold">{title}</h2>
      {children}
    </div>
  )
}

/**
 * Money in, in dinars or dollars: for today unless another day is chosen, and what it was for if he says so. Income that comes every
 * month is asked about from then on. When one is expected now, this is taken to be it, unless he says it isn't.
 */
export function ReceivedForm({ onBack, onDone }: FormProps) {
  const { usdToIqd } = useSettings()
  const today = useToday()
  const { busy, run } = useGuardedSave(onDone)
  const paydays = useLiveQuery(() => listRecords('paydays'), []) ?? []
  const [currency, setCurrency] = useState<Currency>('IQD')
  const [text, setText] = useState('')
  const [note, setNote] = useState('')
  const [kind, setKind] = useState('')
  const [picked, setPicked] = useState<string | null>(null) // null is today, also after midnight
  const [monthly, setMonthly] = useState(false)
  const [apart, setApart] = useState(false) // it isn't the one that is expected
  const form = useRef<HTMLFormElement>(null)
  useKeyboardRoom(form)
  const amount = parseAmount(text, currency)
  const rate = currency === 'IQD' ? 1 : usdToIqd !== null && usdToIqd > 0 ? usdToIqd : null
  const day = picked ?? today
  const expected = paydayFor(paydays, { note, kind, currency, day })
  const known = apart ? undefined : expected

  // The amount stays the same number: $12.50 becomes 13 dinars, never 1,250.
  function switchTo(next: Currency) {
    setCurrency(next)
    setText(amount === null ? '' : groupWhileTyping(String(next === 'IQD' ? Math.round(amount) : amount), next))
  }

  const add = () => run(async () => {
    if (amount === null || amount <= 0) throw new Error('Check the amount')
    if (rate === null) throw new Error(RATE_MESSAGE)
    const received = { amount, currency, date: day, fxRate: rate, note, kind }
    const saved = known ? await receivePayday(known, { ...received, note: note.trim() || noteFrom(known) })
      : monthly ? await receiveMonthly(received) : await receiveOnce(received)
    showToast(await incomeSaved(saved, today))
    setText('')
    setNote('')
    setKind('')
    setPicked(null)
    setMonthly(false)
    setApart(false)
    const typedIn = document.activeElement
    if (typedIn instanceof HTMLElement && form.current?.contains(typedIn)) typedIn.blur() // the keyboard gives way to what was saved
  })

  return (
    <form ref={form} className="space-y-3" onSubmit={(e) => { e.preventDefault(); void add() }}>
      <Heading title="Received" onBack={onBack}>
        <div className="w-32"><Segments label="Currency" name="received-currency" options={CURRENCY_OPTIONS} value={currency} onChange={switchTo} /></div>
      </Heading>
      <AmountInput label="Amount" value={text} currency={currency} onChange={setText} autoFocus />
      <KindChips value={kind} onChange={setKind} />
      <Field label="Note">
        <input className={inputClass} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <div>
        <div className="flex flex-wrap items-center justify-between gap-x-4">
          <DayPicker day={day} today={today} also={expected && daysOf(expected, today)} onPick={(d) => setPicked(d === today ? null : d)} />
          {!known && <Tick checked={monthly} onChange={setMonthly}>Comes every month</Tick>}
          {expected && <Tick checked={!apart} onChange={(on) => { setApart(!on); setMonthly(false) }}>{itIs(expected, day, today)}</Tick>}
        </div>
        {monthly && !known && <p className="text-sm text-muted">Home asks when the next one is due. Nothing is added by itself.</p>}
      </div>
      {rate === null && <p role="alert" className="text-sm text-warn">{RATE_MESSAGE}</p>}
      <div className="entry-buttons" onMouseDown={(e) => e.preventDefault()}>
        <button type="submit" className={`${primaryButton} w-full`} disabled={busy || amount === null || amount <= 0 || rate === null}>Add</button>
      </div>
    </form>
  )
}

/** A quiet choice in the line of the day. */
function Tick({ checked, onChange, children }: { checked: boolean; onChange: (checked: boolean) => void; children: ReactNode }) {
  return (
    <label className="flex min-h-11 min-w-0 items-center gap-2.5 text-sm text-muted">
      <input type="checkbox" className="h-5 w-5 shrink-0 accent-text" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="min-w-0 [overflow-wrap:anywhere]">{children}</span>
    </label>
  )
}

/** "It's Office, expected on 1 Jan": which one this would be, on the day chosen. */
function itIs(payday: Payday, day: string, today: string) {
  const name = noteFrom(payday)
  return <>It's {name ? <><bdi>{name}</bdi>, </> : 'the one '}{expectedWords(dueOf(payday, day).on, today)}</>
}

/** Money between everyday and a savings place, in the place's currency. For dollars it also asks what they cost. */
export function MoveForm({ onBack, onDone }: FormProps) {
  const { usdToIqd } = useSettings()
  const today = useToday()
  const { busy, run } = useGuardedSave(onDone)
  const places = useLiveQuery(() => listRecords('savings'), [])?.filter((p) => !p.archived)
  const [direction, setDirection] = useState<MoveType>('to_savings')
  const [placeId, setPlaceId] = useState('')
  const [text, setText] = useState('')
  const [note, setNote] = useState('')
  const place = places?.find((p) => p.id === placeId) ?? places?.[0]
  const currency = place?.currency ?? 'IQD'
  const amount = parseAmount(text, currency)
  const exchange = useExchange(text, usdToIqd)
  const inDollars = currency === 'USD'
  const ready = amount !== null && amount > 0 && (!inDollars || exchange.ready)

  function choose(id: string) {
    const next = places?.find((p) => p.id === id)?.currency ?? currency
    setPlaceId(id)
    if (next === currency) return // between two dollar places, what he paid stays
    setText(inCurrency(text, next))
    exchange.reset()
  }

  const add = () => run(async () => {
    if (!place || !ready) throw new Error('Check the amount')
    const saved = await recordMove({ type: direction, place, amount, note, usdToIqd, date: today, ...(inDollars && exchange.input) })
    showToast(savedRecordWithUndo('moves', saved.id, `${direction === 'to_savings' ? 'To' : 'From'} ${place.name} · ${formatAmount(amount, place.currency)}`))
    setText('')
    exchange.reset()
    setNote('')
  })

  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void add() }}>
      <Heading title="Move" onBack={onBack} />
      {places && !place && <Link to="/savings" className={`${secondaryButton} w-full`}>Add a savings place first</Link>}
      {place && places && (
        <>
          <Segments label="Direction" name="quick-direction" options={DIRECTIONS} value={direction} onChange={setDirection} />
          <Field label="Savings place">
            <select className={selectClass} value={place.id} onChange={(e) => choose(e.target.value)}>
              {places.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.currency})</option>)}
            </select>
          </Field>
          <AmountInput label="Amount" value={text} currency={currency} onChange={setText} />
          {inDollars && <ExchangeFields exchange={exchange} direction={direction} />}
          <Field label="Note">
            <input className={inputClass} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
          {inDollars && <FarPrice exchange={exchange} />}
          <button type="submit" className={`${primaryButton} w-full`} disabled={busy || !ready}>Add</button>
        </>
      )}
    </form>
  )
}
