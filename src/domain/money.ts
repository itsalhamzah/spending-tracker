import type { Currency } from './types'

/** Rounds to 2 decimals without binary drift (1.005 → 1.01). Never returns -0. */
export function round2(x: number): number {
  const sign = x < 0 ? -1 : 1
  const shifted = Number(`${Math.abs(x)}e2`)
  const cents = Number.isFinite(shifted) ? Math.round(shifted) : Math.round(Math.abs(x) * 100)
  return (sign * cents) / 100 + 0
}

/** IQD amounts are whole numbers; USD amounts have 2 decimals. */
export function roundMoney(value: number, currency: Currency): number {
  return currency === 'IQD' ? Math.round(value) + 0 : round2(value)
}

/** Arabic-Indic and Persian digits to 0-9. */
export function westernDigits(s: string): string {
  return s
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x06f0))
}

/**
 * Reads a quantity like "2", "0.5" or "1,5". Unlike IQD amounts, the dot or comma is a decimal point here,
 * so 0.5 kg stays half a kilo.
 */
export function parseQuantity(input: string): number | null {
  const s = westernDigits(input).replace(/٫/g, '.').replace(/[\s‎‏؜]/g, '').replace(',', '.')
  return /^\d+(\.\d+)?$/.test(s) ? Number(s) : null
}

/**
 * Whole dinars from digits with "," and "." in them. Dinars have no decimals, so "3.000" is 3000 and "1.5" is short for 1,500.
 * What can be read two ways ("500.00", "1,0000") is null.
 */
function dinars(s: string): number | null {
  const short = /^(\d{1,3})[.,](\d{1,2})$/.exec(s)
  if (short) return Number(short[1]) >= 250 && Number(short[2]) === 0 ? null : Number(short[1] + short[2].padEnd(3, '0'))
  // The fils, as a bank writes them: "23,500.00".
  const whole = /^(\d{4,}|\d{1,3}([.,])\d{3}(?:\2\d{3})*(?!\2))[.,]0{1,2}$/.exec(s)?.[1] ?? s
  return /^(?:\d+|\d{1,3}([.,])\d{3}(?:\1\d{3})*)$/.test(whole) ? Number(whole.replace(/[.,]/g, '')) : null
}

/**
 * Reads an amount as written on an Iraqi receipt or typed by hand.
 * IQD: "," and "." mark the thousands ("3.000" = 3000, "1.5" = 1500).
 * USD: with both marks, "," is thousands; a lone "," before exactly 2 final digits is the decimal point.
 */
export function parseAmount(input: string, currency: Currency): number | null {
  let s = westernDigits(input)
    .replace(/٬/g, ',') // Arabic thousands mark
    .replace(/٫/g, '.') // Arabic decimal point
    .replace(/−/g, '-') // minus sign
    .replace(/IQD|USD|د\.ع|\$/gi, '')
    .replace(/[\s‎‏؜]/g, '') // spaces and right-to-left marks

  if (currency === 'IQD') {
    const amount = dinars(s.replace(/^-/, ''))
    return amount !== null && s.startsWith('-') ? -amount + 0 : amount
  }

  if (s.includes(',') && s.includes('.')) s = s.replace(/,/g, '')
  else if (/^-?\d+,\d{2}$/.test(s)) s = s.replace(',', '.')
  else s = s.replace(/,/g, '')
  return /^-?\d+(\.\d+)?$/.test(s) ? round2(Number(s)) : null
}

const IQD_FORMAT = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })
const USD_FORMAT = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

const IQD_INPUT = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })
const USD_INPUT = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** An amount as it is shown in a form field ("3,000", "12.50"); parseAmount reads it back to the same value. */
export function formatForInput(value: number, currency: Currency): string {
  return (currency === 'IQD' ? IQD_INPUT : USD_INPUT).format(roundMoney(value, currency))
}

/** "3,000 IQD" or "$12.50". */
export function formatAmount(value: number, currency: Currency): string {
  const v = roundMoney(value, currency)
  return currency === 'IQD' ? `${IQD_FORMAT.format(v)} IQD` : USD_FORMAT.format(v)
}

/** "650,000" for IQD, "$650.00" for USD: like formatAmount, with "IQD" left off. */
export function formatPlain(value: number, currency: Currency): string {
  return currency === 'IQD' ? formatAmount(value, 'IQD').replace(/ IQD$/, '') : formatAmount(value, 'USD')
}

/** amount_iqd = Math.round(line_total × fx_rate). IQD amounts are already in IQD, whatever the rate says. */
export function toIqd(lineTotal: number, currency: Currency, fxRate: number): number {
  return Math.round(currency === 'IQD' ? lineTotal : lineTotal * fxRate) + 0
}
