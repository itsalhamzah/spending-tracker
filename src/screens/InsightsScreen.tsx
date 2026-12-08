import { useLiveQuery } from 'dexie-react-hooks'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { Link } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { db } from '../db/db'
import { listRecords } from '../db/records'
import { itemsBetween, knownItemNames } from '../db/repo'
import { addMonths, monthLabel, shortDate, weekdayDate } from '../domain/dates'
import { formatAmount, formatPlain } from '../domain/money'
import type { Category } from '../domain/types'
import { CATEGORY_COLORS, CHART, compactNumber } from '../insights/colors'
import { categoryChange, priceMoves } from '../insights/habits'
import { type PricePoint, priceHistory } from '../insights/prices'
import { monthlySummary } from '../insights/summary'
import { Screen } from './components/Screen'
import { cardClass, Field, inputClass, SectionTitle, smallButton } from './components/ui'
import { useToday } from '../hooks/useToday'

const iqd = (n: number) => formatAmount(n, 'IQD')
const axisTick = { fill: CHART.tick, fontSize: 11 }
// Whole days since 1970 for a time axis, so ticks land on dates and not between them.
const dayNumber = (date: string) => Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10)) / 86_400_000
const fromDayNumber = (n: number) => new Date(Math.round(n) * 86_400_000).toISOString().slice(0, 10)

