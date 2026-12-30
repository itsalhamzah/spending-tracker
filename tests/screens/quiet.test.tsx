import 'fake-indexeddb/auto'
import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { deleteRecord, saveRecord } from '../../src/db/records'
import { recordDebt } from '../../src/money/debts'
import { payRecurring } from '../../src/money/payments'
import { clearEntry } from '../../src/screens/components/entry-draft'
import { loadSettings, saveSettings } from '../../src/settings'
import { syncNow } from '../../src/sync/sync'
import { buy, potsNow } from '../money/money-now'
import { renderAt } from './helpers'

vi.mock('../../src/sync/sync', async (original) => ({
  ...(await original<object>()),
  pushPending: vi.fn(async () => ({ pushed: 0, failed: 0 })),
  syncNow: vi.fn(async () => { throw new Error('No connection') }),
}))

const clock = (moment: string) => vi.setSystemTime(new Date(moment))
beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  act(() => clearEntry())
  vi.mocked(syncNow).mockClear()
  vi.useFakeTimers({ toFake: ['Date'] })
  clock('2026-12-26T21:00:00') // a Saturday
})
afterEach(() => { vi.useRealTimers() })

const salary = () => saveRecord('income', { date: '2026-12-26', amount: 100_000, currency: 'IQD', fx_rate: 1, amount_iqd: 100_000, note: 'Salary' })
const line = () => screen.findByRole('button', { name: /^Nothing added since/ })
const quiet = async () => {
  await screen.findByRole('region', { name: 'Recent' })
  await waitFor(() => expect(screen.queryByRole('button', { name: /^Nothing added since/ })).toBeNull())
}
const box = () => screen.getByLabelText('What did you buy?')
const day = () => screen.getByRole('button', { name: /^Day: / })
const catchUp = async () => {
  await userEvent.click(await line())
  return within(await screen.findByRole('dialog', { name: 'Catch up' }))
}
const add = async () => {
  await userEvent.click(screen.getByRole('button', { name: 'Add' }))
  await screen.findByText('Saved')
  return (await db.receipts.toArray()).map((r) => r.date)
}

test('the line comes on the third day without an entry', async () => {
  await salary()
  for (const [moment, shows] of [['2026-12-28T23:59:00', false], ['2026-12-29T00:01:00', true]] as const) {
    clock(moment)
    const home = renderAt('/')
    if (shows) expect(await line()).toHaveTextContent('Nothing added since Sat 26 Dec')
    else await quiet()
    home.unmount()
  }
})

test('never before the first entry of all, also with a payment planned', async () => {
  await saveRecord('recurring', { name: 'Rent', category: 'Bills', amount: 1000, varies: false, currency: 'IQD', every_months: 1, due_day: 1, next_due: '2027-01-01', pay_from: 'everyday', active: true })
  clock('2027-02-20T09:00:00')
  renderAt('/')
  await screen.findByRole('region', { name: 'Due soon' })
  expect(screen.queryByText(/^Nothing added since/)).toBeNull()
})

test('a tap on a day puts it in the entry box, with the cursor there, and the line goes once something is added', async () => {
  await salary()
  clock('2026-12-30T09:00:00')
  renderAt('/')
  const sheet = await catchUp()
  expect(sheet.getByText('Nothing added since Sat 26 Dec. Tap a day and type what you remember.')).toBeInTheDocument()
  expect(within(sheet.getByRole('group', { name: 'Days' })).getAllByRole('button').map((b) => b.textContent)).toEqual(['Today', 'Yesterday', 'Mon 28 Dec', 'Sun 27 Dec'])
  const monday = sheet.getByRole('button', { name: 'Mon 28 Dec' })
  // An iPhone opens its keyboard only for a focus within the tap itself, so nothing may be waited for.
  act(() => monday.click())
  expect(box()).toHaveFocus()
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(day()).toHaveTextContent('Mon 28 Dec') // before anything is typed
  await userEvent.type(box(), 'taxi 5000')
  expect(day()).toHaveTextContent('Mon 28 Dec')
  expect(await add()).toEqual(['2026-12-28'])
  await quiet()
  expect(screen.queryByRole('button', { name: /^Day: / })).toBeNull() // the next one is for today
})

