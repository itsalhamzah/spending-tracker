import 'fake-indexeddb/auto'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom'
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { AppRoutes } from '../../src/App'
import { db } from '../../src/db/db'
import { deleteReceipt, saveReceipt } from '../../src/db/repo'
import type { DraftItem } from '../../src/domain/types'
import { completeDraft } from '../../src/domain/validate'
import { saveSettings } from '../../src/settings'
import { TabBar } from '../../src/screens/components/TabBar'
import { clearToast } from '../../src/screens/components/toast-store'
import { addTrip } from '../../src/trips/save'

vi.mock('../../src/sync/sync', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  pushPending: vi.fn(async () => ({ pushed: 0, failed: 0 })),
}))

type Line = Partial<DraftItem> | number
const buy = async (date: string, lines: Line[], { trip, usd, store = 'Mazi', regular }: { trip?: string; usd?: number; store?: string; regular?: boolean } = {}) => {
  const { id } = await saveReceipt(completeDraft({
    store, date, currency: usd ? 'USD' : 'IQD', payment_method: 'cash', receipt_total: null, warnings: [],
    items: lines.map((l) => ({ item: 'Bread', original_text: null, quantity: 1, unit: 'pc' as const, unit_price: null, line_total: 0, category: 'Groceries', ...(typeof l === 'number' ? { line_total: l } : l) })),
  }, { today: date, currency: 'IQD', payment_method: 'cash' }), { source: 'manual', fx_rate: usd ?? 1, trip })
  if (regular) await db.receipts.update(id, { recurring_id: 'rent' })
  return id
}
const istanbul = () => addTrip({ name: 'Istanbul', start: '2026-12-20', end: '2026-12-25', auto: true })
const wedding = () => addTrip({ name: 'Wedding', start: '2026-11-01', end: null, auto: false })

function start(path: string, state?: unknown) {
  function Phone() {
    const navigate = useNavigate()
    const { pathname, search } = useLocation()
    return <><button onClick={() => navigate(-1)}>Phone back</button><button onClick={() => navigate(1)}>Phone forward</button><output data-testid="address">{pathname + search}</output></>
  }
  return render(<MemoryRouter initialEntries={[{ pathname: path, state }]}><AppRoutes /><Phone /></MemoryRouter>)
}
const address = () => screen.getByTestId('address').textContent
const tap = async (name: string | RegExp, role: 'button' | 'link' = 'button') => userEvent.click(await screen.findByRole(role, { name }))
const rows = async (name: string) => within(await screen.findByRole('list', { name })).getAllByRole('link').map((a) => a.textContent)
const sheet = async (name: string | RegExp) => within(await screen.findByRole('dialog', { name }))
const date = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const inTrip = async (id = 'Istanbul') => (await db.receipts.where('trip').equals(id).toArray()).map((r) => r.date).sort()
const ticks = (dialog: ReturnType<typeof within>) => within(dialog.getByRole('list', { name: 'Purchases' })).getAllByRole('checkbox').map((c) => (c as HTMLInputElement).checked)
const cost = async () => (await screen.findByRole('region', { name: 'What it cost' })).textContent

beforeAll(async () => { await Promise.all([import('../../src/screens/TripsScreen'), import('../../src/screens/TripScreen')]) })
beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  clearToast()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-30T12:00:00+03:00'))
})
afterEach(() => { vi.useRealTimers() })

test('Money opens them, and says what they are for while there are none', async () => {
  start('/money')
  expect(await screen.findByRole('link', { name: /^Trips and events/ })).toHaveTextContent('What a trip or a wedding cost altogether')
  await tap(/^Trips and events/, 'link')
  await screen.findByText(/See what a trip, a wedding or a move cost altogether/)
})

test('the Money tab stays lit on their screens', () => {
  render(<MemoryRouter initialEntries={['/trips/Istanbul']}><TabBar /></MemoryRouter>)
  expect(screen.getAllByRole('link').filter((a) => a.classList.contains('text-accent')).map((a) => a.textContent)).toEqual(['Money'])
})

test('all of them, the latest first, with their days and totals', async () => {
  await istanbul()
  await wedding()
  await addTrip({ name: 'Erbil', start: '2025-12-30', end: '2026-01-02', auto: true })
  await buy('2026-12-21', [5000, 7000], { trip: 'Istanbul' })
  await buy('2026-10-01', [{ line_total: 10 }], { trip: 'Istanbul', usd: 1400 })
  await buy('2026-12-22', [-2000], { trip: 'Istanbul' })
  await deleteReceipt(await buy('2026-12-22', [999], { trip: 'Istanbul' }))
  start('/trips')
  expect(await rows('Trips and events')).toEqual(['Istanbul20 to 25 Dec24,000 IQD', 'WeddingSince 1 Nov0 IQD', 'Erbil30 Dec 2025 to 2 Jan 20260 IQD'])
  await tap(/^Istanbul/, 'link')
  expect(address()).toBe('/trips/Istanbul')
  await waitFor(async () => expect(await cost()).toContain('24,000'))
})

