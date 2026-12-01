# Money System Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Grow the Spending Tracker into a key-free money system: quick text entry read on the phone, money in, recurring payments with Calendar and email reminders, everyday balance with Safe to spend, and savings places, all mirrored to the Google Sheet.

**Architecture:** The existing React PWA (Dexie working copy, HashRouter) and Apps Script web app (Sheet, Drive) stay. Gemini and the AI capture pipeline are removed. New pure modules hold the money rules (schedule, set-aside, balances) and the text reader; four new record tables sync through two generic Apps Script actions; Apps Script also keeps a "Money" Google Calendar and sends a daily email digest.

**Tech Stack:** React 19, TypeScript, Vite 8, Tailwind 4, Dexie 4 + dexie-react-hooks, Recharts, Vitest + Testing Library + fake-indexeddb; Google Apps Script (V8) with SpreadsheetApp, DriveApp, CalendarApp, MailApp, ScriptApp; clasp 3.

**Spec:** `docs/superpowers/specs/2026-12-01-money-system-design.md` (it builds on `docs/spending-tracker-plan.md` and `docs/build-notes.md`; read all three).

## Global Constraints

- Every Global Constraint of `docs/spending-tracker-plan.md` still applies, except those about Gemini, captures, images-for-AI and voice.
- No API key anywhere. Gemini code, the `parse` action and the capture queue are deleted.
- IQD is the default in every currency picker and new record; USD stays possible. IQD amounts are whole numbers; `amount_iqd = Math.round(amount × fx_rate)` (`fx_rate` 1 for IQD).
- Safe to spend horizon: payments due within **30 days** (or overdue) are set aside in full.
- Reminders: one timed event per active payment at **09:00 Asia/Baghdad** on its next due date in a calendar named **Money**, with alerts **3 days before** (4320 minutes) and **at the event** (0 minutes). Email digest: once a day, only when something is due within **3 days** or overdue.
- Schedules: `every_months` is one of `0` (once), `1`, `3`, `6`, `12`; due dates keep `due_day` (31st → last day of shorter months).
- Sheet tabs and columns exactly as spec §7.6, with two plan decisions: Recurring gains `due_day` (needed to keep the day of month) and drops `calendar_event_id` (events are found by a tag instead, so no server-owned column is needed).
- Calendar or email failures must never stop data from saving.
- Every command works in PowerShell; no secrets in the repo.

## Review Focus

1. **Month-end and leap-year due dates** (31 Jan → 28/29 Feb → 31 Mar; paid early or late): the next date stays on the anchored day. Test: Task 3 `addMonthsKeepingDay`.
2. **Dictated and casual numbers** (`3.000`, `3,000`, `3k`, `1.5k`, `3 thousand`, `0.5 kg`, "two kilos of tomatoes for 3000"): read the way a person meant. Tests: Task 4 `parseEntryText reads Iraqi and spoken numbers`.
3. **Deleted and pending records in balances** (a deleted spend, a deletion marker waiting to sync): never counted. Test: Task 3 `computeBalances ignores deleted records`.
4. **Data from before the upgrade** (phone receipts without `paid_from`; Sheet rows with empty new columns): read as everyday money, nothing skipped. Tests: Task 2 `version 2 upgrade fills paid_from` and Task 5 `old Receipts rows read as everyday`.
5. **Reminders failing** (Calendar or Mail permission not yet granted, quota hit): the records still save and the request still succeeds. Test: Task 6 `saveRecords succeeds when the calendar fails`.

---

### Task 1: Remove Gemini and the AI capture pipeline

**Files:**
- Delete: `apps-script/Gemini.js`, `src/capture/queue.ts`, `src/capture/audio.ts`, `tests/capture/queue.test.ts`, `tests/capture/audio.test.ts`, `tests/apps-script/gemini.test.ts`, `tests/screens/add.test.tsx`
- Modify: `apps-script/Code.js` (drop `parse` route), `src/hooks/useBackgroundWork.ts` (drop `processQueue`), `src/screens/AddScreen.tsx` (drop Scan/Upload/Voice and the Ready/Waiting/Failed lists; keep heading, badges, budget banner, Type it, toast), `src/screens/ReviewScreen.tsx` (drop the `?capture=` path and `discardCapture`), `tests/App.test.tsx`, `tests/screens/review.test.tsx`, `tests/screens/helpers.tsx`
- Test: `tests/apps-script/sheet.test.ts` (takes over the "Apps Script lists match the app lists" test from the deleted gemini test)

**Interfaces:**
- Produces: no `parse` action; `useBackgroundWork()` only installs sync triggers and calls `navigator.storage.persist`. `compressImage`/`targetSize` stay in `src/capture/image.ts` for attachments (Task 10).

- [ ] **Step 1: Write the failing tests**

```tsx
// tests/App.test.tsx
test('the Add screen offers typing and nothing that needs the AI', async () => {
  render(<App />)
  expect(await screen.findByRole('link', { name: 'Type it' })).toBeInTheDocument()
  for (const gone of ['Scan receipt', 'Upload', 'Voice']) expect(screen.queryByText(gone)).toBeNull()
})
// tests/apps-script/code.test.ts (with `import { existsSync } from 'node:fs'`):
test('the app no longer reads captures', () => {
  expect(existsSync(new URL('../../apps-script/Gemini.js', import.meta.url))).toBe(false)
})
```

- [ ] **Step 2: Run them.** `npx vitest run tests/App.test.tsx tests/apps-script`. Expected: FAIL (Scan receipt still shown; Gemini.js exists).
- [ ] **Step 3: Delete and trim the files listed above.** Move the lists-match test into `sheet.test.ts`. Remove the review tests that seed captures; keep manual, edit, USD, rows, quantities, delete tests.
- [ ] **Step 4: Run everything.** `npm test -- --run`, `npx tsc -b`, `npm run lint`. Expected: all pass, no unused-import warnings.
- [ ] **Step 5: Commit.** `git add -A; git commit -m "refactor: remove Gemini and the AI capture pipeline"`

---

### Task 2: Data model version 2

**Files:**
- Modify: `src/domain/types.ts`, `src/db/db.ts`, `src/db/repo.ts` (`SaveMeta`)
- Create: `src/db/records.ts`
- Test: `tests/db/records.test.ts`, `tests/db/repo.test.ts`

