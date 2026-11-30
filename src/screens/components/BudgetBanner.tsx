import { useLiveQuery } from 'dexie-react-hooks'
import { AlertTriangle, CircleAlert } from 'lucide-react'
import { itemsBetween, listBudgets } from '../../db/repo'
import { localDate } from '../../domain/dates'
import { budgetAlert, monthBudgets } from '../../insights/budgets'

/** One line per category at 80% of its monthly limit or over it (spec §7.7). */
export function BudgetBanner() {
  const month = localDate().slice(0, 7)
  const budgets = useLiveQuery(
    async () => monthBudgets(await itemsBetween(`${month}-01`, `${month}-31`), await listBudgets(), month).filter((b) => b.level !== 'ok'),
    [month], [])
  if (!budgets.length) return null
  return (
    <div className="mb-4 space-y-2">
      {budgets.map((b) => (
        <p key={b.category} className={`flex items-center gap-2 rounded-xl px-3 py-2 text-sm ${
          b.level === 'over' ? 'bg-red-500/10 text-red-200' : 'bg-accent/10 text-amber-200'}`}>
          {b.level === 'over'
            ? <CircleAlert size={16} className="shrink-0 text-red-400" aria-hidden="true" />
            : <AlertTriangle size={16} className="shrink-0 text-accent" aria-hidden="true" />}
          {budgetAlert(b)}
        </p>
      ))}
    </div>
  )
}
