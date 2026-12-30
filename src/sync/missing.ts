import type { Item, Receipt } from '../domain/types'

/*
 * What a pull does about rows of the phone that the Sheet didn't return. A few are taken as deleted in the Sheet by hand. Many at
 * once are more likely an accident (rows cleared, a tab renamed, another Sheet), so they stay until he answers. A row that is
 * there but can't be read isn't gone at all: the phone keeps its own copy.
 */

/** A row the Google script left out, by the number the Sheet shows. `twice`: another row above it has the same id. */
export interface UnreadableRow { tab: string; row: number; id: string; column: string; twice?: boolean }

/** What is wrong between the phone and the Sheet, for Home and Settings; null when nothing is. */
export interface SheetTrouble {
  /** Entries on the phone that are missing from the Sheet, waiting for his answer. */
  held: number
  /** Entries the phone kept because their rows, or some rows, can't be read. */
  kept: number
  /** The first of the rows that can't be read. An older Google script only counts them (Settings.skippedRows). */
  rows: UnreadableRow[]
}

/**
 * ask: a few missing rows go from the phone, many wait for an answer · remove: they go, unless there are more than the ones he was
 * asked about · send: they are sent to the Sheet again.
 */
export type Missing = { do: 'ask' } | { do: 'remove'; upTo: number } | { do: 'send' }

const MANY = 5
export const ROWS_SHOWN = 20

/** The synced entries of one of the phone's tables that the Sheet didn't return, each with the ids of its missing rows. */
export interface Lost { tab: string; synced: number; entries: Map<string, string[]> }

export interface Plan {
  /** By tab: what stays as it is on the phone although the Sheet didn't return it. The rest of what is lost goes. */
  stay: Map<string, Set<string>>
  send: boolean
  trouble: SheetTrouble | null
}

/** `skipped` is how many rows the script left out, and `unreadable` which ones, when it says so. */
export function planMissing(lost: Lost[], missing: Missing, skipped: number, unreadable: UnreadableRow[] = []): Plan {
  const named = new Set(unreadable.filter((u) => u.id).map((u) => `${u.tab} ${u.id}`))
  // A row left out without its id may be any of the missing ones.
  const unsure = skipped > unreadable.filter((u) => u.id).length
  const isKept = (tab: string, rows: string[]) => unsure || rows.some((id) => named.has(`${tab} ${id}`))
  const some = (keep: boolean) => lost.map((l) => ({ ...l, ids: [...l.entries].filter(([, rows]) => isKept(l.tab, rows) === keep).map(([id]) => id) }))
  const kept = some(true), gone = some(false)
  const count = (tables: Array<{ ids: string[] }>) => tables.reduce((n, l) => n + l.ids.length, 0)

  const many = count(gone) > MANY || gone.some((l) => l.ids.length > 1 && l.ids.length === l.synced)
  const hold = missing.do === 'send' || (missing.do === 'ask' ? many : count(gone) > missing.upTo)
  const trouble = { held: hold ? count(gone) : 0, kept: count(kept), rows: unreadable.slice(0, ROWS_SHOWN) }
  return {
    stay: new Map(lost.map((l, i) => [l.tab, new Set(hold ? l.entries.keys() : kept[i].ids)])),
    send: missing.do === 'send',
    trouble: trouble.held || trouble.kept || skipped ? trouble : null,
  }
}

/** The receipts the Sheet still has, but without some of the items that the phone has on them, and the ids of those items. */
export function losingItems(receipts: Receipt[], items: Item[], inSheet: { receipts: string[]; items: string[] }): Lost {
  const there = new Set(inSheet.receipts), returned = new Set(inSheet.items)
  const settled = new Set(receipts.filter((r) => r.sync_status === 'synced' && there.has(r.id)).map((r) => r.id))
  const entries = new Map<string, string[]>()
  const withItems = new Set<string>()
  for (const i of items) {
    if (!settled.has(i.receipt_id)) continue
    withItems.add(i.receipt_id)
    if (!returned.has(i.id)) entries.set(i.receipt_id, [...(entries.get(i.receipt_id) ?? []), i.id])
  }
  return { tab: 'Items', synced: withItems.size, entries }
}
