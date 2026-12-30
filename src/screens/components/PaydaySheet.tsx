import { type FormEvent, useState } from 'react'
import { shortDate } from '../../domain/dates'
import { formatAmount, formatForInput, parseAmount } from '../../domain/money'
import { useSave } from '../../hooks/useSave'
import { useSettings } from '../../hooks/useSettings'
import { RATE_MESSAGE } from '../../money/moves'
import { daysOf, noteFrom, type PaydayDue, receivePayday, skipPayday, stopPayday } from '../../money/paydays'
import { AmountText } from './Amount'
import { AmountInput } from './AmountInput'
import { DayPicker } from './DayPicker'
import { capital, expectedWords, incomeSaved, paydayChanged } from './payday-words'
import { Sheet } from './Sheet'
import { showToast, type ToastMessage } from './toast-store'
import { primaryButton, secondaryButton } from './ui'

/** A payday that is due: how much came and when, or why not. Nothing is added before he says so here, and each answer has an Undo. */
export function PaydaySheet({ due: { payday, on, missed }, today, onClose }: { due: PaydayDue; today: string; onClose: () => void }) {
  const { usdToIqd } = useSettings()
  const { busy, failure, run } = useSave()
  const [answered, setAnswered] = useState(false) // the sheet takes a moment to close: a second tap must not answer again
  const [text, setText] = useState(formatForInput(payday.amount, payday.currency))
  const [picked, setPicked] = useState<string | null>(null)
  const { name, currency } = payday
  const amount = parseAmount(text, currency)
  const needsRate = currency === 'USD' && !(usdToIqd !== null && usdToIqd > 0)
  const valid = amount !== null && amount > 0 && !needsRate
  const wait = busy || answered

  async function answer(action: () => Promise<ToastMessage>) {
    if (answered || !(await run(async () => showToast(await action())))) return
    setAnswered(true)
    onClose()
  }
  function add(e: FormEvent) {
    e.preventDefault()
    if (!valid) return
    void answer(async () => incomeSaved(await receivePayday(payday, {
      amount, currency, date: picked ?? today, fxRate: usdToIqd, note: noteFrom(payday), kind: payday.kind,
    }), today))
  }

  const first = shortDate(payday.next_due, today)
  return (
    <Sheet title={name} typed={text !== formatForInput(payday.amount, currency)} onClose={onClose}>
      <form className="space-y-4" onSubmit={add}>
        <p className="-mt-2 text-sm text-muted">
          {capital(expectedWords(on, today))}.
          {missed === 1 && ` The one from ${first} wasn't added. To add that one, choose its day first.`}
          {missed > 1 && ` ${missed} earlier ones weren't added, the first from ${first}. To add one of those, choose its day first.`}
        </p>
        <AmountInput label="How much came" value={text} currency={currency} onChange={setText} />
        <div className="flex items-center justify-between gap-3">
          <span aria-hidden="true" className="text-sm text-muted">It came</span>
          <DayPicker day={picked ?? today} today={today} also={daysOf(payday, today)} onPick={(d) => setPicked(d === today ? null : d)} />
        </div>
        {valid && amount !== payday.amount && <p className="text-sm text-muted"><AmountText>{`${formatAmount(amount, currency)} is expected the next time too.`}</AmountText></p>}
        {needsRate && <p role="alert" className="text-sm text-warn">{RATE_MESSAGE}</p>}
        {failure && <p role="alert" className="text-sm text-bad">{failure}</p>}
        <button type="submit" className={`${primaryButton} w-full`} disabled={!valid || wait}>Add</button>
      </form>
      <div className="mt-4 grid grid-cols-2 gap-3 border-t border-line pt-4">
        <button type="button" className={secondaryButton} disabled={wait}
          onClick={() => void answer(async () => paydayChanged('Skipped', await skipPayday(payday, today), today))}>Not this time</button>
        <button type="button" className={secondaryButton} disabled={wait}
          onClick={() => void answer(async () => paydayChanged('Stopped', await stopPayday(payday.id), today))}>It doesn't come any more</button>
      </div>
    </Sheet>
  )
}
