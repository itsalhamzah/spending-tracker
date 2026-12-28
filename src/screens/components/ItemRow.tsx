import { X } from 'lucide-react'
import type { ReactNode } from 'react'
import { formatForInput, parseAmount, parseQuantity } from '../../domain/money'
import { CATEGORIES, type Category, type Currency, UNITS, type Unit } from '../../domain/types'
import { AmountInput } from './AmountInput'
import { cardClass, inputClass, selectClass } from './ui'

/** One item line as typed: numbers stay text until the field loses focus. */
export interface FormItem {
  key: string
  item: string
  original_text: string | null
  quantity: string
  unit: Unit
  unit_price: string
  line_total: string
  category: Category
}

interface Props {
  index: number
  value: FormItem
  currency: Currency
  itemNamesListId: string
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

export function ItemRow({ index, value, currency, itemNamesListId, onChange, onRemove }: Props) {
  const n = index + 1
  const tidyAmount = (field: 'unit_price' | 'line_total') => {
    const parsed = parseAmount(value[field], currency)
    if (parsed !== null) onChange({ [field]: formatForInput(parsed, currency) })
  }
  const tidyQuantity = () => {
    const parsed = parseQuantity(value.quantity)
    if (parsed !== null) onChange({ quantity: String(parsed) })
  }

  return (
    <div className={`${cardClass} space-y-3 p-3`}>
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
            onChange={(e) => onChange({ quantity: e.target.value })}
            onBlur={tidyQuantity}
          />
        </Small>
        <Small label="Unit">
          <select aria-label={`Item ${n} unit`} className={selectClass} value={value.unit} onChange={(e) => onChange({ unit: e.target.value as Unit })}>
            {UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
          </select>
        </Small>
        <Small label="Category">
          <select aria-label={`Item ${n} category`} className={selectClass} value={value.category} onChange={(e) => onChange({ category: e.target.value as Category })}>
            {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </Small>
      </div>

      {/* Half the width each: 12,500,000 has to fit on the narrowest phone. */}
      <div className="grid grid-cols-2 gap-2">
        <Small label="Unit price">
          <AmountInput compact label={`Item ${n} unit price`} placeholder="" value={value.unit_price} currency={currency}
            onChange={(unit_price) => onChange({ unit_price })} onBlur={() => tidyAmount('unit_price')} />
        </Small>
        <Small label="Total">
          <AmountInput compact label={`Item ${n} line total`} placeholder="" value={value.line_total} currency={currency}
            onChange={(line_total) => onChange({ line_total })} onBlur={() => tidyAmount('line_total')} />
        </Small>
      </div>
    </div>
  )
}
