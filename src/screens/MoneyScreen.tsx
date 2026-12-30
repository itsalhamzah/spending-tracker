import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowDownLeft, CalendarClock, ChevronRight, Gauge, HandCoins, Luggage, PiggyBank, Settings } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { listRecords } from '../db/records'
import { itemsBetween, listBudgets } from '../db/repo'
import { useBalances } from '../hooks/useBalances'
import { useDebts } from '../hooks/useDebts'
import { usePendingCount } from '../hooks/usePendingCount'
import { useOldRate } from '../hooks/useRateAge'
import { useScriptWaits } from '../hooks/useScriptWaits'
import { useToday } from '../hooks/useToday'
import { monthBudgets } from '../insights/budgets'
import { paydaysDue } from '../money/paydays'
import { daysUntil } from '../money/schedule'
import { Amount, BigAmount } from './components/Amount'
import { Disc } from './components/discs'
import { OldRateLink } from './components/RateAge'
import { Parts, RowBody, rowClass } from './components/Row'
import { Screen } from './components/Screen'
import { cardClass, secondaryButton } from './components/ui'

/** A place to go. Its second line says what needs attention first, in `alert`, and then what is there. */
function Row({ to, icon, color, title, alert, sub }: { to: string; icon: ReactNode; color?: string; title: string; alert?: string | false; sub?: string }) {
  return (
    <li>
      <Link to={to} className={rowClass}>
        <RowBody disc={<Disc color={color}>{icon}</Disc>} title={title}
          sub={sub && <Parts parts={[...(alert ? [<span key="alert" className="text-bad">{alert}</span>] : []), sub]} />}>
          <ChevronRight size={18} className="shrink-0 text-muted" aria-hidden="true" />
        </RowBody>
      </Link>
    </li>
  )
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** Everything that is about money kept or planned rather than spent: savings, payments, budgets, and settings. */
export function MoneyScreen() {
  const today = useToday()
  const balances = useBalances()
  const debts = useDebts()
  const pending = usePendingCount()
  const scriptWaits = useScriptWaits()
  const oldRate = useOldRate()
  const plans = useLiveQuery(async () => {
    const month = today.slice(0, 7)
    const [recurring, limits, items, paydays] = await Promise.all([listRecords('recurring'), listBudgets(), itemsBetween(`${month}-01`, `${month}-31`), listRecords('paydays')])
    const payments = recurring.filter((p) => p.active)
    const budgets = monthBudgets(items, limits, month, today)
    return {
      payments: payments.length, overdue: payments.filter((p) => daysUntil(p.next_due, today) < 0).length,
      budgets: budgets.length, over: budgets.filter((b) => b.level === 'over').length,
      income: paydays.filter((p) => p.active).map((p) => p.name).join(', '), expected: paydaysDue(paydays, today).length,
    }
  }, [today])
  const trips = useLiveQuery(() => listRecords('trips'), [])
  if (!balances || !plans || !debts || !trips || oldRate === undefined) return <Screen title="Money" />

  const { everyday, savings, savingsTotal, total } = balances
  const nothing = everyday === 0 && savings.length === 0
  const open = debts.people.filter((p) => p.balance !== 0)
  const peopleOf = (rows: typeof open) => new Set(rows.map((p) => p.key)).size // someone can owe in both currencies
  const late = peopleOf(open.filter((p) => p.dueInDays !== null && p.dueInDays < 0))
  return (
    <Screen title="Money">
      {nothing ? (
        <div className="mb-6">
          <p className="text-muted">Your total shows here once you enter the money you have now.</p>
          <Link to="/" className={`${secondaryButton} mt-4`}>Enter it on Home</Link>
        </div>
      ) : (
        <section aria-label="Total money" className="mb-6">
          <p className="mb-1 text-sm text-muted">Total</p>
          <p><BigAmount value={total} className={total < 0 ? 'text-bad' : ''} /></p>
          <dl className="mt-4 grid grid-cols-2 gap-4">
            <Figure label="Everyday" value={everyday} />
            <Figure label="Savings" value={savingsTotal} />
          </dl>
        </section>
      )}
      {oldRate && <OldRateLink words={oldRate} />}
      <ul className={`${cardClass} divide-y divide-line overflow-hidden`}>
        <Row to="/savings" icon={<PiggyBank size={18} />} color="var(--color-good)" title="Savings"
          sub={savings.length ? savings.map((s) => s.place.name).join(', ') : 'Put money aside for something'} />
        <Row to="/debts" icon={<HandCoins size={18} />} color="#e24d8b" title="Debts"
          alert={late > 0 && `${late} late`} sub={open.length ? count(peopleOf(open), 'person', 'people') : debts.people.length ? 'Everyone is settled' : 'Money you lent or borrowed'} />
        <Row to="/income" icon={<ArrowDownLeft size={18} />} color="var(--color-good)" title="Income"
          sub={plans.expected > 0 ? `${plans.expected} expected` : plans.income || 'A salary, a rent you get, and what came in'} />
        <Row to="/payments" icon={<CalendarClock size={18} />} color="#9887ef" title="Payments"
          alert={plans.overdue > 0 && `${plans.overdue} late`} sub={plans.payments ? count(plans.payments, 'payment', 'payments') : 'Bills, rent and subscriptions'} />
        <Row to="/budgets" icon={<Gauge size={18} />} color="#338ced" title="Budgets"
          alert={plans.over > 0 && `${plans.over} over`} sub={plans.budgets ? count(plans.budgets, 'limit', 'limits') : 'Set a limit for a month'} />
        <Row to="/trips" icon={<Luggage size={18} />} color="#0488a6" title="Trips and events"
          sub={trips.length ? trips.slice(0, 3).map((t) => t.name).join(', ') : 'What a trip or a wedding cost altogether'} />
        <Row to="/settings" icon={<Settings size={18} />} title="Settings"
          sub={scriptWaits ? 'Your Google script needs an update' : pending > 0 ? `${pending} waiting to sync` : 'Dollar rate, sync, defaults'} />
      </ul>
    </Screen>
  )
}

function Figure({ label, value }: { label: string; value: number }) {
  return (
    <div className="min-w-0">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className={`mt-0.5 text-lg font-medium ${value < 0 ? 'text-bad' : ''}`}><Amount value={value} /></dd>
    </div>
  )
}
