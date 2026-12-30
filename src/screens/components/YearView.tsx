import { useLiveQuery } from 'dexie-react-hooks'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { type ReactNode, useMemo } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { db } from '../../db/db'
import { listRecords } from '../../db/records'
import { itemsBetween, paymentsBetween } from '../../db/repo'
import { shortDate } from '../../domain/dates'
import { formatAmount, formatPlain } from '../../domain/money'
import { useCategories } from '../../hooks/useCategories'
import { useSettings } from '../../hooks/useSettings'
import { useToday } from '../../hooks/useToday'
import { CHART, compactNumber } from '../../insights/colors'
import { whereItWent } from '../../insights/shops'
import {
  comparedYear, everyYear, type MoneyRecords, moneyByMonth, monthName, monthsOf, neededFrom, totalMoney, type YearMoney, yearMoney, yearOf, type YearRow, type YearSpending, yearSpending,
} from '../../insights/year'
import { incomeByKind, type KindTotal } from '../../money/income-kinds'
import { AmountText, BigAmount } from './Amount'
import { CameIn } from './CameIn'
import { ChartTable, ChartTip } from './ChartParts'
import { CategoryDisc } from './discs'
import { signedAmount } from './saved-toast'
import { cardClass, secondaryButton, SectionTitle } from './ui'
import { BiggestPurchases, ByShop } from './WhereItWent'
import { TripsInPeriod } from './TripsInPeriod'

const iqd = (n: number) => formatAmount(n, 'IQD')
const axisTick = { fill: CHART.tick, fontSize: 12 }
const LAST_YEAR = '#64646e' // the quiet neighbour of CHART.mark
const AXIS = 44 // the width of the amounts beside a chart
const RIGHT = 4
const letterOf = (month: string) => monthName(month)[0]
const percent = (share: number) => `${Math.round(share * 100)}%`
const arrowClass = 'flex h-11 w-11 items-center justify-center rounded-full text-muted active:bg-line disabled:opacity-30'

/** A figure in a list: "IQD" is only heard, as everywhere in rows. */
const Plain = ({ value, sign = '' }: { value: number; sign?: string }) => <span className="amount tabular-nums">{sign}{formatPlain(value, 'IQD')}<span className="sr-only"> IQD</span></span>

const NotKnown = () => <span className="text-muted"><span aria-hidden="true">–</span><span className="sr-only">not known</span></span>

