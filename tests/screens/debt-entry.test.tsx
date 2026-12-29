import 'fake-indexeddb/auto'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { saveRecord } from '../../src/db/records'
import type { DebtType } from '../../src/domain/types'
import { parseDebtText } from '../../src/entry/parseDebt'
import { saveDebt } from '../../src/money/debt-actions'
import { type DebtInput, personBalances, personKey } from '../../src/money/debts'
import { RATE_MESSAGE } from '../../src/money/moves'
import { DebtEntry } from '../../src/screens/components/DebtEntry'
import { DebtRow } from '../../src/screens/components/DebtRows'
import { ToastHost } from '../../src/screens/components/Toast'
import { saveSettings } from '../../src/settings'
import { pushPending } from '../../src/sync/sync'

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

const onSaved = vi.fn()
const entry = (text: string) => <MemoryRouter><DebtEntry draft={parseDebtText(text, { today: TODAY })!} rested onSaved={onSaved} /><ToastHost /></MemoryRouter>
/** Types a sentence in the box, and waits for it to be said back. */
async function type(text: string) {
  onSaved.mockClear()
  const view = render(entry(text))
  await screen.findByRole('group', { name: 'Debt' })
  return { retype: (next: string) => view.rerender(entry(next)) }
}
const sentence = () => document.querySelector('[aria-live="polite"]')
const tap = async (name: string | RegExp) => userEvent.click(await screen.findByRole('button', { name }))
const added = () => waitFor(() => expect(onSaved).toHaveBeenCalledOnce())

