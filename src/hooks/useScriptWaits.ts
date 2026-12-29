import { useLiveQuery } from 'dexie-react-hooks'
import { listRecords } from '../db/records'
import { waitsForScript } from '../sync/sync'
import { useSettings } from './useSettings'

const LIST = new Intl.ListFormat('en-GB')

/** What stays on the phone until the Google script is updated, in words, or null when nothing does. */
export function useScriptWaits(): string | null {
  const { scriptOutdated, paymentDetails } = useSettings()
  const payments = useLiveQuery(() => listRecords('recurring'), []) ?? []
  const old = paymentDetails === false
  const waits = [
    scriptOutdated && 'debts',
    old && payments.some(waitsForScript) && 'payments with a custom schedule',
    old && payments.some((r) => r.note) && 'notes on payments',
  ].filter((w) => w !== false)
  return waits.length ? LIST.format(waits) : null
}
