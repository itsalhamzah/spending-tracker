import { useSearchParams } from 'react-router-dom'
import { saveSettings } from '../settings'
import { useSettings } from './useSettings'
import { useToday } from './useToday'

export type Span = 'month' | 'year'

/**
 * Whether Insights shows a month or a year, and how to change it. An address with a month or a year in it decides, so a month
 * tapped in the year opens and Back returns; without one it is what he chose last. Changing it stays in the year he is looking at.
 */
export function useMonthOrYear(): [Span, (next: Span) => void] {
  const { insightsBy = 'month' } = useSettings()
  const today = useToday()
  const [params, setParams] = useSearchParams()
  const by = params.has('month') ? 'month' : params.has('year') ? 'year' : insightsBy
  const choose = (next: Span) => {
    const year = (params.get('month') ?? params.get('year') ?? '').slice(0, 4)
    const past = /^\d{4}$/.test(year) && year < today.slice(0, 4)
    saveSettings({ insightsBy: next })
    setParams(!past ? {} : next === 'year' ? { year } : { month: `${year}-12` }, { replace: true })
  }
  return [by, choose]
}
