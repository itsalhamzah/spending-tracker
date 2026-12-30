import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowRight, ChevronRight } from 'lucide-react'
import { useState } from 'react'
import { db } from '../../db/db'
import { listRecords } from '../../db/records'
import { listReceipts } from '../../db/repo'
import { dayLabel, shortDate } from '../../domain/dates'
import { formatAmount, roundMoney, toIqd } from '../../domain/money'
import { type Currency, PAYMENT_METHOD_LABELS, type Receipt } from '../../domain/types'
import { useSave } from '../../hooks/useSave'
import { useSettings } from '../../hooks/useSettings'
import { useToday } from '../../hooks/useToday'
import type { SavingsBalance } from '../../money/balances'
import { RATE_MESSAGE } from '../../money/moves'
import { movedBack, moveOldPurchases, oldPurchases, planOldPurchases } from '../../money/old-purchases'
import { methodOf } from '../../money/paid-from'
import { EVERYDAY } from '../../money/pots'
import { loadSettings, saveSettings } from '../../settings'
import { pushPending } from '../../sync/sync'
import { AmountText } from './Amount'
import { receiptTitle } from './history-entry'
import { RowAmount } from './RowAmount'
import { Sheet } from './Sheet'
import { showToast } from './toast-store'
import { primaryButton } from './ui'

const purchases = (n: number) => `${n} ${n === 1 ? 'purchase' : 'purchases'}`

/** Remembers on this phone that a place's purchases are right as they are, or takes that back. */
function setRight(id: string, right: boolean) {
  const others = (loadSettings().purchasesRight ?? []).filter((p) => p !== id)
  saveSettings({ purchasesRight: right ? [...others, id] : others })
}

/** "12 purchases by Qi Card were taken from everyday money", on the card of the place "QI Card", until they are moved or said to be right. */
export function OldPurchases({ row, everyday }: { row: SavingsBalance; everyday: number }) {
  const { purchasesRight } = useSettings()
  const { place } = row
  const method = methodOf(place)
  const ask = method !== null && !purchasesRight?.includes(place.id)
  const found = useLiveQuery(async () => (ask ? oldPurchases(place, await listReceipts()) : []), [ask, place])
  const [open, setOpen] = useState(false)
  if (!ask || !found?.length) return null
  return (
    <>
      <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)} className="mt-2 flex min-h-11 w-full items-center justify-between gap-2 text-left text-sm text-muted active:text-text">
        {`${purchases(found.length)} by ${PAYMENT_METHOD_LABELS[method]} ${found.length === 1 ? 'was' : 'were'} taken from everyday money`}
        <ChevronRight size={16} className="shrink-0" aria-hidden="true" />
      </button>
      {open && <Purchases row={row} everyday={everyday} found={found} label={PAYMENT_METHOD_LABELS[method]} onClose={() => setOpen(false)} />}
    </>
  )
}

const NONE: ReadonlySet<string> = new Set()
const check = 'h-5 w-5 shrink-0 accent-text'