**Interfaces:**
- Produces (`types.ts`):

```ts
export const SOURCES = ['photo', 'file', 'voice', 'manual', 'text', 'recurring'] as const
export const EVERY_MONTHS = [0, 1, 3, 6, 12] as const; export type EveryMonths = (typeof EVERY_MONTHS)[number]
export type MoveType = 'to_savings' | 'from_savings' | 'update'
interface Synced { sync_status: 'pending' | 'synced'; deleted: boolean }     // phone only
// Receipt gains: paid_from: string /* 'everyday' or a savings id */; recurring_id: string | null
export interface Income extends Synced { id: string; date: string; amount: number; currency: Currency; fx_rate: number; amount_iqd: number; note: string; created_at: string; updated_at: string }
export interface SavingsPlace extends Synced { id: string; name: string; currency: Currency; goal: number | null; archived: boolean; created_at: string; updated_at: string }
export interface Move extends Synced { id: string; date: string; type: MoveType; savings_id: string | null; amount: number; currency: Currency; fx_rate: number; amount_iqd: number; note: string; created_at: string; updated_at: string }
export interface Recurring extends Synced { id: string; name: string; category: Category; amount: number; varies: boolean; currency: Currency; every_months: EveryMonths; due_day: number; next_due: string; pay_from: string; active: boolean; created_at: string; updated_at: string }
```
  The `Capture` type is deleted.
- Produces (`db.ts`): Dexie `'spending'` version 2: `income: 'id, date, sync_status'`, `savings: 'id, sync_status'`, `moves: 'id, date, savings_id, sync_status'`, `recurring: 'id, next_due, sync_status'`, `captures: null`; upgrade sets `paid_from = 'everyday'` and `recurring_id = null` on receipts that lack them. Keep the version 1 declaration.
- Produces (`records.ts`):

```ts
export type RecordTable = 'income' | 'savings' | 'moves' | 'recurring'
export type RecordOf<T extends RecordTable>   // Income | SavingsPlace | Move | Recurring
export type NewRecord<T extends RecordTable> = Omit<RecordOf<T>, 'id' | 'created_at' | 'updated_at' | 'sync_status' | 'deleted'> & { id?: string }
saveRecord<T extends RecordTable>(table: T, fields: NewRecord<T>): Promise<RecordOf<T>>   // new id or replace; keeps created_at; updated_at = now; pending; deleted false
deleteRecord(table: RecordTable, id: string): Promise<void>   // marker: deleted true, pending, updated_at bumped
listRecords<T extends RecordTable>(table: T): Promise<RecordOf<T>[]>   // without deleted, sorted by date/next_due/name
```
- Produces (`repo.ts`): `SaveMeta` gains `paid_from?: string` (default `'everyday'`, kept on edit) and `recurring_id?: string | null` (default `null`, kept on edit).

- [ ] **Step 1: Write the failing tests**

```ts
test('saveRecord creates, replaces and keeps created_at', async () => {
  vi.setSystemTime(new Date('2026-12-01T10:00:00Z'))
  const a = await saveRecord('income', { date: '2026-12-01', amount: 50000, currency: 'IQD', fx_rate: 1, amount_iqd: 50000, note: 'from dad' })
  expect(a).toMatchObject({ sync_status: 'pending', deleted: false, created_at: '2026-12-01T10:00:00.000Z' })
  vi.setSystemTime(new Date('2026-12-02T10:00:00Z'))
  const b = await saveRecord('income', { ...a, amount: 60000, amount_iqd: 60000 })
  expect(b).toMatchObject({ id: a.id, created_at: a.created_at, updated_at: '2026-12-02T10:00:00.000Z' })
  expect(await listRecords('income')).toHaveLength(1)
})
test('deleteRecord leaves a pending marker that listRecords hides', async () => { /* deleted true, pending, updated_at bumped; list → [] */ })
test('version 2 upgrade fills paid_from', async () => {
  /* open a raw Dexie 'spending' at version 1 with the v1 stores, put a v1 receipt without paid_from, close;
     open db (v2) → receipt.paid_from === 'everyday', recurring_id === null; db.tables has income, savings, moves, recurring and no captures */
})
test('saveReceipt records where the money came from', async () => { /* paid_from 'sav1', recurring_id 'rec1' stored; edit without them keeps them; new without them → 'everyday', null */ })
```

