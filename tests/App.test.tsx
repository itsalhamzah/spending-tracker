import 'fake-indexeddb/auto'
import { render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { App } from '../src/App'
import { installSyncTriggers } from '../src/sync/sync'

const stopSync = vi.fn()
vi.mock('../src/sync/sync', async (importOriginal) => ({ ...(await importOriginal<object>()), installSyncTriggers: vi.fn(() => stopSync) }))

test('shows five tabs and opens on Add', () => {
  render(<App />)
  for (const label of ['Add', 'History', 'Insights', 'Budgets', 'Settings'])
    expect(screen.getByRole('link', { name: label })).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'Add spending' })).toBeInTheDocument()
})

test('on launch it starts syncing, and stops when the app closes', () => {
  const { unmount } = render(<App />)
  expect(installSyncTriggers).toHaveBeenCalled()
  unmount()
  expect(stopSync).toHaveBeenCalled()
})

test('the Add screen offers typing and nothing that needs the AI', async () => {
  render(<App />)
  expect(await screen.findByRole('link', { name: 'Type it' })).toBeInTheDocument()
  for (const gone of ['Scan receipt', 'Upload', 'Voice']) expect(screen.queryByText(gone)).toBeNull()
})
