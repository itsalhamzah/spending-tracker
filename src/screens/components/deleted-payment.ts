import { shortDate } from '../../domain/dates'
import type { DueChange } from '../../money/due-again'
import { deletedWithUndo } from './saved-toast'
import type { ToastMessage } from './toast-store'

/** Says what happened to the due date. The date comes before the name, so a long name can't push it out of sight. */
export function deletedPayment({ kind, payment, due }: DueChange, today: string, undo: () => Promise<void>): ToastMessage {
  const date = shortDate(due, today)
  if (kind === 'back') return deletedWithUndo(payment.name, undo, `Due again on ${date}`)
  return deletedWithUndo(`${payment.active ? `still due on ${date}` : 'the payment has ended'} · ${payment.name}`, undo)
}
