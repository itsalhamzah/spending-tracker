import 'fake-indexeddb/auto'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { saveRecord } from '../../src/db/records'
import { loadSettings, saveSettings } from '../../src/settings'
import { renderAt } from './helpers'

const day = (date: string) => vi.setSystemTime(new Date(`${date}T12:00:00+03:00`))
beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  vi.useFakeTimers({ toFake: ['Date'] })
  day('2026-11-12')
})
afterEach(() => { vi.useRealTimers() })

const dollarPlace = () => saveRecord('savings', { name: 'Dollars', currency: 'USD', goal: null, archived: false })
const field = () => screen.findByLabelText('USD → IQD rate')
/** Money is drawn, so a line about the rate would be there. */
const moneyShown = () => screen.findByRole('link', { name: /^Settings/ })

test('Settings shows the day the rate was set, and once it is old one tap says it is still right', async () => {
  const first = renderAt('/settings')
  await userEvent.type(await field(), '1,310')
  await userEvent.tab()
  expect(await screen.findByText('Set today')).toBeInTheDocument()
  first.unmount()

  day('2026-12-12')
  const second = renderAt('/settings')
  expect(await screen.findByText('Set 12 Nov')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /still/ })).toBeNull()
  second.unmount()

  day('2026-12-13')
  renderAt('/settings')
  expect(await screen.findByText('Set 12 Nov, 31 days ago')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: "It's still 1,310" }))
  expect(await screen.findByText('Set today')).toBeInTheDocument()
  expect(loadSettings()).toMatchObject({ usdToIqd: 1310, rateSetOn: '2026-12-13' })
  expect(screen.queryByRole('button', { name: /still/ })).toBeNull()
})

test('typing the same rate again counts as setting it, and only passing through the field does not', async () => {
  saveSettings({ usdToIqd: 1310 })
  day('2026-12-30')
  renderAt('/settings')
  await userEvent.click(await field())
  await userEvent.tab()
  expect(loadSettings().rateSetOn).toBe('2026-11-12')
  await userEvent.clear(await field())
  await userEvent.type(await field(), '1310')
  await userEvent.tab()
  expect(loadSettings()).toMatchObject({ usdToIqd: 1310, rateSetOn: '2026-12-30' })
})

test('Money says so to someone who uses dollars, and a tap goes to the rate without marking it as set', async () => {
  saveSettings({ usdToIqd: 1310 })
  await dollarPlace()
  day('2026-12-12')
  const fresh = renderAt('/money')
  await moneyShown()
  expect(screen.queryByRole('link', { name: /^Dollar rate/ })).toBeNull()
  fresh.unmount()

  day('2026-12-13')
  renderAt('/money')
  await userEvent.click(await screen.findByRole('link', { name: 'Dollar rate from 12 Nov. Still 1,310?' }))
  await waitFor(async () => expect(await field()).toHaveFocus())
  await userEvent.tab()
  expect(loadSettings().rateSetOn).toBe('2026-11-12')
})

test('Money is quiet about an old rate when no dollars are used', async () => {
  saveSettings({ usdToIqd: 1310 })
  day('2027-06-01')
  renderAt('/money')
  await moneyShown()
  expect(screen.queryByRole('link', { name: /^Dollar rate/ })).toBeNull()
})

test('a rate from before the day was kept: not known at first, and old 30 days later', async () => {
  localStorage.setItem('spending.settings', JSON.stringify({ usdToIqd: 1310 }))
  await dollarPlace()
  const money = renderAt('/money')
  await moneyShown()
  expect(screen.queryByRole('link', { name: /^Dollar rate/ })).toBeNull()
  money.unmount()
  const settings = renderAt('/settings')
  expect(await screen.findByText('Not known when it was set')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: "It's still 1,310" })).toBeInTheDocument()
  settings.unmount()

  day('2026-12-13')
  renderAt('/money')
  await userEvent.click(await screen.findByRole('link', { name: 'Dollar rate over 30 days old. Still 1,310?' }))
  expect(await screen.findByText('Set more than 30 days ago')).toBeInTheDocument()
})

test('without a rate there is no age', async () => {
  await dollarPlace()
  renderAt('/settings')
  await field()
  expect(screen.queryByText(/^Set |^Not known/)).toBeNull()
})
