import { useLiveQuery } from 'dexie-react-hooks'
import { AlertTriangle, CircleAlert } from 'lucide-react'
import { useState } from 'react'
import { itemsBetween, listBudgets, setBudget } from '../db/repo'
import { monthLabel } from '../domain/dates'
import { formatAmount, formatForInput, parseAmount } from '../domain/money'
import { CATEGORIES, type Category } from '../domain/types'
import { type BudgetLevel, monthBudgets, monthProgress, perDayLeft } from '../insights/budgets'
import { CATEGORY_COLORS } from '../insights/colors'
import { pushPending } from '../sync/sync'
import { Screen } from './components/Screen'
import { cardClass, inputClass } from './components/ui'
import { useToday } from '../hooks/useToday'

// Status colours by pace: green on pace, light orange a little ahead, deep orange well ahead, red over. Warnings use
// orange, not the amber accent, so a warning never looks like a button. Each state also has a text label.
const LEVEL_COLOR: Record<BudgetLevel, string> = { ok: '#0aac23', ahead: '#fdba74', warn: '#f97316', over: '#dc3c3d' }

export function BudgetsScreen() {
  const today = useToday()
  const month = today.slice(0, 7)
  const data = useLiveQuery(async () => {
    const budgets = await listBudgets()
    return { budgets, status: monthBudgets(await itemsBetween(`${month}-01`, `${month}-31`), budgets, month, today) }
  }, [month, today])
  const progress = monthProgress(month, today)
  // What is being typed, per category, until the field loses focus.
  const [drafts, setDrafts] = useState<Partial<Record<Category, string>>>({})

  if (!data) return <Screen title="Budgets" />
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

  return (
    <Screen title="Budgets">
      <p className="-mt-2 mb-4 text-sm text-muted">{`Monthly limits in IQD · ${monthLabel(month)} · day ${progress.day} of ${progress.days}`}</p>
      <p className="mb-4 text-sm text-muted">The line on each bar is today. Spending left of it is on pace. A few limits work better than many.</p>
      <ul className="space-y-2">
        {CATEGORIES.map((category) => {
          const limit = limitOf(category)
          const status = data.status.find((s) => s.category === category)
          const shown = drafts[category] ?? (limit > 0 ? formatForInput(limit, 'IQD') : '')
          return (
            <li key={category}>
              <div role="group" aria-label={category} className={`${cardClass} p-3`}>
                <div className="flex items-center gap-3">
                  <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: CATEGORY_COLORS[category] }} />
                  <span className="flex-1 font-medium">{category}</span>
                  <input aria-label={`${category} monthly limit`} inputMode="numeric" placeholder="No limit" value={shown}
                    className={`${inputClass.replace('w-full ', '')} w-36 shrink-0 py-2 text-right`}
                    onChange={(e) => setDrafts((d) => ({ ...d, [category]: e.target.value }))}
                    onBlur={() => void commit(category)} />
                </div>
                {status && (
                  <div className="mt-3">
                    <div className="relative">
                      <div role="progressbar" aria-label={`${category} budget used`} aria-valuemin={0} aria-valuemax={100}
                        aria-valuenow={Math.round(status.ratio * 100)} className="h-2.5 overflow-hidden rounded-full bg-line">
                        <div className="h-full rounded-full" style={{ width: `${Math.min(1, Math.max(0, status.ratio)) * 100}%`, background: LEVEL_COLOR[status.level] }} />
                      </div>
                      {status.day_share > 0 && status.day_share < 1 && (
                        <span aria-hidden="true" className="absolute -top-1 h-[18px] w-0.5 rounded bg-text/80" style={{ left: `calc(${status.day_share * 100}% - 1px)` }} />
                      )}
                    </div>
                    <div className="mt-1.5 flex items-center justify-between gap-2 text-sm">
                      <span className="tabular-nums text-muted">{`${status.spent_iqd.toLocaleString('en-US')} / ${formatAmount(status.limit_iqd, 'IQD')}`}</span>
                      <LevelLabel level={status.level} percent={Math.floor(status.ratio * 100 + 1e-9)} />
                    </div>
                    {status.level !== 'over' && perDayLeft(status) !== null && (
                      <p className="mt-0.5 text-xs text-muted">{`About ${formatAmount(perDayLeft(status)!, 'IQD')} a day for the rest of the month`}</p>
                    )}
                  </div>
                )}
              </div>
            </li>
          )
        })}
      </ul>
    </Screen>
  )
}

function LevelLabel({ level, percent }: { level: BudgetLevel; percent: number }) {
  if (level === 'over')
    return <span className="inline-flex items-center gap-1 font-medium text-red-300"><CircleAlert size={14} aria-hidden="true" />Over budget</span>
  if (level === 'warn')
    return <span className="inline-flex items-center gap-1 font-medium text-orange-300"><AlertTriangle size={14} aria-hidden="true" />{percent}% used</span>
  if (level === 'ahead') return <span className="text-orange-200">{percent}% used · ahead of pace</span>
  return <span className="text-muted">{percent}% used</span>
}
