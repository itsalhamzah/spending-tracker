import { useLiveQuery } from 'dexie-react-hooks'
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'
import { type ReactNode, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { db } from '../db/db'
import { listRecords } from '../db/records'
import { itemsBetween, knownItemNames, paymentsBetween } from '../db/repo'
import { addMonths, monthLabel, shortDate, weekdayDate } from '../domain/dates'
import { formatAmount, formatPlain } from '../domain/money'
import type { Income, Item } from '../domain/types'
import { useCategories } from '../hooks/useCategories'
import { useSettings } from '../hooks/useSettings'
import { CHART, compactNumber } from '../insights/colors'
import { categoryChange, comparedWith, priceMoves } from '../insights/habits'
import { type PricePoint, priceHistory, purchasesOf } from '../insights/prices'
import { type WhereItWent, whereItWent } from '../insights/shops'
import { monthlySummary } from '../insights/summary'
import { unexplainedIn } from '../insights/unexplained'
import { AmountText, BigAmount } from './components/Amount'
import { CategoryDisc } from './components/discs'
import { signedAmount } from './components/saved-toast'
import { MonthOrYear } from './components/MonthOrYear'
import { Screen } from './components/Screen'
import { cardClass, Field, inputClass, secondaryButton, SectionTitle, smallButton } from './components/ui'
import { TripsInPeriod } from './components/TripsInPeriod'
import { BiggestPurchases, ByShop } from './components/WhereItWent'
import { YearView } from './components/YearView'
import { useMonthOrYear } from '../hooks/useMonthOrYear'
import { useToday } from '../hooks/useToday'

const iqd = (n: number) => formatAmount(n, 'IQD')
const MOST_DOTS = 24 // more would touch each other and hide the line; a tap still marks a purchase
const axisTick = { fill: CHART.tick, fontSize: 12 }
// Whole days since 1970 for a time axis, so ticks land on dates and not between them.
const dayNumber = (date: string) => Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10)) / 86_400_000
const fromDayNumber = (n: number) => new Date(Math.round(n) * 86_400_000).toISOString().slice(0, 10)

export function InsightsScreen() {
  const [by, choose] = useMonthOrYear()
  return (
    <Screen title="Insights" action={<Link to="/budgets" className={smallButton}>Budgets</Link>}>
      <MonthOrYear value={by} onChange={choose} />
      {by === 'year' ? <YearView /> : <OneMonth />}
    </Screen>
  )
}

