import 'fake-indexeddb/auto'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { saveRecord } from '../../src/db/records'
import { saveReceipt } from '../../src/db/repo'
import { completeDraft } from '../../src/domain/validate'
import { payRecurring, skipRecurring } from '../../src/money/payments'
import { loadSettings, saveSettings } from '../../src/settings'
import { pushPending } from '../../src/sync/sync'
import { renderAt, sampleDraft } from './helpers'

vi.mock('../../src/sync/sync', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  pushPending: vi.fn(async () => ({ pushed: 0, failed: 0 })),
}))

vi.mock('../../src/money/payments', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/money/payments')>()
  return { ...actual, payRecurring: vi.fn(actual.payRecurring), skipRecurring: vi.fn(actual.skipRecurring) }
})

const online = (value: boolean) => Object.defineProperty(navigator, 'onLine', { value, configurable: true })

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  vi.mocked(pushPending).mockClear()
  vi.mocked(skipRecurring).mockClear()
  online(true)
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-01T12:00:00+03:00'))
})
afterEach(() => {
  vi.useRealTimers()
})

const move = (type: 'update' | 'to_savings', savings_id: string | null, amount: number) =>
  saveRecord('moves', { date: '2026-11-01', type, savings_id, amount, currency: 'IQD', fx_rate: 1, amount_iqd: amount, note: '' })

/** Everyday 420,000; set aside 25,000; savings 2,440,000. */
async function seed(internet: { varies?: boolean; currency?: 'IQD' | 'USD'; amount?: number } = {}) {
  await saveRecord('income', { date: '2026-11-01', amount: 500_000, currency: 'IQD', fx_rate: 1, amount_iqd: 500_000, note: '' })
  await saveReceipt(completeDraft(sampleDraft({ items: [
    { item: 'Food', original_text: null, quantity: 1, unit: 'pc', unit_price: 80_000, line_total: 80_000, category: 'Food' },
  ], receipt_total: null }), { today: '2026-11-30', currency: 'IQD', payment_method: 'cash' }), { source: 'manual', fx_rate: 1 })
  const place = await saveRecord('savings', { name: 'Bank', currency: 'IQD', goal: null, archived: false })
  await move('update', place.id, 2_440_000)
  return saveRecord('recurring', {
    name: 'Internet', category: 'Bills', amount: internet.amount ?? 25_000, varies: internet.varies ?? false, currency: internet.currency ?? 'IQD',
    every_months: 1, due_day: 3, next_due: '2026-12-03', pay_from: 'everyday', active: true,
  })
}
const dueSoon = async () => within(await screen.findByRole('region', { name: 'Due soon' }))
const row = async (name: string) => within((await (await dueSoon()).findByText(name)).closest('li')!)
const dueSoonGone = () => waitFor(() => expect(screen.queryByRole('region', { name: 'Due soon' })).toBeNull())

test('Home shows Safe to spend and what is due soon', async () => {
  await seed()
  renderAt('/')
  expect(await screen.findByLabelText('Safe to spend amount')).toHaveTextContent('395,000 IQD')
  expect(screen.getByLabelText('Everyday and set aside')).toHaveTextContent('Everyday420,000 IQDSet aside25,000 IQD')
  expect(screen.queryByText('Savings')).toBeNull()
  expect((await row('Internet')).getByText('25,000')).toHaveClass('amount')
  expect((await row('Internet')).getByText('in 2 days')).toBeInTheDocument()
})

test('below zero, it says how short in red, without a minus', async () => {
  await seed({ amount: 600_000 })
  renderAt('/')
  const amount = await screen.findByLabelText('Safe to spend amount')
  expect(amount.textContent).toBe('180,000 IQD')
  expect(amount).toHaveClass('text-bad')
  expect(screen.getByText('Short by')).toBeInTheDocument()
  expect(screen.queryByText('Safe to spend')).toBeNull()
})

