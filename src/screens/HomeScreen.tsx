import { Check, Settings, WifiOff } from 'lucide-react'
import { useEffect } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { timeAgo } from '../domain/relative'
import { useBalances } from '../hooks/useBalances'
import { useOnline } from '../hooks/useOnline'
import { usePendingCount } from '../hooks/usePendingCount'
import { useSettings } from '../hooks/useSettings'
import { BalanceHeader } from './components/BalanceHeader'
import { BudgetBanner } from './components/BudgetBanner'
import { DueSoon } from './components/DueSoon'
import { MonthPace } from './components/MonthPace'
import { QuickEntry } from './components/QuickEntry'
import { Screen } from './components/Screen'
import { showToast } from './components/toast-store'

export function HomeScreen() {
  const location = useLocation()
  const navigate = useNavigate()
  const online = useOnline()
  const waitingToSync = usePendingCount()
  const balances = useBalances()
  const { lastSyncAt, apiUrl } = useSettings()
  const incoming = (location.state as { toast?: string } | null)?.toast

  // The message rides the history entry: show it once, then clear it there, so Back to Home doesn't show it again.
  useEffect(() => {
    if (!incoming) return
    showToast(incoming)
    navigate(location.pathname, { replace: true, state: null })
  }, [incoming, location.pathname, navigate])

  const gear = (
    <Link to="/settings" aria-label="Settings" className="rounded-lg p-2 text-muted active:bg-line">
      <Settings size={22} aria-hidden="true" />
    </Link>
  )
  const synced = online && waitingToSync === 0 && !!apiUrl && !!lastSyncAt

  return (
    <Screen title="Home" action={gear}>
      {(!online || waitingToSync > 0 || synced) && (
        <div className="-mt-2 mb-4 flex flex-wrap gap-2 text-xs">
          {!online && (
            <span className="inline-flex items-center gap-1 rounded-full bg-line px-2.5 py-1 text-muted">
              <WifiOff size={12} aria-hidden="true" />Offline
            </span>
          )}
          {waitingToSync > 0 && <span className="rounded-full bg-line px-2.5 py-1 text-muted">{waitingToSync} waiting to sync</span>}
          {synced && (
            <span className="inline-flex items-center gap-1 rounded-full bg-line px-2.5 py-1 text-muted">
              <Check size={12} aria-hidden="true" />{`Synced ${timeAgo(lastSyncAt)}`}
            </span>
          )}
        </div>
      )}

      <BudgetBanner />
      {balances && <BalanceHeader balances={balances} />}
      {/* Logging a purchase is the most common job, so the entry box comes before everything else below the balance. */}
      <QuickEntry autoFocus={location.pathname === '/add'} />
      <MonthPace />
      <DueSoon onMessage={showToast} />
    </Screen>
  )
}
