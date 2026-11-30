import { round2 } from './money'
import type { NormUnit, Unit } from './types'

// Prices are compared per kg, l, pc or pack: grams become kilograms and millilitres become litres.
const NORMAL: Record<Unit, { factor: number; unit: NormUnit }> = {
  pc: { factor: 1, unit: 'pc' },
  kg: { factor: 1, unit: 'kg' },
  g: { factor: 1000, unit: 'kg' },
  l: { factor: 1, unit: 'l' },
  ml: { factor: 1000, unit: 'l' },
  pack: { factor: 1, unit: 'pack' },
}

export function normalizeUnitPrice(unitPriceIqd: number, unit: Unit): { price: number; unit: NormUnit } {
  const n = NORMAL[unit]
  return { price: round2(unitPriceIqd * n.factor), unit: n.unit }
}
