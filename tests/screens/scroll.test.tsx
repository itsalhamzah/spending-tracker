import 'fake-indexeddb/auto'
import { act, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { saveReceipt } from '../../src/db/repo'
import { completeDraft } from '../../src/domain/validate'
import { renderAt, sampleDraft } from './helpers'

vi.mock('../../src/sync/sync', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  pushPending: vi.fn(async () => ({ pushed: 0, failed: 0 })),
}))

// jsdom has no layout, so this page is a number that scrollTo changes. The real scrolling was checked in a browser.
let y = 0
const scrollTo = (to: number) => act(() => { window.scrollTo(0, to) })

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  y = 0
  vi.spyOn(window, 'scrollY', 'get').mockImplementation(() => y)
  vi.spyOn(window, 'scrollTo').mockImplementation(((_x: number, to: number) => { y = to; window.dispatchEvent(new Event('scroll')) }) as typeof window.scrollTo)
  await saveReceipt(completeDraft(sampleDraft(), { today: '2026-11-30', currency: 'IQD', payment_method: 'cash' }), { source: 'manual', fx_rate: 1 })
})
afterEach(() => {
  vi.restoreAllMocks()
})

test.each([
  ['Back', () => screen.findByRole('link', { name: 'Back to History' })],
  ['Cancel', () => screen.findByRole('button', { name: 'Cancel' })],
  ['Save', () => screen.findByRole('button', { name: 'Save' })],
])('%s on a receipt returns to the same place in History, and the receipt opens at its top', async (_name, find) => {
  renderAt('/history')
  const row = await screen.findByRole('link', { name: /^Corner Shop/ })
  scrollTo(1200)
  await userEvent.click(row)
  const leave = await find()
  expect(y).toBe(0)
  await userEvent.click(leave)
  await screen.findByRole('heading', { name: 'History' })
  expect(y).toBe(1200)
})

test('another screen opens at its top', async () => {
  renderAt('/money')
  const link = await screen.findByRole('link', { name: /^Savings/ })
  scrollTo(300)
  await userEvent.click(link)
  await screen.findByRole('heading', { name: 'Savings' })
  expect(y).toBe(0)
})

test('typing a search does not move the page', async () => {
  renderAt('/history')
  await screen.findByRole('link', { name: /^Corner Shop/ })
  scrollTo(300)
  await userEvent.type(screen.getByLabelText('Search history'), 'corner')
  expect(y).toBe(300)
})
