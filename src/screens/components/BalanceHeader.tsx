import { useState } from 'react'
import { saveRecord } from '../../db/records'
import { localDate } from '../../domain/dates'
import { formatAmount, formatForInput, parseAmount } from '../../domain/money'
import type { Balances } from '../../money/balances'
import { pushPending } from '../../sync/sync'
import { Field, inputClass, primaryButton, secondaryButton } from './ui'

const iqd = (n: number) => formatAmount(n, 'IQD')

export function BalanceHeader({ balances }: { balances: Balances }) {
  const [updating, setUpdating] = useState(false)
  const short = balances.safeToSpend < 0
  return (
    <div className="mb-2">
      <p className="text-sm font-medium text-muted">Safe to spend</p>
      <p aria-label="Safe to spend amount" className={`text-[40px] font-semibold leading-tight tracking-tight tabular-nums ${short ? 'text-red-400' : ''}`}>
        {iqd(balances.safeToSpend)}
      </p>
      {short && <p className="text-sm text-red-400">short by {iqd(-balances.safeToSpend)}</p>}
      <p aria-label="Everyday and set aside" className="mt-1 text-sm text-muted">
        <button type="button" className="underline decoration-dotted underline-offset-4" onClick={() => setUpdating(true)}>
          Everyday {iqd(balances.everyday)}
        </button>
        {' · '}set aside {iqd(balances.setAside)}
      </p>
      <p aria-label="Savings and total" className="text-sm text-muted">Savings {iqd(balances.savingsTotal)} · Total {iqd(balances.total)}</p>
      {updating && <UpdateEveryday everyday={balances.everyday} onClose={() => setUpdating(false)} />}
    </div>
  )
}

function UpdateEveryday({ everyday, onClose }: { everyday: number; onClose: () => void }) {
  const [text, setText] = useState(formatForInput(everyday, 'IQD'))
  const [busy, setBusy] = useState(false)
  const actual = parseAmount(text, 'IQD')

  async function save() {
    if (actual === null) return
    setBusy(true)
    try {
      const diff = actual - everyday
      if (diff !== 0) {
        await saveRecord('moves', {
          date: localDate(), type: 'update', savings_id: null, amount: diff, currency: 'IQD', fx_rate: 1, amount_iqd: diff, note: 'Balance update',
        })
        pushPending().catch(() => {})
      }
      onClose()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div role="dialog" aria-modal="true" aria-label="Update everyday money" className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 p-4">
      <div className="w-full max-w-sm space-y-4 rounded-2xl border border-line bg-surface p-4">
        <h2 className="text-lg font-semibold">Update everyday money</h2>
        <p className="text-sm text-muted">How much everyday money do you actually have now?</p>
        <Field label="Actual amount (IQD)">
          <input className={inputClass} inputMode="numeric" value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
        <div className="flex gap-3">
          <button type="button" className={`${primaryButton} flex-1`} disabled={actual === null || busy} onClick={() => void save()}>Save</button>
          <button type="button" className={secondaryButton} onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  )
}
