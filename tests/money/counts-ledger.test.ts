import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { db } from '../../src/db/db'
import { deleteRecord, restoreRecord, saveRecord } from '../../src/db/records'
import { deleteReceipt, getReceipt, listReceipts, restoreReceipt } from '../../src/db/repo'
import { addDays, localDate } from '../../src/domain/dates'
import type { Currency, Debt, Income, Move, Receipt, Recurring, SavingsPlace } from '../../src/domain/types'
import { deleteDebt, saveDebt } from '../../src/money/debt-actions'
import { recordMove } from '../../src/money/moves'
import { moveOldPurchases, oldPurchases } from '../../src/money/old-purchases'
import { payRecurring, undoPayment } from '../../src/money/payments'
import { saveSettings } from '../../src/settings'
import { buy, potsNow } from './money-now'

/*
 * Long made-up histories, played on the app and written into a plain ledger beside it. The ledger knows nothing of moves of
 * type `update`: it keeps what was counted, and a balance is the last count and all that happened after it. Amounts are in
 * the smallest unit, whole dinars or cents, so nothing is rounded here.
 */

const HISTORIES = Number(process.env.HISTORIES ?? 12)
const STEPS = 60

interface Line { pot: string; amount: number }
interface Written { made: number; date: string; lines: Line[]; debt?: boolean }
interface Counted { made: number; date: string; pot: string; value: number }

class Ledger {
  made = 0
  entries = new Map<string, Written>()
  counts = new Map<string, Counted>()

  private after(e: Written, c: Counted) {
    if (e.debt && e.made > c.made) return true
    return e.date > c.date || (e.date === c.date && e.made > c.made)
  }
  private sum(pot: string, which: (e: Written) => boolean) {
    let sum = 0
    for (const e of this.entries.values()) if (which(e)) for (const l of e.lines) if (l.pot === pot) sum += l.amount
    return sum
  }
  countsOf(pot: string) {
    return [...this.counts].filter(([, c]) => c.pot === pot).sort(([, a], [, b]) => a.date.localeCompare(b.date) || a.made - b.made)
  }
  balance(pot: string) {
    const last = this.countsOf(pot).pop()?.[1]
    return last ? last.value + this.sum(pot, (e) => this.after(e, last)) : this.sum(pot, () => true)
  }
  /** What the entries up to a count come to. With the counts' own amounts it must make what was counted. */
  before(c: Counted) {
    return this.sum(c.pot, (e) => !this.after(e, c))
  }
}

/** The same numbers for the same seed (mulberry32). */
function dice(seed: number) {
  let a = seed
  const next = () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const upTo = (n: number) => Math.floor(next() * n)
  return { upTo, chance: (p: number) => next() < p, pick: <T>(from: readonly T[]) => from[upTo(from.length)] }
}

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  vi.useFakeTimers({ toFake: ['Date'] })
})
afterEach(() => { vi.useRealTimers() })

