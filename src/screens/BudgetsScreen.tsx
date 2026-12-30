import { useLiveQuery } from 'dexie-react-hooks'
import { AlertTriangle, ChevronDown, CircleAlert } from 'lucide-react'
import { useState } from 'react'
import { itemsBetween, listBudgets, paymentsBetween, setBudget } from '../db/repo'
import { monthLabel } from '../domain/dates'
import { formatAmount, formatForInput, parseAmount } from '../domain/money'
import type { Category } from '../domain/types'
import { type BudgetLevel, hasPace, type MonthBudget, monthBudgets, monthProgress, paceMark, perDayLeft } from '../insights/budgets'
import { pushPending } from '../sync/sync'
import { AmountText } from './components/Amount'
import { AmountInput } from './components/AmountInput'
import { CategoryDisc } from './components/discs'
import { Screen } from './components/Screen'
import { cardClass } from './components/ui'
import type { CategoryInfo } from '../categories/list'
import { useCategories } from '../hooks/useCategories'
import { useToday } from '../hooks/useToday'

// The bar is grey while all is well, so a green one is never mistaken for the Café colour; the words say the rest.
const LEVEL_BAR: Record<BudgetLevel, string> = { ok: 'bg-muted', ahead: 'bg-warn', warn: 'bg-warn', over: 'bg-bad' }

export function BudgetsScreen() {
  const today = useToday()
  const list = useCategories()
  const month = today.slice(0, 7)
  const data = useLiveQuery(async () => {
    const [budgets, items, payments] = await Promise.all([listBudgets(), itemsBetween(`${month}-01`, `${month}-31`), paymentsBetween(`${month}-01`, `${month}-31`)])
    return { budgets, status: monthBudgets(items, budgets, month, today, payments) }
  }, [month, today])
  const progress = monthProgress(month, today)
  // What is being typed, per category, until the field loses focus.
  const [drafts, setDrafts] = useState<Partial<Record<Category, string>>>({})
  // The categories that had a limit when the screen opened. They don't change place while he is here: a card that jumps
  // as its field loses focus would put another one under his finger.
  const [limited, setLimited] = useState<Set<Category> | null>(null)
  const [adding, setAdding] = useState<boolean | null>(null)
  const back = { to: '/money', label: 'Money' }

  if (data && !limited) setLimited(new Set(data.budgets.filter((b) => b.monthly_limit_iqd > 0).map((b) => b.category)))
  if (!data || !limited) return <Screen title="Budgets" back={back} />
  const limitOf = (c: Category) => data.budgets.find((b) => b.category === c)?.monthly_limit_iqd ?? 0

  async function commit(category: Category) {
    const text = drafts[category]
    setDrafts((d) => {
      const next = { ...d }
      delete next[category]
      return next
    })
    if (text === undefined) return
    const next = text.trim() === '' ? 0 : parseAmount(text, 'IQD')
    if (next === null) return // not a number: keep the saved limit
    const limit = Math.max(0, next)
    if (limit === limitOf(category)) return
    await setBudget(category, limit)
    pushPending().catch(() => {})
  }

  const cards = (categories: readonly CategoryInfo[]) => (
    <ul className="space-y-2">
      {categories.map(({ id: category, name }) => {
        const limit = limitOf(category)
        const status = data.status.find((s) => s.category === category)
        return (
          <li key={category}>
            <div role="group" aria-label={name} className={`${cardClass} p-3`}>
              <div className="flex items-center gap-3">
                <CategoryDisc category={category} />
                <span className="min-w-0 flex-1 font-medium [overflow-wrap:anywhere]">{name}</span>
                <span className="w-32 shrink-0 min-[360px]:w-36">
                  <AmountInput compact label={`${name} monthly limit`} placeholder="No limit" currency="IQD"
                    value={drafts[category] ?? (limit > 0 ? formatForInput(limit, 'IQD') : '')}
                    onChange={(text) => setDrafts((d) => ({ ...d, [category]: text }))} onBlur={() => void commit(category)} />
                </span>
              </div>
              {status && <Progress status={status} name={name} />}
            </div>
          </li>
        )
      })}
    </ul>
  )
  const rest = list.shown.filter((c) => !limited.has(c.id))
  const none = limited.size === 0
  const open = adding ?? none

  return (
    <Screen title="Budgets" back={back}>
      <p className="mb-4 text-sm text-muted">
        {none
          ? 'No limits yet. Type a monthly limit in IQD beside what you want to watch: one or two work better than many.'
          : `Monthly limits in IQD · ${monthLabel(month)} · day ${progress.day} of ${progress.days}. The line on each bar is today: spending left of it is on pace.`}
        {data.status.some((b) => b.bills_iqd) && ' Bills and regular payments count in full, but not towards the pace.'}
      </p>
      {!none && cards(list.sort(limited))}
      {rest.length > 0 && !none && (
        <button type="button" aria-expanded={open} onClick={() => setAdding(!open)}
          className="mt-2 flex min-h-11 items-center gap-1.5 px-1 text-sm font-medium text-muted active:text-text">
          Add a limit<ChevronDown size={16} aria-hidden="true" className={open ? 'rotate-180' : ''} />
        </button>
      )}
      {open && cards(rest)}
    </Screen>
  )
}

function Progress({ status, name }: { status: MonthBudget; name: string }) {
  const mark = paceMark(status)
  const perDay = perDayLeft(status)
  return (
    <div className="mt-3">
      <div className="relative">
        <div role="progressbar" aria-label={`${name} budget used`} aria-valuemin={0} aria-valuemax={100}
          aria-valuenow={Math.round(status.ratio * 100)} className="h-2 overflow-hidden rounded-full bg-line">
          <div className={`h-full rounded-full ${LEVEL_BAR[status.level]}`} style={{ width: `${Math.min(1, Math.max(0, status.ratio)) * 100}%` }} />
        </div>
        {mark !== null && (
          <span aria-hidden="true" className="absolute -top-1 h-4 w-0.5 rounded bg-text" style={{ left: `calc(${mark * 100}% - 1px)` }} />
        )}
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 text-sm">
        <span className="amount tabular-nums text-muted">{`${status.spent_iqd.toLocaleString('en-US')} / ${formatAmount(status.limit_iqd, 'IQD')}`}</span>
        <LevelLabel status={status} />
      </div>
      {status.level !== 'over' && perDay !== null && (
        <p className="mt-0.5 text-sm text-muted"><AmountText>{hasPace(status.category) ? `About ${formatAmount(perDay, 'IQD')} a day for the rest of the month` : `${formatAmount(status.limit_iqd - status.spent_iqd, 'IQD')} left this month`}</AmountText></p>
      )}
    </div>
  )
}

function LevelLabel({ status: { level, ratio, spent_iqd, limit_iqd } }: { status: MonthBudget }) {
  const percent = Math.floor(ratio * 100 + 1e-9)
  const over = spent_iqd - limit_iqd
  if (level === 'over')
    return (
      <span className="inline-flex items-center gap-1 font-medium text-bad">
        <CircleAlert size={14} aria-hidden="true" />
        <span>{over > 0 ? <AmountText>{`Over by ${formatAmount(over, 'IQD')}`}</AmountText> : 'Limit reached'}</span>
      </span>
    )
  if (level === 'warn')
    return <span className="inline-flex items-center gap-1 font-medium text-warn"><AlertTriangle size={14} aria-hidden="true" />{percent}% used</span>
  if (level === 'ahead') return <span className="text-warn">{percent}% used · ahead of pace</span>
  return <span className="text-muted">{percent}% used</span>
}
