import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { db } from '../../db/db'
import { listRecords } from '../../db/records'
import { categoryHistory, deleteReceipt, itemsBetween, paymentsBetween, saveReceipt } from '../../db/repo'
import { addDays, dayLabel } from '../../domain/dates'
import { formatAmount } from '../../domain/money'
import { turnedRound } from '../../domain/refund'
import { type Category, type Currency, type DraftItem, PAYMENT_METHOD_LABELS, type SavingsPlace } from '../../domain/types'
import { completeDraft, draftErrors, inThousands, isOddPrice, tooSmall, withPrices } from '../../domain/validate'
import { guessCategory } from '../../entry/categories'
import { asLoan, parseDebtText } from '../../entry/parseDebt'
import { readRefund } from '../../entry/refund'
import { type Bought, boughtBefore, suggest, type Suggestion } from '../../entry/suggest'
import { readKeepingNames } from '../../entry/usualNames'
import { useIdle } from '../../hooks/useIdle'
import { useSettings } from '../../hooks/useSettings'
import { useToday } from '../../hooks/useToday'
import { type LastPrice, lastPrices, priceChange, USUAL_DAYS, type UsualItem, usualItems } from '../../insights/habits'
import { RATE_MESSAGE } from '../../money/moves'
import { methodOf, placeFor, takePlace } from '../../money/paid-from'
import type { Settings } from '../../settings'
import { CategoryPicker } from './CategoryPicker'
import { DebtEntry } from './DebtEntry'
import { clearEntry, type EntryDraft, entryDraft, meantPrices, payFrom, pickCategory, pickedCategory, readSmallAs, savingEntry, takeSuggestion, tapUsual, typeEntry, useEntryDraft } from './entry-draft'
import { useGuardedSave } from './guarded-save'
import { MoveForm, ReceivedForm } from './MoneyEntry'
import { OddPrice } from './OddPrice'
import { PaidFromLine } from './PaidFrom'
import { RowAmount } from './RowAmount'
import { savedWithUndo } from './saved-toast'
import { SmallPrice } from './SmallPrice'
import { showToast } from './toast-store'
import { cardClass, primaryButton, secondaryButton } from './ui'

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

/** Things bought often, for shortcuts. */
async function usualPurchases(today: string): Promise<UsualItem[]> {
  const since = addDays(today, -USUAL_DAYS)
  const [items, payments] = await Promise.all([itemsBetween(since, today), paymentsBetween(since, today)])
  // Between two things bought equally often, on the same receipt, the order of their ids decides.
  items.sort((a, b) => (a.id < b.id ? -1 : 1))
  return usualItems(items, today, 6, payments)
}

/** What reading the text needs from everything ever bought: the category and the last price of each item, the shops, what to suggest, and his savings places. */
async function memory() {
  const [history, items, receipts, places] = await Promise.all([categoryHistory(), db.items.toArray(), db.receipts.toArray(), listRecords('savings')])
  // A regular payment's "store" is its own name ("Internet"), not a place.
  const stores = [...new Set(receipts.filter((r) => !r.deleted && !r.recurring_id).map((r) => r.store.trim()).filter(Boolean))]
  return { history, last: lastPrices(items), stores, bought: boughtBefore(items, receipts), places: places.filter((p) => !p.archived) }
}
type Memory = Awaited<ReturnType<typeof memory>>
const NOTHING_BOUGHT: Bought = { items: [], places: [] }
const NO_MEMORY: Memory = { history: new Map(), last: new Map(), stores: [], bought: NOTHING_BOUGHT, places: [] }
/** When it can't be read, purchases can still be added, with the category their words suggest. */
const recall = () => memory().catch(() => NO_MEMORY)

