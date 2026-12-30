import { formatAmount, formatForInput } from '../../domain/money'
import type { MoveType } from '../../domain/types'
import { formatRate } from '../../money/exchange'
import { AmountText } from './Amount'
import { AmountInput } from './AmountInput'
import type { Exchange } from './exchange-form'
import { primaryButton, secondaryButton } from './ui'

/** The dinars paid for the dollars or got for them, what that is for $100, as the price is said in Iraq, and a tick to keep it as the rate. */
export function ExchangeFields({ exchange: x, direction }: { exchange: Exchange; direction: MoveType }) {
  return (
    <div onFocus={x.enter}>
      <AmountInput label={direction === 'to_savings' ? 'You paid' : 'You got'} value={x.text} currency="IQD" onChange={x.type} onBlur={x.leave} />
      {/* Its room is kept while there is no price. Not blurred by the eye: what a dollar costs says nothing about his money. */}
      <p className="mt-1.5 min-h-5 text-sm text-muted tabular-nums">{x.price !== null && `${formatAmount(x.price * 100, 'IQD')} for $100`}</p>
      {x.offered !== null && (
        <label className="-mb-2 flex min-h-11 items-center gap-3 text-sm text-muted">
          <input type="checkbox" className="h-5 w-5 shrink-0 accent-text" checked={x.ticked} onChange={(e) => x.tick(e.target.checked)} />
          {`Use ${formatRate(x.offered)} as the rate from now on`}
        </label>
      )}
    </div>
  )
}

/** Side by side on a narrow phone too, so the figure he meant isn't out of sight below the other. */
const answer = 'flex-auto text-sm max-[359px]:px-2'

/** 84,000 for $500 is most likely a slip: asks before Add, like OddPrice. */
export function FarPrice({ exchange: { question, type } }: { exchange: Exchange }) {
  if (!question) return null
  const { iqd, dollars, meant, keep } = question
  return (
    <div role="group" aria-label="Unusual price">
      <p className="mb-2 text-sm text-muted"><AmountText>{`Is ${formatAmount(iqd, 'IQD')} right for ${formatAmount(dollars, 'USD')}?`}</AmountText></p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={`${secondaryButton} ${answer}`} onClick={keep}><span><AmountText>{`Keep ${formatAmount(iqd, 'IQD')}`}</AmountText></span></button>
        {meant !== null && (
          <button type="button" className={`${primaryButton} ${answer}`} onClick={() => type(formatForInput(meant, 'IQD'))}><AmountText>{formatAmount(meant, 'IQD')}</AmountText></button>
        )}
      </div>
    </div>
  )
}
