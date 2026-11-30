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

/**
 * Reads an amount as written on an Iraqi receipt or typed by hand.
 * IQD: every "," and "." is a thousands mark ("3.000" = 3000).
 * USD: with both marks, "," is thousands; a lone "," before exactly 2 final digits is the decimal point.
 */
export function parseAmount(input: string, currency: Currency): number | null {
  let s = input
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660)) // Arabic-Indic digits
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x06f0)) // Persian digits
    .replace(/٬/g, ',') // Arabic thousands mark
    .replace(/٫/g, '.') // Arabic decimal point
    .replace(/−/g, '-') // minus sign
    .replace(/IQD|USD|د\.ع|\$/gi, '')
    .replace(/[\s‎‏؜]/g, '') // spaces and right-to-left marks

  if (currency === 'IQD') {
    s = s.replace(/[.,]/g, '')
    return /^-?\d+$/.test(s) ? Number(s) + 0 : null
  }

  if (s.includes(',') && s.includes('.')) s = s.replace(/,/g, '')
  else if (/^-?\d+,\d{2}$/.test(s)) s = s.replace(',', '.')
  else s = s.replace(/,/g, '')
  return /^-?\d+(\.\d+)?$/.test(s) ? round2(Number(s)) : null
}

const IQD_FORMAT = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })
const USD_FORMAT = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

/** "3,000 IQD" or "$12.50". */
export function formatAmount(value: number, currency: Currency): string {
  const v = roundMoney(value, currency)
  return currency === 'IQD' ? `${IQD_FORMAT.format(v)} IQD` : USD_FORMAT.format(v)
}

/** amount_iqd = Math.round(line_total × fx_rate). IQD amounts are already in IQD, whatever the rate says. */
export function toIqd(lineTotal: number, currency: Currency, fxRate: number): number {
  return Math.round(currency === 'IQD' ? lineTotal : lineTotal * fxRate) + 0
}
