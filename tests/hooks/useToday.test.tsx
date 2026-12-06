import { act, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { useToday } from '../../src/hooks/useToday'

function Show() {
  return <p>{useToday()}</p>
}

afterEach(() => vi.useRealTimers())

test('the date changes at midnight while the app stays open', () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  vi.setSystemTime(new Date(2026, 11, 6, 23, 59, 0))
  render(<Show />)
  expect(screen.getByText('2026-12-06')).toBeInTheDocument()
  act(() => { vi.advanceTimersByTime(2 * 60_000) })
  expect(screen.getByText('2026-12-07')).toBeInTheDocument()
  act(() => { vi.advanceTimersByTime(24 * 3_600_000) })
  expect(screen.getByText('2026-12-08')).toBeInTheDocument()
})

test('the date is checked again when the app comes back from the background', () => {
  vi.useFakeTimers({ toFake: ['Date'] }) // timers frozen, as on a suspended iPhone app
  vi.setSystemTime(new Date(2026, 11, 6, 22, 0, 0))
  render(<Show />)
  vi.setSystemTime(new Date(2026, 11, 7, 8, 0, 0))
  act(() => { document.dispatchEvent(new Event('visibilitychange')) })
  expect(screen.getByText('2026-12-07')).toBeInTheDocument()
})
