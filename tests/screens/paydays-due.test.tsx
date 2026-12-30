import 'fake-indexeddb/auto'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { listRecords, saveRecord } from '../../src/db/records'
import type { Payday } from '../../src/domain/types'
import { RATE_MESSAGE } from '../../src/money/moves'
import { stopPayday } from '../../src/money/paydays'
import { saveSettings } from '../../src/settings'
import { pushPending } from '../../src/sync/sync'
import { potsNow } from '../money/money-now'
import { renderAt } from './helpers'

vi.mock('../../src/sync/sync', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  pushPending: vi.fn(async () => ({ pushed: 0, failed: 0 })),
}))

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  vi.mocked(pushPending).mockClear()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-03T12:00:00+03:00'))
})
afterEach(() => { vi.useRealTimers() })

const payday = (over: Partial<Payday> = {}) => saveRecord('paydays', { name: 'Office', kind: 'Salary', amount: 900_000, currency: 'IQD', every_months: 1, due_day: 1, next_due: '2026-12-01', active: true, ...over })
const section = () => screen.findByRole('region', { name: 'Expected income' })
const rows = async () => within(await section()).getAllByRole('listitem').map((r) => r.textContent)
const ask = async (name = 'Office') => {
  await userEvent.click(within(await section()).getByRole('button', { name: new RegExp(name) }))
  return within(await screen.findByRole('dialog', { name }))
}
const status = () => screen.findByRole('status')
/** The line below the message. */
const note = () => screen.queryByRole('note')?.textContent
const undo = async () => {
  await userEvent.click(screen.getByRole('button', { name: 'Undo' }))
}
const gone = () => waitFor(() => expect(screen.queryByRole('region', { name: 'Expected income' })).toBeNull())

