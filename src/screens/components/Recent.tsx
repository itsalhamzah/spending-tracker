import type { Table } from 'dexie'
import { useLiveQuery } from 'dexie-react-hooks'
import { type ReactNode, useState } from 'react'
import { Link } from 'react-router-dom'
import { db } from '../../db/db'
import { dayLabel } from '../../domain/dates'
import { useToday } from '../../hooks/useToday'
import { DebtRow } from './DebtRows'
import { type Entry, IncomeRow, MoveRow, ReceiptRow, type Stats } from './HistoryRows'
import { useReceiptLink } from './receipt-link'
import { RecordSheet, type Target } from './RecordSheet'
import { showToast } from './toast-store'
import { cardClass, SectionTitle } from './ui'

const SHOWN = 5
const NO_ITEMS: Stats = { count: 0, iqd: 0, names: [], byCategory: new Map() }

/**
 * The newest rows of one table, by the date index, so Home never reads a whole history. The index can't order the rows
 * within a day, so every row of the last day reached comes along.
 */
async function newest<T extends { date: string; deleted: boolean }, I>(table: Table<T, string, I>): Promise<T[]> {
  const rows = await table.orderBy('date').reverse().filter((r) => !r.deleted).limit(SHOWN).toArray()
  if (rows.length < SHOWN) return rows
  return table.where('date').aboveOrEqual(rows[SHOWN - 1].date).filter((r) => !r.deleted).toArray()
}

async function lastEntries() {
  const [receipts, income, moves, debts] = await Promise.all([newest(db.receipts), newest(db.income), newest(db.moves), newest(db.debts)])
  const entries = [
    ...receipts.map((receipt): Entry => ({ kind: 'receipt', id: receipt.id, date: receipt.date, created_at: receipt.created_at, receipt })),
    ...income.map((i): Entry => ({ kind: 'income', id: i.id, date: i.date, created_at: i.created_at, income: i })),
    ...moves.map((m): Entry => ({ kind: 'move', id: m.id, date: m.date, created_at: m.created_at, move: m })),
    ...debts.map((d): Entry => ({ kind: 'debt', id: d.id, date: d.date, created_at: d.created_at, debt: d })),
  ].sort((a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at)).slice(0, SHOWN)

  const stats = new Map<string, Stats>()
  const items = await db.items.where('receipt_id').anyOf(entries.map((e) => e.id)).toArray()
  for (const i of items.sort((a, b) => a.line - b.line)) {
    const s: Stats = stats.get(i.receipt_id) ?? { count: 0, iqd: 0, names: [], byCategory: new Map() }
    s.count++
    s.iqd += i.amount_iqd
    s.names.push(i.item)
    s.byCategory.set(i.category, (s.byCategory.get(i.category) ?? 0) + i.amount_iqd)
    stats.set(i.receipt_id, s)
  }
  const allPlaces = await db.savings.toArray() // a handful at most
  return { entries, stats, allPlaces, places: new Map(allPlaces.map((p) => [p.id, p.name])) }
}

/**
 * The last few entries, by day, so what was just added can be seen and corrected. What stands below them comes as
 * `children`, once they have been read: there earlier, it would be pushed down.
 */
export function Recent({ children }: { children: ReactNode }) {
  const today = useToday()
  const data = useLiveQuery(lastEntries, [])
  const [open, setOpen] = useState<Target | null>(null)
  const link = useReceiptLink()
  if (!data) return null
  const days = [...new Set(data.entries.map((e) => e.date))]
  const list = (
    <section aria-label="Recent">
      <div className="flex items-baseline justify-between">
        <SectionTitle>Recent</SectionTitle>
        <Link to="/history" className="-mr-2 flex min-h-11 items-center px-2 text-sm font-medium text-muted active:text-text">See all</Link>
      </div>
      <div className={`${cardClass} divide-y divide-line overflow-hidden`}>
        {days.map((day) => (
          <div key={day}>
            <h3 className="px-3 pt-2.5 text-xs font-medium text-muted">{dayLabel(day, today)}</h3>
            <ul className="divide-y divide-line">
              {data.entries.filter((e) => e.date === day).map((e) => (
                <li key={e.id}>
                  {e.kind === 'receipt' && <ReceiptRow receipt={e.receipt} stats={data.stats.get(e.id) ?? NO_ITEMS} place={data.places.get(e.receipt.paid_from)} link={link} />}
                  {e.kind === 'income' && <IncomeRow income={e.income} onOpen={() => setOpen({ kind: 'income', income: e.income })} />}
                  {e.kind === 'debt' && <DebtRow debt={e.debt} places={data.allPlaces} onOpen={() => setOpen({ kind: 'debt', debt: e.debt })} />}
                  {e.kind === 'move' && (
                    <MoveRow move={e.move} place={e.move.savings_id ? (data.places.get(e.move.savings_id) ?? 'Savings') : 'Everyday'}
                      onOpen={() => setOpen({ kind: 'move', move: e.move })} />
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      {open && <RecordSheet target={open} onClose={() => setOpen(null)} onMessage={showToast} />}
    </section>
  )
  return <>{days.length > 0 && list}{children}</>
}
