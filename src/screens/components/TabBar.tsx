import { ChartPie, History, House, Wallet } from 'lucide-react'
import { NavLink, useLocation } from 'react-router-dom'

// Four places to go; adding a purchase is an action, so it lives on Home and the + button, not in a tab.
const TABS = [
  { to: '/', label: 'Home', Icon: House, also: ['/add'] },
  { to: '/history', label: 'History', Icon: History, also: [] },
  { to: '/insights', label: 'Insights', Icon: ChartPie, also: [] },
  { to: '/money', label: 'Money', Icon: Wallet, also: ['/savings', '/payments', '/budgets', '/settings'] },
]

export function TabBar() {
  const { pathname } = useLocation()
  return (
    <nav aria-label="Main" className="tab-bar fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 backdrop-blur">
      <ul className="tab-list mx-auto flex max-w-[480px]">
        {TABS.map(({ to, label, Icon, also }) => (
          <li key={to} className="flex-1">
            <NavLink
              to={to}
              end={to === '/'}
              className={({ isActive }) =>
                `tab-link flex min-h-[52px] flex-col items-center justify-center gap-1 pt-2 pb-1.5 text-xs font-medium ${
                  isActive || also.includes(pathname) ? 'text-accent' : 'text-muted'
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
