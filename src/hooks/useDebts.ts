import { useLiveQuery } from 'dexie-react-hooks'
import { listRecords } from '../db/records'
import type { Debt, SavingsPlace } from '../domain/types'
import { lastCorrection } from '../money/debt-actions'
import { type DebtSummary, personBalances } from '../money/debts'
import { useSettings } from './useSettings'
import { useToday } from './useToday'

export interface DebtData extends DebtSummary {
  debts: Debt[] // newest first
  places: SavingsPlace[] // archived ones too: old rows may name them
  corrected: string | null // the day he last corrected his everyday balance
  usdToIqd: number | null
  today: string
}

/** Everything the debt screens work from, recomputed whenever a record changes. */
export function useDebts(): DebtData | undefined {
  const { usdToIqd } = useSettings()
  const today = useToday()
  const data = useLiveQuery(async () => {
    const [debts, places, moves] = await Promise.all([listRecords('debts'), listRecords('savings'), listRecords('moves')])
    return { debts, places, corrected: lastCorrection(moves) }
  }, [])
  return data && { ...data, ...personBalances(data.debts, today, usdToIqd), usdToIqd, today }
}