function OneMonth() {
  const today = useToday()
  const thisMonth = today.slice(0, 7)
  // The month is in the address, so coming back from History shows the month he was looking at.
  const [params, setParams] = useSearchParams()
  const asked = params.get('month') ?? ''
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(asked) && asked < thisMonth ? asked : thisMonth
  const setMonth = (m: string) => setParams({ month: m }, { replace: true })
  const data = useLiveQuery(async () => {
    // This month and the one before, so each category can show its change.
    const from = `${addMonths(month, -1)}-01`
    const to = `${month}-31`
    const [items, income, payments, moves] = await Promise.all([itemsBetween(from, to), listRecords('income'), paymentsBetween(from, to), listRecords('moves')])
    return { month, items, income, payments, unexplained: unexplainedIn(month, moves, income), where: whereItWent(items, payments, month) }
  }, [month])
  // Everything ever bought, for the prices: read once, not for each month, and the month above doesn't wait for it.
  const everything = useLiveQuery(() => db.items.toArray(), [])
  const moves = useMemo(() => priceMoves(everything ?? [], month), [everything, month])

  return (
    <>
      <div className="mb-4 flex items-center justify-between">
        <button type="button" aria-label="Previous month" className={arrowClass} onClick={() => setMonth(addMonths(month, -1))}>
          <ChevronLeft size={22} aria-hidden="true" />
        </button>
        <span className="font-semibold">{monthLabel(month)}</span>
        <button type="button" aria-label="Next month" className={arrowClass} disabled={month >= thisMonth} onClick={() => setMonth(addMonths(month, 1))}>
          <ChevronRight size={22} aria-hidden="true" />
        </button>
      </div>
      {data?.month === month && <MonthView month={month} today={today} items={data.items} income={data.income} payments={data.payments} unexplained={data.unexplained} where={data.where} />}
      {data?.month === month && moves.length > 0 && (
        <>
          <SectionTitle>Prices that moved</SectionTitle>
          <ul aria-label="Prices that moved" className={`${cardClass} divide-y divide-line overflow-hidden text-sm`}>
            {moves.map((m) => (
              <li key={`${m.item}|${m.unit}`} className="flex min-h-11 items-center gap-3 px-3 py-2">
                <span className="min-w-0 flex-1 truncate text-base font-medium">{m.item}</span>
                <span className="amount tabular-nums text-muted">{`${formatPlain(m.before, 'IQD')} → ${formatPlain(m.now, 'IQD')}${m.unit === 'pc' ? '' : `/${m.unit}`}`}</span>
                <span className={`w-14 text-right font-medium tabular-nums ${m.pct > 0 ? 'text-warn' : 'text-good'}`}>
                  {`${m.pct > 0 ? '▲' : '▼'}${Math.abs(m.pct)}%`}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-2 px-1 text-xs text-muted">Latest price this month against the last price before it.</p>
        </>
      )}
      {data && everything?.length === 0 && (
        <>
          <p className="mt-2 text-muted">What you add on Home is summed up here by category and by day, and you can look up what an item used to cost.</p>
          <Link to="/" className={`${secondaryButton} mt-4`}>Home</Link>
        </>
      )}
      {data && !!everything?.length && <PriceHistorySection today={today} items={everything} />}
    </>
  )
}

const arrowClass = 'flex h-11 w-11 items-center justify-center rounded-full text-muted active:bg-line disabled:opacity-30'

function MonthView({ month, today, items, income, payments, unexplained, where }: {
  month: string; today: string; items: Item[]; income: Income[]; payments: Set<string>; unexplained: number; where: WhereItWent
}) {
  const { hideAmounts } = useSettings()
  const categories = useCategories()
  const label = monthLabel(month)
  const summary = monthlySummary(items, month, income)
  const change = categoryChange(items, month, today)
  const against = comparedWith(month, today)
  const inOut = (summary.in_iqd !== 0 || summary.total_iqd !== 0) && (
    <p className="mt-1.5 text-sm text-muted tabular-nums">
      In <span className="amount">{formatPlain(summary.in_iqd, 'IQD')}</span> · Out <span className="amount">{formatPlain(summary.total_iqd, 'IQD')}</span>
    </p>
  )
  const gap = unexplained !== 0 && (
    <Link to={`/history?kind=moves&month=${month}`} className={`${cardClass} mt-3 flex min-h-11 items-center gap-3 px-3 py-2 active:bg-line`}>
      <span className="min-w-0 flex-1">
        <span className="block font-medium">Unexplained</span>
        <span className="block text-sm text-muted">{unexplained < 0 ? 'Gone, but not written down' : 'More than was written down'}</span>
      </span>
      <span className={`amount font-medium tabular-nums ${unexplained < 0 ? 'text-warn' : ''}`}>{signedAmount(unexplained, 'IQD')}</span>
    </Link>
  )
  if (!summary.byDay.some((d) => d.total_iqd !== 0))
    return <><p className="text-muted">Nothing spent in {label}.</p>{inOut}{gap}</>

  // Sorted bars rather than a donut: lengths are easier to compare than angles, and every row has room for its label.
  // A category with more refunded than spent comes last, without a bar.
  const ranked = summary.byCategory
  const whole = ranked.reduce((sum, c) => sum + Math.max(0, c.total_iqd), 0)
  const longest = ranked[0]?.total_iqd ?? 1
  // Rent on one day would press every other day flat, so recurring payments are left out of the days.
  const days = monthlySummary(items.filter((i) => !payments.has(i.receipt_id)), month).byDay
    .map((d) => ({ day: Number(d.date.slice(8)), date: d.date, total: d.total_iqd }))
  const paid = summary.total_iqd - days.reduce((sum, d) => sum + d.total, 0)

  return (
    <>
      {/* Home shows the month without payments, so this figure says that it has them. */}
      <p className="mb-1 text-sm text-muted">Spent, with payments</p>
      <div aria-label={`Spent in ${label}`}><BigAmount value={summary.total_iqd} /></div>
      {inOut}
      {gap}

      <SectionTitle>By category</SectionTitle>
      <ul aria-label="Spending by category" className={`${cardClass} divide-y divide-line overflow-hidden`}>
        {ranked.map((c) => {
          const delta = change.get(c.category) ?? 0
          const before = c.total_iqd - delta
          return (
            <li key={c.category}>
              <Link to={`/history?category=${encodeURIComponent(c.category)}&month=${month}`} className="flex min-h-[60px] items-center gap-3 px-3 py-2 active:bg-line">
                <CategoryDisc category={c.category} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline gap-2">
                    <span className="min-w-0 flex-1 truncate font-medium">{categories.of(c.category).name}</span>
                    <span className="amount font-medium tabular-nums">{formatPlain(c.total_iqd, 'IQD')}<span className="sr-only"> IQD</span></span>
                    <span className="w-10 text-right text-sm tabular-nums text-muted">{c.total_iqd > 0 && `${Math.round((c.total_iqd / whole) * 100)}%`}</span>
                  </span>
                  <span className="mt-1 flex items-center gap-2">
                    <span aria-hidden="true" className="h-2 flex-1 overflow-hidden rounded-full bg-line">
                      {c.total_iqd > 0 && <span className="block h-full min-w-1 rounded-full" style={{ width: `${(c.total_iqd / longest) * 100}%`, background: categories.of(c.category).color }} />}
                    </span>
                    <Change delta={delta} before={before} against={against} />
                  </span>
                </span>
              </Link>
            </li>
          )
        })}
      </ul>
      <p className="mt-2 px-1 text-xs text-muted">Against {against}. Tap a category to see its purchases.</p>

      <ByShop where={where} period={month} />
      <BiggestPurchases where={where} />
      <TripsInPeriod period={month} />

      <SectionTitle>By day</SectionTitle>
      {paid !== 0 && <p className="-mt-1 mb-2 text-sm text-muted"><AmountText>{`Without recurring payments (${iqd(paid)}).`}</AmountText></p>}
      {days.some((d) => d.total !== 0) && (
        <div className={`${cardClass} p-3`}>
          <ResponsiveContainer width="100%" height={160} initialDimension={{ width: 320, height: 160 }}>
            <BarChart data={days} margin={{ top: 6, right: 4, bottom: 0, left: 0 }} barCategoryGap={2}>
              <CartesianGrid vertical={false} stroke={CHART.grid} />
              <XAxis dataKey="day" interval={6} tickLine={false} axisLine={{ stroke: CHART.baseline }} tick={axisTick} />
              {/* Hidden amounts leave the axis empty: not every browser can blur the text of a chart. */}
              <YAxis width={44} tickLine={false} axisLine={false} tick={hideAmounts ? false : axisTick} tickFormatter={compactNumber} allowDecimals={false} />
              <Tooltip cursor={{ fill: 'rgba(255,255,255,0.06)' }} content={({ active, payload }) =>
                active && payload?.[0] ? <TipBox value={iqd(Number(payload[0].value))} label={weekdayDate(payload[0].payload.date)} /> : null} />
              <Bar dataKey="total" fill={CHART.mark} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
          <TableView summary="Daily amounts">
            <table aria-label="Spending by day" className="w-full text-sm">
              <thead><tr className="text-left text-muted"><th className="py-1 font-medium">Day</th><th className="py-1 text-right font-medium">Amount</th></tr></thead>
              <tbody>
                {days.filter((d) => d.total !== 0).map((d) => (
                  <tr key={d.date} className="border-t border-line"><td className="py-1.5">{weekdayDate(d.date)}</td><td className="amount py-1.5 text-right tabular-nums">{iqd(d.total)}</td></tr>
                ))}
              </tbody>
            </table>
          </TableView>
        </div>
      )}
    </>
  )
}

function PriceHistorySection({ today, items }: { today: string; items: Item[] }) {
  const { hideAmounts } = useSettings()
  const [query, setQuery] = useState('')
  const name = query.trim()
  const names = useLiveQuery(() => knownItemNames(), [], [])
  const history = useMemo(() => priceHistory(name ? purchasesOf(name, items) : [], name, today), [name, items, today])
  const per = history.unit ? `/${history.unit}` : ''
  const at = (store: string) => (store ? ` at ${store}` : '')

  return (
    <>
      <SectionTitle>Price history</SectionTitle>
      <Field label="Item">
        <input className={inputClass} list="insight-item-names" placeholder="Search an item, like Tomato" value={query}
          autoCapitalize="words" onChange={(e) => setQuery(e.target.value)} />
      </Field>
      <datalist id="insight-item-names">{names.map((n) => <option key={n} value={n} />)}</datalist>

      {name && history.count === 0 && <p className="mt-3 text-sm text-muted">No purchases of "{name}" yet.</p>}
      {history.last && (
        <div className={`${cardClass} mt-3 p-3`}>
          <ResponsiveContainer width="100%" height={160} initialDimension={{ width: 320, height: 160 }}>
            <LineChart data={history.points.map((p) => ({ ...p, t: dayNumber(p.date) }))} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid vertical={false} stroke={CHART.grid} />
              {/* Purchases sit at their real dates, so a long gap between them shows as a long gap. */}
              <XAxis dataKey="t" type="number" domain={['dataMin', 'dataMax']} padding={{ left: 12, right: 12 }} tickLine={false}
                axisLine={{ stroke: CHART.baseline }} tick={axisTick} minTickGap={28} allowDecimals={false}
                tickFormatter={(t: number) => shortDate(fromDayNumber(t), today)} />
              <YAxis width={44} tickLine={false} axisLine={false} tick={hideAmounts ? false : axisTick} tickFormatter={compactNumber} domain={['auto', 'auto']} />
              <Tooltip cursor={{ stroke: CHART.baseline, strokeWidth: 1 }} content={({ active, payload }) => {
                const p = payload?.[0]?.payload as PricePoint | undefined
                return active && p ? <TipBox value={`${iqd(p.price)}${per}`} label={`${shortDate(p.date, today)}${at(p.store)}`} /> : null
              }} />
              <Line dataKey="price" stroke={CHART.mark} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" isAnimationActive={false}
                dot={history.points.length <= MOST_DOTS && { r: 4, fill: CHART.mark, stroke: CHART.surface, strokeWidth: 2 }}
                activeDot={{ r: 6, fill: CHART.mark, stroke: CHART.surface, strokeWidth: 2 }} />
            </LineChart>
          </ResponsiveContainer>
          <div className="mt-3 space-y-1 text-sm">
            <p><AmountText>{`Last paid ${iqd(history.last.price)}${per}${at(history.last.store)} on ${shortDate(history.last.date, today)}`}</AmountText></p>
            {history.cheapest && <p><AmountText>{`Cheapest in 6 months: ${iqd(history.cheapest.price)}${per}${at(history.cheapest.store)}`}</AmountText></p>}
            <p className="text-muted">{history.count === 1 ? '1 purchase' : `${history.count} purchases`}</p>
          </div>
          <TableView summary="All purchases">
            <table aria-label={`Purchases of ${name}`} className="w-full text-sm">
              <thead><tr className="text-left text-muted"><th className="py-1 font-medium">Date</th><th className="py-1 font-medium">Store</th><th className="py-1 text-right font-medium">Price{per}</th></tr></thead>
              <tbody>
                {[...history.points].reverse().map((p, i) => (
                  <tr key={i} className="border-t border-line">
                    <td className="py-1.5">{shortDate(p.date, today)}</td><td className="py-1.5">{p.store || '—'}</td>
                    <td className="amount py-1.5 text-right tabular-nums">{iqd(p.price)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableView>
        </div>
      )}
    </>
  )
}

/** "▲12K" or "▼3K" against the same days of last month, or "new" when nothing was spent on it then. */
function Change({ delta, before, against }: { delta: number; before: number; against: string }) {
  const cls = 'w-16 shrink-0 text-right text-xs tabular-nums'
  if (before <= 0) return <span className={`${cls} text-muted`}>new</span>
  if (delta === 0) return <span className={`${cls} text-muted`}>same</span>
  const up = delta > 0
  return (
    <span aria-label={`${iqd(Math.abs(delta))} ${up ? 'more' : 'less'} than ${against}`} className={`amount ${cls} ${up ? 'text-warn' : 'text-good'}`}>
      {`${up ? '▲' : '▼'}${compactNumber(Math.abs(delta))}`}
    </span>
  )
}

/** Tooltip: the value leads, the label follows. */
function TipBox({ value, label }: { value: string; label: string }) {
  return (
    <div className="rounded-xl border border-line bg-raised px-3 py-2 text-xs shadow-lg">
      <div className="amount font-semibold text-text">{value}</div>
      <div className="text-muted">{label}</div>
    </div>
  )
}

/** The same numbers as the chart above, as a table you can open. */
function TableView({ summary, children }: { summary: string; children: ReactNode }) {
  return (
    <details className="group -mb-2 mt-1 text-sm">
      <summary className="flex min-h-11 cursor-pointer items-center gap-1.5 text-muted">
        {summary}<ChevronDown size={16} aria-hidden="true" className="group-open:rotate-180" />
      </summary>
      {children}
    </details>
  )
}
