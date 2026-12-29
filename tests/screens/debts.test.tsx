import 'fake-indexeddb/auto'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { saveRecord } from '../../src/db/records'
import type { DebtType } from '../../src/domain/types'
import { personPath, saveDebt } from '../../src/money/debt-actions'
import { type DebtInput, personBalances, personKey } from '../../src/money/debts'
import { RATE_MESSAGE } from '../../src/money/moves'
import { DebtForm } from '../../src/screens/components/DebtForm'
import { DebtPersonScreen } from '../../src/screens/DebtPersonScreen'
import { saveSettings } from '../../src/settings'
import { pushPending } from '../../src/sync/sync'
import { renderAt } from './helpers'

vi.mock('../../src/sync/sync', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  pushPending: vi.fn(async () => ({ pushed: 0, failed: 0 })),
}))

const TODAY = '2026-12-18' // a Friday

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  vi.mocked(pushPending).mockClear()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-18T12:00:00+03:00'))
})
afterEach(() => { vi.useRealTimers() })

async function had(type: DebtType, amount: number, over: Partial<DebtInput> = {}) {
  const { saved } = await saveDebt({ date: '2026-12-10', person: 'Ali', type, amount, currency: 'IQD', due: null, paid_from: 'everyday', note: '', usdToIqd: 1310, ...over })
  vi.advanceTimersByTime(1000)
  return saved
}
const kept = async () => (await db.debts.filter((d) => !d.deleted).toArray()).sort((a, b) => (a.created_at < b.created_at ? -1 : 1))
const left = async (person = 'Ali', currency = 'IQD') => personBalances(await kept(), TODAY, 1310).people.find((p) => p.key === personKey(person) && p.currency === currency)?.balance
const person = (name = 'Ali') => renderAt(personPath(personKey(name)))

const tap = async (name: string | RegExp) => userEvent.click(await screen.findByRole('button', { name }))
const fill = async (label: string, text: string) => {
  const field = await screen.findByLabelText(label)
  await userEvent.clear(field)
  await userEvent.type(field, text)
}
/** What the form says is about to happen. */
const sentence = () => document.querySelector('form [aria-live]')
const sheet = () => screen.findByRole('dialog')
const closed = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
const saved = async (text: string) => { await closed(); expect(await screen.findByRole('status')).toHaveTextContent(text) }

describe('the list', () => {
  test('is empty with a way to start', async () => {
    renderAt('/debts')
    expect(await screen.findByText('No debts. When you lend or borrow, add it here or type “I lent Ali 20,000” on Home.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Back to Money' })).toHaveAttribute('href', '/money')
    expect(screen.queryByLabelText('Totals')).toBeNull()
    expect(screen.queryByText(/settled/i)).toBeNull()
  })

  test('says who owes whom, late first, with the due date or since when', async () => {
    await had('lent', 90_000, { person: 'Omar', date: '2026-11-04' })
    await had('lent', 30_000, { due: '2026-12-15' })
    await had('borrowed', 250_000, { person: 'Hassan', due: '2026-12-21' })
    await had('lent', 100, { person: 'Sara', currency: 'USD', due: '2027-01-15' })
    saveSettings({ usdToIqd: 1310 })
    renderAt('/debts')
    const rows = within(await screen.findByRole('list', { name: 'People' })).getAllByRole('link')
    expect(rows.map((r) => r.textContent)).toEqual(['AAli owes you3 days late30,000', 'HYou owe HassanDue Monday250,000', 'SSara owes youDue 15 Jan$100.00', 'OOmar owes youSince 4 Nov90,000'])
    expect(within(rows[0]).getByText('3 days late')).toHaveClass('text-bad')
    expect(within(rows[1]).getByText('Due Monday')).not.toHaveClass('text-bad')
    expect(within(rows[1]).getByText('250,000')).not.toHaveClass('text-good')
    for (const [i, amount] of ['30,000', '250,000', '$100.00', '90,000'].entries()) expect(within(rows[i]).getByText(amount)).toHaveClass('amount')
    expect(screen.getByLabelText('Totals')).toHaveTextContent('Owed to you251,000 IQDYou owe250,000 IQDDollars counted at 1,310 IQD.')
  })

  test('folds settled people away', async () => {
    await had('lent', 5000)
    await had('got_back', 5000)
    renderAt('/debts')
    expect(await screen.findByText('Everyone is settled.')).toBeInTheDocument()
    expect(screen.queryByText('Ali')).toBeNull()
    await tap('Show settled (1)')
    expect(within(screen.getByRole('list', { name: 'Settled' })).getByRole('link')).toHaveTextContent('AliSettled 10 Dec')
  })

  test.each([['1', 'I lent'], ['lent', 'I lent'], ['borrowed', 'I borrowed']])('?add=%s opens the form', async (add, checked) => {
    renderAt(`/debts?add=${add}`)
    expect(within(await sheet()).getByRole('radio', { name: checked })).toBeChecked()
    await tap('Close')
    await closed()
  })
})