describe('a debt typed in the entry box', () => {
  test('is said back with its result, then added with Undo', async () => {
    await had('lent', 50_000)
    await type('I lent Ali 20,000')
    expect(sentence()).toHaveTextContent('You lent Ali 20,000 IQD. Everyday money goes down by 20,000. Ali will owe you 70,000 IQD in all.')
    expect(within(sentence() as HTMLElement).getByText('70,000 IQD')).toHaveClass('amount')
    await tap('Add')
    await added()
    expect(screen.getByRole('status')).toHaveTextContent('Saved · Lent to Ali · 20,000 IQD')
    expect(await left()).toBe(70_000)
    expect(pushPending).toHaveBeenCalled()
    await tap('Undo')
    await screen.findByText('Removed')
    expect(await left()).toBe(50_000)
  })

  test('shows the date, due date and note it read', async () => {
    await type('Yesterday I lent Ali 20,000 for lunch until 5 January')
    expect(screen.getByLabelText('Also read')).toHaveTextContent('Yesterday · Due Tue 5 Jan · Lunch')
    await tap('Add')
    await added()
    expect((await kept())[0]).toMatchObject({ date: '2026-12-17', due: '2027-01-05', note: 'Lunch' })
  })

  test.each<[string, string, DebtType]>([
    ['I lent Ali 20,000', 'You borrowed 20,000 IQD from Ali.', 'borrowed'],
    ['I borrowed 20,000 from Ali', 'You lent Ali 20,000 IQD.', 'lent'],
    ['Ali paid me back 20,000', 'You paid Ali back 20,000 IQD.', 'paid_back'],
    ['I paid Ali back 20,000', 'Ali paid you back 20,000 IQD.', 'got_back'],
  ])('Swap turns “%s” around', async (text, turned, saved) => {
    if (saved === 'paid_back') await had('borrowed', 90_000)
    if (saved === 'got_back') await had('lent', 90_000)
    await type(text)
    await tap(/Swap/)
    expect(sentence()).toHaveTextContent(turned)
    await tap('Add')
    await added()
    expect((await kept()).at(-1)!.type).toBe(saved)
  })

  test('Swap twice is as it was, and another sentence starts afresh', async () => {
    const { retype } = await type('I lent Ali 20,000')
    await tap(/Swap/)
    await tap(/Swap/)
    expect(sentence()).toHaveTextContent('You lent Ali')
    await tap(/Swap/)
    retype('I lent Sara 20,000')
    await waitFor(() => expect(sentence()).toHaveTextContent('You lent Sara'))
  })

  test('a debt that is already there moves no money, unless he hands it over now', async () => {
    await type('Ali owes me 50,000')
    expect(sentence()).toHaveTextContent("Ali owes you 50,000 IQD. Everyday money doesn't change.")
    await tap("I'm handing it over now")
    expect(sentence()).toHaveTextContent('You lent Ali 50,000 IQD. Everyday money goes down by 50,000.')
    await tap('Add')
    await added()
    expect((await kept())[0]).toMatchObject({ type: 'lent', paid_from: 'everyday' })
  })

  test('added as already there, it has no money moved', async () => {
    await type('I owe Ali 50,000')
    expect(screen.getByRole('button', { name: "I'm getting it now" })).toBeInTheDocument()
    await tap('Add')
    await added()
    expect((await kept())[0]).toMatchObject({ type: 'borrowed', paid_from: '' })
  })

  test('uses the spelling he has for a person', async () => {
    await had('lent', 1000, { person: 'Ali Hassan' })
    await type('i lent ali hassan 5000')
    expect(sentence()).toHaveTextContent('You lent Ali Hassan 5,000 IQD.')
    await tap('Add')
    await added()
    expect((await kept()).map((d) => d.person)).toEqual(['Ali Hassan', 'Ali Hassan'])
  })

  test('a small amount is asked about, for that amount only', async () => {
    const { retype } = await type('I lent Ali 20')
    expect(screen.queryByRole('button', { name: 'Add' })).toBeNull()
    await tap('Keep 20 IQD')
    expect(screen.getByRole('button', { name: 'Add' })).toBeEnabled()
    retype('I lent Ali 25')
    await tap('25,000 IQD')
    expect(sentence()).toHaveTextContent('You lent Ali 25,000 IQD.')
    await tap('Add')
    await added()
    expect((await kept())[0].amount).toBe(25_000)
  })

  test('dinars read as thousands stay as typed once they are dollars', async () => {
    saveSettings({ usdToIqd: 1310 })
    const { retype } = await type('I lent Ali 25')
    await tap('25,000 IQD')
    retype('I lent Ali $25')
    await waitFor(() => expect(sentence()).toHaveTextContent('You lent Ali $25.00.'))
    await tap('Add')
    await added()
    expect(await kept()).toMatchObject([{ amount: 25, currency: 'USD' }])
  })

  test('paid too much: the same question as in the form', async () => {
    await had('lent', 20_000)
    await type('Ali paid me back 25,000')
    expect(screen.getByRole('group', { name: 'Question' })).toHaveTextContent('Ali owed you 20,000 and gave you 25,000.')
    expect(screen.getByRole('button', { name: 'I owe Ali 5,000' })).toBeInTheDocument()
    await tap('Mine to keep')
    await added()
    expect(await left()).toBe(0)
  })

  test('nothing owed: an older debt is added before the payback, or the money is owed back', async () => {
    await type('Ali paid me back 25,000')
    expect(screen.getByRole('group', { name: 'Question' })).toHaveTextContent("There's no debt from Ali here.")
    await tap('It was an older debt')
    await added()
    expect(await kept()).toMatchObject([{ type: 'lent', amount: 25_000, paid_from: '' }, { type: 'got_back', amount: 25_000, paid_from: 'everyday' }])
    expect(await left()).toBe(0)
    await tap('Undo')
    await screen.findByText('Removed')
    expect(await kept()).toHaveLength(0)
    await tap('I owe Ali this now')
    await waitFor(async () => expect(await left()).toBe(-25_000))
  })

  test('dinars for a debt in dollars say how many dollars they clear', async () => {
    saveSettings({ usdToIqd: 1310 })
    await had('lent', 100, { currency: 'USD' })
    await type('Ali paid me back 65,500')
    expect(screen.getByText(/How much do/)).toHaveTextContent('Ali owes you $100.00. How much do these 65,500 IQD clear?')
    expect(screen.getByLabelText('Dollars this clears')).toHaveValue('50.00')
    await tap('Add')
    await added()
    expect((await kept())[1]).toMatchObject({ amount: 50, currency: 'USD', amount_iqd: 65_500 })
    expect(await left('Ali', 'USD')).toBe(50)
  })

  test('Return in the amount they clear adds it, but answers no question', async () => {
    saveSettings({ usdToIqd: 1310 })
    await had('lent', 100, { currency: 'USD' })
    await type('Ali paid me back 131,000')
    const clears = screen.getByLabelText('Dollars this clears')
    await userEvent.clear(clears)
    await userEvent.type(clears, '120{Enter}')
    expect(screen.getByRole('group', { name: 'Question' })).toHaveTextContent('Ali owed you $100.00 and gave you $120.00.')
    expect(await kept()).toHaveLength(1)
    await userEvent.clear(clears)
    await userEvent.type(clears, '90{Enter}{Enter}')
    await added()
    expect((await kept()).map((d) => [d.type, d.amount])).toEqual([['lent', 100], ['got_back', 90]])
  })

  test('or are for something else', async () => {
    saveSettings({ usdToIqd: 1310 })
    await had('lent', 100, { currency: 'USD' })
    await type('Ali paid me back 65,500')
    await tap("It's for something else")
    expect(screen.queryByLabelText('Dollars this clears')).toBeNull()
    expect(screen.getByRole('group', { name: 'Question' })).toHaveTextContent("There's no debt from Ali here.")
  })

  test('dollars need the rate from Settings', async () => {
    await type('I lent Ali $50')
    expect(screen.getByRole('alert')).toHaveTextContent(RATE_MESSAGE)
    expect(within(screen.getByRole('alert')).getByRole('link')).toHaveAttribute('href', '/settings')
    expect(screen.getByRole('button', { name: 'Add' })).toBeDisabled()
  })

  test('a day before his last correction is already counted, unless he says otherwise', async () => {
    await saveRecord('moves', { date: TODAY, type: 'update', savings_id: null, amount: 1, currency: 'IQD', fx_rate: 1, amount_iqd: 1, note: '' })
    await type('Yesterday I lent Ali 20,000')
    expect(screen.getByText('You corrected your everyday money on 18 Dec, after this, so it is already counted.')).toBeInTheDocument()
    expect(sentence()).toHaveTextContent("Everyday money doesn't change.")
    await tap('Take it from everyday money')
    expect(sentence()).toHaveTextContent('Everyday money goes down by 20,000.')
    await tap("It's already counted")
    await tap('Add')
    await added()
    expect((await kept())[0].paid_from).toBe('')
  })
})

