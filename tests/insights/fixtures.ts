import type { Item } from '../../src/domain/types'

let n = 0
export function item(over: Partial<Item>): Item {
  n++
  return {
    id: `i${n}`, receipt_id: `r${n}`, date: '2026-11-15', store: 'Corner Shop', category: 'Groceries', item: 'Tomato',
    original_text: null, quantity: 1, unit: 'pc', unit_price: 1000, line_total: 1000, currency: 'IQD', amount_iqd: 1000,
    payment_method: 'cash', receipt_image: null, updated_at: '2026-11-15T10:00:00.000Z', line: 0, ...over,
  }
}
