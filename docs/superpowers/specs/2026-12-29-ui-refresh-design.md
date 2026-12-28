# UI refresh

29 December 2026. From three studies: banking and payment apps, expense trackers, and an audit of this app. It builds on `docs/ux-research.md`. The debt screens are in `2026-12-29-debts-design.md`.

**The problem.** Typing what he spent is the main thing the app is for, and on Home it sat below the fold, behind the tab bar, under up to five banners and three payments.

## Rules for every screen

- **One main number, one amber button.** Amber fill is only for the main action. Selected tabs, chips and small buttons are grey (`bg-line`) with white text.
- **Rows** are two lines at most, about 60 px, and start with a 36 px disc: the category's icon and colour, or a person's initials. The words always say the same as the colour.
- **Amounts** are right-aligned with `tabular-nums` and class `amount`, so the eye can blur them. In rows, dinars drop "IQD" and dollars keep "$". Where the unit stays, it is smaller and grey. Balances are never shortened to "1.2M".
- **Tap targets** are at least 44 px high or wide.
- **Panels** use `Sheet`; amounts are typed in `AmountInput` (commas while typing, "000").
- **Red** is only for late, over or short.

## Home, top to bottom

1. **Title row**: "Home", the sync state as quiet text, the eye (hide amounts) and Settings.
2. **Safe to spend**: digits at 44 px (36 px from 8 digits), "IQD" at 18 px grey. When negative the label reads "Short by" and the number is red, without a minus or a second line repeating it. Tapping it opens **How this is worked out**: Everyday, minus each payment held back (name, day, amount), minus debts held back, equals Safe to spend.
3. **The bar**, then Everyday (tap to correct) and Set aside on one line. Savings and Total move to Money. "Owed to you" and "You owe" show only when they aren't 0.
4. **The entry box**: one line that grows, "Taxi 5,000", with the usual purchases under it and quiet buttons for Received, Lent or borrowed, and Move. "Edit" and "Add" appear once something is typed.
5. **One alert line** for budgets: the single budget by name, or "4 budgets over or close". It opens Budgets.
6. **Due soon**: the two most urgent, late first, then "2 more" to open the rest.
7. **Recent**: the last 5 entries with their day, and "See all" to History.
8. **Month pace**, as it is.

With no money entered yet: no row of zeros, one question ("How much cash do you have now?"), then the entry box.

## The entry box

- **Small prices.** Any dinar price under 250 holds Add and offers "5,000 IQD" (filled) or "Keep 5 IQD". "Alf" is read as thousand.
- **Fix it in place.** In the preview the category is a button that opens the eight categories; the choice is remembered, as in Review. Store, day and payment show as before.
- **Debts** said in the box are previewed as debts (see the debts design).

## History

- Discs with the category (a mixed receipt uses its largest), payments and moves with their own icon.
- Rows without the arrow and "IQD".
- Search also matches amounts: "5000" and "5,000" both find 5,000.
- The filters start with Spent, Received, Moves and Debts, then the categories.
- Coming back from a receipt keeps the place in the list.

## Money

The top shows Total, with Everyday and Savings under it, then Savings, Debts, Payments, Budgets, Settings.

## Insights and Budgets

Category rows get the same discs. Shopping changes from amber-like to olive, because it looked like a button.

## Left out, on purpose

- A dashboard he can rearrange, service grids, suggestions: other apps' users call these clutter.
- Red for ordinary spending.
- A weekly report card: Monarch dropped its own.
- For later, if he wants them: a weekly "does your cash match?" check, a month review, a calendar view.
