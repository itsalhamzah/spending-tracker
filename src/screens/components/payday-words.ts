import { shortDate } from '../../domain/dates'
import type { Payday } from '../../domain/types'
import { whyItStays } from '../../money/counts'
import type { Saved } from '../../money/paydays'
import { daysUntil } from '../../money/schedule'
import { incomeTitle } from './history-entry'
import { deletedWithUndo, savedWithUndo, signedAmount } from './saved-toast'
import type { ToastMessage } from './toast-store'

/** "today", "tomorrow", "in 2 days" or "on 1 Dec". */
export function whenWords(date: string, today: string): string {
  const days = daysUntil(date, today)
  return days === 0 ? 'today' : days === 1 ? 'tomorrow' : days === 2 ? 'in 2 days' : `on ${shortDate(date, today)}`
}
export const expectedWords = (date: string, today: string) => `expected ${whenWords(date, today)}`
export const capital = (text: string) => text[0].toUpperCase() + text.slice(1)

const nextWords = (p: Payday, today: string) => (p.active ? `The next one is ${expectedWords(p.next_due, today)}.` : undefined)
/** For income that was deleted: Home asks about it once more. */
export const againWords = (p: Payday, today: string) => `It is expected again ${whenWords(p.next_due, today)}.`

/** What was added, why a balance stays the same, and when it comes again. */
export async function incomeSaved({ income, payday, undo }: Saved, today: string): Promise<ToastMessage> {
  const why = await whyItStays({ after: { table: 'income', row: income } })
  return {
    ...savedWithUndo(`${incomeTitle(income)} · ${signedAmount(income.amount, income.currency)}`, undo),
    note: [why, payday && nextWords(payday, today)].filter(Boolean).join(' ') || undefined,
  }
}

/** For what was done to a payday other than adding income: skipped, stopped and so on. */
export const paydayChanged = (text: string, { payday, undo }: { payday: Payday; undo: () => Promise<void> }, today: string): ToastMessage =>
  ({ ...deletedWithUndo(payday.name, undo, text), note: nextWords(payday, today) })
