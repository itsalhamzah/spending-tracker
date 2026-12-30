import 'fake-indexeddb/auto'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode, useEffect } from 'react'
import { MemoryRouter, useNavigate } from 'react-router-dom'
import { beforeEach, expect, test, vi } from 'vitest'
import { AppRoutes } from '../../src/App'
import { db } from '../../src/db/db'
import { saveRecord } from '../../src/db/records'
import { clearEntry } from '../../src/screens/components/entry-draft'
import { renderAt } from './helpers'

// Text that leaves the entry box comes back unless it was saved: from Review however that is left, and with Undo after Add.

vi.mock('../../src/sync/sync', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  pushPending: vi.fn(async () => ({ pushed: 0, failed: 0 })),
}))

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  act(() => clearEntry())
})

const gestures: { navigate?: ReturnType<typeof useNavigate> } = {}
function Gestures() {
  const navigate = useNavigate()
  useEffect(() => { gestures.navigate = navigate }, [navigate])
  return null
}
/** The phone's own Back and Forward. */
const go = (steps: number) => act(async () => { await gestures.navigate!(steps) })
const open = (path = '/') => render(<StrictMode><MemoryRouter initialEntries={[path]}><Gestures /><AppRoutes /></MemoryRouter></StrictMode>)

const box = () => screen.findByLabelText('What did you buy?')
const button = (name: string) => screen.findByRole('button', { name })
const click = async (name: string) => userEvent.click(await button(name))
const edit = async () => {
  await click('Edit before saving')
  await screen.findByRole('heading', { name: 'Review' })
  await screen.findByLabelText('Item 1 name')
}
const saved = async () => (await db.items.toArray()).map((i) => `${i.item} ${i.line_total} ${i.category}`)

test.each([
  ['the back gesture', () => go(-1)],
  ['Discard', () => click('Discard')],
  ['another screen', async () => { await click('Add spending') }],
])('Review left with %s gives the text back, with its categories and kept prices', async (_how, leave) => {
  await saveRecord('savings', { name: 'Safe', currency: 'IQD', goal: null, archived: false })
  open()
  await userEvent.type(await box(), 'gum 100{Enter}zorblat 5000')
  await click('Keep 100 IQD for Gum')
  await click('Category of Zorblat: Other')
  await userEvent.click(within(await screen.findByRole('dialog', { name: 'Category of Zorblat' })).getByRole('button', { name: 'Health' }))
  await userEvent.selectOptions(await screen.findByLabelText('Paid from'), 'Safe')
  await edit()
  await leave()
  if (_how === 'another screen') {
    // While Review is open the text is there, not in the box as well.
    expect(within(await screen.findByRole('dialog', { name: 'Add spending' })).getByLabelText('What did you buy?')).toHaveValue('')
    await click('Close')
    await go(-1)
  }
  await screen.findByRole('heading', { name: 'Home' })
  expect(await box()).toHaveValue('gum 100\nzorblat 5000')
  expect(await button('Category of Zorblat: Health')).toBeInTheDocument()
  expect(await button('Make it 100,000 IQD for Gum')).toBeInTheDocument()
  expect(screen.getByLabelText<HTMLSelectElement>('Paid from').selectedOptions[0]).toHaveTextContent('Safe')
  await click('Add')
  await screen.findByText('Saved')
  expect(await saved()).toEqual(expect.arrayContaining(['Gum 100 Other', 'Zorblat 5000 Health']))
  expect(await db.receipts.count()).toBe(1)
})

test('saved in Review, the text is gone, and Back does not bring the purchase up again', async () => {
  open('/history')
  await userEvent.click(await screen.findByRole('button', { name: 'Add spending' }))
  await userEvent.type(await box(), 'taxi 5000')
  await edit()
  await click('Save')
  await screen.findByRole('heading', { name: 'Home' })
  expect(await box()).toHaveValue('')
  await go(-1)
  expect(screen.queryByRole('heading', { name: 'Review' })).toBeNull()
  expect(await saved()).toEqual(['Taxi 5000 Transport'])
})

test('text that could not be read goes to Review too: it is named there, comes back, and is gone once saved', async () => {
  open()
  await userEvent.type(await box(), 'zorblat')
  await edit()
  expect(screen.getByText("Couldn't read: zorblat")).toBeInTheDocument()
  expect(screen.getByLabelText('Item 1 name')).toHaveValue('')
  expect(screen.queryByRole('region', { name: 'Before you can save' })).toBeNull()
  await go(-1)
  expect(await box()).toHaveValue('zorblat')

  await edit()
  await userEvent.type(screen.getByLabelText('Item 1 name'), 'Zorblat')
  await userEvent.type(screen.getByLabelText('Item 1 line total'), '5000')
  await click('Save')
  await screen.findByRole('heading', { name: 'Home' })
  expect(await box()).toHaveValue('')
  expect(await saved()).toEqual(['Zorblat 5000 Other'])
})

