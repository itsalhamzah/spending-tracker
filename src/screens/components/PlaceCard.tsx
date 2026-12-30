import { Ellipsis, PiggyBank } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { shortDate } from '../../domain/dates'
import { formatAmount, formatPlain, parseAmount, roundMoney } from '../../domain/money'
import type { MoveType, Recurring } from '../../domain/types'
import type { SavingsBalance } from '../../money/balances'
import type { MoveInput } from '../../money/moves'
import { Amount, AmountText } from './Amount'
import { AmountInput } from './AmountInput'
import { Disc } from './discs'
import { useExchange } from './exchange-form'
import { ExchangeFields, FarPrice } from './ExchangeFields'
import { SavingsForm } from './SavingsForm'
import { Sheet } from './Sheet'
import { cardClass, primaryButton, secondaryButton, smallButton } from './ui'

type Panel = 'update' | 'move' | 'more' | null

function isShort(row: SavingsBalance, payment: Recurring, usdToIqd: number | null): boolean {
  const { place, balance, balance_iqd } = row
  if (place.currency === payment.currency) return balance < payment.amount
  if (usdToIqd === null || usdToIqd <= 0) return false
  const need = payment.currency === 'USD' ? payment.amount * usdToIqd : payment.amount
  return balance_iqd < need
}

/** What a dollar place was paid for in dinars. Nothing for a dinar place, or when the rate in Settings says it. */
type Paid = Pick<MoveInput, 'iqd' | 'newRate'>

export interface PlaceActions {
  busy: boolean
  updateBalance: (row: SavingsBalance, actual: number) => Promise<boolean>
  move: (row: SavingsBalance, type: MoveType, amount: number, paid: Paid) => Promise<boolean>
  edit: (row: SavingsBalance, name: string, goal: number | null) => Promise<boolean>
  archive: (row: SavingsBalance) => Promise<boolean>
}

export function PlaceCard({ row, payments, usdToIqd, today, actions, children }: {
  row: SavingsBalance; payments: Recurring[]; usdToIqd: number | null; today: string; actions: PlaceActions; children?: ReactNode
}) {
  const { place, balance, balance_iqd } = row
  const [panel, setPanel] = useState<Panel>(null)
  const goal = place.goal && place.goal > 0 ? place.goal : null
  const shown = Math.min(Math.max(balance, 0), goal ?? 0)
  const mine = payments.filter((r) => r.pay_from === place.id && r.active && !r.deleted)
  const close = () => setPanel(null)
  /** After a successful save the panel closes, so a second tap cannot write the same move again. */
  const submit = async (run: Promise<boolean>) => { if (await run) close() }

  return (
    <li className={`${cardClass} p-3`}>
      <div className="flex items-center gap-3">
        <Disc color="var(--color-good)"><PiggyBank size={18} /></Disc>
        <h3 className="line-clamp-2 min-w-0 flex-1 font-semibold leading-snug [overflow-wrap:anywhere]">{place.name}</h3>
        <div className="shrink-0 text-right">
          <p className="font-semibold"><Amount value={balance} currency={place.currency} /></p>
          {place.currency === 'USD' && usdToIqd !== null && usdToIqd > 0 && (
            <p className="amount text-sm text-muted tabular-nums">{`≈ ${formatAmount(balance_iqd, 'IQD')}`}</p>
          )}
        </div>
      </div>
      {goal && (
        <div className="mt-3">
          <div role="progressbar" aria-label={`${place.name} goal`} aria-valuemin={0} aria-valuenow={shown} aria-valuemax={goal} className="h-2 overflow-hidden rounded-full bg-line">
            <div className="h-full rounded-full bg-good" style={{ width: `${Math.min(100, (shown / goal) * 100)}%` }} />
          </div>
          <div className="mt-1.5 flex justify-between gap-3 text-sm text-muted tabular-nums">
            <span className="amount">{`${formatPlain(balance, place.currency)} of ${formatPlain(goal, place.currency)}`}</span>
            <span>{`${Math.floor((shown / goal) * 100)}%`}</span>
          </div>
        </div>
      )}
      {mine.length > 0 && (
        <ul className="mt-3 space-y-1 text-sm">
          {mine.map((r) => (
            <li key={r.id} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <span><AmountText>{`${r.name} ${formatAmount(r.amount, r.currency)} due ${shortDate(r.next_due, today)}`}</AmountText></span>
              {isShort(row, r, usdToIqd) && <span className="font-medium text-bad">Not enough yet</span>}
            </li>
          ))}
        </ul>
      )}

      {children}
      <div className="mt-3 flex gap-2">
        <button type="button" className={`${smallButton} flex-1 whitespace-nowrap max-[359px]:px-1`} onClick={() => setPanel('update')}>Update balance</button>
        <button type="button" className={`${smallButton} flex-1 whitespace-nowrap max-[359px]:px-1`} onClick={() => setPanel('move')}>Move money</button>
        <button type="button" aria-label="More" className={`${smallButton} shrink-0 max-[359px]:px-3`} onClick={() => setPanel('more')}><Ellipsis size={18} aria-hidden="true" /></button>
      </div>

      {panel === 'update' && <UpdateSheet row={row} busy={actions.busy} onClose={close} onSave={(actual) => void submit(actions.updateBalance(row, actual))} />}
      {panel === 'move' && <MoveSheet row={row} usdToIqd={usdToIqd} busy={actions.busy} onClose={close} onSave={(type, amount, paid) => void submit(actions.move(row, type, amount, paid))} />}
      {panel === 'more' && (
        <SavingsForm existing={place} busy={actions.busy} onClose={close} onSave={(p) => void submit(actions.edit(row, p.name, p.goal))}>
          <Archive empty={roundMoney(balance, place.currency) === 0} paysFor={mine.length > 0} busy={actions.busy} onArchive={() => void submit(actions.archive(row))} />
        </SavingsForm>
      )}
    </li>
  )
}

