import 'fake-indexeddb/auto'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { listReceipts } from '../../src/db/repo'
import { renderAt } from './helpers'

vi.mock('../../src/sync/sync', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  pushPending: vi.fn(async () => ({ pushed: 0, failed: 0 })),
}))

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
})

const box = () => screen.findByLabelText('What did you buy?')
const add = () => screen.getByRole('button', { name: 'Add' })

test('a comma that can mean two amounts is asked about, and nothing is saved', async () => {
  renderAt('/')
  await userEvent.type(await box(), 'taxi 40,00')
  expect(await screen.findByLabelText('Not read')).toHaveTextContent('40,00 (4,000 or 40,000?)')
  expect(add()).toBeDisabled()
})

test('who came along is shown, and not saved in the name', async () => {
  renderAt('/')
  await userEvent.type(await box(), 'dinner 45000 with Ali')
  expect(await screen.findByLabelText('Also read')).toHaveTextContent('with Ali (not saved)')
  await waitFor(() => expect(add()).toBeEnabled())
  await userEvent.click(add())
  await screen.findByText('Saved')
  const [saved] = await db.items.toArray()
  expect(saved).toMatchObject({ item: 'Dinner', line_total: 45000 })
  expect(await listReceipts()).toHaveLength(1)
})
