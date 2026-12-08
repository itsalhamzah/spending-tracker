import { ArrowDownToLine, ArrowUpFromLine, ChevronRight, CircleDollarSign, Repeat, Scale, ShoppingBasket } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { formatAmount } from '../../domain/money'
import type { Category, Income, Move, Receipt } from '../../domain/types'

export interface Stats {
  count: number
  iqd: number
  names: string[] // item names in receipt order
  byCategory: Map<Category, number> // IQD spent per category on this receipt
}

/** "Taxi", "Tomato, Bread" or "Tomato, Bread +3": what a receipt with no store bought. */
function itemsSummary(names: string[]): string {
  if (names.length <= 2) return names.join(', ')
  return `${names.slice(0, 2).join(', ')} +${names.length - 2}`
}

/** One line of History: a receipt, an income or a move. */
export type Entry =
  | { kind: 'receipt'; id: string; date: string; created_at: string; receipt: Receipt }
  | { kind: 'income'; id: string; date: string; created_at: string; income: Income }
  | { kind: 'move'; id: string; date: string; created_at: string; move: Move }

const ICON = 20
// Rows sit inside one card per day, divided by lines; each row is a full-width tap target.
const rowClass = 'flex w-full items-center gap-3 px-3 py-3 text-left active:bg-line'

function Row({ icon, title, tag, sub, amount, iqd, pending, children }: {
  icon: ReactNode; title: string; tag?: string; sub?: string; amount: string; iqd?: string; pending: boolean; children?: ReactNode
}) {
  return (
    <>
      <span aria-hidden="true" className="shrink-0 text-muted">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="truncate font-medium">{title}</span>
          {tag && <span className="shrink-0 rounded-full bg-line px-2 py-0.5 text-xs text-muted">{tag}</span>}
        </span>
        {sub && <span className="block text-sm text-muted">{sub}</span>}
      </span>
      <span className="text-right tabular-nums">
        <span className={`block font-medium ${amount.startsWith('+') ? 'text-emerald-400' : ''}`}>{amount}</span>
        {iqd && <span className="block text-sm text-muted">{iqd}</span>}
      </span>
      {pending && <span role="img" aria-label="Waiting to sync" className="h-2 w-2 shrink-0 rounded-full bg-accent" />}
      {children}
    </>
  )
}

export function ReceiptRow({ receipt: r, stats }: { receipt: Receipt; stats: Stats }) {
  const payment = !!r.recurring_id
  const items = stats.count === 1 ? '1 item' : `${stats.count} items`
  // Without a store, the items name the purchase; with one, a single item is named instead of "1 item".
  const title = r.store || itemsSummary(stats.names) || 'No store'
  const sub = r.store ? (stats.count === 1 && stats.names[0] ? stats.names[0] : items) : stats.count > 2 ? items : undefined
  return (
    <Link to={`/review?receipt=${r.id}`} className={rowClass}>
      <Row icon={payment ? <Repeat size={ICON} /> : <ShoppingBasket size={ICON} />}
        title={title} tag={payment ? 'Paid' : undefined} sub={sub}
        amount={formatAmount(r.items_total, r.currency)} iqd={r.currency === 'USD' ? formatAmount(stats.iqd, 'IQD') : undefined}
        pending={r.sync_status === 'pending'}>
        <ChevronRight size={18} className="shrink-0 text-muted" aria-hidden="true" />
      </Row>
    </Link>
  )
}

export function IncomeRow({ income: i, onOpen }: { income: Income; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} className={rowClass}>
      <Row icon={<CircleDollarSign size={ICON} className="text-emerald-400" />} title={i.note || 'Money in'} amount={`+${formatAmount(i.amount, i.currency)}`}
        iqd={i.currency === 'USD' ? formatAmount(i.amount_iqd, 'IQD') : undefined} pending={i.sync_status === 'pending'} />
    </button>
  )
}

export function MoveRow({ move: m, place, onOpen }: { move: Move; place: string; onOpen: () => void }) {
  const update = m.type === 'update'
  const title = update ? 'Balance update' : m.type === 'to_savings' ? `To ${place}` : `From ${place}`
  const sign = update && m.amount > 0 ? '+' : ''
  return (
    <button type="button" onClick={onOpen} className={rowClass}>
      <Row icon={update ? <Scale size={ICON} /> : m.type === 'to_savings' ? <ArrowDownToLine size={ICON} /> : <ArrowUpFromLine size={ICON} />}
        title={title} sub={update ? place : undefined} amount={`${sign}${formatAmount(m.amount, m.currency)}`}
        iqd={m.currency === 'USD' ? formatAmount(m.amount_iqd, 'IQD') : undefined} pending={m.sync_status === 'pending'} />
    </button>
  )
}
