# Debts: money lent and borrowed

29 December 2026. Builds on `2026-12-01-money-system-design.md`.

**Goal.** Record money he lends to people and money he borrows, see who owes whom and how much is left, and record paybacks, in part or in full.

Lending and borrowing are not spending or income: they never appear in Insights, budgets or category totals. They do change the cash he has.

## Data

One table, `debts` on the phone and a `Debts` tab in the Sheet. Each row is one thing that happened, so a person's balance is worked out from their rows and never stored.

| Field | Meaning |
|---|---|
| `id` | UUID |
| `date` | Day it happened |
| `person` | Name as typed, trimmed. Names match without regard to capitals or extra spaces; the newest spelling is shown |
| `type` | `lent` (I gave them money), `borrowed` (they gave me money), `got_back` (they paid me back), `paid_back` (I paid them back) |
| `amount`, `currency`, `fx_rate`, `amount_iqd` | As in Income. Amount is above 0 |
| `due` | Day it should be paid back, or empty. Only for `lent` and `borrowed` |
| `paid_from` | Where the cash came from or went to, as on receipts: `everyday`, a savings place's id, or empty when no money he holds changed |
| `let_go` | True when a debt was dropped instead of paid. Only on `got_back` (he lets them off) and `paid_back` (they let him off), always with an empty `paid_from` |
| `note` | Free text |
| `created_at`, `updated_at` | As elsewhere |

`paid_from` is empty for a debt from before he used the app, whose cash is already counted in his balance. The form starts that way when the date is before the last time he corrected his everyday balance.

**Paying back in the other currency.** The row is kept in the debt's currency, so it clears the debt: Ali owes $100 and hands over 150,000 IQD → `got_back`, 100 USD, `amount_iqd` 150,000, `fx_rate` 1,500. A dinar debt paid in dollars is recorded as the dinars it clears.

**Renaming** a person rewrites all their rows. Renaming to a name that exists joins the two, after asking.

## What is left

Worked out per person and per currency; dollars and dinars are never netted against each other.

Walk the rows by date, then `created_at`. `lent` and `paid_back` count toward him (+); `borrowed` and `got_back` count against (−). Keep a queue of open rows, all of one sign. A row with the same sign as the queue, or meeting an empty queue, joins it with its full amount. A row of the other sign uses up the queue; whatever is left of it opens the queue on the other side. The queue is used up in this order: rows with a due date, earliest first; then undated rows whose money went through his accounts (`paid_from` not empty); then the rest; oldest first within each.

- The sum of the queue is the balance: above 0 they owe him, below 0 he owes them, 0 is settled.
- Each open row keeps its own `due`, so a partial payback clears the most pressing debt first and a loan can't show as late after it was repaid.
- Paying back too much turns the balance around. The screen asks first (below).

## Effect on the balances

- **Everyday** changes only by rows with `paid_from` `everyday`: `lent` and `paid_back` lower it, `borrowed` and `got_back` raise it, by `amount_iqd`. A savings place's balance changes the same way for rows with its id, converted as for receipts.
- **Set aside** also holds back what he owes, from open `borrowed` (or overpaid) rows, when the row's money came into `everyday` or it is due within 30 days or overdue. So borrowing from someone who owes him nothing leaves Safe to spend as it was, and an old family debt with no date doesn't sink it. Dollars use the current rate, or the row's own rate when none is set.
- **Total** stays Everyday + Savings: money he holds. Money owed to him isn't in it, because he doesn't have it. It is shown beside it.

## Screens

- **Money → Debts** (`/debts`): two totals, "Owed to you" and "You owe", then a row per person with what is left, which way, and the due date or how late it is. Late ones first, then by amount. Settled people are folded away under "Show settled".
- **A person**: what is left, their rows newest first (tap to edit or delete, with Undo), and the likely next step as the main button: "They paid me back" or "I paid back", with the full amount filled in and editable. "Let it go" clears what someone owes him without any money moving. A payback above what is owed asks first: with nothing owed, "It was an older debt" (adds the missing `lent` or `borrowed` row with no money moved); with too much, "I owe Ali 5,000" or "Mine to keep" (adds a `let_go` row for the extra).
- **Adding**: I lent / I borrowed, person (people he already has as chips), amount, currency, date, optional due date, note, and where the money came from or went: Everyday (the default), a savings place, or "Already counted". Dollars need the rate, as elsewhere.
- **Home**: "Owed to you" and "You owe" under the balances when they aren't 0. Debts due within the usual window, or late, join Due soon.
- **History**: "Lent to Ali", "Borrowed from Ali", "Ali paid you back", "Paid Ali back", with their own filter. They don't count in the day's spending.
- **Entry box**: "I lent Ali 20,000", "I borrowed 20,000 from Ali", "Ali owes me 50,000", "Ali paid me back 20,000" and the like are read as debts, and the preview says so in words before Add, with the result ("Ali will owe you 70,000 IQD in all") and a "Wrong way round? Swap" link. "Owes me" and "I owe" describe a debt that already exists, so they don't touch everyday money.

## Sync

`Debts` is pushed last. A Google script from before this change doesn't know the tab: then the debts wait on the phone, everything else still syncs, and Settings says the Google script needs updating. A pull from an old script leaves the phone's debts alone.

## Not included

Interest, instalment plans, splitting a bill between several people, messages to the other person, and Calendar or email reminders for debts.
