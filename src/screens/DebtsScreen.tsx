import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { formatAmount } from '../domain/money'
import type { DebtType } from '../domain/types'
import { type DebtData, useDebts } from '../hooks/useDebts'
import { settledPeople } from '../money/debt-actions'
import { DebtForm } from './components/DebtForm'
import { Money } from './components/debt-ui'
import { PersonRow, SettledRow } from './components/DebtRows'
import { Screen } from './components/Screen'
import { cardClass, secondaryButton } from './components/ui'

const TO_MONEY = { to: '/money', label: 'Money' }

/** Who owes whom: the two totals, then everyone with something open, late first. */
export function DebtsScreen() {
  const data = useDebts()
  // The add sheet is in the address (?add=lent), so Home can open it and Back doesn't open it again.
  const [params, setParams] = useSearchParams()
  const add = params.get('add')
  const open = (type: DebtType | null) => setParams(type ? { add: type } : {}, { replace: true })

  if (!data) return <Screen title="Debts" back={TO_MONEY} />
  return (
    <Screen title="Debts" back={TO_MONEY}>
      {data.owedToYou + data.youOwe > 0 && <Totals data={data} />}
      {data.debts.length === 0 && <p className="mb-4 text-muted">No debts. When you lend or borrow, add it here or type “I lent Ali 20,000” on Home.</p>}
      <div className="flex gap-3">
        <button type="button" className={`${secondaryButton} flex-auto whitespace-nowrap`} onClick={() => open('lent')}>I lent money</button>
        <button type="button" className={`${secondaryButton} flex-auto whitespace-nowrap`} onClick={() => open('borrowed')}>I borrowed money</button>
      </div>
      <People data={data} />
      {add !== null && <DebtForm key={add} start={{ type: add === 'borrowed' ? 'borrowed' : 'lent' }} onClose={() => open(null)} />}
    </Screen>
  )
}

function Totals({ data }: { data: DebtData }) {
  const { owedToYou, youOwe, people, usdToIqd } = data
  const dollars = people.some((p) => p.currency === 'USD' && p.balance !== 0)
  return (
    <section aria-label="Totals" className={`${cardClass} mb-4 p-4`}>
      {/* Side by side, or below each other when the amounts are too long for that. */}
      <dl className="flex flex-wrap gap-x-4 gap-y-3 whitespace-nowrap">
        <div className="min-w-fit flex-1">
          <dt className="text-sm text-muted">Owed to you</dt>
          <dd className={`mt-0.5 text-[22px] font-semibold ${owedToYou > 0 ? 'text-good' : 'text-muted'}`}><Money value={owedToYou} currency="IQD" /></dd>
        </div>
        <div className="min-w-fit flex-1">
          <dt className="text-sm text-muted">You owe</dt>
          <dd className={`mt-0.5 text-[22px] font-semibold ${youOwe > 0 ? '' : 'text-muted'}`}><Money value={youOwe} currency="IQD" /></dd>
        </div>
      </dl>
      {dollars && <p className="mt-2 text-xs text-muted">{usdToIqd ? `Dollars counted at ${formatAmount(usdToIqd, 'IQD')}.` : 'Dollars counted at the rate each debt was saved with.'}</p>}
    </section>
  )
}

function People({ data: { people, today } }: { data: DebtData }) {
  const [showSettled, setShowSettled] = useState(false)
  const open = people.filter((p) => p.balance !== 0)
  const settled = settledPeople(people)
  return (
    <>
      {open.length > 0 && (
        <ul aria-label="People" className={`${cardClass} mt-4 divide-y divide-line overflow-hidden`}>
          {open.map((p) => <li key={`${p.key} ${p.currency}`}><PersonRow balance={p} today={today} /></li>)}
        </ul>
      )}
      {open.length === 0 && settled.length > 0 && <p className="mt-6 text-muted">Everyone is settled.</p>}
      {settled.length > 0 && (
        <div className="mt-2">
          <button type="button" aria-expanded={showSettled} className="min-h-11 px-1 text-sm font-semibold text-muted" onClick={() => setShowSettled((v) => !v)}>
            {`${showSettled ? 'Hide' : 'Show'} settled (${settled.length})`}
          </button>
          {showSettled && (
            <ul aria-label="Settled" className={`${cardClass} divide-y divide-line overflow-hidden`}>
              {settled.map((p) => <li key={p.key}><SettledRow balance={p} today={today} /></li>)}
            </ul>
          )}
        </div>
      )}
    </>
  )
}
