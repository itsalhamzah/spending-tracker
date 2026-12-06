import 'fake-indexeddb/auto'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test } from 'vitest'
import { MemoryRouter, useNavigate } from 'react-router-dom'
import { AppRoutes } from '../../src/App'
import { db } from '../../src/db/db'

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
