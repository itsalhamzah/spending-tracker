import 'fake-indexeddb/auto'
import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { categoryHistory, saveReceipt } from '../../src/db/repo'
import { localDate } from '../../src/domain/dates'
import type { Category } from '../../src/domain/types'
import { completeDraft } from '../../src/domain/validate'
import { renderAt, sampleDraft } from './helpers'

// What he bought before is read after the screen stands. These tests hold that reading back, as on a slow phone with a
// long history, and use the entry box meanwhile.

vi.mock('../../src/sync/sync', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  pushPending: vi.fn(async () => ({ pushed: 0, failed: 0 })),
}))
vi.mock('../../src/db/repo', async (importOriginal) => {
  const repo = await importOriginal<{ categoryHistory: () => Promise<unknown> }>()
  return { ...repo, categoryHistory: vi.fn(repo.categoryHistory) }
})

const { categoryHistory: readHistory } = await vi.importActual<{ categoryHistory: typeof categoryHistory }>('../../src/db/repo')

/** Every reading of the history waits until the returned function is called. */
function holdHistory() {
  let release = () => {}
  const held = new Promise<void>((ok) => { release = ok })
  vi.mocked(categoryHistory).mockImplementation(async () => { await held; return readHistory() })
  return () => act(async () => release())
}

const bought = (item: string, category: Category, store = 'Mazi') => {
  const today = localDate()
  const draft = sampleDraft({ store, date: today, receipt_total: null, items: [{ ...sampleDraft().items[0], item, quantity: 1, unit: 'pc', unit_price: 5000, line_total: 5000, category }] })
  return saveReceipt(completeDraft(draft, { today, currency: 'IQD', payment_method: 'cash' }), { source: 'text', fx_rate: 1 })
}

let before: Set<string>
beforeEach(async () => {
  vi.mocked(categoryHistory).mockImplementation(readHistory)
  await db.delete()
  await db.open()
  localStorage.clear()
  await bought('Football', 'Health')
  await bought('Football', 'Health')
  before = new Set((await db.items.toArray()).map((i) => i.id))
})

const box = () => screen.findByLabelText('What did you buy?')
const button = (name: string) => screen.getByRole('button', { name })
const preview = () => screen.getByRole('list', { name: 'Preview' })
const added = async () => (await db.items.toArray()).filter((i) => !before.has(i.id)).map((i) => [i.item, i.category])
const aMoment = () => act(() => new Promise((ok) => setTimeout(ok, 50)))

test('Add on a usual purchase waits for his history, and a second tap adds nothing more', async () => {
  const release = holdHistory()
  renderAt('/')
  await userEvent.click(await screen.findByRole('button', { name: '+ Football' }))
  expect(within(preview()).getByRole('button', { name: /^Category of Football/ })).not.toHaveTextContent('Other')
  expect(button('Add')).toBeEnabled()
  await userEvent.click(button('Add'))
  await userEvent.click(button('Add'))
  await aMoment()
  expect(await added()).toEqual([])
  await release()
  await screen.findByText('Saved')
  await aMoment()
  expect(await added()).toEqual([['Football', 'Health']])
  expect(await box()).toHaveValue('')
})

test.each([
  ['typed', (text: string) => userEvent.keyboard(text)],
  ['pasted', (text: string) => userEvent.paste(text)],
])('the category of %s text is shown and saved only once his history is there', async (_how, write) => {
  const release = holdHistory()
  renderAt('/')
  await userEvent.click(await box())
  await write('football 7000')
  expect(await box()).toHaveValue('football 7000') // typing never waits
  expect(preview()).toHaveTextContent('7,000 IQD')
  expect(preview()).not.toHaveTextContent('Other')
  await userEvent.click(button('Add'))
  await aMoment()
  expect(await added()).toEqual([])
  await release()
  await screen.findByText('Saved')
  expect(await added()).toEqual([['Football', 'Health']])
})