/** What the text says as spending, and whether it can be added like that. */
function readEntry(draft: EntryDraft, { history, last, stores, places }: Memory, settings: Settings, today: string) {
  const said = takePlace(draft.text, places)
  const read = (text: string) => readKeepingNames(text, {
    today, categoryFor: (name) => pickedCategory(draft, name) ?? guessCategory(name, history), places: stores,
  }, draft.tapped)
  const asSpent = read(said.text)
  const refunded = asSpent.isDebt ? null : readRefund(said.text, read) // "I returned Ali 20,000" is a debt paid back
  const entry = refunded ?? asSpent
  const place = paidFromPlace(draft, said.place ?? placeFor(entry.draft.payment_method ?? settings.defaultPayment, places), places)
  const payment_method = (place && methodOf(place)) ?? settings.defaultPayment
  const asTyped = completeDraft(entry.draft, { today, currency: settings.defaultCurrency, payment_method })
  const small = asTyped.items.filter((i) => tooSmall(i.line_total, asTyped.currency))
  const asking = small.length > 0 && draft.small === null
  const sized = draft.small === 'thousands' ? inThousands(asTyped) : asTyped
  // Only cash has to be paid in notes. A price that was worked out, or is the same as the last time, isn't a slip.
  const odd = asking || sized.payment_method !== 'cash' ? [] : sized.items.filter((i, n) => isOddPrice(i.line_total, sized.currency)
    && entry.draft.items[n].line_total !== null && !draft.prices.has(i.line_total!) && last.get(i.item.trim().toLowerCase())?.unit_price !== i.unit_price)
  const priced = withPrices(sized, draft.prices)
  const completed = refunded ? turnedRound(priced) : priced
  const currency: Currency = completed.currency ?? settings.defaultCurrency
  // A place that counts dollars needs the rate too, to know how many the dinars were.
  const needsRate = completed.items.length > 0 && place?.currency === 'USD' && currency !== 'USD' && !(settings.usdToIqd !== null && settings.usdToIqd > 0)
  const errors = [...draftErrors(completed, { usdRateSet: settings.usdToIqd !== null && settings.usdToIqd > 0 }), ...(needsRate ? [RATE_MESSAGE] : [])]
  const hasItems = completed.items.length > 0
  const canAdd = !asking && odd.length === 0 && entry.problems.length === 0 && hasItems && errors.length === 0
  return { entry, small, asking, odd, completed, currency, errors, hasItems, canAdd, place, refund: refunded !== null }
}

