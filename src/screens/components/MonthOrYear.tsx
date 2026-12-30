import type { Span } from '../../hooks/useMonthOrYear'
import { Segments } from './Segments'

const SPANS = [{ value: 'month', label: 'Month' }, { value: 'year', label: 'Year' }] as const

export function MonthOrYear({ value, onChange }: { value: Span; onChange: (value: Span) => void }) {
  return (
    <div className="mb-3 rounded-xl border border-line">
      <Segments label="Month or year" name="insights-by" options={SPANS} value={value} onChange={onChange} />
    </div>
  )
}
