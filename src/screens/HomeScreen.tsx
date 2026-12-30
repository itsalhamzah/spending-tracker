import { Eye, EyeOff, Settings } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { timeAgo } from '../domain/relative'
import { useBalances } from '../hooks/useBalances'
import { useCopyDue } from '../hooks/useCopyDue'
import { useOnline } from '../hooks/useOnline'
import { usePendingCount } from '../hooks/usePendingCount'
import { useQuietDays } from '../hooks/useQuietDays'
import { useSettings } from '../hooks/useSettings'
import { saveSettings } from '../settings'
import { BalanceHeader } from './components/BalanceHeader'
import { BudgetBanner } from './components/BudgetBanner'
import { CopyReminder } from './components/CopyReminder'
import { CountReminder } from './components/CountReminder'
import { DueSoon } from './components/DueSoon'
import { StartingMoney } from './components/EverydayMoney'
import { MonthPace } from './components/MonthPace'
import { type EntryBox, QuickEntry } from './components/QuickEntry'
import { QuietReminder } from './components/QuietReminder'
import { Recent } from './components/Recent'
import { Screen } from './components/Screen'
import { SheetWarning } from './components/SheetWarning'
import { StoppedWarning } from './components/StoppedWarning'
import { showToast, type ToastMessage } from './components/toast-store'

const iconButton = 'flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted active:bg-line'

export function HomeScreen() {
  const location = useLocation()
  const navigate = useNavigate()
  const balances = useBalances()
  const quiet = useQuietDays()
  const entry = useRef<EntryBox>(null)
  const copy = useCopyDue()
  const { hideAmounts } = useSettings()
  const incoming = (location.state as { toast?: string | ToastMessage } | null)?.toast

  // The message rides the history entry: show it once, then clear it there, so Back to Home doesn't show it again.
  useEffect(() => {
    if (!incoming) return
    showToast(incoming)
    navigate(location.pathname, { replace: true, state: null })
  }, [incoming, location.pathname, navigate])

  const title = (
    <>
      <SyncState />
      <div className="-mr-2.5 flex">
        <button type="button" aria-label={hideAmounts ? 'Show amounts' : 'Hide amounts'} aria-pressed={hideAmounts} className={iconButton}
          onClick={() => saveSettings({ hideAmounts: !hideAmounts })}>
          {hideAmounts ? <EyeOff size={22} aria-hidden="true" /> : <Eye size={22} aria-hidden="true" />}
        </button>
        <Link to="/settings" aria-label="Settings" className={iconButton}><Settings size={22} aria-hidden="true" /></Link>
      </div>
    </>
  )

  // The entry box comes straight after the balance, above anything whose length varies: typing what he spent is the main job.
  return (
    <Screen title="Home" action={title}>
      <div className="mb-3">
        {/* Until the balance is read, its space is kept, so the entry box doesn't jump away from a finger. */}
        {!balances && <div className="h-[122px]" />}
        {balances && (balances.moneyEntered ? <BalanceHeader balances={balances} /> : <StartingMoney everyday={balances.everyday} />)}
      </div>
      <QuickEntry ref={entry} autoFocus={location.pathname === '/add'} />
      <StoppedWarning />
      <SheetWarning />
      {balances && quiet && <QuietReminder quiet={quiet} everyday={balances.moneyEntered ? balances.everyday : null} onDay={(day) => entry.current?.startOn(day)} />}
      {balances?.moneyEntered && <CountReminder everyday={balances.everyday} />}
      {copy && <CopyReminder due={copy} />}
      <BudgetBanner />
      <DueSoon />
      <Recent><MonthPace /></Recent>
    </Screen>
  )
}

/** Quiet text beside the title: offline, waiting, or when it last synced. */
function SyncState() {
  const online = useOnline()
  const waiting = usePendingCount()
  const { lastSyncAt, apiUrl } = useSettings()
  const parts = [
    !online && 'Offline',
    waiting > 0 && `${waiting} waiting to sync`,
    online && waiting === 0 && !!apiUrl && !!lastSyncAt && `Synced ${timeAgo(lastSyncAt)}`,
  ].filter((p) => p !== false)
  return (
    <p className="min-w-0 flex-1 truncate pt-1.5 text-xs text-muted">
      {parts.map((p, i) => <span key={p}>{i > 0 && ' · '}<span>{p}</span></span>)}
    </p>
  )
}
