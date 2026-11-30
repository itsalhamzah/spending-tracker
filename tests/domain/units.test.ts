import { expect, test } from 'vitest'
import { normalizeUnitPrice } from '../../src/domain/units'

test('normalizeUnitPrice', () => {
  expect(normalizeUnitPrice(1500, 'kg')).toEqual({ price: 1500, unit: 'kg' })
  expect(normalizeUnitPrice(2, 'g')).toEqual({ price: 2000, unit: 'kg' })
  expect(normalizeUnitPrice(0.5, 'ml')).toEqual({ price: 500, unit: 'l' })
  expect(normalizeUnitPrice(250, 'pc')).toEqual({ price: 250, unit: 'pc' })
})

test('normalizeUnitPrice keeps litres and packs as they are', () => {
  expect(normalizeUnitPrice(1250, 'l')).toEqual({ price: 1250, unit: 'l' })
  expect(normalizeUnitPrice(4000, 'pack')).toEqual({ price: 4000, unit: 'pack' })
})