test('a trip is made, its purchases are offered once with all ticked but the regular payment, and Undo takes them out again', async () => {
  for (const d of ['2026-12-19', '2026-12-20', '2026-12-22', '2026-12-25', '2026-12-26']) await buy(d, [1000])
  await buy('2026-12-23', [400000], { store: 'Rent', regular: true })
  start('/trips')
  await tap('Add trip or event')
  const form = await sheet('New trip or event')
  expect(form.getByLabelText('First day')).toHaveValue('2026-12-30')
  expect(form.getByRole('radio', { name: /Every purchase of these days/ })).toBeChecked()
  const save = form.getByRole('button', { name: 'Add' })
  await userEvent.type(form.getByLabelText('Name'), 'Istanbul')
  date('First day', '2026-12-20')
  expect(save).toBeDisabled()
  expect(form.getByText('Pick the last day too. You can change it later.')).toBeInTheDocument()
  date('Last day', '2026-12-19')
  expect(form.getByRole('alert')).toHaveTextContent('The last day is before the first')
  date('Last day', '2026-12-25')
  expect(form.getByText('6 days')).toBeInTheDocument()
  await userEvent.click(save)

  await tap("3 purchases from 20 to 25 Dec aren't in it")
  const list = await sheet('Add to Istanbul')
  expect(ticks(list)).toEqual([true, false, true, true])
  expect(list.getByText('3 of 4')).toBeInTheDocument()
  expect(list.getByText('Wed 23 Dec · Regular payment')).toBeInTheDocument()
  await userEvent.click(list.getByRole('button', { name: 'Add 3' }))
  await waitFor(async () => expect(await inTrip()).toEqual(['2026-12-20', '2026-12-22', '2026-12-25']))
  await screen.findByRole('link', { name: '3 purchases' })
  expect(screen.queryByRole('button', { name: /in it$/ })).toBeNull()

  await tap('Undo')
  await waitFor(async () => expect(await inTrip()).toEqual([]))
  await screen.findByText('Taken out again')
  // Answered: it doesn't ask again, not when he comes back to this screen either.
  await tap('Phone back')
  await screen.findByRole('list', { name: 'Trips and events' })
  await tap('Phone forward')
  await screen.findByText(/^Nothing in it yet/)
  expect(screen.queryByRole('button', { name: /in it$/ })).toBeNull()
})

test('for an event none is ticked, and one alone reads right', async () => {
  await buy('2026-12-22', [1000])
  start('/trips')
  await tap('Add trip or event')
  const form = await sheet('New trip or event')
  await userEvent.type(form.getByLabelText('Name'), 'Wedding')
  await userEvent.click(form.getByRole('radio', { name: /Only the ones I pick/ }))
  date('First day', '2026-12-22')
  await userEvent.click(form.getByRole('button', { name: 'Add' }))
  await tap("1 purchase since 22 Dec isn't in it")
  const list = await sheet('Add to Wedding')
  expect(ticks(list)).toEqual([false])
  expect(list.getByRole('button', { name: 'Add' })).toBeDisabled()
  await userEvent.click(list.getByRole('checkbox', { name: /^0 of 1/ }))
  await userEvent.click(list.getByRole('button', { name: 'Add 1' }))
  await waitFor(async () => expect(await inTrip('Wedding')).toEqual(['2026-12-22']))
})

test('nothing is offered when nothing was bought on those days, and a purchase of another trip is not asked about', async () => {
  await addTrip({ name: 'Erbil', start: '2026-12-20', end: '2026-12-21', auto: true })
  await buy('2026-12-20', [1000], { trip: 'Erbil' })
  await istanbul()
  start('/trips/Istanbul', { offer: { but: null } })
  await screen.findByText('Nothing in it yet.')
  expect(screen.queryByRole('button', { name: /in it$/ })).toBeNull()
  // From the trip's own screen it can still be moved here.
  await tap('Add purchases')
  const list = await sheet('Add to Istanbul')
  expect(await list.findByText('Sun 20 Dec · In Erbil')).toBeInTheDocument()
  expect(ticks(list)).toEqual([false])
})

