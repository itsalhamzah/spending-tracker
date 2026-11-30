import 'fake-indexeddb/auto'
import { render, screen, waitFor } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { App } from '../src/App'
import { processQueue } from '../src/capture/queue'
import { installSyncTriggers } from '../src/sync/sync'

const stopSync = vi.fn()
vi.mock('../src/sync/sync', async (importOriginal) => ({ ...(await importOriginal<object>()), installSyncTriggers: vi.fn(() => stopSync) }))
vi.mock('../src/capture/queue', async (importOriginal) => ({ ...(await importOriginal<object>()), processQueue: vi.fn(async () => {}) }))

test('shows five tabs and opens on Add', () => {
  render(<App />)
  for (const label of ['Add', 'History', 'Insights', 'Budgets', 'Settings'])
    expect(screen.getByRole('link', { name: label })).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'Add spending' })).toBeInTheDocument()
})

test('on launch it starts syncing and reading queued captures, and reads them again when back online', async () => {
  const { unmount } = render(<App />)
  expect(installSyncTriggers).toHaveBeenCalled()
  await waitFor(() => expect(processQueue).toHaveBeenCalledTimes(1))
  window.dispatchEvent(new Event('online'))
  expect(processQueue).toHaveBeenCalledTimes(2)
  unmount()
  expect(stopSync).toHaveBeenCalled()
  window.dispatchEvent(new Event('online'))
  expect(processQueue).toHaveBeenCalledTimes(2)
})
