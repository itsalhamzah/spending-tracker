import { Fragment, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { formatAmount } from '../../domain/money'
import type { Currency, SavingsPlace } from '../../domain/types'
import type { PaybackAnswer } from '../../money/debt-actions'
import type { DebtDescription, Words } from '../../money/debt-words'
import { personKey } from '../../money/debts'
import { RATE_MESSAGE } from '../../money/moves'
import { Field, inputClass, primaryButton, secondaryButton, selectClass } from './ui'

/** A sentence with its amounts blurred while hidden, and each name kept apart from the digits beside it. */
export function Say({ words }: { words: Words }) {
  return <>{words.map((p, i) => (typeof p === 'string' ? p : 'amount' in p ? <span key={i} className="amount">{p.amount}</span> : <bdi key={i}>{p.name}</bdi>))}</>
}

/**
 * One line in which only the name is cut short, so who owes whom can be read however long it is. The spaces stand
 * between the pieces, where a row drops them on screen but a screen reader still finds them; margins take their place.
 */
export function SayLine({ words, className = '' }: { words: Words; className?: string }) {
  return (
    <span className={`flex min-w-0 whitespace-nowrap ${className}`}>
      {words.map((p, i) => {
        if (typeof p !== 'string') return 'amount' in p ? <span key={i} className="amount shrink-0">{p.amount}</span> : <bdi key={i} className="min-w-0 truncate">{p.name}</bdi>
        const text = p.trim(), before = p.startsWith(' '), after = text !== '' && p.endsWith(' ')
        return <Fragment key={i}>{before && ' '}<span className={`shrink-0 ${before ? 'ml-[0.25em]' : ''} ${after ? 'mr-[0.25em]' : ''}`}>{text}</span>{after && ' '}</Fragment>
      })}
    </span>
  )
}

/** An amount standing on its own: the number, with "IQD" smaller and grey beside it. */
export function Money({ value, currency, className = '' }: { value: number; currency: Currency; className?: string }) {
  const [number, unit] = formatAmount(value, currency).split(' ')
  return (
    <span className={`amount tabular-nums ${className}`}>
      {number}{unit && <span className="text-[0.6em] font-medium text-muted">{` ${unit}`}</span>}
    </span>
  )
}

/** One of a few choices. Grey, because amber is kept for the main button. */
export function Choices<T extends string>({ label, options, value, onChange }: {
  label: string; options: Array<{ value: T; text: ReactNode }>; value: T; onChange: (value: T) => void
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex gap-1 rounded-xl bg-bg p-1">
      {options.map((o) => (
        <label key={o.value} className={`flex min-h-11 flex-auto cursor-pointer items-center justify-center rounded-lg px-2 text-center text-sm font-medium has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent ${o.value === value ? 'bg-line text-text' : 'text-muted'}`}>
          <input type="radio" name={label} className="sr-only" checked={o.value === value} onChange={() => onChange(o.value)} />
          {o.text}
        </label>
      ))}
    </div>
  )
}

/** Who it is with: the people he has as chips, narrowed down while he types a name. */
export function PersonField({ people, value, onChange }: { people: Array<{ key: string; person: string }>; value: string; onChange: (name: string) => void }) {
  const typed = personKey(value)
  const known = people.some((p) => p.key === typed)
  const shown = (typed && !known ? people.filter((p) => p.key.includes(typed)) : people).slice(0, 12)
  return (
    <div>
      <Field label="Who"><input className={inputClass} dir="auto" autoCapitalize="words" autoComplete="off" value={value} onChange={(e) => onChange(e.target.value)} /></Field>
      {shown.length > 0 && (
        <div role="group" aria-label="People you have" className="-mx-4 mt-2 flex gap-1.5 overflow-x-auto px-4">
          {shown.map((p) => (
            <button key={p.key} type="button" dir="auto" aria-pressed={p.key === typed} onClick={() => onChange(p.person)}
              className={`min-h-11 max-w-[200px] shrink-0 truncate rounded-full border px-4 text-sm font-medium active:bg-line ${p.key === typed ? 'border-line bg-line text-text' : 'border-line text-text'}`}>
              {p.person}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

/** Where the money came from or went to. */
export function WhereField({ label, places, value, onChange }: { label: string; places: SavingsPlace[]; value: string; onChange: (paid_from: string) => void }) {
  return (
    <Field label={label}>
      <select className={selectClass} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="everyday">Everyday money</option>
        {places.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        <option value="">Already counted</option>
      </select>
    </Field>
  )
}

export const Alert = ({ children }: { children: ReactNode }) => <p role="alert" className="text-sm text-bad">{children}</p>

/** For the answers of an Ask: side by side, or below each other when a name or an amount is too long for that. */
const answer = 'min-w-0 max-w-full flex-auto'

/** What has to be answered, and the answers. */
export function Ask({ question, children }: { question: ReactNode; children: ReactNode }) {
  return (
    <div role="group" aria-label="Question" className="space-y-3">
      <p className="font-medium [overflow-wrap:anywhere]">{question}</p>
      <div className="flex flex-wrap gap-3">{children}</div>
    </div>
  )
}

/**
 * The end of a debt's form, on its sheet and in the entry box: Save, which submits the form, or what has to be answered
 * first. Each answer saves at once, so nothing is asked and then confirmed again.
 */
export function SaveButtons({ label, description, ready, small, busy, failure, beside, onThousands, onKeep, onSave }: {
  label: string
  description: DebtDescription | null // null without a dollar rate
  ready: boolean // everything needed is filled in
  small: number | null // a dinar amount below the smallest note
  busy: boolean
  failure: string | null
  beside?: ReactNode // another button next to Save
  onThousands: () => void
  onKeep: () => void
  onSave: (answer: PaybackAnswer) => void
}) {
  const failed = failure && <Alert>{failure}</Alert>
  if (small !== null)
    return (
      <Ask question={<>Did you mean <span className="amount">{formatAmount(small * 1000, 'IQD')}</span>?</>}>
        <button type="button" className={`${primaryButton} ${answer}`} onClick={onThousands}><span className="amount">{formatAmount(small * 1000, 'IQD')}</span></button>
        <button type="button" className={`${secondaryButton} ${answer}`} onClick={onKeep}><span>Keep <span className="amount">{formatAmount(small, 'IQD')}</span></span></button>
      </Ask>
    )
  if (ready && description?.ask)
    return (
      <>
        {failed}
        <Ask question={<Say words={description.ask.text} />}>
          {description.ask.answers.map(({ answer: chosen, text }) => (
            <button key={chosen} type="button" className={`${secondaryButton} ${answer}`} disabled={busy} onClick={() => onSave(chosen)}><SayLine words={text} /></button>
          ))}
        </Ask>
      </>
    )
  return (
    <>
      {ready && !description && <Alert><Link to="/settings" className="inline-block py-3 underline">{RATE_MESSAGE}</Link></Alert>}
      {failed}
      <div className="flex gap-3">
        {beside}
        <button type="submit" className={`${primaryButton} flex-1`} disabled={!ready || !description || busy}>{label}</button>
      </div>
    </>
  )
}
