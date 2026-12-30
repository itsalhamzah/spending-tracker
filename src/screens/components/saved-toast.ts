import { deleteRecord } from '../../db/records'
import { formatAmount } from '../../domain/money'
import type { Currency } from '../../domain/types'
import { pushPending } from '../../sync/sync'
import { type ToastMessage, showToast } from './toast-store'

/** "+50,000 IQD" or "-$20.00": an amount with its sign, for a change. */
export const signedAmount = (value: number, currency: Currency) =>
  `${value < 0 ? '-' : '+'}${formatAmount(Math.abs(value), currency)}`

/** The "Saved · <detail>" message with Undo. Undo runs `undo`, starts a sync so the Sheet follows, and says Removed, or `undone`. */
export function savedWithUndo(detail: string, undo: () => Promise<void>, undone = 'Removed'): ToastMessage {
  return {
    text: 'Saved',
    detail,
    action: {
      label: 'Undo',
      run: async () => {
        await undo()
        pushPending().catch(() => {})
        showToast(undone)
      },
    },
  }
}

/** Same, for a money-in or move record: Undo marks it deleted. */
export const savedRecordWithUndo = (table: 'income' | 'moves', id: string, detail: string) =>
  savedWithUndo(detail, () => deleteRecord(table, id))

/** "Deleted · <detail>" with Undo, or another word for what was done. Undo runs `restore` and starts a sync, so the Sheet follows. */
export const deletedWithUndo = (detail: string, restore: () => Promise<void>, text = 'Deleted'): ToastMessage => ({
  text,
  detail,
  action: {
    label: 'Undo',
    run: async () => {
      await restore()
      pushPending().catch(() => {})
      showToast('Restored')
    },
  },
})
