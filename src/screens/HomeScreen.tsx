import { Settings, WifiOff } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useBalances } from '../hooks/useBalances'
import { useOnline } from '../hooks/useOnline'
import { usePendingCount } from '../hooks/usePendingCount'
import { BalanceHeader } from './components/BalanceHeader'
import { BudgetBanner } from './components/BudgetBanner'
import { DueSoon } from './components/DueSoon'
import { QuickEntry } from './components/QuickEntry'
import { Screen } from './components/Screen'

export function HomeScreen() {
  const location = useLocation()
  const navigate = useNavigate()
  const online = useOnline()
  const waitingToSync = usePendingCount()
  const balances = useBalances()
  const [toast, setToast] = useState<string | null>((location.state as { toast?: string } | null)?.toast ?? null)

  // The message rides the history entry: clear it there, so Back to Home doesn't show it again.
  useEffect(() => {
    if ((location.state as { toast?: string } | null)?.toast) navigate(location.pathname, { replace: true, state: null })
  }, [location.state, location.pathname, navigate])

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), 2500)
    return () => clearTimeout(t)
  }, [toast])

  const gear = (
    <Link to="/settings" aria-label="Settings" className="rounded-lg p-2 text-muted active:bg-line">
      <Settings size={22} aria-hidden="true" />
    </Link>
  )

  return (
    <Screen title="Home" action={gear}>
      {(!online || waitingToSync > 0) && (
        <div className="-mt-2 mb-4 flex flex-wrap gap-2 text-xs">
          {!online && (
            <span className="inline-flex items-center gap-1 rounded-full bg-line px-2.5 py-1 text-muted">
              <WifiOff size={12} aria-hidden="true" />Offline
            </span>
          )}
          {waitingToSync > 0 && <span className="rounded-full bg-line px-2.5 py-1 text-muted">{waitingToSync} waiting to sync</span>}
        </div>
      )}

      <BudgetBanner />
      {balances && <BalanceHeader balances={balances} />}
      {/* Logging a purchase is the most common job, so the entry box comes before the list of payments. */}
      <QuickEntry onMessage={setToast} />
      <DueSoon onMessage={setToast} />

      {toast && (
        <div role="status" className="toast fixed inset-x-0 z-40 mx-auto w-fit rounded-full bg-text px-4 py-2 text-sm font-semibold text-bg shadow-lg">
          {toast}
        </div>
      )}
    </Screen>
  )
}
