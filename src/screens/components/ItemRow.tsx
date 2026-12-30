import { AlertTriangle, X } from 'lucide-react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { type Category, type Currency, UNITS, type Unit } from '../../domain/types'
import { useCategories } from '../../hooks/useCategories'
import { AmountText } from './Amount'
import { AmountInput } from './AmountInput'
import { leaveField, type LineField, type LineNumbers, typeInLine, useSelectOnFocus } from './typing'
import { cardClass, inputClass, selectClass } from './ui'

/** One item line as typed. */
export interface FormItem extends LineNumbers {
  key: string
  item: string
  original_text: string | null
  unit: Unit
  category: Category
}

interface Props {
  index: number
  value: FormItem
  currency: Currency
  itemNamesListId: string
  /** What looks wrong in this line. */
  warnings: string[]
  onChange: (patch: Partial<FormItem>) => void
  onRemove: () => void
}

/** The visible label of a field whose own name also says which item it belongs to. */
function Small({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <span aria-hidden="true" className="mb-1 block text-xs font-medium text-muted">{label}</span>
      {children}
    </div>
  )
}

/** The messages that have been there for a moment, so that none flashes by while a number is half typed. */
function useSettled(messages: string[]): string[] {
  const now = messages.join('\n')
  const [settled, setSettled] = useState(now)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(now), 600)
    return () => clearTimeout(timer)
  }, [now])
  return messages.filter((m) => settled.split('\n').includes(m))
}

export function ItemRow({ index, value, currency, itemNamesListId, warnings, onChange, onRemove }: Props) {
  const n = index + 1
  const categories = useCategories()
  const selectOnFocus = useSelectOnFocus()
  const shownWarnings = useSettled(warnings)
  const warningsAt = useRef<HTMLDivElement>(null)
  const type = (field: LineField) => (text: string) => onChange(typeInLine(value, field, text, currency))
  const leave = (field: LineField) => () => {
    const left = leaveField(value, field, currency)
    if (left[field] !== value[field] || left.exact !== value.exact) onChange(left)
  }

  // While he works on the prices, their warning isn't left behind the Save bar.
  const revealWarnings = () => {
    if (shownWarnings.length && warningsAt.current?.parentElement?.contains(document.activeElement)) warningsAt.current.scrollIntoView({ block: 'nearest' })
  }
  useEffect(revealWarnings, [shownWarnings.length])

  return (
    <div role="group" aria-label={`Item ${n}`} className={`${cardClass} space-y-3 p-3`}>
      <div className="flex items-start gap-1">
        <div className="min-w-0 flex-1">
          <input
            aria-label={`Item ${n} name`}
            className={inputClass}
            list={itemNamesListId}
            placeholder="Item"
            autoCapitalize="words"
            value={value.item}
            onChange={(e) => onChange({ item: e.target.value })}
          />
          {value.original_text !== null && (
            <input
              aria-label={`Item ${n} original text`}
              className="mt-1 min-h-11 w-full bg-transparent rounded-xl border border-transparent px-3 text-base text-muted outline-none focus:border-accent focus:text-text"
              dir="auto"
              value={value.original_text}
              onChange={(e) => onChange({ original_text: e.target.value })}
            />
          )}
        </div>
        <button
          type="button"
          aria-label={`Remove item ${n}`}
          className="-mr-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted active:bg-line"
          onClick={onRemove}
        >
          <X size={18} aria-hidden="true" />
        </button>
      </div>

      <div className="grid grid-cols-[4rem_5.25rem_1fr] gap-2">
        <Small label="Quantity">
          <input
            aria-label={`Item ${n} quantity`}
            className={`${inputClass} text-center`}
            inputMode="decimal"
            value={value.quantity}
            {...selectOnFocus}
            onChange={(e) => type('quantity')(e.target.value)}
            onBlur={leave('quantity')}
          />
        </Small>
        <Small label="Unit">
          <select aria-label={`Item ${n} unit`} className={selectClass} value={value.unit} onChange={(e) => onChange({ unit: e.target.value as Unit })}>
            {UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
          </select>
        </Small>
        <Small label="Category">
          <select aria-label={`Item ${n} category`} className={selectClass} value={value.category} onChange={(e) => onChange({ category: e.target.value })}>
            {categories.choices(value.category).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Small>
      </div>

      <div onClick={revealWarnings}>
        {/* Half the width each: 12,500,000 has to fit on the narrowest phone. */}
        <div className="grid grid-cols-2 gap-2">
          <Small label="Unit price">
            <AmountInput compact label={`Item ${n} unit price`} placeholder="" value={value.unit_price} currency={currency}
              onChange={type('unit_price')} onBlur={leave('unit_price')} />
          </Small>
          <Small label="Total">
            <AmountInput compact label={`Item ${n} line total`} placeholder="" value={value.line_total} currency={currency}
              onChange={type('line_total')} onBlur={leave('line_total')} />
          </Small>
        </div>
        <div ref={warningsAt} className="scroll-mb-44">
          {shownWarnings.map((w) => (
            <p key={w} className="flex gap-2 pt-2.5 text-sm text-text"><AlertTriangle size={16} className="mt-0.5 shrink-0 text-warn" aria-hidden="true" /><span className="min-w-0"><AmountText>{w}</AmountText></span></p>
          ))}
        </div>
      </div>
    </div>
  )
}