test('longer days ask about the new days only, shorter days about nothing', async () => {
  await istanbul()
  await buy('2026-12-21', [1000]) // left out before
  await buy('2026-12-26', [1000])
  start('/trips/Istanbul')
  await tap('Edit')
  date('Last day', '2026-12-24')
  await tap('Save')
  await waitFor(async () => expect((await db.trips.get('Istanbul'))!.end).toBe('2026-12-24'))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(screen.queryByRole('button', { name: /in it$/ })).toBeNull()
  await tap('Edit')
  date('Last day', '2026-12-27')
  await tap('Save')
  await tap("1 purchase of the new days isn't in it")
  await userEvent.click((await sheet('Add to Istanbul')).getByRole('button', { name: 'Add 1' }))
  await waitFor(async () => expect(await inTrip()).toEqual(['2026-12-26']))
})

test('a purchase from any day is found by searching and put in it: a flight two months before', async () => {
  await istanbul()
  await buy('2026-10-20', [{ item: 'Flight', category: 'Transport', line_total: 200 }], { store: 'Airline', usd: 1400 })
  await buy('2026-10-21', [1000])
  await buy('2026-12-21', [5000], { trip: 'Istanbul' })
  start('/trips/Istanbul')
  await tap('Add purchases')
  const list = await sheet('Add to Istanbul')
  await list.findByText(/^Everything from 20 to 25 Dec is in it/)
  await userEvent.type(list.getByLabelText('Search purchases'), 'flig')
  await userEvent.click(await list.findByRole('checkbox', { name: /Airline/ }))
  await userEvent.clear(list.getByLabelText('Search purchases'))
  await userEvent.type(list.getByLabelText('Search purchases'), 'nothing like it')
  await list.findByText('Nothing matches.')
  await userEvent.clear(list.getByLabelText('Search purchases'))
  await userEvent.type(list.getByLabelText('Search purchases'), 'bread')
  await list.findByText('Wed 21 Oct · Bread') // what was found, where the row says the shop
  await userEvent.click(list.getByRole('button', { name: 'Add 1' })) // a tick stays while he searches on
  await waitFor(async () => expect(await inTrip()).toEqual(['2026-10-20', '2026-12-21']))
  expect(await screen.findByRole('link', { name: /^2 purchases\s?1 from other days$/ })).toBeInTheDocument()
})

test('what a trip cost: the total, its days, what each one cost, and by category', async () => {
  await istanbul()
  await buy('2026-12-20', [{ item: 'Hotel', category: 'Bills', line_total: 100 }], { trip: 'Istanbul', usd: 1400 })
  await buy('2026-12-21', [20000], { trip: 'Istanbul' })
  await buy('2026-12-22', [-4000], { trip: 'Istanbul' })
  await buy('2026-12-22', [9])
  start('/trips/Istanbul')
  expect(await cost()).toBe('Altogether156,000 IQD20 to 25 Dec · 6 days · about 26,000 IQD a day')
  expect(await rows('Spending by category')).toEqual(['Bills140,000 IQD90%', 'Groceries16,000 IQD10%'])
  await tap(/^Groceries/, 'link')
  expect(address()).toBe('/history?trip=Istanbul&category=Groceries')
  expect(await screen.findByLabelText('Filtered total')).toHaveTextContent('2 entries · 16,000 IQD spent')
  await tap('Phone back')
  await tap('3 purchases', 'link')
  expect(address()).toBe('/history?trip=Istanbul')
})

test('while a trip is on, a day costs what it did so far; an event has no days to divide by', async () => {
  await addTrip({ name: 'Erbil', start: '2026-12-29', end: '2027-01-07', auto: true })
  await addTrip({ name: 'Basra', start: '2026-12-30', end: '2026-12-30', auto: true })
  await addTrip({ name: 'Summer', start: '2027-06-01', end: '2027-06-10', auto: true })
  await addTrip({ name: 'Move', start: '2026-12-01', end: '2026-12-31', auto: false })
  for (const trip of ['Erbil', 'Basra', 'Summer', 'Move']) await buy('2026-12-30', [10000], { trip })
  const texts: Record<string, string | null> = {}
  for (const trip of ['Erbil', 'Basra', 'Summer', 'Move']) {
    const { unmount } = start(`/trips/${trip}`)
    texts[trip] = (await cost())!.replace('Altogether10,000 IQD', '')
    unmount()
  }
  expect(texts).toEqual({
    Erbil: '29 Dec 2026 to 7 Jan 2027 · day 2 of 10 · about 5,000 IQD a day so far', Basra: '30 Dec · 1 day',
    Summer: '1 to 10 Jun 2027 · 10 days', Move: '1 to 31 Dec',
  })
})