/** The place the money comes from: the one he picked, or else the one he said. Null is everyday money. */
function paidFromPlace({ paidFrom }: EntryDraft, said: SavingsPlace | null, places: SavingsPlace[]): SavingsPlace | null {
  if (paidFrom === null) return said
  return paidFrom === 'everyday' ? null : (places.find((p) => p.id === paidFrom) ?? said)
}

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
  const typed = draft.text.trim() !== ''
  const usual = useLiveQuery(() => usualPurchases(today), [today], [])
  // Reading everything waits until the balance and the rest of the screen are there, or until it is needed.
  const needed = useIdle() || typed
  const known = useLiveQuery(() => (needed ? recall() : undefined), [needed])
  const box = useRef<HTMLTextAreaElement>(null)
  const here = useRef(true)
  useEffect(() => {
    here.current = true
    return () => { here.current = false }
  }, [])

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

  const rested = useRested(draft.text)
  const read = (draft: EntryDraft) => readEntry(draft, known ?? NO_MEMORY, settings, today)
  const { entry, small, asking, odd, completed, currency, errors, hasItems, canAdd, place, refund } = read(draft)
  const places = known?.places ?? []
  // "I lent Ali 20,000" isn't spending: it is said back as a debt, with its own Add.
  const debt = typed && entry.isDebt ? parseDebtText(draft.text, { today }) : null
  const loan = typed && rested && !debt ? asLoan(draft.text, { today }) : null
  const suggested = typed && !debt ? suggest(draft.text, known?.bought ?? NOTHING_BOUGHT) : []
  const others = usual.filter((u) => !suggested.some((s) => s.tapped?.item === u.item))
  // The place, day and payment read from the text, so a wrong guess shows before Add.
  const readToo = [
    refund && 'Refund',
    entry.draft.store && `at ${entry.draft.store}`,
    entry.draft.date && dayLabel(entry.draft.date, today),
    // Not "Qi Card" beside "From QI Card".
    entry.draft.payment_method && !(place && methodOf(place) === entry.draft.payment_method) && PAYMENT_METHOD_LABELS[entry.draft.payment_method],
  ].filter(Boolean).join(' · ')

  /** The text as it is now, read with all he bought before. A tap waits for that, so no category is saved that was guessed without it. */
  async function readKnowing() {
    const all = known ?? (await recall())
    const now = entryDraft()
    return { text: now.text, ...readEntry(now, all, settings, today) }
  }

  const add = () => run(async () => {
    const { text, completed, currency, canAdd, place } = await readKnowing()
    if (!text.trim()) return // while it waited, another tap was quicker
    // He went on typing while it waited, or knowing his places reads it differently.
    if (text !== draft.text || !canAdd) throw new Error('Not added yet. Check the text and tap Add again.')
    const rate = settings.usdToIqd
    if (currency === 'USD' && (rate === null || rate <= 0)) throw new Error(RATE_MESSAGE)
    const receipt = await savingEntry(() => saveReceipt(completed, { source: 'text', fx_rate: currency === 'USD' ? (rate ?? 1) : 1, paid_from: place?.id ?? 'everyday' }))
    const count = completed.items.length
    showToast(savedWithUndo(
      `${count === 1 ? completed.items[0].item : `${count} items`} · ${formatAmount(receipt.items_total, receipt.currency)}`,
      () => deleteReceipt(receipt.id),
    ))
  })

  /** Hands what was read over to Review, naming the parts it couldn't read. With nothing read, the text stays here. */
  async function edit() {
    const { text, entry, completed, hasItems, place } = await readKnowing()
    if (!here.current || !text.trim()) return // while it waited he left, or another tap was quicker
    if (hasItems) {
      navigate('/review', { state: { draft: { ...completed, warnings: entry.problems.map(unread) }, source: 'text', paid_from: place?.id ?? 'everyday' } })
      clearEntry()
    } else navigate('/review')
    onDone?.()
  }

  function addUsual(usual: UsualItem) {
    tapUsual(usual, (draft) => read(draft).entry.problems.length)
    box.current?.focus()
  }

  function take({ text, tapped }: Suggestion) {
    takeSuggestion(text, tapped)
    box.current?.focus()
  }

  return (
    <div className="space-y-2">
      <textarea ref={box} rows={1} aria-label="What did you buy?" enterKeyHint="done" placeholder="Taxi 5,000, or a whole sentence" value={draft.text} onChange={(e) => typeEntry(e.target.value)}
        className="block w-full resize-none overflow-hidden rounded-xl border border-field bg-bg px-3.5 py-3 text-base text-text outline-none placeholder:text-muted focus:border-accent focus-visible:outline-none" />
      {debt && <div className="pt-1"><DebtEntry draft={debt} rested={rested} onSaved={() => onDone?.()} /></div>}
      {!debt && suggested.length + usual.length > 0 && (
        // A new row for other suggestions, so that it starts at the first of them again.
        <div key={suggested[0]?.name} className={`-my-0.5 flex gap-1.5 overflow-x-auto [scrollbar-width:none] ${plain ? '-mx-4 px-4' : '-mx-3 px-3'}`}>
          {suggested.length > 0 && (
            <div role="group" aria-label="Suggestions" className="flex shrink-0 gap-1.5">
              {suggested.map((s) => (
                <button key={s.text} type="button" className={chipButton} onClick={() => take(s)}>
                  <span className={`${chip} ring-1 ring-inset ring-field`}>{s.amount && `${s.amount} `}{s.name}{s.price !== null && <>{' '}<RowAmount value={s.price} currency={s.currency} className="text-muted" /></>}</span>
                </button>
              ))}
            </div>
          )}
          {others.length > 0 && (
            <div role="group" aria-label="Usual purchases" className="flex shrink-0 gap-1.5">
              {others.map((u) => (
                <button key={u.text} type="button" title={u.text} className={chipButton} onClick={() => addUsual(u)}>
                  <span className={chip}>{`+ ${u.item}`}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {!debt && hasItems && (
        <ul aria-label="Preview">
          {completed.items.map((it, i) => <PreviewRow key={i} item={it} category={known || pickedCategory(draft, it.item) ? it.category : null} currency={currency} last={known?.last.get(it.item.trim().toLowerCase())} />)}
        </ul>
      )}
      {!debt && hasItems && (readToo || places.length > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-x-3">
          {places.length > 0 && <PaidFromLine places={places} value={place?.id ?? 'everyday'} onChange={payFrom} refund={refund} />}
          {readToo && <p aria-label="Also read" className="pb-1 text-sm text-muted">{readToo}</p>}
        </div>
      )}
      {!debt && rested && entry.problems.length > 0 && (
        <ul aria-label="Not read" className="space-y-1 py-1 text-sm text-warn">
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
      {!debt && odd.length > 0 && rested && known && <OddPrice prices={odd.map((i) => i.line_total!)} onAnswer={meantPrices} />}
      {typed ? !debt && (
        <div className="flex gap-2 pt-1">
          {/* Not over a receipt that is being edited: opening another there would drop it. */}
          {!reviewing && <button type="button" aria-label="Edit before saving" className={`${secondaryButton} flex-1`} onClick={() => void edit()}>Edit</button>}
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

const chipButton = 'group flex min-h-11 shrink-0 items-center'
const chip = 'whitespace-nowrap rounded-full bg-line px-3 py-1.5 text-sm group-active:opacity-70'
const quietButton = 'flex min-h-11 items-center rounded-xl px-2 text-sm font-medium text-muted active:bg-line'

/** What was read for one item: its name, how much of it, the price, and its category to correct in place. */
function PreviewRow({ item: it, category, currency, last }: { item: DraftItem; category: Category | null; currency: Currency; last?: LastPrice }) {
  const amount = !(it.quantity === 1 && it.unit === 'pc')
  // A price that is probably missing its zeros has nothing to compare yet.
  const pct = it.unit_price === null || tooSmall(it.line_total, currency) ? null
    : priceChange({ unit_price: it.unit_price, unit: it.unit, currency }, last)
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
      <CategoryPicker item={it.item} category={category} onPick={(c) => pickCategory(it.item, c)} />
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
