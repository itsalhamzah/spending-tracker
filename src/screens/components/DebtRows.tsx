import { ArrowDownLeft, ArrowUpRight, Handshake } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { shortDate } from '../../domain/dates'
import { formatAmount, formatPlain } from '../../domain/money'
import type { Currency, Debt, SavingsPlace } from '../../domain/types'
import { useDebts } from '../../hooks/useDebts'
import { type DebtDue, debtsDueSoon, personPath } from '../../money/debt-actions'
import { debtTitle, dueWords, movedWords, owesWords, personRowTitle, plain, type Words } from '../../money/debt-words'
import { DEBT_SIGN, type PersonBalance } from '../../money/debts'
import { dueLabel } from '../../money/schedule'
import { SayLine } from './debt-ui'
import { Disc, PersonDisc } from './discs'
import { rowClass } from './Row'

function RowBody({ disc, title, sub, amount, iqd, pending }: { disc: ReactNode; title: Words; sub?: ReactNode; amount?: ReactNode; iqd?: string; pending?: boolean }) {
  return (
    <>
      {disc}
      <span className="min-w-0 flex-1">
        <SayLine words={title} className="font-medium" />
        {(sub || pending) && (
          <span className="flex text-sm text-muted">
            {sub && <span className="min-w-0 truncate">{sub}</span>}
            {pending && <span className="shrink-0 whitespace-pre">{sub && ' · '}Waiting to sync</span>}
          </span>
        )}
      </span>
      {amount && (
        <span className="shrink-0 text-right tabular-nums">
          <span className="block font-medium">{amount}</span>
          {iqd && <span className="amount block text-sm text-muted">{iqd}</span>}
        </span>
      )}
    </>
  )
}

/** Where he stands with one person in one currency: "Ali owes you", "Due Friday". */
export function PersonRow({ balance: p, today }: { balance: PersonBalance; today: string }) {
  const since = p.open.reduce((first, o) => (o.debt.date < first ? o.debt.date : first), today)
  return (
    <Link to={personPath(p.key)} className={rowClass}>
      <RowBody disc={<PersonDisc name={p.person} />} title={owesWords(p.person, p.balance)}
        sub={p.due ? <span className={p.dueInDays! < 0 ? 'text-bad' : ''}>{dueWords(p.due, today)}</span> : `Since ${shortDate(since, today)}`}
        amount={<span className={`amount ${p.balance > 0 ? 'text-good' : ''}`}>{formatPlain(Math.abs(p.balance), p.currency)}</span>} />
    </Link>
  )
}

/** Someone with nothing open. */
export function SettledRow({ balance: p, today }: { balance: PersonBalance; today: string }) {
  return (
    <Link to={personPath(p.key)} className={rowClass}>
      <RowBody disc={<PersonDisc name={p.person} />} title={[{ name: p.person }]} sub={`Settled ${shortDate(p.lastActivity, today)}`} />
    </Link>
  )
}

/** A dollar row's dinars, when they are money that really moved. */
const dinarsOf = (d: { currency: Currency; amount_iqd: number; paid_from: string }) => (d.currency === 'USD' && d.paid_from !== '' ? formatPlain(d.amount_iqd, 'IQD') : undefined)

/** One debt among the other rows of History: "Lent to Ali", with its note or how the money moved below. */
export function DebtRow({ debt: d, places, onOpen }: { debt: Debt; places: SavingsPlace[]; onOpen: () => void }) {
  // Spoken with the currency, because the row leaves "IQD" out.
  const spoken = [plain(debtTitle(d)), formatAmount(d.amount, d.currency), d.note || plain(movedWords(d, places)), d.sync_status === 'pending' && 'waiting to sync']
  return (
    <button type="button" onClick={onOpen} aria-label={spoken.filter(Boolean).join(', ')} className={rowClass}>
      <RowBody disc={<PersonDisc name={d.person} />} title={debtTitle(d)} sub={d.note ? <bdi>{d.note}</bdi> : plain(movedWords(d, places))}
        amount={<span className="amount">{formatPlain(d.amount, d.currency)}</span>} iqd={dinarsOf(d)} pending={d.sync_status === 'pending'} />
    </button>
  )
}

/** One debt on the person's own screen: "You lent", then the day, the note and how the money moved. */
export function PersonDebtRow({ debt: d, places, today, onOpen }: { debt: Debt; places: SavingsPlace[]; today: string; onOpen: () => void }) {
  const Icon = d.let_go ? Handshake : DEBT_SIGN[d.type] > 0 ? ArrowUpRight : ArrowDownLeft
  return (
    <button type="button" onClick={onOpen} className={rowClass}>
      <RowBody disc={<Disc><Icon size={18} /></Disc>} title={personRowTitle(d)}
        sub={<>{shortDate(d.date, today)}{d.note && <>{' · '}<bdi>{d.note}</bdi></>}{' · '}{plain(movedWords(d, places))}</>}
        amount={<span className="amount">{formatPlain(d.amount, d.currency)}</span>} iqd={dinarsOf(d)} pending={d.sync_status === 'pending'} />
    </button>
  )
}

/** One open debt with a due date: "Ali owes you", "in 3 days". */
export function DebtDueRow({ due: d }: { due: DebtDue }) {
  return (
    <Link to={personPath(d.key)} className={rowClass}>
      <RowBody disc={<PersonDisc name={d.person} />} title={owesWords(d.person, d.owesHim ? 1 : -1)}
        sub={<span className={d.days < 0 ? 'text-bad' : ''}>{dueLabel(d.days)}</span>}
        amount={<span className="amount">{formatPlain(d.amount, d.currency)}</span>} />
    </Link>
  )
}

/** Debts due within `days` or late, the latest first, as list rows for a card. Nothing at all when there are none. */
export function DebtsDue({ days = 30 }: { days?: number }) {
  const data = useDebts()
  const rows = data ? debtsDueSoon(data.people, data.today, days) : []
  if (rows.length === 0) return null
  return <ul aria-label="Debts due soon" className="divide-y divide-line">{rows.map((d) => <li key={d.id}><DebtDueRow due={d} /></li>)}</ul>
}
