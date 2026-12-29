import { useLiveQuery } from 'dexie-react-hooks'
import { Search, X } from 'lucide-react'
import { Fragment, type ReactNode, useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { db } from '../db/db'
import { listReceipts } from '../db/repo'
import { listRecords } from '../db/records'
import { dayLabel, monthLabel } from '../domain/dates'
import { amountSearch, fold, type Priced } from '../domain/search'
import { CATEGORIES, type SavingsPlace } from '../domain/types'
import { debtTitle, movedWords, plain } from '../money/debt-words'
import { DebtRow } from './components/DebtRows'
import { type Entry, incomeTitle, moveDetails, moveTitle, receiptTitle, type Stats } from './components/history-entry'
import { IncomeRow, MoveRow, ReceiptRow } from './components/HistoryRows'
import { RecordSheet, type Target } from './components/RecordSheet'
import { Screen } from './components/Screen'
import { showToast } from './components/toast-store'
import { cardClass, inputClass, secondaryButton } from './components/ui'
import { formatAmount } from '../domain/money'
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
}
const statsOf = (id: string, { stats }: Lookup) => stats.get(id) ?? NO_ITEMS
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
      return { words: [receiptTitle(e.receipt, stats), ...stats.names, note], price: { amount, currency, amount_iqd: stats.iqd } }
    }
    case 'income': return { words: [incomeTitle(e.income)], price: e.income }
    case 'move': {
      const place = placeOf(e.move, lookup)
      return { words: [moveTitle(e.move, place), ...moveDetails(e.move, place)], price: e.move }
    }
    case 'debt': return { words: [plain(debtTitle(e.debt)), plain(movedWords(e.debt, lookup.allPlaces)), e.debt.note], price: e.debt }
  }
}

function EntryRow({ entry: e, lookup, onOpen }: { entry: Entry; lookup: Lookup; onOpen: (target: Target) => void }) {
  switch (e.kind) {
    case 'receipt': return <ReceiptRow receipt={e.receipt} stats={statsOf(e.id, lookup)} />
    case 'income': return <IncomeRow income={e.income} onOpen={() => onOpen({ kind: 'income', income: e.income })} />
    case 'move': return <MoveRow move={e.move} place={placeOf(e.move, lookup)} onOpen={() => onOpen({ kind: 'move', move: e.move })} />
    case 'debt': return <DebtRow debt={e.debt} places={lookup.allPlaces} onOpen={() => onOpen({ kind: 'debt', debt: e.debt })} />
  }
}

