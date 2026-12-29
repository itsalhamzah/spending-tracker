import { render, screen } from '@testing-library/react'
import { lazy } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { ScreenFiles } from '../../src/screens/components/ScreenFiles'
import { screenFrom } from '../../src/update'

const onMissing = vi.fn()
beforeEach(() => {
  onMissing.mockClear()
  vi.spyOn(console, 'error').mockImplementation(() => {}) // React logs every caught error
})
afterEach(() => vi.restoreAllMocks())

test('a screen that can be read is shown', async () => {
  const Good = lazy(screenFrom(async () => ({ default: () => <h1>History</h1> })))
  render(<ScreenFiles onMissing={onMissing}><Good /></ScreenFiles>)
  expect(await screen.findByRole('heading', { name: 'History' })).toBeInTheDocument()
  expect(onMissing).not.toHaveBeenCalled()
})

test('a screen that cannot be read starts the new version, and says so if that does not help', async () => {
  const Gone = lazy(screenFrom<{ default: () => null }>(() => Promise.reject(new Error('404'))))
  render(<><nav>Tabs</nav><ScreenFiles onMissing={onMissing}><Gone /></ScreenFiles></>)
  expect(await screen.findByRole('alert')).toHaveTextContent('could not be opened')
  expect(screen.getByText('Tabs')).toBeInTheDocument()
  expect(onMissing).toHaveBeenCalledTimes(1)
})

test('a mistake inside a screen is not taken for a missing one', async () => {
  const Broken = () => { throw new Error('a mistake') }
  expect(() => render(<ScreenFiles onMissing={onMissing}><Broken /></ScreenFiles>)).toThrow('a mistake')
  expect(onMissing).not.toHaveBeenCalled()
})
