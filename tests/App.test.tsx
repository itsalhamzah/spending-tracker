import 'fake-indexeddb/auto'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { expect, test, vi } from 'vitest'
import { App } from '../src/App'
import { saveRecord } from '../src/db/records'
import { TabBar } from '../src/screens/components/TabBar'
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
  await saveRecord('income', { date: '2026-12-01', amount: 5000, currency: 'IQD', fx_rate: 1, amount_iqd: 5000, note: '' })
  render(<App />)
  expect(await screen.findByText('Safe to spend')).toBeInTheDocument()
  for (const gone of ['Scan receipt', 'Upload', 'Voice']) expect(screen.queryByText(gone)).toBeNull()
})

test('the Money tab is lit on the screens reached from Money', () => {
  for (const [path, tab] of [['/debts', 'Money'], ['/debts/Ali', 'Money'], ['/savings', 'Money'], ['/add', 'Home'], ['/history', 'History']]) {
    const { unmount } = render(<MemoryRouter initialEntries={[path]}><TabBar /></MemoryRouter>)
    const lit = screen.getAllByRole('link').filter((l) => l.classList.contains('text-accent'))
    expect(lit.map((l) => l.textContent)).toEqual([tab])
    unmount()
  }
})
