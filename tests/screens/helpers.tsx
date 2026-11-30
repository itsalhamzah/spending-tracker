import { render } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { AppRoutes } from '../../src/App'
import { db } from '../../src/db/db'
import type { Capture, ParsedDraft } from '../../src/domain/types'

export function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  )
}

export const sampleDraft = (over: Partial<ParsedDraft> = {}): ParsedDraft => ({
  store: 'Corner Shop', date: '2026-11-29', currency: 'IQD', payment_method: 'cash', receipt_total: 4000, warnings: [],
  items: [
    { item: 'Tomato', original_text: null, quantity: 2, unit: 'kg', unit_price: 1000, line_total: 2000, category: 'Groceries' },
    { item: 'Bread', original_text: 'صمون', quantity: 3, unit: 'pc', unit_price: 500, line_total: 1500, category: 'Groceries' },
  ],
  ...over,
})

export async function seedCapture(over: Partial<Capture> = {}): Promise<Capture> {
  const capture: Capture = {
    id: 'c1', kind: 'photo', blob: new Blob(['jpeg bytes'], { type: 'image/jpeg' }), mime: 'image/jpeg',
    created_at: '2026-11-30T09:00:00.000Z', status: 'ready', draft: sampleDraft(), error: null, ...over,
  }
  await db.captures.put(capture)
  return capture
}
