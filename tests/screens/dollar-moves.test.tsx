import 'fake-indexeddb/auto'
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { saveRecord } from '../../src/db/records'
import type { SavingsPlace } from '../../src/domain/types'
import { loadSettings, saveSettings } from '../../src/settings'
import { potsNow } from '../money/money-now'
import { renderAt } from './helpers'

vi.mock('../../src/sync/sync', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  pushPending: vi.fn(async () => ({ pushed: 0, failed: 0 })),
}))

let bank: SavingsPlace, safe: SavingsPlace
beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-08T12:00:00+03:00'))
  saveSettings({ usdToIqd: 1520 })
  bank = await saveRecord('savings', { name: 'Dollars', currency: 'USD', goal: null, archived: false })
  safe = await saveRecord('savings', { name: 'Safe', currency: 'IQD', goal: null, archived: false })
  await saveRecord('income', { date: '2026-12-01', amount: 2_000_000, currency: 'IQD', fx_rate: 1, amount_iqd: 2_000_000, note: 'Salary' })
})
afterEach(() => { vi.useRealTimers() })

const amount = () => screen.getByLabelText('Amount')
const paid = () => screen.getByLabelText('You paid')
const got = () => screen.getByLabelText('You got')
const tick = () => screen.queryByRole('checkbox', { name: /as the rate from now on$/ })
const zeros = () => userEvent.click(screen.getByRole('button', { name: 'Add three zeros' }))
/** The first tap on a field selects what is in it, but a second one doesn't: that is said here in any case. */
const over = async (field: HTMLElement, text: string) => { await userEvent.click(field); await userEvent.keyboard(`{Control>}a{/Control}${text}`) }
const clear = (field: HTMLElement) => over(field, '{Backspace}')
const moves = async () => (await db.moves.toArray()).filter((m) => !m.deleted)

const forms = [
  { form: 'Move on Home', button: 'Add', open: async () => {
    renderAt('/')
    await userEvent.click(await screen.findByRole('button', { name: 'Move' }))
    await userEvent.selectOptions(await screen.findByLabelText('Savings place'), 'Dollars (USD)')
  } },
  { form: 'Move money on Savings', button: 'Move', open: async () => {
    renderAt('/savings')
    const card = (await screen.findByRole('heading', { name: 'Dollars' })).closest('li')!
    await userEvent.click(within(card).getByRole('button', { name: 'Move money' }))
    await screen.findByRole('dialog', { name: 'Move money' })
  } },
]

