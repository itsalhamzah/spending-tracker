import { type FormEvent, useState } from 'react'
import { saveRecord } from '../../db/records'
import { localDate } from '../../domain/dates'
import { formatForInput, parseAmount } from '../../domain/money'
import { saveSettings } from '../../settings'
import { AmountInput } from './AmountInput'
import { useGuardedSave } from './guarded-save'
import { savedRecordWithUndo, signedAmount } from './saved-toast'
import { Sheet } from './Sheet'
import { showToast } from './toast-store'
import { cardClass, primaryButton, secondaryButton } from './ui'

/**
 * Saves what he really has, as the difference from what the app thinks he has. Also when it matches: the entry of 0 says that
 * all before it was in what he counted, so correcting an older purchase later doesn't take the money off again.
 */
async function saveEveryday(actual: number, everyday: number) {
  const diff = actual - everyday
  const saved = await saveRecord('moves', {
    date: localDate(), type: 'update', savings_id: null, amount: diff, currency: 'IQD', fx_rate: 1, amount_iqd: diff, note: 'Balance update',
  })
  saveSettings({ countedOn: localDate() })
  showToast(diff === 0 ? 'It matches' : savedRecordWithUndo('moves', saved.id, `Everyday balance · ${signedAmount(diff, 'IQD')}`))
}

export function UpdateEveryday({ everyday, onClose }: { everyday: number; onClose: () => void }) {
  const [text, setText] = useState(formatForInput(everyday, 'IQD'))
  const { busy, run } = useGuardedSave(onClose)
  const actual = parseAmount(text, 'IQD')

  function save(e: FormEvent) {
    e.preventDefault()
    if (actual !== null) void run(() => saveEveryday(actual, everyday))
  }

  return (
    <Sheet title="Update everyday money" onClose={onClose}>
      <form className="space-y-4" onSubmit={save}>
        <p className="text-sm text-muted">How much everyday money do you actually have now?</p>
        <AmountInput label="Actual amount" value={text} currency="IQD" onChange={setText} />
        <div className="flex gap-2">
          <button type="button" className={`${secondaryButton} flex-1`} onClick={onClose}>Cancel</button>
          <button type="submit" className={`${primaryButton} flex-[2]`} disabled={actual === null || busy}>Save</button>
        </div>
      </form>
    </Sheet>
  )
}

/** The first question of all, in place of a row of zeros. */
export function StartingMoney({ everyday }: { everyday: number }) {
  const [text, setText] = useState('')
  const { busy, run } = useGuardedSave()
  const actual = parseAmount(text, 'IQD')

  function save(e: FormEvent) {
    e.preventDefault()
    if (actual !== null) void run(() => saveEveryday(actual, everyday))
  }

  return (
    <form aria-labelledby="starting-money" className={`${cardClass} p-4`} onSubmit={save}>
      <h2 id="starting-money" className="mb-3 text-lg font-semibold">How much cash do you have now?</h2>
      <AmountInput label="Cash you have" value={text} currency="IQD" onChange={setText} />
      <button type="submit" className={`${primaryButton} mt-3 w-full`} disabled={actual === null || actual === everyday || busy}>Save</button>
    </form>
  )
}
