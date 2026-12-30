import type { SavingsPlace } from '../domain/types'
import { RATE_MESSAGE } from './moves'

/**
 * The fx_rate saved with dinars. It is 1, except for dinars out of a dollar place: they keep the rate of the day they were
 * paid, or the place would hold a different sum with every new rate (inPot in pots.ts). `kept` is the rate the entry had
 * already. Everything else that reads fx_rate leaves it aside for dinars (toIqd).
 */
export function rateForDinars(place: SavingsPlace | undefined, kept: number | undefined, usdToIqd: number | null): number {
  if (place?.currency !== 'USD') return 1
  const rate = kept !== undefined && kept > 1 ? kept : usdToIqd
  if (rate === null || rate <= 0) throw new Error(RATE_MESSAGE)
  return rate
}