- [ ] **Step 2: Run them.** `npx vitest run tests/db`. Expected: FAIL (`records.ts` missing).
- [ ] **Step 3: Implement** the types, the version 2 schema with its upgrade, `records.ts` (one generic implementation for all four tables, ids from `crypto.randomUUID()`), and the `SaveMeta` fields. Update every place that built a `Receipt` in tests (`paid_from`, `recurring_id`).
- [ ] **Step 4: Run everything.** `npm test -- --run` and `npx tsc -b`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -am "feat: data model for income, savings, moves and recurring payments"` (add the new files first).

---

### Task 3: Money rules: schedule, set-aside, balances

**Files:**
- Create: `src/money/schedule.ts`, `src/money/balances.ts`
- Test: `tests/money/schedule.test.ts`, `tests/money/balances.test.ts`

**Interfaces:**
- Consumes: types from Task 2; `addDays`, `localDate` (`src/domain/dates.ts`); `toIqd` (`src/domain/money.ts`).
- Produces:

```ts
// schedule.ts
addMonthsKeepingDay(date: string, months: number, dueDay: number): string
nextDueAfter(r: Pick<Recurring, 'next_due' | 'every_months' | 'due_day'>): string | null   // null when once
daysUntil(date: string, today: string): number
dueLabel(days: number): string          // 'today' | 'tomorrow' | 'in 5 days' | 'overdue by 1 day' | 'overdue by 3 days'
scheduleLabel(every: EveryMonths): string // 'Once' | 'Monthly' | 'Every 3 months' | 'Every 6 months' | 'Yearly'
dueSoon(recurring: Recurring[], today: string, days?: number): Array<{ recurring: Recurring; days: number }>   // active, not deleted, days ≤ 30, ascending (overdue first)
// balances.ts
setAsideFor(r: Recurring, today: string, usdToIqd: number | null): number
interface SavingsBalance { place: SavingsPlace; balance: number /* own currency */; balance_iqd: number }
interface Balances { everyday: number; setAside: number; safeToSpend: number; savings: SavingsBalance[]; savingsTotal: number; total: number }
computeBalances(input: { receipts: Receipt[]; income: Income[]; moves: Move[]; savings: SavingsPlace[]; recurring: Recurring[]; today: string; usdToIqd: number | null }): Balances
```

Rules (spec §7.5): a receipt's IQD value is `toIqd(items_total, currency, fx_rate)`; everyday = updates with `savings_id null` + income − receipts paid from everyday − `to_savings` + `from_savings` (all `amount_iqd`); a place = its updates + `to_savings` − `from_savings` (own `amount`) − receipts paid from it (converted through IQD at their rate); `balance_iqd` uses `usdToIqd` for USD places; deleted records and archived places are ignored. Set-aside for an active everyday payment: full amount (IQD at `usdToIqd`) when `daysUntil ≤ 30`; otherwise `round(amount × clamp(elapsed / span, 0, 1))` where the window starts one schedule before `next_due` (or at `created_at`'s date for once) and ends 30 days before `next_due`. A USD payment with no rate sets aside 0.

- [ ] **Step 1: Write the failing tests**

```ts
test('addMonthsKeepingDay keeps the day and clamps to month end', () => {
  expect(addMonthsKeepingDay('2027-01-31', 1, 31)).toBe('2027-02-28')
  expect(addMonthsKeepingDay('2027-02-28', 1, 31)).toBe('2027-03-31')
  expect(addMonthsKeepingDay('2028-01-31', 1, 31)).toBe('2028-02-29')
  expect(addMonthsKeepingDay('2026-08-31', 6, 31)).toBe('2027-02-28')
  expect(addMonthsKeepingDay('2026-12-15', 1, 15)).toBe('2027-01-15')
  expect(addMonthsKeepingDay('2027-03-31', -1, 31)).toBe('2027-02-28')
})
test('nextDueAfter and labels', () => {
  expect(nextDueAfter({ next_due: '2026-12-15', every_months: 3, due_day: 15 })).toBe('2027-03-15')
  expect(nextDueAfter({ next_due: '2026-12-15', every_months: 0, due_day: 15 })).toBeNull()
  expect([0, 1, 5, -1, -3].map(dueLabel)).toEqual(['today', 'tomorrow', 'in 5 days', 'overdue by 1 day', 'overdue by 3 days'])
  expect(EVERY_MONTHS.map(scheduleLabel)).toEqual(['Once', 'Monthly', 'Every 3 months', 'Every 6 months', 'Yearly'])
})
test('dueSoon lists overdue first and skips later, ended and deleted payments', () => {
  /* today 2026-12-01; next_due 2026-11-28 (−3), 2026-12-01 (0), 2026-12-13 (12), 2027-01-10 (40), one inactive, one deleted → days [-3, 0, 12] */
})
test('setAsideFor', () => {
  const today = '2026-12-01'
  expect(setAsideFor(rec({ amount: 25000, next_due: '2026-12-03', every_months: 1 }), today, null)).toBe(25000)
  expect(setAsideFor(rec({ amount: 25000, next_due: '2026-11-20', every_months: 1 }), today, null)).toBe(25000)   // overdue
  expect(setAsideFor(rec({ amount: 1500000, next_due: '2027-03-01', every_months: 6, due_day: 1 }), today, null)).toBe(903974)
  expect(setAsideFor(rec({ amount: 600000, next_due: '2027-05-01', every_months: 0, created_at: '2026-11-01T08:00:00.000Z' }), today, null)).toBe(119205)
  expect(setAsideFor(rec({ amount: 10, currency: 'USD', next_due: '2026-12-06' }), today, 1310)).toBe(13100)
  expect(setAsideFor(rec({ pay_from: 'sav1', next_due: '2026-12-03' }), today, null)).toBe(0)
  expect(setAsideFor(rec({ active: false, next_due: '2026-12-03' }), today, null)).toBe(0)
})
test('computeBalances', () => {
  /* updates: everyday +100,000; S1 (IQD) +1,000,000; S2 (USD) +1,000. income 500,000. receipts: everyday 30,000; paid_from S1 20,000.
     moves: to_savings S1 200,000; from_savings S1 50,000. recurring: internet 25,000 due 2026-12-03 everyday; tuition from S1. rate 1310.
     → everyday 420,000; setAside 25,000; safeToSpend 395,000; S1 1,130,000; S2 balance 1,000, balance_iqd 1,310,000; savingsTotal 2,440,000; total 2,860,000 */
})
test('computeBalances ignores deleted records', () => { /* add a deleted receipt 9,999, a deleted income, a deleted move, an archived place → same numbers as above */ })
```

- [ ] **Step 2: Run them.** `npx vitest run tests/money`. Expected: FAIL (modules missing).
- [ ] **Step 3: Implement both modules** to the signatures and rules above.
- [ ] **Step 4: Run them.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat: schedule, set-aside and balance rules"`

---

### Task 4: Quick text reader

**Files:**
- Create: `src/entry/parseText.ts`, `src/entry/categories.ts`
- Modify: `src/db/repo.ts` (add `categoryHistory`)
- Test: `tests/entry/parseText.test.ts`, `tests/entry/categories.test.ts`, `tests/db/repo.test.ts`

**Interfaces:**
- Consumes: `parseAmount`, `parseQuantity` (`src/domain/money.ts`), `addDays`, `ParsedDraft`, `DraftItem`, `Category`, `PaymentMethod`.
- Produces:

```ts
// parseText.ts
export interface TextEntry { draft: ParsedDraft; problems: string[] }   // problems: the segments it couldn't read, as typed
parseEntryText(text: string, opts: { today: string; categoryFor: (name: string) => Category }): TextEntry
// categories.ts
guessCategory(name: string, history: Map<string, Category>): Category   // history keys are lower-case names
// repo.ts
categoryHistory(): Promise<Map<string, Category>>   // lower-case item name → category of its most recent item (by date, then updated_at)
```

