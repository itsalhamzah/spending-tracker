import { ChevronDown } from 'lucide-react'
import type { SavingsPlace } from '../../domain/types'
import { Field, selectClass } from './ui'

interface Props {
  places: SavingsPlace[]
  /** 'everyday' or the id of a place. */
  value: string
  onChange: (paid_from: string) => void
  /** The money comes back there. */
  refund?: boolean
}

/** Everyday money and the places still in use, and the one it is paid from now even if that was archived or is gone. */
function Options({ places, value }: Pick<Props, 'places' | 'value'>) {
  const shown = places.filter((p) => !p.archived || p.id === value)
  return (
    <>
      <option value="everyday">Everyday</option>
      {shown.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      {value !== 'everyday' && !shown.some((p) => p.id === value) && <option value={value}>Savings</option>}
    </>
  )
}

export function PaidFromField({ places, value, onChange, refund = false }: Props) {
  return (
    <Field label={refund ? 'Back to' : 'Paid from'}>
      <select className={selectClass} value={value} onChange={(e) => onChange(e.target.value)}><Options places={places} value={value} /></select>
    </Field>
  )
}

/** "From QI Card" as a quiet line. The phone's own list lies over it, unseen, so a tap anywhere on the line opens it. */
export function PaidFromLine({ places, value, onChange, refund = false }: Props) {
  return (
    <span className="relative inline-flex min-h-11 max-w-full items-center gap-1 rounded-lg text-sm text-muted has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent">
      <span aria-hidden="true" className="min-w-0 truncate">{refund ? 'Back to' : 'From'} <span className="font-medium text-text">{places.find((p) => p.id === value)?.name ?? 'Everyday'}</span></span>
      <ChevronDown size={16} aria-hidden="true" className="shrink-0" />
      {/* 16px, or the iPhone zooms in when it opens. */}
      <select aria-label={refund ? 'Back to' : 'Paid from'} value={value} onChange={(e) => onChange(e.target.value)} className="absolute inset-0 w-full cursor-pointer appearance-none text-base opacity-0">
        <Options places={places} value={value} />
      </select>
    </span>
  )
}