/** Which of them to move, and what that does to both balances. Nothing changes before the button. */
function Purchases({ row: { place, balance }, everyday, found, label, onClose }: {
  row: SavingsBalance; everyday: number; found: Receipt[]; label: string; onClose: () => void
}) {
  const today = useToday()
  const { usdToIqd } = useSettings()
  const { busy, run } = useSave(showToast)
  const [left, setLeft] = useState(NONE) // the unticked ones
  const ids = found.map((r) => r.id)
  const data = useLiveQuery(async () => {
    const [items, moves, places] = await Promise.all([db.items.where('receipt_id').anyOf(ids).toArray(), listRecords('moves'), listRecords('savings')])
    const names = new Map<string, string[]>()
    for (const i of items.sort((a, b) => a.line - b.line)) names.set(i.receipt_id, [...(names.get(i.receipt_id) ?? []), i.item])
    return { names, moves, places }
  }, [ids.join()])
  if (!data) return null

  const chosen = found.filter((r) => !left.has(r.id))
  const total = chosen.reduce((sum, r) => sum + toIqd(r.items_total, r.currency, r.fx_rate), 0)
  const needsRate = place.currency === 'USD' && !usdToIqd && found.some((r) => r.currency === 'IQD')
  const plan = needsRate ? null : planOldPurchases(place, chosen, data.moves, data.places, usdToIqd)
  const then = (pot: string, now: number, currency: Currency) => roundMoney(now + (plan?.net.get(pot) ?? 0), currency)
  const since = found[found.length - 1].date
  const back = movedBack(place, data.moves, since)
  const tick = (id: string) => setLeft((was) => { const now = new Set(was); if (!now.delete(id)) now.add(id); return now })

  const move = () => run(async () => {
    const { moved, undo } = await moveOldPurchases(place, chosen.map((r) => r.id))
    onClose()
    showToast({ text: 'Moved', detail: `${purchases(moved)} to ${place.name}`, action: { label: 'Undo', run: async () => { await undo(); pushPending().catch(() => {}); showToast('Moved back') } } })
  })
  function keep() {
    setRight(place.id, true)
    onClose()
    showToast({ text: 'Left as they are', action: { label: 'Undo', run: () => setRight(place.id, false) } })
  }

  return (
    <Sheet title={`Paid by ${label}`} typed={left.size > 0} onClose={onClose}>
      <div className="space-y-2 text-sm text-muted [overflow-wrap:anywhere]">
        <p>{`These were taken from everyday money. Should they come out of ${place.name} instead?`}</p>
        {plan && plan.by.size > 0 && <p>A purchase from before you counted a balance doesn't change it: it was in what you counted.</p>}
        {back > 0 && (
          <p className="text-warn"><AmountText>{`You moved ${formatAmount(back, place.currency)} from ${place.name} to everyday money since ${shortDate(since, today)}. If that was for these, leave them, or they count twice.`}</AmountText></p>
        )}
      </div>
      <label className="mt-3 flex min-h-11 items-center gap-3 border-b border-line font-medium">
        <input type="checkbox" className={check} checked={left.size === 0} onChange={() => setLeft(left.size === 0 ? new Set(ids) : NONE)} />
        <span className="flex-1">{chosen.length === found.length ? `All ${found.length}` : `${chosen.length} of ${found.length}`}</span>
        <RowAmount value={total} />
      </label>
      <ul aria-label="Purchases" className="divide-y divide-line">
        {found.map((r) => {
          const names = data.names.get(r.id) ?? []
          return (
            <li key={r.id}>
              <label className="flex min-h-[52px] items-center gap-3 py-1.5">
                <input type="checkbox" className={check} checked={!left.has(r.id)} onChange={() => tick(r.id)} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{receiptTitle(r, { names, count: names.length, iqd: 0, byCategory: new Map() })}</span>
                  <span className="block text-sm text-muted">{r.items_total < 0 && 'Refund · '}{dayLabel(r.date, today)}</span>
                </span>
                <RowAmount value={r.items_total} currency={r.currency} />
              </label>
            </li>
          )
        })}
      </ul>
      {/* Stays in view while the list scrolls, and covers the sheet's own padding below it. */}
      <div className="sticky -bottom-[calc(env(safe-area-inset-bottom)+16px)] -mx-4 -mb-[calc(env(safe-area-inset-bottom)+16px)] border-t border-line bg-raised px-4 pb-[calc(env(safe-area-inset-bottom)+8px)] pt-3">
        {needsRate ? <p role="alert" className="text-sm text-warn">{RATE_MESSAGE}</p> : (
          <dl aria-label="Balances now and then" className="space-y-1 text-sm">
            <NowThen name="Everyday money" now={everyday} then={then(EVERYDAY, everyday, 'IQD')} currency="IQD" />
            <NowThen name={place.name} now={balance} then={then(place.id, balance, place.currency)} currency={place.currency} />
          </dl>
        )}
        <button type="button" className={`${primaryButton} mt-3 w-full`} disabled={busy || needsRate || chosen.length === 0} onClick={() => void move()}>{`Move ${purchases(chosen.length)}`}</button>
        <button type="button" className="mt-1 min-h-11 w-full rounded-xl text-sm font-medium text-muted active:bg-line" disabled={busy} onClick={keep}>These are right, don't show this again</button>
      </div>
    </Sheet>
  )
}

function NowThen({ name, now, then, currency }: { name: string; now: number; then: number; currency: Currency }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="min-w-0 truncate text-muted">{name}</dt>
      <dd className="flex shrink-0 items-center gap-1.5">
        <RowAmount value={now} currency={currency} className="text-muted" />
        <ArrowRight size={14} className="text-muted" aria-hidden="true" /><span className="sr-only"> will be </span>
        <RowAmount value={then} currency={currency} className={`font-medium ${then < 0 ? 'text-bad' : ''}`} />
      </dd>
    </div>
  )
}