export function YearView() {
  const today = useToday()
  const thisYear = yearOf(today)
  const [params, setParams] = useSearchParams()
  const asked = params.get('year') ?? ''
  const year = /^\d{4}$/.test(asked) && Number(asked) < thisYear ? Number(asked) : thisYear
  const setYear = (y: number) => setParams({ year: String(y) }, { replace: true })

  // Three years of purchases are read quickly. Until they are here, the year before stays on screen instead of a gap.
  const shown = useLiveQuery(async () => {
    const [items, income, moves, first, payments] = await Promise.all([
      itemsBetween(neededFrom(year), `${year}-12-31`), listRecords('income'), listRecords('moves'), db.items.orderBy('date').first(),
      paymentsBetween(`${year}-01-01`, `${year}-12-31`),
    ])
    const dates = [first, income[income.length - 1]].flatMap((r) => (r ? [r.date] : []))
    return {
      spending: yearSpending(items, year, today), money: yearMoney(moneyByMonth(items, income, moves), year),
      kinds: incomeByKind(income, monthsOf(year)),
      where: whereItWent(items, payments, String(year)),
      firstYear: dates.length ? yearOf(dates.sort()[0]) : null,
    }
  }, [year, today])
  // Everything there is, for the sections below: read once, after the year above is on screen.
  const ready = shown !== undefined
  const all = useLiveQuery(async () => {
    if (!ready) return undefined
    const [items, income, moves, receipts, savings, debts] = await Promise.all([
      db.items.toArray(), listRecords('income'), listRecords('moves'), db.receipts.toArray(), listRecords('savings'), listRecords('debts'),
    ])
    return { months: moneyByMonth(items, income, moves), records: { income, moves, receipts, savings, debts } }
  }, [ready])
  const years = useMemo(() => (all ? everyYear(all.months, today) : []), [all, today])

  if (!shown) return null
  const { spending, money, kinds, where, firstYear } = shown
  if (firstYear === null)
    return (
      <>
        <p className="mt-2 text-muted">What you add on Home is summed up here by month and by category.</p>
        <Link to="/" className={`${secondaryButton} mt-4`}>Home</Link>
      </>
    )
  return (
    <>
      <div className="mb-4 flex items-center justify-between">
        <button type="button" aria-label="Previous year" className={arrowClass} disabled={year <= firstYear} onClick={() => setYear(year - 1)}>
          <ChevronLeft size={22} aria-hidden="true" />
        </button>
        <span className="font-semibold tabular-nums">{year}</span>
        <button type="button" aria-label="Next year" className={arrowClass} disabled={year >= thisYear} onClick={() => setYear(year + 1)}>
          <ChevronRight size={22} aria-hidden="true" />
        </button>
      </div>
      <Spent spending={spending} today={today} />
      <InAndOut money={money} kinds={kinds} year={spending.year} current={spending.year === thisYear} />
      <ByCategory spending={spending} today={today} />
      <ByShop where={where} period={String(spending.year)} />
      <BiggestPurchases where={where} />
      <TripsInPeriod period={String(spending.year)} />
      {all && <TotalMoney records={all.records} year={spending.year} today={today} />}
      {years.length >= 3 && <EveryYear years={years} thisYear={thisYear} />}
    </>
  )
}

/** What the total is set against, in words. */
function comparison({ year, change_iqd, lateStart }: YearSpending, today: string): string | null {
  const last = comparedYear(year, today)
  if (lateStart) return `${year - 1} starts on ${shortDate(lateStart, lateStart)} here, so it isn't compared.`
  if (change_iqd === null) return null
  return change_iqd === 0 ? `The same as ${last}` : `${iqd(Math.abs(change_iqd))} ${change_iqd > 0 ? 'more' : 'less'} than ${last}`
}