Reading rules (spec §7.2, decided here):
- Segments split on new lines, commas and the word `and`. Empty segments are ignored.
- Removed from a segment before reading items, and applied to the whole entry: `at <store>` (to the end of the segment; first letter of each word capitalised), payment words `cash`, `card`, `fib`, `zaincash` / `zain cash`, `qi` → that payment method, `yesterday` → date `today − 1`, `today`. A `$` before any amount makes the entry USD; otherwise IQD.
- Filler words `of`, `for`, `a`, `an`, `the`, `dinars`, `dinar`, `iqd` are dropped.
- Numbers: `3k` → 3000, `1.5k` → 1500, `<n> thousand` → n × 1000, otherwise `parseAmount(…, 'IQD')` (`3.000` and `3,000` are 3000). Quantities use `parseQuantity` (`0.5`, `1,5`).
- Units: `kg`, `kilo`, `kilos`, `kilogram(s)` → kg; `g`, `gram(s)` → g; `l`, `liter(s)`, `litre(s)` → l; `ml`; `pc`, `pcs`, `piece(s)` → pc; `pack(s)`, `packet(s)` → pack.
- Item forms, in this order: `<qty> <unit>? <name> <amount>`; `<name> <qty> x <price>` (unit price); `<name> <qty> <price> each` (unit price); `<name> <amount>`; `<amount> <name>`. Quantity defaults to 1 and unit to `pc`; a line total is `null` when a unit price was given.
- Names: plural to singular (`-oes` → `o`, `-ies` → `y`, trailing `s` unless `ss`), each word capitalised.
- A segment without both a name and an amount is a problem.
- `guessCategory`: history first; then these words anywhere in the lower-case name — Transport: taxi, uber, careem, fuel, petrol, gas, bus, parking · Café: coffee, tea, latte, cafe, café, juice · Bills: internet, phone, mobile, electricity, generator, water bill, rent, subscription · Health: pharmacy, medicine, doctor, clinic, dentist · Food: restaurant, lunch, dinner, breakfast, sandwich, shawarma, pizza, burger, falafel · Shopping: clothes, shoes, shirt, bag, gift · Groceries: tomato, bread, milk, egg, rice, sugar, oil, cheese, chicken, meat, fruit, vegetable, potato, onion, cucumber, yogurt, flour; otherwise `Other`.

- [ ] **Step 1: Write the failing tests**

```ts
const read = (text: string) => parseEntryText(text, { today: '2026-12-01', categoryFor: (n) => guessCategory(n, new Map()) })
const lines = (text: string) => read(text).draft.items.map((i) => [i.item, i.quantity, i.unit, i.unit_price, i.line_total, i.category])

test('the forms from the design', () => {
  expect(lines('2 kg tomato 3000')).toEqual([['Tomato', 2, 'kg', null, 3000, 'Groceries']])
  expect(lines('bread 3 x 250')).toEqual([['Bread', 3, 'pc', 250, null, 'Groceries']])
  expect(lines('eggs 30 200 each')).toEqual([['Egg', 30, 'pc', 200, null, 'Groceries']])
  expect(lines('taxi 5000')).toEqual([['Taxi', 1, 'pc', null, 5000, 'Transport']])
  expect(lines('5000 taxi')).toEqual([['Taxi', 1, 'pc', null, 5000, 'Transport']])
})
test('parseEntryText reads Iraqi and spoken numbers', () => {
  expect(lines('coffee 3k, rice 1.5k, gas 3 thousand, milk 1.000').map((l) => l[4])).toEqual([3000, 1500, 3000, 1000])
  expect(lines('0.5 kg cheese 4000')).toEqual([['Cheese', 0.5, 'kg', null, 4000, 'Groceries']])
  expect(lines('Two kilos of tomatoes for 3000')).toEqual([['Tomato', 2, 'kg', null, 3000, 'Groceries']])   // "two" → 2 for one..ten
})
test('store, payment, date and currency apply to the whole entry', () => {
  const e = read('2 kg tomato 3000, bread 500 and tea 1000 at corner shop card yesterday')
  expect(e.draft).toMatchObject({ store: 'Corner Shop', payment_method: 'card', date: '2026-11-30', currency: 'IQD' })
  expect(e.draft.items).toHaveLength(3)
  expect(read('netflix $12.50').draft).toMatchObject({ currency: 'USD', items: [expect.objectContaining({ line_total: 12.5 })] })
})
test('lines it cannot read are reported, not guessed', () => {
  expect(read('tomato\n3000\ntaxi 5000')).toMatchObject({ problems: ['tomato', '3000'], draft: { items: [expect.objectContaining({ item: 'Taxi' })] } })
  expect(read('   ')).toMatchObject({ problems: [], draft: { items: [] } })
})
test('guessCategory prefers his own history', () => {
  expect(guessCategory('Tea', new Map([['tea', 'Groceries']]))).toBe('Groceries')
  expect(guessCategory('Tea', new Map())).toBe('Café')
  expect(guessCategory('Socks', new Map())).toBe('Other')
})
test('categoryHistory uses the most recent category for a name', async () => { /* Tea saved as Café on 11-01, as Groceries on 11-20 → map.get('tea') === 'Groceries' */ })
```

- [ ] **Step 2: Run them.** `npx vitest run tests/entry tests/db`. Expected: FAIL (modules missing).
- [ ] **Step 3: Implement** `parseText.ts`, `categories.ts` and `categoryHistory` to the rules above. Number words one…ten map to 1…10.
- [ ] **Step 4: Run them.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat: quick text reader"`

---

### Task 5: Apps Script: new tabs and generic record actions

**Files:**
- Modify: `apps-script/Sheet.js`, `apps-script/Code.js`
- Test: `tests/apps-script/sheet.test.ts`, `tests/apps-script/code.test.ts`

**Interfaces:**
- Produces (Sheet.js, pure, exported for tests):
  - `HEADERS.Receipts` gains `paid_from`, `recurring_id` at the end; new `HEADERS.Income`, `HEADERS.Savings`, `HEADERS.Moves`, `HEADERS.Recurring` in the column order of spec §7.6, with Recurring = `id, name, category, amount, varies, currency, every_months, due_day, next_due, pay_from, active, created_at, updated_at`.
  - New field types: `paidFrom` (empty → `'everyday'`), `boolean` (true/false or `TRUE`/`FALSE`; anything else is unreadable), `everyMonths` (0, 1, 3, 6, 12), `moveType`, `dueDay` (1–31), `requiredText` (`name`); `goal` nullable number; `savings_id`, `recurring_id` nullable text; `source` list gains `text`, `recurring`.
  - `RECORD_TABS = ['Income', 'Savings', 'Moves', 'Recurring']`
  - `missingColumns(existing: string[], wanted: string[]): string[]` — the wanted names after the existing ones; throws `Error('Columns are out of order in <tab>')` when `existing` is not a prefix of `wanted`.
