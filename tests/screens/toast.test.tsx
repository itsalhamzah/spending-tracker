import 'fake-indexeddb/auto'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test } from 'vitest'
import { MemoryRouter, useNavigate } from 'react-router-dom'
import { AppRoutes } from '../../src/App'
import { db } from '../../src/db/db'
import { showToast } from '../../src/screens/components/toast-store'

function Nav() {
  const navigate = useNavigate()
  return (
    <>
      <button type="button" onClick={() => navigate('/payments')}>go</button>
      <button type="button" onClick={() => navigate(-1)}>back</button>
    </>
  )
}

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
})

test('the Saved message does not come back when returning to Home with Back', async () => {
  render(
    <MemoryRouter initialEntries={[{ pathname: '/', state: { toast: 'Saved' } }]}>
      <AppRoutes />
      <Nav />
    </MemoryRouter>,
  )
  expect(await screen.findByText('Saved')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'go' }))
  expect(await screen.findByRole('heading', { name: 'Payments' })).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'back' }))
  expect(await screen.findByRole('heading', { name: 'Home' })).toBeInTheDocument()
  expect(screen.queryByText('Saved')).not.toBeInTheDocument()
})

test('a failed Undo says why instead of failing silently', async () => {
  render(<MemoryRouter initialEntries={['/']}><AppRoutes /></MemoryRouter>)
  await screen.findByRole('heading', { name: 'Home' })
  act(() => showToast({ text: 'Saved', action: { label: 'Undo', run: async () => { throw new Error('Could not undo') } } }))
  await userEvent.click(await screen.findByRole('button', { name: 'Undo' }))
  expect(await screen.findByText('Could not undo')).toBeInTheDocument()
})
