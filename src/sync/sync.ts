import { blobToBase64 } from '../api/base64'
import { ApiError, callApi } from '../api/client'
import { db } from '../db/db'
import type { RecordOf, RecordTable } from '../db/records'
import { localDate } from '../domain/dates'
import { toIqd } from '../domain/money'
import { type Budget, EVERY_MONTHS, type Item, type Receipt } from '../domain/types'
import { itemsTotal } from '../domain/validate'
import { whenIdle } from '../idle'
import { loadSettings, saveSettings, type Settings } from '../settings'
import { sendable, waitsForCategories } from './own-categories'
import { losingItems, type Lost, type Missing, type Plan, planMissing, type UnreadableRow } from './missing'
import { appLeft, noteFailure, noteSuccess, type Outcome, startTry } from './stopped'

// What the Sheet stores: the phone's records without their phone-only fields (spec §7.3).
export type ReceiptRecord = Omit<Receipt, 'sync_status' | 'deleted' | 'local_image'>
export type ItemRecord = Omit<Item, 'line'>
export type BudgetRecord = Omit<Budget, 'sync_status'>

export type SheetRecord<T extends RecordTable> = Omit<RecordOf<T>, 'sync_status' | 'deleted'>

// Record tables in push order, with the Sheet tab each one lives in.
const RECORD_TABLES: ReadonlyArray<{ table: RecordTable; tab: string }> = [
  { table: 'income', tab: 'Income' },
  { table: 'savings', tab: 'Savings' },
  { table: 'moves', tab: 'Moves' },
  { table: 'recurring', tab: 'Recurring' },
  { table: 'categories', tab: 'Categories' }, // not sent before the Google script has it (own-categories.ts)
  { table: 'trips', tab: 'Trips' }, // these two not either (tooNew)
  { table: 'paydays', tab: 'Paydays' },
  { table: 'debts', tab: 'Debts' }, // last, because an old Google script refuses it
]
const RECORDS_PER_REQUEST = 50
type AnyRecord = RecordOf<RecordTable>
const recordTable = (table: RecordTable) => db.table<AnyRecord, string>(table)

export interface PushResult {
  pushed: number
  failed: number
}
export interface SyncResult extends PushResult {
  skipped: number
}
interface PullData {
  receipts: ReceiptRecord[]
  items: ItemRecord[]
  budgets: BudgetRecord[]
  // Missing from an older backend: then that table is left as it is.
  income?: SheetRecord<'income'>[]
  savings?: SheetRecord<'savings'>[]
  moves?: SheetRecord<'moves'>[]
  recurring?: SheetRecord<'recurring'>[]
  debts?: SheetRecord<'debts'>[]
  categories?: SheetRecord<'categories'>[] // missing from a script that leaves out rows with a category it doesn't know
  trips?: SheetRecord<'trips'>[] // missing from a script that doesn't know these two, nor the trip of a receipt and the kind of income
  paydays?: SheetRecord<'paydays'>[]
  payment_details?: boolean // missing from a script that doesn't know notes of payments, or schedules outside EVERY_MONTHS
  skipped: number
  unreadable?: UnreadableRow[] // which rows were skipped; missing from a script that only counts them
  backup?: { date: string; url: string } | null // missing from a script that makes no monthly copies
}
interface Bundle {
  receipt: ReceiptRecord
  items: ItemRecord[]
  image?: { mime: string; base64: string }
}

const MAX_RECEIPTS_PER_REQUEST = 10
// Each image is a Drive write on the server; keep a request with images well inside the 30 s timeout.
const MAX_IMAGES_PER_REQUEST = 3

function toReceiptRecord(r: Receipt): ReceiptRecord {
  const { sync_status: _s, deleted: _d, local_image: _l, ...record } = r
  return record
}
function toItemRecord(i: Item): ItemRecord {
  const { line: _line, ...record } = i
  return record
}
function toBudgetRecord(b: Budget): BudgetRecord {
  const { sync_status: _s, ...record } = b
  return record
}