test('Forward to Review takes the text along again, but not once it was added or changed in the box', async () => {
  open()
  await userEvent.type(await box(), 'taxi 5000')
  await edit()
  await go(-1)
  expect(await box()).toHaveValue('taxi 5000')
  await go(1)
  expect(await screen.findByLabelText('Item 1 name')).toHaveValue('Taxi')
  await click('Add spending')
  expect(await box()).toHaveValue('')
  await click('Close')
  await go(-1)

  await userEvent.type(await box(), ', milk 1000')
  await go(1)
  expect(await screen.findByText("This entry isn't here any more.")).toBeInTheDocument()
  await go(-1)
  expect(await box()).toHaveValue('taxi 5000, milk 1000')
  await click('Add')
  await screen.findByText('Saved')
  await go(1)
  expect(await screen.findByText("This entry isn't here any more.")).toBeInTheDocument()
  await go(-1)
  expect(await box()).toHaveValue('')
  expect(await db.receipts.count()).toBe(1)
})

test('something else typed while Review was open stays, after what comes back', async () => {
  open()
  await userEvent.type(await box(), 'taxi 5000')
  await edit()
  await click('Add spending')
  await userEvent.type(await box(), 'milk 1000')
  await click('Close')
  await go(-1)
  expect(await box()).toHaveValue('taxi 5000, milk 1000')
  // And each is in one place again.
  await go(1)
  expect(await screen.findByLabelText('Item 1 name')).toHaveValue('Taxi')
  expect(screen.queryByLabelText('Item 2 name')).toBeNull()
  await click('Add spending')
  expect(await box()).toHaveValue('milk 1000')
})

test('Review left while it saves: the text comes back only when that fails', async () => {
  for (const fails of [false, true]) {
    let finish = () => {}
    const held = new Promise<void>((ok) => { finish = ok })
    vi.spyOn(db, 'transaction').mockImplementationOnce((async (...args: Parameters<typeof db.transaction>) => {
      await held
      if (fails) throw new Error('The phone is full')
      vi.restoreAllMocks()
      return (db.transaction as (...a: unknown[]) => Promise<unknown>)(...args)
    }) as never)
    const { unmount } = open()
    await userEvent.type(await box(), 'taxi 5000')
    await edit()
    await click('Save')
    await go(-1)
    expect(await box()).toHaveValue('')
    await act(async () => finish())
    if (fails) await waitFor(async () => expect(await box()).toHaveValue('taxi 5000'))
    else await waitFor(async () => expect(await db.receipts.count()).toBe(1))
    if (!fails) expect(await box()).toHaveValue('')
    unmount()
  }
  expect(await db.receipts.count()).toBe(1)
})

test('Undo after Add puts the text back as it was', async () => {
  renderAt('/')
  await userEvent.type(await box(), 'gum 100')
  await click('Keep 100 IQD for Gum')
  await click('Add')
  await screen.findByText('Saved')
  expect(await box()).toHaveValue('')
  await click('Undo')
  await screen.findByText('Removed')
  expect(await box()).toHaveValue('gum 100')
  expect(await button('Make it 100,000 IQD for Gum')).toBeInTheDocument()
  expect((await db.receipts.toArray()).every((r) => r.deleted)).toBe(true)
})

test('Undo puts it before what was typed since, and says where it is when the sheet has closed', async () => {
  const { unmount } = renderAt('/')
  await userEvent.type(await box(), 'taxi 5000')
  await click('Add')
  await screen.findByText('Saved')
  await userEvent.type(await box(), 'milk')
  await click('Undo')
  await waitFor(async () => expect(await box()).toHaveValue('taxi 5000, milk'))
  unmount()

  renderAt('/history')
  await click('Add spending')
  await userEvent.type(await box(), 'bread 1000')
  await click('Add')
  await click('Undo')
  expect(await screen.findByText(/Removed/)).toHaveTextContent('Removed. The text is back under +')
  await click('Add spending')
  expect(await box()).toHaveValue('bread 1000')
})

test('Undo of a debt puts its text back too, with the way round it was given', async () => {
  renderAt('/')
  await userEvent.type(await box(), 'I lent Ali 20,000')
  await click('Wrong way round? Swap')
  await screen.findByText(/^You borrowed/)
  await waitFor(async () => expect(await button('Add')).toBeEnabled())
  await click('Add')
  await screen.findByText('Saved')
  await click('Undo')
  await screen.findByText('Removed')
  expect(await box()).toHaveValue('I lent Ali 20,000')
  await screen.findByText(/^You borrowed/)
})
