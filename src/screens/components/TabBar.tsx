import { ChartPie, History, House, Wallet } from 'lucide-react'
import { NavLink, useLocation } from 'react-router-dom'

// Four places to go. Adding is an action, so it isn't a tab: AddButton sits in the gap in the middle.
const TABS = [
  { to: '/', label: 'Home', Icon: House, also: ['/add'] },
  { to: '/history', label: 'History', Icon: History, also: [] },
  { to: '/insights', label: 'Insights', Icon: ChartPie, also: [] },
  { to: '/money', label: 'Money', Icon: Wallet, also: ['/savings', '/debts', '/income', '/payments', '/budgets', '/trips', '/settings', '/categories'] },
]

export function TabBar() {
  const { pathname } = useLocation()
  const inside = (path: string) => pathname === path || pathname.startsWith(`${path}/`)
  return (
    <nav aria-label="Main" className="tab-bar fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 backdrop-blur">
      <ul className="tab-list mx-auto flex max-w-[480px]">
        {TABS.map(({ to, label, Icon, also }, i) => (
          <li key={to} className={`flex-1 ${i === 2 ? 'after-add' : ''}`}>
            <NavLink
              to={to}
              end={to === '/'}
              className={({ isActive }) =>
                `tab-link flex min-h-[52px] flex-col items-center justify-center gap-1 pt-2 pb-1.5 text-xs font-medium ${
                  isActive || also.some(inside) ? 'text-accent' : 'text-muted'
                }`
              }
            >
              <Icon size={22} strokeWidth={2} aria-hidden="true" />
              <span>{label}</span>
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  )
}