function toSheetRecord(r: AnyRecord): SheetRecord<RecordTable> {
  const { sync_status: _s, deleted: _d, ...record } = r
  return record
}

function makeBatches(receipts: Receipt[]): Receipt[][] {
  const batches: Receipt[][] = []
  let batch: Receipt[] = []
  let images = 0
  for (const r of receipts) {
    const hasImage = r.local_image ? 1 : 0
    if (batch.length === MAX_RECEIPTS_PER_REQUEST || images + hasImage > MAX_IMAGES_PER_REQUEST) {
      batches.push(batch)
      batch = []
      images = 0
    }
    batch.push(r)
    images += hasImage
  }
  if (batch.length) batches.push(batch)
  return batches
}

async function bundleFor(r: Receipt): Promise<Bundle> {
  const items = await db.items.where('receipt_id').equals(r.id).toArray()
  items.sort((a, b) => a.line - b.line)
  const bundle: Bundle = { receipt: toReceiptRecord(r), items: items.map(toItemRecord) }
  if (r.local_image) bundle.image = { mime: r.local_image.type || 'image/jpeg', base64: await blobToBase64(r.local_image) }
  return bundle
}

/** Marks confirmed receipts synced, unless they were edited while the request was in flight. */
async function markReceiptsSynced(sent: Receipt[], saved: Array<{ id: string; receipt_image: string | null }>): Promise<number> {
  const savedById = new Map(saved.map((s) => [s.id, s]))
  let count = 0
  await db.transaction('rw', db.receipts, db.items, async () => {
    for (const r of sent) {
      const confirmation = savedById.get(r.id)
      const current = await db.receipts.get(r.id)
      if (!confirmation || !current || current.deleted || current.updated_at !== r.updated_at) continue
      const receipt_image = confirmation.receipt_image ?? current.receipt_image
      await db.receipts.update(r.id, { sync_status: 'synced', receipt_image, local_image: null })
      await db.items.where('receipt_id').equals(r.id).modify({ receipt_image })
      count++
    }
  })
  return count
}

/** How a Google script from before debts refuses the Debts tab (recordAction in apps-script/Code.js). */
const isUnknownTab = (e: ApiError) => e.code === 'BAD_REQUEST' && e.message.startsWith('tab must be one of')

/** Saved only when it changes, because every save refreshes the open screens. */
function setScriptOutdated(scriptOutdated: boolean) {
  if (loadSettings().scriptOutdated !== scriptOutdated) saveSettings({ scriptOutdated })
}

/**
 * Payments an older Google script would store and then leave out of every answer, which removes them from the phone.
 * They wait here until the script says it reads them.
 */
export const waitsForScript = (r: AnyRecord) =>
  'every_months' in r && !EVERY_MONTHS.includes(r.every_months) && !loadSettings().paymentDetails

/** Trips and paydays wait on the phone until the script says that it has their tabs. */
const tooNew = (table: RecordTable) => (table === 'trips' || table === 'paydays') && !loadSettings().tripsAndPaydays

// How often the Sheet was changed from this phone. A pull compares it, to tell whether its answer may be out of date.
let sheetChanges = 0

/** A request that changes the Sheet. It is counted before the phone notes the rows as sent. */
async function send<T>(action: string, data: unknown): Promise<T> {
  const reply = await callApi<T>(action, data)
  sheetChanges++
  return reply
}

// Why the last push that couldn't send everything stopped.
let pushStopped: ApiError | null = null

