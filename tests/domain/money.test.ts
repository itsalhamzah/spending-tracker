import { expect, test } from 'vitest'
import { formatAmount, parseAmount, toIqd } from '../../src/domain/money'

test('parseAmount reads Iraqi formats', () => {
  expect(parseAmount('3,000', 'IQD')).toBe(3000)
  expect(parseAmount('3.000', 'IQD')).toBe(3000)
  expect(parseAmount('٣٬٠٠٠', 'IQD')).toBe(3000)
  expect(parseAmount('3000 IQD', 'IQD')).toBe(3000)
  expect(parseAmount('12.50', 'USD')).toBe(12.5)
  expect(parseAmount('$1,250.75', 'USD')).toBe(1250.75)
  expect(parseAmount('12,50', 'USD')).toBe(12.5)
  expect(parseAmount('abc', 'IQD')).toBeNull()
  expect(parseAmount('', 'IQD')).toBeNull()
})

test('parseAmount handles discounts, Persian digits, the dinar sign and USD thousands', () => {
  expect(parseAmount('-500', 'IQD')).toBe(-500)
  expect(parseAmount('۳۰۰۰', 'IQD')).toBe(3000)
  expect(parseAmount('3,000 د.ع', 'IQD')).toBe(3000)
  expect(parseAmount('1,250', 'USD')).toBe(1250)
  expect(parseAmount('١٢٫٥٠', 'USD')).toBe(12.5)
  expect(parseAmount('12.505', 'USD')).toBe(12.51)
  expect(parseAmount('1.2.3', 'USD')).toBeNull()
})

test('formatAmount', () => {
  expect(formatAmount(3000, 'IQD')).toBe('3,000 IQD')
  expect(formatAmount(-500, 'IQD')).toBe('-500 IQD')
  expect(formatAmount(12.5, 'USD')).toBe('$12.50')
})

test('toIqd', () => {
  expect(toIqd(12.5, 'USD', 1500)).toBe(18750)
  expect(toIqd(3000, 'IQD', 1)).toBe(3000)
  expect(toIqd(0.333, 'USD', 1310)).toBe(436)
})

test('toIqd ignores the rate for IQD amounts', () => {
  expect(toIqd(3000, 'IQD', 1500)).toBe(3000)
})

test('parseQuantity reads decimals written with a dot or a comma', async () => {
  const { parseQuantity } = await import('../../src/domain/money')
  expect(parseQuantity('0.5')).toBe(0.5)
  expect(parseQuantity('1,5')).toBe(1.5)
  expect(parseQuantity('٢')).toBe(2)
  expect(parseQuantity(' 3 ')).toBe(3)
  expect(parseQuantity('')).toBeNull()
  expect(parseQuantity('two')).toBeNull()
  expect(parseQuantity('1.2.3')).toBeNull()
})

test('formatForInput shows amounts the way parseAmount reads them back', async () => {
  const { formatForInput } = await import('../../src/domain/money')
  expect(formatForInput(3000, 'IQD')).toBe('3,000')
  expect(formatForInput(333.33, 'IQD')).toBe('333')
  expect(formatForInput(-250, 'IQD')).toBe('-250')
  expect(formatForInput(12.5, 'USD')).toBe('12.50')
  expect(formatForInput(1250.75, 'USD')).toBe('1,250.75')
  for (const [v, c] of [[3000, 'IQD'], [1250.75, 'USD'], [-250, 'IQD']] as const)
    expect(parseAmount(formatForInput(v, c), c)).toBe(v)
})
