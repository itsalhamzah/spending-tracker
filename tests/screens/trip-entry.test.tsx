import 'fake-indexeddb/auto'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { saveRecord } from '../../src/db/records'
import { saveReceipt } from '../../src/db/repo'
import { payRecurring } from '../../src/money/payments'
import { clearEntry } from '../../src/screens/components/entry-draft'
import { addTrip } from '../../src/trips/save'
import { renderAt, sampleDraft } from './helpers'

vi.mock('../../src/sync/sync', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  pushPending: vi.fn(async () => ({ pushed: 0, failed: 0 })),
}))

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  act(() => clearEntry())
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-30T12:00:00')) // a Wednesday
})
afterEach(() => { vi.useRealTimers() })

const istanbul = () => addTrip({ name: 'Istanbul', start: '2026-12-28', end: '2027-01-02', auto: true })
const wedding = (start = '2026-11-01', end: string | null = null) => addTrip({ name: 'Wedding', start, end, auto: false })
const buy = async (date: string, trip?: string) => (await saveReceipt(sampleDraft({ date }), { source: 'manual', fx_rate: 1, trip })).id

const box = () => screen.findByLabelText('What did you buy?')
const type = async (text: string) => userEvent.type(await box(), text)
const chips = () => within(screen.getByRole('group', { name: 'Trips and events' })).getAllByRole('button').map((b) => `${b.textContent}${b.getAttribute('aria-pressed') === 'true' ? ' *' : ''}`)
const tap = async (name: string) => userEvent.click(await screen.findByRole('button', { name: `In ${name}` }))
const day = async (name: string) => {
  await userEvent.click(screen.getByRole('button', { name: /^Day: / }))
  await userEvent.click(within(await screen.findByRole('dialog', { name: 'Day' })).getByRole('button', { name }))
}
/** Taps Add, and gives the trip of what was saved. */
const add = async () => {
  const before = await db.receipts.toCollection().primaryKeys()
  await userEvent.click(screen.getByRole('button', { name: 'Add' }))
  await waitFor(async () => expect(await db.receipts.count()).toBe(before.length + 1))
  return (await db.receipts.toArray()).find((r) => !before.includes(r.id))!.trip ?? ''
}
const tripsNow = async () => (await db.receipts.toArray()).map((r) => r.trip ?? '')
const field = () => screen.findByLabelText('Trip or event')
const saveReview = async () => { await userEvent.click(screen.getByRole('button', { name: 'Save' })); await screen.findByText('Saved') }

test('with no trip on that day the entry box shows nothing about trips', async () => {
  await addTrip({ name: 'Basra', start: '2026-12-20', end: '2026-12-29', auto: true })
  await wedding('2026-11-01', '2026-12-29')
  renderAt('/')
  await type('taxi 5000')
  await screen.findByRole('button', { name: 'Add' })
  await act(async () => { await new Promise((r) => setTimeout(r, 50)) })
  expect(screen.queryByRole('group', { name: 'Trips and events' })).toBeNull()
  expect(await add()).toBe('')
})

test('during a trip a purchase goes in by itself and the box says so, but only when something is typed', async () => {
  await istanbul()
  renderAt('/')
  await box()
  expect(screen.queryByRole('group', { name: 'Trips and events' })).toBeNull()
  await type('taxi 5000')
  await screen.findByRole('button', { name: 'In Istanbul', pressed: true })
  expect(chips()).toEqual(['In Istanbul *'])
  expect(await add()).toBe('Istanbul')
})

test('a tap takes this one out, and the next one is in again', async () => {
  await istanbul()
  renderAt('/')
  await type('taxi 5000')
  await tap('Istanbul')
  expect(chips()).toEqual(['Istanbul'])
  expect(await add()).toBe('')
  await type('bread 500')
  await screen.findByRole('button', { name: 'In Istanbul', pressed: true })
  expect(await add()).toBe('Istanbul')
})

