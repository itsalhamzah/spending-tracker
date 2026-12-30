import 'fake-indexeddb/auto'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { listReceipts, saveReceipt } from '../../src/db/repo'
import { renderAt, sampleDraft } from './helpers'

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

test('a shop that is one slip away is offered, and only a tap changes it', async () => {
  for (const id of ['2026-12-01', '2026-12-02']) await saveReceipt(sampleDraft({ date: id, store: 'Mazi' }), { source: 'text', fx_rate: 1 })
  renderAt('/')
  await userEvent.type(await box(), 'bread 1000 at Maziy')
  const offer = await screen.findByRole('button', { name: 'Did you mean Mazi?' })
  expect(await box()).toHaveValue('bread 1000 at Maziy')
  expect(screen.getByLabelText('Also read')).toHaveTextContent('at Maziy')
  await userEvent.click(offer)
  expect(await box()).toHaveValue('bread 1000 at Mazi')
  expect(screen.queryByRole('button', { name: /Did you mean/ })).toBeNull()
  await waitFor(() => expect(add()).toBeEnabled())
  await userEvent.click(add())
  await screen.findByText('Saved')
  expect((await listReceipts()).filter((r) => r.store === 'Mazi')).toHaveLength(3)
})

test('without a tap it stays as typed', async () => {
  for (const id of ['2026-12-01', '2026-12-02']) await saveReceipt(sampleDraft({ date: id, store: 'Mazi' }), { source: 'text', fx_rate: 1 })
  renderAt('/')
  await userEvent.type(await box(), 'bread 1000 at Maziy')
  await screen.findByRole('button', { name: 'Did you mean Mazi?' })
  await userEvent.click(add())
  await screen.findByText('Saved')
  expect((await listReceipts()).map((r) => r.store).sort()).toEqual(['Mazi', 'Mazi', 'Maziy'])
})

test('a refund takes the day, the count and the company too', async () => {
  renderAt('/')
  await userEvent.type(await box(), '25/12/2025 refund kebab x3 9000 with Ali')
  expect(await screen.findByLabelText('Also read')).toHaveTextContent('Refund · with Ali (not saved)')
  expect(screen.getByRole('button', { name: 'Day: Thu 25 Dec 2025' })).toBeInTheDocument()
  await waitFor(() => expect(add()).toBeEnabled())
  await userEvent.click(add())
  await screen.findByText('Saved')
  expect(await db.items.toArray()).toMatchObject([{ item: 'Kebab', quantity: 3, line_total: -9000 }])
  expect((await listReceipts())[0].date).toBe('2025-12-25')
})
