import { round2, toIqd } from '../domain/money'

/*
 * Dollars bought and sold. The rate in Settings is typed by hand and is often the official one, while the market asks more. So a
 * move to or from a dollar place is saved with the dinars that really changed hands, and with the rate those imply.
 */

/** Below this, a rate is a slip in any case: it catches "1.31" typed for 1,310. */
export const MIN_SENSIBLE_RATE = 100
/** The market is some 10% away from the official rate, and a rate that is out of date a bit more. A zero too many or too few is ten times off. */
const FAR = 0.25
/** Closer than this it is the same rate, rounded to whole notes. */
const SAME = 0.01
const EPSILON = 1e-9 // so a difference of exactly 1% counts as one

const RATE = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 })
export const formatRate = (rate: number): string => RATE.format(rate)

/** The rate in Settings, or null without one. */
export const rateSet = (usdToIqd: number | null): number | null => (usdToIqd !== null && usdToIqd > 0 ? usdToIqd : null)

/**
 * The rate a move of dollars is saved with, or null when there is none. Without `iqd`, or when that is just what the rate in Settings
 * makes of the amount, it is that rate. Any other dinars give their own, unrounded: amount × rate is then exactly those dinars
 * again, here and when a pull recalculates amount_iqd.
 */
export function priceOf(amount: number, iqd: number | undefined, usdToIqd: number | null): number | null {
  const set = rateSet(usdToIqd)
  if (iqd === undefined || (set !== null && toIqd(amount, 'USD', set) === iqd)) return set
  const price = iqd / amount
  return Number.isFinite(price) && price > 0 ? price : null
}

/** Whether a price is so far from the rate in Settings that it is more likely a slip. Without that rate, only a senseless one is. */
export function isFar(price: number, usdToIqd: number | null): boolean {
  const set = rateSet(usdToIqd)
  return set === null ? price < MIN_SENSIBLE_RATE : Math.abs(price / set - 1) > FAR
}

/** The dinars he most likely meant by a far-off figure: the same digits with other zeros. Null when no zeros make it right. */
export function meantDinars(amount: number, iqd: number, usdToIqd: number | null): number | null {
  if (rateSet(usdToIqd) === null) return null
  const others = [10, 100, 1000].flatMap((n) => [iqd * n, iqd / n])
  return others.find((n) => Number.isInteger(n) && !isFar(n / amount, usdToIqd)) ?? null
}

/** The price as a rate for Settings, which shows two decimals. Null when it is the rate there already, give or take 1%. */
export function rateToOffer(price: number, usdToIqd: number | null): number | null {
  const set = rateSet(usdToIqd)
  if (set !== null && Math.abs(price / set - 1) < SAME - EPSILON) return null
  return price < MIN_SENSIBLE_RATE ? null : round2(price)
}