async function pushOnce(): Promise<PushResult> {
  const pending = await sendable(await db.receipts.where('sync_status').equals('pending').toArray())
  const deletions = pending.filter((r) => r.deleted)
  const batches = makeBatches(pending.filter((r) => !r.deleted))
  const budgets = (await db.budgets.where('sync_status').equals('pending').toArray()).filter((b) => !waitsForCategories(b))
  const recordWork = await Promise.all(RECORD_TABLES.map(async ({ table, tab }) => {
    const rows = tooNew(table) ? [] : (await recordTable(table).where('sync_status').equals('pending').toArray()).filter((r) => !waitsForCategories(r))
    return { table, tab, deletions: rows.filter((r) => r.deleted), saves: rows.filter((r) => !r.deleted && !waitsForScript(r)) }
  }))
  const recordCount = recordWork.reduce((n, w) => n + w.deletions.length + w.saves.length, 0)
  let pushed = 0
  // When a request fails, the rest would fail the same way (no connection, wrong token): stop and count it.
  const stop = (why: ApiError, remaining: number) => {
    pushStopped = why
    return { pushed, failed: remaining }
  }

  if (deletions.length) {
    try {
      await send('deleteReceipts', { ids: deletions.map((r) => r.id) })
    } catch (e) {
      if (!(e instanceof ApiError)) throw e
      return stop(e, deletions.length + batches.flat().length + budgets.length + recordCount)
    }
    await db.transaction('rw', db.receipts, async () => {
      for (const r of deletions) {
        const current = await db.receipts.get(r.id)
        if (current?.deleted && current.updated_at === r.updated_at) await db.receipts.delete(r.id)
      }
    })
    pushed += deletions.length
  }

  for (let b = 0; b < batches.length; b++) {
    let saved: Array<{ id: string; receipt_image: string | null }>
    try {
      const receipts = await Promise.all(batches[b].map(bundleFor))
      saved = (await send<{ saved: typeof saved }>('upsertReceipts', { receipts })).saved
    } catch (e) {
      if (!(e instanceof ApiError)) throw e
      return stop(e, batches.slice(b).flat().length + budgets.length + recordCount)
    }
    pushed += await markReceiptsSynced(batches[b], saved)
  }

  if (budgets.length) {
    try {
      await send('saveBudgets', { budgets: budgets.map(toBudgetRecord) })
    } catch (e) {
      if (!(e instanceof ApiError)) throw e
      return stop(e, budgets.length + recordCount)
    }
    await db.transaction('rw', db.budgets, async () => {
      for (const b of budgets) {
        const current = await db.budgets.get(b.category)
        if (current && current.updated_at === b.updated_at) await db.budgets.update(b.category, { sync_status: 'synced' })
      }
    })
    pushed += budgets.length
  }

  // Record tables: deletions first, then saves in batches. `sent` counts records whose request succeeded.
  let sent = 0
  for (const { table, tab, deletions, saves } of recordWork) {
    const t = recordTable(table)
    const requests: Array<{ action: string; rows: AnyRecord[]; payload: object }> = []
    if (deletions.length) requests.push({ action: 'deleteRecords', rows: deletions, payload: { tab, ids: deletions.map((r) => r.id) } })
    for (let i = 0; i < saves.length; i += RECORDS_PER_REQUEST) {
      const rows = saves.slice(i, i + RECORDS_PER_REQUEST)
      requests.push({ action: 'saveRecords', rows, payload: { tab, records: rows.map(toSheetRecord) } })
    }
    for (const { action, rows, payload } of requests) {
      try {
        await send(action, payload)
      } catch (e) {
        if (!(e instanceof ApiError)) throw e
        // Only updating the script helps, so this isn't counted as failed: debts wait on the phone, the rest is synced.
        if (table === 'debts' && isUnknownTab(e)) {
          setScriptOutdated(true)
          break
        }
        return stop(e, recordCount - sent)
      }
      sent += rows.length
      if (table === 'debts') setScriptOutdated(false)
      await db.transaction('rw', t, async () => {
        for (const r of rows) {
          const current = await t.get(r.id)
          if (!current || current.updated_at !== r.updated_at) continue
          if (action === 'deleteRecords' ? !current.deleted : current.deleted) continue
          if (action === 'deleteRecords') await t.delete(r.id)
          else await t.update(r.id, { sync_status: 'synced' })
          pushed++
        }
      })
    }
  }
  return { pushed, failed: 0 }
}

let pushRun: Promise<PushResult> | null = null
let pushAgain = false

