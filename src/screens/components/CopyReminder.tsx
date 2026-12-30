import { Download, X } from 'lucide-react'
import { useState } from 'react'
import type { CopyDue } from '../../backup/copy-due'
import { addDays } from '../../domain/dates'
import { COPY_READY, useSaveCopy } from '../../hooks/useSaveCopy'
import { useToday } from '../../hooks/useToday'
import { saveSettings } from '../../settings'
import { showToast } from './toast-store'

const LATER_DAYS = 30

/** "3 months ago", "1 year ago": only ever 90 days or more. */
function ago(days: number): string {
  const years = Math.floor(days / 365)
  if (years === 0) return `${Math.floor(days / 30)} months ago`
  return years === 1 ? '1 year ago' : `${years} years ago`
}

/** Every three months: a copy that doesn't depend on the Google account. A tap makes it and opens the phone's share sheet. */
export function CopyReminder({ due }: { due: CopyDue }) {
  const today = useToday()
  const saveCopy = useSaveCopy()
  const [busy, setBusy] = useState(false)
  const [ready, setReady] = useState(false)

  async function save() {
    setBusy(true)
    try {
      const end = await saveCopy()
      setReady(end === 'ready')
      if (end === 'saved') showToast('Copy saved')
    } catch (e) {
      setReady(false)
      showToast(e instanceof Error ? e.message : 'Something went wrong')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mt-3 flex items-center rounded-xl border border-line bg-surface text-sm">
      <button type="button" disabled={busy} onClick={() => void save()} className="flex min-h-11 min-w-0 flex-1 items-center gap-2 pl-3 text-left active:opacity-70">
        <Download size={16} className="shrink-0 text-muted" aria-hidden="true" />
        {ready
          ? <span role="status" className="min-w-0">{COPY_READY}</span>
          : <span className="min-w-0">Save a copy outside Google{due.days !== null && <span className="text-muted"> · <span className="whitespace-nowrap">{`last ${ago(due.days)}`}</span></span>}</span>}
      </button>
      <button type="button" aria-label="Remind me in a month" onClick={() => saveSettings({ copyLater: addDays(today, LATER_DAYS) })}
        className="flex h-11 w-11 shrink-0 items-center justify-center text-muted active:text-text">
        <X size={18} aria-hidden="true" />
      </button>
    </div>
  )
}
