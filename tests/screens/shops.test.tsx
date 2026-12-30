import 'fake-indexeddb/auto'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom'
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { AppRoutes } from '../../src/App'
import { db } from '../../src/db/db'
import { deleteReceipt, saveReceipt } from '../../src/db/repo'
import type { DraftItem, ParsedDraft } from '../../src/domain/types'
import { completeDraft } from '../../src/domain/validate'

vi.mock('../../src/sync/sync', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  pushPending: vi.fn(async () => ({ pushed: 0, failed: 0 })),
}))

const defaults = { today: '2026-11-30', currency: 'IQD', payment_method: 'cash' } as const
type Line = Partial<DraftItem> | number
/** A receipt; a number stands for a line that cost so much. */
function buy(date: string, store: string, lines: Line[], over: Partial<ParsedDraft> = {}, fx_rate = 1) {
  return saveReceipt(completeDraft({
    store, date, currency: 'IQD', payment_method: 'cash', receipt_total: null, warnings: [], ...over,
    items: lines.map((l) => ({ item: 'Bread', original_text: null, quantity: 1, unit: 'pc', unit_price: null, line_total: 0, category: 'Groceries', ...(typeof l === 'number' ? { line_total: l } : l) })),
  }, defaults), { source: 'manual', fx_rate })
}
const pay = (date: string, name: string, amount: number) =>
  buy(date, name, [{ item: name, category: 'Bills', line_total: amount }]).then((r) => db.receipts.update(r.id, { recurring_id: 'rec1' }))

/** The app at an address, with the phone's own Back beside it and the address it is at. */
function start(path: string) {
  function Phone() {
    const navigate = useNavigate()
    const { pathname, search } = useLocation()
    return <><button onClick={() => navigate(-1)}>Phone back</button><output data-testid="address">{pathname + search}</output></>
  }
  return render(<MemoryRouter initialEntries={[path]}><AppRoutes /><Phone /></MemoryRouter>)
}
const address = () => screen.getByTestId('address').textContent
const phoneBack = () => userEvent.click(screen.getByRole('button', { name: 'Phone back' }))
const shops = () => screen.findByRole('list', { name: 'Spending by shop' })
const biggest = () => screen.findByRole('list', { name: 'Biggest purchases' })
const linesOf = (list: HTMLElement) => within(list).getAllByRole('link').map((a) => a.textContent)
const filtered = () => screen.findByLabelText('Filtered total')

beforeAll(async () => { await import('../../src/screens/InsightsScreen') })
beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-30T12:00:00+03:00'))
})
afterEach(() => { vi.useRealTimers() })

/** A year of invented purchases: November adds up to 612,000 and the year to 650,000. */
async function someYear() {
  await buy('2026-11-02', 'Mazi', [3000, 2000])
  await buy('2026-11-09', 'mazi', [4000])
  await buy('2026-11-20', 'Mazi', [{ item: 'Rice', line_total: 11000 }])
  await buy('2026-11-10', 'Zara', [{ item: 'Coat', category: 'Shopping', line_total: 90000 }])
  await buy('2026-11-12', 'Zara', [{ item: 'Coat', category: 'Shopping', line_total: -20000 }])
  await buy('2026-11-13', 'Amazon', [{ item: 'Cable', category: 'Shopping', line_total: 20 }], { currency: 'USD' }, 1400)
  await buy('2026-11-14', 'H&M', [{ item: 'Socks', category: 'Shopping', line_total: -6000 }])
  await buy('2026-11-15', '', [{ item: 'Taxi', category: 'Transport', line_total: 100000 }])
  await pay('2026-11-01', 'Mazi', 400000) // a payment that has a shop's name
  await buy('2026-10-31', 'Mazi', [7000])
  await buy('2026-01-01', 'MAZI', [1000])
  await buy('2026-02-01', '', [30000])
  await buy('2025-12-31', 'Mazi', [500000])
  await deleteReceipt((await buy('2026-11-16', 'Mazi', [777000])).id)
}

