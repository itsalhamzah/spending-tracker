import { useLiveQuery } from 'dexie-react-hooks'
import { Link } from 'react-router-dom'
import { formatPlain } from '../../domain/money'
import { useToday } from '../../hooks/useToday'
import { tripsIn } from '../../trips/cost'
import { daysLabel, tripPath } from '../../trips/list'
import { TripDisc } from './TripChips'
import { RowBody, rowClass } from './Row'
import { RowAmount } from './RowAmount'
import { cardClass, SectionTitle } from './ui'

/** In Insights: what each trip and event cost within a month ('YYYY-MM') or a year ('YYYY'), and altogether when that is another amount. */
export function TripsInPeriod({ period }: { period: string }) {
  const today = useToday()
  const found = useLiveQuery(async () => ({ period, trips: await tripsIn(period) }), [period])
  if (found?.period !== period || !found.trips.length) return null
  return (
    <>
      <SectionTitle>Trips and events</SectionTitle>
      <ul aria-label="Trips and events" className={`${cardClass} divide-y divide-line overflow-hidden`}>
        {found.trips.map(({ id, trip, name, within_iqd, total_iqd }) => (
          <li key={id}>
            <Link to={tripPath(id)} className={rowClass}>
              <RowBody disc={<TripDisc trip={trip} />} title={name} sub={trip && daysLabel(trip, today)}>
                <span className="shrink-0 text-right">
                  <RowAmount value={within_iqd} className="block font-medium" />
                  {total_iqd !== within_iqd && <Altogether within={within_iqd} total={total_iqd} />}
                </span>
              </RowBody>
            </Link>
          </li>
        ))}
      </ul>
    </>
  )
}

/** "of 900,000 IQD". After a refund in another month the whole can be less than the part, and "of" would be wrong. */
function Altogether({ within, total }: { within: number; total: number }) {
  const amount = <span className="amount tabular-nums">{`${formatPlain(total, 'IQD')} IQD`}</span>
  return <span className="block text-sm text-muted">{within >= 0 && total > within ? <>{' of '}{amount}</> : <>{' '}{amount} altogether</>}</span>
}
