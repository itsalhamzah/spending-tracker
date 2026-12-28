import { westernDigits } from './money'
import type { Currency } from './types'

/** For comparing what was typed with a name: capitals, accents and Arabic vowel marks don't matter ("cafe" finds "Café"). */
export const fold = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()

export interface Priced {
  amount: number
  currency: Currency
  amount_iqd: number
}

/**
 * Reads a search as an amount: "5000", "5,000", "٥٠٠٠" and "5,000 IQD" all find 5,000. It matches from the first digit,
 * so results appear while typing (500 finds 5,000), but 5,000 is not found by its zeros. Dollars match as dollars
 * ("14.99") and as the dinars shown beneath them. Null when the text isn't a number.
 */
export function amountSearch(query: string): ((p: Priced) => boolean) | null {
  const text = westernDigits(query).replace(/[٬،]/g, ',').replace(/٫/g, '.').replace(/[\s‎‏؜]/g, '').replace(/^[+−-]/, '')
  const number = text.replace(/IQD|USD|د\.ع|\$/gi, '')
  if (!/^\d[\d,.]*$/.test(number)) return null
  const dollars = number.replace(/,/g, '')
  // "$20" and "14.99" can only be dollars; in dinars a dot marks thousands, as in "5.000".
  const dinars = /\$|USD/i.test(text) || /\.\d{2}$/.test(number) ? null : number.replace(/\D/g, '')
  return (p) =>
    (dinars !== null && String(Math.abs(Math.round(p.amount_iqd))).startsWith(dinars)) ||
    (p.currency === 'USD' && !/IQD|د\.ع/i.test(text) && Math.abs(p.amount).toFixed(2).startsWith(dollars))
}