/** Sends deletions, pending receipts, budgets and records. A call made while a push runs makes it run once more. */
export function pushPending(): Promise<PushResult> {
  if (pushRun) {
    pushAgain = true
    return pushRun
  }
  pushRun = (async () => {
    try {
      let result: PushResult
      do {
        pushAgain = false
        result = await pushOnce()
      } while (pushAgain)
      return result
    } finally {
      pushRun = null
    }
  })()
  return pushRun
}

/**
 * Fields that came with trips and paydays, as the Sheet has them, or as the phone does when an older script never stored them. The
 * first answer of a script that does store them has them empty: then the row waits to be sent again. After that, empty means empty.
 * An empty field is left out, as on the phone.
 */
function newerFields<K extends string>(names: readonly K[], row: Partial<Record<K, string | null>>, mine: Partial<Record<K, string | null>> | undefined) {
  const theirs = names.filter((k) => row[k])
  const lost = loadSettings().tripsAndPaydays ? [] : names.filter((k) => !row[k] && mine?.[k])
  const fields = Object.fromEntries([...theirs.map((k) => [k, row[k]]), ...lost.map((k) => [k, mine![k]])]) as Partial<Record<K, string>>
  return { fields, status: lost.some((k) => row[k] !== undefined) ? 'pending' as const : 'synced' as const }
}

function receiptFromRecord(r: ReceiptRecord, mine: Receipt | undefined): Receipt {
  const { fields, status } = newerFields(['trip'], r, mine)
  return {
    id: r.id, date: r.date, store: r.store, currency: r.currency, fx_rate: r.fx_rate, payment_method: r.payment_method,
    items_total: r.items_total, receipt_total: r.receipt_total, source: r.source, receipt_image: r.receipt_image,
    note: r.note, paid_from: r.paid_from ?? 'everyday', recurring_id: r.recurring_id ?? null, ...fields,
    created_at: r.created_at, updated_at: r.updated_at,
    sync_status: status, deleted: false, local_image: null,
  }
}

/** An item from the Sheet, made consistent with its receipt (shared fields and amount_iqd, spec §7.3 and §7.6). */
function itemFromRecord(i: ItemRecord, receipt: Receipt, line: number): Item {
  return {
    id: i.id, receipt_id: receipt.id, date: receipt.date, store: receipt.store, category: i.category, item: i.item,
    original_text: i.original_text, quantity: i.quantity, unit: i.unit, unit_price: i.unit_price, line_total: i.line_total,
    currency: receipt.currency, amount_iqd: toIqd(i.line_total, receipt.currency, receipt.fx_rate),
    payment_method: receipt.payment_method, receipt_image: receipt.receipt_image, updated_at: i.updated_at, line,
  }
}

/** Whether two rows hold exactly the same fields and values. */
function same(a: object | undefined, b: object): boolean {
  if (!a) return false
  const fields = Object.entries(b)
  const other = a as Record<string, unknown>
  return Object.keys(a).length === fields.length && fields.every(([k, v]) => k in other && Object.is(other[k], v))
}

type Row = { sync_status: string }
type KeyOf<T> = (r: T) => string
const idOf = (r: { id: string }) => r.id
const categoryOf = (b: { category: string }) => b.category

/** The synced rows of a table that the Sheet didn't return. */
function lostRows<T extends Row>(tab: string, local: T[], onServer: string[], keyOf: KeyOf<T>): Lost {
  const server = new Set(onServer)
  const synced = local.filter((r) => r.sync_status === 'synced')
  return { tab, synced: synced.length, entries: new Map(synced.filter((r) => !server.has(keyOf(r))).map((r) => [keyOf(r), [keyOf(r)]])) }
}

/** The phone's rows a pull leaves alone, because they wait to be sent, and the synced ones it drops, because the Sheet no longer has them. */
function sortLocal<T extends Row>(local: T[], lost: Lost, stay: Set<string>, keyOf: KeyOf<T>): { pending: Set<string>; gone: string[] } {
  return {
    pending: new Set(local.filter((r) => r.sync_status === 'pending').map(keyOf)),
    gone: [...lost.entries.keys()].filter((id) => !stay.has(id)),
  }
}

