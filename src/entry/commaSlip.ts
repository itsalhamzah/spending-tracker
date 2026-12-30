import { formatPlain, westernDigits } from '../domain/money'
import type { Currency } from '../domain/types'

/** What notes can pay. */
const payable = (n: number) => n >= 250 && n % 250 === 0
const either = (...amounts: number[]) => ` (${amounts.map((n) => formatPlain(n, 'IQD')).join(' or ')}?)`

/**
 * A comma that is neither between groups of three nor a decimal one: "40,00" is 4,000 or 40,000. Returns what it can mean, to be
 * shown after it (empty when that isn't known either), or null when nothing is wrong. "1,5" and "1,25" are 1,500 and 1,250.
 */
export function commaSlip(raw: string, currency: Currency): string | null {
  const s = westernDigits(raw).replace(/٬/g, ',')
  if (!s.includes(',') || /^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(s)) return null
  const digits = Number(s.replace(/\D/g, ''))
  if (currency === 'USD') {
    if (/^\d+,\d{2}$/.test(s)) return null
    const [whole, tenths] = /^(\d+),(\d)$/.exec(s)?.slice(1) ?? []
    return tenths ? ` (${formatPlain(Number(`${whole}.${tenths}`), 'USD')} or ${formatPlain(digits, 'USD')}?)` : ''
  }
  const short = /^(\d{1,3}),(\d{1,2})$/.exec(s)
  if (short) {
    const whole = Number(short[1]), thousands = Number(short[1] + short[2].padEnd(3, '0'))
    if (whole >= 250) return either(whole, thousands) // "bread 500,3 milk 2000"
    return whole === 0 || /^(?:[1-9]|25|75)$/.test(short[2]) ? null : either(digits, thousands)
  }
  if (/^\d{1,3}(?:\.\d{3})+,0{1,2}$/.test(s)) return null // the fils of a bank: "23.500,00"
  const without = Math.floor(digits / 10)
  if (/^\d{1,3}(?:,\d{3})*,\d{4}$/.test(s)) return payable(without) && payable(digits) ? either(without, digits) : ''
  return payable(digits) ? either(digits) : ''
}
