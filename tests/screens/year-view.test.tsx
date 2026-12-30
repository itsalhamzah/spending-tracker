import 'fake-indexeddb/auto'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { changeCategory } from '../../src/categories/save'
import { db } from '../../src/db/db'
import { saveRecord } from '../../src/db/records'
import type { Category, Move } from '../../src/domain/types'
import { loadSettings, saveSettings } from '../../src/settings'
import { item } from '../insights/fixtures'
import { renderAt } from './helpers'

const bought = (date: string, amount_iqd: number, category: Category = 'Food') => db.items.put(item({ date, amount_iqd, category }))
const iqd = (amount: number) => ({ amount, currency: 'IQD', fx_rate: 1, amount_iqd: amount, note: '' }) as const
const got = (date: string, amount: number) => saveRecord('income', { date, ...iqd(amount) })
/** A balance update, written down on its day: the first one says what he had, and those after it are corrections. */
const counted = async (date: string, amount: number) => {
  const { id } = await saveRecord('moves', { date, type: 'update' as Move['type'], savings_id: null, ...iqd(amount) })
  await db.moves.update(id, { created_at: `${date}T09:00:00.000Z` })
}
const cells = (table: string) => screen.findByRole('table', { name: table }).then((t) => within(t).getAllByRole<HTMLTableRowElement>('row').map((r) => [...r.cells].map((c) => c.textContent)))

beforeAll(async () => { await import('../../src/screens/InsightsScreen') })
beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-03-10T12:00:00+03:00'))
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

