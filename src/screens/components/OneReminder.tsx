import { useCopyDue } from '../../hooks/useCopyDue'
import { useCountDue } from '../../hooks/useCountDue'
import { useQuietDays } from '../../hooks/useQuietDays'
import { CopyReminder } from './CopyReminder'
import { CountReminder } from './CountReminder'
import { QuietReminder } from './QuietReminder'

/**
 * The quiet reminders take turns: a pile of them would be read by nobody. Days without an entry come first, because what isn't
 * written down soon is forgotten. The copy comes before the count: one tap settles it for three months, while a count that
 * nobody wants to do would keep it away for good. Until one is known, those after it wait, so that none flashes up.
 */
export function OneReminder({ everyday, onDay }: {
  /** Everyday money to count against; null before any money was entered. */
  everyday: number | null
  onDay: (day: string) => void
}) {
  const quiet = useQuietDays()
  const copy = useCopyDue()
  const count = useCountDue()
  if (quiet) return <QuietReminder quiet={quiet} everyday={everyday} onDay={onDay} />
  if (quiet === undefined) return null
  if (copy) return <CopyReminder due={copy} />
  if (copy === undefined || !count || everyday === null) return null
  return <CountReminder due={count} everyday={everyday} />
}
