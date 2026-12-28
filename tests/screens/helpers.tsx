import { render } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { AppRoutes } from '../../src/App'
import type { ParsedDraft } from '../../src/domain/types'

export function renderAt(path: string, state?: unknown) {
  const [pathname, search = ''] = path.split('?')
  return render(
    <MemoryRouter initialEntries={[{ pathname, search: search ? `?${search}` : '', state }]}>
      <AppRoutes />
    </MemoryRouter>,
  )
}

/** The amounts on screen that read `text` ("650,000 IQD"), whose small unit is an element of its own. */
export const amounts = (text: string, within: ParentNode = document) =>
  [...within.querySelectorAll('.amount')].filter((e) => e.textContent === text)

export const sampleDraft = (over: Partial<ParsedDraft> = {}): ParsedDraft => ({
  store: 'Corner Shop', date: '2026-11-29', currency: 'IQD', payment_method: 'cash', receipt_total: 4000, warnings: [],
  items: [
    { item: 'Tomato', original_text: null, quantity: 2, unit: 'kg', unit_price: 1000, line_total: 2000, category: 'Groceries' },
    { item: 'Bread', original_text: 'صمون', quantity: 3, unit: 'pc', unit_price: 500, line_total: 1500, category: 'Groceries' },
  ],
  ...over,
})