test('the month lists its shops with how often and how much, and says what isn\'t in one', async () => {
  await someYear()
  start('/insights')
  const list = await shops()
  expect(linesOf(list)).toEqual(['Zara70,000 IQDonce', 'Amazon28,000 IQDonce', 'Mazi20,000 IQD3 times', 'H&M-6,000 IQDRefund'])
  expect(screen.getByText(/without a shop/)).toHaveTextContent(/^100,000 IQD was added without a shop, and 400,000 IQD went to recurring payments\.$/)
  // 70,000 + 28,000 + 20,000 − 6,000 + 100,000 + 400,000
  expect(screen.getByLabelText('Spent in Nov 2026')).toHaveTextContent('612,000 IQD')
  expect(within(list).queryByRole('button')).toBeNull()
  // The one with more refunded than spent has no bar.
  expect(within(list).getAllByRole('listitem').map((li) => li.querySelectorAll('[style*="width"]').length)).toEqual([1, 1, 1, 0])
  expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent).slice(0, 4)).toEqual(['By category', 'By shop', 'Biggest purchases', 'By day'])
})

test('the year lists them in the same way', async () => {
  await someYear()
  start('/insights?year=2026')
  expect(linesOf(await shops())).toEqual(['Zara70,000 IQDonce', 'Mazi28,000 IQD5 times', 'Amazon28,000 IQDonce', 'H&M-6,000 IQDRefund'])
  expect(screen.getByText(/without a shop/)).toHaveTextContent('130,000 IQD was added without a shop, and 400,000 IQD went to recurring payments.')
  expect(screen.getByLabelText('Spent in 2026')).toHaveTextContent('650,000 IQD')
  expect(linesOf(await biggest())).toEqual(['Taxi15 Nov100,000', 'Coat10 Nov · Zara90,000', 'Bread1 Feb30,000', 'Cable13 Nov · Amazon$20.0028,000 IQD', 'Rice20 Nov · Mazi11,000'])
  await userEvent.click(screen.getByRole('button', { name: 'Previous year' }))
  await waitFor(async () => expect(linesOf(await shops())).toEqual(['Mazi500,000 IQDonce']))
  expect(screen.queryByText(/without a shop/)).toBeNull() // there is nothing to say
  expect(screen.queryByRole('list', { name: 'Biggest purchases' })).toBeNull()
})

test.each([['month', '/insights?month=2026-11', '3 entries · 20,000 IQD spent'], ['year', '/insights?year=2026', '5 entries · 28,000 IQD spent']])(
  'a tap on a shop opens exactly its purchases of that %s in History, with the same total, and Back returns', async (_, path, total) => {
    await someYear()
    await buy('2026-11-21', 'Mazi Mansour', [60000]) // a text search would find this one too
    start(path)
    await userEvent.click(within(await shops()).getByRole('link', { name: /^Mazi ?\d/ }))
    expect(await filtered()).toHaveTextContent(total)
    expect(screen.getAllByRole('link', { name: /^mazi, /i })).toHaveLength(Number(total[0]))
    await phoneBack()
    await shops()
    expect(address()).toBe(path)
  })

test('every shop has the same total in History as in Insights, also with signs in its name', async () => {
  await someYear()
  await buy('2026-11-22', 'مخبز بغداد', [5000])
  await buy('2026-11-23', 'Tom & Co + #1?', [6000])
  for (const path of ['/insights?month=2026-11&shops=all', '/insights?year=2026&shops=all']) {
    const insights = start(path)
    const links = within(await shops()).getAllByRole('link').map((a) => [a.getAttribute('href')!, a.querySelector('.amount')!.textContent!])
    insights.unmount()
    expect(links).toHaveLength(6)
    for (const [href, amount] of links) {
      const history = start(href)
      expect(await filtered()).toHaveTextContent(`· ${amount} spent`)
      history.unmount()
    }
  }
})

test('a category of a year opens in History with the same total', async () => {
  await someYear()
  start('/insights?year=2026')
  const row = within(await screen.findByRole('list', { name: 'Spending by category' })).getByRole('link', { name: /^Groceries/ })
  const total = /[\d,]+/.exec(row.textContent!)![0]
  await userEvent.click(row)
  expect(address()).toBe('/history?category=Groceries&year=2026')
  expect(await filtered()).toHaveTextContent(`${total} IQD`)
})

