import { X } from 'lucide-react'
import { formatForInput, parseAmount, parseQuantity } from '../../domain/money'
import { CATEGORIES, type Category, type Currency, UNITS, type Unit } from '../../domain/types'
import { cardClass, inputClass } from './ui'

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

const small = 'mb-1 block text-[11px] font-medium text-muted'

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
    <div className={`${cardClass} p-3`}>
      <div className="flex items-start gap-2">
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
              className="mt-1 w-full bg-transparent px-1 text-sm text-muted outline-none"
              dir="auto"
              value={value.original_text}
              onChange={(e) => onChange({ original_text: e.target.value })}
            />
          )}
        </div>
        <button
          type="button"
          aria-label={`Remove item ${n}`}
          className="mt-1.5 rounded-lg p-1.5 text-muted active:bg-line"
          onClick={onRemove}
        >
          <X size={18} aria-hidden="true" />
        </button>
      </div>

      <div className="mt-2 grid grid-cols-[3.5rem_4.5rem_1fr_1fr] gap-2">
        <label>
          <span className={small}>Qty</span>
          <input
            aria-label={`Item ${n} quantity`}
            className={`${inputClass} px-2 text-center`}
            inputMode="decimal"
            value={value.quantity}
            onChange={(e) => onChange({ quantity: e.target.value })}
            onBlur={tidyQuantity}
          />
        </label>
        <label>
          <span className={small}>Unit</span>
          <select
            aria-label={`Item ${n} unit`}
            className={`${inputClass} px-2`}
            value={value.unit}
            onChange={(e) => onChange({ unit: e.target.value as Unit })}
          >
            {UNITS.map((u) => (
              <option key={u} value={u}>{u}</option>
            ))}
          </select>
        </label>
        <label>
          <span className={small}>Unit price</span>
          <input
            aria-label={`Item ${n} unit price`}
            className={`${inputClass} px-2 text-right`}
            inputMode="decimal"
            value={value.unit_price}
            onChange={(e) => onChange({ unit_price: e.target.value })}
            onBlur={() => tidyAmount('unit_price')}
          />
        </label>
        <label>
          <span className={small}>Total</span>
          <input
            aria-label={`Item ${n} line total`}
            className={`${inputClass} px-2 text-right`}
            inputMode="decimal"
            value={value.line_total}
            onChange={(e) => onChange({ line_total: e.target.value })}
            onBlur={() => tidyAmount('line_total')}
          />
        </label>
      </div>

      <select
        aria-label={`Item ${n} category`}
        className={`${inputClass} mt-2 py-2 text-sm`}
        value={value.category}
        onChange={(e) => onChange({ category: e.target.value as Category })}
      >
        {CATEGORIES.map((c) => (
          <option key={c} value={c}>{c}</option>
        ))}
      </select>
    </div>
  )
}
