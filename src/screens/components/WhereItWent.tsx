import { ChevronDown } from 'lucide-react'
import { useLayoutEffect, useRef } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { shortDate } from '../../domain/dates'
import { formatAmount, formatPlain } from '../../domain/money'
import type { Item } from '../../domain/types'
import { CHART } from '../../insights/colors'
import type { Shop, WhereItWent } from '../../insights/shops'
import { AmountText } from './Amount'
import { CategoryDisc } from './discs'
import { mainCategory } from './history-entry'
import { useReceiptLink } from './receipt-link'
import { Parts, RowBody, rowClass } from './Row'
import { RowAmount } from './RowAmount'
import { cardClass, SectionTitle } from './ui'

// The month and the year in Insights share these two sections (insights/shops.ts works them out).

const iqd = (n: number) => formatAmount(n, 'IQD')
const FIRST = 5
const timesWords = (times: number) => (times === 0 ? 'Refund' : times === 1 ? 'once' : `${times} times`)

/** The shops of `period` ('YYYY-MM' or 'YYYY') with their bars, and what the total above has besides them. A tap opens the shop in History. */
export function ByShop({ where: { shops, without_iqd, payments_iqd }, period }: { where: WhereItWent; period: string }) {
  // In the address, so that coming back from a shop further down finds the list open. Another month starts with the first five again.
  const [params, setParams] = useSearchParams()
  const all = params.get('shops') === 'all'
  const list = useRef<HTMLUListElement>(null)
  const closing = useRef(false)
  const toggle = () => {
    closing.current = all
    const next = new URLSearchParams(params)
    if (all) next.delete('shops')
    else next.set('shops', 'all')
    setParams(next, { replace: true })
  }
  // Closing a long list from its end would leave him somewhere further down the page.
  useLayoutEffect(() => {
    if (closing.current && !all) list.current?.scrollIntoView?.({ block: 'nearest' })
    closing.current = false
  }, [all])

  if (!shops.length) return null
  const more = shops.length - FIRST
  const besides = [
    without_iqd !== 0 && `${iqd(Math.abs(without_iqd))} ${without_iqd > 0 ? 'was added' : 'came back'} without a shop`,
    payments_iqd !== 0 && `${iqd(payments_iqd)} went to recurring payments`,
  ].filter(Boolean).join(', and ')
  return (
    <>
      <SectionTitle>By shop</SectionTitle>
      <ul ref={list} aria-label="Spending by shop" className={`${cardClass} scroll-mt-[calc(env(safe-area-inset-top)+48px)] divide-y divide-line overflow-hidden`}>
        {(all ? shops : shops.slice(0, FIRST)).map((s) => (
          <li key={s.name}><ShopRow shop={s} longest={shops[0].total_iqd} to={`/history?shop=${encodeURIComponent(s.name)}&${period.length === 4 ? 'year' : 'month'}=${period}`} /></li>
        ))}
        {more > 0 && (
          <li>
            <button type="button" aria-expanded={all} className="flex min-h-11 w-full items-center justify-center gap-1 text-sm font-medium text-muted active:bg-line" onClick={toggle}>
              {all ? 'Show less' : `${more} more ${more === 1 ? 'shop' : 'shops'}`}
              <ChevronDown size={16} className={all ? 'rotate-180' : ''} aria-hidden="true" />
            </button>
          </li>
        )}
      </ul>
      {besides && <p className="mt-2 px-1 text-xs text-muted"><AmountText>{`${besides}.`}</AmountText></p>}
    </>
  )
}

/** The disc is of what he buys there most, as on the shop's receipts in History. */
function ShopRow({ shop: { name, times, total_iqd, byCategory }, longest, to }: { shop: Shop; longest: number; to: string }) {
  return (
    <Link to={to} className={rowClass}>
      <CategoryDisc category={mainCategory(byCategory)} />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          {/* An Arabic name that is too long is cut at its end, not at its start. */}
          <span dir="auto" className="min-w-0 flex-1 truncate text-left font-medium">{name}</span>
          <RowAmount value={total_iqd} className="font-medium" />
        </span>
        <span className="mt-1 flex items-center gap-2">
          <span aria-hidden="true" className="h-2 flex-1 overflow-hidden rounded-full bg-line">
            {total_iqd > 0 && <span className="block h-full min-w-1 rounded-full" style={{ width: `${(total_iqd / longest) * 100}%`, background: CHART.mark }} />}
          </span>
          <span className="w-16 shrink-0 text-right text-xs tabular-nums text-muted">{timesWords(times)}</span>
        </span>
      </span>
    </Link>
  )
}

/** The largest single things he bought. Each opens its receipt, and Back returns here. */
export function BiggestPurchases({ where: { biggest } }: { where: WhereItWent }) {
  const link = useReceiptLink()
  if (!biggest.length) return null
  return (
    <>
      <SectionTitle>Biggest purchases</SectionTitle>
      <ul aria-label="Biggest purchases" className={`${cardClass} divide-y divide-line overflow-hidden`}>
        {biggest.map((i) => (
          <li key={i.id}><a href={link.hrefTo(i.receipt_id)} onClick={(e) => link.open(e, i.receipt_id)} aria-label={spoken(i)} className={rowClass}><Bought item={i} /></a></li>
        ))}
      </ul>
    </>
  )
}

const details = (i: Item) => [shortDate(i.date, i.date), i.store.trim()].filter(Boolean) // the year stands at the top
const spoken = (i: Item) => [i.item, formatAmount(i.line_total, i.currency), i.currency === 'USD' && iqd(i.amount_iqd), ...details(i)].filter(Boolean).join(', ')

/** As the rows of History: dollars first, with the dinars they were under them. */
function Bought({ item: i }: { item: Item }) {
  return (
    <RowBody disc={<CategoryDisc category={i.category} />} title={i.item} sub={<Parts parts={details(i)} />}>
      <span className="amount shrink-0 text-right tabular-nums">
        <span className="block font-medium">{formatPlain(i.line_total, i.currency)}</span>
        {i.currency === 'USD' && <span className="block text-sm text-muted">{iqd(i.amount_iqd)}</span>}
      </span>
    </RowBody>
  )
}