- Produces (wrappers, not unit-tested): `sheet_(tab)` creates a missing tab with headers, frozen row and formats, and appends missing header columns; `upsertRecords(tab, records)`, `deleteRecordsById(tab, ids)`; `readAll()` also returns `income`, `savings`, `moves`, `recurring` (skipped rows counted together).
- Produces (HTTP API):
  - `saveRecords` `{ tab, records }` → `{ saved: number }` (locked)
  - `deleteRecords` `{ tab, ids }` → `{ deleted: number }` (locked)
  - `tab` outside `RECORD_TABS` → `BAD_REQUEST`
  - `pull` returns `{ receipts, items, budgets, income, savings, moves, recurring, skipped }`

- [ ] **Step 1: Write the failing tests**

```ts
test('old Receipts rows read as everyday', () => {
  const row = S.rowFromRecord('Receipts', receipt).slice(0, 13)        // a row written before the upgrade
  expect(S.recordFromRow('Receipts', row, fmt)).toMatchObject({ paid_from: 'everyday', recurring_id: null })
})
test('new tabs round-trip and reject bad cells', () => {
  for (const [tab, record] of [['Income', income], ['Savings', place], ['Moves', move], ['Recurring', recurring]] as const)
    expect(S.recordFromRow(tab, S.rowFromRecord(tab, record), fmt)).toEqual(record)
  expect(S.recordFromRow('Recurring', withCol(recRow, 'every_months', 2, 'Recurring'), fmt)).toBeNull()
  expect(S.recordFromRow('Recurring', withCol(recRow, 'active', 'maybe', 'Recurring'), fmt)).toBeNull()
  expect(S.recordFromRow('Recurring', withCol(recRow, 'active', 'FALSE', 'Recurring'), fmt).active).toBe(false)
  expect(S.recordFromRow('Moves', withCol(moveRow, 'type', 'gift', 'Moves'), fmt)).toBeNull()
  expect(S.recordFromRow('Savings', withCol(placeRow, 'name', '', 'Savings'), fmt)).toBeNull()
})
test('missingColumns adds new columns only at the end', () => {
  expect(S.missingColumns(['id', 'date'], ['id', 'date', 'paid_from'])).toEqual(['paid_from'])
  expect(S.missingColumns(['id', 'date', 'paid_from'], ['id', 'date', 'paid_from'])).toEqual([])
  expect(() => S.missingColumns(['date', 'id'], ['id', 'date'])).toThrow('out of order')
})
test('record actions only accept the record tabs', () => {
  const { deps: d } = deps({ saveRecords: C.recordAction('save', () => 0) })   // C.recordAction validates tab and list, then calls through
  expect(C.handleRequest(body({ token: 'secret', action: 'saveRecords', data: { tab: 'Items', records: [] } }), d)).toMatchObject({ code: 'BAD_REQUEST' })
  expect(C.handleRequest(body({ token: 'secret', action: 'saveRecords', data: { tab: 'Income', records: [] } }), d)).toEqual({ ok: true, data: { saved: 0 } })
})
```
  `C.recordAction(kind: 'save' | 'delete', run: (tab, list) => number)` is a pure helper in Code.js returning an action `{ lock: true, run }`.

- [ ] **Step 2: Run them.** `npx vitest run tests/apps-script`. Expected: FAIL.
- [ ] **Step 3: Implement** the headers, field types, `missingColumns`, `recordAction`, the wrappers, the two actions and the larger `pull`. `setup()` calls `sheet_()` for every tab so an existing Sheet is brought up to date.
- [ ] **Step 4: Run them.** Expected: PASS. Run `npm test -- --run` and `npm run lint`.
- [ ] **Step 5: Commit.** `git commit -m "feat: Sheet tabs and actions for income, savings, moves and payments"`

---

### Task 6: Apps Script: Calendar reminders and the email backup

**Files:**
- Create: `apps-script/Reminders.js`
- Modify: `apps-script/Code.js` (`saveRecords`/`deleteRecords` for `Recurring` call the reminder sync without blocking; `setup()` creates the Money calendar and the daily trigger), `apps-script/appsscript.json` only if clasp reports a manifest change
- Test: `tests/apps-script/reminders.test.ts`, `tests/apps-script/code.test.ts`

**Interfaces:**
- Consumes: `HEADERS.Recurring` records from Task 5.
- Produces (pure, exported):

```js
eventSpec(recurring, today) → { title: string, date: string, reminders: [4320, 0] } | null   // null when inactive
dueDigest(recurringRecords, today) → { subject: string, body: string } | null
withoutBlocking(fn) → { ok: true } | { ok: false, message }   // runs fn, never throws
```
  Titles: `Pay Internet — 25,000 IQD`, `Pay Netflix — $12.50`. Digest covers active payments with `next_due` within 3 days or overdue, soonest first; one payment → subject `Due soon: Internet 25,000 IQD in 3 days` (or `today`, `tomorrow`, `overdue by 2 days`); several → `Due soon: 3 payments`; body has one line per payment, `Internet — 25,000 IQD — due Fri 4 Dec (in 3 days)`, and the app link `https://itsalhamzah.github.io/spending-tracker/`.
- Produces (wrappers): `syncReminders_()` keeps one 09:00–09:15 event per active payment in the `Money` calendar (`MONEY_CALENDAR_ID` Script Property; created if missing), tagged `recurring_id`, found by scanning the calendar from one year back to two years ahead; it moves, retitles or deletes events to match. `dailyCheck()` (trigger target, ~08:00 Asia/Baghdad): `syncReminders_()` then emails the digest to `Session.getEffectiveUser().getEmail()` with `MailApp` when there is one.

- [ ] **Step 1: Write the failing tests**

