import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { waitsForScript } from '../sync/sync'
import { useSettings } from './useSettings'

/** What stays on the phone until the Google script is updated, in words, or null when nothing does. */
export function useScriptWaits(): string | null {
  const { scriptOutdated, customSchedules } = useSettings()
  const payments = useLiveQuery(
    async () => customSchedules === false && (await db.recurring.toArray()).some((r) => r.sync_status === 'pending' && !r.deleted && waitsForScript(r)),
    [customSchedules], false,
  )
  return [scriptOutdated && 'debts', payments && 'payments with a custom schedule'].filter(Boolean).join(' and ') || null
}
