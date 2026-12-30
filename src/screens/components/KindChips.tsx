import { INCOME_KINDS, sameKind } from '../../money/income-kinds'

interface Props {
  /** '' while it isn't said. */
  value: string
  /** What was stored before: a word typed into the Sheet that isn't one of ours stays a choice. */
  own?: string
  onChange: (kind: string) => void
}

/** What money came in for. It may stay unsaid, so a tap on the chosen one takes it back. */
export function KindChips({ value, own = '', onChange }: Props) {
  const kinds = [...INCOME_KINDS, ...(own && !INCOME_KINDS.some((k) => sameKind(k, own)) ? [own] : [])]
  return (
    <div>
      <p aria-hidden="true" className="text-xs font-medium text-muted">What for</p>
      {/* A tap here leaves the amount in use, so the keyboard doesn't close and move what is under the finger. */}
      <div role="group" aria-label="What for" className="-mb-1 flex flex-wrap gap-x-1.5" onMouseDown={(e) => e.preventDefault()}>
        {kinds.map((k) => {
          const on = value !== '' && sameKind(k, value)
          return (
            <button key={k} type="button" aria-pressed={on} onClick={() => onChange(on ? '' : k)} className="group flex min-h-11 max-w-full items-center">
              <span dir="auto" className={`truncate rounded-full border px-3.5 py-2 text-sm leading-tight group-active:bg-line ${on ? 'border-line bg-line font-medium text-text' : 'border-line text-muted'}`}>{k}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