```ts
test('eventSpec', () => {
  expect(R.eventSpec(rec({ name: 'Internet', amount: 25000, next_due: '2026-12-04' }), '2026-12-01'))
    .toEqual({ title: 'Pay Internet — 25,000 IQD', date: '2026-12-04', reminders: [4320, 0] })
  expect(R.eventSpec(rec({ name: 'Netflix', amount: 12.5, currency: 'USD' }), '2026-12-01').title).toBe('Pay Netflix — $12.50')
  expect(R.eventSpec(rec({ active: false }), '2026-12-01')).toBeNull()
})
test('dueDigest', () => {
  expect(R.dueDigest([rec({ next_due: '2026-12-10' })], '2026-12-01')).toBeNull()
  const one = R.dueDigest([rec({ name: 'Internet', amount: 25000, next_due: '2026-12-04' })], '2026-12-01')
  expect(one.subject).toBe('Due soon: Internet 25,000 IQD in 3 days')
  expect(one.body).toContain('Internet — 25,000 IQD — due Fri 4 Dec (in 3 days)')
  const many = R.dueDigest([rec({ next_due: '2026-11-29' }), rec({ next_due: '2026-12-01' }), rec({ next_due: '2026-12-02' })], '2026-12-01')
  expect(many.subject).toBe('Due soon: 3 payments')
  expect(many.body.indexOf('overdue by 2 days')).toBeLessThan(many.body.indexOf('today'))
})
test('saveRecords succeeds when the calendar fails', () => {
  expect(R.withoutBlocking(() => { throw new Error('Calendar permission needed') })).toEqual({ ok: false, message: 'Calendar permission needed' })
  expect(R.withoutBlocking(() => {})).toEqual({ ok: true })
})
```

- [ ] **Step 2: Run them.** `npx vitest run tests/apps-script/reminders.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `Reminders.js` and the Code.js wiring (the Recurring save/delete actions return their counts even when `withoutBlocking` reports a failure).
- [ ] **Step 4: Run them.** Expected: PASS; `npm test -- --run`, `npm run lint`.
- [ ] **Step 5: Deploy the script.** `cd apps-script; clasp push --force; clasp update-deployment <deployment id> --description "Spending Tracker API"` (id from `clasp list-deployments`). If clasp is no longer signed in, ask Alhamzah to run `clasp login` the same way as before. Expected: `Redeployed <id> @<n>`.
- [ ] **Step 6: Commit.** `git commit -m "feat: Calendar reminders and daily email backup"`

---

### Task 7: Sync for the new records

**Files:**
- Modify: `src/sync/sync.ts`
- Test: `tests/sync/sync.test.ts`

**Interfaces:**
- Consumes: `RecordTable`, record types (Task 2); actions `saveRecords`, `deleteRecords`, the larger `pull` (Task 5).
- Produces: `pushPending()` and `pullAll()` keep their signatures and also cover the four record tables. Table → tab: `income → Income`, `savings → Savings`, `moves → Moves`, `recurring → Recurring`. Record tables push **after** receipts and budgets, deletions before saves, saves in batches of 50; a record becomes synced only if its `updated_at` is unchanged; confirmed deletions are removed locally. `pullAll()` applies the same pending/synced rules to each record table inside the existing transaction.

- [ ] **Step 1: Write the failing tests**

```ts
test('new records are sent with saveRecords and marked synced', async () => {
  await saveRecord('income', income50k); await saveRecord('recurring', internet)
  handler = confirmAll   // extended: saveRecords → { saved: records.length }, deleteRecords → { deleted: ids.length }
  await expect(pushPending()).resolves.toEqual({ pushed: 2, failed: 0 })
  expect(calls.map((c) => [c.action, c.data.tab])).toEqual([['saveRecords', 'Income'], ['saveRecords', 'Recurring']])
  expect(Object.keys(calls[0].data.records[0])).not.toContain('sync_status')
  expect((await db.income.toArray())[0].sync_status).toBe('synced')
})
test('deleted records go out with deleteRecords and are removed', async () => {})
test('an edit during the push keeps a record pending', async () => {})
test('receipts still sync when the record actions fail', async () => {
  /* handler: saveRecords → { ok: false, code: 'BAD_REQUEST', message: 'Unknown action' }; a pending receipt and income → receipt synced, income pending, failed 1 */
})
test('pullAll merges every record table', async () => {
  /* local: income A pending, income B synced, place C synced; server: income A', B', D; no places
     → A unchanged, B replaced, C removed, D added (synced) */
})
```

- [ ] **Step 2: Run them.** `npx vitest run tests/sync`. Expected: FAIL.
- [ ] **Step 3: Implement** the record tables in `pushOnce` and `pullAll`, sharing one helper for the four tables.
- [ ] **Step 4: Run them.** Expected: PASS; `npm test -- --run`.
- [ ] **Step 5: Commit.** `git commit -m "feat: sync income, savings, moves and payments"`

---

### Task 8: Paying recurring payments, and the Payments screen

**Files:**
- Create: `src/money/payments.ts`, `src/screens/PaymentsScreen.tsx`, `src/screens/components/PaymentForm.tsx`
- Modify: `src/App.tsx` (add the `/payments` route; the tab itself comes in Task 9)
- Test: `tests/money/payments.test.ts`, `tests/screens/payments.test.tsx`

**Interfaces:**
- Consumes: `saveRecord`, `listRecords` (Task 2); `saveReceipt` (repo); `nextDueAfter`, `scheduleLabel`, `dueLabel`, `daysUntil` (Task 3); `pushPending` (Task 7); `completeDraft`; `loadSettings`.
- Produces:

```ts
payRecurring(id: string, opts: { amount: number; date: string; fxRate: number }): Promise<Receipt>
// one receipt: store = name, one item (name, category, quantity 1, unit 'pc', unit_price = line_total = amount), currency of the payment,
// source 'recurring', recurring_id = id, paid_from = pay_from; then next_due = nextDueAfter(...) or active = false for once
skipRecurring(id: string): Promise<void>    // next_due advanced (once → active false), nothing recorded
endRecurring(id: string): Promise<void>     // active false
```
  Route `/payments`: active payments by next due (name, amount — `~25,000 IQD` when `varies` — schedule label, due label), then ended ones collapsed. "Add payment" and tapping a row open `PaymentForm` with: name, amount, varies, category, schedule (Once / Monthly / Every 3 months / Every 6 months / Yearly), next due date, pay from (Everyday money or a savings place), currency (IQD; USD under "More"). Saving sets `due_day` to the day of the chosen date and starts `pushPending()`. A USD payment can't be saved before a USD rate is set (same message as Review). Edit offers Skip, End and Delete.

- [ ] **Step 1: Write the failing tests**

```ts
test('payRecurring records the payment and moves the due date', async () => {
  const r = await saveRecord('recurring', rec({ name: 'Internet', amount: 25000, category: 'Bills', every_months: 1, due_day: 31, next_due: '2027-01-31' }))
  const receipt = await payRecurring(r.id, { amount: 25000, date: '2027-01-30', fxRate: 1 })
  expect(receipt).toMatchObject({ store: 'Internet', source: 'recurring', recurring_id: r.id, paid_from: 'everyday', items_total: 25000, date: '2027-01-30' })
  expect((await db.recurring.get(r.id))!.next_due).toBe('2027-02-28')
})
test('a varying bill records the real amount; a one-time payment ends', async () => {})
test('skip and end', async () => {})
test('Payments screen: add a monthly payment', async () => {
  /* fill Name 'Internet', Amount '25,000', Schedule 'Monthly', Next due '2026-12-03', Save → listed as 'Internet', '25,000 IQD', 'Monthly', 'in 2 days'; db record due_day 3, pending */
})
test('Payments screen: a USD payment needs a rate first', async () => {})
```

- [ ] **Step 2: Run them.** `npx vitest run tests/money/payments.test.ts tests/screens/payments.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement** `payments.ts`, `PaymentForm`, `PaymentsScreen`, and the `/payments` route.
- [ ] **Step 4: Run them.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat: recurring payments screen and paying"`

