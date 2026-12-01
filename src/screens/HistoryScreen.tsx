import { useLiveQuery } from 'dexie-react-hooks'
import { ChevronRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import { db } from '../db/db'
import { listReceipts } from '../db/repo'
import { dayLabel, localDate } from '../domain/dates'
import { formatAmount } from '../domain/money'
import type { Receipt } from '../domain/types'
import { Screen } from './components/Screen'
import { cardClass, secondaryButton } from './components/ui'

interface Stats {
  count: number
  iqd: number
}

export function HistoryScreen() {
  const data = useLiveQuery(async () => {
    const receipts = await listReceipts()
    const stats = new Map<string, Stats>()
    await db.items.each((i) => {
      const s = stats.get(i.receipt_id)
      if (s) {
        s.count++
        s.iqd += i.amount_iqd
      } else stats.set(i.receipt_id, { count: 1, iqd: i.amount_iqd })
    })
    return { receipts, stats }
  }, [])

  if (!data) return <Screen title="History" />
  if (!data.receipts.length)
    return (
      <Screen title="History">
        <p className="text-muted">No receipts yet.</p>
        <Link to="/review" className={`${secondaryButton} mt-4`}>Add spending</Link>
      </Screen>
    )

  // listReceipts is sorted newest date first, so each day's receipts are next to each other.
  const groups: Array<{ date: string; receipts: Receipt[] }> = []
  for (const r of data.receipts) {
    const last = groups[groups.length - 1]
    if (last?.date === r.date) last.receipts.push(r)
    else groups.push({ date: r.date, receipts: [r] })
  }
  const today = localDate()

  return (
    <Screen title="History">
      {groups.map((g) => (
        <section key={g.date} className="mb-5">
          <h2 className="mb-2 text-sm font-semibold text-muted">{dayLabel(g.date, today)}</h2>
          <ul className="space-y-2">
            {g.receipts.map((r) => (
              <li key={r.id}>
                <ReceiptCard receipt={r} stats={data.stats.get(r.id) ?? { count: 0, iqd: 0 }} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </Screen>
  )
}

function ReceiptCard({ receipt: r, stats }: { receipt: Receipt; stats: Stats }) {
  return (
    <Link to={`/review?receipt=${r.id}`} className={`${cardClass} flex items-center gap-3 p-3 active:bg-line`}>
      <span className="min-w-0 flex-1">
        <span className={`block truncate font-medium ${r.store ? '' : 'text-muted'}`}>{r.store || 'No store'}</span>
        <span className="block text-sm text-muted">{stats.count === 1 ? '1 item' : `${stats.count} items`}</span>
      </span>
      <span className="text-right tabular-nums">
        <span className="block font-medium">{formatAmount(r.items_total, r.currency)}</span>
        {r.currency === 'USD' && <span className="block text-sm text-muted">{formatAmount(stats.iqd, 'IQD')}</span>}
      </span>
      {r.sync_status === 'pending' && <span role="img" aria-label="Waiting to sync" className="h-2 w-2 shrink-0 rounded-full bg-accent" />}
      <ChevronRight size={18} className="shrink-0 text-muted" aria-hidden="true" />
    </Link>
  )
}