test('Edit takes the category from his history to Review too', async () => {
  const release = holdHistory()
  renderAt('/')
  await userEvent.type(await box(), 'football 7000')
  await userEvent.click(button('Edit before saving'))
  await userEvent.click(button('Edit before saving'))
  await aMoment()
  expect(screen.queryByRole('heading', { name: 'Review' })).toBeNull()
  await release()
  await userEvent.click(await screen.findByRole('button', { name: 'Save' }))
  await waitFor(async () => expect(await added()).toEqual([['Football', 'Health']]))
})

test('a place he bought from before is known to a waiting Add as well', async () => {
  const release = holdHistory()
  renderAt('/')
  await userEvent.type(await box(), 'mazi football 7000')
  await userEvent.click(button('Add'))
  await release()
  await screen.findByText('Saved')
  expect(await added()).toEqual([['Football', 'Health']])
  expect((await db.receipts.toArray()).map((r) => r.store)).toEqual(['Mazi', 'Mazi', 'Mazi'])
})

test('when his history cannot be read, Add saves the category that is shown', async () => {
  vi.mocked(categoryHistory).mockRejectedValue(new Error('no reading today'))
  renderAt('/')
  await userEvent.type(await box(), 'football 7000, taxi 5000')
  await waitFor(() => expect(preview()).toHaveTextContent(/Football.*Other.*Taxi.*Transport/))
  await userEvent.click(button('Add'))
  await screen.findByText('Saved')
  expect((await added()).sort()).toEqual([['Football', 'Other'], ['Taxi', 'Transport']])
})

test('when it fails after Add was tapped, the purchase is still added', async () => {
  const waiting: Array<(e: Error) => void> = []
  vi.mocked(categoryHistory).mockImplementation(() => new Promise((_ok, fail) => { waiting.push(fail) }))
  renderAt('/')
  await userEvent.type(await box(), 'taxi 5000')
  await aMoment()
  await userEvent.click(button('Add'))
  await aMoment()
  expect(await added()).toEqual([])
  await act(async () => waiting.forEach((fail) => fail(new Error('no reading today'))))
  await screen.findByText('Saved')
  expect(await added()).toEqual([['Taxi', 'Transport']])
})

test('a category picked while Add waits is the one saved', async () => {
  const release = holdHistory()
  renderAt('/')
  await userEvent.type(await box(), 'football 7000')
  await userEvent.click(button('Add'))
  await userEvent.click(within(preview()).getByRole('button', { name: /^Category of Football/ }))
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Shopping' }))
  expect(preview()).toHaveTextContent('Shopping')
  await release()
  await screen.findByText('Saved')
  expect(await added()).toEqual([['Football', 'Shopping']])
})

test('text changed while Add waits is neither added nor lost', async () => {
  const release = holdHistory()
  renderAt('/')
  await userEvent.type(await box(), 'football 7000')
  await userEvent.click(button('Add'))
  await userEvent.type(await box(), ', tax')
  await release()
  await screen.findByText(/^Not added yet/)
  expect(await added()).toEqual([])
  expect(await box()).toHaveValue('football 7000, tax')
  await userEvent.type(await box(), 'i 5000')
  await userEvent.click(button('Add'))
  await screen.findByText('Saved')
  expect((await added()).sort()).toEqual([['Football', 'Health'], ['Taxi', 'Transport']])
})

test('leaving the screen keeps a waiting Add, but not a waiting Edit', async () => {
  const release = holdHistory()
  renderAt('/')
  await userEvent.type(await box(), 'football 7000')
  await userEvent.click(button('Edit before saving'))
  await userEvent.click(await screen.findByRole('link', { name: 'See all' }))
  await screen.findByRole('heading', { name: 'History' })
  await release()
  await aMoment()
  expect(screen.getByRole('heading', { name: 'History' })).toBeInTheDocument()
  expect(await added()).toEqual([])

  // The text is still there, in the add sheet of any screen.
  const again = holdHistory()
  await userEvent.click(button('Add spending'))
  expect(await box()).toHaveValue('football 7000')
  await userEvent.click(button('Add'))
  await userEvent.keyboard('{Escape}')
  await again()
  await waitFor(async () => expect(await added()).toEqual([['Football', 'Health']]))
})
