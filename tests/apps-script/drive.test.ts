import { createRequire } from 'node:module'
import { expect, test } from 'vitest'

const D = createRequire(import.meta.url)('../../apps-script/Drive.js')
const id = '1234abcd-0000-4000-8000-000000000000'

test('receipt files are named {date}_{store}_{first 8 of id}', () => {
  expect(D.receiptFileName({ date: '2026-11-30', store: 'Corner Shop', id }, 'jpg')).toBe('2026-11-30_Corner Shop_1234abcd.jpg')
  expect(D.receiptFileName({ date: '2026-11-30', store: 'A/B: "Mart"', id }, 'pdf')).toBe('2026-11-30_A-B- -Mart-_1234abcd.pdf')
  expect(D.receiptFileName({ date: '2026-11-30', store: '', id }, 'jpg')).toBe('2026-11-30_1234abcd.jpg')
})
