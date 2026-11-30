import { ChartPie, CirclePlus, History, Settings, Wallet } from 'lucide-react'
import { NavLink } from 'react-router-dom'

const TABS = [
  { to: '/add', label: 'Add', Icon: CirclePlus },
  { to: '/history', label: 'History', Icon: History },
  { to: '/insights', label: 'Insights', Icon: ChartPie },
  { to: '/budgets', label: 'Budgets', Icon: Wallet },
  { to: '/settings', label: 'Settings', Icon: Settings },
]

export function TabBar() {
  return (
    <nav
      aria-label="Main"
      className="tab-bar fixed inset-x-0 bottom-0 border-t border-line bg-surface/95 backdrop-blur"
    >
      <ul className="mx-auto flex max-w-[480px]">
        {TABS.map(({ to, label, Icon }) => (
          <li key={to} className="flex-1">
            <NavLink
              to={to}
              className={({ isActive }) =>
                `flex flex-col items-center gap-1 pt-2 pb-1.5 text-xs font-medium ${
                  isActive ? 'text-accent' : 'text-muted'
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
