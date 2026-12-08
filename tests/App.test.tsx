import 'fake-indexeddb/auto'
import { render, screen, within } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { App } from '../src/App'
import { installSyncTriggers } from '../src/sync/sync'

const stopSync = vi.fn()
vi.mock('../src/sync/sync', async (importOriginal) => ({ ...(await importOriginal<object>()), installSyncTriggers: vi.fn(() => stopSync) }))

test('shows four tabs and opens on Home', () => {
  render(<App />)
  const nav = within(screen.getByRole('navigation', { name: 'Main' }))
  expect(nav.getAllByRole('link').map((l) => l.textContent)).toEqual(['Home', 'History', 'Insights', 'Money'])
  expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '#/settings')
})

test('on launch it starts syncing, and stops when the app closes', () => {
  const { unmount } = render(<App />)
  expect(installSyncTriggers).toHaveBeenCalled()
  unmount()
  expect(stopSync).toHaveBeenCalled()
})

test('Home shows the balance and nothing that needs the AI', async () => {
  render(<App />)
  expect(await screen.findByText('Safe to spend')).toBeInTheDocument()
  for (const gone of ['Scan receipt', 'Upload', 'Voice']) expect(screen.queryByText(gone)).toBeNull()
})