describe('adding', () => {
  test('money lent, with the sentence updated live, and Undo', async () => {
    await had('lent', 50_000)
    renderAt('/debts')
    await tap('I lent money')
    const form = within(await sheet())
    expect(form.getByRole('button', { name: 'Save' })).toBeDisabled()
    await userEvent.click(form.getByRole('button', { name: 'Ali' }))
    await fill('Amount', '20000')
    expect(sentence()).toHaveTextContent('You lent Ali 20,000 IQD. Everyday money goes down by 20,000. Ali will owe you 70,000 IQD in all.')
    await userEvent.click(form.getByRole('radio', { name: '1 week' }))
    expect(form.getByText('By Fri 25 Dec')).toBeInTheDocument()
    await fill('Note (optional)', 'Taxi')
    await userEvent.click(form.getByRole('button', { name: 'Save' }))
    await saved('Saved · Lent to Ali · 20,000 IQD')
    expect((await kept())[1]).toMatchObject({ type: 'lent', person: 'Ali', amount: 20_000, date: TODAY, due: '2026-12-25', paid_from: 'everyday', note: 'Taxi' })
    expect(pushPending).toHaveBeenCalled()
    await tap('Undo')
    await screen.findByText('Removed')
    expect(await kept()).toHaveLength(1)
  })

  test('money borrowed from someone new, into a savings place, due on a day he picks', async () => {
    const place = await saveRecord('savings', { name: 'Travel', currency: 'IQD', goal: null, archived: false })
    renderAt('/debts')
    await tap('I borrowed money')
    await fill('Who', ' Sara ')
    await fill('Amount', '40000')
    await userEvent.selectOptions(screen.getByLabelText('Added to'), 'Travel')
    await userEvent.click(screen.getByRole('radio', { name: 'Pick a day' }))
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    await userEvent.type(screen.getByLabelText('Day to be paid back'), '2026-12-01')
    expect(await screen.findByText('That is before the day of the debt.')).toBeInTheDocument()
    await userEvent.clear(screen.getByLabelText('Day to be paid back'))
    await userEvent.type(screen.getByLabelText('Day to be paid back'), '2027-01-10')
    await tap('Save')
    await saved('Borrowed from Sara')
    expect((await kept())[0]).toMatchObject({ type: 'borrowed', person: 'Sara', amount: 40_000, due: '2027-01-10', paid_from: place.id })
  })

  test('a name typed in other capitals is the person he has', async () => {
    await had('lent', 1000, { person: 'Ali Hassan' })
    renderAt('/debts?add=lent')
    await sheet()
    await fill('Who', 'ali hassan')
    await fill('Amount', '5000')
    await tap('Save')
    await closed()
    expect((await kept()).map((d) => d.person)).toEqual(['Ali Hassan', 'Ali Hassan'])
  })

  test('a date before his last correction starts on Already counted and says why', async () => {
    await saveRecord('moves', { date: '2026-12-10', type: 'update', savings_id: null, amount: 1, currency: 'IQD', fx_rate: 1, amount_iqd: 1, note: '' })
    renderAt('/debts?add=lent')
    await sheet()
    await fill('Who', 'Ali')
    await fill('Amount', '5000')
    expect(screen.getByLabelText('Taken from')).toHaveValue('everyday')
    await userEvent.clear(screen.getByLabelText('Date'))
    await userEvent.type(screen.getByLabelText('Date'), '2026-12-01')
    expect(screen.getByLabelText('Taken from')).toHaveValue('')
    expect(screen.getByText('You corrected your everyday money on 10 Dec, after this, so it is already counted.')).toBeInTheDocument()
    expect(sentence()).toHaveTextContent("Ali owes you 5,000 IQD. Everyday money doesn't change.")
    // His own choice stays, whatever the date.
    await userEvent.selectOptions(screen.getByLabelText('Taken from'), 'Everyday money')
    expect(screen.queryByText(/already counted\./)).toBeNull()
    await tap('Save')
    await closed()
    expect((await kept())[0]).toMatchObject({ date: '2026-12-01', paid_from: 'everyday' })
  })

  test('a dinar amount below the smallest note is asked about', async () => {
    renderAt('/debts?add=lent')
    await sheet()
    await fill('Who', 'Ali')
    await fill('Amount', '20')
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
    await tap('Keep 20 IQD')
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled()
    await fill('Amount', '30')
    await tap('30,000 IQD')
    expect(screen.getByLabelText('Amount')).toHaveValue('30,000')
    await tap('Save')
    await closed()
    expect((await kept())[0].amount).toBe(30_000)
  })

  test('Return saves once the form is complete, and only once', async () => {
    renderAt('/debts?add=lent')
    await sheet()
    await fill('Who', 'Ali{Enter}')
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    await fill('Amount', '20000')
    await fill('Note (optional)', 'Taxi{Enter}{Enter}')
    await saved('Saved · Lent to Ali · 20,000 IQD')
    expect(await kept()).toMatchObject([{ person: 'Ali', amount: 20_000, note: 'Taxi' }])
  })

  test('a second Save while the sheet is still closing saves nothing more', async () => {
    const onClose = vi.fn() // the sheet stays for a moment, as it does on a slow phone
    render(<MemoryRouter><DebtForm onClose={onClose} /></MemoryRouter>)
    await fill('Who', 'Ali')
    await fill('Amount', '20000')
    await tap('Save')
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
    await tap('Save')
    await userEvent.type(screen.getByLabelText('Who'), '{Enter}')
    await act(() => new Promise((ok) => setTimeout(ok, 50)))
    expect(await kept()).toHaveLength(1)
  })

  test('Return doesn\'t skip the question about a small amount', async () => {
    renderAt('/debts?add=lent')
    await sheet()
    await fill('Who', 'Ali')
    await fill('Amount', '20{Enter}')
    await userEvent.type(screen.getByLabelText('Who'), '{Enter}')
    expect(screen.getByRole('button', { name: 'Keep 20 IQD' })).toBeInTheDocument()
    expect(await kept()).toHaveLength(0)
    await tap('20,000 IQD')
    await userEvent.type(screen.getByLabelText('Who'), '{Enter}')
    await closed()
    expect(await kept()).toMatchObject([{ amount: 20_000 }])
  })

  test('a day outside what the calendar offers is still saved', async () => {
    renderAt('/debts?add=lent')
    await sheet()
    await fill('Who', 'Ali')
    await fill('Amount', '20000')
    await userEvent.clear(screen.getByLabelText('Date'))
    await userEvent.type(screen.getByLabelText('Date'), '2026-12-20')
    await tap('Save')
    await closed()
    expect(await kept()).toMatchObject([{ date: '2026-12-20' }])
  })

  test('dollars need the rate from Settings', async () => {
    renderAt('/debts?add=lent')
    await sheet()
    await fill('Who', 'Ali')
    await userEvent.click(screen.getByRole('radio', { name: 'Dollars' }))
    await fill('Amount', '20')
    expect(screen.getByRole('alert')).toHaveTextContent(RATE_MESSAGE)
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    saveSettings({ usdToIqd: 1310 })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled())
    await tap('Save')
    await closed()
    expect((await kept())[0]).toMatchObject({ currency: 'USD', amount: 20, amount_iqd: 26_200 })
  })
})