test('an event waits for a tap', async () => {
  await wedding()
  renderAt('/')
  await type('flowers 25000')
  await screen.findByRole('button', { name: 'In Wedding', pressed: false })
  await tap('Wedding')
  expect(chips()).toEqual(['In Wedding *'])
  expect(await add()).toBe('Wedding')
  await type('taxi 5000')
  await screen.findByRole('button', { name: 'In Wedding', pressed: false })
  expect(await add()).toBe('')
})

test('two on the same day: it is in one of them, and a wrong tap can be taken back', async () => {
  await istanbul()
  await wedding()
  renderAt('/')
  await type('flowers 25000')
  await screen.findByRole('button', { name: 'In Istanbul', pressed: true })
  expect(chips()).toEqual(['In Istanbul *', 'Wedding'])
  await tap('Wedding')
  expect(chips()).toEqual(['Istanbul', 'In Wedding *'])
  await tap('Wedding')
  expect(chips()).toEqual(['In Istanbul *', 'Wedding'])
  await tap('Wedding')
  expect(await add()).toBe('Wedding')
})

test('the day of the purchase decides, not today: typed for yesterday, from the text or the button', async () => {
  await addTrip({ name: 'Basra', start: '2026-12-28', end: '2026-12-29', auto: true })
  renderAt('/')
  await type('taxi 5000 yesterday')
  await screen.findByRole('button', { name: 'In Basra', pressed: true })
  expect(await add()).toBe('Basra')
  await type('taxi 5000')
  expect(screen.queryByRole('button', { name: /^In / })).toBeNull()
  await day('Yesterday')
  expect(chips()).toEqual(['In Basra *'])
  expect(await add()).toBe('Basra')
})

test('Undo takes the purchase out and puts the text back with what was said about the trip', async () => {
  await istanbul()
  renderAt('/')
  await type('taxi 5000')
  await tap('Istanbul')
  expect(await add()).toBe('')
  await userEvent.click(await screen.findByRole('button', { name: 'Undo' }))
  await screen.findByRole('button', { name: 'In Istanbul', pressed: false })
  expect(await box()).toHaveValue('taxi 5000')
})

test('a regular payment that is paid during a trip stays out, and goes in by hand', async () => {
  await istanbul()
  const rent = await saveRecord('recurring', { name: 'Rent', category: 'Bills', amount: 400000, varies: false, currency: 'IQD', every_months: 1, due_day: 30, next_due: '2026-12-30', pay_from: 'everyday', active: true, note: '' })
  const receipt = await payRecurring(rent.id, { amount: 400000, date: '2026-12-30', fxRate: 1 })
  expect(await tripsNow()).toEqual([''])
  renderAt(`/review?receipt=${receipt.id}`)
  expect(await field()).toHaveValue('')
  fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-12-29' } })
  expect(await field()).toHaveValue('')
  await userEvent.selectOptions(await field(), 'Istanbul')
  await saveReview()
  expect(await tripsNow()).toEqual(['Istanbul'])
})

test('Review has no such choice while there are no trips', async () => {
  const id = await buy('2026-12-30')
  renderAt(`/review?receipt=${id}`)
  await screen.findByLabelText('Date')
  expect(screen.queryByLabelText('Trip or event')).toBeNull()
})

test('Review offers the ones near the day first, with their days', async () => {
  await addTrip({ name: 'Long ago', start: '2020-01-01', end: '2020-01-05', auto: true })
  await istanbul()
  await addTrip({ name: 'إسطنبول', start: '2026-12-20', end: '2026-12-22', auto: true })
  const id = await buy('2026-12-21')
  renderAt(`/review?receipt=${id}`)
  const options = within(await field()).getAllByRole('option').map((o) => o.textContent)
  expect(options).toEqual(['None', '\u2068إسطنبول\u2069 · 20 to 22 Dec', '\u2068Istanbul\u2069 · 28 Dec 2026 to 2 Jan 2027', '\u2068Long ago\u2069 · 1 to 5 Jan 2020'])
})

