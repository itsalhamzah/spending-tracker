import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect } from 'react'
import { shortDate } from '../domain/dates'
import { rateAge, usesDollars } from '../money/rate-age'
import { saveSettings } from '../settings'
import { useSettings } from './useSettings'
import { useToday } from './useToday'

const RATE = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 })

/** The age of the dollar rate today. A rate without a day gets the day it was noticed, so that one too is old in the end. */
export function useRateAge() {
  const settings = useSettings()
  const today = useToday()
  const age = rateAge(settings, today)
  const unnoticed = age !== null && age.setOn === null && !settings.rateNoticedOn
  useEffect(() => { if (unnoticed) saveSettings({ rateNoticedOn: today }) }, [unnoticed, today])
  return { age, today, rate: RATE.format(settings.usdToIqd ?? 0) }
}

/** What Money says about an old rate, only to someone who uses dollars; null when there is nothing to say, undefined until that is known. */
export function useOldRate(): string | null | undefined {
  const { age, today, rate } = useRateAge()
  const old = age?.old ?? false
  const uses = useLiveQuery(async () => old && usesDollars(today), [old, today])
  if (!old) return null
  if (uses === undefined) return undefined
  return uses ? `Dollar rate ${age?.setOn ? `from ${shortDate(age.setOn, today)}` : 'over 30 days old'}. Still ${rate}?` : null
}
