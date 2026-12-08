import { Pencil } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { saveRecord } from '../../db/records'
import { localDate } from '../../domain/dates'
import { formatAmount, formatForInput, parseAmount } from '../../domain/money'
import type { Balances } from '../../money/balances'
import { pushPending } from '../../sync/sync'
import { savedRecordWithUndo, signedAmount } from './saved-toast'
import { showToast } from './toast-store'
import { Field, inputClass, primaryButton, secondaryButton } from './ui'

const iqd = (n: number) => formatAmount(n, 'IQD')

export function BalanceHeader({ balances }: { balances: Balances }) {
  const [updating, setUpdating] = useState(false)
  const { everyday, setAside, safeToSpend } = balances
  const short = safeToSpend < 0
  return (
    <div className="mb-1">
      <p className="text-sm font-medium text-muted">Safe to spend</p>
      <p aria-label="Safe to spend amount" className={`text-[44px] font-semibold leading-[1.1] tracking-tight tabular-nums ${short ? 'text-red-400' : ''}`}>
        {iqd(safeToSpend)}
      </p>
      {short && <p className="text-sm text-red-400">short by {iqd(-safeToSpend)}</p>}
      <SplitBar everyday={everyday} setAside={setAside} />
      {everyday === 0 && setAside === 0 && balances.savingsTotal === 0 && (
        <button type="button" className={`${secondaryButton} mt-3 w-full`} onClick={() => setUpdating(true)}>
          Enter the money you have now
        </button>
      )}
      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
        <div aria-label="Everyday and set aside" className="contents">
          <Figure label={
            <button type="button" className="inline-flex items-center gap-1 text-muted active:text-text" onClick={() => setUpdating(true)}
              aria-label={`Everyday ${iqd(everyday)}. Tap to correct it`}>
              Everyday<Pencil size={12} aria-hidden="true" />
            </button>
          } value={iqd(everyday)} />
          <Figure label={<span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="set-aside-swatch h-2.5 w-2.5 rounded-sm" />Set aside</span>} value={iqd(setAside)} />
        </div>
        <div aria-label="Savings and total" className="contents">
          <Figure label="Savings" value={iqd(balances.savingsTotal)} />
          <Figure label="Total" value={iqd(balances.total)} />
        </div>
      </dl>
      {updating && <UpdateEveryday everyday={everyday} onClose={() => setUpdating(false)} />}
    </div>
  )
}

function Figure({ label, value }: { label: ReactNode; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-muted">{label}</dt>
      <dd className="truncate font-medium tabular-nums">{value}</dd>
    </div>
  )
}

/**
 * Everyday money as one bar: the amber part is safe to spend, the striped part is held back for payments.
 * When more is held back than there is, the bar is all stripes with a red end.
 */
function SplitBar({ everyday, setAside }: { everyday: number; setAside: number }) {
  if (everyday <= 0 && setAside <= 0) return null
  const whole = Math.max(everyday, setAside, 1)
  const safe = Math.max(0, everyday - setAside)
  const held = Math.min(setAside, Math.max(everyday, 0))
  const missing = Math.max(0, setAside - Math.max(everyday, 0))
  const pct = (n: number) => `${(n / whole) * 100}%`
  return (
    <div aria-hidden="true" className="mt-3 flex h-2.5 overflow-hidden rounded-full bg-line">
      {safe > 0 && <div className="h-full bg-accent" style={{ width: pct(safe) }} />}
      {held > 0 && <div className="set-aside-swatch h-full" style={{ width: pct(held) }} />}
      {missing > 0 && <div className="h-full bg-red-500/70" style={{ width: pct(missing) }} />}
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
        const saved = await saveRecord('moves', {
          date: localDate(), type: 'update', savings_id: null, amount: diff, currency: 'IQD', fx_rate: 1, amount_iqd: diff, note: 'Balance update',
        })
        pushPending().catch(() => {})
        showToast(savedRecordWithUndo('moves', saved.id, `Everyday balance · ${signedAmount(diff, 'IQD')}`))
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
