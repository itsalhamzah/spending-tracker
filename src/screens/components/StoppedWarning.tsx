import { AlertTriangle, ChevronRight, ExternalLink, RefreshCw } from 'lucide-react'
import { useState, useSyncExternalStore } from 'react'
import { Link } from 'react-router-dom'
import { shortDate } from '../../domain/dates'
import { dayInWords } from '../../domain/relative'
import { useSettings } from '../../hooks/useSettings'
import { useToday } from '../../hooks/useToday'
import { copyStopped, lastTryFailed, onTry, type SyncFailing, type SyncReason, syncStopped } from '../../sync/stopped'
import { trySync } from '../../sync/sync'
import { Sheet } from './Sheet'
import { showToast } from './toast-store'
import { primaryButton, secondaryButton } from './ui'

/** What went wrong and what to do about it. `said` is what the script or the phone said. */
const WORDS: Record<SyncReason, { why: (said: string) => string; help: string }> = {
  token: {
    why: () => 'Your Google script doesn\'t accept the app token.',
    help: 'Paste the token again in Settings. It is in the Apps Script project, under Project Settings → Script Properties → APP_TOKEN.',
  },
  address: {
    why: () => 'There is a connection, but your Google script can\'t be reached.',
    help: 'Open the Apps Script URL. The page should say "Spending Tracker API is running". If it doesn\'t, look in Apps Script under Deploy → Manage deployments: the web app must be there, open to "Anyone", with the same URL as in Settings.',
  },
  slow: {
    why: () => 'Google took more than 30 seconds to answer.',
    help: 'Try again on Wi-Fi. If it goes on for days, the Sheet may be too big to download in that time. Then the app itself needs a change.',
  },
  sending: { why: () => 'The connection broke off while your entries were being sent.', help: 'Try again on Wi-Fi.' },
  left: { why: () => 'The app was closed before syncing had finished.', help: 'Tap Try again, and keep the app open until it says "Synced".' },
  script: {
    why: () => 'Your Google script is older than this app.',
    help: 'It needs an update. The README of the app says how, under "Changing the Apps Script later".',
  },
  column: { why: (said) => said, help: 'Correct the first row of that tab in the Sheet, then try again.' },
  phone: { why: (said) => `This phone couldn't read or save its own data: ${said}`, help: 'Close the app and open it again. If that doesn\'t help, save a copy in Settings.' },
  other: {
    why: (said) => `Your Google script says: ${said}`,
    help: 'This often passes by itself. If it doesn\'t, check that the Sheet is still there and that your Google storage isn\'t full.',
  },
}

/** One line on Home when syncing or the monthly copy has stopped. It can't be put away: the data isn't as safe as it seems. */
export function StoppedWarning() {
  const settings = useSettings()
  const today = useToday()
  const failed = useSyncExternalStore(onTry, lastTryFailed)
  const [open, setOpen] = useState(false)
  const sync = syncStopped(settings)
  const copy = copyStopped(settings)
  const close = () => setOpen(false)
  // Yesterday's failure waits for today's first try, so the line doesn't come and go while that runs. Without a connection nobody knows.
  const line = sync && failed ? (sync.worked ? `Not synced since ${shortDate(sync.worked, today)}` : 'Syncing doesn\'t work yet')
    : copy && (copy.newest ? `No monthly copy since ${shortDate(copy.newest.date, today)}` : 'No monthly copy of the Sheet yet')
  return (
    <>
      {line && (
        <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)} className="mt-3 flex min-h-11 w-full items-center gap-2 rounded-xl bg-warn/10 px-3 text-left text-sm active:opacity-70">
          <AlertTriangle size={16} className="shrink-0 text-warn" aria-hidden="true" />
          <span className="min-w-0 flex-1">{line}</span>
          <ChevronRight size={16} className="shrink-0 text-muted" aria-hidden="true" />
        </button>
      )}
      {open && sync && <SyncDetails sync={sync} today={today} onClose={close} />}
      {open && copy && <CopyDetails newest={copy.newest} today={today} onClose={close} />}
    </>
  )
}

function SyncDetails({ sync, today, onClose }: { sync: SyncFailing & { worked: string | null }; today: string; onClose: () => void }) {
  const { apiUrl, sheetUrl } = useSettings()
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<string | null>(null)
  const { reason, said, since, worked } = sync
  // Where to see what is wrong.
  const look = reason === 'address' ? { href: apiUrl, label: 'Open the Apps Script URL' }
    : (reason === 'column' || reason === 'other') && sheetUrl ? { href: sheetUrl, label: 'Open Sheet' } : null

  async function tryAgain() {
    setBusy(true)
    setResult(null)
    const outcome = await trySync()
    setBusy(false)
    if (outcome === 'worked') {
      showToast('Synced')
      onClose()
    } else setResult(outcome === 'waits' ? 'There is no connection right now. Try again once there is.' : 'Tried just now. It still doesn\'t work.')
  }

  return (
    <Sheet title="Syncing has stopped" onClose={onClose}>
      <div className="space-y-4">
        <div className="space-y-1">
          <p className="font-medium [overflow-wrap:anywhere]">{WORDS[reason].why(said)}</p>
          <p className="text-sm text-muted">{`${worked ? `Last synced ${dayInWords(worked, today)}` : 'Never synced'}, failing since ${dayInWords(since, today)}.`}</p>
        </div>
        <p className="text-sm">{WORDS[reason].help}</p>
        {reason !== 'phone' && <p className="text-sm text-muted">Everything you entered is safe on this phone. It goes to the Sheet once syncing works again.</p>}
        {result && <p role="alert" className="text-sm text-bad">{result}</p>}
        <button type="button" className={`${primaryButton} w-full`} disabled={busy} onClick={() => void tryAgain()}>
          <RefreshCw size={16} className={busy ? 'animate-spin' : ''} aria-hidden="true" />{busy ? 'Trying…' : 'Try again'}
        </button>
        {look && <a href={look.href} target="_blank" rel="noreferrer" className={`${secondaryButton} w-full`}><ExternalLink size={16} aria-hidden="true" />{look.label}</a>}
        <Link to="/settings" state={{ field: reason === 'token' || reason === 'address' ? 'connection' : undefined }} className={`${secondaryButton} w-full`}>Open Settings</Link>
      </div>
    </Sheet>
  )
}

function CopyDetails({ newest, today, onClose }: { newest: { date: string; url: string } | null; today: string; onClose: () => void }) {
  return (
    <Sheet title="Monthly copy" onClose={onClose}>
      <div className="space-y-4">
        <div className="space-y-1">
          <p className="font-medium">{newest ? `The newest copy of your Sheet is from ${dayInWords(newest.date, today)}.` : 'There is no copy of your Sheet in Drive yet.'}</p>
          <p className="text-sm text-muted">Nothing is lost: your entries are in the Sheet and on this phone. The copies are for when something happens to the Sheet.</p>
        </div>
        <p className="text-sm">The daily check of your Google script makes one at the start of each month. When that fails, its daily email says why.</p>
        <p className="text-sm">No such email? Then the daily check itself has stopped. Open the project in Apps Script, choose <b className="font-semibold">setup</b> and press Run. That puts the check back if it is gone, and the copy comes the next morning.</p>
        <p className="text-sm text-muted">Still no copy the day after? In Apps Script, delete <b className="font-semibold">dailyCheck</b> under Triggers and run setup once more.</p>
        {newest && (
          <a href={newest.url} target="_blank" rel="noreferrer" className={`${secondaryButton} w-full`}><ExternalLink size={16} aria-hidden="true" />Open the copies</a>
        )}
      </div>
    </Sheet>
  )
}
