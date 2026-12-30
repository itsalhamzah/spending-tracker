import { useLiveQuery } from 'dexie-react-hooks'
import { listRecords } from '../db/records'
import { whatWaits } from '../sync/own-categories'
import { waitsForScript } from '../sync/sync'
import { useSettings } from './useSettings'

const LIST = new Intl.ListFormat('en-GB')

/** What stays on the phone until the Google script is updated, in words, or null when nothing does. */
export function useScriptWaits(): string | null {
  const { scriptOutdated, paymentDetails, ownCategories } = useSettings()
  const payments = useLiveQuery(() => listRecords('recurring'), []) ?? []
  const categories = useLiveQuery(() => (ownCategories === false ? whatWaits() : null), [ownCategories]) ?? false
  const old = paymentDetails === false
  const waits = [
    scriptOutdated && 'debts',
    old && payments.some(waitsForScript) && 'payments with a custom schedule',
    old && payments.some((r) => r.note) && 'notes on payments',
    ownCategories === false && categories,
  ].filter((w) => w !== false)
  return waits.length ? LIST.format(waits) : null
}
