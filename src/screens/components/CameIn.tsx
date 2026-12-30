import { Fragment } from 'react'
import type { KindTotal } from '../../money/income-kinds'
import { RowAmount } from './RowAmount'

/** What came in, for a list of terms (dl), with what it was for under it. While no kind was ever said, "Not said" would only repeat the total. */
export function CameIn({ name, total_iqd, kinds }: { name: string; total_iqd: number; kinds: KindTotal[] }) {
  return (
    <div className="grid min-h-11 grid-cols-[minmax(0,1fr)_auto] content-center items-baseline gap-x-3 gap-y-1.5 py-2">
      <dt className="font-medium">{name}</dt>
      <dd className="text-right font-medium"><RowAmount value={total_iqd} /></dd>
      {kinds.some((k) => k.kind !== null) && kinds.map((k) => (
        <Fragment key={k.kind ?? ''}>
          <dt className="text-sm text-muted [overflow-wrap:anywhere]"><bdi>{k.kind ?? 'Not said'}</bdi></dt>
          <dd className="text-right text-sm text-muted"><RowAmount value={k.total_iqd} /></dd>
        </Fragment>
      ))}
    </div>
  )
}
