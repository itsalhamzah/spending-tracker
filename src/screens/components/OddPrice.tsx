import { formatAmount, formatPlain } from '../../domain/money'
import { payable } from '../../domain/validate'
import { primaryButton, secondaryButton } from './ui'

/** "5,003" in cash is most likely a slip, or two numbers that ran together: asks before Add. */
export function OddPrice({ prices, onAnswer }: { prices: number[]; onAnswer: (answers: [number, number][]) => void }) {
  const only = prices.length === 1 ? prices[0] : null
  return (
    <div role="group" aria-label="Odd price">
      {/* Not blurred by the eye, like the question about small prices: it only repeats what is typed above. */}
      <p className="mb-2 text-sm text-muted">
        {only === null ? `Unusual prices for cash: ${prices.map((p) => formatPlain(p, 'IQD')).join(', ')}. Are they right?` : `${formatPlain(only, 'IQD')} is an unusual price for cash. Is it right?`}
      </p>
      <div className="flex gap-2">
        <button type="button" className={`${secondaryButton} flex-auto text-sm tabular-nums`} onClick={() => onAnswer(prices.map((p) => [p, p]))}>
          {only === null ? 'Keep as typed' : `Keep ${formatAmount(only, 'IQD')}`}
        </button>
        {only !== null && (
          <button type="button" className={`${primaryButton} flex-auto text-sm tabular-nums`} onClick={() => onAnswer([[only, payable(only)]])}>{formatAmount(payable(only), 'IQD')}</button>
        )}
      </div>
    </div>
  )
}