async function loadEntries(): Promise<{ entries: Entry[]; lookup: Lookup }> {
  const [receipts, income, moves, debts, places, items] = await Promise.all([
    listReceipts(), listRecords('income'), listRecords('moves'), listRecords('debts'), listRecords('savings'), db.items.toArray(),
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
  return { entries, lookup: { stats, places: new Map(places.map((p) => [p.id, p.name])), allPlaces: places } }
}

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
  const today = useToday()
  const data = useLiveQuery(loadEntries, [])
  const [open, setOpen] = useState<Target | null>(null)
  const [params, setParams] = useSearchParams()
  const kind = (Object.keys(KINDS) as Entry['kind'][]).find((k) => KINDS[k].param === params.get('kind')) ?? null
  const category = CATEGORIES.find((c) => c === params.get('category')) ?? null
  const month = /^\d{4}-\d{2}$/.test(params.get('month') ?? '') ? params.get('month') : null
  const query = params.get('q') ?? ''
  const change = (values: Record<string, string | null>) => {
    const next = new URLSearchParams(params)
    for (const [key, value] of Object.entries(values)) {
      if (value) next.set(key, value)
      else next.delete(key)
    }
    setParams(next, { replace: true })
  }

  if (!data) return <Screen title="History" />
  if (!data.entries.length)
    return (
      <Screen title="History">
        <p className="text-muted">Nothing yet. What you add on Home shows up here, newest first.</p>
        <Link to="/" className={`${secondaryButton} mt-4`}>Home</Link>
      </Screen>
    )

  const { entries, lookup } = data
  const needle = fold(query)
  const priced = amountSearch(query)
  /** What an entry counts towards the spent totals: a receipt's spending in the chosen category, or all of it. */
  const spentIn = (e: Entry) => {
    if (e.kind !== 'receipt') return 0
    const s = statsOf(e.id, lookup)
    return category ? (s.byCategory.get(category) ?? 0) : s.iqd
  }
  const shown = entries.filter((e) => {
    if (month && e.date.slice(0, 7) !== month) return false
    if (kind && e.kind !== kind) return false
    if (category && !(e.kind === 'receipt' && statsOf(e.id, lookup).byCategory.has(category))) return false
    if (!needle) return true
    const { words, price } = wordsOf(e, lookup)
    return words.some((w) => fold(w).includes(needle)) || !!priced?.(price)
  })
  /** What a list adds up to: "56,000 IQD spent", "50,000 IQD received", both or neither. */
  const totals = (list: Entry[]) => {
    const spent = list.reduce((n, e) => n + spentIn(e), 0)
    const received = list.reduce((n, e) => n + (e.kind === 'income' ? e.income.amount_iqd : 0), 0)
    return ([[spent, 'spent'], [received, 'received']] as const).filter(([n]) => n > 0)
      .map(([n, word]) => <span key={word}><span className="amount">{formatAmount(n, 'IQD')}</span> {word}</span>)
  }
  /** Headings have room for one: spending, or what was received when that is all there is. */
  const total = (list: Entry[]) => totals(list)[0]

  const filters = (
    <div className="mb-4 space-y-1">
      <div className="relative">
        <Search size={18} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
        <input type="search" aria-label="Search history" placeholder="Search a name or amount" autoComplete="off" value={query}
          className={`${inputClass} search-field pl-10 pr-11`} onChange={(e) => change({ q: e.target.value })} />
        {query && (
          <button type="button" aria-label="Clear search" onClick={() => change({ q: null })}
            className="absolute right-0 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center text-muted active:text-text">
            <X size={18} aria-hidden="true" />
          </button>
        )}
      </div>
      <Chips selected={`${kind ?? ''}${category ?? ''}`}>
        {month && (
          <Chip on label={`Clear month ${monthLabel(month)}`} onClick={() => change({ month: null })}>
            {monthLabel(month)}<X size={14} aria-hidden="true" className="-mr-1" />
          </Chip>
        )}
        <Chip on={!kind && !category} onClick={() => change({ kind: null, category: null })}>All</Chip>
        {/* One choice at a time: a category is spending already, and money received has none. */}
        {(Object.entries(KINDS) as Array<[Entry['kind'], { param: string; label: string }]>)
          .filter(([k]) => k === kind || entries.some((e) => e.kind === k))
          .map(([k, { param, label }]) => (
            <Chip key={k} on={kind === k} onClick={() => change({ kind: kind === k ? null : param, category: null })}>{label}</Chip>
          ))}
        <span aria-hidden="true" className="mx-1 h-5 w-px shrink-0 bg-line" />
        {CATEGORIES.filter((c) => c === category || [...lookup.stats.values()].some((s) => s.byCategory.has(c))).map((c) => (
          <Chip key={c} on={category === c} onClick={() => change({ category: category === c ? null : c, kind: null })}>{c}</Chip>
        ))}
      </Chips>
      {(kind || category || month || needle) && (
        <p aria-label="Filtered total" className="px-1 pt-1 text-sm text-muted tabular-nums">
          {`${shown.length} ${shown.length === 1 ? 'entry' : 'entries'}`}
          {totals(shown).map((t) => <Fragment key={t.key}> · {t}</Fragment>)}
        </p>
      )}
    </div>
  )

  if (!shown.length)
    return (
      <Screen title="History">
        {filters}
        <p className="text-muted">Nothing matches.</p>
        <button type="button" className={`${secondaryButton} mt-4`} onClick={() => setParams(new URLSearchParams(), { replace: true })}>Clear filters</button>
      </Screen>
    )

  return (
    <Screen title="History">
      {filters}
      {groupBy(shown, (e) => e.date.slice(0, 7)).map((m) => (
        <section key={m.key} aria-label={monthLabel(m.key)} className="mb-7">
          <div className="month-heading -mx-4 mb-2 flex items-baseline justify-between gap-3 bg-bg px-5 py-2">
            <h2 className="font-semibold">{monthLabel(m.key)}</h2>
            {total(m.entries) && <span aria-label="This month in all" className="text-sm tabular-nums text-muted">{total(m.entries)}</span>}
          </div>
          {groupBy(m.entries, (e) => e.date).map((d) => (
            <div key={d.key} className="mb-5">
              <div className="mb-2 flex items-baseline justify-between gap-3 px-1">
                <h3 className="text-sm font-medium text-muted">{dayLabel(d.key, today)}</h3>
                {d.entries.some((e) => spentIn(e) > 0) && <span aria-label="Spent this day" className="text-sm tabular-nums text-muted">{total(d.entries)}</span>}
              </div>
              <ul className={`${cardClass} divide-y divide-line overflow-hidden`}>
                {d.entries.map((e) => <li key={e.id}><EntryRow entry={e} lookup={lookup} onOpen={setOpen} /></li>)}
              </ul>
            </div>
          ))}
        </section>
      ))}
      {/* Rows pass under the clock otherwise, above a month heading that stays put. */}
      <div aria-hidden="true" className="fixed inset-x-0 top-0 z-20 h-[env(safe-area-inset-top)] bg-bg" />
      {open && <RecordSheet target={open} onClose={() => setOpen(null)} onMessage={showToast} />}
    </Screen>
  )
}

/** One line of chips that scrolls sideways, and keeps the selected one in sight when a link opened History with it on. */
function Chips({ selected, children }: { selected: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const row = box.current
    const chips = row?.querySelectorAll<HTMLElement>('[aria-pressed=true]')
    const chip = chips?.[chips.length - 1]
    if (row && chip) row.scrollLeft = chip.offsetLeft - (row.clientWidth - chip.offsetWidth) / 2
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
