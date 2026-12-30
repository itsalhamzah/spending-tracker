import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { addMissing, makeCopy, readCopy } from '../../src/backup/backup'
import { db } from '../../src/db/db'
import { deleteRecord, listRecords, restoreRecord, saveRecord } from '../../src/db/records'
import { localDate } from '../../src/domain/dates'
import type { Move, SavingsPlace } from '../../src/domain/types'
import { unexplainedIn } from '../../src/insights/unexplained'
import { recordMove } from '../../src/money/moves'
import { loadSettings, saveSettings } from '../../src/settings'
import { syncNow } from '../../src/sync/sync'
import { Google } from '../apps-script/google'
import { potsNow } from './money-now'

/*
 * Years of made-up buying and selling of dollars, at prices that have nothing to do with the rate in Settings, played on the app and
 * written into a plain purse beside it: so many notes out of one pocket, so many into the other. The purse knows no rate at all,
 * except for a move whose dinars were left alone. In between the app syncs, starts again from the Sheet or from a copy, and
 * the cash is counted. (counts-ledger.test.ts mixes such moves with everything else.)
 */

const HISTORIES = Number(process.env.HISTORIES ?? 12)
const STEPS = 60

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

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }) })
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

async function play(seed: number) {
  const { upTo, chance, pick } = dice(seed)
  await db.delete()
  await db.open()
  localStorage.clear()
  const google = new Google()
  vi.stubGlobal('fetch', google.fetch)
  let now = Date.parse('2026-01-05T05:00:00Z')
  const later = (ms: number) => { now += ms; vi.setSystemTime(now) }
  later(0)
  saveSettings({ apiUrl: 'https://example.invalid/exec', token: 'secret', usdToIqd: 1500 })
  const places: SavingsPlace[] = [
    await saveRecord('savings', { name: 'Dollars', currency: 'USD', goal: null, archived: false }),
    await saveRecord('savings', { name: 'Travel', currency: 'USD', goal: null, archived: false }),
  ]
  await saveRecord('income', { date: localDate(), amount: 50_000_000, currency: 'IQD', fx_rate: 1, amount_iqd: 50_000_000, note: '' })

  // The purse: dinars, and cents for each place.
  let dinars = 50_000_000, lost = 0
  const cents: Record<string, number> = { [places[0].id]: 0, [places[1].id]: 0 }
  const kept = new Map<string, { place: string; cents: number; dinars: number; at: number }>()
  const countedAt: number[] = []

  async function exchange() {
    const place = pick(places), sign = chance(0.6) ? 1 : -1
    const dollars = chance(0.6) ? 100 * (1 + upTo(20)) : (1 + upTo(200_000)) / 100
    const { usdToIqd } = loadSettings()
    const typed = usdToIqd === null || chance(0.7) ? Math.max(250, 250 * Math.round((dollars * (900 + upTo(1500))) / 250)) : undefined
    const handed = typed ?? Number((BigInt(Math.round(dollars * 100)) * BigInt(Math.round(usdToIqd! * 100)) + 5000n) / 10_000n) // whole notes and fils, no fractions
    const newRate = typed !== undefined && chance(0.2) ? Math.round((typed / dollars) * 100) / 100 : undefined
    const m = await recordMove({ type: sign > 0 ? 'to_savings' : 'from_savings', place, amount: dollars, note: '', usdToIqd, date: localDate(), iqd: typed, newRate })
    expect(m.amount_iqd, `seed ${seed}`).toBe(handed)
    expect(loadSettings().usdToIqd).toBe(newRate ?? usdToIqd)
    kept.set(m.id, { place: place.id, cents: sign * Math.round(dollars * 100), dinars: -sign * handed, at: now })
    dinars -= sign * handed
    cents[place.id] += sign * Math.round(dollars * 100)
  }
  /** Deletes a move and mostly takes that back. What was counted since had its dinars already, so then only the dollars go. */
  async function remove() {
    if (!kept.size) return
    const [id, was] = pick([...kept.entries()])
    const row = (await db.moves.get(id))!
    await deleteRecord('moves', id)
    if (chance(0.3)) await syncNow() // the row is gone from the Sheet and the phone by then
    if (chance(0.6)) return restoreRecord('moves', row)
    kept.delete(id)
    cents[was.place] -= was.cents
    if (countedAt.some((at) => at > was.at)) lost += was.dinars // the count makes up for them now
    else dinars -= was.dinars
  }
  async function count() {
    const missing = 250 * upTo(20)
    dinars -= missing
    lost -= missing
    const diff = dinars - (await potsNow()).everyday
    expect(diff, `seed ${seed}`).toBe(0 - missing) // nothing but what really went
    await saveRecord('moves', { date: localDate(), type: 'update', savings_id: null, amount: diff, currency: 'IQD', fx_rate: 1, amount_iqd: diff, note: '' })
    countedAt.push(now)
  }
  /** A new phone, from the Sheet or from the copy file. */
  async function startAgain() {
    await syncNow() // or a move deleted here would come back from the Sheet
    const file = chance(0.5) ? await makeCopy() : null
    await db.delete()
    await db.open()
    if (file) await addMissing(readCopy(await file.text()))
    await syncNow()
  }

  const steps = [...Array(8).fill(exchange), remove, remove, count, startAgain, () => syncNow()] as Array<() => Promise<unknown>>
  for (let step = 0; step < STEPS; step++) {
    later((1 + upTo(20_000)) * 60_000)
    if (chance(0.25)) saveSettings({ usdToIqd: chance(0.15) ? null : 1200 + upTo(90_000) / 100 })
    await pick(steps)()
    const said = `seed ${seed}, step ${step}`
    const pots = await potsNow()
    expect(pots.everyday, said).toBe(dinars)
    for (const p of places) expect(Math.round(pots[p.id] * 100), `${said}, ${p.name}`).toBe(cents[p.id])
  }
  // Over all the months, what the counts call unexplained is what went missing, and never a difference in price.
  const moves = (await listRecords('moves')) as Move[], income = await listRecords('income')
  const months = new Set(moves.map((m) => m.date.slice(0, 7)))
  expect([...months].reduce((sum, month) => sum + unexplainedIn(month, moves, income), 0), `seed ${seed}`).toBe(lost + 0)
}

test('after any history of buying and selling dollars, each pocket holds what went in and out of it', async () => {
  for (let seed = 1; seed <= HISTORIES; seed++) await play(seed)
}, 120_000)