describe.each(forms)('$form', ({ button, open }) => {
  const add = () => screen.getByRole('button', { name: button })
  const save = async () => { await userEvent.click(add()); await screen.findByText('Saved') }

  test('the dinars follow the dollars at the rate in Settings, and left alone they are saved as ever', async () => {
    await open()
    expect(paid()).toHaveValue('')
    expect(screen.getByText('152,000 IQD for $100')).toBeInTheDocument()
    expect(add()).toBeDisabled()
    await over(amount(), '5')
    expect(paid()).toHaveValue('7,600')
    await userEvent.keyboard('00')
    expect(paid()).toHaveValue('760,000')
    await userEvent.click(paid()) // looking isn't changing
    await over(amount(), '33.')
    expect(paid()).toHaveValue('50,160')
    await userEvent.keyboard('33')
    expect(paid()).toHaveValue('50,662')
    expect(screen.getByText('152,000 IQD for $100')).toBeInTheDocument()
    expect(tick()).toBeNull()
    await save()
    expect(await moves()).toEqual([expect.objectContaining({ type: 'to_savings', savings_id: bank.id, amount: 33.33, currency: 'USD', fx_rate: 1520, amount_iqd: 50_662, date: '2026-12-08' })])
  })

  test('the dinars he typed are what leaves everyday money, and they stay when the dollars change', async () => {
    await open()
    await over(amount(), '50')
    await over(paid(), '840')
    await zeros()
    expect(paid()).toHaveValue('840,000')
    await over(amount(), '500')
    expect(paid()).toHaveValue('840,000')
    expect(screen.getByText('168,000 IQD for $100')).toBeInTheDocument()
    await save()
    expect(await moves()).toEqual([expect.objectContaining({ type: 'to_savings', amount: 500, fx_rate: 1680, amount_iqd: 840_000 })])
    expect(await potsNow()).toEqual({ everyday: 1_160_000, [bank.id]: 500, [safe.id]: 0 })
    expect(loadSettings().usdToIqd).toBe(1520)
  })

  test('coming back it is what he got, and turning the move round keeps what he typed', async () => {
    await open()
    await over(amount(), '200.50')
    await over(paid(), '335000')
    await userEvent.click(screen.getByRole('radio', { name: 'From savings' }))
    expect(screen.queryByLabelText('You paid')).toBeNull()
    expect(got()).toHaveValue('335,000')
    expect(screen.getByText('167,082 IQD for $100')).toBeInTheDocument()
    await save()
    expect(await moves()).toEqual([expect.objectContaining({ type: 'from_savings', amount: 200.5, fx_rate: 335_000 / 200.5, amount_iqd: 335_000 })])
    expect(await potsNow()).toEqual({ everyday: 2_335_000, [bank.id]: -200.5, [safe.id]: 0 })
  })

  test('cleared, it can be typed again, and left empty it follows the dollars again', async () => {
    await open()
    await over(amount(), '500')
    await over(paid(), '840000')
    await clear(paid())
    expect(paid()).toHaveValue('')
    expect(add()).toBeDisabled()
    expect(screen.queryByText(/for \$100/)).toBeNull()
    // The tap that leaves the field doesn't add the move with a figure he hasn't seen.
    await userEvent.click(add())
    expect(paid()).toHaveValue('')
    await waitFor(() => expect(paid()).toHaveValue('760,000'))
    expect(await moves()).toEqual([])
    await over(amount(), '100')
    expect(paid()).toHaveValue('152,000')

    await clear(paid())
    await userEvent.keyboard('167500')
    await save()
    expect(await moves()).toEqual([expect.objectContaining({ amount: 100, fx_rate: 1675, amount_iqd: 167_500 })])
  })

  test('without a rate in Settings the field is empty at first, and the typed dinars are enough', async () => {
    saveSettings({ usdToIqd: null })
    await open()
    expect(screen.queryByText('Set the USD → IQD rate in Settings first')).toBeNull()
    await over(amount(), '500')
    expect(paid()).toHaveValue('')
    expect(add()).toBeDisabled()
    await over(paid(), '840000')
    expect(screen.getByText('168,000 IQD for $100')).toBeInTheDocument()
    expect(tick()).not.toBeChecked()
    await save()
    expect(await moves()).toEqual([expect.objectContaining({ amount: 500, fx_rate: 1680, amount_iqd: 840_000 })])
    expect(loadSettings().usdToIqd).toBeNull()
  })

  test.each([
    ['84000', '84,000', 84_000], ['8400000', '8,400,000', 8_400_000], ['840', '840', 840],
  ])('%s for 500 dollars is asked about first, and one tap makes it 840,000', async (typed, shown, iqd) => {
    await open()
    await over(amount(), '500')
    await over(paid(), typed)
    expect(add()).toBeDisabled() // at once, though the question waits for a pause
    expect(tick()).toBeNull()
    const question = await screen.findByRole('group', { name: 'Unusual price' })
    expect(question).toHaveTextContent(`Is ${shown} IQD right for $500.00?`)
    await userEvent.keyboard('{Enter}')
    expect(await moves()).toEqual([])
    await userEvent.click(within(question).getByRole('button', { name: '840,000 IQD' }))
    expect(paid()).toHaveValue('840,000')
    expect(screen.queryByRole('group', { name: 'Unusual price' })).toBeNull()
    expect(add()).toBeEnabled()

    // Or it was right after all. Another figure is asked about again.
    await over(paid(), typed)
    await userEvent.click(await screen.findByRole('button', { name: `Keep ${shown} IQD` }))
    expect(screen.queryByRole('group', { name: 'Unusual price' })).toBeNull()
    await over(paid(), '100000')
    await screen.findByRole('group', { name: 'Unusual price' })
    await over(paid(), typed)
    await save()
    expect(await moves()).toEqual([expect.objectContaining({ amount: 500, amount_iqd: iqd })])
  })

  test('a far-off price that no zeros explain can only be kept or typed again', async () => {
    await open()
    await over(amount(), '500')
    await over(paid(), '480000')
    const question = await screen.findByRole('group', { name: 'Unusual price' })
    expect(within(question).getAllByRole('button').map((b) => b.textContent)).toEqual(['Keep 480,000 IQD'])
    await over(paid(), '780000')
    expect(screen.queryByRole('group', { name: 'Unusual price' })).toBeNull()
    expect(add()).toBeEnabled()
  })

  test('the tick is off, says the price as a rate, and saves it with the move; Undo leaves the rate', async () => {
    await open()
    await over(amount(), '300')
    await over(paid(), '458000') // 0.4% more
    expect(tick()).toBeNull()
    await over(paid(), '505000')
    expect(tick()).not.toBeChecked()
    expect(tick()).toHaveAccessibleName('Use 1,683.33 as the rate from now on')
    await userEvent.click(tick()!)
    expect(loadSettings().usdToIqd).toBe(1520) // not before the move is saved
    await over(paid(), '504000')
    expect(tick()).toHaveAccessibleName('Use 1,680 as the rate from now on')
    expect(tick()).not.toBeChecked() // that was for another price
    await userEvent.click(tick()!)
    vi.setSystemTime(new Date('2026-12-09T12:00:00+03:00'))
    await save()
    expect(loadSettings()).toMatchObject({ usdToIqd: 1680, rateSetOn: '2026-12-09' })
    expect(await potsNow()).toEqual({ everyday: 1_496_000, [bank.id]: 300, [safe.id]: 0 })

    await userEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await screen.findByText('Removed')
    expect(await potsNow()).toEqual({ everyday: 2_000_000, [bank.id]: 0, [safe.id]: 0 })
    expect(loadSettings().usdToIqd).toBe(1680)
  })

  test('a tick taken off again leaves the rate alone', async () => {
    await open()
    await over(amount(), '500')
    await over(paid(), '840000')
    await userEvent.click(tick()!)
    await userEvent.click(tick()!)
    await save()
    expect(loadSettings().usdToIqd).toBe(1520)
  })
})

