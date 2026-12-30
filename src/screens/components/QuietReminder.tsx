import { CalendarDays } from 'lucide-react'
import { useState } from 'react'
import { dayLabel, weekdayDate } from '../../domain/dates'
import type { QuietDays } from '../../entry/quiet'
import { useToday } from '../../hooks/useToday'
import { saveSettings } from '../../settings'
import { syncNow } from '../../sync/sync'
import { UpdateEveryday } from './EverydayMoney'
import { Sheet } from './Sheet'
import { showToast } from './toast-store'
import { secondaryButton } from './ui'

interface QuietReminderProps {
  quiet: QuietDays
  /** Everyday money as the app has it, to count against; null before any money was entered. */
  everyday: number | null
  /** Puts this day in the entry box, and the cursor too. */
  onDay: (day: string) => void
}

/** One quiet line after some days without an entry, and a sheet to catch up in. It goes by itself as soon as something is added. */
export function QuietReminder({ quiet, everyday, onDay }: QuietReminderProps) {
  const today = useToday()
  const [open, setOpen] = useState<'days' | 'count' | null>(null)
  const close = () => setOpen(null)
  const said = `Nothing added since ${dayLabel(quiet.since, today)}`

  function nothingSpent() {
    close()
    saveSettings({ nothingUntil: today })
    showToast('Noted')
    syncNow().catch(() => {}) // so that the email keeps quiet too; without a connection the next sync says it
  }

  return (
    <>
      <button type="button" aria-haspopup="dialog" onClick={() => setOpen('days')}
        className="mt-3 flex min-h-11 w-full items-center gap-2 rounded-xl border border-line bg-surface px-3 text-left text-sm active:opacity-70">
        <CalendarDays size={16} className="shrink-0 text-muted" aria-hidden="true" />
        <span className="min-w-0">{said}</span>
      </button>
      {open === 'days' && (
        <Sheet title="Catch up" onClose={close}>
          <p className="text-sm text-muted">{said}. Tap a day and type what you remember.</p>
          <div role="group" aria-label="Days" className="mt-4 grid grid-cols-3 gap-2">
            {quiet.days.map((day, daysAgo) => (
              // The cursor goes first, within the tap: later an iPhone wouldn't open its keyboard.
              <button key={day} type="button" onClick={() => { onDay(day); close() }} className="min-h-14 rounded-xl bg-bg px-1 text-sm font-medium active:opacity-70">
                {daysAgo < 2 ? dayLabel(day, today) : weekdayDate(day)}
              </button>
            ))}
          </div>
          <div className="mt-4 space-y-2">
            {everyday !== null && <button type="button" className={`${secondaryButton} w-full`} onClick={() => setOpen('count')}>Count your cash instead</button>}
            <button type="button" className={`${secondaryButton} w-full`} onClick={nothingSpent}>Nothing spent</button>
          </div>
        </Sheet>
      )}
      {open === 'count' && everyday !== null && <UpdateEveryday everyday={everyday} onClose={close} />}
    </>
  )
}
