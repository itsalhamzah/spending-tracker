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
