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

test.each([
  // a decimal is thousands, written short
  ['1.5', 1500], ['1.25', 1250], ['27.5', 27500], ['0.5', 500], ['0.25', 250], ['3.00', 3000], ['150.5', 150500], ['1,5', 1500], ['-1.5', -1500], ['1.5 IQD', 1500],
  ['١٫٥', 1500], ['١٬٥', 1500], ['۲٫۵', 2500],
  // marks between groups of three
  ['3.000', 3000], ['12.500', 12500], ['1.250.000', 1250000], ['1,250,000', 1250000], ['٣٫٠٠٠', 3000], ['0.250', 250],
  // a bank writes the fils out, and they are always zero
  ['23,500.00', 23500], ['23.500,00', 23500], ['8000.00', 8000], ['1,250,000.0', 1250000],
])('dinars with a mark: %s', (text, amount) => { expect(parseAmount(text, 'IQD')).toBe(amount) })
test.each(['500.00', '1250.5', '3,000.50', '1,0000', '500,1000', '1,00,000', '3,000.000', '1.2.3', '3,000,00', '.5', '5,'])('dinars that can be read two ways are not guessed: %s', (text) => {
  expect(parseAmount(text, 'IQD')).toBeNull()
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
  for (const [v, c] of [[3000, 'IQD'], [1250.75, 'USD'], [-250, 'IQD'], [1500, 'IQD'], [999, 'IQD'], [1250000, 'IQD'], [1.5, 'USD'], [0, 'IQD']] as const)
    expect(parseAmount(formatForInput(v, c), c)).toBe(v)
})