test('the entry box comes before Due soon, so it never needs scrolling', async () => {
  await seed()
  renderAt('/')
  const due = (await row('Internet')).getByRole('button', { name: 'Paid' })
  const entry = screen.getByRole('region', { name: 'Quick entry' })
  expect(entry.compareDocumentPosition(due) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})

test('Paid records the payment and the row moves to next month', async () => {
  const internet = await seed()
  renderAt('/')
  await userEvent.click((await row('Internet')).getByRole('button', { name: 'Paid' }))
  await dueSoonGone()
  const receipts = await db.receipts.toArray()
  expect(receipts.find((r) => r.recurring_id === internet.id)).toMatchObject({ items_total: 25_000, date: '2026-12-01' })
  expect((await db.recurring.get(internet.id))!.next_due).toBe('2027-01-03')
  expect(pushPending).toHaveBeenCalled()
  expect(await screen.findByRole('status')).toHaveTextContent('Internet paid · 25,000 IQD')
})

test('a varying bill asks for the amount', async () => {
  const internet = await seed({ varies: true })
  renderAt('/')
  await userEvent.click((await row('Internet')).getByRole('button', { name: 'Paid' }))
  const dialog = await screen.findByRole('dialog', { name: 'Pay Internet' })
  const amount = within(dialog).getByLabelText(/Amount/)
  expect(amount).toHaveValue('25,000')
  await userEvent.clear(amount)
  expect(within(dialog).getByRole('button', { name: 'Pay' })).toBeDisabled()
  await userEvent.type(amount, '31,500')
  await userEvent.click(within(dialog).getByRole('button', { name: 'Pay' }))
  await waitFor(async () => expect((await db.receipts.toArray()).find((r) => r.recurring_id === internet.id)?.items_total).toBe(31_500))
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('a USD payment needs the exchange rate', async () => {
  await seed({ varies: true, currency: 'USD', amount: 20 })
  renderAt('/')
  await userEvent.click((await row('Internet')).getByRole('button', { name: 'Paid' }))
  const dialog = await screen.findByRole('dialog')
  expect(within(dialog).getByText('Set the USD → IQD rate in Settings first')).toBeInTheDocument()
  expect(within(dialog).getByRole('button', { name: 'Pay' })).toBeDisabled()
  saveSettings({ usdToIqd: 1300 })
  await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Pay' })).toBeEnabled())
})

test('Skip moves the due date on without recording anything', async () => {
  const internet = await seed()
  renderAt('/')
  await userEvent.click(await screen.findByRole('button', { name: 'Skip Internet' }))
  await dueSoonGone()
  expect(await screen.findByRole('status')).toHaveTextContent('Internet skipped · next due 3 Jan 2027')
  expect((await db.recurring.get(internet.id))!.next_due).toBe('2027-01-03')
  expect((await db.receipts.toArray()).some((r) => r.recurring_id === internet.id)).toBe(false)
})

test('updating everyday money records the difference', async () => {
  await seed()
  renderAt('/')
  await userEvent.click(await screen.findByRole('button', { name: /Everyday 420,000 IQD/ }))
  const dialog = await screen.findByRole('dialog', { name: 'Update everyday money' })
  const field = within(dialog).getByLabelText(/Actual amount/)
  await userEvent.clear(field)
  await userEvent.type(field, '500,000')
  await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
  await waitFor(async () => expect((await db.moves.toArray()).find((m) => m.note === 'Balance update')).toMatchObject({
    type: 'update', savings_id: null, amount: 80_000, amount_iqd: 80_000, currency: 'IQD', fx_rate: 1, date: '2026-12-01',
  }))
  await waitFor(() => expect(screen.getByLabelText('Safe to spend amount')).toHaveTextContent('475,000 IQD'))
  expect(pushPending).toHaveBeenCalled()
})

test('Home shows how many entries wait to sync', async () => {
  await saveReceipt(completeDraft(sampleDraft(), { today: '2026-11-30', currency: 'IQD', payment_method: 'cash' }), { source: 'manual', fx_rate: 1 })
  renderAt('/')
  expect(await screen.findByText('1 waiting to sync')).toBeInTheDocument()
})

test('the waiting count includes money in, savings, moves and payments, deletions too', async () => {
  await saveRecord('income', { date: '2026-11-01', amount: 5, currency: 'IQD', fx_rate: 1, amount_iqd: 5, note: '' })
  await saveRecord('savings', { name: 'Gold', currency: 'IQD', goal: null, archived: false })
  await move('update', null, 10)
  await saveRecord('recurring', { name: 'Rent', category: 'Other', amount: 1, varies: false, currency: 'IQD', every_months: 1, due_day: 1, next_due: '2027-01-01', pay_from: 'everyday', active: true })
  const gone = await saveRecord('recurring', { name: 'Old', category: 'Other', amount: 1, varies: false, currency: 'IQD', every_months: 1, due_day: 1, next_due: '2027-01-01', pay_from: 'everyday', active: true })
  await db.recurring.update(gone.id, { deleted: true })
  renderAt('/')
  expect(await screen.findByText('5 waiting to sync')).toBeInTheDocument()
})

test('an Offline badge shows when there is no connection', async () => {
  online(false)
  renderAt('/')
  expect(await screen.findByText('Offline')).toBeInTheDocument()
})

test('the old Add address opens Home', async () => {
  renderAt('/add')
  expect(await screen.findByRole('heading', { name: 'Home' })).toBeInTheDocument()
})

test('Settings opens from the gear', async () => {
  renderAt('/')
  expect(await screen.findByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/settings')
})

test('a double tap on Paid records one payment and moves one period', async () => {
  const internet = await seed()
  renderAt('/')
  await userEvent.dblClick((await row('Internet')).getByRole('button', { name: 'Paid' }))
  await dueSoonGone()
  expect((await db.receipts.toArray()).filter((r) => r.recurring_id === internet.id)).toHaveLength(1)
  expect((await db.recurring.get(internet.id))!.next_due).toBe('2027-01-03')
})

test('a double tap on Skip moves one period', async () => {
  const internet = await seed()
  renderAt('/')
  await userEvent.dblClick(await screen.findByRole('button', { name: 'Skip Internet' }))
  await dueSoonGone()
  expect((await db.recurring.get(internet.id))!.next_due).toBe('2027-01-03')
})

test('a failed payment shows the error instead of failing silently', async () => {
  await seed()
  vi.mocked(payRecurring).mockRejectedValueOnce(new Error('Payment not found'))
  renderAt('/')
  await userEvent.click((await row('Internet')).getByRole('button', { name: 'Paid' }))
  expect(await screen.findByText('Payment not found', { selector: '[role=status]' })).toBeInTheDocument()
})

test('a failed skip shows the error instead of failing silently', async () => {
  await seed()
  vi.mocked(skipRecurring).mockRejectedValueOnce(new Error('Payment not found'))
  renderAt('/')
  await userEvent.click(await screen.findByRole('button', { name: 'Skip Internet' }))
  expect(await screen.findByText('Payment not found', { selector: '[role=status]' })).toBeInTheDocument()
})

test('Undo after Skip puts the due date back', async () => {
  const internet = await seed()
  renderAt('/')
  await userEvent.click(await screen.findByRole('button', { name: 'Skip Internet' }))
  await dueSoonGone()
  await userEvent.click(await screen.findByRole('button', { name: 'Undo' }))
  expect(await row('Internet')).toBeTruthy()
  expect(await db.recurring.get(internet.id)).toMatchObject({ next_due: '2026-12-03', active: true, sync_status: 'pending' })
})

test('Undo after Paid removes the payment and puts it back as it was', async () => {
  const internet = await seed()
  renderAt('/')
  await userEvent.click((await row('Internet')).getByRole('button', { name: 'Paid' }))
  await dueSoonGone()
  await waitFor(() => expect(screen.getByLabelText('Everyday and set aside')).toHaveTextContent('Everyday395,000 IQDSet aside0 IQD'))
  // Synced in the meantime: Undo has to be sent too.
  await db.receipts.toCollection().modify({ sync_status: 'synced' })
  await db.recurring.toCollection().modify({ sync_status: 'synced' })
  await userEvent.click(screen.getByRole('button', { name: 'Undo' }))
  expect(await row('Internet')).toBeTruthy()
  await waitFor(() => expect(screen.getByLabelText('Everyday and set aside')).toHaveTextContent('Everyday420,000 IQDSet aside25,000 IQD'))
  expect((await db.receipts.toArray()).find((r) => r.recurring_id === internet.id)).toMatchObject({ deleted: true, sync_status: 'pending' })
  expect(await db.recurring.get(internet.id)).toMatchObject({ next_due: '2026-12-03', sync_status: 'pending' })
})

test('Due soon shows the two most urgent, late ones first, and the rest on a tap', async () => {
  const due = (name: string, next_due: string) => saveRecord('recurring', {
    name, category: 'Bills', amount: 10_000, varies: false, currency: 'IQD', every_months: 1, due_day: 5, next_due, pay_from: 'everyday', active: true,
  })
  await due('Rent', '2026-12-08')
  await due('Water', '2026-12-01')
  await due('Generator', '2026-11-28')
  await due('Internet', '2026-12-05')
  renderAt('/')
  const list = await dueSoon()
  expect((await list.findAllByRole('button', { name: /^Skip/ })).map((b) => b.getAttribute('aria-label'))).toEqual(['Skip Generator', 'Skip Water'])
  expect(list.getByText('3 days late')).toHaveClass('text-bad')
  await userEvent.click(list.getByRole('button', { name: '2 more' }))
  expect(list.getAllByRole('button', { name: /^Skip/ })).toHaveLength(4)
  await userEvent.click(list.getByRole('button', { name: 'Show less' }))
  expect(list.getAllByRole('button', { name: /^Skip/ })).toHaveLength(2)
})

test('a fresh start asks how much cash he has instead of showing zeros', async () => {
  renderAt('/')
  expect(await screen.findByRole('heading', { name: 'How much cash do you have now?' })).toBeInTheDocument()
  expect(screen.queryByLabelText('Safe to spend amount')).toBeNull()
  expect(screen.getByLabelText('What did you buy?')).toBeInTheDocument()
  await userEvent.type(screen.getByLabelText('Cash you have'), '300,000')
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByLabelText('Safe to spend amount')).toHaveTextContent('300,000 IQD')
  expect(screen.queryByText('How much cash do you have now?')).toBeNull()
})

const owe = (person: string, type: 'lent' | 'borrowed', amount: number, due: string | null = null) => saveRecord('debts', {
  date: '2026-11-20', person, type, amount, currency: 'IQD', fx_rate: 1, amount_iqd: amount, due, paid_from: 'everyday', let_go: false, note: '',
})

test('how Safe to spend is worked out: everyday, less each payment and debt held back', async () => {
  await seed({ varies: false })
  await owe('Ali', 'borrowed', 40_000, '2026-11-30')
  renderAt('/')
  await userEvent.click(await screen.findByRole('button', { name: /How this is worked out/ }))
  const sheet = within(await screen.findByRole('dialog', { name: 'How this is worked out' }))
  const lines = sheet.getAllByRole('term').map((t) => [t.firstChild!.textContent, t.parentElement!.querySelector('dd')!.textContent])
  expect(lines).toEqual([['Everyday', '460,000 IQD'], ['Internet', '-25,000 IQD'], ['Owed to Ali', '-40,000 IQD'], ['Safe to spend', '395,000 IQD']])
  expect(screen.getByLabelText('Safe to spend amount')).toHaveTextContent('395,000 IQD')
  expect(sheet.getByText('· late', { exact: false })).toBeInTheDocument()
})

test('a late payment is held back as many times as it fell due', async () => {
  await seed()
  await db.recurring.toCollection().modify({ next_due: '2026-09-03' })
  renderAt('/')
  await userEvent.click(await screen.findByRole('button', { name: /How this is worked out/ }))
  const sheet = within(await screen.findByRole('dialog', { name: 'How this is worked out' }))
  expect(sheet.getByText('4 × 25,000 IQD')).toBeInTheDocument()
  expect(screen.getByLabelText('Safe to spend amount')).toHaveTextContent('320,000 IQD')
})

test('what is owed either way is one line to Debts, and only when there is any', async () => {
  await seed()
  renderAt('/')
  await screen.findByLabelText('Safe to spend amount')
  expect(screen.queryByText('Owed to you')).toBeNull()
  await owe('Sara', 'lent', 70_000)
  const line = await screen.findByRole('link', { name: /Owed to you/ })
  expect(line).toHaveAttribute('href', '/debts')
  expect(line).toHaveTextContent('Owed to you70,000 IQD')
  expect(line).not.toHaveTextContent('You owe')
  await owe('Ali', 'borrowed', 40_000)
  await waitFor(() => expect(line).toHaveTextContent('You owe40,000 IQD'))
})

test('the eye hides the amounts and shows them again', async () => {
  await seed()
  renderAt('/')
  await userEvent.click(await screen.findByRole('button', { name: 'Hide amounts' }))
  expect(loadSettings().hideAmounts).toBe(true)
  const eye = screen.getByRole('button', { name: 'Show amounts' })
  expect(eye).toHaveAttribute('aria-pressed', 'true')
  await userEvent.click(eye)
  expect(loadSettings().hideAmounts).toBe(false)
})

test('Recent shows the last five entries of every kind, by day, and links to History', async () => {
  const buy = (item: string, date: string) => saveReceipt(completeDraft(sampleDraft({ store: null, date, items: [
    { item, original_text: null, quantity: 1, unit: 'pc', unit_price: 1000, line_total: 1000, category: 'Food' },
  ], receipt_total: null }), { today: '2026-12-01', currency: 'IQD', payment_method: 'cash' }), { source: 'manual', fx_rate: 1 })
  renderAt('/')
  await screen.findByLabelText('What did you buy?')
  expect(screen.queryByRole('region', { name: 'Recent' })).toBeNull()
  await buy('Oldest', '2026-11-20')
  await buy('Older', '2026-11-25')
  await buy('Kebab', '2026-11-30')
  await saveRecord('income', { date: '2026-11-30', amount: 9000, currency: 'IQD', fx_rate: 1, amount_iqd: 9000, note: 'From dad' })
  await move('update', null, 5000)
  await buy('Tea', '2026-12-01')
  await buy('Taxi', '2026-12-01')
  const recent = within(await screen.findByRole('region', { name: 'Recent' }))
  expect(await recent.findByRole('link', { name: /Taxi/ })).toBeInTheDocument()
  expect(recent.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Today', 'Yesterday', 'Wed 25 Nov'])
  expect(recent.getAllByRole('listitem')).toHaveLength(5)
  expect(recent.queryByText('Oldest')).toBeNull()
  expect(recent.getByRole('link', { name: 'See all' })).toHaveAttribute('href', '/history')
  await userEvent.click(recent.getByRole('button', { name: /From dad/ }))
  expect(await screen.findByRole('dialog')).toBeInTheDocument()
})

test('nothing on Home pushes the month down once it is shown: it comes after Recent', async () => {
  await seed()
  await saveReceipt(completeDraft(sampleDraft({ date: '2026-12-01' }), { today: '2026-12-01', currency: 'IQD', payment_method: 'cash' }), { source: 'manual', fx_rate: 1 })
  const order: string[] = []
  const watcher = new MutationObserver(() => {
    for (const label of ['Recent', 'This month so far']) if (!order.includes(label) && document.querySelector(`[aria-label="${label}"]`)) order.push(label)
  })
  watcher.observe(document.body, { childList: true, subtree: true })
  renderAt('/')
  await screen.findByRole('link', { name: 'This month so far' })
  await screen.findByRole('region', { name: 'Recent' })
  watcher.disconnect()
  expect(order).toEqual(['Recent', 'This month so far'])
})
