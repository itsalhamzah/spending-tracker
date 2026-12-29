import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { db } from '../../db/db'
import { categoryHistory, deleteReceipt, saveReceipt } from '../../db/repo'
import { dayLabel } from '../../domain/dates'
import { formatAmount } from '../../domain/money'
import { type Category, type Currency, type DraftItem, PAYMENT_METHOD_LABELS } from '../../domain/types'
import { completeDraft, draftErrors, inThousands, tooSmall } from '../../domain/validate'
import { guessCategory } from '../../entry/categories'
import { asLoan, parseDebtText } from '../../entry/parseDebt'
import { parseEntryText } from '../../entry/parseText'
import { useSettings } from '../../hooks/useSettings'
import { useToday } from '../../hooks/useToday'
import { type LastPrice, lastPrices, priceChange, usualItems } from '../../insights/habits'
import { RATE_MESSAGE } from '../../money/moves'
import { CategoryPicker } from './CategoryPicker'
import { DebtEntry } from './DebtEntry'
import { clearEntry, pickCategory, pickedCategory, readSmallAs, typeEntry, useEntryDraft } from './entry-draft'
import { useGuardedSave } from './guarded-save'
import { MoveForm, ReceivedForm } from './MoneyEntry'
import { RowAmount } from './RowAmount'
import { savedWithUndo } from './saved-toast'
import { SmallPrice } from './SmallPrice'
import { showToast } from './toast-store'
import { cardClass, primaryButton, secondaryButton } from './ui'

const EMPTY_HISTORY = new Map<string, Category>()
const REST_MS = 500
const unread = (part: string) => `Couldn't read: ${part}`