function Spent({ spending, today }: { spending: YearSpending; today: string }) {
  const { hideAmounts } = useSettings()
  const navigate = useNavigate()
  const { year, total_iqd, months, hasBefore, startsOn, lateStart } = spending
  const against = comparison(spending, today)
  const thisMonth = today.slice(0, 7)
  const current = months.find((m) => m.month === thisMonth)
  // The months before the first entry weren't free: nothing is known of them.
  const known = (month: string) => month <= thisMonth && !(startsOn && month < startsOn.slice(0, 7))
  const knownBefore = (month: string) => hasBefore && !(lateStart && month.slice(5) < lateStart.slice(5, 7))
  const spent = months.some((m) => m.total_iqd !== 0)
  if (!spent && !hasBefore) return <p className="text-muted">Nothing spent in {year}.</p>
  const tapped = (x: number, chart: DOMRect) => {
    const slot = Math.floor(((x - chart.left - AXIS) / (chart.width - AXIS - RIGHT)) * 12)
    const month = months[slot]?.month
    if (month && month <= thisMonth) void navigate(`/insights?month=${month}`)
  }
  const day = Number(today.slice(8))
  // On the last day of a month nothing is cut off, except in a leap year's February.
  const cutOff = current && hasBefore && day < new Date(year - 1, Number(thisMonth.slice(5)), 0).getDate()

  return (
    <>
      {/* The same words as the month: payments are in this figure. */}
      <p className="mb-1 text-sm text-muted">{`Spent${startsOn ? ` since ${shortDate(startsOn, startsOn)}` : current ? ' so far' : ''}, with payments`}</p>
      <div aria-label={`Spent in ${year}`}><BigAmount value={total_iqd} /></div>
      {against && <p className="mt-1.5 text-sm text-muted"><AmountText>{against}</AmountText></p>}

      <div className="flex items-baseline justify-between gap-3">
        <SectionTitle>By month</SectionTitle>
        {hasBefore && (
          <p className="flex items-center gap-3 text-xs text-muted">
            {[[year, CHART.mark], [year - 1, LAST_YEAR]].map(([y, color]) => (
              <span key={y} className="flex items-center gap-1.5"><span aria-hidden="true" className="h-2.5 w-2.5 rounded-sm" style={{ background: String(color) }} />{y}</span>
            ))}
          </p>
        )}
      </div>
      <div className={`${cardClass} p-3`}>
        {/* A finger goes past the chart to this box: a tooltip that appears under it would make an iPhone ask for a second tap.
            The table below has the same months as links. */}
        <div className="cursor-pointer" onClick={(e) => tapped(e.clientX, e.currentTarget.getBoundingClientRect())}>
          <ResponsiveContainer width="100%" height={176} initialDimension={{ width: 320, height: 176 }} className="pointer-coarse:pointer-events-none">
            <BarChart data={months} margin={{ top: 6, right: RIGHT, bottom: 0, left: 0 }} barGap={2} barCategoryGap="20%">
              <CartesianGrid vertical={false} stroke={CHART.grid} />
              <XAxis dataKey="month" interval={0} tickLine={false} axisLine={{ stroke: CHART.baseline }} tick={axisTick} tickFormatter={letterOf} />
              {/* Hidden amounts leave the axis empty: not every browser can blur the text of a chart. */}
              <YAxis width={AXIS} tickLine={false} axisLine={false} tick={hideAmounts ? false : axisTick} tickFormatter={compactNumber} allowDecimals={false} />
              <Tooltip cursor={{ fill: 'rgba(255,255,255,0.06)', stroke: 'none' }} content={({ active, payload }) => {
                const m = payload?.[0]?.payload as YearSpending['months'][number] | undefined
                if (!active || !m) return null
                return <ChartTip title={monthName(m.month)} rows={[
                  ...(known(m.month) ? [{ value: iqd(m.total_iqd), label: `${year}`, color: CHART.mark }] : []),
                  ...(knownBefore(m.month) ? [{ value: iqd(m.before_iqd), label: `${year - 1}`, color: LAST_YEAR }] : []),
                ]} />
              }} />
              {hasBefore && <Bar dataKey="before_iqd" fill={LAST_YEAR} radius={[2, 2, 0, 0]} maxBarSize={12} isAnimationActive={false} />}
              <Bar dataKey="total_iqd" fill={CHART.mark} radius={hasBefore ? [2, 2, 0, 0] : [4, 4, 0, 0]} maxBarSize={hasBefore ? 12 : 20} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </div>
        <ChartTable summary="Monthly amounts">
          <table aria-label="Spending by month" className="w-full">
            <thead>
              <tr className="text-left text-muted">
                <th className="py-1 font-medium">Month</th>
                {hasBefore && <th className="py-1 text-right font-medium">{year - 1}</th>}
                <th className="py-1 text-right font-medium">{year}</th>
              </tr>
            </thead>
            <tbody>
              {months.filter((m) => m.month <= thisMonth).map((m) => (
                <tr key={m.month} className="border-t border-line">
                  <td><Link to={`/insights?month=${m.month}`} className="flex min-h-11 items-center gap-0.5 active:opacity-70">{monthName(m.month)}<ChevronRight size={14} className="text-muted" aria-hidden="true" /></Link></td>
                  {hasBefore && <td className="text-right text-muted">{knownBefore(m.month) ? <Plain value={m.before_iqd} /> : <NotKnown />}</td>}
                  <td className="text-right">{known(m.month) ? <Plain value={m.total_iqd} /> : <NotKnown />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ChartTable>
      </div>
      <p className="mt-2 px-1 text-xs text-muted">
        {cutOff && `${monthName(thisMonth)} counts ${day === 1 ? 'only the 1st' : `days 1–${day}`} in both years. `}Tap a month to open it.
      </p>
    </>
  )
}

function InAndOut({ money, kinds, year, current }: { money: YearMoney; kinds: KindTotal[]; year: number; current: boolean }) {
  const { in_iqd, out_iqd, unexplained_iqd, kept_iqd, share, since, unexplainedBefore_iqd } = money
  if (in_iqd === 0 && out_iqd === 0 && unexplained_iqd === 0) return null
  const notes = [
    unexplained_iqd !== 0 && kept_iqd !== null && `Unexplained money counts as ${unexplained_iqd < 0 ? 'not kept' : 'kept'}.`,
    since && `Counted from ${monthName(since)}, the first month with money in.`,
    unexplainedBefore_iqd !== 0 && `Unexplained before that: ${signedAmount(unexplainedBefore_iqd, 'IQD')}.`,
    kept_iqd === null && `No money in was recorded in ${year}${current ? ' yet' : ''}, so what you kept isn't known.`,
  ].filter(Boolean)
  return (
    <>
      <SectionTitle>In and out</SectionTitle>
      <dl aria-label="Money in and out" className={`${cardClass} divide-y divide-line px-3`}>
        <CameIn name="In" total_iqd={in_iqd} kinds={kinds} />
        <Line name="Out"><Plain value={out_iqd} /></Line>
        {unexplained_iqd !== 0 && (
          <Line name="Unexplained" sub={unexplained_iqd < 0 ? 'Gone, but not written down' : 'More than was written down'}>
            <span className={unexplained_iqd < 0 ? 'text-warn' : ''}><Plain value={unexplained_iqd} sign={unexplained_iqd > 0 ? '+' : ''} /></span>
          </Line>
        )}
        {kept_iqd !== null && (
          <Line name="Kept" sub={share !== null ? `${percent(share)} of what came in` : kept_iqd < 0 ? 'More went than came in' : undefined}>
            <span className={kept_iqd < 0 ? 'text-warn' : ''}><Plain value={kept_iqd} /></span>
          </Line>
        )}
      </dl>
      {notes.length > 0 && <p className="mt-2 px-1 text-xs text-muted"><AmountText>{notes.join(' ')}</AmountText></p>}
    </>
  )
}

function Line({ name, sub, children }: { name: string; sub?: string; children: ReactNode }) {
  return (
    <div className="flex min-h-11 items-center justify-between gap-3 py-2">
      <dt className="min-w-0">
        <span className="block font-medium">{name}</span>
        {sub && <span className="block text-sm text-muted">{sub}</span>}
      </dt>
      <dd className="shrink-0 font-medium">{children}</dd>
    </div>
  )
}

function ByCategory({ spending, today }: { spending: YearSpending; today: string }) {
  const { year, byCategory, change_iqd } = spending
  const categories = useCategories()
  if (!byCategory.length) return null
  const compared = change_iqd !== null
  const whole = byCategory.reduce((sum, c) => sum + Math.max(0, c.total_iqd), 0)
  const longest = byCategory[0].total_iqd
  return (
    <>
      <SectionTitle>By category</SectionTitle>
      <ul aria-label="Spending by category" className={`${cardClass} divide-y divide-line overflow-hidden`}>
        {byCategory.map((c) => (
          <li key={c.category}>
            <Link to={`/history?category=${encodeURIComponent(c.category)}&year=${year}`} className="flex min-h-[60px] items-center gap-3 px-3 py-2 active:bg-line">
              <CategoryDisc category={c.category} />
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline gap-2">
                  <span className="min-w-0 flex-1 truncate font-medium">{categories.of(c.category).name}</span>
                  <span className="font-medium"><Plain value={c.total_iqd} /></span>
                  <span className="w-10 text-right text-sm tabular-nums text-muted">{c.total_iqd > 0 && percent(c.total_iqd / whole)}</span>
                </span>
                <span className="mt-1 flex items-center gap-2">
                  <span aria-hidden="true" className="h-2 flex-1 overflow-hidden rounded-full bg-line">
                    {c.total_iqd > 0 && <span className="block h-full min-w-1 rounded-full" style={{ width: `${(c.total_iqd / longest) * 100}%`, background: categories.of(c.category).color }} />}
                  </span>
                  {compared && <Change now={c.total_iqd} before={c.before_iqd} against={comparedYear(year, today)} />}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <p className="mt-2 px-1 text-xs text-muted">{compared && `Against ${comparedYear(year, today)}. `}Tap a category to see its purchases.</p>
    </>
  )
}

/** "▲1.2M" or "▼300K" against last year, or "new" when nothing was spent on it then. */
function Change({ now, before, against }: { now: number; before: number; against: string }) {
  const cls = 'w-16 shrink-0 text-right text-xs tabular-nums'
  if (before <= 0) return <span className={`${cls} text-muted`}>new</span>
  if (now === before) return <span className={`${cls} text-muted`}>same</span>
  const up = now > before
  const by = Math.abs(now - before)
  return (
    <span className={`amount ${cls} ${up ? 'text-warn' : 'text-good'}`}>
      <span aria-hidden="true">{`${up ? '▲' : '▼'}${compactNumber(by)}`}</span>
      <span className="sr-only">{`${iqd(by)} ${up ? 'more' : 'less'} than ${against}`}</span>
    </span>
  )
}

function TotalMoney({ records, year, today }: { records: MoneyRecords; year: number; today: string }) {
  const { hideAmounts, usdToIqd } = useSettings()
  const ends = useMemo(() => totalMoney(records, year, today, usdToIqd), [records, year, today, usdToIqd])
  const known = ends.flatMap((e) => (e.total_iqd === null ? [] : [{ month: e.month, total: e.total_iqd }]))
  if (!known.length)
    return (
      <>
        <SectionTitle>Total money</SectionTitle>
        <p className="-mt-1 text-sm text-muted">{`Not known for ${year}: what you had wasn't entered yet.`}</p>
      </>
    )
  const first = known[0]
  const last = known[known.length - 1]
  const thisMonth = today.slice(0, 7)
  const endOf = (month: string) => (yearOf(month) < year || month.endsWith('-12') ? `the end of ${yearOf(month)}` : `the end of ${monthName(month)}`)
  const diff = last.total - first.total
  const notes = [
    first.month !== ends[0].month && `Not known before ${monthName(first.month)}.`,
    records.moves.some((m) => m.type === 'update' && yearOf(m.date) === year) && 'A balance you entered or corrected counts from that day.',
    records.savings.some((p) => p.currency === 'USD') && (usdToIqd ? `Dollars count at today's rate, ${iqd(usdToIqd)}, in every month.` : `Dollars aren't counted: set the rate in Settings.`),
  ].filter(Boolean)
  return (
    <>
      <SectionTitle>Total money</SectionTitle>
      <p className="-mt-1 mb-2 text-sm text-muted">
        <AmountText>{`${iqd(last.total)} ${last.month === thisMonth ? 'now' : `at ${endOf(last.month)}`}`}</AmountText>
        {first !== last && diff !== 0 && <AmountText>{`, ${iqd(Math.abs(diff))} ${diff > 0 ? 'more' : 'less'} than at ${endOf(first.month)}`}</AmountText>}
      </p>
      <div className={`${cardClass} p-3`}>
        <ResponsiveContainer width="100%" height={160} initialDimension={{ width: 320, height: 160 }}>
          <AreaChart data={ends} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke={CHART.grid} />
            <XAxis dataKey="month" interval={0} tickLine={false} axisLine={{ stroke: CHART.baseline }} tick={axisTick} tickFormatter={letterOf} padding={{ left: 8, right: 4 }} />
            <YAxis width={AXIS} tickLine={false} axisLine={false} tick={hideAmounts ? false : axisTick} tickFormatter={compactNumber} allowDecimals={false} />
            <Tooltip cursor={{ stroke: CHART.baseline, strokeWidth: 1 }} content={({ active, payload }) => {
              const e = payload?.[0]?.payload as (typeof ends)[number] | undefined
              if (!active || !e || e.total_iqd === null) return null
              return <ChartTip title={e.month === thisMonth ? 'Now' : `End of ${monthName(e.month)} ${yearOf(e.month)}`} rows={[{ value: iqd(e.total_iqd) }]} />
            }} />
            <Area dataKey="total_iqd" stroke={CHART.mark} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" fill={CHART.mark} fillOpacity={0.1}
              isAnimationActive={false} activeDot={{ r: 6, fill: CHART.mark, stroke: CHART.surface, strokeWidth: 2 }}
              // Only the newest figure has a dot: the one the sentence above starts with.
              dot={({ cx, cy, index }) => (ends[index]?.month === last.month
                ? <circle key={index} cx={cx} cy={cy} r={4} fill={CHART.mark} stroke={CHART.surface} strokeWidth={2} /> : <g key={index} />)} />
          </AreaChart>
        </ResponsiveContainer>
        <ChartTable summary="Month ends">
          <table aria-label="Total money by month" className="w-full">
            <thead><tr className="text-left text-muted"><th className="py-1 font-medium">End of</th><th className="py-1 text-right font-medium">Total</th></tr></thead>
            <tbody>
              {known.map((e) => (
                <tr key={e.month} className="border-t border-line">
                  <td className="py-1.5">{`${monthName(e.month)} ${yearOf(e.month)}${e.month === thisMonth ? ', so far' : ''}`}</td>
                  <td className="py-1.5 text-right"><Plain value={e.total} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </ChartTable>
      </div>
      <p className="mt-2 px-1 text-xs text-muted">{['Everyday money and savings together.', ...notes].join(' ')}</p>
    </>
  )
}

function EveryYear({ years, thisYear }: { years: YearRow[]; thisYear: number }) {
  return (
    <>
      <SectionTitle>Every year</SectionTitle>
      <div aria-hidden="true" className="mb-1 flex gap-2 px-3 text-xs text-muted">
        <span className="w-16">Year</span><span className="flex-1 text-right">Spent</span><span className="flex-1 text-right">Kept</span>
      </div>
      <ul aria-label="Every year" className={`${cardClass} divide-y divide-line overflow-hidden`}>
        {years.map(({ year, spent_iqd, startsIn, money: { kept_iqd, share, since } }) => (
          <li key={year}>
            <Link to={`/insights?year=${year}`} className="flex min-h-[52px] items-center gap-2 px-3 py-2 active:bg-line">
              <span className="w-16">
                <span className="block font-medium tabular-nums">{year}</span>
                {year === thisYear && <span className="block text-xs text-muted">so far</span>}
              </span>
              <span className="flex-1 text-right"><span className="sr-only">Spent </span><Plain value={spent_iqd} />{startsIn && <span className="block text-xs text-muted">{`from ${monthName(startsIn)}`}</span>}</span>
              <span className="flex-1 text-right">
                <span className="sr-only">Kept </span>
                {kept_iqd === null ? <NotKnown /> : (
                  <>
                    <span className={kept_iqd < 0 ? 'text-warn' : ''}><Plain value={kept_iqd} /></span>
                    {(share !== null || since) && (
                      <span className="block text-xs text-muted">{[share !== null && percent(share), since && `from ${monthName(since)}`].filter(Boolean).join(' ')}</span>
                    )}
                  </>
                )}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  )
}
