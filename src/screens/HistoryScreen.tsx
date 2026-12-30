import { useLiveQuery } from 'dexie-react-hooks'
import { Search, X } from 'lucide-react'
import { Fragment, memo, type ReactNode, startTransition, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { db } from '../db/db'
import { listReceipts } from '../db/repo'
import { listRecords } from '../db/records'
import { dayLabel, monthLabel } from '../domain/dates'
import { amountSearch, fold, type Priced } from '../domain/search'
import type { Category, SavingsPlace } from '../domain/types'
import { shopKey } from '../insights/shops'
import { debtTitle, movedWords, plain } from '../money/debt-words'
import { DebtRow } from './components/DebtRows'
import { type Entry, incomeTitle, moveDetails, moveTitle, receiptTitle, type Stats } from './components/history-entry'
import { IncomeRow, MoveRow, ReceiptRow } from './components/HistoryRows'
import { type ReceiptLink, useReceiptLink } from './components/receipt-link'
import { RecordSheet, type Target } from './components/RecordSheet'
import { Screen } from './components/Screen'
import { showToast } from './components/toast-store'
import { cardClass, inputClass, secondaryButton } from './components/ui'
import { formatAmount } from '../domain/money'
import { useCategories } from '../hooks/useCategories'
import { useToday } from '../hooks/useToday'

const NO_ITEMS: Stats = { count: 0, iqd: 0, names: [], byCategory: new Map() }

/** The filter each kind of entry has: `param` is ?kind= in the address, `label` its chip. Chips keep this order. */
const KINDS: Record<Entry['kind'], { param: string; label: string }> = {
  receipt: { param: 'spent', label: 'Spent' },
  income: { param: 'received', label: 'Received' },
  move: { param: 'moves', label: 'Moves' },
  debt: { param: 'debts', label: 'Debts' },
}

/** What the rows need besides their own record. */
interface Lookup {
  stats: Map<string, Stats>
  places: Map<string, string> // names of the savings places, by id
  allPlaces: SavingsPlace[]
  trips: Map<string, string> // their names, by id
}
const statsOf = (id: string, { stats }: Lookup) => stats.get(id) ?? NO_ITEMS
/** The name of a trip; one that the list doesn't have, after an edit in the Sheet, goes by its id. */
const tripName = (id: string | undefined, { trips }: Lookup) => id && (trips.get(id) ?? id)
function placeOf(m: { type: string; savings_id: string | null }, { places }: Lookup): string {
  if (m.type === 'update' && m.savings_id === null) return 'Everyday'
  return (m.savings_id && places.get(m.savings_id)) || 'Savings'
}

/** The words and the amount that search looks at: what the row shows, and everything on the receipt. */
function wordsOf(e: Entry, lookup: Lookup): { words: string[]; price: Priced } {
  switch (e.kind) {
    case 'receipt': {
      const stats = statsOf(e.id, lookup)
      const { items_total: amount, currency, note } = e.receipt
      return { words: [receiptTitle(e.receipt, stats), ...stats.names, note, lookup.places.get(e.receipt.paid_from) ?? '', tripName(e.receipt.trip, lookup) ?? ''], price: { amount, currency, amount_iqd: stats.iqd } }
    }
    case 'income': return { words: [incomeTitle(e.income), e.income.kind ?? ''], price: e.income }
    case 'move': {
      const place = placeOf(e.move, lookup)
      return { words: [moveTitle(e.move, place), ...moveDetails(e.move, place)], price: e.move }
    }
    case 'debt': return { words: [plain(debtTitle(e.debt)), plain(movedWords(e.debt, lookup.allPlaces)), e.debt.note], price: e.debt }
  }
}

type Searched = { folded: string[]; price: Priced }
const searched = new WeakMap<Entry, Searched>()
/** The same ready to compare, worked out on the first search: the next letter asks for all of it again. */
function searchedOf(e: Entry, lookup: Lookup): Searched {
  let found = searched.get(e)
  if (!found) {
    const { words, price } = wordsOf(e, lookup)
    searched.set(e, (found = { folded: words.map(fold), price }))
  }
  return found
}

function EntryRow({ entry: e, lookup, link, onOpen }: { entry: Entry; lookup: Lookup; link: ReceiptLink; onOpen: (target: Target) => void }) {
  switch (e.kind) {
    case 'receipt': return <ReceiptRow receipt={e.receipt} stats={statsOf(e.id, lookup)} place={lookup.places.get(e.receipt.paid_from)} trip={tripName(e.receipt.trip, lookup)} link={link} />
    case 'income': return <IncomeRow income={e.income} onOpen={() => onOpen({ kind: 'income', income: e.income })} />
    case 'move': return <MoveRow move={e.move} place={placeOf(e.move, lookup)} onOpen={() => onOpen({ kind: 'move', move: e.move })} />
    case 'debt': return <DebtRow debt={e.debt} places={lookup.allPlaces} onOpen={() => onOpen({ kind: 'debt', debt: e.debt })} />
  }
}

interface Loaded {
  entries: Entry[] // newest first
  lookup: Lookup
  // The ones there are, for the chips.
  kinds: Set<Entry['kind']>
  categories: Set<Category>
}

async function loadEntries(): Promise<Loaded> {
  const [receipts, income, moves, debts, places, trips, items] = await Promise.all([
    listReceipts(), listRecords('income'), listRecords('moves'), listRecords('debts'), listRecords('savings'), listRecords('trips'), db.items.toArray(),
  ])
  const stats = new Map<string, Stats>()
  items.sort((a, b) => a.line - b.line)
  for (const i of items) {
    let s = stats.get(i.receipt_id)
    if (!s) stats.set(i.receipt_id, (s = { count: 0, iqd: 0, names: [], byCategory: new Map() }))
    s.count++
    s.iqd += i.amount_iqd
    s.names.push(i.item)
    s.byCategory.set(i.category, (s.byCategory.get(i.category) ?? 0) + i.amount_iqd)
  }
  const entries: Entry[] = [
    ...receipts.map((receipt): Entry => ({ kind: 'receipt', id: receipt.id, date: receipt.date, created_at: receipt.created_at, receipt })),
    ...income.map((i): Entry => ({ kind: 'income', id: i.id, date: i.date, created_at: i.created_at, income: i })),
    ...moves.map((m): Entry => ({ kind: 'move', id: m.id, date: m.date, created_at: m.created_at, move: m })),
    ...debts.map((d): Entry => ({ kind: 'debt', id: d.id, date: d.date, created_at: d.created_at, debt: d })),
  ].sort((a, b) => (a.date === b.date ? (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0) : a.date < b.date ? 1 : -1))
  return {
    entries, kinds: new Set(entries.map((e) => e.kind)), categories: new Set(items.map((i) => i.category)),
    lookup: { stats, places: new Map(places.map((p) => [p.id, p.name])), allPlaces: places, trips: new Map(trips.map((t) => [t.id, t.name])) },
  }
}

interface Filter {
  kind: Entry['kind'] | null
  category: Category | null
  /** Exactly this shop, as Insights counts it. A regular payment of the same name isn't one. */
  shop: string | null
  /** Exactly this trip or event, by its id, also with the regular payments in it. */
  trip: string | null
  /** A month ('YYYY-MM') or a year ('YYYY'). */
  period: string | null
  query: string
}

function matching(entries: Entry[], lookup: Lookup, { kind, category, shop, trip, period, query }: Filter): Entry[] {
  const needle = fold(query)
  const priced = amountSearch(query)
  const key = shop && shopKey(shop)
  return entries.filter((e) => {
    if (period && !e.date.startsWith(period)) return false
    if (kind && e.kind !== kind) return false
    if (category && !(e.kind === 'receipt' && statsOf(e.id, lookup).byCategory.has(category))) return false
    if (key && !(e.kind === 'receipt' && !e.receipt.recurring_id && shopKey(e.receipt.store) === key)) return false
    if (trip && !(e.kind === 'receipt' && e.receipt.trip === trip)) return false
    if (!needle) return true
    const { folded, price } = searchedOf(e, lookup)
    return folded.some((w) => w.includes(needle)) || !!priced?.(price)
  })
}

/** What an entry counts towards the spent totals: a receipt's spending in the chosen category, or all of it. */
function spentIn(e: Entry, lookup: Lookup, category: Category | null): number {
  if (e.kind !== 'receipt') return 0
  const s = statsOf(e.id, lookup)
  return category ? (s.byCategory.get(category) ?? 0) : s.iqd
}

/** What a list adds up to: "56,000 IQD spent", "50,000 IQD received", both or neither. Refunds can bring spending below zero. */
function totals(list: Entry[], lookup: Lookup, category: Category | null) {
  const spent = list.reduce((n, e) => n + spentIn(e, lookup, category), 0)
  const received = list.reduce((n, e) => n + (e.kind === 'income' ? e.income.amount_iqd : 0), 0)
  return ([[spent, 'spent'], [received, 'received']] as const).filter(([n]) => n !== 0)
    .map(([n, word]) => <span key={word}><span className="amount">{formatAmount(n, 'IQD')}</span> {word}</span>)
}

/** Headings have room for one: spending, or what was received when that is all there is. */
const firstTotal = (list: Entry[], lookup: Lookup, category: Category | null) => totals(list, lookup, category)[0]

/** Neighbouring entries with the same key, in order. */
function groupBy(entries: Entry[], keyOf: (e: Entry) => string): Array<{ key: string; entries: Entry[] }> {
  const groups: Array<{ key: string; entries: Entry[] }> = []
  for (const e of entries) {
    const last = groups[groups.length - 1]
    if (last?.key === keyOf(e)) last.entries.push(e)
    else groups.push({ key: keyOf(e), entries: [e] })
  }
  return groups
}

export function HistoryScreen() {
  const data = useLiveQuery(loadEntries, [])
  const [open, setOpen] = useState<Target | null>(null)
  const [params, setParams] = useSearchParams()
  const kind = (Object.keys(KINDS) as Entry['kind'][]).find((k) => KINDS[k].param === params.get('kind')) ?? null
  const category = params.get('category') || null
  const list = useCategories()
  const shop = params.get('shop')?.trim() || null
  const trip = params.get('trip') || null
  const month = /^\d{4}-\d{2}$/.test(params.get('month') ?? '') ? params.get('month') : null
  const period = month ?? (/^\d{4}$/.test(params.get('year') ?? '') ? params.get('year') : null)
  const query = params.get('q') ?? ''
  // The address, and the list with it, follows a moment after the typing. Until then the box shows what was typed.
  const [typed, setTyped] = useState<string | null>(null)
  if (typed === query) setTyped(null)
  const shown = useMemo(() => (data ? matching(data.entries, data.lookup, { kind, category, shop, trip, period, query }) : []), [data, kind, category, shop, trip, period, query])
  const { key: place } = useLocation()
  const text = typed ?? query
  const change = (values: Record<string, string | null>) => {
    const next = new URLSearchParams(params)
    for (const [key, value] of Object.entries({ q: text, ...values })) {
      if (value) next.set(key, value)
      else next.delete(key)
    }
    setParams(next, { replace: true })
  }
  const search = (q: string) => {
    setTyped(q)
    change({ q })
  }

  if (!data) return <Screen title="History" />
  if (!data.entries.length)
    return (
      <Screen title="History">
        <p className="text-muted">Nothing yet. What you add on Home shows up here, newest first.</p>
        <Link to="/" className={`${secondaryButton} mt-4`}>Home</Link>
      </Screen>
    )

  const { lookup, kinds, categories } = data
  const filters = (
    <div className="mb-4 space-y-1">
      <div className="relative">
        <Search size={18} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
        <input type="search" aria-label="Search history" placeholder="Search a name or amount" autoComplete="off" value={text}
          className={`${inputClass} search-field pl-10 pr-11`} onChange={(e) => search(e.target.value)} />
        {text && (
          <button type="button" aria-label="Clear search" onClick={() => search('')}
            className="absolute right-0 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center text-muted active:text-text">
            <X size={18} aria-hidden="true" />
          </button>
        )}
      </div>
      <Chips selected={`${kind ?? ''}${category ?? ''}`}>
        {shop && (
          <Chip on label={`Clear shop ${shop}`} onClick={() => change({ shop: null })}>
            <bdi className="max-w-40 truncate">{shop}</bdi><X size={14} aria-hidden="true" className="-mr-1" />
          </Chip>
        )}
        {trip && (
          <Chip on label={`Clear ${tripName(trip, lookup)}`} onClick={() => change({ trip: null })}>
            <bdi className="max-w-40 truncate">{tripName(trip, lookup)}</bdi><X size={14} aria-hidden="true" className="-mr-1" />
          </Chip>
        )}
        {period && (
          <Chip on label={month ? `Clear month ${monthLabel(month)}` : `Clear year ${period}`} onClick={() => change({ month: null, year: null })}>
            {month ? monthLabel(month) : period}<X size={14} aria-hidden="true" className="-mr-1" />
          </Chip>
        )}
        <Chip on={!kind && !category} onClick={() => change({ kind: null, category: null })}>All</Chip>
        {/* One choice at a time: a category is spending already, and money received has none. */}
        {(Object.entries(KINDS) as Array<[Entry['kind'], { param: string; label: string }]>)
          .filter(([k]) => k === kind || kinds.has(k))
          .map(([k, { param, label }]) => (
            <Chip key={k} on={kind === k} onClick={() => change({ kind: kind === k ? null : param, category: null })}>{label}</Chip>
          ))}
        <span aria-hidden="true" className="mx-1 h-5 w-px shrink-0 bg-line" />
        {list.sort([...categories, ...(category ? [category] : [])]).map(({ id: c, name }) => (
          <Chip key={c} on={category === c} onClick={() => change({ category: category === c ? null : c, kind: null })}>{name}</Chip>
        ))}
      </Chips>
      {(kind || category || shop || trip || period || fold(query)) && (
        <p aria-label="Filtered total" className="px-1 pt-1 text-sm text-muted tabular-nums">
          {`${shown.length} ${shown.length === 1 ? 'entry' : 'entries'}`}
          {totals(shown, lookup, category).map((t) => <Fragment key={t.key}> · {t}</Fragment>)}
        </p>
      )}
    </div>
  )

  if (!shown.length)
    return (
      <Screen title="History">
        {filters}
        <p className="text-muted">Nothing matches.</p>
        <button type="button" className={`${secondaryButton} mt-4`}
          onClick={() => { setTyped(''); setParams(new URLSearchParams(), { replace: true }) }}>Clear filters</button>
      </Screen>
    )

  return (
    <Screen title="History">
      {filters}
      <Months key={`${kind}|${category}|${shop}|${trip}|${period}|${query}`} entries={shown} place={place} lookup={lookup} category={category} onOpen={setOpen} />
      {/* Rows pass under the clock otherwise, above a month heading that stays put. */}
      <div aria-hidden="true" className="fixed inset-x-0 top-0 z-20 h-[env(safe-area-inset-top)] bg-bg" />
      {open && <RecordSheet target={open} onClose={() => setOpen(null)} onMessage={showToast} />}
    </Screen>
  )
}

const FIRST_DAYS = 20 // more than fills the screen
const MORE_DAYS = 100

interface ListProps {
  lookup: Lookup
  category: Category | null
  onOpen: (target: Target) => void
}

/** How many days down the list the screen had reached when it was left, by its place in the browser's history. */
const reached = new Map<string, number>()

/** Under each month its days, and the number of days in the months above it. */
function byMonth(entries: Entry[]) {
  const months = groupBy(entries, (e) => e.date.slice(0, 7)).map((m) => ({ ...m, days: groupBy(m.entries, (e) => e.date), above: 0 }))
  months.forEach((m, i) => { if (i > 0) m.above = months[i - 1].above + months[i - 1].days.length })
  return { months, count: months.reduce((n, m) => n + m.days.length, 0) }
}

/**
 * The list by month and day. A long one is drawn a screenful at once and the rest straight after it, a part at a time, so
 * that a tap or a letter in between is answered: a moment later all of it is there to scroll through. Coming back, it is
 * drawn at once as far down as he was, so the page can return there.
 */
const Months = memo(function Months({ entries, place, ...list }: ListProps & { entries: Entry[]; place: string }) {
  const { lookup, category } = list
  const today = useToday()
  const link = useReceiptLink()
  const { months, count } = useMemo(() => byMonth(entries), [entries])
  const [drawn, setDrawn] = useState(() => Math.max(FIRST_DAYS, reached.get(place) ?? 0))
  useEffect(() => {
    if (drawn < count) startTransition(() => setDrawn(drawn + MORE_DAYS))
  }, [drawn, count])

  const box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const days = box.current!.getElementsByTagName('ul') // one for each day, also those drawn later
    return () => {
      const below = [...days].findIndex((d) => d.getBoundingClientRect().top > window.innerHeight)
      reached.set(place, below < 0 ? days.length : below + 1)
    }
  }, [place])

  return (
    <div ref={box}>
      {months.filter((m) => m.above < drawn).map((m) => {
        const total = firstTotal(m.entries, lookup, category)
        return (
          <section key={m.key} aria-label={monthLabel(m.key)} className="mb-7">
            <div className="month-heading -mx-4 mb-2 flex items-baseline justify-between gap-3 bg-bg px-5 py-2">
              <h2 className="font-semibold">{monthLabel(m.key)}</h2>
              {total && <span aria-label="This month in all" className="text-sm tabular-nums text-muted">{total}</span>}
            </div>
            {m.days.slice(0, drawn - m.above).map((d) => <Day key={d.key} date={d.key} entries={d.entries} today={today} link={link} {...list} />)}
          </section>
        )
      })}
    </div>
  )
})