/** Whether the typing has paused, so questions and complaints don't flash between the digits of "taxi 5000". */
function useRested(text: string): boolean {
  const [rested, setRested] = useState(text)
  useEffect(() => {
    const t = setTimeout(() => setRested(text), REST_MS)
    return () => clearTimeout(t)
  }, [text])
  return rested === text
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

interface EntryProps {
  /** After something was added, or when the box sends him to another screen. */
  onDone?: () => void
  autoFocus?: boolean
  /** Without the card, for a sheet. */
  plain?: boolean
}

/** The entry box: type what was bought, or go to Received, Lent or borrowed, or Move. */
export function QuickEntry(props: EntryProps) {
  const [mode, setMode] = useState<'spent' | 'received' | 'move'>('spent')
  const back = () => setMode('spent')
  return (
    <section aria-label="Quick entry" className={props.plain ? '' : `${cardClass} p-3`}>
      {mode === 'spent' && <SpentEntry {...props} onReceived={() => setMode('received')} onMove={() => setMode('move')} />}
      {mode === 'received' && <ReceivedForm onBack={back} onDone={props.onDone} />}
      {mode === 'move' && <MoveForm onBack={back} onDone={props.onDone} />}
    </section>
  )
}

function SpentEntry({ onDone, autoFocus = false, plain = false, onReceived, onMove }: EntryProps & { onReceived: () => void; onMove: () => void }) {
  const settings = useSettings()
  const navigate = useNavigate()
  const reviewing = useLocation().pathname === '/review'
  const today = useToday()
  const draft = useEntryDraft()
  const { busy, run } = useGuardedSave(onDone)
  const history = useLiveQuery(() => categoryHistory(), [], EMPTY_HISTORY)
  const remembered = useLiveQuery(() => memory(today), [today], NO_MEMORY)
  const box = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    if (!autoFocus || !box.current) return
    box.current.focus()
    box.current.setSelectionRange(box.current.value.length, box.current.value.length)
  }, [autoFocus])
  // One line that grows with the text.
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    el.style.height = 'auto'
    if (el.scrollHeight) el.style.height = `${el.scrollHeight + 2}px` // its borders aren't in scrollHeight
  }, [draft.text])

  const typed = draft.text.trim() !== ''
  const rested = useRested(draft.text)
  // "I lent Ali 20,000" isn't spending: it is said back as a debt, with its own Add.
  const debt = typed ? parseDebtText(draft.text, { today }) : null
  const loan = typed && rested && !debt ? asLoan(draft.text, { today }) : null
  const usdRateSet = settings.usdToIqd !== null && settings.usdToIqd > 0
  const entry = parseEntryText(draft.text, {
    today, categoryFor: (name) => pickedCategory(draft, name) ?? guessCategory(name, history), places: remembered.stores,
  })
  const asTyped = completeDraft(entry.draft, { today, currency: settings.defaultCurrency, payment_method: settings.defaultPayment })
  const small = asTyped.items.filter((i) => tooSmall(i.line_total, asTyped.currency))
  const asking = small.length > 0 && draft.small === null
  const completed = draft.small === 'thousands' ? inThousands(asTyped) : asTyped
  const currency: Currency = completed.currency ?? settings.defaultCurrency
  const errors = draftErrors(completed, { usdRateSet })
  const hasItems = completed.items.length > 0
  const canAdd = !asking && entry.problems.length === 0 && hasItems && errors.length === 0
  // The place, day and payment read from the text, so a wrong guess shows before Add.
  const readToo = [
    entry.draft.store && `at ${entry.draft.store}`,
    entry.draft.date && dayLabel(entry.draft.date, today),
    entry.draft.payment_method && PAYMENT_METHOD_LABELS[entry.draft.payment_method],
  ].filter(Boolean).join(' · ')

  const add = () => run(async () => {
    const rate = settings.usdToIqd
    if (currency === 'USD' && (rate === null || rate <= 0)) throw new Error(RATE_MESSAGE)
    const receipt = await saveReceipt(completed, { source: 'text', fx_rate: currency === 'USD' ? (rate ?? 1) : 1, paid_from: 'everyday' })
    clearEntry()
    const count = completed.items.length
    showToast(savedWithUndo(
      `${count === 1 ? completed.items[0].item : `${count} items`} · ${formatAmount(receipt.items_total, receipt.currency)}`,
      () => deleteReceipt(receipt.id),
    ))
  })

  /** Hands what was read over to Review, naming the parts it couldn't read. With nothing read, the text stays here. */
  function edit() {
    if (hasItems) {
      navigate('/review', { state: { draft: { ...completed, warnings: entry.problems.map(unread) }, source: 'text' } })
      clearEntry()
    } else navigate('/review')
    onDone?.()
  }

  function addUsual(text: string) {
    typeEntry(typed ? `${draft.text.trim().replace(/,$/, '')}, ${text}` : text)
    box.current?.focus()
  }

  return (
    <div className="space-y-2">
      <textarea ref={box} rows={1} aria-label="What did you buy?" enterKeyHint="done" placeholder="Taxi 5,000, or a whole sentence" value={draft.text} onChange={(e) => typeEntry(e.target.value)}
        className="block w-full resize-none overflow-hidden rounded-xl border border-field bg-bg px-3.5 py-3 text-base text-text outline-none placeholder:text-muted focus:border-accent focus-visible:outline-none" />
      {debt && <div className="pt-1"><DebtEntry draft={debt} rested={rested} onSaved={() => { clearEntry(); onDone?.() }} /></div>}
      {!debt && remembered.usual.length > 0 && (
        <div role="group" aria-label="Usual purchases" className={`-my-0.5 flex gap-1.5 overflow-x-auto [scrollbar-width:none] ${plain ? '-mx-4 px-4' : '-mx-3 px-3'}`}>
          {remembered.usual.map((u) => (
            <button key={u.text} type="button" title={u.text} className="group flex min-h-11 shrink-0 items-center" onClick={() => addUsual(u.text)}>
              <span className="rounded-full bg-line px-3 py-1.5 text-sm group-active:opacity-70">{`+ ${u.item}`}</span>
            </button>
          ))}
        </div>
      )}
      {!debt && hasItems && (
        <ul aria-label="Preview">
          {completed.items.map((it, i) => <PreviewRow key={i} item={it} currency={currency} last={remembered.last} />)}
        </ul>
      )}
      {!debt && hasItems && readToo && <p aria-label="Also read" className="pb-1 text-sm text-muted">{readToo}</p>}
      {!debt && rested && entry.problems.length > 0 && (
        <ul className="space-y-1 py-1 text-sm text-warn">
          {entry.problems.map((p, i) => <li key={i}>{unread(p)}</li>)}
        </ul>
      )}
      {loan && (
        <button type="button" className="min-h-11 text-left text-sm text-muted active:text-text" onClick={() => typeEntry(loan)}>
          {/\bgave me\b/i.test(draft.text) ? 'Did you borrow it? ' : 'Did you lend it? '}<span className="text-text underline underline-offset-2">Make it a debt</span>
        </button>
      )}
      {!debt && typed && errors.includes(RATE_MESSAGE) && <p role="alert" className="py-1 text-sm text-warn">{RATE_MESSAGE}</p>}
      {!debt && asking && rested && <SmallPrice items={small} onAnswer={readSmallAs} />}
      {typed ? !debt && (
        <div className="flex gap-2 pt-1">
          {/* Not over a receipt that is being edited: opening another there would drop it. */}
          {!reviewing && <button type="button" aria-label="Edit before saving" className={`${secondaryButton} flex-1`} onClick={edit}>Edit</button>}
          <button type="button" className={`${primaryButton} flex-[2]`} disabled={!canAdd || busy} onClick={() => void add()}>Add</button>
        </div>
      ) : (
        <div className="-mx-1 -mb-1.5 flex justify-between">
          <button type="button" className={quietButton} onClick={onReceived}>Received</button>
          <Link to="/debts?add=1" className={quietButton} onClick={onDone}>Lent or borrowed</Link>
          <button type="button" className={quietButton} onClick={onMove}>Move</button>
        </div>
      )}
    </div>
  )
}