---

### Task 9: Home screen and the new tabs

**Files:**
- Create: `src/screens/HomeScreen.tsx`, `src/screens/components/BalanceHeader.tsx`, `src/screens/components/DueSoon.tsx`, `src/hooks/useBalances.ts`
- Modify: `src/App.tsx` (routes), `src/screens/components/TabBar.tsx`, `src/screens/InsightsScreen.tsx` (link to Budgets), delete `src/screens/AddScreen.tsx` (its banner and badges move to Home)
- Test: `tests/screens/home.test.tsx`, `tests/App.test.tsx`

**Interfaces:**
- Consumes: `computeBalances`, `dueSoon`, `dueLabel` (Task 3); `payRecurring`, `skipRecurring` (Task 8); `listRecords`; `BudgetBanner`; `usePendingCount`; `useOnline`.
- Produces:
  - Tabs: **Home** `/`, **History** `/history`, **Payments** `/payments`, **Savings** `/savings` (placeholder until Task 11), **Insights** `/insights`. `/budgets` and `/settings` stay as routes; Insights links to Budgets; Home's header has a gear link (`aria-label="Settings"`) to `/settings`. `/add` redirects to `/`.
  - `useBalances(): Balances | undefined` — live query over receipts, income, moves, savings and recurring, with `today = localDate()` and `usdToIqd` from settings.
  - Home shows: "Safe to spend" (red with `short by …` below zero), `Everyday … · set aside …`, `Savings … · Total …`; tapping Everyday opens "Update everyday money" (actual amount → saves a Move `{ type: 'update', savings_id: null, amount: actual − everyday }`); Due soon rows with name, amount, due label (red when overdue) and **Paid**; a varying payment asks for the amount first (pre-filled with the usual one); a row menu offers Skip; the Offline and waiting-to-sync badges and the budget banner from the old Add screen. The quick entry box is added in Task 10.

- [ ] **Step 1: Write the failing tests**

```tsx
test('Home shows Safe to spend and what is due soon', async () => {
  /* seed the computeBalances fixture from Task 3 → 'Safe to spend' 395,000 IQD; 'Everyday 420,000 · set aside 25,000'; 'Savings 2,440,000 · Total 2,860,000';
     Due soon row 'Internet' '25,000 IQD' 'in 2 days' */
})
test('Paid records the payment and the row moves to next month', async () => { /* click Paid → receipt with recurring_id; Due soon no longer lists Internet (next due 30+ days away); pushPending called */ })
test('a varying bill asks for the amount', async () => {})
test('updating everyday money records the difference', async () => { /* 'Update everyday money' 500,000 → Move update amount 80,000; Safe to spend 475,000 */ })
test('tabs: Home, History, Payments, Savings, Insights; Settings from the gear', async () => {})
```

- [ ] **Step 2: Run them.** `npx vitest run tests/screens/home.test.tsx tests/App.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement** the hook, the components, Home, the tab bar and routes. Move the remaining Add-screen tests (badges, banner) to `home.test.tsx` and `budgets.test.tsx`.
- [ ] **Step 4: Run everything.** `npm test -- --run`, `npx tsc -b`, `npm run lint`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat: home screen with Safe to spend and Due soon"`

---

### Task 10: Quick entry box, and attachments in Review

**Files:**
- Create: `src/screens/components/QuickEntry.tsx`
- Modify: `src/screens/HomeScreen.tsx`, `src/screens/ReviewScreen.tsx`
- Test: `tests/screens/quick-entry.test.tsx`, `tests/screens/review.test.tsx`

**Interfaces:**
- Consumes: `parseEntryText` (Task 4), `guessCategory`, `categoryHistory` (Task 4), `completeDraft`, `draftErrors`, `saveReceipt`, `saveRecord`, `listRecords('savings')`, `pushPending`, `compressImage`.
- Produces:
  - `QuickEntry` with three modes, `Spent | Received | Move` (a radio group). **Spent**: a textarea (`aria-label="What did you buy?"`, `enterKeyHint="done"`) read on every change; preview rows `Name  qty unit  amount  Category` for `completeDraft(draft)`; problems listed in red; **Add** disabled while there are problems, no items, or `draftErrors` (USD rate); Add saves with `source: 'text'`, `paid_from: 'everyday'`, clears the box, shows "Saved", starts `pushPending()`. "Edit before saving" opens `/review` with `state: { draft, source: 'text' }`. **Received**: amount (`inputMode="decimal"`, `parseAmount`) and note → Income (IQD). **Move**: amount, direction (To savings / From savings) and savings place → Move; with no savings places it shows "Add a savings place first" linking to `/savings`.
  - `ReviewScreen` accepts `location.state.draft` (and `source`) as its starting form; an "Attach photo or PDF" file input (`accept="image/*,application/pdf"`) stores the file as `local_image` (images through `compressImage`, PDFs up to 10 MB, otherwise the message `PDF is larger than 10 MB`).