/**
 * Makes a table hold the `wanted` rows and drops the `gone` ones, writing only rows that really differ: a pull usually brings
 * nothing new, and every write makes the open screens read and draw everything again. Whole rows are compared, never just
 * updated_at, because a cell edited by hand in the Sheet leaves that as it was. A key that comes twice counts once, the first
 * time: that is the row the Google script changes when the entry is edited here.
 */
async function writeChanges<T extends object>(name: string, local: T[], gone: string[], wanted: T[], keyOf: KeyOf<T>): Promise<void> {
  const table = db.table<T, string>(name)
  const have = new Map(local.map((r) => [keyOf(r), r]))
  const want = new Map([...wanted].reverse().map((r) => [keyOf(r), r]))
  const changed = [...want].filter(([key, r]) => !same(have.get(key), r)).map(([, r]) => r)
  if (gone.length) await table.bulkDelete(gone)
  if (changed.length) await table.bulkPut(changed)
}

/**
 * A payment from the Sheet, with the phone's note when an older script never stored it. The first answer of a script
 * that does store notes has an empty one: then the payment waits to be sent again. After that, empty means empty.
 */
function withNote(r: SheetRecord<'recurring'>, mine: string | undefined): Partial<RecordOf<'recurring'>> {
  const lost = r.note === undefined || (r.note === '' && !loadSettings().paymentDetails)
  return mine && lost ? { ...r, note: mine, sync_status: r.note === undefined ? 'synced' : 'pending' } : r
}

function incomeFromRecord(r: SheetRecord<'income'>, mine: RecordOf<'income'> | undefined): Partial<RecordOf<'income'>> {
  const { kind: _k, payday_id: _p, ...rest } = r
  const { fields, status } = newerFields(['kind', 'payday_id'], r, mine)
  return { ...rest, ...fields, sync_status: status }
}

/** Same rules as receipts: pending records stay, synced ones the Sheet no longer has go, the rest is as the Sheet has it. */
async function pullRecords(table: RecordTable, local: AnyRecord[], server: SheetRecord<RecordTable>[], lost: Lost, plan: Plan): Promise<void> {
  const { pending, gone } = sortLocal(local, lost, plan.stay.get(lost.tab)!, idOf)
  // Money in, moves and debts: amount_iqd is recalculated from the amount the Sheet holds (the owner may have edited it).
  // A dollar debt paid in dinars keeps the dinars that moved, because recordDebt saves the exact rate they imply.
  const fresh = (r: SheetRecord<RecordTable>) => {
    if (table === 'recurring') return withNote(r as SheetRecord<'recurring'>, (local.find((l) => l.id === r.id) as RecordOf<'recurring'> | undefined)?.note)
    if (table !== 'income' && table !== 'moves' && table !== 'debts') return r
    const m = r as unknown as SheetRecord<'income'>
    const amount_iqd = toIqd(m.amount, m.currency, m.fx_rate)
    return table === 'income' ? { ...incomeFromRecord(m, local.find((l) => l.id === r.id) as RecordOf<'income'> | undefined), amount_iqd } : { ...r, amount_iqd }
  }
  const wanted = server.filter((r) => !pending.has(r.id)).map((r) => ({ sync_status: 'synced', deleted: false, ...fresh(r) }) as AnyRecord)
  await writeChanges(table, local, gone, wanted, idOf)
}

/**
 * Copies the Sheet over the phone's synced records (spec §7.6): pending records stay, synced records the
 * Sheet no longer has are removed, and amount_iqd (items, income, moves, debts) and each receipt's items_total are
 * recalculated from what the Sheet holds. An answer from before something this phone has sent meanwhile would undo that,
 * so then the Sheet is asked again. `missing` says what happens to synced records the Sheet no longer has (sync/missing.ts).
 */