test('the switch opens the year, and the next visit starts with it', async () => {
  await bought('2026-02-01', 3000)
  const first = renderAt('/insights')
  expect(await screen.findByRole('radio', { name: 'Month' })).toBeChecked()
  await userEvent.click(screen.getByRole('radio', { name: 'Year' }))
  expect(await screen.findByLabelText('Spent in 2026')).toHaveTextContent('3,000 IQD')
  expect(screen.getByRole('radio', { name: 'Year' })).toHaveFocus() // it didn't start over
  expect(loadSettings().insightsBy).toBe('year')
  first.unmount()
  const again = renderAt('/insights')
  expect(await screen.findByLabelText('Spent in 2026')).toBeInTheDocument()
  again.unmount()
  // An address with a month is that month, whatever was chosen last: Back and a tapped bar rely on it.
  renderAt('/insights?month=2026-02')
  expect(await screen.findByLabelText('Spent in Feb 2026')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Next month' }))
  expect(await screen.findByText('Nothing spent in Mar 2026.')).toBeInTheDocument()
})

test('switching stays in the year that is on screen', async () => {
  await bought('2025-06-01', 3000)
  renderAt('/insights?month=2025-06')
  await userEvent.click(await screen.findByRole('radio', { name: 'Year' }))
  expect(await screen.findByLabelText('Spent in 2025')).toHaveTextContent('3,000 IQD')
  await userEvent.click(screen.getByRole('radio', { name: 'Month' }))
  expect(await screen.findByText('Dec 2025')).toBeInTheDocument()
})

test('the current year stands against the same days of last year, which it says, and a past one against all of it', async () => {
  await bought('2024-12-05', 10)
  await bought('2025-01-05', 1000)
  await bought('2025-03-10', 400, 'Health')
  await bought('2025-03-11', 7000)
  await bought('2026-01-05', 2000)
  await bought('2026-03-01', 300, 'Bills')
  await bought('2026-03-02', -50, 'Shopping')
  renderAt('/insights?year=2026')
  expect(await screen.findByLabelText('Spent in 2026')).toHaveTextContent('2,250 IQD')
  expect(screen.getByText('Spent so far, with payments')).toBeInTheDocument()
  expect(screen.getByText(/^more than /)).toHaveTextContent('850 IQD more than 1 Jan – 10 Mar 2025')
  expect(screen.getByText(/^Mar counts/)).toHaveTextContent('Mar counts days 1–10 in both years.')
  expect(await cells('Spending by month')).toEqual([['Month', '2025', '2026'], ['Jan', '1,000 IQD', '2,000 IQD'], ['Feb', '0 IQD', '0 IQD'], ['Mar', '400 IQD', '250 IQD']])
  const list = screen.getByRole('list', { name: 'Spending by category' })
  expect(within(list).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
    'Food2,000 IQD87%▲1,0001,000 IQD more than 1 Jan – 10 Mar 2025', 'Bills300 IQD13%new', 'Health0 IQD▼400400 IQD less than 1 Jan – 10 Mar 2025', 'Shopping-50 IQDnew',
  ])
  await userEvent.click(screen.getByRole('button', { name: 'Previous year' }))
  expect(await screen.findByLabelText('Spent in 2025')).toHaveTextContent('8,400 IQD')
  await userEvent.click(screen.getByRole('button', { name: 'Previous year' }))
  expect(await screen.findByLabelText('Spent in 2024')).toBeInTheDocument()
  expect(screen.getByText('Spent since 5 Dec, with payments')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Previous year' })).toBeDisabled()
})

test('a last year that isn\'t here from its start is not compared with', async () => {
  await bought('2025-02-20', 1000)
  await bought('2026-01-05', 2000)
  renderAt('/insights?year=2026')
  expect(await screen.findByText("2025 starts on 20 Feb here, so it isn't compared.")).toBeInTheDocument()
  expect((await cells('Spending by month'))[1]).toEqual(['Jan', '–not known', '2,000 IQD'])
  expect(screen.getByRole('list', { name: 'Spending by category' })).toHaveTextContent('Food2,000 IQD100%')
  expect(screen.queryByText(/^Against/)).toBeNull()
})

test('in, out, unexplained and what was kept', async () => {
  await counted('2026-01-01', 90000)
  await got('2026-01-02', 10000)
  await bought('2026-01-05', 4000)
  await counted('2026-03-01', -1000)
  renderAt('/insights?year=2026')
  const list = await screen.findByLabelText('Money in and out')
  expect(list).toHaveTextContent('In10,000 IQDOut4,000 IQDUnexplainedGone, but not written down-1,000 IQDKept50% of what came in5,000 IQD')
  expect(screen.getByText(/counts as not kept/)).toBeInTheDocument()
})

test('without money in there is no nonsense about what was kept', async () => {
  await bought('2026-01-05', 4000)
  const none = renderAt('/insights?year=2026')
  expect(await screen.findByText("No money in was recorded in 2026 yet, so what you kept isn't known.")).toBeInTheDocument()
  expect(screen.queryByText('Kept')).toBeNull()
  none.unmount()
  await bought('2026-02-05', 700)
  await got('2026-02-01', 500)
  renderAt('/insights?year=2026')
  expect(await screen.findByLabelText('Money in and out')).toHaveTextContent('In500 IQDOut700 IQDKeptMore went than came in-200 IQD')
  expect(screen.getByText('Counted from Feb, the first month with money in.')).toBeInTheDocument()
  expect(screen.queryByText(/% of what came in/)).toBeNull()
})

test('the total money at the end of each month, with what isn\'t known said', async () => {
  saveSettings({ usdToIqd: 1500 })
  await bought('2025-12-05', 4000)
  await counted('2026-01-20', 50000)
  const place = await saveRecord('savings', { name: 'Dollars', currency: 'USD', goal: null, archived: false })
  await saveRecord('moves', { date: '2026-02-01', type: 'update', savings_id: place.id, amount: 10, currency: 'USD', fx_rate: 1310, amount_iqd: 13100, note: '' })
  renderAt('/insights?year=2026')
  expect(await cells('Total money by month')).toEqual([['End of', 'Total'], ['Jan 2026', '50,000 IQD'], ['Feb 2026', '65,000 IQD'], ['Mar 2026, so far', '65,000 IQD']])
  expect(screen.getByText(/^Everyday money and savings/)).toHaveTextContent(
    "Everyday money and savings together. Not known before Jan. A balance you entered or corrected counts from that day. Dollars count at today's rate, 1,500 IQD, in every month.")
  expect(screen.getByText(/^now, /)).toHaveTextContent('65,000 IQD now, 15,000 IQD more than at the end of Jan')
  await userEvent.click(screen.getByRole('button', { name: 'Previous year' }))
  expect(await screen.findByText("Not known for 2025: what you had wasn't entered yet.")).toBeInTheDocument()
})

test('a list of every year comes with the third one, and opens it', async () => {
  await bought('2025-01-05', 1000)
  await bought('2026-01-05', 2000)
  await got('2026-01-01', 8000)
  const two = renderAt('/insights?year=2026')
  await screen.findByLabelText('Spent in 2026')
  await new Promise((r) => setTimeout(r, 100))
  expect(screen.queryByRole('list', { name: 'Every year' })).toBeNull()
  two.unmount()
  await bought('2024-06-05', 500)
  renderAt('/insights?year=2026')
  const list = await screen.findByRole('list', { name: 'Every year' })
  expect(within(list).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
    '2026so farSpent 2,000 IQDKept 6,000 IQD75%', '2025Spent 1,000 IQDKept –not known', '2024Spent 500 IQDfrom JunKept –not known',
  ])
  await userEvent.click(within(list).getAllByRole('link')[2])
  expect(await screen.findByLabelText('Spent in 2024')).toHaveTextContent('500 IQD')
})

