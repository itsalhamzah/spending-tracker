import { listRecords } from '../../src/db/records'
import { listReceipts, saveReceipt } from '../../src/db/repo'
import type { Currency, PaymentMethod } from '../../src/domain/types'
import { completeDraft } from '../../src/domain/validate'
import { computeBalances } from '../../src/money/balances'
import { loadSettings } from '../../src/settings'

/** The balances as the screens work them out from what is on the phone: everyday money as 'everyday', and each place by its id. */
export async function potsNow(): Promise<Record<string, number>> {
  const [receipts, income, moves, savings, debts] = await Promise.all([
    listReceipts(), listRecords('income'), listRecords('moves'), listRecords('savings'), listRecords('debts'),
  ])
  const b = computeBalances({ receipts, income, moves, savings, recurring: [], debts, today: '2026-12-30', usdToIqd: loadSettings().usdToIqd })
  return { everyday: b.everyday, ...Object.fromEntries(b.savings.map((s) => [s.place.id, s.balance])) }
}

/** Saves a purchase of one thing, new or (with an id) edited, as the entry box and Review do. */
export function buy(amount: number, date: string, over: { id?: string; item?: string; currency?: Currency; paid_from?: string; payment_method?: PaymentMethod } = {}) {
  const { id, item = 'Taxi', currency = 'IQD', paid_from, payment_method = 'cash' } = over
  const draft = completeDraft({ store: null, date, currency, payment_method, receipt_total: null, warnings: [],
    items: [{ item, original_text: null, quantity: 1, unit: 'pc', unit_price: amount, line_total: amount, category: 'Transport' }] }, { today: date, currency, payment_method })
  return saveReceipt(draft, { id, source: 'text', fx_rate: currency === 'USD' ? loadSettings().usdToIqd! : 1, paid_from })
}
