import { useLiveQuery } from 'dexie-react-hooks'
import { AlertTriangle, ChevronRight, CircleAlert } from 'lucide-react'
import { Link } from 'react-router-dom'
import { itemsBetween, listBudgets, paymentsBetween } from '../../db/repo'
import { budgetAlert, monthBudgets } from '../../insights/budgets'
import { useCategories } from '../../hooks/useCategories'
import { useToday } from '../../hooks/useToday'

/** One line for every budget over its limit, at 80% of it, or well ahead of the month's pace: a single one by name, more as a count. */
export function BudgetBanner() {
  const today = useToday()
  const categories = useCategories()
  const month = today.slice(0, 7)
  const budgets = useLiveQuery(
    async () => {
      const [items, limits, payments] = await Promise.all([itemsBetween(`${month}-01`, `${month}-31`), listBudgets(), paymentsBetween(`${month}-01`, `${month}-31`)])
      return monthBudgets(items, limits, month, today, payments).filter((b) => b.level === 'warn' || b.level === 'over')
    },
    [month, today], [])
  if (!budgets.length) return null
  const over = budgets.some((b) => b.level === 'over')
  return (
    <Link to="/budgets" className={`mt-3 flex min-h-11 items-center gap-2 rounded-xl px-3 text-sm active:opacity-70 ${over ? 'bg-bad/10' : 'bg-warn/10'}`}>
      {over
        ? <CircleAlert size={16} className="shrink-0 text-bad" aria-hidden="true" />
        : <AlertTriangle size={16} className="shrink-0 text-warn" aria-hidden="true" />}
      <span className="min-w-0 flex-1 truncate">{budgets.length === 1 ? budgetAlert(budgets[0], categories.of(budgets[0].category).name) : `${budgets.length} budgets over or close`}</span>
      <ChevronRight size={16} className="shrink-0 text-muted" aria-hidden="true" />
    </Link>
  )
}
