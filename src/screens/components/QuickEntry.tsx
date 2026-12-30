import { useLiveQuery } from 'dexie-react-hooks'
import { type Ref, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { db } from '../../db/db'
import { listRecords } from '../../db/records'
import { categoryHistory, deleteReceipt, itemsBetween, paymentsBetween, saveReceipt } from '../../db/repo'
import { addDays, localDate } from '../../domain/dates'
import { formatAmount, formatPlain } from '../../domain/money'
import { turnedRound } from '../../domain/refund'
import { type Category, type Currency, type DraftItem, type ParsedDraft, PAYMENT_METHOD_LABELS, type SavingsPlace } from '../../domain/types'
import { completeDraft, draftErrors, inThousands, isOddPrice, withPrices } from '../../domain/validate'
import { type CategoryList, withoutHidden } from '../../categories/list'
import { guessCategory } from '../../entry/categories'
import { shopsUsed } from '../../entry/nearShop'
import { asLoan, parseDebtText } from '../../entry/parseDebt'
import { readRefund } from '../../entry/refund'
import { shortPrices } from '../../entry/shortPrices'
import { type Bought, boughtBefore, suggest, type Suggestion } from '../../entry/suggest'
import { readKeepingNames } from '../../entry/usualNames'
import { useCategories } from '../../hooks/useCategories'
import { useIdle } from '../../hooks/useIdle'
import { useRested } from '../../hooks/useRested'
import { useSettings } from '../../hooks/useSettings'
import { useToday } from '../../hooks/useToday'
import { type LastPrice, lastPrices, priceChange, USUAL_DAYS, type UsualItem, usualItems } from '../../insights/habits'
import { whyItStays } from '../../money/counts'
import { RATE_MESSAGE } from '../../money/moves'
import { methodOf, placeFor, takePlace } from '../../money/paid-from'
import type { Settings } from '../../settings'
import { afterTap, stillOffered, tripsFor } from '../../trips/list'
import { CategoryPicker } from './CategoryPicker'
import { DayPicker } from './DayPicker'
import { DebtEntry } from './DebtEntry'
import { DidYouMean } from './DidYouMean'
import { type EntryDraft, entryDay, entryDraft, meantPrices, payFrom, pickCategory, pickDay, pickedCategory, putBack, savingEntry, sayTrips, takeSuggestion, tapUsual, typeEntry, useEntryDraft } from './entry-draft'
import { takeToReview } from './entry-review'
import { useGuardedSave } from './guarded-save'
import { fitText, useKeyboardRoom } from './keyboard-room'
import { MoveForm, ReceivedForm } from './MoneyEntry'
import { OddPrice } from './OddPrice'
import { PaidFromLine } from './PaidFrom'
import { RowAmount } from './RowAmount'
import { savedWithUndo } from './saved-toast'
import { showToast } from './toast-store'
import { TripChips } from './TripChips'
import { cardClass, primaryButton, secondaryButton } from './ui'

const unread = (part: string) => `Couldn't read: ${part}`

/** Things bought often, for shortcuts. */
async function usualPurchases(today: string): Promise<UsualItem[]> {
  const since = addDays(today, -USUAL_DAYS)
  const [items, payments] = await Promise.all([itemsBetween(since, today), paymentsBetween(since, today)])
  // Between two things bought equally often, on the same receipt, the order of their ids decides.
  items.sort((a, b) => (a.id < b.id ? -1 : 1))
  return usualItems(items, today, 6, payments)
}

/** What reading the text needs from everything ever bought: the category and the last price of each item, the shops, what to suggest, his savings places, and his trips. */
async function memory() {
  const [history, items, receipts, places, trips] = await Promise.all([categoryHistory(), db.items.toArray(), db.receipts.toArray(), listRecords('savings'), listRecords('trips')])
  // A regular payment's "store" is its own name ("Internet"), not a place.
  const stores = [...new Set(receipts.filter((r) => !r.deleted && !r.recurring_id).map((r) => r.store.trim()).filter(Boolean))]
  return { history, last: lastPrices(items), stores, shops: shopsUsed(receipts), bought: boughtBefore(items, receipts), places: places.filter((p) => !p.archived), trips: stillOffered(trips, receipts, localDate()) }
}
type Memory = Awaited<ReturnType<typeof memory>>
const NOTHING_BOUGHT: Bought = { items: [], places: [] }
const NO_MEMORY: Memory = { history: new Map(), last: new Map(), stores: [], shops: [], bought: NOTHING_BOUGHT, places: [], trips: [] }
/** When it can't be read, purchases can still be added, with the category their words suggest. */
// oxlint-disable-next-line react/only-export-components -- Buy again reads its text as the box does
export const recall = () => memory().catch(() => NO_MEMORY)

/** A price typed in thousands: as he typed it, in thousands, and whether it stays as typed. */
interface SmallPrice { typed: number; thousands: number; kept: boolean }

/** What the text says as spending, and whether it can be added like that. */
// oxlint-disable-next-line react/only-export-components
export function readEntry(draft: EntryDraft, { history, last, stores, places, trips }: Memory, settings: Settings, today: string, categories: CategoryList) {
  const said = takePlace(draft.text, places)
  const read = (text: string) => readKeepingNames(text, {
    today, categoryFor: (name) => pickedCategory(draft, name) ?? guessCategory(name, history), places: stores, bought: (name) => last.has(name.toLowerCase()),
  }, draft.tapped)
  const asSpent = read(said.text)
  const refunded = asSpent.isDebt ? null : readRefund(said.text, read) // "I returned Ali 20,000" is a debt paid back
  const entry = refunded ?? asSpent
  const place = paidFromPlace(draft, said.place ?? placeFor(entry.draft.payment_method ?? settings.defaultPayment, places), places)
  const payment_method = (place && methodOf(place)) ?? settings.defaultPayment
  const complete = (d: ParsedDraft) => completeDraft({ ...d, date: entryDay(draft, d.date) }, { today, currency: settings.defaultCurrency, payment_method })
  const asTyped = complete(entry.draft)
  const lastOf = (i: DraftItem) => last.get(i.item.trim().toLowerCase())
  const { short, stays } = shortPrices(said.text, entry.draft, asTyped, lastOf)
  const large = complete(inThousands(entry.draft, short))
  const smallPrices = asTyped.items.map((i, n): SmallPrice | null => {
    if (!short.has(n)) return null
    const typed = i.line_total!, meant = draft.prices.get(typed)
    return { typed, thousands: large.items[n].line_total!, kept: meant === undefined ? stays.has(n) : meant === typed }
  })
  const priced = complete(withPrices(inThousands(entry.draft, new Set([...short].filter((n) => !smallPrices[n]!.kept))), draft.prices))
  const completed = withoutHidden(refunded ? turnedRound(priced) : priced, categories)
  // Only cash has to be paid in notes. A price that was worked out, or is the same as the last time, isn't a slip.
  const odd = asTyped.payment_method !== 'cash' ? [] : asTyped.items.filter((i, n) => !short.has(n) && isOddPrice(i.line_total, asTyped.currency)
    && entry.draft.items[n].line_total !== null && !draft.prices.has(i.line_total!) && lastOf(i)?.unit_price !== i.unit_price)
  const currency: Currency = completed.currency ?? settings.defaultCurrency
  // A place that counts dollars needs the rate too, to know how many the dinars were.
  const needsRate = completed.items.length > 0 && place?.currency === 'USD' && currency !== 'USD' && !(settings.usdToIqd !== null && settings.usdToIqd > 0)
  const errors = [...draftErrors(completed, { usdRateSet: settings.usdToIqd !== null && settings.usdToIqd > 0 }), ...(needsRate ? [RATE_MESSAGE] : [])]
  const hasItems = completed.items.length > 0
  const canAdd = odd.length === 0 && entry.problems.length === 0 && hasItems && errors.length === 0
  return { entry, smallPrices, odd, completed, currency, errors, hasItems, canAdd, place, trips: tripsFor(completed.date!, trips, draft.trips), refund: refunded !== null }
}

export type EntryRead = ReturnType<typeof readEntry>

/** The place the money comes from: the one he picked, or else the one he said. Null is everyday money. */
function paidFromPlace({ paidFrom }: EntryDraft, said: SavingsPlace | null, places: SavingsPlace[]): SavingsPlace | null {
  if (paidFrom === null) return said
  return paidFrom === 'everyday' ? null : (places.find((p) => p.id === paidFrom) ?? said)
}

const pricesOf = (d: ParsedDraft) => d.items.map((i) => i.line_total).join()

interface EntryProps {
  /** After something was added, or when the box sends him to another screen. */
  onDone?: () => void
  autoFocus?: boolean
  /** Without the card, for a sheet. */
  plain?: boolean
}

/** What Home can ask of its entry box: to start on this day, with the cursor in it. */
export interface EntryBox { startOn: (day: string) => void }

/** The entry box: type what was bought, or go to Received, Lent or borrowed, or Move. */
export function QuickEntry({ ref, ...props }: EntryProps & { ref?: Ref<EntryBox> }) {
  const [mode, setMode] = useState<'spent' | 'received' | 'move'>('spent')
  const spent = useRef<EntryBox>(null)
  useImperativeHandle(ref, () => ({
    startOn(day) {
      // At once, also when Received or Move is open: an iPhone opens its keyboard only within the tap.
      flushSync(() => setMode('spent'))
      spent.current?.startOn(day)
    },
  }), [])
  const back = () => setMode('spent')
  return (
    <section aria-label="Quick entry" className={props.plain ? '' : `${cardClass} p-3`}>
      {mode === 'spent' && <SpentEntry ref={spent} {...props} onReceived={() => setMode('received')} onMove={() => setMode('move')} />}
      {mode === 'received' && <ReceivedForm onBack={back} onDone={props.onDone} />}
      {mode === 'move' && <MoveForm onBack={back} onDone={props.onDone} />}
    </section>
  )
}

function SpentEntry({ ref, onDone, autoFocus = false, plain = false, onReceived, onMove }: EntryProps & { ref: Ref<EntryBox>; onReceived: () => void; onMove: () => void }) {
  const settings = useSettings()
  const navigate = useNavigate()
  const reviewing = useLocation().pathname === '/review'
  const today = useToday()
  const draft = useEntryDraft()
  const categories = useCategories()
  const { busy, run } = useGuardedSave(onDone)
  const typed = draft.text.trim() !== ''
  const usual = useLiveQuery(() => usualPurchases(today), [today], [])
  // Reading everything waits until the balance and the rest of the screen are there, or until it is needed.
  const needed = useIdle() || typed
  const known = useLiveQuery(() => (needed ? recall() : undefined), [needed])
  const box = useRef<HTMLTextAreaElement>(null)
  useKeyboardRoom(box)
  const here = useRef(true)
  useEffect(() => {
    here.current = true
    return () => { here.current = false }
  }, [])

  function typeOn() {
    if (!box.current) return
    box.current.focus()
    box.current.setSelectionRange(box.current.value.length, box.current.value.length)
  }
  useEffect(() => { if (autoFocus) typeOn() }, [autoFocus])
  // One line that grows with the text.
  useLayoutEffect(() => {
    if (box.current) fitText(box.current)
  }, [draft.text])

  const rested = useRested(draft.text)
  const read = (draft: EntryDraft) => readEntry(draft, known ?? NO_MEMORY, settings, today, categories)
  const { entry, smallPrices, odd, completed, currency, errors, hasItems, canAdd, place, trips, refund } = read(draft)
  const places = known?.places ?? []
  useImperativeHandle(ref, () => ({ startOn(day) { pickDay(day, entry.draft.date, today); typeOn() } }))
  // "I lent Ali 20,000" isn't spending: it is said back as a debt, with its own Add.
  const asDebt = typed && entry.isDebt ? parseDebtText(draft.text, { today }) : null
  const debt = asDebt && { ...asDebt, date: entryDay(draft, asDebt.date) }
  const loan = typed && rested && !debt ? asLoan(draft.text, { today }) : null
  const suggested = typed && !debt ? suggest(draft.text, known?.bought ?? NOTHING_BOUGHT) : []
  const others = usual.filter((u) => !suggested.some((s) => s.tapped?.item === u.item))
  // The place and payment read from the text, so a wrong guess shows before Add. The day is on its own button.
  const readToo = [
    refund && 'Refund',
    entry.draft.store && `at ${entry.draft.store}`,
    // Not "Qi Card" beside "From QI Card".
    entry.draft.payment_method && !(place && methodOf(place) === entry.draft.payment_method) && PAYMENT_METHOD_LABELS[entry.draft.payment_method],
    entry.company && `${entry.company} (not saved)`,
  ].filter(Boolean).join(' · ')

  /** The text as it is now, read with all he bought before. A tap waits for that, so no category is saved that was guessed without it. */
  async function readKnowing() {
    const all = known ?? (await recall())
    const now = entryDraft()
    return { text: now.text, ...readEntry(now, all, settings, today, categories) }
  }

  const add = () => run(async () => {
    const shown = pricesOf(completed)
    const { text, completed: bought, currency, canAdd, place, trips } = await readKnowing()
    if (!text.trim()) return // while it waited, another tap was quicker
    // He went on typing while it waited, or knowing his places reads it differently, or his last price of 100 stays 100 after all.
    if (text !== draft.text || !canAdd || pricesOf(bought) !== shown) throw new Error('Not added yet. Check the text and tap Add again.')
    const rate = settings.usdToIqd
    if (currency === 'USD' && (rate === null || rate <= 0)) throw new Error(RATE_MESSAGE)
    const taken = entryDraft()
    const receipt = await savingEntry(() => saveReceipt(bought, { source: 'text', fx_rate: currency === 'USD' ? (rate ?? 1) : 1, paid_from: place?.id ?? 'everyday', trip: trips.trip }))
    if (!entryDraft().text) box.current?.blur() // the keyboard gives way to what was saved, unless he types on
    const count = bought.items.length
    showToast({ ...savedWithUndo(
      `${count === 1 ? bought.items[0].item : `${count} items`} · ${formatAmount(receipt.items_total, receipt.currency)}`,
      async () => { await deleteReceipt(receipt.id); putBack(taken) },
      plain ? 'Removed. The text is back under +' : undefined,
    ), note: await whyItStays({ after: { table: 'receipts', row: receipt } }) })
  })

  /** Hands the text over to Review, with what was read and the parts that couldn't be. Left without saving, Review gives it back. */
  async function edit() {
    const { text, entry, completed, place, trips } = await readKnowing()
    if (!here.current || !text.trim()) return // while it waited he left, or another tap was quicker
    navigate('/review', { state: { draft: { ...completed, warnings: entry.problems.map(unread) }, source: 'text', paid_from: place?.id ?? 'everyday', trip: trips.said ? trips.trip : undefined, entry: takeToReview() } })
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
          {completed.items.map((it, i) => <PreviewRow key={i} item={it} small={smallPrices[i]} rested={rested} category={known || pickedCategory(draft, it.item) ? it.category : null} currency={currency} last={known?.last.get(it.item.trim().toLowerCase())} />)}
        </ul>
      )}
      {/* A day chosen first shows before anything is typed, so that it isn't a surprise after. */}
      {!debt && (hasItems || draft.day) && (
        <div className="flex flex-wrap items-center justify-between gap-x-3">
          <DayPicker day={completed.date!} today={today} onPick={(day) => pickDay(day, entry.draft.date, today)} />
          {hasItems && places.length > 0 && <PaidFromLine places={places} value={place?.id ?? 'everyday'} onChange={payFrom} refund={refund} />}
          {hasItems && readToo && <p aria-label="Also read" className="pb-1 text-sm text-muted">{readToo}</p>}
        </div>
      )}
      {!debt && hasItems && <TripChips {...trips} onTap={(id) => sayTrips(afterTap(id, trips, draft.trips))} />}
      {!debt && rested && known && <DidYouMean text={draft.text} draft={entry.draft} shops={known.shops} />}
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
      {!debt && odd.length > 0 && rested && known && <OddPrice prices={odd.map((i) => i.line_total!)} onAnswer={meantPrices} />}
      {typed ? !debt && (
        // A tap here leaves the box in use: closing the keyboard first would move the button away from under the finger.
        <div className="entry-buttons flex gap-2 pt-1" onMouseDown={(e) => e.preventDefault()}>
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

interface PreviewRowProps { item: DraftItem; small: SmallPrice | null; rested: boolean; category: Category | null; currency: Currency; last?: LastPrice }

/** What was read for one item: its name, how much of it, the price, and its category to correct in place. */
function PreviewRow({ item: it, small, rested, category, currency, last }: PreviewRowProps) {
  const amount = !(it.quantity === 1 && it.unit === 'pc')
  // A small price that stays has nothing to compare. One in thousands waits for a pause: "taxi 5000" is 5,000 and 50,000 on its way.
  const pct = it.unit_price === null || (small && (small.kept || !rested)) ? null
    : priceChange({ unit_price: it.unit_price, unit: it.unit, currency }, last)
  return (
    <li className="flex min-h-12 items-center gap-2.5">
      {/* The line below the name runs on under the price: on a narrow phone it needs the room. */}
      <span className="relative grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] content-center gap-x-2.5 self-stretch">
        <span className="truncate font-medium">{it.item}</span>
        {(amount || small || pct !== null) && (
          <span className="col-span-2 row-start-2 flex items-center gap-1.5 text-[13px] leading-tight text-muted">
            {amount && <span className="truncate">{`${it.quantity} ${it.unit} `}</span>}
            {small && <OtherSize item={it.item} small={small} />}
            {pct !== null && <PriceHint pct={pct} />}
          </span>
        )}
        <RowAmount value={it.line_total!} currency={currency} className="col-start-2 row-start-1 font-medium" />
      </span>
      {' '}
      <CategoryPicker item={it.item} category={category} onPick={(c) => pickCategory(it.item, c)} />
    </li>
  )
}

/** The way back from 7,000 to the 7 he typed, and from there to 7,000 again. It is there from the first digit: coming later, it would move Add. */
function OtherSize({ item, small: { typed, thousands, kept } }: { item: string; small: SmallPrice }) {
  const words = kept ? `Make it ${formatPlain(thousands, 'IQD')}` : `Keep ${formatPlain(typed, 'IQD')}`
  return (
    // Not blurred by the eye: it only repeats what is typed above. The line is thin, so the name above it can be tapped as well.
    <button type="button" aria-label={`${words} IQD for ${item}`} onClick={() => meantPrices([[typed, kept ? thousands : typed]])}
      className="shrink-0 whitespace-nowrap tabular-nums underline underline-offset-2 after:absolute after:inset-y-0 after:left-0 after:right-1/3 active:text-text">
      {words}<span className="max-[359px]:hidden"> IQD</span>
    </button>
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
