import { type ReactNode, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import type { Currency, Debt } from '../domain/types'
import { useDebts } from '../hooks/useDebts'
import { personPath } from '../money/debt-actions'
import { dueLine, owesWords } from '../money/debt-words'
import { type PersonBalance, personKey } from '../money/debts'
import { DebtForm, type DebtStart } from './components/DebtForm'
import { Money, Say, SayLine } from './components/debt-ui'
import { PersonDebtRow } from './components/DebtRows'
import { LetGoSheet, RenameSheet } from './components/PersonSheets'
import { Screen } from './components/Screen'
import { showToast } from './components/toast-store'
import { cardClass, primaryButton, secondaryButton, SectionTitle, smallButton } from './components/ui'

const TO_DEBTS = { to: '/debts', label: 'Debts' }
type Open = { edit: Debt } | { start: DebtStart } | { letGo: Currency } | 'rename'

/** One person: what is left, the likely next step, and everything that happened. */
export function DebtPersonScreen() {
  const { key = '' } = useParams()
  const navigate = useNavigate()
  const data = useDebts()
  // Kept with the person it was opened for, so it doesn't stay up when the address changes to someone else.
  const [opened, setOpened] = useState<{ key: string; what: Open } | null>(null)
  const open = opened?.key === key ? opened.what : null
  const setOpen = (what: Open) => setOpened({ key, what })
  const [renamedTo, setRenamedTo] = useState<{ key: string; name: string } | null>(null)
  const close = () => setOpened(null)

  // A change of address clears the message on screen, so this one is shown once the new address is there.
  const announce = useRef(false)
  useEffect(() => {
    if (announce.current) showToast('Renamed')
    announce.current = false
  }, [key])
  function onRenamed(name: string) {
    close()
    const next = personKey(name)
    if (next === key) return showToast('Renamed')
    announce.current = true
    setRenamedTo({ key: next, name })
    navigate(personPath(next), { replace: true })
  }

  const rows = data?.debts.filter((d) => personKey(d.person) === key) ?? []
  // Just renamed, and the rows under the new name are still being read.
  if (!data || (rows.length === 0 && renamedTo?.key === key)) return <Screen title={renamedTo?.key === key ? renamedTo.name : 'Debts'} back={TO_DEBTS} />
  if (rows.length === 0)
    return (
      <Screen title="Debts" back={TO_DEBTS}>
        <p className="text-muted [overflow-wrap:anywhere]">There is nothing here about “<bdi>{key}</bdi>”. They may have a new name, or their last entry was deleted.</p>
        <Link to="/debts" className={`${secondaryButton} mt-4`}>See all debts</Link>
      </Screen>
    )

  const mine = data.people.filter((p) => p.key === key)
  const { person } = mine[0]
  const left = mine.filter((p) => p.balance !== 0)
  const letting = open !== null && typeof open === 'object' && 'letGo' in open ? left.find((p) => p.currency === open.letGo) : undefined

  return (
    <Screen title={person} back={TO_DEBTS} action={<button type="button" className={`${smallButton} shrink-0`} onClick={() => setOpen('rename')}>Rename</button>}>
      {left.length === 0 && (
        <section aria-label="What is left" className={`${cardClass} p-4`}>
          <p className="text-lg font-semibold [overflow-wrap:anywhere]"><Say words={owesWords(person, 0)} />.</p>
          <div className="mt-4 flex gap-3">
            <button type="button" className={`${smallButton} flex-auto whitespace-nowrap`} onClick={() => setOpen({ start: { type: 'lent', person } })}>I lent money</button>
            <button type="button" className={`${smallButton} flex-auto whitespace-nowrap`} onClick={() => setOpen({ start: { type: 'borrowed', person } })}>I borrowed money</button>
          </div>
        </section>
      )}
      <div className="space-y-3">
        {left.map((p, i) => <BalanceCard key={p.currency} balance={p} today={data.today} main={i === 0} onOpen={setOpen} />)}
      </div>

      <SectionTitle>History</SectionTitle>
      <ul aria-label="History" className={`${cardClass} divide-y divide-line overflow-hidden`}>
        {rows.map((d) => <li key={d.id}><PersonDebtRow debt={d} places={data.places} today={data.today} onOpen={() => setOpen({ edit: d })} /></li>)}
      </ul>

      {open !== null && typeof open === 'object' && 'edit' in open && <DebtForm existing={open.edit} onClose={close} />}
      {open !== null && typeof open === 'object' && 'start' in open && <DebtForm start={open.start} onClose={close} />}
      {letting && <LetGoSheet first={letting.currency} balances={left.filter((p) => Math.sign(p.balance) === Math.sign(letting.balance))} today={data.today} onClose={close} />}
      {open === 'rename' && <RenameSheet debts={data.debts} personKey={key} person={person} onClose={close} onRenamed={onRenamed} />}
    </Screen>
  )
}

/** What is left in one currency, and what can be done about it. `main` gets the amber button. */
function BalanceCard({ balance: p, today, main, onOpen }: { balance: PersonBalance; today: string; main: boolean; onOpen: (open: Open) => void }) {
  const { person, currency } = p
  const who = { name: person }
  const theyOwe = p.balance > 0
  const amount = Math.abs(p.balance)
  const due = dueLine(p, today)
  const small = (text: ReactNode, open: Open) => <button type="button" className={`${smallButton} min-w-0 flex-1`} onClick={() => onOpen(open)}>{text}</button>
  return (
    <section aria-label="What is left" className={`${cardClass} p-4`}>
      <SayLine words={owesWords(person, p.balance)} className="text-muted" />
      <p className={`mt-1 text-4xl font-semibold tracking-tight [overflow-wrap:anywhere] ${theyOwe ? 'text-good' : ''}`}><Money value={amount} currency={currency} /></p>
      {due.length > 0 && <p className={`mt-1 text-sm ${p.dueInDays! < 0 ? 'text-bad' : 'text-muted'}`}><Say words={due} /></p>}
      <button type="button" className={`${main ? primaryButton : secondaryButton} mt-4 w-full min-w-0`}
        onClick={() => onOpen({ start: { type: theyOwe ? 'got_back' : 'paid_back', person, currency, amount } })}>
        <SayLine words={theyOwe ? [who, ' paid me back'] : ['I paid ', who, ' back']} />
      </button>
      <div className="mt-3 flex gap-3">
        {small(theyOwe ? 'Lend more' : 'Borrow more', { start: { type: theyOwe ? 'lent' : 'borrowed', person, currency } })}
        {small(theyOwe ? 'Let it go' : <SayLine words={[who, ' let me off']} />, { letGo: currency })}
      </div>
    </section>
  )
}