export async function pullAll(missing: Missing = { do: 'ask' }): Promise<{ skipped: number }> {
  for (;;) {
    while (pushRun) await pushRun.catch(() => {}) // it is about to change the Sheet
    const asked = sheetChanges
    const { nothingUntil } = loadSettings()
    const data = await callApi<PullData>('pull', nothingUntil ? { nothingUntil } : undefined) // an older script ignores it
    if (loadSettings().nothingUntil !== nothingUntil) continue // said while this waited: the script should know as well
    const plan = await applyPull(data, missing, () => sheetChanges === asked)
    if (!plan) continue
    const noCopySince = data.backup === null ? loadSettings().noCopySince ?? localDate() : undefined
    saveChanged({ skippedRows: data.skipped, sheetTrouble: plan.send ? null : plan.trouble, lastBackup: data.backup, noCopySince, ownCategories: !!data.categories, tripsAndPaydays: !!data.trips })
    if (data.debts) setScriptOutdated(false)
    const paymentDetails = data.payment_details === true
    if (loadSettings().paymentDetails !== paymentDetails) saveSettings({ paymentDetails })
    return { skipped: data.skipped }
  }
}

/** Saved only when something in it is new, because every save refreshes the open screens. */
function saveChanged(found: Partial<Settings>) {
  const now = loadSettings()
  if (Object.entries(found).some(([key, value]) => JSON.stringify(now[key as keyof Settings]) !== JSON.stringify(value))) saveSettings(found)
}

/** His answer when entries are missing from the Sheet: they go there again, from the phone. Whatever is wrong after that is said anew. */
export async function sendMissing(): Promise<PushResult> {
  await pullAll({ do: 'send' })
  const result = await pushPending()
  if (result.failed === 0) await pullAll()
  return result
}

/** His other answer: they go from the phone too, unless more are missing by now than he was told. */
export const removeMissing = () => pullAll({ do: 'remove', upTo: loadSettings().sheetTrouble?.held ?? 0 })

/** Puts what the Sheet holds on the phone, in one transaction, or does nothing and returns null when it isn't `current`. */
async function applyPull(data: PullData, missing: Missing, current: () => boolean): Promise<Plan | null> {
  const itemsByReceipt = new Map<string, ItemRecord[]>()
  const seen = new Set<string>()
  for (const item of data.items) {
    if (seen.has(item.id)) continue // a copy of a row: it would count twice in the receipt's total
    seen.add(item.id)
    const list = itemsByReceipt.get(item.receipt_id)
    if (list) list.push(item)
    else itemsByReceipt.set(item.receipt_id, [item])
  }

  return db.transaction('rw', [db.receipts, db.items, db.budgets, db.income, db.savings, db.moves, db.recurring, db.debts, db.categories, db.trips, db.paydays], async () => {
    const [local, localItems, localBudgets, records] = await Promise.all([
      db.receipts.toArray(), db.items.toArray(), db.budgets.toArray(),
      Promise.all(RECORD_TABLES.map(async ({ table, tab }) => ({ table, tab, server: data[table], local: await recordTable(table).toArray() }))),
    ])
    // Asked after reading: from here on, rows being sent can't be noted as sent until this is done, and waiting rows are kept.
    if (!current()) return null
    const lost = {
      receipts: lostRows('Receipts', local, data.receipts.map(idOf), idOf),
      items: losingItems(local, localItems, { receipts: data.receipts.map(idOf), items: data.items.map(idOf) }),
      budgets: lostRows('Budgets', localBudgets, data.budgets.map(categoryOf), categoryOf),
    }
    const tabs = records.flatMap((r) => (r.server ? [{ ...r, server: r.server, lost: lostRows(r.tab, r.local, r.server.map(idOf), idOf) }] : []))
    const plan = planMissing([...Object.values(lost), ...tabs.map((t) => t.lost)], missing, data.skipped, data.unreadable)

    const { pending, gone } = sortLocal(local, lost.receipts, plan.stay.get('Receipts')!, idOf)
    const whole = plan.stay.get('Items')! // these stay as they are on the phone, with all their items
    const mine = new Map(local.map((r) => [r.id, r]))
    const incoming = data.receipts.filter((r) => !pending.has(r.id) && !whole.has(r.id)).map((r) => {
      const receipt = receiptFromRecord(r, mine.get(r.id))
      // The Sheet's items_total may be stale after an Items edit: balances use the total of the pulled items.
      return { ...receipt, items_total: itemsTotal(itemsByReceipt.get(r.id) ?? [], r.currency) }
    })
    const items = incoming.flatMap((r) => (itemsByReceipt.get(r.id) ?? []).map((i, line) => itemFromRecord(i, r, line)))
    // Items to drop: their receipt is gone, or the Sheet no longer has them on it.
    const settled = new Set([...gone, ...incoming.map(idOf)])
    const kept = new Set(items.map(idOf))
    const goneItems = localItems.filter((i) => settled.has(i.receipt_id) && !kept.has(i.id)).map(idOf)
    await writeChanges<Receipt>('receipts', local, gone, incoming, idOf)
    await writeChanges<Item>('items', localItems, goneItems, items, idOf)

    const budgets = sortLocal(localBudgets, lost.budgets, plan.stay.get('Budgets')!, categoryOf)
    const limits = data.budgets.filter((b) => !budgets.pending.has(b.category)).map((b): Budget => ({
      category: b.category, monthly_limit_iqd: b.monthly_limit_iqd, updated_at: b.updated_at, sync_status: 'synced',
    }))
    await writeChanges<Budget>('budgets', localBudgets, budgets.gone, limits, categoryOf)

    for (const { table, local, server, lost } of tabs) await pullRecords(table, local, server, lost, plan)
    if (plan.send) {
      const again = { sync_status: 'pending' } as const
      await db.receipts.where('id').anyOf([...plan.stay.get('Receipts')!, ...whole]).modify(again)
      await db.budgets.where('category').anyOf([...plan.stay.get('Budgets')!]).modify(again)
      for (const { table, tab } of tabs) await db.table(table).where('id').anyOf([...plan.stay.get(tab)!]).modify(again)
    }
    return plan
  })
}