const quietButton = 'flex min-h-11 items-center rounded-xl px-2 text-sm font-medium text-muted active:bg-line'

/** What was read for one item: its name, how much of it, the price, and its category to correct in place. */
function PreviewRow({ item: it, currency, last }: { item: DraftItem; currency: Currency; last: Map<string, LastPrice> }) {
  const amount = !(it.quantity === 1 && it.unit === 'pc')
  // A price that is probably missing its zeros has nothing to compare yet.
  const pct = it.unit_price === null || tooSmall(it.line_total, currency) ? null
    : priceChange({ unit_price: it.unit_price, unit: it.unit, currency }, last.get(it.item.trim().toLowerCase()))
  return (
    <li className="flex min-h-12 items-center gap-2.5">
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{it.item}</span>
        {(amount || pct !== null) && (
          <span className="flex items-center gap-1.5 text-[13px] leading-tight text-muted">
            {amount && `${it.quantity} ${it.unit} `}
            {pct !== null && <PriceHint pct={pct} />}
          </span>
        )}
      </span>
      <RowAmount value={it.line_total!} currency={currency} className="font-medium" />
      {' '}
      <CategoryPicker item={it.item} category={it.category} onPick={(c) => pickCategory(it.item, c)} />
    </li>
  )
}

/** "▲20%" or "▼10%" against the last price paid, coloured: dearer in orange, cheaper in green. */
function PriceHint({ pct }: { pct: number }) {
  const up = pct > 0
  return (
    <span aria-label={`${Math.abs(pct)}% ${up ? 'more' : 'less'} than last time`}
      className={`rounded px-1 text-xs font-medium ${up ? 'bg-warn/15 text-warn' : 'bg-good/15 text-good'}`}>
      {up ? '▲' : '▼'}{Math.abs(pct)}%
    </span>
  )
}