test('a day chosen first stays when the box is cleared, until another is chosen', async () => {
  await salary()
  clock('2026-12-30T09:00:00')
  renderAt('/')
  await userEvent.click((await catchUp()).getByRole('button', { name: 'Sun 27 Dec' }))
  await userEvent.type(box(), 'taxy')
  expect(day()).toHaveTextContent('Sun 27 Dec')
  await userEvent.clear(box())
  await userEvent.type(box(), 'bread 1000')
  expect(day()).toHaveTextContent('Sun 27 Dec')
  await userEvent.type(box(), ' yesterday') // what is typed later counts
  expect(day()).toHaveTextContent('Yesterday')
  await userEvent.clear(box())
  await userEvent.click(day())
  await userEvent.click(within(await screen.findByRole('dialog', { name: 'Day' })).getByRole('button', { name: 'Today' }))
  expect(screen.queryByRole('button', { name: /^Day: / })).toBeNull()
  await userEvent.type(box(), 'milk 1000')
  expect(await add()).toEqual(['2026-12-30'])
})

test('it works with text in the box, over the day that says, and with Received open', async () => {
  await salary()
  clock('2026-12-30T09:00:00')
  renderAt('/')
  await line()
  await userEvent.type(box(), 'yesterday taxi 5000')
  act(() => box().blur())
  await userEvent.click((await catchUp()).getByRole('button', { name: 'Mon 28 Dec' }))
  expect(box()).toHaveValue('yesterday taxi 5000')
  expect(box()).toHaveFocus()
  expect(day()).toHaveTextContent('Mon 28 Dec')
  await userEvent.clear(box())
  await userEvent.click(screen.getByRole('button', { name: 'Received' }))
  expect(screen.queryByLabelText('What did you buy?')).toBeNull()
  const sunday = (await catchUp()).getByRole('button', { name: 'Sun 27 Dec' })
  act(() => sunday.click())
  expect(box()).toHaveFocus()
  expect(day()).toHaveTextContent('Sun 27 Dec')
})

test('money lent on the chosen day gets that day too', async () => {
  await salary()
  clock('2026-12-30T09:00:00')
  renderAt('/')
  await userEvent.click((await catchUp()).getByRole('button', { name: 'Mon 28 Dec' }))
  await userEvent.type(box(), 'lent Ali 20000')
  expect(await within(await screen.findByRole('group', { name: 'Debt' })).findByLabelText('Also read')).toHaveTextContent('Mon 28 Dec')
  await waitFor(() => expect(screen.getByRole('button', { name: 'Add' })).toBeEnabled()) // the typing has paused
  await userEvent.click(screen.getByRole('button', { name: 'Add' }))
  await waitFor(async () => expect((await db.debts.toArray()).map((d) => d.date)).toEqual(['2026-12-28']))
  await quiet()
})

test('Count your cash instead opens the form for that, and the count is an entry', async () => {
  await salary()
  clock('2026-12-30T09:00:00')
  renderAt('/')
  await userEvent.click((await catchUp()).getByRole('button', { name: 'Count your cash instead' }))
  const form = within(await screen.findByRole('dialog', { name: 'Update everyday money' }))
  expect(screen.queryByRole('dialog', { name: 'Catch up' })).toBeNull()
  await userEvent.clear(form.getByLabelText(/Actual amount/))
  await userEvent.type(form.getByLabelText(/Actual amount/), '80,000')
  await userEvent.click(form.getByRole('button', { name: 'Save' }))
  await quiet()
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(await potsNow()).toEqual({ everyday: 80_000 })
})

test('counting is not offered before any money was entered', async () => {
  await buy(5000, '2026-12-26')
  clock('2026-12-30T09:00:00')
  renderAt('/')
  const sheet = await catchUp()
  expect(sheet.queryByRole('button', { name: 'Count your cash instead' })).toBeNull()
  expect(sheet.getByRole('button', { name: 'Nothing spent' })).toBeInTheDocument()
})

