import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { db } from '../db/db'
import { listReceipts } from '../db/repo'
import { listRecords } from '../db/records'
import { dayLabel } from '../domain/dates'
import { type Entry, IncomeRow, MoveRow, ReceiptRow, type Stats } from './components/HistoryRows'
import { RecordSheet, type Target } from './components/RecordSheet'
import { Screen } from './components/Screen'
import { cardClass, secondaryButton } from './components/ui'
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
      } else stats.set(i.receipt_id, { count: 1, iqd: i.amount_iqd, names: [i.item] })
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
  const [toast, setToast] = useState<string | null>(null)
  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), 2500)
    return () => clearTimeout(t)
  }, [toast])

  if (!data) return <Screen title="History" />
  if (!data.entries.length)
    return (
      <Screen title="History">
        <p className="text-muted">Nothing yet. What you add on Home shows up here, newest first.</p>
        <Link to="/" className={`${secondaryButton} mt-4`}>Home</Link>
      </Screen>
    )

  const groups: Array<{ date: string; entries: Entry[] }> = []
  for (const e of data.entries) {
    const last = groups[groups.length - 1]
    if (last?.date === e.date) last.entries.push(e)
    else groups.push({ date: e.date, entries: [e] })
  }
  const placeName = (id: string | null) => (id === null ? 'Everyday' : (data.names.get(id) ?? 'Savings'))

  return (
    <Screen title="History">
      {groups.map((g) => {
        const spent = g.entries.reduce((n, e) => n + (e.kind === 'receipt' ? (data.stats.get(e.id)?.iqd ?? 0) : 0), 0)
        return (
          <section key={g.date} className="mb-5">
            <div className="mb-2 flex items-baseline justify-between gap-3 px-1">
              <h2 className="text-sm font-semibold text-muted">{dayLabel(g.date, today)}</h2>
              {spent > 0 && <span aria-label="Spent this day" className="text-sm tabular-nums text-muted">{`${formatAmount(spent, 'IQD')} spent`}</span>}
            </div>
            <ul className={`${cardClass} divide-y divide-line overflow-hidden`}>
              {g.entries.map((e) => (
                <li key={e.id}>
                  {e.kind === 'receipt' && <ReceiptRow receipt={e.receipt} stats={data.stats.get(e.id) ?? { count: 0, iqd: 0, names: [] }} />}
                  {e.kind === 'income' && <IncomeRow income={e.income} onOpen={() => setOpen({ kind: 'income', income: e.income })} />}
                  {e.kind === 'move' && <MoveRow move={e.move} place={e.move.type === 'update' ? placeName(e.move.savings_id) : (e.move.savings_id ? placeName(e.move.savings_id) : 'Savings')} onOpen={() => setOpen({ kind: 'move', move: e.move })} />}
                </li>
              ))}
            </ul>
          </section>
        )
      })}
      {open && <RecordSheet target={open} onClose={() => setOpen(null)} onMessage={setToast} />}
      {toast && (
        <div role="status" className="toast fixed inset-x-0 z-40 mx-auto w-fit rounded-full bg-text px-4 py-2 text-sm font-semibold text-bg shadow-lg">{toast}</div>
      )}
    </Screen>
  )
}
