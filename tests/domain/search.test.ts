import { expect, test } from 'vitest'
import { amountSearch, fold } from '../../src/domain/search'

const iqd = (amount: number) => ({ amount, currency: 'IQD' as const, amount_iqd: amount })
const usd = (amount: number, rate = 1310) => ({ amount, currency: 'USD' as const, amount_iqd: Math.round(amount * rate) })

test('text that is not a number is no amount', () => {
  for (const text of ['', 'taxi', '2 kg', 'a5000', ',']) expect(amountSearch(text)).toBeNull()
})

test('an amount is found by its first digits, not by digits inside it', () => {
  expect(amountSearch('5')!(iqd(5000))).toBe(true)
  expect(amountSearch('50')!(iqd(5000))).toBe(true)
  expect(amountSearch('000')!(iqd(5000))).toBe(false)
  expect(amountSearch('500')!(iqd(1500))).toBe(false)
  expect(amountSearch('5000')!(iqd(-5000))).toBe(true)
})

test('commas, spaces, the currency and Arabic digits make no difference', () => {
  for (const text of ['5000', '5,000', '5 000', '5.000', '٥٠٠٠', '٥٬٠٠٠', '۵۰۰۰', '5000 iqd', '٥٠٠٠ د.ع', '-5000']) expect(amountSearch(text)!(iqd(5000)), text).toBe(true)
})

test('dollars are found as dollars and as the dinars beneath them', () => {
  expect(amountSearch('14.99')!(usd(14.99))).toBe(true)
  expect(amountSearch('$14')!(usd(14.99))).toBe(true)
  expect(amountSearch('$14')!(iqd(14000))).toBe(false)
  expect(amountSearch('19,637')!(usd(14.99))).toBe(true)
  expect(amountSearch('14 IQD')!(usd(14.99))).toBe(false)
})

test('fold ignores capitals, accents and Arabic vowel marks', () => {
  expect(fold(' Café ')).toBe('cafe')
  expect(fold('خُبز')).toBe('خبز')
})