- [ ] **Step 1: Write the failing tests**

```tsx
test('typing a purchase previews it and Add saves it at once', async () => {
  /* type '2 kg tomato 3000, taxi 5000 at Mazi' → preview rows 'Tomato' '3,000 IQD' 'Groceries', 'Taxi' '5,000 IQD' 'Transport';
     Add → one receipt: store 'Mazi', source 'text', items_total 8000, 2 items; box empty; 'Saved'; pushPending called */
})
test('a line it cannot read blocks Add until fixed', async () => { /* 'tomato' → shows 'Couldn't read: tomato', Add disabled; type ' 1500' → enabled */ })
test('Received and Move', async () => { /* Received 50,000 'from dad' → Income amount_iqd 50000; Move 100,000 to 'Bank' → Move to_savings savings_id of Bank */ })
test('Edit before saving opens Review with the draft', async () => {})
test('Review keeps an attached photo with the receipt', async () => { /* compressImage mocked → local_image stored */ })
```

- [ ] **Step 2: Run them.** `npx vitest run tests/screens/quick-entry.test.tsx tests/screens/review.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement** `QuickEntry`, put it on Home under Due soon, and extend `ReviewScreen`.
- [ ] **Step 4: Run everything.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat: quick text entry, money in and moves"`

---

### Task 11: Savings screen

**Files:**
- Create: `src/screens/SavingsScreen.tsx`, `src/screens/components/SavingsForm.tsx`
- Modify: `src/App.tsx` (replace the placeholder)
- Test: `tests/screens/savings.test.tsx`

**Interfaces:**
- Consumes: `useBalances` (Task 9), `saveRecord`, `deleteRecord`, `listRecords('recurring')`, `formatAmount`, `pushPending`.
- Produces: `/savings` lists each place with its balance in its own currency (USD places also `≈ … IQD`), a goal bar when `goal` is set (`650,000 of 1,500,000`), and each active payment paid from it (`Spring tuition 1,500,000 IQD due 1 Mar`, with `Not enough yet` when the balance is lower); a savings total on top. "Add savings place": name, currency (IQD default), optional goal, starting balance (saved as an `update` Move). Per place: "Update balance" (actual → `update` Move with the difference), "Move money" (To savings / From savings), "Archive". Every save starts `pushPending()`.

- [ ] **Step 1: Write the failing tests**

```tsx
test('add a savings place with a starting balance and a goal', async () => {
  /* name 'Tuition fund', goal '1,500,000', start '650,000' → listed with '650,000 IQD' and '650,000 of 1,500,000'; one update Move of 650,000 */
})
test('a dollar place shows dollars and IQD', async () => { /* rate 1310, '$1,000' → '$1,000.00' and '≈ 1,310,000 IQD' */ })
test('payments paid from a place warn when it is short', async () => {})
test('update balance records the difference', async () => {})
```

- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement** the screen and form.
- [ ] **Step 4: Run everything.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat: savings screen"`

---

### Task 12: History and Insights cover everything

**Files:**
- Modify: `src/screens/HistoryScreen.tsx`, `src/screens/InsightsScreen.tsx`, `src/insights/summary.ts`
- Test: `tests/screens/history.test.tsx`, `tests/screens/insights.test.tsx`, `tests/insights/summary.test.ts`

**Interfaces:**
- Consumes: `listRecords('income' | 'moves' | 'savings')`, `deleteRecord`, existing receipts.
- Produces:
  - History interleaves spending, payments (receipts with `recurring_id`), money in and moves under the same day headings, each with an icon and a label: spend → store or `No store`; payment → name with `Paid`; income → note or `Money in`, amount shown as `+50,000 IQD`; move → `To <place>` / `From <place>` / `Balance update`. Receipts open Review as today; income and moves open a small sheet with Delete (and amount/note edit for income).
  - `monthlySummary(items, month, income?: Income[])` gains `in_iqd: number` (default 0); Insights shows `In 750,000 · Out 384,500` under the month total, and a "Budgets" link to `/budgets`.

- [ ] **Step 1: Write the failing tests**

```tsx
test('History shows money in, moves and payments with the purchases', async () => { /* headings + rows: '+50,000 IQD' 'From dad', 'To Bank' '100,000 IQD', 'Internet' 'Paid' */ })
test('deleting money in from History', async () => {})
test('monthlySummary counts money in for the month', () => { expect(monthlySummary(items, '2026-11', [inc('2026-11-03', 500000), inc('2026-10-31', 1)]).in_iqd).toBe(500000) })
test('Insights shows money in and links to Budgets', async () => {})
```

- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run everything.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat: history and insights include money in, moves and payments"`

---

### Task 13: Docs, deploy and the iPhone check

**Files:**
- Modify: `README.md` (remove Gemini setup and the AI parts; add: run `setup` to approve Calendar and Gmail, enabling the Money calendar on the iPhone at `https://calendar.google.com/calendar/syncselect`, deleting `GEMINI_API_KEY`/`GEMINI_MODEL`), `docs/build-notes.md` (append this build's decisions)

- [ ] **Step 1: Full check.** `npm test -- --run`, `npx tsc -b`, `npm run lint`, `npm run build`. Expected: all pass. Look at Home, Payments, Savings, History at iPhone 15 size in Chromium (Playwright) and fix anything broken or crowded.
- [ ] **Step 2: Deploy.** Push `main` (Pages) and confirm the workflow is green; `clasp push --force` and `clasp update-deployment` if Apps Script changed since Task 6.
- [ ] **Step 3: Alhamzah's steps (manual).** In the Apps Script editor run `setup` and approve the new permissions (Calendar, send email). In Script Properties delete `GEMINI_API_KEY` and `GEMINI_MODEL`. If the iPhone uses the built-in Calendar app, tick **Money** at `https://calendar.google.com/calendar/syncselect`.
- [ ] **Step 4: iPhone acceptance** — spec §8, items 1–8. Fix failures one at a time with a failing test first.
- [ ] **Step 5: Commit and push.** `git commit -am "docs: money system setup and notes"; git push`
