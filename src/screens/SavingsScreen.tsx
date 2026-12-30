import { useLiveQuery } from 'dexie-react-hooks'
import { Plus } from 'lucide-react'
import { useRef, useState } from 'react'
import { listRecords, restoreRecord, saveRecord } from '../db/records'
import { formatAmount, roundMoney } from '../domain/money'
import type { Recurring } from '../domain/types'
import { useBalances } from '../hooks/useBalances'
import { useSettings } from '../hooks/useSettings'
import type { SavingsBalance } from '../money/balances'
import { RATE_MESSAGE, recordMove } from '../money/moves'
import { pushPending } from '../sync/sync'
import { BigAmount } from './components/Amount'
import { OldPurchases } from './components/OldPurchases'
import { PlaceCard, type PlaceActions } from './components/PlaceCard'
import { Screen } from './components/Screen'
import { deletedWithUndo, savedRecordWithUndo, signedAmount } from './components/saved-toast'
import { type ToastMessage, showToast } from './components/toast-store'
import { type NewPlace, SavingsForm } from './components/SavingsForm'
import { secondaryButton } from './components/ui'
import { useToday } from '../hooks/useToday'
import { db } from '../db/db'

const NO_PAYMENTS: Recurring[] = []

export function SavingsScreen() {
  const balances = useBalances()
  const { usdToIqd } = useSettings()
  const payments = useLiveQuery(() => listRecords('recurring'), [], NO_PAYMENTS)
  const [adding, setAdding] = useState(false)
  const [busy, setBusy] = useState(false)
  const inFlight = useRef(false)
  const today = useToday()

  /** Runs one save; a second tap while it runs is ignored. Success starts a sync, failure shows the message. */
  async function guarded(action: () => Promise<string | ToastMessage>) {
    if (inFlight.current) return false
    inFlight.current = true
    setBusy(true)
    try {
      showToast(await action())
      pushPending().catch(() => {})
      return true
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Something went wrong')
      return false
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  async function addPlace(p: NewPlace) {
    const ok = await guarded(async () => {
      if (p.currency === 'USD' && p.start > 0 && (usdToIqd === null || usdToIqd <= 0)) throw new Error(RATE_MESSAGE)
      // One transaction: if the starting balance can't be saved, the place isn't either, so a retry doesn't add it twice.
      await db.transaction('rw', db.savings, db.moves, async () => {
        const place = await saveRecord('savings', { name: p.name, currency: p.currency, goal: p.goal, archived: false })
        if (p.start > 0) await recordMove({ type: 'update', place, amount: p.start, note: 'Starting balance', usdToIqd, date: today })
      })
      return 'Saved'
    })
    if (ok) setAdding(false)
  }

  const actions: PlaceActions = {
    busy,
    updateBalance: (row: SavingsBalance, actual) => guarded(async () => {
      const diff = roundMoney(actual - row.balance, row.place.currency)
      const saved = await recordMove({ type: 'update', place: row.place, amount: diff, note: 'Balance update', usdToIqd, date: today })
      if (diff === 0) return 'No change' // saved all the same: it says what was counted (money/counts.ts)
      return savedRecordWithUndo('moves', saved.id, `${row.place.name} balance · ${signedAmount(diff, row.place.currency)}`)
    }),
    move: (row, type, amount, paid) => guarded(async () => {
      const saved = await recordMove({ type, place: row.place, amount, note: '', usdToIqd, date: today, ...paid })
      return savedRecordWithUndo('moves', saved.id, `${type === 'to_savings' ? 'To' : 'From'} ${row.place.name} · ${formatAmount(amount, row.place.currency)}`)
    }),
    edit: (row, name, goal) => guarded(async () => {
      await saveRecord('savings', { ...row.place, name, goal })
      return 'Saved'
    }),
    archive: (row) => guarded(async () => {
      if (roundMoney(row.balance, row.place.currency) !== 0) throw new Error('Move the money out first')
      if (payments.some((r) => r.pay_from === row.place.id && r.active && !r.deleted)) throw new Error('A payment is paid from here')
      await saveRecord('savings', { ...row.place, archived: true })
      return deletedWithUndo(row.place.name, () => restoreRecord('savings', row.place), 'Archived')
    }),
  }

  return (
    <Screen title="Savings" back={{ to: '/money', label: 'Money' }}>
      {balances && balances.savings.length > 0 && (
        <section aria-label="Savings total" className="mb-5">
          <p className="mb-1 text-sm text-muted">Total savings</p>
          <p><BigAmount value={balances.savingsTotal} /></p>
        </section>
      )}
      {balances && balances.savings.length === 0 && (
        <p className="mb-4 text-muted">No savings places yet. Add one for each thing you put money aside for, like an emergency fund or a trip.</p>
      )}
      <ul className="space-y-3">
        {balances?.savings.map((row) => (
          <PlaceCard key={row.place.id} row={row} payments={payments} usdToIqd={usdToIqd} today={today} actions={actions}>
            <OldPurchases row={row} everyday={balances.everyday} />
          </PlaceCard>
        ))}
      </ul>
      {balances && (
        <button type="button" className={`${secondaryButton} mt-4 w-full`} onClick={() => setAdding(true)}>
          <Plus size={18} aria-hidden="true" />Add savings place
        </button>
      )}
      {adding && <SavingsForm busy={busy} onSave={(p) => void addPlace(p)} onClose={() => setAdding(false)} />}
    </Screen>
  )
}
