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
| `from_everyday` | True when the money left or entered his everyday money |
| `note` | Free text |
| `created_at`, `updated_at` | As elsewhere |

`from_everyday` is off for a debt from before he used the app, whose cash is already counted in his balance, and for a debt he lets go.

## What is left

Worked out per person and per currency; dollars and dinars are never netted against each other.

Walk the rows by date, then `created_at`. `lent` and `paid_back` count toward him (+); `borrowed` and `got_back` count against (−). Keep a queue of open rows, all of one sign. A row with the same sign as the queue, or meeting an empty queue, joins it with its full amount. A row of the other sign uses up the queue from the oldest; whatever is left of it opens the queue on the other side.

- The sum of the queue is the balance: above 0 they owe him, below 0 he owes them, 0 is settled.
- Each open row keeps its own `due`, so a partial payback clears the oldest debt first.
- Paying back too much turns the balance around, which is what happened in real life.

## Effect on the balances

- **Everyday** changes only by rows with `from_everyday`: `lent` and `paid_back` lower it, `borrowed` and `got_back` raise it, by `amount_iqd`.
- **Set aside** also holds back what he owes, from open `borrowed` (or overpaid) rows, when the row has `from_everyday` or is due within 30 days or overdue. So borrowing never raises Safe to spend, and an old family debt with no date doesn't sink it. Dollars use the current rate; with no rate they count as 0, as for payments.
- **Total** stays Everyday + Savings: money he holds. Money owed to him isn't in it, because he doesn't have it. It is shown beside it.

## Screens

- **Money → Debts** (`/debts`): two totals, "Owed to you" and "You owe", then a row per person with what is left, which way, and the due date or how late it is. Late ones first, then by amount. Settled people are folded away under "Show settled".
- **A person**: what is left, their rows newest first (tap to edit or delete, with Undo), and the likely next step as the main button: "They paid me back" or "I paid back", with the full amount filled in and editable. "Let it go" clears what someone owes him without any money moving (`got_back`, `from_everyday` off, note "Let go").
- **Adding**: I lent / I borrowed, person (people he already has as chips), amount, currency, date, optional due date, note, and "Take it from everyday money" / "Add it to everyday money", on by default. Dollars need the rate, as elsewhere.
- **Home**: "Owed to you" and "You owe" under the balances when they aren't 0. Debts due within the usual window, or late, join Due soon.
- **History**: "Lent to Ali", "Borrowed from Ali", "Ali paid you back", "Paid Ali back", with their own filter. They don't count in the day's spending.
- **Entry box**: "I lent Ali 20,000", "I borrowed 20,000 from Ali", "Ali owes me 50,000", "Ali paid me back 20,000" and the like are read as debts, and the preview says so in words before Add. "Owes me" and "I owe" describe a debt that already exists, so they don't touch everyday money.

## Sync

`Debts` is pushed last. A Google script from before this change doesn't know the tab: then the debts wait on the phone, everything else still syncs, and Settings says the Google script needs updating. A pull from an old script leaves the phone's debts alone.

## Not included

Interest, instalment plans, splitting a bill between several people, messages to the other person, and Calendar or email reminders for debts.
