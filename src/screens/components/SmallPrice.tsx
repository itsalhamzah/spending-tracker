import { formatAmount } from '../../domain/money'
import type { DraftItem } from '../../domain/types'
import { primaryButton, secondaryButton } from './ui'

/** "taxi 5" nearly always means 5,000: asks before Add when a price is below the smallest note. */
export function SmallPrice({ items, onAnswer }: { items: DraftItem[]; onAnswer: (answer: 'thousands' | 'typed') => void }) {
  const only = items.length === 1 ? items[0].line_total! : null
  return (
    <div role="group" aria-label="Small price">
      {/* Not blurred by the eye: he has to read these to choose, and they only repeat what is typed above. */}
      <p className="mb-2 text-sm text-muted">{only === null ? `${items.length} prices look too small. Did you mean thousands?` : 'That looks too small. Did you mean thousands?'}</p>
      {/* The likely answer is on the right, where Add appears next, so a double tap can't open the editor instead. */}
      <div className="flex gap-2">
        <button type="button" className={`${secondaryButton} flex-auto text-sm tabular-nums`} onClick={() => onAnswer('typed')}>
          {only === null ? 'Keep as typed' : `Keep ${formatAmount(only, 'IQD')}`}
        </button>
        <button type="button" className={`${primaryButton} flex-auto text-sm tabular-nums`} onClick={() => onAnswer('thousands')}>
          {only === null ? 'Read as thousands' : formatAmount(only * 1000, 'IQD')}
        </button>
      </div>
    </div>
  )
}
