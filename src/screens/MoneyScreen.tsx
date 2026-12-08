import { useLiveQuery } from 'dexie-react-hooks'
import { CalendarClock, ChevronRight, Gauge, PiggyBank, Settings } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { listRecords } from '../db/records'
import { listBudgets } from '../db/repo'
import { formatAmount } from '../domain/money'
import { useBalances } from '../hooks/useBalances'
import { Screen } from './components/Screen'
import { cardClass } from './components/ui'

function Row({ to, icon, title, sub }: { to: string; icon: ReactNode; title: string; sub?: string }) {
  return (
    <li>
      <Link to={to} className="flex min-h-[56px] items-center gap-3 px-3 py-3 active:bg-line">
        <span aria-hidden="true" className="shrink-0 text-muted">{icon}</span>
        <span className="min-w-0 flex-1">
          <span className="block font-medium">{title}</span>
          {sub && <span className="block truncate text-sm text-muted">{sub}</span>}
        </span>
        <ChevronRight size={18} className="shrink-0 text-muted" aria-hidden="true" />
      </Link>
    </li>
  )
}

/** Everything that is about money kept or planned rather than spent: savings, payments, budgets, and settings. */
export function MoneyScreen() {
  const balances = useBalances()
  const counts = useLiveQuery(async () => {
    const [payments, budgets] = await Promise.all([listRecords('recurring'), listBudgets()])
    return { payments: payments.filter((p) => p.active).length, budgets: budgets.filter((b) => b.monthly_limit_iqd > 0).length }
  }, [])
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
  return (
    <Screen title="Money">
      <ul className={`${cardClass} divide-y divide-line overflow-hidden`}>
        <Row to="/savings" icon={<PiggyBank size={20} />} title="Savings" sub={balances ? `${formatAmount(balances.savingsTotal, 'IQD')} saved` : undefined} />
        <Row to="/payments" icon={<CalendarClock size={20} />} title="Payments" sub={counts ? plural(counts.payments, 'active payment', 'active payments') : undefined} />
        <Row to="/budgets" icon={<Gauge size={20} />} title="Budgets" sub={counts ? (counts.budgets ? plural(counts.budgets, 'monthly limit', 'monthly limits') : 'No limits set') : undefined} />
      </ul>
      <ul className={`${cardClass} mt-4 divide-y divide-line overflow-hidden`}>
        <Row to="/settings" icon={<Settings size={20} />} title="Settings" sub="Sync, dollar rate, defaults" />
      </ul>
    </Screen>
  )
}