async function play(seed: number) {
  const { upTo, chance, pick } = dice(seed)
  const ledger = new Ledger()
  let now = Date.parse('2026-01-05T05:00:00Z')
  const later = (ms: number) => { now += ms; vi.setSystemTime(now) }
  later(0)
  let rate = 1500
  saveSettings({ usdToIqd: rate })

  const qi = await saveRecord('savings', { name: 'QI Card', currency: 'IQD', goal: null, archived: false })
  const bank = await saveRecord('savings', { name: 'Dollars', currency: 'USD', goal: null, archived: false })
  const places: Record<string, SavingsPlace> = { [qi.id]: qi, [bank.id]: bank }
  const bill = await saveRecord('recurring', { name: 'Internet', category: 'Bills', amount: 25_000, varies: false, currency: 'IQD', every_months: 1, due_day: 5, next_due: '2026-01-05', pay_from: 'everyday', active: true })
  const pots = ['everyday', qi.id, bank.id]

  const receipts = new Map<string, Receipt>(), income = new Map<string, Income>(), moves = new Map<string, Move>(), debts = new Map<string, Debt>()
  const day = () => (chance(0.5) ? localDate() : addDays(localDate(), -upTo(40)))
  const units = (amount: number, currency: Currency) => (currency === 'USD' ? Math.round(amount * 100) : amount)
  const amountIn = (currency: Currency) => (currency === 'USD' ? (1 + upTo(20_000)) / 100 : 250 * (1 + upTo(400)))
  /** What money of one currency is in a pot, in its smallest unit, at the rate it was written with. */
  const inPot = (pot: string, amount: number, currency: Currency, at: number) =>
    pot === bank.id ? (currency === 'USD' ? units(amount, 'USD') : Math.sign(amount) * Math.round((Math.abs(amount) / at) * 100)) : currency === 'USD' ? Math.round(amount * at) : amount
  const write = (id: string, date: string, lines: Line[], debt = false) => {
    ledger.entries.set(id, { made: ledger.entries.get(id)?.made ?? ++ledger.made, date, lines, debt })
  }
  /** Dinars out of the dollar place are worth what they were on the day they were first written down like that. */
  const kept = new Map<string, number>()
  const rateOf = (r: Receipt | Debt) => {
    if (r.currency === 'USD') return r.fx_rate
    if (r.paid_from === bank.id) kept.set(r.id, kept.get(r.id) ?? rate)
    else kept.delete(r.id)
    return kept.get(r.id) ?? 1
  }

  async function purchase(existing?: Receipt) {
    const keep = existing && chance(0.6)
    const currency = existing ? existing.currency : pick(['IQD', 'IQD', 'USD'] as const)
    const amount = keep ? existing.items_total : amountIn(currency) * (chance(0.1) ? -1 : 1) // sometimes a refund
    const date = existing && chance(0.6) ? existing.date : day()
    const paid_from = existing && chance(0.6) ? existing.paid_from : pick(pots)
    const r = await buy(amount, date, { id: existing?.id, currency, paid_from, payment_method: existing?.payment_method ?? pick(['cash', 'qi'] as const) })
    receipts.set(r.id, r)
    write(r.id, date, [{ pot: paid_from, amount: -inPot(paid_from, amount, currency, rateOf(r)) }])
  }
  async function receive(existing?: Income) {
    const amount = amountIn('IQD'), date = existing && chance(0.5) ? existing.date : day()
    const i = await saveRecord('income', { ...(existing && { id: existing.id }), date, amount, currency: 'IQD', fx_rate: 1, amount_iqd: amount, note: '' })
    income.set(i.id, i)
    write(i.id, date, [{ pot: 'everyday', amount }])
  }
  async function move() {
    const place = places[pick([qi.id, bank.id])], type = pick(['to_savings', 'from_savings'] as const), sign = type === 'to_savings' ? 1 : -1
    const amount = amountIn(place.currency)
    // Dollars mostly change hands at a price that isn't the rate in Settings.
    const iqd = place === bank && chance(0.6) ? 250 * (1 + upTo(2000)) : undefined
    const m = await recordMove({ type, place, amount, note: '', usdToIqd: rate, date: localDate(), iqd })
    moves.set(m.id, m)
    write(m.id, m.date, [{ pot: 'everyday', amount: -sign * (iqd ?? inPot('everyday', amount, place.currency, rate)) }, { pot: place.id, amount: sign * units(amount, place.currency) }])
  }
  async function debt(existing?: Debt) {
    const currency = existing?.currency ?? pick(['IQD', 'USD'] as const)
    const type = existing?.type ?? pick(['lent', 'borrowed'] as const)
    const { saved } = await saveDebt({
      existing, type, person: 'Ali', amount: amountIn(currency), currency, date: day(), due: null, note: '', usdToIqd: rate,
      paid_from: pick(['', ...pots]),
    })
    debts.set(saved.id, saved)
    const sign = type === 'lent' ? -1 : 1, at = rateOf(saved)
    write(saved.id, saved.date, saved.paid_from === '' ? [] : [{ pot: saved.paid_from, amount: sign * inPot(saved.paid_from, saved.amount, currency, at) }], true)
  }
  async function count() {
    const pot = pick(pots), currency = places[pot]?.currency ?? 'IQD'
    const thought = units((await potsNow())[pot], currency)
    const value = chance(0.2) ? thought : thought + (upTo(200) - 120) * (currency === 'USD' ? 25 : 250) // as the screens do, also when it matches
    const diff = currency === 'USD' ? (value - thought) / 100 : value - thought
    const m = pot === 'everyday'
      ? await saveRecord('moves', { date: localDate(), type: 'update', savings_id: null, amount: diff, currency: 'IQD', fx_rate: 1, amount_iqd: diff, note: '' })
      : await recordMove({ type: 'update', place: places[pot], amount: diff, note: '', usdToIqd: rate, date: localDate() })
    moves.set(m.id, m)
    ledger.counts.set(m.id, { made: ++ledger.made, date: m.date, pot, value })
  }
  const all = async () => JSON.stringify((await db.moves.toArray()).filter((m) => !m.deleted).map((m) => [m.id, m.amount, m.amount_iqd]).sort())
  /** Deletes something, and mostly takes that back at once, which must leave every count exactly as it was. */
  async function remove(id: string, forget: () => void, run: () => Promise<() => Promise<unknown>>) {
    const before = await all()
    const undo = await run()
    if (chance(0.6)) {
      await undo()
      expect(await all(), `seed ${seed}`).toBe(before)
    } else {
      forget()
      ledger.entries.delete(id)
      ledger.counts.delete(id)
    }
  }
  const one = <T>(from: Map<string, T>) => pick([...from.entries()])

  async function pay() {
    const before = (await db.recurring.get(bill.id)) as Recurring
    const pay_from = pick(pots)
    await saveRecord('recurring', { ...before, pay_from })
    const kept = await all()
    const r = await payRecurring(bill.id, { amount: 25_000, date: localDate(), fxRate: 1 })
    if (chance(0.5)) {
      await undoPayment(before, r.id)
      expect(await all(), `seed ${seed}`).toBe(kept)
      return
    }
    receipts.set(r.id, r)
    write(r.id, r.date, [{ pot: pay_from, amount: -inPot(pay_from, 25_000, 'IQD', rateOf(r)) }])
  }

  /** Purchases by Qi Card that were taken from everyday money, some of them moved to the card together. */
  async function toCard() {
    const some = oldPurchases(qi, await listReceipts()).filter(() => chance(0.7))
    if (!some.length) return
    const before = await all()
    const { moved, undo } = await moveOldPurchases(qi, some.map((r) => r.id))
    expect(moved).toBe(some.length)
    if (chance(0.4)) {
      await undo()
      expect(await all(), `seed ${seed}`).toBe(before)
      return
    }
    for (const was of some) {
      const r = (await db.receipts.get(was.id))!
      receipts.set(r.id, r)
      write(r.id, r.date, [{ pot: qi.id, amount: -inPot(qi.id, r.items_total, r.currency, rateOf(r)) }])
    }
  }

  const steps: Array<[number, () => Promise<unknown> | undefined]> = [
    [6, () => purchase()],
    [5, () => (receipts.size ? purchase(one(receipts)[1]) : undefined)],
    [3, () => {
      if (!receipts.size) return
      const [id] = one(receipts)
      return remove(id, () => receipts.delete(id), async () => { const was = (await getReceipt(id))!; await deleteReceipt(id); return () => restoreReceipt(was) })
    }],
    [2, () => receive(income.size && chance(0.5) ? one(income)[1] : undefined)],
    [1, () => {
      if (!income.size) return
      const [id, was] = one(income)
      return remove(id, () => income.delete(id), async () => { await deleteRecord('income', id); return () => restoreRecord('income', was) })
    }],
    [2, move],
    [3, () => {
      if (!moves.size) return
      const [id] = one(moves)
      return remove(id, () => moves.delete(id), async () => { const was = (await db.moves.get(id))!; await deleteRecord('moves', id); return () => restoreRecord('moves', was) })
    }],
    [2, () => debt()],
    [2, () => (debts.size ? debt(one(debts)[1]) : undefined)],
    [1, () => {
      if (!debts.size) return
      const [id, was] = one(debts)
      return remove(id, () => debts.delete(id), () => deleteDebt(was))
    }],
    [4, count],
    [1, pay],
    [1, toCard],
  ]
  const weighted = steps.flatMap(([weight, run]) => Array<() => Promise<unknown> | undefined>(weight).fill(run))

  for (let step = 0; step < STEPS; step++) {
    later((1 + upTo(chance(0.5) ? 300 : 5000)) * 60_000)
    if (chance(0.1)) saveSettings({ usdToIqd: rate = 1200 + 5 * upTo(100) })
    await pick(weighted)()
    const pots = await potsNow()
    for (const [pot, balance] of Object.entries(pots)) expect(units(balance, places[pot]?.currency ?? 'IQD'), `seed ${seed}, step ${step}, ${places[pot]?.name ?? pot}`).toBe(ledger.balance(pot))
  }

  // Not only the balance now: on the day of every count that is left, it was what was counted.
  for (const pot of pots) {
    let changed = 0
    for (const [id, c] of ledger.countsOf(pot)) {
      const m = (await db.moves.get(id))!
      changed += pot === 'everyday' ? m.amount_iqd : units(m.amount, places[pot].currency)
      expect(ledger.before(c) + changed, `seed ${seed}, count of ${c.date}`).toBe(c.value)
    }
  }
}

test('after any history the balance is the last count and what happened since', async () => {
  for (let seed = 1; seed <= HISTORIES; seed++) {
    await db.delete()
    await db.open()
    await play(seed)
  }
}, 120_000)
