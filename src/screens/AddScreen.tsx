import { Keyboard, WifiOff } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useOnline } from '../hooks/useOnline'
import { usePendingCount } from '../hooks/usePendingCount'
import { BudgetBanner } from './components/BudgetBanner'
import { Screen } from './components/Screen'
import { cardClass } from './components/ui'

const bigButton = `${cardClass} flex flex-col items-center justify-center gap-2 py-5 text-sm font-medium active:bg-line`

export function AddScreen() {
  const location = useLocation()
  const online = useOnline()
  const waitingToSync = usePendingCount()
  const [toast, setToast] = useState<string | null>((location.state as { toast?: string } | null)?.toast ?? null)

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), 2500)
    return () => clearTimeout(t)
  }, [toast])

  return (
    <Screen title="Add spending">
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

      <Link to="/review" className={bigButton}>
        <Keyboard size={26} className="text-accent" aria-hidden="true" />
        Type it
      </Link>

      {toast && (
        <div role="status" className="toast fixed inset-x-0 z-40 mx-auto w-fit rounded-full bg-text px-4 py-2 text-sm font-semibold text-bg shadow-lg">
          {toast}
        </div>
      )}
    </Screen>
  )
}
