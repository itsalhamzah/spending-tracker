import { useLiveQuery } from 'dexie-react-hooks'
import { listRecords } from '../db/records'
import { listReceipts } from '../db/repo'
import { type Balances, computeBalances } from '../money/balances'
import { useSettings } from './useSettings'
import { useToday } from './useToday'

/** Everyday money, set-aside money, savings and debts, recomputed whenever any of their records change. */
export function useBalances(): Balances | undefined {
  const { usdToIqd } = useSettings()
  const today = useToday()
  return useLiveQuery(async () => {
    const [receipts, income, moves, savings, recurring, debts] = await Promise.all([
      listReceipts(), listRecords('income'), listRecords('moves'), listRecords('savings'), listRecords('recurring'),
      listRecords('debts'),
    ])
    return computeBalances({ receipts, income, moves, savings, recurring, debts, today, usdToIqd })
  }, [usdToIqd, today])
}