export function InsightsScreen() {
  const today = useToday()
  const thisMonth = today.slice(0, 7)
  const [month, setMonth] = useState(thisMonth)
  // This month and the one before, so each category can show its change.
  const items = useLiveQuery(() => itemsBetween(`${addMonths(month, -1)}-01`, `${month}-31`), [month])
  const moves = useLiveQuery(async () => priceMoves(await db.items.toArray(), month), [month], [])

  const income = useLiveQuery(() => listRecords('income'), [])

  return (
    <Screen title="Insights" action={<Link to="/budgets" className={smallButton}>Budgets</Link>}>
      <div className="mb-4 flex items-center justify-between">
        <button type="button" aria-label="Previous month" className="rounded-lg p-2 text-muted active:bg-line" onClick={() => setMonth(addMonths(month, -1))}>
          <ChevronLeft size={22} aria-hidden="true" />
        </button>
        <span className="font-semibold">{monthLabel(month)}</span>
        <button type="button" aria-label="Next month" className="rounded-lg p-2 text-muted active:bg-line disabled:opacity-30"
          disabled={month >= thisMonth} onClick={() => setMonth(addMonths(month, 1))}>
          <ChevronRight size={22} aria-hidden="true" />
        </button>
      </div>
      {items && income && <MonthView month={month} summary={monthlySummary(items, month, income)} change={categoryChange(items, month)} />}
      {moves.length > 0 && (
        <>
          <SectionTitle>Prices that moved</SectionTitle>
          <ul aria-label="Prices that moved" className={`${cardClass} divide-y divide-line overflow-hidden text-sm`}>
            {moves.map((m) => (
              <li key={`${m.item}|${m.unit}`} className="flex items-center gap-3 px-3 py-2.5">
                <span className="min-w-0 flex-1 truncate font-medium">{m.item}</span>
                <span className="tabular-nums text-muted">{`${formatPlain(m.before, 'IQD')} → ${formatPlain(m.now, 'IQD')}${m.unit === 'pc' ? '' : `/${m.unit}`}`}</span>
                <span className={`w-14 text-right font-medium tabular-nums ${m.pct > 0 ? 'text-orange-300' : 'text-emerald-300'}`}>
                  {`${m.pct > 0 ? '▲' : '▼'}${Math.abs(m.pct)}%`}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-1.5 text-xs text-muted">Latest price this month against the last price before it.</p>
        </>
      )}
      <PriceHistorySection today={today} />
    </Screen>
  )
}

function MonthView({ month, summary, change }: { month: string; summary: ReturnType<typeof monthlySummary>; change: Map<Category, number> }) {
  const label = monthLabel(month)
  const inOut = <p className="mb-1 text-sm text-muted tabular-nums">{`In ${formatPlain(summary.in_iqd, 'IQD')} · Out ${formatPlain(summary.total_iqd, 'IQD')}`}</p>
  if (!summary.byDay.some((d) => d.total_iqd !== 0))
    return <><p className="text-muted">Nothing spent in {label}.</p>{summary.in_iqd !== 0 && inOut}</>

  // Sorted bars rather than a donut: lengths are easier to compare than angles, and every row has room for its label.
  const ranked = summary.byCategory.filter((c) => c.total_iqd > 0)
  const whole = ranked.reduce((sum, c) => sum + c.total_iqd, 0)
  const longest = ranked[0]?.total_iqd ?? 1
  const days = summary.byDay.map((d) => ({ day: Number(d.date.slice(8)), date: d.date, total: d.total_iqd }))

  return (
    <>
      <div aria-label={`Spent in ${label}`} className="mb-1">
        <span className="text-[44px] font-semibold leading-none tracking-tight">{summary.total_iqd.toLocaleString('en-US')}</span>{' '}
        <span className="text-lg text-muted">IQD</span>
      </div>
      {inOut}

      <SectionTitle>By category</SectionTitle>
      <ul aria-label="Spending by category" className={`${cardClass} divide-y divide-line overflow-hidden text-sm`}>
        {ranked.map((c) => {
          const delta = change.get(c.category) ?? 0
          const before = c.total_iqd - delta
          return (
            <li key={c.category}>
              <Link to={`/history?category=${encodeURIComponent(c.category)}&month=${month}`} className="block px-3 py-2.5 active:bg-line">
                <span className="flex items-center gap-2">
                  <span className="flex-1 truncate font-medium">{c.category}</span>
                  <span className="tabular-nums">{iqd(c.total_iqd)}</span>
                  <span className="w-9 text-right tabular-nums text-muted">{Math.round((c.total_iqd / whole) * 100)}%</span>
                </span>
                <span className="mt-1.5 flex items-center gap-2">
                  <span aria-hidden="true" className="h-2 flex-1 overflow-hidden rounded-full bg-line">
                    <span className="block h-full rounded-full" style={{ width: `${(c.total_iqd / longest) * 100}%`, background: CATEGORY_COLORS[c.category] }} />
                  </span>
                  <Change delta={delta} before={before} />
                </span>
              </Link>
            </li>
          )
        })}
      </ul>
      <p className="mt-1.5 text-xs text-muted">Change against the month before. Tap a category to see its purchases.</p>

      <SectionTitle>By day</SectionTitle>
      <div className={`${cardClass} p-3`}>
        <ResponsiveContainer width="100%" height={150} initialDimension={{ width: 320, height: 150 }}>
          <BarChart data={days} margin={{ top: 6, right: 4, bottom: 0, left: 0 }} barCategoryGap={2}>
            <CartesianGrid vertical={false} stroke={CHART.grid} />
            <XAxis dataKey="day" interval={6} tickLine={false} axisLine={{ stroke: CHART.baseline }} tick={axisTick} />
            <YAxis width={40} tickLine={false} axisLine={false} tick={axisTick} tickFormatter={compactNumber} allowDecimals={false} />
            <Tooltip cursor={{ fill: 'rgba(255,255,255,0.06)' }} content={({ active, payload }) =>
              active && payload?.[0] ? <TipBox value={iqd(Number(payload[0].value))} label={weekdayDate(payload[0].payload.date)} /> : null} />
            <Bar dataKey="total" fill={CHART.accent} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
        <TableView summary="Daily amounts">
          <table aria-label="Spending by day" className="w-full text-sm">
            <thead><tr className="text-left text-muted"><th className="py-1 font-medium">Day</th><th className="py-1 text-right font-medium">Amount</th></tr></thead>
            <tbody>
              {days.filter((d) => d.total !== 0).map((d) => (
                <tr key={d.date} className="border-t border-line"><td className="py-1.5">{weekdayDate(d.date)}</td><td className="py-1.5 text-right tabular-nums">{iqd(d.total)}</td></tr>
              ))}
            </tbody>
          </table>
        </TableView>
      </div>
    </>
  )
}

function PriceHistorySection({ today }: { today: string }) {
  const [query, setQuery] = useState('')
  const name = query.trim()
  const names = useLiveQuery(() => knownItemNames(), [], [])
  const matches = useLiveQuery(() => (name ? db.items.where('item').equalsIgnoreCase(name).toArray() : []), [name], [])
  const history = priceHistory(matches, name, today)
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
          <ResponsiveContainer width="100%" height={150} initialDimension={{ width: 320, height: 150 }}>
            <LineChart data={history.points.map((p) => ({ ...p, t: dayNumber(p.date) }))} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid vertical={false} stroke={CHART.grid} />
              {/* Purchases sit at their real dates, so a long gap between them shows as a long gap. */}
              <XAxis dataKey="t" type="number" domain={['dataMin', 'dataMax']} padding={{ left: 12, right: 12 }} tickLine={false}
                axisLine={{ stroke: CHART.baseline }} tick={axisTick} minTickGap={28} allowDecimals={false}
                tickFormatter={(t: number) => shortDate(fromDayNumber(t), today)} />
              <YAxis width={44} tickLine={false} axisLine={false} tick={axisTick} tickFormatter={compactNumber} domain={['auto', 'auto']} />
              <Tooltip cursor={{ stroke: CHART.baseline, strokeWidth: 1 }} content={({ active, payload }) => {
                const p = payload?.[0]?.payload as PricePoint | undefined
                return active && p ? <TipBox value={`${iqd(p.price)}${per}`} label={`${shortDate(p.date, today)}${at(p.store)}`} /> : null
              }} />
              <Line dataKey="price" stroke={CHART.accent} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" isAnimationActive={false}
                dot={{ r: 4, fill: CHART.accent, stroke: CHART.surface, strokeWidth: 2 }}
                activeDot={{ r: 6, fill: CHART.accent, stroke: CHART.surface, strokeWidth: 2 }} />
            </LineChart>
          </ResponsiveContainer>
          <div className="mt-3 space-y-1 text-sm">
            <p>{`Last paid ${iqd(history.last.price)}${per}${at(history.last.store)} on ${shortDate(history.last.date, today)}`}</p>
            {history.cheapest && <p>{`Cheapest in 6 months: ${iqd(history.cheapest.price)}${per}${at(history.cheapest.store)}`}</p>}
            <p className="text-muted">{history.count === 1 ? '1 purchase' : `${history.count} purchases`}</p>
          </div>
          <TableView summary="All purchases">
            <table aria-label={`Purchases of ${name}`} className="w-full text-sm">
              <thead><tr className="text-left text-muted"><th className="py-1 font-medium">Date</th><th className="py-1 font-medium">Store</th><th className="py-1 text-right font-medium">Price{per}</th></tr></thead>
              <tbody>
                {[...history.points].reverse().map((p, i) => (
                  <tr key={i} className="border-t border-line">
                    <td className="py-1.5">{shortDate(p.date, today)}</td><td className="py-1.5">{p.store || '—'}</td>
                    <td className="py-1.5 text-right tabular-nums">{iqd(p.price)}</td>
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

/** "▲12K" or "▼3K" against last month, or "new" when nothing was spent on it then. */
function Change({ delta, before }: { delta: number; before: number }) {
  const cls = 'w-16 shrink-0 text-right text-xs tabular-nums'
  if (before <= 0) return <span className={`${cls} text-muted`}>new</span>
  if (delta === 0) return <span className={`${cls} text-muted`}>same</span>
  const up = delta > 0
  return (
    <span aria-label={`${compactNumber(Math.abs(delta))} ${up ? 'more' : 'less'} than last month`} className={`${cls} ${up ? 'text-orange-300' : 'text-emerald-300'}`}>
      {`${up ? '▲' : '▼'}${compactNumber(Math.abs(delta))}`}
    </span>
  )
}

/** Tooltip: the value leads, the label follows. */
function TipBox({ value, label }: { value: string; label: string }) {
  return (
    <div className="rounded-lg border border-line bg-[#1f1f23] px-2.5 py-1.5 text-xs shadow-lg">
      <div className="font-semibold text-text">{value}</div>
      <div className="text-muted">{label}</div>
    </div>
  )
}

/** The same numbers as the chart above, as a table you can open. */
function TableView({ summary, children }: { summary: string; children: ReactNode }) {
  return (
    <details className="mt-2 text-sm">
      <summary className="cursor-pointer py-1 text-muted">{summary}</summary>
      {children}
    </details>
  )
}
