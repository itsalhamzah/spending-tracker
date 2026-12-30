import 'fake-indexeddb/auto'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { saveRecord } from '../../src/db/records'
import { deleteReceipt, saveReceipt } from '../../src/db/repo'
import type { DraftItem } from '../../src/domain/types'
import { completeDraft } from '../../src/domain/validate'
import { addTrip, deleteTrip } from '../../src/trips/save'
import { renderAt } from './helpers'

// Trips and events in History (the filter `trip=`, the search and the rows) and in Insights.

vi.mock('../../src/sync/sync', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  pushPending: vi.fn(async () => ({ pushed: 0, failed: 0 })),
}))

const buy = async (date: string, store: string, item: Partial<DraftItem>, { trip, usd, regular }: { trip?: string; usd?: number; regular?: boolean } = {}) => {
  const { id } = await saveReceipt(completeDraft({
    store, date, currency: usd ? 'USD' : 'IQD', payment_method: 'cash', receipt_total: null, warnings: [],
    items: [{ item: 'Bread', original_text: null, quantity: 1, unit: 'pc', unit_price: null, line_total: 0, category: 'Groceries', ...item }],
  }, { today: date, currency: 'IQD', payment_method: 'cash' }), { source: 'manual', fx_rate: usd ?? 1, trip })
  if (regular) await db.receipts.update(id, { recurring_id: 'rent' })
  return id
}
const filtered = () => screen.findByLabelText('Filtered total')
const section = () => screen.findByRole('list', { name: 'Trips and events' })
const lines = async () => within(await section()).getAllByRole('link').map((a) => a.textContent)

beforeAll(async () => { await import('../../src/screens/InsightsScreen') })
beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2027-01-10T12:00:00+03:00'))
})
afterEach(() => { vi.useRealTimers() })

/** Two trips to Istanbul and purchases in none: the first, over New Year, cost 900,000 and 300,000 of it in December. */
async function twoTrips() {
  await addTrip({ name: 'Istanbul', start: '2026-12-30', end: '2027-01-03', auto: true })
  await addTrip({ name: 'Istanbul', start: '2027-01-08', end: '2027-01-09', auto: true })
  await buy('2026-12-30', 'Hotel', { item: 'Room', category: 'Bills', line_total: 200 }, { trip: 'Istanbul', usd: 1400 })
  await buy('2026-12-31', 'Mazi', { line_total: 20_000 }, { trip: 'Istanbul' })
  await buy('2027-01-01', 'Mazi', { line_total: 610_000 }, { trip: 'Istanbul' })
  await buy('2027-01-02', 'Zara', { item: 'Coat', category: 'Shopping', line_total: -10_000 }, { trip: 'Istanbul' })
  await buy('2027-01-08', 'Mazi', { line_total: 50_000 }, { trip: 'Istanbul 2027' })
  await buy('2027-01-08', 'Mazi', { line_total: 7_000 })
  await deleteReceipt(await buy('2027-01-01', 'Mazi', { line_total: 999 }, { trip: 'Istanbul' }))
}

test('History shows exactly one trip, together with its other filters, and lets go of it', async () => {
  await twoTrips()
  await saveRecord('income', { date: '2026-12-31', amount: 5000, currency: 'IQD', fx_rate: 1, amount_iqd: 5000, note: 'Istanbul' })
  const { unmount } = renderAt('/history?trip=Istanbul')
  expect(await filtered()).toHaveTextContent('4 entries · 900,000 IQD spent')
  unmount()
  for (const [address, total] of [
    ['trip=Istanbul%202027', '1 entry · 50,000 IQD spent'], ['trip=Istanbul&shop=Mazi', '2 entries · 630,000 IQD spent'], ['trip=Istanbul&month=2026-12', '2 entries · 300,000 IQD spent'],
    ['trip=Istanbul&year=2027', '2 entries · 600,000 IQD spent'], ['trip=Istanbul&category=Shopping', '1 entry'], ['trip=Istanbul&q=coat', '1 entry'], ['trip=istanbul', 'Nothing matches.'],
  ]) {
    const { unmount } = renderAt(`/history?${address}`)
    await waitFor(() => expect(document.body).toHaveTextContent(total))
    unmount()
  }
  renderAt('/history?trip=Istanbul%202027')
  await filtered()
  await userEvent.click(screen.getByRole('button', { name: 'Clear Istanbul' }))
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Clear Istanbul' })).toBeNull())
  expect(screen.getAllByText(/Istanbul/).length).toBeGreaterThan(4)
})