test('a tap on a month opens it, from the chart and from the table', async () => {
  await bought('2026-02-05', 1000)
  // A chart 348 wide has its months from 44 to 344: 25 for each.
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 348, height: 176, right: 348, bottom: 176, x: 0, y: 0, toJSON: () => ({}) })
  renderAt('/insights?year=2026')
  await screen.findByLabelText('Spent in 2026')
  const chart = document.querySelector('.recharts-responsive-container')!
  fireEvent.click(chart, { clientX: 44 + 25 * 6.5 }) // July is still to come
  expect(screen.getByLabelText('Spent in 2026')).toBeInTheDocument()
  fireEvent.click(chart, { clientX: 44 + 25 * 1.5 })
  expect(await screen.findByLabelText('Spent in Feb 2026')).toHaveTextContent('1,000 IQD')
})

test('the table opens a month too', async () => {
  await bought('2026-02-05', 1000)
  renderAt('/insights?year=2026')
  await userEvent.click(await screen.findByRole('link', { name: 'Feb', hidden: true }))
  expect(await screen.findByLabelText('Spent in Feb 2026')).toBeInTheDocument()
})

test('every amount can be hidden by the eye, and a category the app doesn\'t know is shown', async () => {
  for (const year of [2024, 2025, 2026]) await bought(`${year}-01-05`, 12345 + year, 'Restaurant' as Category)
  await got('2024-01-01', 987654)
  await counted('2026-02-01', -4321)
  renderAt('/insights?year=2026')
  await screen.findByRole('list', { name: 'Every year' })
  expect(screen.getByRole('list', { name: 'Spending by category' })).toHaveTextContent('Restaurant')
  const words = document.createTreeWalker(document.querySelector('section')!, NodeFilter.SHOW_TEXT)
  while (words.nextNode()) {
    const text = words.currentNode as Text
    if (/\d,\d{3}/.test(text.data)) expect(text.parentElement!.closest('.amount, svg'), text.data).not.toBeNull()
  }
})

test('with nothing entered it says what will be here', async () => {
  renderAt('/insights?year=2026')
  expect(await screen.findByText(/^What you add on Home is summed up here/)).toBeInTheDocument()
  await waitFor(() => expect(screen.queryByText('2026')).toBeNull())
})

test('a category goes by the name it has now', async () => {
  await bought('2026-02-01', 3000)
  await changeCategory('Food', { name: 'Eating out' })
  renderAt('/insights?year=2026')
  const list = await screen.findByRole('list', { name: 'Spending by category' })
  expect(await within(list).findByText('Eating out')).toBeInTheDocument()
})