test('between a dinar and a dollar place the field comes and goes, and what he paid isn\'t carried along', async () => {
  const travel = await saveRecord('savings', { name: 'Travel', currency: 'USD', goal: null, archived: false })
  await forms[0].open()
  const place = screen.getByLabelText('Savings place')
  await over(amount(), '12.50')
  await over(paid(), '21000')
  await userEvent.selectOptions(place, 'Travel (USD)') // the same dollars in another place: he paid the same
  expect([(amount() as HTMLInputElement).value, (paid() as HTMLInputElement).value]).toEqual(['12.50', '21,000'])

  await userEvent.selectOptions(place, 'Safe (IQD)')
  expect(screen.queryByLabelText('You paid')).toBeNull()
  expect(screen.queryByText(/for \$100/)).toBeNull()
  expect(amount()).toHaveValue('12') // not 12,500
  await over(amount(), '50000')
  await userEvent.click(screen.getByRole('button', { name: 'Add' }))
  await screen.findByText('Saved')
  expect(await moves()).toEqual([expect.objectContaining({ savings_id: safe.id, amount: 50_000, currency: 'IQD', fx_rate: 1, amount_iqd: 50_000 })])

  await userEvent.selectOptions(screen.getByLabelText('Savings place'), 'Travel (USD)')
  await over(amount(), '10')
  expect(paid()).toHaveValue('15,200')
  await userEvent.click(screen.getByRole('button', { name: 'Add' }))
  await waitFor(async () => expect(await moves()).toHaveLength(2))
  expect((await moves()).find((m) => m.savings_id === travel.id)).toMatchObject({ amount: 10, fx_rate: 1520, amount_iqd: 15_200 })
})