let syncRun: Promise<SyncResult> | null = null
let noted: Promise<Outcome> = Promise.resolve('waits')

/** Push, then pull. Only one runs at a time; overlapping calls share it. lastSyncAt is saved when both succeed. How it ended is noted after it. */
export function syncNow(): Promise<SyncResult> {
  if (syncRun) return syncRun
  const attempt = startTry()
  syncRun = (async () => {
    try {
      const push = await pushPending()
      const knew = loadSettings()
      const { skipped } = await pullAll()
      // The script has been updated: what waited for that goes out now.
      const knows = loadSettings()
      if ((['paymentDetails', 'ownCategories', 'tripsAndPaydays'] as const).some((k) => !knew[k] && knows[k])) {
        const { pushed, failed } = await pushPending()
        push.pushed += pushed
        push.failed += failed
      }
      if (push.failed === 0) saveSettings({ lastSyncAt: new Date().toISOString(), syncFailing: undefined })
      return { ...push, skipped }
    } finally {
      syncRun = null
    }
  })()
  noted = syncRun.then(({ failed }) => (failed > 0 ? noteFailure(attempt, pushStopped, true) : noteSuccess()), (e: unknown) => noteFailure(attempt, e))
  return syncRun
}

/** Syncs and says how it ended, once that is noted. */
export async function trySync(): Promise<Outcome> {
  await syncNow().catch(() => {}) // the note says why
  for (;;) {
    const note = noted
    const outcome = await note
    if (note === noted) return outcome
  }
}

/** Syncs once the app has started and its first screen stands, when the phone is back online and when the app returns to the foreground. */
export function installSyncTriggers(): () => void {
  const run = () => {
    syncNow().catch(() => {
      // The next trigger tries again. A failure that goes on for days is said on Home (sync/stopped.ts).
    })
  }
  const onVisibility = () => {
    if (document.visibilityState === 'visible') run()
    else appLeft()
  }
  // Straight away it would hold up the first screen, which reads the same database.
  const cancelFirst = whenIdle(run)
  window.addEventListener('online', run)
  document.addEventListener('visibilitychange', onVisibility)
  return () => {
    cancelFirst()
    window.removeEventListener('online', run)
    document.removeEventListener('visibilitychange', onVisibility)
  }
}
