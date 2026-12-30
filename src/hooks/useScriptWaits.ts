import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { listRecords } from '../db/records'
import { whatWaits } from '../sync/own-categories'
import { waitsForScript } from '../sync/sync'
import { useSettings } from './useSettings'

const LIST = new Intl.ListFormat('en-GB')

/** What stays on the phone until the Google script is updated, in words, or null when nothing does. */
export function useScriptWaits(): string | null {
  const { scriptOutdated, paymentDetails, ownCategories, tripsAndPaydays } = useSettings()
  const payments = useLiveQuery(() => listRecords('recurring'), []) ?? []
  const categories = useLiveQuery(() => (ownCategories === false ? whatWaits() : null), [ownCategories]) ?? false
  const tripWords = useLiveQuery(() => (tripsAndPaydays === false ? newerWaits() : []), [tripsAndPaydays]) ?? []
  const old = paymentDetails === false
  const waits = [
    scriptOutdated && 'debts',
    old && payments.some(waitsForScript) && 'payments with a custom schedule',
    old && payments.some((r) => r.note) && 'notes on payments',
    ownCategories === false && categories,
    ...tripWords,
  ].filter((w) => w !== false)
  return waits.length ? LIST.format(waits) : null
}

/** What an older script doesn't store: it takes a purchase of a trip, or income of a kind, and only leaves that out. */
async function newerWaits(): Promise<string[]> {
  const [trips, paydays, income] = await Promise.all([db.trips.count(), db.paydays.count(), listRecords('income')])
  return [trips > 0 && 'trips', (paydays > 0 || income.some((i) => i.kind)) && 'kinds of income and paydays'].filter((w) => w !== false)
}
