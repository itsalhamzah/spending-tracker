import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowDownLeft } from 'lucide-react'
import { useState } from 'react'
import { listRecords } from '../../db/records'
import { useToday } from '../../hooks/useToday'
import { type PaydayDue, paydaysDue } from '../../money/paydays'
import { Disc } from './discs'
import { capital, expectedWords } from './payday-words'
import { PaydaySheet } from './PaydaySheet'
import { rowClass } from './Row'
import { RowAmount } from './RowAmount'
import { cardClass, SectionTitle } from './ui'

/** Income that should have come by now, or does in a day or two. A tap asks how much and when; nothing is added by itself. */
export function PaydaysDue() {
  const today = useToday()
  const paydays = useLiveQuery(() => listRecords('paydays'), [])
  const [asking, setAsking] = useState<PaydayDue | null>(null)
  const due = paydaysDue(paydays ?? [], today)
  return (
    <>
      {due.length > 0 && (
        <section aria-label="Expected income">
          <SectionTitle>Expected income</SectionTitle>
          <ul className={`${cardClass} divide-y divide-line overflow-hidden`}>
            {due.map((d) => <li key={d.payday.id}><DueRow due={d} today={today} onOpen={() => setAsking(d)} /></li>)}
          </ul>
        </section>
      )}
      {asking && <PaydaySheet key={asking.payday.id} due={asking} today={today} onClose={() => setAsking(null)} />}
    </>
  )
}

function DueRow({ due: { payday: p, on }, today, onOpen }: { due: PaydayDue; today: string; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} className={rowClass}>
      <Disc color="var(--color-good)"><ArrowDownLeft size={18} /></Disc>
      <span className="min-w-0 flex-1">
        <span dir="auto" className="block truncate font-medium">{p.name}</span>{' '}
        <span className="block text-sm text-muted">{capital(expectedWords(on, today))}{' · '}<RowAmount value={p.amount} currency={p.currency} /></span>
      </span>{' '}
      <span className="flex min-h-11 shrink-0 items-center rounded-xl bg-line px-3.5 text-sm font-medium">It came</span>
    </button>
  )
}
