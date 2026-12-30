import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { deleteRecord, type NewRecord, saveRecord } from '../../src/db/records'
import { saveReceipt } from '../../src/db/repo'
import { completeDraft } from '../../src/domain/validate'
import { rateAge, usesDollars } from '../../src/money/rate-age'
import { loadSettings, saveSettings } from '../../src/settings'

const TODAY = '2026-12-30'

describe('rateAge', () => {
  test('is old from the 31st day on', () => {
    expect(rateAge({ usdToIqd: 1310, rateSetOn: '2026-12-30' }, TODAY)).toEqual({ setOn: '2026-12-30', days: 0, old: false })
    expect(rateAge({ usdToIqd: 1310, rateSetOn: '2026-11-30' }, TODAY)).toEqual({ setOn: '2026-11-30', days: 30, old: false })
    expect(rateAge({ usdToIqd: 1310, rateSetOn: '2026-11-29' }, TODAY)).toEqual({ setOn: '2026-11-29', days: 31, old: true })
  })
  test('without a day it is old only 30 days after that was noticed', () => {
    expect(rateAge({ usdToIqd: 1310 }, TODAY)).toEqual({ setOn: null, days: null, old: false })
    expect(rateAge({ usdToIqd: 1310, rateNoticedOn: '2026-11-30' }, TODAY)).toMatchObject({ setOn: null, old: false })
    expect(rateAge({ usdToIqd: 1310, rateNoticedOn: '2026-11-29' }, TODAY)).toMatchObject({ setOn: null, old: true })
  })
  test('there is no age without a rate, and a clock that was wrong makes none old', () => {
    expect(rateAge({ usdToIqd: null, rateSetOn: '2020-01-01' }, TODAY)).toBeNull()
    expect(rateAge({ usdToIqd: 1310, rateSetOn: '2027-03-01' }, TODAY)?.old).toBe(false)
  })
})

describe('the day the rate was saved', () => {
  test('is kept with every save of the rate, also of the same one, and with no other setting', () => {
    localStorage.clear()
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime(new Date('2026-11-12T12:00:00+03:00'))
      saveSettings({ usdToIqd: 1310 })
      expect(loadSettings().rateSetOn).toBe('2026-11-12')
      vi.setSystemTime(new Date('2026-12-30T12:00:00+03:00'))
      saveSettings({ hideAmounts: true })
      expect(loadSettings().rateSetOn).toBe('2026-11-12')
      saveSettings({ usdToIqd: 1310 })
      expect(loadSettings().rateSetOn).toBe('2026-12-30')
      saveSettings({ usdToIqd: null })
      expect(loadSettings().rateSetOn).toBeUndefined()
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('usesDollars', () => {
  beforeEach(async () => {
    await db.delete()
    await db.open()
  })
  const usd = { currency: 'USD', fx_rate: 1310 } as const
  const income = (date: string) => saveRecord('income', { ...usd, date, amount: 100, amount_iqd: 131000, note: '' })
  const bill: NewRecord<'recurring'> = {
    name: 'Hosting', category: 'Bills', amount: 5, varies: false, currency: 'USD', every_months: 1, due_day: 5, next_due: '2027-01-05', pay_from: 'everyday', active: true,
  }
  const debt = (type: 'lent' | 'got_back', amount: number) => saveRecord('debts', {
    ...usd, date: '2026-02-01', person: 'Ali', type, amount, amount_iqd: amount * 1310, due: null, paid_from: '', let_go: false, note: '',
  })
  const bought = (date: string) => saveReceipt(completeDraft({
    store: 'Shop', date, currency: 'USD', payment_method: 'card', receipt_total: null, warnings: [],
    items: [{ item: 'Cable', original_text: null, quantity: 1, unit: 'pc', unit_price: null, line_total: 8, category: 'Shopping' }],
  }, { today: date, currency: 'USD', payment_method: 'card' }), { source: 'manual', fx_rate: 1310 })

  test('no, for someone with dinars only', async () => {
    await saveRecord('savings', { name: 'Bank', currency: 'IQD', goal: null, archived: false })
    await saveRecord('income', { date: TODAY, amount: 5000, currency: 'IQD', fx_rate: 1, amount_iqd: 5000, note: '' })
    expect(await usesDollars(TODAY)).toBe(false)
  })
  test('a dollar place counts until it is archived', async () => {
    const place = await saveRecord('savings', { name: 'Dollars', currency: 'USD', goal: null, archived: false })
    expect(await usesDollars(TODAY)).toBe(true)
    await saveRecord('savings', { ...place, archived: true })
    expect(await usesDollars(TODAY)).toBe(false)
  })
  test('a dollar payment counts until it ends', async () => {
    const saved = await saveRecord('recurring', bill)
    expect(await usesDollars(TODAY)).toBe(true)
    await saveRecord('recurring', { ...saved, active: false })
    expect(await usesDollars(TODAY)).toBe(false)
  })
  test('a dollar debt counts while it is open', async () => {
    await debt('lent', 50)
    expect(await usesDollars(TODAY)).toBe(true)
    await debt('got_back', 50)
    expect(await usesDollars(TODAY)).toBe(false)
  })
  test('dollars spent or received count for 60 days, and not once deleted', async () => {
    await income('2026-10-30')
    await bought('2026-10-30')
    expect(await usesDollars(TODAY)).toBe(false)
    const { id } = await income('2026-10-31')
    expect(await usesDollars(TODAY)).toBe(true)
    await deleteRecord('income', id)
    expect(await usesDollars(TODAY)).toBe(false)
    await bought('2026-12-01')
    expect(await usesDollars(TODAY)).toBe(true)
  })
})
