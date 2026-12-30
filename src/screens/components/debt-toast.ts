import { formatAmount } from '../../domain/money'
import type { Debt } from '../../domain/types'
import { debtTitle, plain } from '../../money/debt-words'
import { pushPending } from '../../sync/sync'
import { showToast } from './toast-store'

/** What was done, with Undo. Undo runs `undo`, starts a sync so the Sheet follows, and says how that ended. */
export function showUndoable({ text, detail, amount, note, undo, undone }: { text: string; detail: string; amount?: string; note?: string; undo: () => Promise<void>; undone: string }) {
  showToast({
    text, detail, amount, note,
    action: {
      label: 'Undo',
      run: async () => {
        await undo()
        pushPending().catch(() => {})
        showToast(undone)
      },
    },
  })
}

/** "Saved · Lent to Ali · 20,000 IQD". */
export const debtDetail = (d: Debt) => ({ detail: plain(debtTitle(d)), amount: formatAmount(d.amount, d.currency) })
