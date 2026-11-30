import { render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import { App } from '../src/App'

test('shows five tabs and opens on Add', () => {
  render(<App />)
  for (const label of ['Add', 'History', 'Insights', 'Budgets', 'Settings'])
    expect(screen.getByRole('link', { name: label })).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'Add spending' })).toBeInTheDocument()
})
