import { useLiveQuery } from 'dexie-react-hooks'
import { Search, X } from 'lucide-react'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { db } from '../db/db'
import { listReceipts } from '../db/repo'
import { listRecords } from '../db/records'
import { dayLabel, monthLabel } from '../domain/dates'
import { CATEGORIES, type Category } from '../domain/types'
import { type Entry, IncomeRow, MoveRow, ReceiptRow, type Stats } from './components/HistoryRows'
import { RecordSheet, type Target } from './components/RecordSheet'
import { Screen } from './components/Screen'
import { showToast } from './components/toast-store'
import { cardClass, inputClass, secondaryButton } from './components/ui'
import { formatAmount } from '../domain/money'
import { useToday } from '../hooks/useToday'

export function HistoryScreen() {
  const today = useToday()
  const data = useLiveQuery(async () => {
    const [receipts, income, moves, places] = await Promise.all([
      listReceipts(), listRecords('income'), listRecords('moves'), listRecords('savings'),
    ])
    const stats = new Map<string, Stats>()
    const items = await db.items.toArray()
    items.sort((a, b) => a.line - b.line)
    for (const i of items) {
      const s = stats.get(i.receipt_id)
      if (s) {
        s.count++
        s.iqd += i.amount_iqd
        s.names.push(i.item)
        s.byCategory.set(i.category, (s.byCategory.get(i.category) ?? 0) + i.amount_iqd)
      } else stats.set(i.receipt_id, { count: 1, iqd: i.amount_iqd, names: [i.item], byCategory: new Map([[i.category, i.amount_iqd]]) })
    }
    const names = new Map(places.map((p) => [p.id, p.name]))
    const entries: Entry[] = [
      ...receipts.map((receipt): Entry => ({ kind: 'receipt', id: receipt.id, date: receipt.date, created_at: receipt.created_at, receipt })),
      ...income.map((i): Entry => ({ kind: 'income', id: i.id, date: i.date, created_at: i.created_at, income: i })),
      ...moves.map((m): Entry => ({ kind: 'move', id: m.id, date: m.date, created_at: m.created_at, move: m })),
    ].sort((a, b) => (a.date === b.date ? (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0) : a.date < b.date ? 1 : -1))
    return { entries, stats, names }
  }, [])
  const [open, setOpen] = useState<Target | null>(null)
  const [params, setParams] = useSearchParams()
  const category = CATEGORIES.find((c) => c === params.get('category')) ?? null
  const month = /^\d{4}-\d{2}$/.test(params.get('month') ?? '') ? params.get('month') : null
  const query = params.get('q') ?? ''
  const setParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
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

  const needle = query.trim().toLowerCase()
  const filtering = !!(category || month || needle)
  /** What an entry counts towards the filtered total: a receipt's spending in the chosen category, or all of it. */
  const spentIn = (e: Entry) => {
    if (e.kind !== 'receipt') return 0
    const s = data.stats.get(e.id)
    return category ? (s?.byCategory.get(category) ?? 0) : (s?.iqd ?? 0)
  }
  const shown = data.entries.filter((e) => {
    if (month && e.date.slice(0, 7) !== month) return false
    if (category && (e.kind !== 'receipt' || !data.stats.get(e.id)?.byCategory.has(category))) return false
    if (!needle) return true
    if (e.kind === 'receipt') return e.receipt.store.toLowerCase().includes(needle) || (data.stats.get(e.id)?.names ?? []).some((n) => n.toLowerCase().includes(needle))
    return (e.kind === 'income' ? e.income.note : e.move.note).toLowerCase().includes(needle)
  })
  const usedCategories = CATEGORIES.filter((c) => [...data.stats.values()].some((s) => s.byCategory.has(c)))
  const chip = (on: boolean) => `shrink-0 rounded-full border px-3 py-1.5 text-sm ${on ? 'border-accent bg-accent text-black font-medium' : 'border-line bg-surface text-text active:bg-line'}`

  const filters = (
    <div className="mb-4 space-y-2">
      <label className="relative block">
        <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
        <input type="search" aria-label="Search history" placeholder="Search stores and items" className={`${inputClass} pl-9`}
          value={query} onChange={(e) => setParam('q', e.target.value)} />
      </label>
      <div role="group" aria-label="Filter by category" className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-0.5">
        {month && (
          <button type="button" aria-label={`Clear month ${monthLabel(month)}`} className={`${chip(true)} inline-flex items-center gap-1`} onClick={() => setParam('month', null)}>
            {monthLabel(month)}<X size={14} aria-hidden="true" />
          </button>
        )}
        <button type="button" aria-pressed={!category} className={chip(!category)} onClick={() => setParam('category', null)}>All</button>
        {usedCategories.map((c: Category) => (
          <button key={c} type="button" aria-pressed={category === c} className={chip(category === c)}
            onClick={() => setParam('category', category === c ? null : c)}>{c}</button>
        ))}
      </div>
      {filtering && (
        <p aria-label="Filtered total" className="px-1 text-sm text-muted tabular-nums">
          {`${shown.length} ${shown.length === 1 ? 'entry' : 'entries'} · ${formatAmount(shown.reduce((n, e) => n + spentIn(e), 0), 'IQD')} spent`}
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

  const groups: Array<{ date: string; entries: Entry[] }> = []
  for (const e of shown) {
    const last = groups[groups.length - 1]
    if (last?.date === e.date) last.entries.push(e)
    else groups.push({ date: e.date, entries: [e] })
  }
  const placeName = (id: string | null) => (id === null ? 'Everyday' : (data.names.get(id) ?? 'Savings'))

  return (
    <Screen title="History">
      {filters}
      {groups.map((g) => {
        const spent = g.entries.reduce((n, e) => n + spentIn(e), 0)
        return (
          <section key={g.date} className="mb-5">
            <div className="mb-2 flex items-baseline justify-between gap-3 px-1">
              <h2 className="text-sm font-semibold text-muted">{dayLabel(g.date, today)}</h2>
              {spent > 0 && <span aria-label="Spent this day" className="text-sm tabular-nums text-muted">{`${formatAmount(spent, 'IQD')} spent`}</span>}
            </div>
            <ul className={`${cardClass} divide-y divide-line overflow-hidden`}>
              {g.entries.map((e) => (
                <li key={e.id}>
                  {e.kind === 'receipt' && <ReceiptRow receipt={e.receipt} stats={data.stats.get(e.id) ?? { count: 0, iqd: 0, names: [], byCategory: new Map() }} />}
                  {e.kind === 'income' && <IncomeRow income={e.income} onOpen={() => setOpen({ kind: 'income', income: e.income })} />}
                  {e.kind === 'move' && <MoveRow move={e.move} place={e.move.type === 'update' ? placeName(e.move.savings_id) : (e.move.savings_id ? placeName(e.move.savings_id) : 'Savings')} onOpen={() => setOpen({ kind: 'move', move: e.move })} />}
                </li>
              ))}
            </ul>
          </section>
        )
      })}
      {open && <RecordSheet target={open} onClose={() => setOpen(null)} onMessage={showToast} />}
    </Screen>
  )
}
