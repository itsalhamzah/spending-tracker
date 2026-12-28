import { ChevronRight, Pencil } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { formatAmount, formatPlain } from '../../domain/money'
import type { Balances } from '../../money/balances'
import { UpdateEveryday } from './EverydayMoney'
import { HowWorkedOut } from './HowWorkedOut'
import { RowAmount } from './RowAmount'

const iqd = (n: number) => formatAmount(n, 'IQD')

/** The one main number of Home, and what it is made of. */
export function BalanceHeader({ balances }: { balances: Balances }) {
  const [open, setOpen] = useState<'sum' | 'everyday' | null>(null)
  const { everyday, setAside, safeToSpend, owedToYou, youOwe } = balances
  const short = safeToSpend < 0
  const amount = Math.abs(safeToSpend)
  return (
    <div>
      <button type="button" aria-label={`${short ? 'Short by' : 'Safe to spend'} ${iqd(amount)}. How this is worked out`} aria-haspopup="dialog"
        className="block w-full text-left active:opacity-70" onClick={() => setOpen('sum')}>
        <span className="flex items-center gap-0.5 text-sm font-medium text-muted">
          <span>{short ? 'Short by' : 'Safe to spend'}</span><ChevronRight size={16} aria-hidden="true" />
        </span>
        <span aria-label="Safe to spend amount" className={`amount block font-semibold leading-[1.15] tabular-nums ${amount >= 10_000_000 ? 'text-[36px]' : 'text-[44px]'} ${short ? 'text-bad' : ''}`}>
          {formatPlain(amount, 'IQD')}<span className="text-lg font-medium text-muted"> IQD</span>
        </span>
      </button>
      <SplitBar everyday={everyday} setAside={setAside} />
      <div role="group" aria-label="Everyday and set aside" className="flex flex-wrap items-center justify-between gap-x-4 text-sm">
        <button type="button" aria-label={`Everyday ${iqd(everyday)}. Tap to correct it`} className="flex min-h-11 items-center gap-1.5 active:opacity-70" onClick={() => setOpen('everyday')}>
          <span className="text-muted">Everyday</span>
          <RowAmount value={everyday} className="font-medium" />
          <Pencil size={14} className="text-muted" aria-hidden="true" />
        </button>
        <span className="flex items-center gap-1.5">
          <span aria-hidden="true" className="set-aside-swatch h-2.5 w-2.5 rounded-sm" />
          <span className="text-muted">Set aside</span>
          <RowAmount value={setAside} className="font-medium" />
        </span>
      </div>
      {(owedToYou > 0 || youOwe > 0) && (
        <Link to="/debts" className="-mt-1.5 flex min-h-11 flex-wrap items-center justify-between gap-x-4 text-sm active:opacity-70">
          {owedToYou > 0 && <span className="flex items-center gap-1.5"><span className="text-muted">Owed to you</span><RowAmount value={owedToYou} className="font-medium" /></span>}
          {youOwe > 0 && <span className="flex items-center gap-1.5"><span className="text-muted">You owe</span><RowAmount value={youOwe} className="font-medium" /></span>}
        </Link>
      )}
      {open === 'sum' && <HowWorkedOut balances={balances} onClose={() => setOpen(null)} />}
      {open === 'everyday' && <UpdateEveryday everyday={everyday} onClose={() => setOpen(null)} />}
    </div>
  )
}

/**
 * Everyday money as one bar: the amber part is safe to spend, the striped part is held back for payments and debts.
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
    <div aria-hidden="true" className="mt-2 flex h-2 overflow-hidden rounded-full bg-line">
      {safe > 0 && <div className="h-full bg-accent" style={{ width: pct(safe) }} />}
      {held > 0 && <div className="set-aside-swatch h-full" style={{ width: pct(held) }} />}
      {missing > 0 && <div className="h-full bg-bad/70" style={{ width: pct(missing) }} />}
    </div>
  )
}
