import { type MouseEvent, type SyntheticEvent, useRef } from 'react'
import { formatForInput, parseAmount, parseQuantity, round2, roundMoney } from '../../domain/money'
import type { Currency } from '../../domain/types'

/** An amount half typed, with its thousands marked: "50000" → "50,000", "12.5" stays "12.5" in dollars. */
export function groupWhileTyping(text: string, currency: Currency): string {
  const western = text.replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x06f0)).replace(/٫/g, '.')
  const sign = /^\s*[-−]/.test(western) ? '-' : ''
  const group = (digits: string) => digits.replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+$)/g, ',')
  if (currency === 'IQD') return sign + group(western.replace(/\D/g, ''))
  const [whole, ...rest] = western.replace(/[^\d.]/g, '').split('.')
  return sign + group(whole) + (rest.length ? `.${rest.join('').slice(0, 2)}` : '')
}

/** What was typed for one currency, after switching to the other: "12.50" dollars become "12" dinars, not 1,250. */
export const inCurrency = (text: string, currency: Currency): string => groupWhileTyping(currency === 'IQD' ? text.replace(/\..*$/, '') : text, currency)

/** Where the cursor goes after the commas moved: with the same number of digits (and points) after it as before. */
export function cursorAfter(formatted: string, digitsAfter: number): number {
  let i = formatted.length
  for (let left = digitsAfter; i > 0 && left > 0; i--) if (formatted[i - 1] !== ',') left--
  return i
}

/**
 * For a number that is usually replaced: focusing it selects it all, so typing starts a new one. A tap can put the cursor
 * in the text just after the focus: the first tap then selects again when it ends. The next tap places the cursor as usual.
 */
export function useSelectOnFocus() {
  const firstTap = useRef(false)
  const selectAll = (e: SyntheticEvent<HTMLInputElement>) => e.currentTarget.setSelectionRange(0, e.currentTarget.value.length)
  return {
    onMouseDown: (e: MouseEvent<HTMLInputElement>) => { firstTap.current = document.activeElement !== e.currentTarget },
    onFocus: selectAll,
    onClick: (e: MouseEvent<HTMLInputElement>) => {
      const { selectionStart, selectionEnd } = e.currentTarget
      // Only if needed: selecting twice makes Chrome on a phone need a third tap to place the cursor.
      if (firstTap.current && selectionStart === selectionEnd) selectAll(e)
      firstTap.current = false
    },
  }
}

type Price = 'unit_price' | 'line_total'
export type LineField = 'quantity' | Price
interface Exact { quantity: number; unit_price: number | null; line_total: number | null }

/** Quantity, unit price and total of a line in a form. */
export interface LineNumbers extends Record<LineField, string> {
  /** The numbers the texts stand for: "333" can be 333.33. They are what is saved, so a line nobody edits stays as it was. */
  exact: Exact
  /** The price that stays when the quantity changes: the one typed last, or else the total, as that is what was paid. */
  leads: Price
}

const show = (field: LineField, value: number | null, currency: Currency): string =>
  value === null ? '' : field === 'quantity' ? String(value) : formatForInput(value, currency)

export function lineNumbers(exact: Exact, currency: Currency, leads: Price = exact.line_total === null ? 'unit_price' : 'line_total'): LineNumbers {
  return {
    quantity: show('quantity', exact.quantity, currency), unit_price: show('unit_price', exact.unit_price, currency),
    line_total: show('line_total', exact.line_total, currency), exact, leads,
  }
}

/** A number as far as it is typed: "12." is 12 and ".5" is 0.5. */
function readSoFar(field: LineField, text: string, currency: Currency): number | null {
  const whole = text.trim().replace(/[.,٫]$/, '').replace(/^(-?)(?=[.,٫])/, (sign) => `${sign}0`)
  return field === 'quantity' ? parseQuantity(whole) : parseAmount(whole, currency)
}

/** The line after typing in one of its fields, with quantity × unit price = total again. While that field is empty, the others stay as they are. */
export function typeInLine<T extends LineNumbers>(line: T, field: LineField, text: string, currency: Currency): T {
  const number = readSoFar(field, text, currency)
  // Empty, or a 0 that may become 0.5: until he leaves the field, the quantity before counts.
  if (field === 'quantity' && !number) return { ...line, quantity: text }
  const exact = { ...line.exact, [field]: number }
  let { leads } = line
  if (field === 'unit_price') leads = number === null ? 'line_total' : 'unit_price' // an emptied price can't lead
  if (field === 'line_total') leads = number === null ? 'unit_price' : 'line_total'
  const price = exact[leads]
  if (number !== null && price !== null && exact.quantity > 0) {
    if (leads === 'unit_price') exact.line_total = roundMoney(price * exact.quantity, currency)
    else exact.unit_price = round2(price / exact.quantity)
  }
  return { ...line, ...lineNumbers(exact, currency, leads), [field]: text }
}

/** The line once he leaves a field, with its number tidied. An emptied price stays empty, an emptied quantity is back as it was. */
export function leaveField<T extends LineNumbers>(line: T, field: LineField, currency: Currency): T {
  const zero = field === 'quantity' && readSoFar(field, line.quantity, currency) === 0
  return { ...line, ...lineNumbers(zero ? { ...line.exact, quantity: 0 } : line.exact, currency, line.leads) }
}