test('with more than five shops the rest open with a tap, and are still open after Back', async () => {
  for (let n = 1; n <= 7; n++) await buy('2026-11-05', `Shop ${n}`, [n * 1000])
  start('/insights')
  const list = await shops()
  expect(linesOf(list).map((t) => t!.slice(0, 6))).toEqual(['Shop 7', 'Shop 6', 'Shop 5', 'Shop 4', 'Shop 3'])
  const more = within(list).getByRole('button', { name: '2 more shops' })
  expect(more).toHaveAttribute('aria-expanded', 'false')
  await userEvent.click(more)
  expect(linesOf(list)).toHaveLength(7)
  await userEvent.click(within(list).getByRole('link', { name: /^Shop 1/ }))
  expect(await filtered()).toHaveTextContent('1 entry · 1,000 IQD spent')
  await phoneBack()
  expect(linesOf(await shops())).toHaveLength(7)
  await userEvent.click(screen.getByRole('button', { name: 'Show less' }))
  expect(linesOf(await shops())).toHaveLength(5)
  // One left over is a shop, not shops, and another month starts with five.
  await userEvent.click(screen.getByRole('button', { name: '2 more shops' }))
  for (let n = 1; n <= 6; n++) await buy('2026-10-05', `Shop ${n}`, [n * 1000])
  await userEvent.click(screen.getByRole('button', { name: 'Previous month' }))
  expect(await screen.findByRole('button', { name: '1 more shop' })).toBeInTheDocument()
  expect(linesOf(await shops())).toHaveLength(5)
})

test('without a shop anywhere there is no list, and no word about it', async () => {
  await buy('2026-11-05', '', [{ item: 'Taxi', line_total: 5000 }])
  await pay('2026-11-01', 'Rent', 400000)
  start('/insights')
  expect(await screen.findByLabelText('Spent in Nov 2026')).toHaveTextContent('405,000 IQD')
  expect(screen.queryByText('By shop')).toBeNull()
  expect(screen.queryByText(/without a shop/)).toBeNull()
  expect(screen.queryByText('Biggest purchases')).toBeNull()
})

test('an empty month has none of it', async () => {
  await buy('2026-10-05', 'Mazi', [1, 2, 3, 4, 5])
  start('/insights')
  expect(await screen.findByText('Nothing spent in Nov 2026.')).toBeInTheDocument()
  expect(screen.queryByText('By shop')).toBeNull()
  expect(screen.queryByText('Biggest purchases')).toBeNull()
})

test('more money back than spent without a shop is said as what it is', async () => {
  await buy('2026-11-05', 'Mazi', [5000])
  await buy('2026-11-06', '', [-3000])
  start('/insights')
  await shops()
  expect(screen.getByText(/without a shop/)).toHaveTextContent('3,000 IQD came back without a shop.')
})

test('a big purchase says its day, shop and dollars, and opens its receipt; Back returns to that month', async () => {
  await buy('2025-06-03', 'Amazon', [{ item: 'Camera', category: 'Shopping', line_total: 99.5 }, 1], { currency: 'USD' }, 1400)
  await buy('2025-06-29', '', [{ item: 'Taxi', category: 'Transport', line_total: 5000 }, 1000, 2000, 3000])
  start('/insights?month=2025-06')
  const list = await biggest()
  // The year is at the top of the page, so the rows leave it out.
  expect(within(list).getAllByRole('link').map((a) => a.getAttribute('aria-label'))).toEqual([
    'Camera, $99.50, 139,300 IQD, 3 Jun, Amazon', 'Taxi, 5,000 IQD, 29 Jun', 'Bread, 3,000 IQD, 29 Jun', 'Bread, 2,000 IQD, 29 Jun', 'Bread, $1.00, 1,400 IQD, 3 Jun, Amazon',
  ])
  await userEvent.click(within(list).getByRole('link', { name: /^Camera/ }))
  expect(await screen.findByLabelText('Item 1 name')).toHaveValue('Camera')
  await userEvent.click(screen.getByRole('link', { name: 'Back to Insights' }))
  await biggest()
  expect(address()).toBe('/insights?month=2025-06')
  // Deleted there, it is gone here, and four are too few for the list.
  await userEvent.click(screen.getByRole('link', { name: /^Taxi/ }))
  await userEvent.click(await screen.findByRole('button', { name: 'Delete receipt' }))
  await waitFor(() => expect(screen.getByLabelText('Spent in Jun 2025')).toHaveTextContent('140,700 IQD'))
  expect(screen.queryByText('Biggest purchases')).toBeNull()
})