interface PanelProps { row: SavingsBalance; busy: boolean; onClose: () => void }

/** Which place, and what the app thinks is in it. */
function Now({ row: { place, balance } }: { row: SavingsBalance }) {
  return <p className="text-sm text-muted [overflow-wrap:anywhere]">{place.name} · <span className="amount tabular-nums">{formatAmount(balance, place.currency)}</span> now</p>
}

function UpdateSheet({ row, busy, onClose, onSave }: PanelProps & { onSave: (actual: number) => void }) {
  const { place } = row
  const [text, setText] = useState('')
  const actual = parseAmount(text, place.currency)
  const ready = actual !== null && actual >= 0 && !busy
  return (
    <Sheet title="Update balance" typed={text !== ''} onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (ready) onSave(actual) }}>
        <Now row={row} />
        <AmountInput label="Actual balance" value={text} currency={place.currency} onChange={setText} autoFocus />
        <p className="text-sm text-muted">The difference goes into History.</p>
        <button type="submit" className={`${primaryButton} w-full`} disabled={!ready}>Save balance</button>
      </form>
    </Sheet>
  )
}

function MoveSheet({ row, usdToIqd, busy, onClose, onSave }: PanelProps & { usdToIqd: number | null; onSave: (type: MoveType, amount: number, paid: Paid) => void }) {
  const { place } = row
  const [text, setText] = useState('')
  const [direction, setDirection] = useState<MoveType>('to_savings')
  const amount = parseAmount(text, place.currency)
  const exchange = useExchange(text, usdToIqd)
  const inDollars = place.currency === 'USD'
  const ready = amount !== null && amount > 0 && (!inDollars || exchange.ready) && !busy
  return (
    <Sheet title="Move money" typed={text !== '' || exchange.touched} onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (ready) onSave(direction, amount, inDollars ? exchange.input : {}) }}>
        <Now row={row} />
        <div role="radiogroup" aria-label="Direction" className="flex gap-1 rounded-xl bg-bg p-1">
          {(['to_savings', 'from_savings'] as const).map((d) => (
            <label key={d} className={`flex min-h-11 flex-1 cursor-pointer items-center justify-center rounded-lg px-3 text-sm font-medium has-focus-visible:outline-2 has-focus-visible:outline-accent ${direction === d ? 'bg-line text-text' : 'text-muted'}`}>
              <input type="radio" name={`direction-${place.id}`} className="sr-only" checked={direction === d} onChange={() => setDirection(d)} />
              {d === 'to_savings' ? 'To savings' : 'From savings'}
            </label>
          ))}
        </div>
        <AmountInput label="Amount" value={text} currency={place.currency} onChange={setText} autoFocus />
        {inDollars && <ExchangeFields exchange={exchange} direction={direction} />}
        {inDollars && <FarPrice exchange={exchange} />}
        <button type="submit" className={`${primaryButton} w-full`} disabled={!ready}>Move</button>
      </form>
    </Sheet>
  )
}

/** Archiving needs an empty place that nothing is paid from. The rule is said only when it gets in the way. */
function Archive({ empty, paysFor, busy, onArchive }: { empty: boolean; paysFor: boolean; busy: boolean; onArchive: () => void }) {
  const [tried, setTried] = useState(false)
  const reason = !empty ? 'To archive this place, move the money out first.' : paysFor ? 'A payment is paid from here' : null
  return (
    <div className="mt-4 border-t border-line pt-4">
      <button type="button" className={`${secondaryButton} w-full`} disabled={busy} onClick={() => (reason ? setTried(true) : onArchive())}>Archive</button>
      {tried && reason && <p role="alert" className="mt-2 text-sm text-text">{reason}</p>}
    </div>
  )
}
