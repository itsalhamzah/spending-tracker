import { ArrowDownLeft, ArrowDownToLine, ArrowUpFromLine, Repeat, Scale } from 'lucide-react'
import type { ReactNode } from 'react'
import { formatAmount, formatPlain } from '../../domain/money'
import type { Currency, Income, Move, Receipt } from '../../domain/types'
import { useCategories } from '../../hooks/useCategories'
import { CategoryDisc, Disc } from './discs'
import { incomeDetails, incomeTitle, mainCategory, moveDetails, moveTitle, receiptTitle, type Stats } from './history-entry'
import type { ReceiptLink } from './receipt-link'
import { Parts, RowBody, rowClass } from './Row'

export type { Entry, Stats } from './history-entry'

const ICON = 18

/** What a row shows and what it says aloud. The currency is spoken in full, because the row leaves "IQD" out. */
interface Line {
  disc: ReactNode
  title: string
  sub: string[]
  /** "+" for money that came in, or that a balance was short of. */
  sign?: '+' | ''
  amount: number
  currency: Currency
  amount_iqd: number
  pending: boolean
}

const spoken = ({ title, sub, sign = '', amount, currency, amount_iqd, pending }: Line) => [
  title, `${sign}${formatAmount(amount, currency)}`, currency === 'USD' && formatAmount(amount_iqd, 'IQD'), ...sub, pending && 'waiting to sync',
].filter(Boolean).join(', ')

function Body({ line: { disc, title, sub, sign = '', amount, currency, amount_iqd, pending }, good = false }: { line: Line; good?: boolean }) {
  return (
    <RowBody disc={disc} title={title} sub={(sub.length > 0 || pending) && (
      <>
        {sub.length > 0 && <Parts parts={sub} />}
        {pending && <span className="shrink-0 whitespace-pre">{sub.length > 0 && ' · '}<span>Waiting to sync</span></span>}
      </>
    )}>
      <span className="amount shrink-0 text-right tabular-nums">
        <span className={`block font-medium ${good ? 'text-good' : ''}`}>{`${sign}${formatPlain(amount, currency)}`}</span>
        {currency === 'USD' && <span className="block text-sm text-muted">{formatAmount(amount_iqd, 'IQD')}</span>}
      </span>
    </RowBody>
  )
}

/** `place`: the savings place it was paid from; nothing for everyday money. `trip`: the name of the trip or event it belongs to. */
export function ReceiptRow({ receipt: r, stats, place, trip, link }: { receipt: Receipt; stats: Stats; place?: string; trip?: string; link: ReceiptLink }) {
  const payment = !!r.recurring_id
  const category = useCategories().of(mainCategory(stats.byCategory))
  const title = receiptTitle(r, stats)
  // Without a store the items are the name already, so only a longer list is counted; "Rent, Rent" says nothing twice.
  const only = stats.count === 1 ? stats.names[0] : undefined
  const items = only !== undefined ? (r.store && only !== r.store ? only : '') : r.store || stats.count > 2 ? `${stats.count} items` : ''
  const line: Line = {
    disc: payment ? <Disc color={category.color}><Repeat size={ICON} /></Disc> : <CategoryDisc category={category.id} />,
    title, sub: [payment ? 'Paid' : '', r.items_total < 0 ? 'Refund' : '', payment ? r.note : '', category.name, items, place ? `${r.items_total < 0 ? 'To' : 'From'} ${place}` : '', trip ?? ''].filter(Boolean),
    amount: r.items_total, currency: r.currency, amount_iqd: stats.iqd, pending: r.sync_status === 'pending',
  }
  return <a href={link.hrefTo(r.id)} onClick={(e) => link.open(e, r.id)} aria-label={spoken(line)} className={rowClass}><Body line={line} /></a>
}

export function IncomeRow({ income: i, onOpen }: { income: Income; onOpen: () => void }) {
  const line: Line = {
    disc: <Disc color="var(--color-good)"><ArrowDownLeft size={ICON} /></Disc>,
    title: incomeTitle(i), sub: incomeDetails(i), sign: '+',
    amount: i.amount, currency: i.currency, amount_iqd: i.amount_iqd, pending: i.sync_status === 'pending',
  }
  return <button type="button" onClick={onOpen} aria-label={spoken(line)} className={rowClass}><Body line={line} good /></button>
}

export function MoveRow({ move: m, place, onOpen }: { move: Move; place: string; onOpen: () => void }) {
  const Icon = m.type === 'update' ? Scale : m.type === 'to_savings' ? ArrowDownToLine : ArrowUpFromLine
  const line: Line = {
    disc: <Disc><Icon size={ICON} /></Disc>,
    title: moveTitle(m, place), sub: moveDetails(m, place), sign: m.type === 'update' && m.amount > 0 ? '+' : '',
    amount: m.amount, currency: m.currency, amount_iqd: m.amount_iqd, pending: m.sync_status === 'pending',
  }
  return <button type="button" onClick={onOpen} aria-label={spoken(line)} className={rowClass}><Body line={line} /></button>
}
