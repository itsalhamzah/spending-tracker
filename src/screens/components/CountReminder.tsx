import { useLiveQuery } from 'dexie-react-hooks'
import { Scale, X } from 'lucide-react'
import { useState } from 'react'
import { listRecords } from '../../db/records'
import { addDays } from '../../domain/dates'
import { useSettings } from '../../hooks/useSettings'
import { useToday } from '../../hooks/useToday'
import { countDue } from '../../money/count'
import { saveSettings } from '../../settings'
import { UpdateEveryday } from './EverydayMoney'

const LATER_DAYS = 7

/** Once a month: does the app still agree with his wallet? What it didn't know shows up in Insights as Unexplained. */
export function CountReminder({ everyday }: { everyday: number }) {
  const today = useToday()
  const { countedOn, countLater } = useSettings()
  const [open, setOpen] = useState(false)
  const due = useLiveQuery(async () => countDue(await listRecords('moves'), await listRecords('income'), countedOn, today), [countedOn, today])
  if (open) return <UpdateEveryday everyday={everyday} onClose={() => setOpen(false)} />
  if (!due || (countLater !== null && today < countLater)) return null
  return (
    <div className="mt-3 flex items-center rounded-xl border border-line bg-surface text-sm">
      <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)} className="flex min-h-11 min-w-0 flex-1 items-center gap-2 pl-3 text-left active:opacity-70">
        <Scale size={16} className="shrink-0 text-muted" aria-hidden="true" />
        <span className="min-w-0">Count your cash{due.days !== null && <span className="text-muted">{` · last ${due.days} days ago`}</span>}</span>
      </button>
      <button type="button" aria-label="Remind me in a week" onClick={() => saveSettings({ countLater: addDays(today, LATER_DAYS) })}
        className="flex h-11 w-11 shrink-0 items-center justify-center text-muted active:text-text">
        <X size={18} aria-hidden="true" />
      </button>
    </div>
  )
}