test('an event that nothing was put in for three months says that Home stopped offering it', async () => {
  await addTrip({ name: 'Move', start: '2026-06-01', end: null, auto: false })
  start('/trips/Move')
  await screen.findByText(/so Home doesn't offer it any more/)
})

test('deleting says how many purchases stay, and Undo puts them back in it', async () => {
  await istanbul()
  const ids = [await buy('2026-12-20', [1000], { trip: 'Istanbul' }), await buy('2026-12-21', [2000], { trip: 'Istanbul' })]
  start('/trips/Istanbul')
  await tap('Edit')
  await tap('Delete')
  const ask = await sheet('Delete')
  expect(ask.getByText('The 2 purchases in it stay in History.').parentElement).toHaveTextContent('Delete Istanbul? The 2 purchases in it stay in History.')
  await userEvent.click(ask.getByRole('button', { name: 'Delete' }))
  await waitFor(() => expect(address()).toBe('/trips'))
  expect(await inTrip()).toEqual([])
  expect((await db.receipts.bulkGet(ids)).map((r) => r!.deleted)).toEqual([false, false])
  await tap('Undo')
  await waitFor(async () => expect(await inTrip()).toEqual(['2026-12-20', '2026-12-21']))
  expect(await rows('Trips and events')).toEqual(['Istanbul20 to 25 Dec3,000 IQD'])
})

test('a new name is shown everywhere, and names that are hard to put in an address work', async () => {
  await istanbul()
  await buy('2026-12-21', [5000], { trip: 'Istanbul' })
  await addTrip({ name: 'A/B 100%? #1 & Co.', start: '2026-12-01', end: null, auto: false })
  await buy('2026-12-02', [7000], { trip: 'A/B 100%? #1 & Co.' })
  start('/trips/Istanbul')
  await tap('Edit')
  fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'Turkey' } })
  await tap('Save')
  await screen.findByRole('heading', { name: 'Turkey' })
  expect(address()).toBe('/trips/Istanbul')
  await tap('Back to Trips and events', 'link')
  await tap(/^A\/B/, 'link')
  await waitFor(async () => expect(await cost()).toContain('7,000'))
  await tap('1 purchase', 'link')
  expect(await screen.findByLabelText('Filtered total')).toHaveTextContent('1 entry · 7,000 IQD spent')
})

test('one that only purchases have, after an edit in the Sheet, can be opened and put in the list', async () => {
  await buy('2026-12-21', [5000], { trip: 'Basra' })
  await buy('2026-12-24', [1000], { trip: 'Basra' })
  start('/trips')
  expect(await rows('Not in your list')).toEqual(['Basra6,000 IQD'])
  await tap(/^Basra/, 'link')
  await screen.findByText("This isn't in your list. Some purchases have it, from the Sheet.")
  await tap('Add it to your list')
  const form = await sheet('New trip or event')
  expect([form.getByLabelText('Name'), form.getByLabelText('First day'), form.getByLabelText(/^Last day/)].map((i) => (i as HTMLInputElement).value)).toEqual(['Basra', '2026-12-21', '2026-12-24'])
  await userEvent.click(form.getByRole('button', { name: 'Add' }))
  await waitFor(async () => expect(await db.trips.get('Basra')).toMatchObject({ start: '2026-12-21', end: '2026-12-24', auto: false }))
  await waitFor(() => expect(screen.queryByText(/isn't in your list/)).toBeNull())
})

test('an address of one that is gone says so', async () => {
  start('/trips/Nowhere')
  await screen.findByText(/This isn't here any more/)
  await tap('See all trips and events', 'link')
  expect(address()).toBe('/trips')
})

test('with an old Google script the form says that trips stay on this phone', async () => {
  saveSettings({ tripsAndPaydays: false })
  start('/trips')
  await tap('Add trip or event')
  await screen.findByText('Your Google script needs an update for this. Until then trips stay on this phone.')
})

test('a long list is drawn in parts and added whole', async () => {
  await Promise.all(Array.from({ length: 130 }, (_, i) => buy('2026-12-21', [100 + i])))
  await istanbul()
  start('/trips/Istanbul', { offer: { but: null } })
  await tap("130 purchases from 20 to 25 Dec aren't in it")
  const list = await sheet('Add to Istanbul')
  expect(ticks(list)).toHaveLength(100)
  await userEvent.click(list.getByRole('button', { name: 'Show more (30)' }))
  expect(ticks(list)).toHaveLength(130)
  await userEvent.click(list.getByRole('button', { name: 'Add 130' }))
  await waitFor(async () => expect(await inTrip()).toHaveLength(130))
  await waitFor(async () => expect(await cost()).toContain('21,385'))
})
