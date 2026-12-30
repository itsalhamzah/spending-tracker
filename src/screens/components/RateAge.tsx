import { ChevronRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import { shortDate } from '../../domain/dates'
import { useRateAge } from '../../hooks/useRateAge'
import { loadSettings, saveSettings } from '../../settings'
import { smallButton } from './ui'

/** Under the rate in Settings: the day it was set, and once it is old or that isn't known, one tap to say it is still right. */
export function RateAgeLine() {
  const { age, today, rate } = useRateAge()
  if (!age) return null
  const { setOn, days, old } = age
  const day = days === 0 ? 'today' : days === 1 ? 'yesterday' : setOn && shortDate(setOn, today)
  const words = !day ? (old ? 'Set more than 30 days ago' : 'Not known when it was set') : old ? `Set ${day}, ${days} days ago` : `Set ${day}`
  return (
    <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-1 text-sm">
      <p className={old ? 'text-warn' : 'text-muted'}>{words}</p>
      {(old || !setOn) && (
        <button type="button" className={smallButton} onClick={() => saveSettings({ usdToIqd: loadSettings().usdToIqd })}>{`It's still ${rate}`}</button>
      )}
    </div>
  )
}

/** The line on Money about an old rate. It goes to the field where the rate is typed. */
export function OldRateLink({ words }: { words: string }) {
  return (
    <Link to="/settings" state={{ field: 'rate' }} className="-mt-3 mb-3 flex min-h-11 items-center gap-1 text-sm text-muted active:text-text">
      <span className="min-w-0">{words}</span>
      <ChevronRight size={16} className="shrink-0" aria-hidden="true" />
    </Link>
  )
}
