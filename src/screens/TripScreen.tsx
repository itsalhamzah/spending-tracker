import { useLiveQuery } from 'dexie-react-hooks'
import { ChevronRight, Plus } from 'lucide-react'
import { useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { db } from '../db/db'
import { listRecords } from '../db/records'
import { formatAmount, formatPlain } from '../domain/money'
import type { Trip } from '../domain/types'
import { useCategories } from '../hooks/useCategories'
import { useToday } from '../hooks/useToday'
import { costOf, notInYet, type TripCost } from '../trips/cost'
import { daysLabel, isOn, isQuiet, lengthOf, type Offer, offerAfter, ofDays, purchases, takesAll } from '../trips/list'
import { AmountText, BigAmount } from './components/Amount'
import { CategoryDisc } from './components/discs'
import { rowClass } from './components/Row'
import { Screen } from './components/Screen'
import { showToast } from './components/toast-store'
import { TripForm } from './components/TripForm'
import { TripPurchases } from './components/TripPurchases'
import { cardClass, secondaryButton, SectionTitle, smallButton } from './components/ui'

const BACK = { to: '/trips', label: 'Trips and events' }

/** What one trip or event cost altogether, and by category. */
export function TripScreen() {
  const { id = '' } = useParams()
  const { state, pathname } = useLocation()
  const navigate = useNavigate()
  const today = useToday()
  const data = useLiveQuery(async () => {
    const [trips, cost] = await Promise.all([listRecords('trips'), costOf(id)])
    return { id, trips, trip: trips.find((t) => t.id === id), cost }
  }, [id])
  const [open, setOpen] = useState<'edit' | 'add' | 'offer' | null>(null)
  const [offer, setOffer] = useState<Offer | null>((state as { offer?: Offer } | null)?.offer ?? null)
  const asked = useLiveQuery(async () => {
    const trip = offer && (await db.trips.get(id))
    // What is in another trip belongs there.
    return trip && !trip.deleted ? (await notInYet(trip, offer.but)).filter((c) => !c.elsewhere) : []
  }, [id, offer])
  const close = () => setOpen(null)
  // Answered: coming back to this screen doesn't ask again.
  const answered = () => { close(); setOffer(null); navigate(pathname, { replace: true, state: null }) }

  if (data?.id !== id) return <Screen title="Trips and events" back={BACK} />
  const { trips, trip, cost } = data
  if (!trip && !cost.days)
    return (
      <Screen title="Trips and events" back={BACK}>
        <p className="text-muted">This isn't here any more. Its purchases are still in History.</p>
        <Link to="/trips" className={`${secondaryButton} mt-4`}>See all trips and events</Link>
      </Screen>
    )

  const waiting = asked?.filter((c) => !c.receipt.recurring_id).length ?? 0
  const outside = trip ? cost.dates.filter((d) => !isOn(trip, d)).length : 0
  const saved = (after: Trip) => {
    close()
    showToast('Saved')
    // One that he hasn't answered yet has these days in it.
    const next = trip && offerAfter(trip, after)
    if (next) setOffer((now) => (now && waiting > 0 ? now : next))
  }
  return (
    <Screen title={trip?.name ?? id} back={BACK} action={trip && <button type="button" className={`${smallButton} shrink-0`} onClick={() => setOpen('edit')}>Edit</button>}>
      <Cost trip={trip} cost={cost} today={today} />

      {!trip && (
        <div className="mb-6">
          <p className="text-sm text-muted">This isn't in your list. Some purchases have it, from the Sheet.</p>
          <button type="button" className={`${secondaryButton} mt-3 w-full`} onClick={() => setOpen('edit')}>Add it to your list</button>
        </div>
      )}
      {trip && waiting > 0 && (
        <button type="button" aria-haspopup="dialog" onClick={() => setOpen('offer')} className={`${cardClass} mb-4 flex min-h-[52px] w-full items-center justify-between gap-3 px-3 py-2 text-left active:bg-line`}>
          <span>{`${purchases(waiting)} ${offer?.but ? 'of the new days' : ofDays(trip, today)} ${waiting === 1 ? "isn't" : "aren't"} in it`}</span>
          <ChevronRight size={18} className="shrink-0 text-muted" aria-hidden="true" />
        </button>
      )}

      {cost.count === 0 && trip && (
        <p className="mb-4 text-muted">
          Nothing in it yet.{trip.end !== null && trip.end < today ? '' : takesAll(trip) ? ` What you buy ${ofDays(trip, today)} goes in by itself.` : ' Tap its name when you add something on Home, or add purchases here.'}
        </p>
      )}
      {trip && isQuiet(trip, cost.days?.end, today) && <p className="mb-4 text-sm text-muted">Nothing new in it for three months, so Home doesn't offer it any more. You can still pick it when you edit a purchase.</p>}
      {cost.count > 0 && (
        <>
          <ByCategory id={id} byCategory={cost.byCategory} />
          <Link to={`/history?trip=${encodeURIComponent(id)}`} className={`${cardClass} mt-3 flex min-h-[52px] items-center justify-between gap-3 px-3 py-2 active:bg-line`}>
            <span className="min-w-0">
              <span className="block font-medium">{purchases(cost.count)}</span>
              {outside > 0 && <span className="block text-sm text-muted">{`${outside} from other days`}</span>}
            </span>
            <ChevronRight size={18} className="shrink-0 text-muted" aria-hidden="true" />
          </Link>
        </>
      )}
      {trip && (
        <button type="button" className={`${secondaryButton} mt-3 w-full`} onClick={() => setOpen('add')}><Plus size={18} aria-hidden="true" />Add purchases</button>
      )}

      {open === 'edit' && (
        <TripForm trips={trips} existing={trip} count={cost.count} given={trip ? undefined : { id, name: id, auto: false, ...cost.days! }}
          onSaved={saved} onDeleted={() => navigate('/trips', { replace: true })} onClose={close} />
      )}
      {trip && open === 'add' && <TripPurchases trip={trip} onAdded={close} onClose={close} />}
      {trip && open === 'offer' && asked && <TripPurchases trip={trip} asked={asked} onAdded={answered} onClose={close} />}
    </Screen>
  )
}

/** The total, and under it the days; for a trip also how many and what each cost, up to today while it is on. */
function Cost({ trip, cost: { total_iqd, days }, today }: { trip?: Trip; cost: TripCost; today: string }) {
  const known = trip ?? { ...days!, auto: false }
  const length = trip && takesAll(trip) ? lengthOf(trip) : null
  const on = length !== null && isOn(known, today)
  const passed = on ? lengthOf({ start: known.start, end: today })! : known.start > today ? 0 : length
  const parts = [
    daysLabel(known, today),
    length !== null && (on && length > 1 ? `day ${passed} of ${length}` : `${length} ${length === 1 ? 'day' : 'days'}`),
    length !== null && length > 1 && !!passed && total_iqd > 0 && `about ${formatAmount(Math.round(total_iqd / passed), 'IQD')} a day${on && passed < length ? ' so far' : ''}`,
  ].filter(Boolean)
  return (
    <section aria-label="What it cost" className="mb-6">
      <p className="mb-1 text-sm text-muted">Altogether</p>
      <p><BigAmount value={total_iqd} /></p>
      <p className="mt-1.5 text-sm text-muted"><AmountText>{parts.join(' · ')}</AmountText></p>
    </section>
  )
}

/** As in Insights: sorted bars, and a tap opens the purchases of that category. */
function ByCategory({ id, byCategory }: { id: string; byCategory: TripCost['byCategory'] }) {
  const categories = useCategories()
  const whole = byCategory.reduce((n, c) => n + Math.max(0, c.total_iqd), 0)
  return (
    <>
      <SectionTitle>By category</SectionTitle>
      <ul aria-label="Spending by category" className={`${cardClass} divide-y divide-line overflow-hidden`}>
        {byCategory.map(({ category, total_iqd }) => {
          const { name, color } = categories.of(category)
          return (
            <li key={category}>
              <Link to={`/history?trip=${encodeURIComponent(id)}&category=${encodeURIComponent(category)}`} className={rowClass}>
                <CategoryDisc category={category} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline gap-2">
                    <span className="min-w-0 flex-1 truncate font-medium">{name}</span>
                    <span className="amount font-medium tabular-nums">{formatPlain(total_iqd, 'IQD')}<span className="sr-only"> IQD</span></span>
                    <span className="w-10 text-right text-sm tabular-nums text-muted">{total_iqd > 0 && `${Math.round((total_iqd / whole) * 100)}%`}</span>
                  </span>
                  <span aria-hidden="true" className="mt-1.5 block h-2 overflow-hidden rounded-full bg-line">
                    {total_iqd > 0 && <span className="block h-full min-w-1 rounded-full" style={{ width: `${(total_iqd / byCategory[0].total_iqd) * 100}%`, background: color }} />}
                  </span>
                </span>
              </Link>
            </li>
          )
        })}
      </ul>
    </>
  )
}
