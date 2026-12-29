import { type ChangeEvent, useId, useLayoutEffect, useRef } from 'react'
import type { Currency } from '../../domain/types'
import { cursorAfter, groupWhileTyping, useSelectOnFocus } from './typing'
import { inputClass } from './ui'

/**
 * An amount in large digits. Commas appear while typing, so a missing zero shows at once, and "000" adds the
 * thousands that dinars nearly always end in. `value` is the text; read it with parseAmount.
 * A tap on an amount selects it all, so typing replaces it; a second tap places the cursor.
 * `compact` is a plain field with the same commas, for a list of amounts: its label is only spoken.
 */
export function AmountInput({ label, value, currency, onChange, onBlur, autoFocus, compact, placeholder = '0' }: {
  label: string; value: string; currency: Currency; onChange: (text: string) => void; onBlur?: () => void
  autoFocus?: boolean; compact?: boolean; placeholder?: string
}) {
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const cursor = useRef<number | null>(null)
  const selectOnFocus = useSelectOnFocus()
  useLayoutEffect(() => {
    if (cursor.current !== null) input.current?.setSelectionRange(cursor.current, cursor.current)
    cursor.current = null
  })

  function type(e: ChangeEvent<HTMLInputElement>) {
    let typed = e.target.value
    let at = e.target.selectionStart ?? typed.length
    // Backspace on a comma takes the digit before it, or the comma would come straight back.
    if ((e.nativeEvent as InputEvent).inputType === 'deleteContentBackward' && value[at] === ',' && value.length === typed.length + 1)
      typed = typed.slice(0, --at) + typed.slice(at + 1)
    const next = groupWhileTyping(typed, currency)
    // Letters over a selected amount don't wipe it: it stays, still selected.
    if (typed && !next) {
      e.target.value = value
      return e.target.setSelectionRange(0, value.length)
    }
    const after = typed.slice(at).replace(/[^\d.٠-٩۰-۹]/g, '').length
    cursor.current = cursorAfter(next, after)
    onChange(next)
  }

  function addZeros() {
    const next = groupWhileTyping(`${value}000`, currency)
    onChange(next)
    input.current?.focus()
    cursor.current = next.length // not all selected: he may go on typing
  }

  const field = {
    ...selectOnFocus, ref: input, value, onChange: type, onBlur, autoFocus, placeholder, autoComplete: 'off', inputMode: currency === 'IQD' ? 'numeric' : 'decimal',
  } as const
  if (compact) return <input aria-label={label} className={`${inputClass} amount text-right tabular-nums`} {...field} />
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-xs font-medium text-muted">{label}</label>
      <div className="flex items-center gap-2 rounded-xl border border-field bg-bg pl-3 pr-2 focus-within:border-accent">
        {currency === 'USD' && <span aria-hidden="true" className="text-2xl text-muted">$</span>}
        <input id={id} {...field} className="amount w-full min-w-0 bg-transparent py-2.5 text-[28px] font-semibold leading-tight tabular-nums text-text outline-none focus-visible:outline-none placeholder:text-muted/50" />
        {currency === 'IQD' && (
          <>
            <span aria-hidden="true" className="text-sm text-muted">IQD</span>
            <button type="button" aria-label="Add three zeros" disabled={!/[1-9]/.test(value)}
              className="h-11 shrink-0 rounded-lg bg-line px-3 text-base font-semibold tabular-nums text-text active:opacity-70 disabled:opacity-40"
              onClick={addZeros}>
              000
            </button>
          </>
        )}
      </div>
    </div>
  )
}