test('a new purchase in Review follows its day, until he chooses', async () => {
  await istanbul()
  await wedding()
  renderAt('/review')
  expect(await field()).toHaveValue('Istanbul')
  const date = screen.getByLabelText('Date')
  fireEvent.change(date, { target: { value: '2026-12-27' } })
  expect(await field()).toHaveValue('')
  fireEvent.change(date, { target: { value: '2026-12-28' } })
  expect(await field()).toHaveValue('Istanbul')
  await userEvent.selectOptions(await field(), 'Wedding')
  fireEvent.change(date, { target: { value: '2026-12-27' } })
  expect(await field()).toHaveValue('Wedding')
})

test('from the box to Review the choice goes along, and Discard brings it back', async () => {
  await istanbul()
  renderAt('/')
  await type('taxi 5000')
  await tap('Istanbul')
  await userEvent.click(screen.getByRole('button', { name: 'Edit before saving' }))
  expect(await field()).toHaveValue('')
  await userEvent.click(screen.getByRole('button', { name: 'Discard' }))
  expect(await screen.findByRole('button', { name: 'In Istanbul' })).toHaveAttribute('aria-pressed', 'false')
  await tap('Istanbul')
  await userEvent.click(screen.getByRole('button', { name: 'Edit before saving' }))
  expect(await field()).toHaveValue('Istanbul')
  await saveReview()
  expect(await tripsNow()).toEqual(['Istanbul'])
})

test('an edited purchase keeps its trip; when only the day changes, what the day decided follows it', async () => {
  await istanbul()
  await wedding()
  const cases: Array<[string, string, string, string]> = [
    ['2026-12-29', 'Istanbul', '2026-12-27', ''], // was in by its day
    ['2026-12-27', '', '2026-12-28', 'Istanbul'], // was in none by its day
    ['2026-12-29', '', '2027-01-02', ''], // was taken out by hand
    ['2026-12-29', 'Wedding', '2026-12-30', 'Wedding'], // chosen by hand
    ['2026-10-20', 'Istanbul', '2026-10-21', 'Istanbul'], // a flight, two months before
    ['2026-12-29', 'Gone', '2026-12-27', 'Gone'], // not in the list, after an edit in the Sheet
  ]
  for (const [was, trip, to, then] of cases) {
    const id = await buy(was, trip)
    const { unmount } = renderAt(`/review?receipt=${id}`)
    expect(await field()).toHaveValue(trip)
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: to } })
    expect(await field()).toHaveValue(then)
    await saveReview()
    expect([was, (await db.receipts.get(id))!.date, (await db.receipts.get(id))!.trip ?? '']).toEqual([was, to, then])
    unmount()
  }
})

test('an edit of something else leaves the trip alone, also one that was left out of its days', async () => {
  await istanbul()
  for (const trip of ['', 'Istanbul', 'Gone']) {
    const id = await buy('2026-12-29', trip)
    const { unmount } = renderAt(`/review?receipt=${id}`)
    fireEvent.change(await screen.findByLabelText('Store'), { target: { value: 'Mazi' } })
    await saveReview()
    expect(await db.receipts.get(id)).toMatchObject({ store: 'Mazi', ...(trip && { trip }) })
    expect((await db.receipts.get(id))!.trip ?? '').toBe(trip)
    unmount()
  }
})

test('None takes it out', async () => {
  await istanbul()
  const id = await buy('2026-12-29', 'Istanbul')
  renderAt(`/review?receipt=${id}`)
  await userEvent.selectOptions(await field(), 'None')
  await saveReview()
  expect(await db.receipts.get(id)).not.toHaveProperty('trip')
})

test('Buy again goes by today, not by the trip it was in then', async () => {
  await addTrip({ name: 'Basra', start: '2026-10-01', end: '2026-10-05', auto: true })
  await istanbul()
  const id = await buy('2026-10-02', 'Basra')
  renderAt(`/review?receipt=${id}`)
  await userEvent.click(await screen.findByRole('button', { name: 'Buy again' }))
  await screen.findByRole('button', { name: 'In Istanbul', pressed: true })
  expect(chips()).toEqual(['In Istanbul *'])
})