test('searching for its name finds its purchases, also a regular payment and after a rename', async () => {
  await addTrip({ name: 'Istanbul', start: '2026-12-30', end: '2027-01-03', auto: true })
  await buy('2026-12-30', 'Rent', { item: 'Rent', category: 'Bills', line_total: 400_000 }, { trip: 'Istanbul', regular: true })
  await buy('2026-12-31', 'Mazi', { line_total: 1000 }, { trip: 'Istanbul' })
  await buy('2026-12-31', 'Mazi', { line_total: 3000 })
  const first = renderAt('/history?q=istan')
  expect(await filtered()).toHaveTextContent('2 entries · 401,000 IQD spent')
  first.unmount()
  await db.trips.update('Istanbul', { name: 'Türkiye' })
  const second = renderAt('/history?q=turkiye')
  expect(await filtered()).toHaveTextContent('2 entries · 401,000 IQD spent')
  expect(screen.getByRole('link', { name: /^Mazi/ })).toHaveTextContent('Türkiye')
  second.unmount()
})

test('a trip that only its purchases have is found by what stands in the Sheet', async () => {
  await buy('2026-12-31', 'Mazi', { line_total: 1000 }, { trip: 'Basra' })
  const { unmount } = renderAt('/history?trip=Basra')
  expect(await filtered()).toHaveTextContent('1 entry · 1,000 IQD spent')
  expect(screen.getByRole('button', { name: 'Clear Basra' })).toBeInTheDocument()
  unmount()
  renderAt('/history?q=basra')
  expect(await filtered()).toHaveTextContent('1 entry · 1,000 IQD spent')
})

test('Insights: what each cost within the month and the year, and altogether when that is more', async () => {
  await twoTrips()
  const january = renderAt('/insights')
  await waitFor(async () => expect(await lines()).toEqual([
    'Istanbul30 Dec 2026 to 3 Jan 2027600,000 IQD of 900,000 IQD', 'Istanbul8 to 9 Jan50,000 IQD',
  ]))
  await userEvent.click(screen.getByRole('button', { name: /Previous month/ }))
  await waitFor(async () => expect(await lines()).toEqual(['Istanbul30 Dec 2026 to 3 Jan 2027300,000 IQD of 900,000 IQD']))
  january.unmount()
  const year = renderAt('/insights?view=year&year=2026')
  await waitFor(async () => expect(await lines()).toEqual(['Istanbul30 Dec 2026 to 3 Jan 2027300,000 IQD of 900,000 IQD']))
  await userEvent.click(within(await section()).getByRole('link'))
  expect(await screen.findByRole('region', { name: 'What it cost' })).toHaveTextContent('900,000 IQD')
  year.unmount()
})

test('money that came back in a later month: the whole is less than the month, and it says so', async () => {
  await addTrip({ name: 'Wedding', start: '2026-12-01', end: null, auto: false })
  await buy('2026-12-10', 'Hall', { line_total: 300_000 }, { trip: 'Wedding' })
  await buy('2027-01-05', 'Hall', { line_total: -20_000 }, { trip: 'Wedding' })
  renderAt('/insights')
  await waitFor(async () => expect((await lines())[0]).toContain('-20,000 IQD 280,000 IQD altogether'))
  await userEvent.click(screen.getByRole('button', { name: /Previous month/ }))
  await waitFor(async () => expect((await lines())[0]).toContain('300,000 IQD 280,000 IQD altogether'))
})

test('Insights has no such section in a month without any, nor after the trip is deleted', async () => {
  await twoTrips()
  await buy('2026-11-05', 'Mazi', { line_total: 1000 })
  const { unmount } = renderAt('/insights?month=2026-11')
  await screen.findByRole('heading', { name: 'By day' })
  unmount()
  await deleteTrip('Istanbul')
  await deleteTrip('Istanbul 2027')
  renderAt('/insights')
  await screen.findByRole('heading', { name: 'By day' })
  await waitFor(() => expect(screen.queryByRole('heading', { name: 'Trips and events' })).toBeNull())
})
