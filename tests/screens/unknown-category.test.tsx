import 'fake-indexeddb/auto'
import { screen } from '@testing-library/react'
import { beforeEach, expect, test } from 'vitest'
import { db } from '../../src/db/db'
import { saveRecord } from '../../src/db/records'
import { saveReceipt } from '../../src/db/repo'
import type { Category } from '../../src/domain/types'
import { completeDraft } from '../../src/domain/validate'
import { localDate } from '../../src/domain/dates'
import { renderAt } from './helpers'

// The Sheet can be edited by hand, so a category that isn't one of the app's can come back from it.
const RESTAURANT = 'Restaurant' as Category

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  const today = localDate()
  const draft = completeDraft({
    store: 'Mazi', date: today, currency: 'IQD', payment_method: 'cash', receipt_total: null, warnings: [],
    items: [{ item: 'Kebab', original_text: null, quantity: 1, unit: 'pc', unit_price: null, line_total: 8000, category: 'Food' }],
  }, { today, currency: 'IQD', payment_method: 'cash' })
  await saveReceipt(draft, { source: 'manual', fx_rate: 1 })
  await db.items.toCollection().modify({ category: RESTAURANT })
  await saveRecord('recurring', {
    name: 'Club', category: RESTAURANT, amount: 45_000, varies: false, currency: 'IQD', every_months: 1, due_day: 17, next_due: today, pay_from: 'everyday', active: true,
  })
})

test.each([['/', 'Mazi'], ['/history', 'Mazi'], ['/payments', 'Club'], ['/insights', 'Restaurant'], ['/budgets', 'Budgets'], ['/money', 'Money']])('%s opens with a category the app does not know', async (path, text) => {
  renderAt(path)
  expect((await screen.findAllByText(text, undefined, { timeout: 5000 })).length).toBeGreaterThan(0)
})