describe('a debt among other rows', () => {
  test('DebtRow says all six ways, with the note or how the money moved', async () => {
    const rows = [
      await had('lent', 1000, { note: 'Taxi' }), await had('borrowed', 2000), await had('got_back', 3000, { paid_from: '' }), await had('paid_back', 10, { currency: 'USD' }),
      await had('got_back', 5000, { paid_from: '', let_go: true }), await had('paid_back', 6000, { paid_from: '', let_go: true }),
    ].map((d) => ({ ...d, sync_status: 'synced' as const }))
    const onOpen = vi.fn()
    render(<>{rows.map((d) => <DebtRow key={d.id} debt={d} places={[]} onOpen={() => onOpen(d.type)} />)}</>)
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual([
      'ALent to AliTaxi1,000', 'ABorrowed from AliTo everyday2,000', 'AAli paid you backAlready counted3,000', 'APaid Ali backFrom everyday$10.0013,100 IQD',
      'AYou let Ali offNo money moved5,000', 'AAli let you offNo money moved6,000',
    ])
    await tap(/Lent to Ali/)
    expect(onOpen).toHaveBeenCalledWith('lent')
    for (const amount of ['1,000', '$10.00', '13,100 IQD']) expect(screen.getByText(amount)).toHaveClass('amount')
  })
})