test('Nothing spent quiets the line for the days up to today, and tells the script at once', async () => {
  await salary()
  clock('2026-12-30T09:00:00')
  const home = renderAt('/')
  await userEvent.click((await catchUp()).getByRole('button', { name: 'Nothing spent' }))
  await quiet()
  expect(await screen.findByRole('status')).toHaveTextContent('Noted')
  expect(loadSettings().nothingUntil).toBe('2026-12-30')
  expect(syncNow).toHaveBeenCalledTimes(1)
  expect(await db.receipts.count()).toBe(0)
  home.unmount()
  for (const day of ['2026-12-31', '2027-01-01']) {
    clock(`${day}T09:00:00`)
    const again = renderAt('/')
    await quiet()
    again.unmount()
  }
  clock('2027-01-02T09:00:00')
  renderAt('/')
  expect(await line()).toHaveTextContent('Nothing added since Wed 30 Dec 2026')
  expect(within((await catchUp()).getByRole('group', { name: 'Days' })).getAllByRole('button').map((b) => b.textContent)).toEqual(['Today', 'Yesterday', 'Thu 31 Dec'])
})

test('after a long time only the last seven days are offered, and closing changes nothing', async () => {
  await salary()
  clock('2028-02-10T09:00:00')
  renderAt('/')
  const sheet = await catchUp()
  expect(within(sheet.getByRole('group', { name: 'Days' })).getAllByRole('button')).toHaveLength(7)
  await userEvent.click(sheet.getByRole('button', { name: 'Close' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(await line()).toBeInTheDocument()
  expect(loadSettings().nothingUntil).toBeUndefined()
})

test('every kind of entry makes it go, also one for an older day, and it comes back when that is deleted', async () => {
  await salary()
  const rent = await saveRecord('recurring', { name: 'Rent', category: 'Bills', amount: 1000, varies: false, currency: 'IQD', every_months: 1, due_day: 1, next_due: '2027-01-01', pay_from: 'everyday', active: true })
  const older = '2026-12-10'
  const entries: Array<() => Promise<{ id: string; table: 'receipts' | 'income' | 'moves' | 'debts' }>> = [
    async () => ({ table: 'receipts', id: (await buy(5000, older)).id }),
    async () => ({ table: 'receipts', id: (await payRecurring(rent.id, { amount: 1000, date: older, fxRate: 1 })).id }),
    async () => ({ table: 'income', id: (await saveRecord('income', { date: older, amount: 1, currency: 'IQD', fx_rate: 1, amount_iqd: 1, note: '' })).id }),
    async () => ({ table: 'moves', id: (await saveRecord('moves', { date: older, type: 'update', savings_id: null, amount: 0, currency: 'IQD', fx_rate: 1, amount_iqd: 0, note: '' })).id }),
    async () => ({ table: 'debts', id: (await recordDebt({ date: older, person: 'Ali', type: 'lent', amount: 1000, currency: 'IQD', due: null, paid_from: 'everyday', note: '', usdToIqd: null })).id }),
  ]
  clock('2026-12-30T09:00:00')
  renderAt('/')
  await line()
  for (const make of entries) {
    const { table, id } = await make()
    await quiet()
    if (table === 'receipts') await db.receipts.update(id, { deleted: true })
    else await deleteRecord(table, id)
    await line()
  }
})

test('it stands above the monthly count, after the entry box', async () => {
  await salary()
  clock('2027-01-30T09:00:00')
  renderAt('/')
  const quietLine = await line()
  const count = await screen.findByRole('button', { name: /^Count your cash/ })
  const follows = Node.DOCUMENT_POSITION_FOLLOWING
  expect(quietLine.compareDocumentPosition(count) & follows).toBeTruthy()
  expect(screen.getByRole('region', { name: 'Quick entry' }).compareDocumentPosition(quietLine) & follows).toBeTruthy()
  expect(quietLine).toHaveClass('min-h-11')
})

test('a day said to be right on a phone whose clock was wrong is not believed', async () => {
  await salary()
  saveSettings({ nothingUntil: '2062-01-01' })
  clock('2026-12-30T09:00:00')
  renderAt('/')
  expect(await line()).toHaveTextContent('Nothing added since Sat 26 Dec')
})