const Day = memo(function Day({ date, entries, today, link, lookup, category, onOpen }: ListProps & { date: string; entries: Entry[]; today: string; link: ReceiptLink }) {
  return (
    <div className="mb-5">
      <div className="mb-2 flex items-baseline justify-between gap-3 px-1">
        <h3 className="text-sm font-medium text-muted">{dayLabel(date, today)}</h3>
        {entries.some((e) => spentIn(e, lookup, category) !== 0) && <span aria-label="Spent this day" className="text-sm tabular-nums text-muted">{firstTotal(entries, lookup, category)}</span>}
      </div>
      <ul className={`${cardClass} divide-y divide-line overflow-hidden`}>
        {entries.map((e) => <li key={e.id}><EntryRow entry={e} lookup={lookup} link={link} onOpen={onOpen} /></li>)}
      </ul>
    </div>
  )
})

/** One line of chips that scrolls sideways, and keeps the selected one in sight when a link opened History with it on. */
function Chips({ selected, children }: { selected: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const row = box.current
    const chips = row?.querySelectorAll<HTMLElement>('[aria-pressed=true]')
    const chip = chips?.[chips.length - 1]
    // With only a shop or a month chosen, their chips at the start are the ones to see.
    if (row && chip) row.scrollLeft = selected ? chip.offsetLeft - (row.clientWidth - chip.offsetWidth) / 2 : 0
  }, [selected])
  return (
    <div ref={box} role="group" aria-label="Filter by kind or category" className="chips relative -mx-4 flex items-center gap-1.5 overflow-x-auto px-4">
      {children}
    </div>
  )
}

/** The pill is 36 px high and the button around it 44, so it is easy to hit. */
function Chip({ on, label, onClick, children }: { on: boolean; label?: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} aria-pressed={label ? undefined : on} onClick={onClick} className="group flex h-11 shrink-0 items-center rounded-full">
      <span className={`flex h-9 items-center gap-1 rounded-full border px-3.5 text-sm group-active:bg-line ${on ? 'border-line bg-line font-medium text-text' : 'border-line text-muted'}`}>
        {children}
      </span>
    </button>
  )
}
