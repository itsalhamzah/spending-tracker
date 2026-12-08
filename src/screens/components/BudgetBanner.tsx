import { useLiveQuery } from 'dexie-react-hooks'
import { AlertTriangle, CircleAlert } from 'lucide-react'
import { Link } from 'react-router-dom'
import { itemsBetween, listBudgets } from '../../db/repo'
import { budgetAlert, monthBudgets } from '../../insights/budgets'
import { useToday } from '../../hooks/useToday'

/** One line per category that is over its limit, at 80% of it, or well ahead of the month's pace. */
export function BudgetBanner() {
  const today = useToday()
  const month = today.slice(0, 7)
  const budgets = useLiveQuery(
    async () => monthBudgets(await itemsBetween(`${month}-01`, `${month}-31`), await listBudgets(), month, today)
      .filter((b) => b.level === 'warn' || b.level === 'over'),
    [month, today], [])
  if (!budgets.length) return null
  return (
    <div className="mb-4 space-y-2">
      {budgets.map((b) => (
        <Link to="/budgets" key={b.category} className={`flex items-center gap-2 rounded-xl px-3 py-2 text-sm ${
          b.level === 'over' ? 'bg-red-500/10 text-red-200' : 'bg-orange-500/10 text-orange-200'}`}>
          {b.level === 'over'
            ? <CircleAlert size={16} className="shrink-0 text-red-400" aria-hidden="true" />
            : <AlertTriangle size={16} className="shrink-0 text-orange-400" aria-hidden="true" />}
          {budgetAlert(b)}
        </Link>
      ))}
    </div>
  )
}
