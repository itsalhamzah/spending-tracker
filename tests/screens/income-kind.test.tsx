import 'fake-indexeddb/auto'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { listRecords, saveRecord } from '../../src/db/records'
import type { Income } from '../../src/domain/types'
import { receivePayday } from '../../src/money/paydays'
import { renderAt } from './helpers'

vi.mock('../../src/sync/sync', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  pushPending: vi.fn(async () => ({ pushed: 0, failed: 0 })),
}))

beforeAll(async () => { await import('../../src/screens/InsightsScreen') })
beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-30T12:00:00+03:00'))
})
afterEach(() => { vi.useRealTimers() })

const got = (amount: number, over: Partial<Income> = {}) => saveRecord('income', { date: '2026-12-29', amount, currency: 'IQD', fx_rate: 1, amount_iqd: amount, note: '', ...over })
const rows = () => screen.getAllByRole('button', { name: /IQD, / }).map((b) => b.getAttribute('aria-label')!.replace(', waiting to sync', ''))
const open = async (name: RegExp) => {
  await userEvent.click(await screen.findByRole('button', { name }))
  return within(await screen.findByRole('dialog', { name: 'Money in' }))
}
const chip = (sheet: ReturnType<typeof within>, name: string) => within(sheet.getByRole('group', { name: 'What for' })).getByRole('button', { name })

test('a row says what it was for: beside the note, or as its name, and never twice', async () => {
  await got(5, { note: 'Office', kind: 'Salary' })
  await got(4, { kind: 'Gift' })
  await got(3, { note: 'gift', kind: 'Gift' })
  await got(2, { note: 'From dad' })
  await got(1, { kind: 'منحة' })
  renderAt('/history')
  await screen.findByText('Office')
  expect(rows().sort()).toEqual([
    'From dad, +2 IQD, Received', 'Gift, +4 IQD, Received', 'Office, +5 IQD, Received, Salary', 'gift, +3 IQD, Received', 'منحة, +1 IQD, Received',
  ].sort())
})

test('search finds it by what it was for', async () => {
  await got(5, { note: 'Office', kind: 'Salary' })
  await got(4, { note: 'From dad', kind: 'Gift' })
  await got(3)
  renderAt('/history')
  await userEvent.type(await screen.findByLabelText(/^Search/), 'salar')
  await waitFor(() => expect(rows()).toEqual(['Office, +5 IQD, Received, Salary']))
})

test('the kind can be changed, given or taken back; the payday it came from stays', async () => {
  const { id } = await got(5000, { note: 'Office', kind: 'Salary', payday_id: 'p1' })
  renderAt('/history')
  let sheet = await open(/Office/)
  expect(chip(sheet, 'Salary')).toHaveAttribute('aria-pressed', 'true')
  await userEvent.click(chip(sheet, 'Side work'))
  await userEvent.click(sheet.getByRole('button', { name: 'Save' }))
  await screen.findByRole('button', { name: /Side work/ })
  expect(await db.income.get(id)).toMatchObject({ kind: 'Side work', payday_id: 'p1', note: 'Office', amount: 5000 })
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  sheet = await open(/Office/)
  await userEvent.click(chip(sheet, 'Side work'))
  await userEvent.click(sheet.getByRole('button', { name: 'Save' }))
  await waitFor(async () => expect('kind' in (await db.income.get(id))!).toBe(false))
  expect(await db.income.get(id)).toMatchObject({ payday_id: 'p1', note: 'Office' })
})

test('a word from the Sheet is a choice of its own, and stays when something else is corrected', async () => {
  const { id } = await got(5000, { kind: 'Scholarship' })
  renderAt('/history')
  const sheet = await open(/Scholarship/)
  expect(within(sheet.getByRole('group', { name: 'What for' })).getAllByRole('button').map((b) => b.textContent)).toEqual(['Salary', 'Side work', 'Gift', 'Other', 'Scholarship'])
  await userEvent.click(chip(sheet, 'Scholarship'))
  await userEvent.click(chip(sheet, 'Scholarship')) // and back
  await userEvent.type(sheet.getByLabelText('Note'), 'Term 2')
  await userEvent.click(sheet.getByRole('button', { name: 'Save' }))
  await waitFor(async () => expect(await db.income.get(id)).toMatchObject({ kind: 'Scholarship', note: 'Term 2' }))
})

test('deleting income that a payday gave makes it expected again, and says so; Undo puts both back', async () => {
  const p = await saveRecord('paydays', { name: 'Office', kind: 'Salary', amount: 900_000, currency: 'IQD', every_months: 1, due_day: 29, next_due: '2026-12-29', active: true })
  await receivePayday(p, { amount: 900_000, currency: 'IQD', date: '2026-12-29', fxRate: null, note: 'Office', kind: 'Salary' })
  renderAt('/history')
  await userEvent.click((await open(/Office/)).getByRole('button', { name: 'Delete' }))
  expect(await screen.findByRole('status')).toHaveTextContent('Deleted · Office · +900,000 IQD')
  expect(screen.getByRole('note')).toHaveTextContent('It is expected again on 29 Dec.')
  expect(await db.paydays.get(p.id)).toMatchObject({ next_due: '2026-12-29' })
  await userEvent.click(screen.getByRole('button', { name: 'Undo' }))
  await screen.findByText('Restored')
  expect(await db.paydays.get(p.id)).toMatchObject({ next_due: '2027-01-29' })
  expect(await listRecords('income')).toHaveLength(1)
})

// The year

const inAndOut = async () => {
  renderAt('/insights?year=2026')
  return screen.findByLabelText('Money in and out')
}

test('the year shows what came in by kind, and the lines add up to In', async () => {
  await got(900_000, { kind: 'Salary' })
  await got(1_500_000, { kind: 'Side work', amount: 1000, currency: 'USD', fx_rate: 1500 })
  await got(100_000)
  await got(50_000, { kind: 'Scholarship' })
  expect(await inAndOut()).toHaveTextContent(/^In2,550,000 IQDSide work1,500,000 IQDSalary900,000 IQDScholarship50,000 IQDNot said100,000 IQDOut0 IQD/)
})

test('without any kind the year is as it was, and with all of it said there is no "Not said"', async () => {
  const { id } = await got(100_000)
  expect(await inAndOut()).toHaveTextContent(/^In100,000 IQDOut0 IQD/)
  await db.income.update(id, { kind: 'Gift' })
  await waitFor(() => expect(screen.getByLabelText('Money in and out')).toHaveTextContent(/^In100,000 IQDGift100,000 IQDOut0 IQD/))
})
