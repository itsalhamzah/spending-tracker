import { useLiveQuery } from 'dexie-react-hooks'
import { memo } from 'react'
import { Link, useParams } from 'react-router-dom'
import { db } from '../db/db'
import { monthLabel, shortDate } from '../domain/dates'
import { formatAmount, formatPlain } from '../domain/money'
import type { Receipt, Recurring } from '../domain/types'
import { byYear, pastPayments, usualAmount } from '../money/past-payments'
import { AmountText } from './components/Amount'
import { type ReceiptLink, useReceiptLink } from './components/receipt-link'
import { Screen } from './components/Screen'
import { cardClass, secondaryButton } from './components/ui'

const BACK = { to: '/payments', label: 'Payments' }

/** Everything ever paid for one regular payment, by year, newest first. Each line opens its receipt. */
export function PastPaymentsScreen() {
  const { id = '' } = useParams()
  const link = useReceiptLink()
  const data = useLiveQuery(async () => {
    const [payment, receipts] = await Promise.all([db.recurring.get(id), pastPayments(id)])
    return { payment: payment?.deleted ? undefined : payment, receipts }
  }, [id])

  if (!data) return <Screen title="Payments" back={BACK} />
  const { payment, receipts } = data
  if (!payment)
    return (
      <Screen title="Payments" back={BACK}>
        <p className="text-muted">This payment isn't here any more. What was paid is still in History.</p>
        <Link to="/history" className={`${secondaryButton} mt-4`}>History</Link>
      </Screen>
    )

  const n = receipts.length
  const usual = payment.varies ? usualAmount(receipts) : null
  return (
    <Screen title={payment.name} back={BACK}>
      {n === 0 ? <p className="text-muted">Nothing paid yet. Each time you tap Paid on Home, it is listed here.</p> : (
        <p aria-label="In short" className="mb-4 px-1 text-sm text-muted">
          {`${n} ${n === 1 ? 'payment' : 'payments'} since ${monthLabel(receipts[n - 1].date.slice(0, 7))}`}
          {usual && <>. <AmountText>{`About ${formatAmount(usual.amount, usual.currency)} each time${n > usual.count ? `, over the last ${usual.count}` : ''}`}</AmountText></>}
        </p>
      )}
      {byYear(receipts).map(({ year, receipts: rows, total }) => (
        <section key={year} aria-label={year} className="mb-6">
          <div className="mb-2 flex items-baseline justify-between gap-3 px-1">
            <h2 className="font-semibold">{year}</h2>
            <span aria-label="Paid this year" className="amount text-sm tabular-nums text-muted">{formatAmount(total.amount, total.currency)}</span>
          </div>
          <ul className={`${cardClass} divide-y divide-line overflow-hidden`}>
            {rows.map((r) => <li key={r.id}><PaidRow receipt={r} payment={payment} link={link} /></li>)}
          </ul>
        </section>
      ))}
    </Screen>
  )
}

const PaidRow = memo(function PaidRow({ receipt: r, payment, link }: { receipt: Receipt; payment: Recurring; link: ReceiptLink }) {
  const date = shortDate(r.date, r.date) // the year stands above
  const more = [r.items_total < 0 && 'Refund', r.note !== (payment.note ?? '') && r.note, r.sync_status === 'pending' && 'Waiting to sync'].filter(Boolean).join(' · ')
  return (
    <a href={link.hrefTo(r.id)} onClick={(e) => link.open(e, r.id)} aria-label={[`${date} ${r.date.slice(0, 4)}`, formatAmount(r.items_total, r.currency), more].filter(Boolean).join(', ')}
      className="flex min-h-12 items-center gap-3 px-3 py-2 active:bg-line">
      <span className="shrink-0 font-medium">{date}</span>
      <bdi className="min-w-0 flex-1 truncate text-sm text-muted">{more}</bdi>
      <span className="amount shrink-0 tabular-nums">{formatPlain(r.items_total, r.currency)}</span>
    </a>
  )
})
