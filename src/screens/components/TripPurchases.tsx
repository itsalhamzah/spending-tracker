import { useLiveQuery } from 'dexie-react-hooks'
import { Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { dayLabel } from '../../domain/dates'
import { formatPlain } from '../../domain/money'
import { amountSearch, fold } from '../../domain/search'
import { useSave } from '../../hooks/useSave'
import { useToday } from '../../hooks/useToday'
import { plain } from '../../money/debt-words'
import { allOthers, type Choice, notInYet } from '../../trips/cost'
import { ofDays, purchases, type TripFields } from '../../trips/list'
import { addToTrip } from '../../trips/save'
import { receiptTitle } from './history-entry'
import { RowAmount } from './RowAmount'
import { savedWithUndo } from './saved-toast'
import { Sheet } from './Sheet'
import { showToast } from './toast-store'
import { inputClass, primaryButton } from './ui'

const check = 'h-5 w-5 shrink-0 accent-text'
const PART = 100 // rows drawn at once; a tap draws more
const NONE: ReadonlySet<string> = new Set()
const count = (n: number) => formatPlain(n, 'IQD')

const titleOf = ({ receipt, names }: Choice) => receiptTitle(receipt, { names, count: names.length, iqd: 0, byCategory: new Map() })

function matching(all: Choice[], query: string): Choice[] {
  const needle = fold(query), priced = amountSearch(query)
  return all.filter((c) => [c.receipt.store, ...c.names, c.receipt.note, c.elsewhere ?? ''].some((w) => fold(w).includes(needle))
    || !!priced?.({ amount: c.receipt.items_total, currency: c.receipt.currency, amount_iqd: c.iqd }))
}

interface Props {
  trip: TripFields & { id: string }
  /** After it was made or its days were changed: these are asked about, all ticked when it takes everything. */
  asked?: Choice[]
  onAdded: () => void
  onClose: () => void
}

/** Puts purchases in a trip: those of its days that aren't in it, or any other one by searching, such as a flight bought two months before. */
export function TripPurchases({ trip, asked, onAdded, onClose }: Props) {
  const today = useToday()
  const { busy, run } = useSave(showToast)
  const [query, setQuery] = useState('')
  const searching = fold(query) !== ''
  const [shown, setShown] = useState(PART)
  const ofItsDays = useLiveQuery(() => asked ?? notInYet(trip), [asked, trip.id, trip.start, trip.end])
  // Everything ever bought is read at the first letter, once.
  const all = useLiveQuery(() => (searching ? allOthers(trip.id) : undefined), [searching, trip.id])
  // Later on, what isn't in it was mostly left out on purpose, so nothing is ticked before he does it. A regular payment never is.
  const [ticked, setTicked] = useState<ReadonlySet<string>>(() => (asked && trip.auto ? new Set(asked.filter((c) => !c.receipt.recurring_id && !c.elsewhere).map((c) => c.receipt.id)) : NONE))
  const [changed, setChanged] = useState(false)
  const list = useMemo(() => (searching ? all && matching(all, query) : ofItsDays), [searching, all, query, ofItsDays])

  const needle = fold(query)
  /** What was found on it, when its title doesn't say so. */
  const foundOn = (c: Choice) => searching && !fold(titleOf(c)).includes(needle) && c.names.find((n) => fold(n).includes(needle))

  const tick = (ids: string[], on: boolean) => {
    setChanged(true)
    setTicked((was) => { const now = new Set(was); for (const id of ids) { if (on) now.add(id); else now.delete(id) } return now })
  }
  const add = () => run(async () => {
    const { count: added, undo } = await addToTrip(trip.id, ticked)
    onAdded()
    showToast({ ...savedWithUndo(plain([`${purchases(added)} to `, { name: trip.name }]), undo, 'Taken out again'), text: 'Added' })
  })

  const chosen = list?.filter((c) => ticked.has(c.receipt.id)) ?? []
  const allTicked = !!list?.length && chosen.length === list.length
  return (
    <Sheet title={plain(['Add to ', { name: trip.name }])} typed={changed} onClose={onClose}>
      <div className="relative">
        <Search size={18} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
        <input type="search" aria-label="Search purchases" placeholder="Search all purchases" autoComplete="off" enterKeyHint="search" value={query}
          className={`${inputClass} pl-10`} onChange={(e) => { setQuery(e.target.value); setShown(PART) }} />
      </div>
      {list?.length === 0 && (
        <p className="py-4 text-muted">{searching ? 'Nothing matches.' : trip.start > today ? 'Search for something you paid already, like a flight.' : `Everything ${ofDays(trip, today)} is in it. Search for a purchase from another day.`}</p>
      )}
      {!!list?.length && (
        <>
          <label className="mt-2 flex min-h-11 items-center gap-3 border-b border-line font-medium">
            <input type="checkbox" className={check} checked={allTicked} onChange={() => tick(list.map((c) => c.receipt.id), !allTicked)} />
            <span className="min-w-0 flex-1">{allTicked ? `All ${count(list.length)}` : `${count(chosen.length)} of ${count(list.length)}`}{!searching && <span className="font-normal text-muted">{` ${ofDays(trip, today)}`}</span>}</span>
            <RowAmount value={chosen.reduce((n, c) => n + c.iqd, 0)} />
          </label>
          <ul aria-label="Purchases" className="divide-y divide-line">
            {list.slice(0, shown).map((c) => (
              <li key={c.receipt.id}>
                <label className="flex min-h-[52px] items-center gap-3 py-1.5">
                  <input type="checkbox" className={check} checked={ticked.has(c.receipt.id)} onChange={(e) => tick([c.receipt.id], e.target.checked)} />
                  <span className="min-w-0 flex-1">
                    <span dir="auto" className="block truncate text-left">{titleOf(c)}</span>
                    <span className="block truncate text-sm text-muted">
                      {[dayLabel(c.receipt.date, today), foundOn(c), c.receipt.items_total < 0 && 'Refund', c.receipt.recurring_id && 'Regular payment', c.elsewhere && plain(['In ', { name: c.elsewhere }])].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  <RowAmount value={c.receipt.items_total} currency={c.receipt.currency} />
                </label>
              </li>
            ))}
          </ul>
          {list.length > shown && (
            <button type="button" className="min-h-11 w-full text-sm font-medium text-muted active:bg-line" onClick={() => setShown(shown + PART)}>{`Show more (${count(list.length - shown)})`}</button>
          )}
        </>
      )}
      {/* Stays in view while the list scrolls, and covers the sheet's own padding below it. */}
      <div className="sticky -bottom-[calc(env(safe-area-inset-bottom)+16px)] -mx-4 -mb-[calc(env(safe-area-inset-bottom)+16px)] border-t border-line bg-raised px-4 pb-[calc(env(safe-area-inset-bottom)+16px)] pt-3">
        <button type="button" className={`${primaryButton} w-full`} disabled={busy || ticked.size === 0} onClick={() => void add()}>{ticked.size ? `Add ${count(ticked.size)}` : 'Add'}</button>
      </div>
    </Sheet>
  )
}
