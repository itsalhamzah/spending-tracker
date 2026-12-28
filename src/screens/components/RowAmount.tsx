import { formatPlain } from '../../domain/money'
import type { Currency } from '../../domain/types'

/** An amount in a row: "5,000" or "$12.50". The dinars are said to a screen reader, but not drawn. */
export function RowAmount({ value, currency = 'IQD', className = '' }: { value: number; currency?: Currency; className?: string }) {
  return (
    <span className={`amount tabular-nums ${className}`}>
      {formatPlain(value, currency)}
      {currency === 'IQD' && <span className="sr-only"> IQD</span>}
    </span>
  )
}
