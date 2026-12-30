import { useLiveQuery } from 'dexie-react-hooks'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import type { Trip } from '../domain/types'
import { useToday } from '../hooks/useToday'
import { allTrips } from '../trips/cost'
import { daysLabel, type Offer, tripPath } from '../trips/list'
import { RowBody, rowClass } from './components/Row'
import { RowAmount } from './components/RowAmount'
import { Screen } from './components/Screen'
import { toastOnNextScreen } from './components/toast-store'
import { TripDisc } from './components/TripChips'
import { TripForm } from './components/TripForm'
import { cardClass, secondaryButton, SectionTitle } from './components/ui'

const BACK = { to: '/money', label: 'Money' }

/** All trips and events, the latest first, with what each cost altogether. */
export function TripsScreen() {
  const today = useToday()
  const navigate = useNavigate()
  const [adding, setAdding] = useState(false)
  const data = useLiveQuery(allTrips, [])
  if (!data) return <Screen title="Trips and events" back={BACK} />

  const { trips, unknown, totals } = data
  const row = (id: string, trip?: Trip) => (
    <li key={id}>
      <Link to={tripPath(id)} className={rowClass}>
        <RowBody disc={<TripDisc trip={trip} />} title={trip?.name ?? id} sub={trip && daysLabel(trip, today)}>
          <RowAmount value={totals.get(id) ?? 0} className="shrink-0 font-medium" />
        </RowBody>
      </Link>
    </li>
  )
  const opened = ({ id }: Trip) => {
    toastOnNextScreen('Saved')
    navigate(tripPath(id), { state: { offer: { but: null } satisfies Offer } })
  }
  return (
    <Screen title="Trips and events" back={BACK}>
      {trips.length === 0 && <p className="mb-4 text-muted">See what a trip, a wedding or a move cost altogether. Add it here, and your purchases can go in it.</p>}
      {/* Above them: the list only gets longer, and he adds one more often than he looks for the oldest. */}
      <button type="button" className={`${secondaryButton} w-full`} onClick={() => setAdding(true)}><Plus size={18} aria-hidden="true" />Add trip or event</button>
      {trips.length > 0 && <ul aria-label="Trips and events" className={`${cardClass} mt-4 divide-y divide-line overflow-hidden`}>{trips.map((t) => row(t.id, t))}</ul>}
      {unknown.length > 0 && (
        <>
          <SectionTitle>Not in your list</SectionTitle>
          <p className="-mt-1 mb-2 text-sm text-muted">Some purchases have these, from the Sheet. Open one to add it.</p>
          <ul aria-label="Not in your list" className={`${cardClass} divide-y divide-line overflow-hidden`}>{unknown.map((id) => row(id))}</ul>
        </>
      )}
      {adding && <TripForm trips={trips} onSaved={opened} onClose={() => setAdding(false)} />}
    </Screen>
  )
}
