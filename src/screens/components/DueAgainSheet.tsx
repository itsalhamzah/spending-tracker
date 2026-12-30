import { shortDate } from '../../domain/dates'
import { useToday } from '../../hooks/useToday'
import type { DueChange } from '../../money/due-again'
import { Sheet } from './Sheet'
import { primaryButton, secondaryButton } from './ui'

/** Asked before a payment is deleted when the app can't tell whether it is the one that moved the due date. Closing it deletes nothing. */
export function DueAgainSheet({ change: { payment, due }, onAnswer, onClose }: { change: DueChange; onAnswer: (dueAgain: boolean) => void; onClose: () => void }) {
  const today = useToday()
  const back = shortDate(due, today)
  const now = shortDate(payment.next_due, today)
  return (
    <Sheet title="Delete this payment?" onClose={onClose}>
      <p className="[overflow-wrap:anywhere]">
        Is <bdi className="font-medium">{payment.name}</bdi> due again on {back}? <span className="text-muted">{payment.active ? `Now it is due on ${now}.` : 'Now it has ended.'}</span>
      </p>
      <div className="mt-4 space-y-2">
        <button type="button" className={`${primaryButton} w-full`} onClick={() => onAnswer(true)}>Delete, due again on {back}</button>
        <button type="button" className={`${secondaryButton} w-full`} onClick={() => onAnswer(false)}>{payment.active ? `Delete, keep ${now}` : 'Delete, it stays ended'}</button>
      </div>
    </Sheet>
  )
}