describe('a person', () => {
  test('says what is left and shows everything that happened, newest first, in words', async () => {
    const place = await saveRecord('savings', { name: 'Travel', currency: 'IQD', goal: null, archived: false })
    await had('lent', 20_000, { date: '2026-12-01', due: '2026-12-15', note: 'Dinner' })
    await had('lent', 30_000, { date: '2026-12-02', paid_from: '' })
    await had('borrowed', 5_000, { date: '2026-12-03', paid_from: place.id })
    await had('got_back', 5_000, { date: '2026-12-04' })
    await had('paid_back', 1_000, { date: '2026-12-05' })
    await had('got_back', 1_000, { date: '2026-12-06', paid_from: '', let_go: true })
    await had('paid_back', 2_000, { date: '2026-12-07', paid_from: '', let_go: true })
    await db.debts.toCollection().modify({ sync_status: 'synced' })
    person()
    const card = await screen.findByLabelText('What is left')
    // What came back (5,000 + 5,000 + 1,000) is taken off the oldest debt first.
    expect(card).toHaveTextContent('Ali owes you42,000 IQD9,000 IQD of it is 3 days late')
    const rows = within(screen.getByRole('list', { name: 'History' })).getAllByRole('button').map((r) => r.textContent)
    expect(rows).toEqual([
      'Ali let you off7 Dec · No money moved2,000', 'You let Ali off6 Dec · No money moved1,000', 'You paid Ali back5 Dec · From everyday1,000',
      'Ali paid you back4 Dec · To everyday5,000', 'You borrowed3 Dec · To Travel5,000', 'You lent2 Dec · Already counted30,000', 'You lent1 Dec · Dinner · From everyday20,000',
    ])
  })

  test('both currencies are shown together, and only the first has the amber button', async () => {
    await had('lent', 100_000)
    await had('borrowed', 20, { currency: 'USD' })
    person()
    const cards = await screen.findAllByLabelText('What is left')
    expect(cards.map((c) => c.textContent)).toEqual([expect.stringMatching(/^Ali owes you100,000 IQD/), expect.stringMatching(/^You owe Ali\$20.00/)])
    expect(within(cards[0]).getByRole('button', { name: 'Ali paid me back' })).toHaveClass('bg-accent')
    expect(within(cards[1]).getByRole('button', { name: 'I paid Ali back' })).not.toHaveClass('bg-accent')
    expect(within(cards[1]).getByRole('button', { name: 'Borrow more' })).toBeInTheDocument()
  })

  test('an unknown person has a way back', async () => {
    renderAt('/debts/nobody')
    expect(await screen.findByText(/There is nothing here about/)).toHaveTextContent('“nobody”')
    await userEvent.click(screen.getByRole('link', { name: 'See all debts' }))
    expect(await screen.findByRole('heading', { name: 'Debts' })).toBeInTheDocument()
  })

  test.each(['A/B? 50% #1', 'عبد الرحمن محمد حسن', 'Abdulrahman Mohammed Hassan Al-Sulaimaniyah The Second', '..', '%2F'])('opens from the list whatever the name: %s', async (name) => {
    await had('lent', 1000, { person: name })
    renderAt('/debts')
    await userEvent.click(within(await screen.findByRole('list', { name: 'People' })).getByRole('link'))
    expect(await screen.findByRole('heading', { level: 1, name })).toBeInTheDocument()
    expect(await screen.findByLabelText('What is left')).toHaveTextContent('1,000 IQD')
  })

  test('a sheet left open doesn\'t follow him to the next person', async () => {
    await had('lent', 1000)
    await had('lent', 2000, { person: 'Sara' })
    let go: ReturnType<typeof useNavigate> = () => {}
    function Go() { go = useNavigate(); return null }
    render(<MemoryRouter initialEntries={['/debts/ali']}><Go /><Routes><Route path="/debts/:key" element={<DebtPersonScreen />} /></Routes></MemoryRouter>)
    await tap('Lend more')
    await sheet()
    act(() => { void go('/debts/sara') })
    expect(await screen.findByRole('heading', { level: 1, name: 'Sara' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  test('Lend more knows who and which way', async () => {
    await had('lent', 1000)
    person()
    await tap('Lend more')
    expect(await sheet()).toHaveAccessibleName('Lend to Ali')
    expect(screen.queryByLabelText('Who')).toBeNull()
    await fill('Amount', '2000')
    await tap('Save')
    await closed()
    expect(await left()).toBe(3000)
  })
})

describe('paybacks', () => {
  test('in part, and then the rest: the full amount is filled in', async () => {
    await had('lent', 50_000)
    person()
    await tap('Ali paid me back')
    await sheet()
    expect(screen.getByLabelText('Amount')).toHaveValue('50,000')
    await fill('Amount', '20000')
    expect(sentence()).toHaveTextContent('Ali paid you back 20,000 IQD. Everyday money goes up by 20,000. Ali will still owe you 30,000 IQD.')
    await tap('Save')
    await saved('Saved · Ali paid you back · 20,000 IQD')
    expect(await left()).toBe(30_000)
    await tap('Ali paid me back')
    await sheet()
    expect(screen.getByLabelText('Amount')).toHaveValue('30,000')
    await tap('Save')
    expect(await screen.findByText(/^You're settled with/)).toHaveTextContent("You're settled with Ali.")
    expect(await left()).toBe(0)
  })

  test('too much: he owes the rest', async () => {
    await had('lent', 20_000)
    person()
    await tap('Ali paid me back')
    await sheet()
    await fill('Amount', '25000')
    expect(screen.getByRole('group', { name: 'Question' })).toHaveTextContent('Ali owed you 20,000 and gave you 25,000.')
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
    await tap('I owe Ali 5,000')
    await closed()
    expect(await left()).toBe(-5000)
    expect(await screen.findByLabelText('What is left')).toHaveTextContent('You owe Ali5,000 IQD')
  })

  test('Return doesn\'t skip the question about the rest', async () => {
    await had('lent', 20_000)
    person()
    await tap('Ali paid me back')
    await fill('Amount', '25000')
    await fill('Note (optional)', 'Cash{Enter}')
    expect(screen.getByRole('group', { name: 'Question' })).toHaveTextContent('Ali owed you 20,000 and gave you 25,000.')
    await tap('Mine to keep')
    await closed()
    expect((await kept()).map((d) => d.note)).toEqual(['', 'Cash', ''])
  })

  test('too much: his to keep, and Undo removes both rows', async () => {
    await had('lent', 20_000)
    person()
    await tap('Ali paid me back')
    await sheet()
    await fill('Amount', '25000')
    await tap('Mine to keep')
    await closed()
    expect(await left()).toBe(0)
    expect(await kept()).toHaveLength(3)
    await tap('Undo')
    await screen.findByText('Removed')
    expect(await left()).toBe(20_000)
    expect(await kept()).toHaveLength(1)
  })

  test('he pays back too much, and they can keep it', async () => {
    await had('borrowed', 20_000)
    person()
    await tap('I paid Ali back')
    expect(await sheet()).toHaveAccessibleName('Payback to Ali')
    await fill('Amount', '22000')
    expect(screen.getByRole('button', { name: 'Ali owes me 2,000' })).toBeInTheDocument()
    await tap('Ali can keep it')
    await closed()
    expect(await left()).toBe(0)
    expect((await kept())[2]).toMatchObject({ type: 'got_back', amount: 2000, let_go: true, paid_from: '' })
  })

  test('dollars paid in dinars: he says how many dollars they clear, and a dollar place is not offered', async () => {
    saveSettings({ usdToIqd: 1310 })
    await saveRecord('savings', { name: 'Dollars', currency: 'USD', goal: null, archived: false })
    await saveRecord('savings', { name: 'Bank', currency: 'IQD', goal: null, archived: false })
    await had('lent', 100, { currency: 'USD' })
    person()
    await tap('Ali paid me back')
    await sheet()
    const places = () => within(screen.getByLabelText('Added to')).getAllByRole('option').map((o) => o.textContent)
    expect(places()).toEqual(['Everyday money', 'Bank', 'Dollars', 'Already counted'])
    await userEvent.selectOptions(screen.getByLabelText('Added to'), 'Dollars')
    await userEvent.click(screen.getByRole('radio', { name: 'Paid in dinars' }))
    expect(places()).toEqual(['Everyday money', 'Bank', 'Already counted'])
    expect(screen.getByLabelText('Added to')).toHaveValue('everyday')
    expect(screen.getByLabelText('Dinars handed over')).toHaveValue('131,000')
    await fill('Dinars handed over', '65500')
    expect(screen.getByLabelText('Dollars this clears')).toHaveValue('50.00')
    await fill('Dinars handed over', '150000')
    await fill('Dollars this clears', '100')
    expect(sentence()).toHaveTextContent('Ali paid you back $100.00 with 150,000 IQD. Everyday money goes up by 150,000 IQD. You will be settled with Ali.')
    await tap('Save')
    await closed()
    expect(await left('Ali', 'USD')).toBe(0)
    expect((await kept())[1]).toMatchObject({ amount: 100, currency: 'USD', amount_iqd: 150_000, fx_rate: 1500, paid_from: 'everyday' })
  })

  test('dinars paid in dollars are saved as the dinars they clear', async () => {
    saveSettings({ usdToIqd: 1310 })
    await had('lent', 131_000)
    person()
    await tap('Ali paid me back')
    await sheet()
    await userEvent.click(screen.getByRole('radio', { name: 'Paid in dollars' }))
    await fill('Dollars handed over', '50')
    expect(screen.getByLabelText('Dinars this clears')).toHaveValue('65,500')
    await tap('Save')
    await closed()
    expect((await kept())[1]).toMatchObject({ amount: 65_500, currency: 'IQD', note: 'Paid with $50.00' })
    expect(await left()).toBe(65_500)
  })
})

describe('letting go', () => {
  test('asks once, and moves no money', async () => {
    await had('lent', 30_000)
    person()
    await tap('Let it go')
    const box = within(await sheet())
    expect(box.getByRole('group', { name: 'Question' })).toHaveTextContent("Let Ali off 30,000 IQD? No money moves, and Ali won't owe you anything.")
    await userEvent.click(box.getByRole('button', { name: 'Let it go' }))
    await saved('Saved · You let Ali off')
    expect((await kept())[1]).toMatchObject({ type: 'got_back', let_go: true, paid_from: '', amount: 30_000, date: TODAY })
    expect(await left()).toBe(0)
    await tap('Undo')
    await waitFor(async () => expect(await left()).toBe(30_000))
  })

  test('with both currencies, one or both', async () => {
    await had('lent', 30_000)
    await had('lent', 10, { currency: 'USD' })
    person()
    await userEvent.click((await screen.findAllByRole('button', { name: 'Let it go' }))[0])
    const box = within(await sheet())
    const question = () => box.getByRole('group', { name: 'Question' })
    expect(question()).toHaveTextContent('Let Ali off 30,000 IQD? No money moves, and Ali will still owe you $10.00.')
    await userEvent.click(box.getByRole('radio', { name: 'Both' }))
    expect(question()).toHaveTextContent("Let Ali off 30,000 IQD and $10.00? No money moves, and Ali won't owe you anything.")
    await userEvent.click(box.getByRole('button', { name: 'Let it go' }))
    await closed()
    expect([await left(), await left('Ali', 'USD')]).toEqual([0, 0])
  })

  test('when he owes, they let him off', async () => {
    await had('borrowed', 30_000)
    person()
    await tap('Ali let me off')
    const box = within(await sheet())
    expect(box.getByRole('group', { name: 'Question' })).toHaveTextContent("Ali let you off 30,000 IQD? No money moves, and you won't owe Ali anything.")
    await userEvent.click(box.getByRole('button', { name: 'Ali let me off' }))
    await closed()
    expect((await kept())[1]).toMatchObject({ type: 'paid_back', let_go: true })
    expect(await left()).toBe(0)
  })
})

describe('renaming', () => {
  test('changes every row and stays on the person', async () => {
    await had('lent', 1000)
    await had('lent', 10, { currency: 'USD' })
    person()
    await tap('Rename')
    await fill('Name', 'Ali Hassan')
    await tap('Save')
    expect(await screen.findByRole('heading', { level: 1, name: 'Ali Hassan' })).toBeInTheDocument()
    expect(await screen.findAllByLabelText('What is left')).toHaveLength(2)
    await saved('Renamed')
    expect((await kept()).map((d) => d.person)).toEqual(['Ali Hassan', 'Ali Hassan'])
    expect(pushPending).toHaveBeenCalled()
  })

  test('only another spelling isn\'t asked about', async () => {
    await had('lent', 1000, { person: 'ali' })
    person()
    await tap('Rename')
    await fill('Name', 'Ali')
    await tap('Save')
    expect(await screen.findByRole('heading', { level: 1, name: 'Ali' })).toBeInTheDocument()
    await saved('Renamed')
  })

  test('to someone he has asks before joining the two', async () => {
    await had('lent', 1000)
    await had('borrowed', 400, { person: 'Sara' })
    person('Sara')
    await tap('Rename')
    await fill('Name', 'ALI')
    await tap('Save')
    expect(await screen.findByRole('group', { name: 'Question' })).toHaveTextContent('You already have Ali. Join the two?')
    await tap('Keep apart')
    expect((await kept()).map((d) => d.person)).toEqual(['Ali', 'Sara'])
    await tap('Save')
    await tap('Join them')
    await closed()
    expect(await screen.findByRole('heading', { level: 1, name: 'Ali' })).toBeInTheDocument()
    expect(await left()).toBe(600)
    expect((await kept()).map((d) => d.person)).toEqual(['Ali', 'Ali'])
  })
})

describe('changing and deleting an entry', () => {
  const openRow = async (name: RegExp) => { await userEvent.click(within(await screen.findByRole('list', { name: 'History' })).getByRole('button', { name })); return sheet() }

  test('editing says what changes, and Undo puts it back', async () => {
    const first = await had('lent', 20_000, { due: '2026-12-25', note: 'Taxi' })
    person()
    expect(await openRow(/You lent/)).toHaveAccessibleName('Edit: Lent to Ali')
    expect(screen.getByLabelText('Day to be paid back')).toHaveValue('2026-12-25')
    await fill('Amount', '30000')
    expect(sentence()).toHaveTextContent('You lent Ali 30,000 IQD. Everyday money goes down by 10,000. Ali will owe you 30,000 IQD.')
    await tap('Save')
    await closed()
    expect(await kept()).toMatchObject([{ id: first.id, amount: 30_000, due: '2026-12-25', note: 'Taxi', created_at: first.created_at }])
    await tap('Undo')
    await screen.findByText('Changed back')
    expect(await kept()).toMatchObject([{ id: first.id, amount: 20_000 }])
  })

  test('a debt saved the wrong way round is turned in one tap', async () => {
    await had('got_back', 20_000)
    person()
    await openRow(/Ali paid you back/)
    await userEvent.click(screen.getByRole('radio', { name: 'I paid them back' }))
    await tap('It was an older debt')
    await closed()
    expect(await left()).toBe(0)
  })

  test('Delete takes it away at once, with Undo', async () => {
    const first = await had('lent', 20_000)
    person()
    await openRow(/You lent/)
    await tap('Delete')
    await saved('Deleted · Lent to Ali · 20,000 IQD')
    expect(await screen.findByText(/There is nothing here about/)).toBeInTheDocument()
    expect(await db.debts.get(first.id)).toMatchObject({ deleted: true, sync_status: 'pending' })
    await tap('Undo')
    await screen.findByText('Put back')
    expect(await db.debts.get(first.id)).toMatchObject({ deleted: false, created_at: first.created_at, sync_status: 'pending' })
    expect(await screen.findByLabelText('What is left')).toHaveTextContent('Ali owes you20,000 IQD')
  })

  test('a deletion that turns who owes whom around is asked about', async () => {
    await had('lent', 20_000)
    await had('got_back', 20_000)
    person()
    await openRow(/You lent/)
    await tap('Delete')
    expect(await screen.findByRole('group', { name: 'Question' })).toHaveTextContent("Without this, you'd owe Ali 20,000 IQD. Delete it?")
    fireEvent.submit(document.querySelector('form')!) // Return answers nothing
    await tap('Keep it')
    expect(await kept()).toHaveLength(2)
    await tap('Delete')
    await tap('Delete it')
    await closed()
    expect(await left()).toBe(-20_000)
  })
})
