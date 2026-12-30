import { useLiveQuery } from 'dexie-react-hooks'
import { copyDue, type CopyDue, oldestEntry } from '../backup/copy-due'
import { useSettings } from './useSettings'
import { useToday } from './useToday'

/** Whether it is time for a copy outside Google (backup/copy-due.ts); undefined while that is still being read. */
export function useCopyDue(): CopyDue | null | undefined {
  const settings = useSettings()
  const today = useToday()
  const never = !settings.copySavedOn
  const oldest = useLiveQuery(async () => (never ? oldestEntry() : null), [never]) // after the first copy its day says enough
  return never && oldest === undefined ? undefined : copyDue(settings, oldest ?? null, today)
}