test('the eye hides every amount in both sections and leaves the words', async () => {
  await someYear()
  for (const path of ['/insights?month=2026-11', '/insights?year=2026']) {
    const view = start(path)
    for (const part of [await shops(), await biggest(), screen.getByText(/without a shop/)]) {
      const words = document.createTreeWalker(part, NodeFilter.SHOW_TEXT)
      while (words.nextNode()) {
        const text = words.currentNode as Text
        if (/\d,\d{3}|\$/.test(text.data)) expect(text.parentElement!.closest('.amount'), text.data).not.toBeNull()
        if (/[a-z]{4}/i.test(text.data)) expect(text.parentElement!.closest('.amount'), text.data).toBeNull()
      }
    }
    view.unmount()
  }
})

test('History: the shop and the period can each be cleared, and go together with a category and a search', async () => {
  await someYear()
  await buy('2026-11-25', 'Mazi', [{ item: 'Kebab', category: 'Food', line_total: 9000 }])
  start('/history?shop=mazi&year=2026')
  expect(await filtered()).toHaveTextContent('6 entries · 37,000 IQD spent')
  expect(screen.getByRole('button', { name: 'Clear shop mazi' })).toHaveTextContent('mazi')
  await userEvent.click(screen.getByRole('button', { name: 'Food' }))
  expect(await filtered()).toHaveTextContent('1 entry · 9,000 IQD spent')
  await userEvent.click(screen.getByRole('button', { name: 'All' }))
  await userEvent.type(screen.getByLabelText('Search history'), 'rice')
  expect(await filtered()).toHaveTextContent('1 entry · 11,000 IQD spent')
  await userEvent.click(screen.getByRole('button', { name: 'Clear search' }))
  await userEvent.click(screen.getByRole('button', { name: 'Clear year 2026' }))
  expect(await filtered()).toHaveTextContent('7 entries · 537,000 IQD spent')
  expect(address()).toBe('/history?shop=mazi')
  await userEvent.click(screen.getByRole('button', { name: 'Clear shop mazi' }))
  expect(address()).toBe('/history')
  expect(screen.queryByLabelText('Filtered total')).toBeNull()
})

test('History: a year alone is all of that year, and a month still works as before', async () => {
  await someYear()
  const year = start('/history?year=2025')
  expect(await filtered()).toHaveTextContent('1 entry · 500,000 IQD spent')
  year.unmount()
  start('/history?month=2026-10')
  expect(await filtered()).toHaveTextContent('1 entry · 7,000 IQD spent')
  await userEvent.click(screen.getByRole('button', { name: 'Clear month Oct 2026' }))
  expect(address()).toBe('/history')
})

test('History: a shop called like a category is only the shop, and one that has nothing can be cleared', async () => {
  await buy('2026-11-05', 'Food', [2000])
  await buy('2026-11-06', 'Mazi', [{ category: 'Food', line_total: 3000 }])
  const food = start('/history?shop=Food&month=2026-11')
  expect(await filtered()).toHaveTextContent('1 entry · 2,000 IQD spent')
  expect(screen.getByRole('button', { name: 'Food' })).toHaveAttribute('aria-pressed', 'false')
  food.unmount()
  start('/history?shop=Zara&month=2026-11')
  expect(await screen.findByText('Nothing matches.')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
  expect(screen.getAllByRole('listitem')).toHaveLength(2)
})
