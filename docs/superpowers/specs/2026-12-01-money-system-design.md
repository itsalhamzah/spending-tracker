# Money System: Design

Owner: Alhamzah · Written 2026-12-01 · Grows the existing Spending Tracker (see `docs/spending-tracker-plan.md` and `docs/build-notes.md`)

## 1. What and why

Alhamzah is a student in Iraq. His income is irregular (family support, occasional work) and so is his spending. He wants one place on his iPhone to manage his money for years to come, with two jobs:

1. **Never miss a payment.** Subscriptions, bills and college tuition come due on schedules. The app must make sure he knows in time and has the money ready.
2. **See where the money goes, so he can budget.** Every amount that comes in or goes out ends up in one history, with monthly totals by category.

He wants entry to be **simple and instant**, done on the phone, with **no API key**: nothing that expires, needs renewing, or costs money. The current app reads receipts with Gemini; that part goes away. Currency is almost always IQD. Arabic input is not a priority.

## 2. Goals

- **G1 Quick entry.** Typing `2 kg tomato 3000, bread 500 at Mazi` and tapping Add records a purchase in a few seconds, read on the phone with no network. The iPhone keyboard's dictation key gives voice entry through the same box.
- **G2 Money in.** Income is recorded whenever it arrives: amount and a short note. There is no monthly income to set up.
- **G3 Recurring payments.** Subscriptions, bills and tuition are listed once with their amount and schedule. The app shows what is due soon, and one tap on **Paid** records the payment as spending and moves the due date forward.
- **G4 Reminders.** Every upcoming payment appears in his Google Calendar with an alert, so his iPhone reminds him even when the app is closed, and an email backup arrives a few days before each due date.
- **G5 Everyday money and Safe to spend.** One running total for everyday money. The headline number is **Safe to spend**: everyday money minus what is set aside for upcoming payments.
- **G6 Savings.** Named savings places (a bank account, saved dollars, a tuition fund) with their own balances, kept apart from everyday money, plus a grand total.
- **G7 Where it went.** History, monthly totals by category, price history per item and optional category limits continue to work, now including paid bills and money in.
- **G8 Lifetime.** Everything stays free and key-free: GitHub Pages, his own Apps Script, his own Google Sheet and Calendar. The data stays in a Sheet he can always download as Excel.

## 3. Non-goals

- reading receipt photos, PDFs or voice notes automatically (the Gemini parts are removed)
- Arabic or other non-English text parsing
- separate wallets for everyday money (cash, FIB, ZainCash are one total)
- bank or card connections, investments, prices of gold or stocks
- loans and debts between people
- more than one user
- push notifications from the app itself (Calendar and email do the reminding)

## 4. Anti-goals (failures even if it technically works)

- Adding a purchase takes longer than writing it in Notes.
- A payment is missed because a reminder silently failed to appear.
- Safe to spend, the balances and the Sheet disagree with each other.
- Anything needs a key, a subscription, or yearly upkeep to keep working.
- An entry is lost or duplicated (carried over from the original spec).

## 5. Constraints

- Everything in the original spec's constraints still applies: free to run, GitHub Pages, Apps Script running as the user, iPhone home-screen web app first, works offline, IQD amounts are whole numbers, no secrets in the repo, the phone's IndexedDB is the working copy and the Sheet is the cloud copy.
- The app cannot run while closed on iOS, so reminders must live outside it.
- Reminders reach the iPhone only if the Google account's calendar is visible there. Alhamzah confirmed his iPhone already shows his Google calendar, and asked for an email backup as well.
- Apps Script will ask once for new permissions (Calendar, and sending email as him) after the change.
- USD stays possible but is out of the way: every currency picker defaults to IQD.

## 6. Approaches considered

| | Approach | Trade-off | Decision |
|---|---|---|---|
| 1 | **Grow the current app**: keep the phone app, offline storage, Sheet sync, History, Insights, Budgets, Settings, deploy and tests; remove Gemini; add quick text entry, money in, recurring payments, savings, balances and Calendar reminders | Reuses working, tested parts and keeps per-item detail (price history). The app is larger than a from-scratch ledger. | **Chosen** |
| 2 | Rebuild as a plain ledger: one line per entry (amount, category, note), one Sheet tab | Simplest model, but loses item detail and price history and discards working sync and screens: more work now for a small gain later | Rejected |
| — | Google Form plus Sheet formulas | No app to maintain, but slow to open, no offline use, no instant Safe to spend | Rejected |
| — | Phone-only app with no Google | Losing the phone loses everything; no laptop access | Rejected |
| — | Native iPhone app | Needs a Mac | Rejected |

## 7. The design

### 7.1 Screens and navigation