test('after Add the form on Home starts afresh: the next dollars are at the rate in Settings again', async () => {
  await forms[0].open()
  await over(amount(), '500')
  await over(paid(), '840000')
  await userEvent.click(tick()!)
  await userEvent.click(screen.getByRole('button', { name: 'Add' }))
  await waitFor(() => expect(amount()).toHaveValue(''))
  expect(paid()).toHaveValue('')
  expect(screen.getByText('168,000 IQD for $100')).toBeInTheDocument() // the rate he ticked
  await over(amount(), '100')
  expect(paid()).toHaveValue('168,000')
  expect(tick()).toBeNull()
})

test('a rate that is set while the form is open fills the field, unless he typed in it', async () => {
  saveSettings({ usdToIqd: null })
  await forms[0].open()
  await over(amount(), '500')
  saveSettings({ usdToIqd: 1500 })
  await waitFor(() => expect(paid()).toHaveValue('750,000'))
  await over(paid(), '800000')
  saveSettings({ usdToIqd: 1520 })
  await screen.findByText('160,000 IQD for $100')
  expect(paid()).toHaveValue('800,000')
})

test('once dinars are typed on Savings, a tap beside the sheet doesn\'t throw them away', async () => {
  await forms[1].open()
  await over(paid(), '840000')
  const sheet = screen.getByRole('dialog', { name: 'Move money' })
  await userEvent.click(sheet.parentElement!)
  expect(paid()).toHaveValue('840,000')
})

test('without a rate a balance update in dollars still asks for it', async () => {
  saveSettings({ usdToIqd: null })
  renderAt('/savings')
  const card = (await screen.findByRole('heading', { name: 'Dollars' })).closest('li')!
  await userEvent.click(within(card).getByRole('button', { name: 'Update balance' }))
  await userEvent.type(screen.getByLabelText('Actual balance'), '500')
  await userEvent.click(screen.getByRole('button', { name: 'Save balance' }))
  expect(await screen.findByText('Set the USD → IQD rate in Settings first')).toBeInTheDocument()
  expect(await db.moves.count()).toBe(0)
})

test('History shows both sides of the move, finds it by either, and deleting it gives both back', async () => {
  await forms[0].open()
  await over(amount(), '500')
  await over(paid(), '840000')
  await userEvent.click(screen.getByRole('button', { name: 'Add' }))
  await screen.findByText('Saved')
  saveSettings({ usdToIqd: 1300 })
  cleanup()
  renderAt('/history')
  const name = 'To Dollars, $500.00, 840,000 IQD, Moved to savings, waiting to sync'
  expect(await screen.findByRole('button', { name })).toHaveTextContent('$500.00840,000 IQD')
  for (const words of ['840,000', '$500']) {
    await userEvent.clear(screen.getByRole('searchbox'))
    await userEvent.type(screen.getByRole('searchbox'), words)
    expect(await screen.findByRole('button', { name })).toBeInTheDocument()
  }
  await userEvent.click(screen.getByRole('button', { name }))
  const sheet = await screen.findByRole('dialog', { name: 'Move' })
  expect(sheet).toHaveTextContent('$500.00840,000 IQD')
  await userEvent.click(within(sheet).getByRole('button', { name: 'Delete' }))
  await screen.findByText('Deleted')
  expect(await potsNow()).toEqual({ everyday: 2_000_000, [bank.id]: 0, [safe.id]: 0 })
  await userEvent.click(screen.getByRole('button', { name: 'Undo' }))
  await screen.findByText('Restored')
  expect(await potsNow()).toEqual({ everyday: 1_160_000, [bank.id]: 500, [safe.id]: 0 })
})
