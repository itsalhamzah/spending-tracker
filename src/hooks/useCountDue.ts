import { useLiveQuery } from 'dexie-react-hooks'
import { listRecords } from '../db/records'
import { countDue } from '../money/count'
import { useSettings } from './useSettings'
import { useToday } from './useToday'

/** Whether it is time to compare everyday money with what he has (money/count.ts); undefined while that is still being read. */
export function useCountDue(): { days: number | null } | null | undefined {
  const today = useToday()
  const { countedOn, countLater } = useSettings()
  const due = useLiveQuery(async () => countDue(await listRecords('moves'), await listRecords('income'), countedOn, today), [countedOn, today])
  return countLater !== null && today < countLater ? null : due
}