Bottom tabs: **Home · History · Payments · Savings · Insights**. Budgets move inside Insights. Settings opens from a gear on Home. *(Builder's proposal, see §9.)*

```
Home
┌──────────────────────────────────────────────┐
│ Safe to spend                    182,000 IQD │
│ Everyday 1,707,000 · set aside 1,525,000     │
│ Savings 3,250,000 · Total 4,957,000          │
├ Due soon ────────────────────────────────────┤
│ Internet          25,000 IQD  in 2 days [Paid] │
│ Spring tuition 1,500,000 IQD in 12 days [Paid] │
├──────────────────────────────────────────────┤
│ [ Spent | Received | Move ]                  │
│ [ 2 kg tomato 3000, taxi 5000 …     ] [Add]  │
│   Tomato  2 kg   3,000   Groceries           │
│   Taxi           5,000   Transport           │
└──────────────────────────────────────────────┘
```

- **Home**: Safe to spend with its parts, Due soon (overdue first, then the next 30 days), the budget banner from today's app, and the entry box.
- **History**: everything in date order (spending, money in, payments, moves), each with a small icon for its kind. Tapping opens it for editing or deleting, as today.
- **Payments**: all recurring payments with their next due date and amount. Add, edit, skip, end.
- **Savings**: each savings place with balance, goal progress, and any payment that will be paid from it.
- **Insights**: as today (month total, donut by category, bars by day, price history), plus money in for the month and the Budgets section.

### 7.2 Quick entry (G1)

The entry box has three modes: **Spent** (default), **Received**, **Move**.

**Spent**: the text is read on the phone as you type, and a preview of the lines appears under the box. **Add** saves it straight away as one entry; tapping the preview opens the full Review screen (today's screen) to edit before saving. Rules for reading:

- Items are separated by new lines, commas, or " and ".
- Anywhere in the text: `at <store>` sets the store; `cash`, `card`, `fib`, `zaincash`, `qi` set the payment method; `yesterday` sets the date (otherwise today).
- Item forms (examples):
  - `2 kg tomato 3000` → quantity 2, unit kg, Tomato, line total 3,000
  - `bread 3 x 250` → quantity 3, unit price 250, line total 750
  - `eggs 30 200 each` → quantity 30, unit price 200
  - `taxi 5000` or `5000 taxi` → one item, line total 5,000
- Numbers: `3000`, `3,000`, `3.000`, `3k`, `1.5k`, `3 thousand`; units `kg`, `kilo(s)`, `g`, `l`, `ml`, `pc(s)`, `piece(s)`, `pack(s)`; plurals become singular names; names get a capital first letter.
- Plain sentences (added 28 December 2026): "I went to KFC. I spent 5,000 and bought three pieces of fried chicken" → quantity 3, Fried Chicken, line total 5,000, store KFC. Verbs, "um" and "like" are skipped; the amount may come before or after the item; amounts and quantities may be spoken ("twenty five thousand", "half a kilo"); no currency said means IQD. `tests/entry/sentences.test.ts` and `tests/entry/spoken.txt` list what is read and what is reported instead.
- Category: the category last used for that item name in his own history; if none, a small built-in word list (taxi, fuel → Transport; coffee, tea → Café; internet, phone, electricity, generator → Bills; pharmacy, medicine → Health; restaurant, lunch, sandwich → Food; clothes, shoes → Shopping; common food words → Groceries); otherwise Other. Corrections in Review teach it for next time.
- A line it can't read is shown in red in the preview, and Add stays disabled until it is fixed or removed.
- An optional photo or PDF can be attached in Review; it is kept and uploaded to Drive as today.

**Received**: amount and a note (`50000 from dad`). Saved as money in.

**Move**: amount, direction (to savings or from savings) and which savings place.

### 7.3 Recurring payments (G3)

Each recurring payment has: name, category, usual amount, whether the amount varies (electricity) or is fixed (subscription), currency (IQD default), schedule (every 1, 3, 6 or 12 months, or once), next due date, and **pay from** (everyday money by default, or a savings place, e.g. tuition from a Tuition fund).

- **Paid**: records a spending entry for the payment (one item: the payment's name and category, source `recurring`, linked by `recurring_id`, `paid_from` set), then moves the next due date forward by the schedule, counted from the due date, not the day paid. A varying amount asks for the real amount first, pre-filled with the usual one. A one-time payment ends once paid.
- **Skip**: moves the due date forward without recording anything.
- **End**: stops it; its history stays.
- Due dates keep their day of the month (31st → last day of shorter months).
- Overdue payments stay at the top of Due soon, in red, until paid or skipped.

### 7.4 Reminders (G4)

Apps Script keeps one event in a dedicated Google Calendar called **Money** for each active recurring payment, on its next due date: title `Pay Internet — 25,000 IQD`, an alert 3 days before at 9:00 and one at 9:00 on the day. Events are created, moved or removed whenever a payment is saved, paid, skipped or ended, and a daily check (time-driven trigger) repairs anything out of step. *(Reminder times: builder's default, see §9.)*

**Email backup** (Alhamzah's choice): the same daily check sends him one email, from and to his own Google account, when any payment is due within 3 days or overdue, listing each with its amount and due date (subject like `Due soon: Internet 25,000 IQD in 3 days`). Days with nothing due send nothing. Gmail on his iPhone shows it as a notification. It uses Apps Script's built-in mail service: free, no key.

### 7.5 Balances and Safe to spend (G5, G6)

Amounts are converted to IQD at the receipt's or entry's rate, as today.

- **Everyday money** = balance updates + money in − spending paid from everyday money − moves to savings + moves from savings.
- **A savings place** = balance updates + moves in − moves out − spending paid from it.
- **Balance updates** ("I actually have X") record the difference from what the app worked out, so the totals match reality again. The first one sets the starting amount.
- **Set aside** = for each active payment paid from everyday money, its next occurrence:
  - due within 30 days, or overdue → the full usual amount;
  - due later → part of it, growing evenly from the start of its window to the full amount 30 days before the due date. The window starts at the previous due date (one schedule earlier) or, for a one-time payment, when it was added. *(A 1,500,000 tuition every 6 months sets aside about 300,000 a month.)*
- **Safe to spend** = everyday money − set aside. Below zero it shows in red as "short by …".
- **Payments paid from a savings place** are not set aside from everyday money. That savings place shows "1,500,000 due 15 Feb" and warns when its balance is lower.
- **Total** = everyday money + all savings places.
- **USD** *(builder's call)*: a USD savings place keeps its balance in dollars (the sum of its own amounts) and shows it in IQD at today's Settings rate; the IQD leaving or entering everyday money in a move uses the rate on the day of the move. USD recurring payments are set aside in IQD at today's rate.
- **Due soon** *(builder's call)* lists every active payment due within 30 days or overdue, whichever money it is paid from; only those paid from everyday money count in Set aside.

### 7.6 Data

Phone (Dexie version 2) and Sheet use the same names. New tabs get frozen headers and the same formats as today (dates as dates; ids, timestamps and text as plain text).

- **Receipts** (spending, as today) gains `paid_from` (`everyday` or a savings place id) and `recurring_id` (empty unless it was a payment), appended at the end of the row.
- **Items**: unchanged.
- **Income**: `id, date, amount, currency, fx_rate, amount_iqd, note, created_at, updated_at`.
- **Savings**: `id, name, currency, goal, archived, created_at, updated_at`.
- **Moves**: `id, date, type (to_savings | from_savings | update), savings_id (empty = everyday money for updates), amount, currency, fx_rate, amount_iqd, note, created_at, updated_at`.
- **Recurring**: `id, name, category, amount, varies, currency, every_months (0 = once), next_due, pay_from, active, calendar_event_id (written by Apps Script only), created_at, updated_at`.
- **Budgets**: unchanged.
- **Sources** gain `text` and `recurring`; `photo`, `file`, `voice` stay valid so old rows still read.
- Every new record syncs the way receipts do today: pending on the phone until the Sheet confirms, upsert by id, deletion markers, pull copies the Sheet over synced records and keeps pending ones, unreadable rows are skipped and counted.
- `setup()` becomes "make sure everything exists": it adds missing tabs and header columns to the existing Sheet and creates the Money calendar, without touching existing data.

### 7.7 What is removed

- Gemini: `apps-script/Gemini.js`, the `parse` action, the capture queue, voice recording, the AI parts of the Add screen (Scan / Upload / Voice / Ready / Waiting / Failed). Image compression stays for attached photos.
- The `GEMINI_API_KEY` and `GEMINI_MODEL` Script Properties can be deleted; the README says so.
- Price history, budgets, History, Insights, Settings, sync and the Sheet stay.

## 8. Acceptance (on the iPhone)

1. Type `2 kg tomato 3000, bread 3 x 250, taxi 5000 at Mazi` with Airplane mode on: the preview shows three correct lines, Add saves at once, and it syncs when back online.
2. Dictate a purchase with the keyboard mic: same result.
3. Add Internet 25,000 monthly and tuition 1,500,000 every 6 months: both appear in the Money calendar with alerts, Due soon and Safe to spend update. A payment due within 3 days produces the backup email on the next daily check.
4. Mark Internet paid: a spending entry appears in History and the Sheet, the due date moves a month, the calendar event moves.
5. Record money in, move some to a savings place, update a balance: everyday, savings and total match the Sheet.
6. Edit a row in the Sheet and reopen the app: the change shows.
7. Download as Excel from Settings contains every tab.
8. Everything works the same in Chrome on the laptop.

## 9. Left to the builder

- Exact screen layouts, wording not fixed above, icons and colours (dark theme, amber accent, Outfit, as today).
- The text reader's full grammar beyond the forms in §7.2, and the built-in category word list.
- Tab arrangement (§7.1) and where Settings lives, if a better arrangement appears while building.
- Reminder times (§7.4) and whether they are a setting.
- How Insights shows money in.
- How to migrate the phone's existing data to Dexie version 2 (existing receipts get `paid_from = everyday`).
