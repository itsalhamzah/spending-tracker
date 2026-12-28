import { formatPlain } from '../../domain/money'
import type { Currency } from '../../domain/types'

// Class "amount" is what the eye on Home blurs, so every amount on every screen has it.

/** "650,000 IQD" with a small grey unit, or "$12.50". */
export function Amount({ value, currency = 'IQD', className = '' }: { value: number; currency?: Currency; className?: string }) {
  return (
    <span className={`amount tabular-nums ${className}`}>
      {formatPlain(value, currency)}
      {currency === 'IQD' && <span className="text-[0.75em] font-normal text-muted"> IQD</span>}
    </span>
  )
}

/** The one large number of a screen. From 8 digits it is a step smaller, so 12,500,000 fits a narrow phone. */
export function BigAmount({ value, className = '' }: { value: number; className?: string }) {
  const long = String(Math.abs(Math.round(value))).length >= 8
  return (
    <span className={`amount whitespace-nowrap font-semibold leading-none tracking-tight tabular-nums ${long ? 'text-[36px]' : 'text-[44px]'} ${className}`}>
      {formatPlain(value, 'IQD')}
      <span className="text-lg font-normal tracking-normal text-muted"> IQD</span>
    </span>
  )
}

const WITH_UNIT = /([+~-]?(?:\$[\d,]+(?:\.\d+)?|[\d,]+ IQD))/

/** A sentence with amounts in it ("About 8,750 IQD a day"): only the amounts are blurred, so the words still say what is hidden. */
export function AmountText({ children }: { children: string }) {
  return children.split(WITH_UNIT).map((part, i) => (i % 2 ? <span key={i} className="amount tabular-nums">{part}</span> : part))
}