test('Home shows what is expected, when and how much, above what is due, and adds nothing by itself', async () => {
  await payday()
  await payday({ name: 'Flat rent', kind: 'Other', amount: 400, currency: 'USD', next_due: '2026-12-05', due_day: 5 })
  await payday({ name: 'Far off', next_due: '2026-12-06' })
  await saveRecord('recurring', { name: 'Internet', category: 'Bills', amount: 35_000, varies: false, currency: 'IQD', every_months: 1, due_day: 4, next_due: '2026-12-04', pay_from: 'everyday', active: true, note: '' })
  renderAt('/')
  expect(await rows()).toEqual(['Office Expected on 1 Dec · 900,000 IQD It came', 'Flat rent Expected in 2 days · $400.00 It came'])
  const due = await screen.findByRole('region', { name: 'Due soon' })
  expect((await section()).compareDocumentPosition(due) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(await db.income.count()).toBe(0)
})

test('nothing expected: no section', async () => {
  await payday({ next_due: '2026-12-06' })
  await payday({ active: false })
  renderAt('/')
  await screen.findByRole('button', { name: 'Received' })
  expect(screen.queryByRole('region', { name: 'Expected income' })).toBeNull()
})

test('It came: the amount and today are ready, Add saves it, and Undo puts both back', async () => {
  const p = await payday()
  renderAt('/')
  const sheet = await ask()
  expect(sheet.getByText('Expected on 1 Dec.')).toBeInTheDocument()
  expect(sheet.getByLabelText('How much came')).toHaveValue('900,000')
  expect(sheet.getByRole('button', { name: 'Day: Today' })).toBeInTheDocument()
  await userEvent.click(sheet.getByRole('button', { name: 'Add' }))
  expect(await status()).toHaveTextContent('Saved · Office · +900,000 IQD')
  expect(note()).toBe('The next one is expected on 1 Jan 2027.')
  expect(await db.income.toArray()).toEqual([expect.objectContaining({ date: '2026-12-03', amount: 900_000, note: 'Office', kind: 'Salary', payday_id: p.id })])
  expect(await db.paydays.get(p.id)).toMatchObject({ next_due: '2027-01-01', amount: 900_000 })
  await gone()
  expect(screen.queryByRole('dialog')).toBeNull()
  vi.mocked(pushPending).mockClear()
  await undo()
  await screen.findByText('Removed')
  expect(await rows()).toHaveLength(1)
  expect(await listRecords('income')).toEqual([])
  expect(pushPending).toHaveBeenCalled()
})

test('another amount on another day: it is said that the next one expects it', async () => {
  const p = await payday()
  renderAt('/')
  const sheet = await ask()
  expect(sheet.queryByText(/the next time too/)).toBeNull()
  const field = sheet.getByLabelText('How much came')
  await userEvent.clear(field)
  expect(sheet.getByRole('button', { name: 'Add' })).toBeDisabled()
  await userEvent.type(field, '950000')
  expect(sheet.getByText(/is expected the next time too\.$/)).toHaveTextContent('950,000 IQD is expected the next time too.')
  await userEvent.click(sheet.getByRole('button', { name: 'Day: Today' }))
  await userEvent.click(within(await screen.findByRole('dialog', { name: 'Day' })).getByRole('button', { name: 'Tue 1 Dec' }))
  await userEvent.click(sheet.getByRole('button', { name: 'Add' }))
  await status()
  expect(await db.income.toArray()).toEqual([expect.objectContaining({ date: '2026-12-01', amount: 950_000 })])
  expect(await db.paydays.get(p.id)).toMatchObject({ next_due: '2027-01-01', amount: 950_000 })
})

test('when it came before the last balance update, the balance stays and the message says why', async () => {
  await payday()
  await saveRecord('moves', { date: '2026-12-02', type: 'update', savings_id: null, amount: 100_000, currency: 'IQD', fx_rate: 1, amount_iqd: 100_000, note: '' })
  vi.setSystemTime(new Date('2026-12-03T13:00:00+03:00'))
  renderAt('/')
  const sheet = await ask()
  await userEvent.click(sheet.getByRole('button', { name: 'Day: Today' }))
  await userEvent.click(within(await screen.findByRole('dialog', { name: 'Day' })).getByRole('button', { name: 'Tue 1 Dec' }))
  await userEvent.click(sheet.getByRole('button', { name: 'Add' }))
  await status()
  expect(note()).toBe('Everyday money stays the same: you counted it on 2 Dec. The next one is expected on 1 Jan 2027.')
  expect((await potsNow()).everyday).toBe(100_000)
})

test('several missed months are one row; one answer ends it, and an earlier one can be added first', async () => {
  const p = await payday({ next_due: '2026-08-31', due_day: 31 })
  renderAt('/')
  expect(await rows()).toEqual(['Office Expected on 30 Nov · 900,000 IQD It came'])
  let sheet = await ask()
  expect(sheet.getByText(/^Expected on 30 Nov/)).toHaveTextContent("Expected on 30 Nov. 3 earlier ones weren't added, the first from 31 Aug. To add one of those, choose its day first.")
  await userEvent.click(sheet.getByRole('button', { name: 'Day: Today' }))
  await userEvent.click(within(await screen.findByRole('dialog', { name: 'Day' })).getByRole('button', { name: 'Mon 31 Aug' }))
  await userEvent.click(sheet.getByRole('button', { name: 'Add' }))
  await status()
  expect(note()).toBe('The next one is expected on 30 Sep.')
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  sheet = await ask()
  expect(sheet.getByText(/^Expected on 30 Nov/)).toHaveTextContent("2 earlier ones weren't added")
  await userEvent.click(sheet.getByRole('button', { name: 'Add' }))
  await gone()
  expect(await db.paydays.get(p.id)).toMatchObject({ next_due: '2026-12-31', due_day: 31 })
  expect((await listRecords('income')).map((i) => i.date)).toEqual(['2026-12-03', '2026-08-31'])
})

test('Not this time: nothing is added, it says when it comes next, and Undo asks again', async () => {
  const p = await payday({ every_months: 3 })
  renderAt('/')
  await userEvent.click((await ask()).getByRole('button', { name: 'Not this time' }))
  expect(await status()).toHaveTextContent('Skipped · Office')
  expect(note()).toBe('The next one is expected on 1 Mar 2027.')
  expect([await db.income.count(), (await db.paydays.get(p.id))!.next_due]).toEqual([0, '2027-03-01'])
  await gone()
  await undo()
  await screen.findByText('Restored')
  expect(await rows()).toHaveLength(1)
})

test("It doesn't come any more: it stops, and Undo asks again", async () => {
  const p = await payday()
  renderAt('/')
  await userEvent.click((await ask()).getByRole('button', { name: "It doesn't come any more" }))
  expect(await status()).toHaveTextContent(/^Stopped · Office$/)
  expect(note()).toBeUndefined()
  expect(await db.paydays.get(p.id)).toMatchObject({ active: false, next_due: '2026-12-01' })
  await gone()
  await undo()
  await screen.findByText('Restored')
  expect(await rows()).toHaveLength(1)
  expect(await db.income.count()).toBe(0)
})

test('two quick taps on Add, or on Add and then Not this time, answer once', async () => {
  const p = await payday()
  renderAt('/')
  const sheet = await ask()
  const button = sheet.getByRole('button', { name: 'Add' }), skip = sheet.getByRole('button', { name: 'Not this time' })
  fireEvent.click(button)
  fireEvent.click(button)
  fireEvent.click(skip)
  await status()
  if (button.isConnected) fireEvent.click(button)
  if (skip.isConnected) fireEvent.click(skip)
  await gone()
  expect(await db.income.count()).toBe(1)
  expect(await db.paydays.get(p.id)).toMatchObject({ next_due: '2027-01-01' })
})

test('one that was answered on another phone meanwhile says so and adds nothing', async () => {
  const p = await payday()
  renderAt('/')
  const sheet = await ask()
  await stopPayday(p.id)
  await userEvent.click(sheet.getByRole('button', { name: 'Add' }))
  expect(await sheet.findByRole('alert')).toHaveTextContent('This was answered already')
  expect(await db.income.count()).toBe(0)
})

test('dollars without a rate say what is missing, and can still be skipped', async () => {
  await payday({ currency: 'USD', amount: 1000 })
  renderAt('/')
  const sheet = await ask()
  expect(sheet.getByRole('alert')).toHaveTextContent(RATE_MESSAGE)
  expect(sheet.getByRole('button', { name: 'Add' })).toBeDisabled()
  expect(sheet.getByRole('button', { name: 'Not this time' })).toBeEnabled()
  saveSettings({ usdToIqd: 1500 })
  await waitFor(() => expect(sheet.getByRole('button', { name: 'Add' })).toBeEnabled())
  await userEvent.click(sheet.getByRole('button', { name: 'Add' }))
  expect(await status()).toHaveTextContent('Saved · Office · +$1,000.00')
  expect(await db.income.toArray()).toEqual([expect.objectContaining({ amount: 1000, fx_rate: 1500, amount_iqd: 1_500_000 })])
})

test('a payday whose name is its kind gives no note, so the row says it once', async () => {
  await payday({ name: 'Salary' })
  renderAt('/')
  await userEvent.click((await ask('Salary')).getByRole('button', { name: 'Add' }))
  expect(await status()).toHaveTextContent('Saved · Salary · +900,000 IQD')
  expect(await db.income.toArray()).toEqual([expect.objectContaining({ note: '', kind: 'Salary' })])
  expect(await screen.findByRole('button', { name: /^Salary, \+900,000 IQD, Received/ })).toBeInTheDocument()
})
