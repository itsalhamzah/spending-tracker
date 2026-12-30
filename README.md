# Spending Tracker

A personal money app for an iPhone home screen. Type what you spent (`2 kg tomato 3000, taxi 5000 at Mazi`), record money you receive, move money to savings, and keep a list of recurring payments. Nothing needs an API key. The app works offline and syncs to your own Google Sheet when it can.

- **App:** <https://itsalhamzah.github.io/spending-tracker/> ([put it on your iPhone](#on-your-iphone))
- **Design and build plan:** [`docs/spending-tracker-plan.md`](docs/spending-tracker-plan.md), [`docs/superpowers/specs/2026-12-01-money-system-design.md`](docs/superpowers/specs/2026-12-01-money-system-design.md)
- **Build notes:** [`docs/build-notes.md`](docs/build-notes.md)

## What it does

- **Quick entry.** On Home, type items like `2 kg tomato 3000, taxi 5000 at Mazi` or a plain sentence like `I went to KFC. I spent 5,000 and bought three pieces of fried chicken`, and a preview appears as you type. Amounts are in IQD unless you say dollars. Small numbers mean thousands: `taxi 7` is 7,000, and `taxi 7 milk 3` is two purchases. `rent 500` is 500,000. The preview shows the full price, with **Keep 7 IQD** under the name for when it really is that little. When a number could also say how many, as in `eggs 6 bread 500`, it asks for each thing on its own line. Dates work too: `25/12 taxi 5000`, `28 Dec tomato 3000`, `fri taxi 5000`, `taxi 5000 on the 25th`. `kebab x3 9000` is three for 9,000. Who came along (`dinner 45000 with Ali`) is left out of the name. A misplaced comma (`taxi 40,00`) is asked about, and so is a shop that is one slip away from one you know (**Did you mean Mazi?**). Two letters are enough for something you bought before: `mi` offers Milk at its last price, and `at m` offers Mazi. The text is read on the phone by fixed rules, with no AI. **Add** saves at once, with Undo; **Edit** opens the full Review screen. Leaving Review without saving, or tapping Undo, brings the text back. The day is on a button under the preview: **Today** opens yesterday, the day before and any earlier date. While you type, **Add** stays above the keyboard. **Received**, **Lent or borrowed** and **Move** are under the box, and the **+** in the tab bar opens the same box from any screen. For voice, use the dictation (mic) key on the iPhone keyboard.
- **Paid from.** A purchase comes out of everyday money, or out of one of your savings places. Say it (`shoes 50000 qi card`, `from Safe`) or tap the **From** line under the preview. A payment method and a place with the same name go together: Qi Card and "QI Card", FIB, ZainCash.
- **Buy again.** The button on an old receipt puts its items into the entry box for today, to change and add.
- **Your own categories.** Add, rename, reorder or hide categories in **Settings → Add or change categories**. Old purchases follow a new name, and the past purchases of one item can be moved together. New categories need the current Google script to reach the Sheet.
- **Refunds.** `refund shoes 15000`, `returned shoes 15000`, or the **Refund** tick in Review. It lowers what you spent and goes back to where you say.
- **Debts.** Type `I lent Ali 20,000`, `Ali owes me 50,000` or `Ali paid me back 20,000`, or use the form. Money → Debts shows who owes whom, in dinars and dollars, with due dates, part paybacks and "Let it go". Lending and borrowing change your everyday money but never count as spending or income.
- **Recurring payments.** Money → Payments lists subscriptions, bills and tuition with their schedule: once, monthly, every 3 or 6 months, yearly, or **Custom** for any other number of months. A note says who or where (`Asiacell`, `Housing, block 4`); it shows under the name, in the calendar event and in the email. Each due payment has **Paid** (records the spending and moves the due date forward), **Skip** (moves the date only) and **End** (stops it; its history stays). Each has Undo. Deleting a payment in History makes the bill due again; when the app can't tell, it asks. Each bill has a list of its past payments, and a bill that varies starts from the last amount.
- **Safe to spend.** Everyday money minus the money set aside for upcoming payments and for what you owe. A payment due within 30 days is set aside in full, a late one as many times as it fell due, and a later one gradually.
- **Savings places.** Named places (a bank account, saved dollars, a tuition fund) with their own balances, goals and a grand total. When you move money to or from a dollar place, **You paid** (or **You got**) holds the dinars that really changed hands. It starts at the rate in Settings; type over it when the price was different. The line below says the price as it is spoken, `168,000 IQD for $100`. A price far from your rate is asked about first, and a tick makes the price you paid your rate from now on. Old purchases by Qi Card, FIB, ZainCash or card, from before **Paid from** existed, can be moved together from everyday money to their place on the Savings screen.
- **History and Insights.** Spending, money in, payments, moves and debts in one list, with search by name or amount; price history and optional category budgets. Bills and regular payments count towards a budget's limit, but not towards its pace. Insights shows a month or a year: spending by month and category against last year, money in, out and kept, and your total money over time. Both also show where the money went: what you spent in each shop and how often you bought there, and your five biggest purchases. A tap on a shop or a category opens its purchases in History. From three years on Insights lists every year.
- **Money that went missing.** Once a month Home asks you to count your cash. The difference shows in Insights as **Unexplained** for that month. When you later correct, add or delete something from before a count, the balance stays what you counted, and the app says so.
- **Catching up.** After 3 days without an entry Home shows "Nothing added since…". Tap it to pick a day and type what you remember, to count your cash instead, or to say **Nothing spent**, which also quiets the email about it.
- **Privacy.** The eye on Home blurs every amount in the app.
- **Reminders.** A "Money" Google Calendar gets one event per active payment, with alerts 3 days before and on the day at 09:00 Baghdad time. A daily check at 08:00 Baghdad time emails you when something is due within 3 days or is overdue. Other days send nothing, with one exception: when nothing was added for 3 days, a short note says so, once more after 10 days and after 30, and then no more until you add something. To turn these notes off for good, open the Apps Script project, go to **Project Settings → Script Properties** and add `QUIET_NOTES` with the value `off`.
- **If something happens to the Sheet.** When more than five entries, or a whole tab, are missing from it, the app removes nothing and asks you: put them back, or remove them here too. A row that can't be read is named ("Items, row 14: check the unit"), and the phone keeps its own copy of it.
- **Copies.** On the first daily check of each month the script copies the whole Sheet into the Drive folder "Spending Tracker Backups", and never deletes an old copy. **Settings → Save a copy** puts everything on the phone into one file, also without a connection. The Sheet and its monthly copies are all in one Google account, so every three months Home asks you to save a copy somewhere else: one tap makes the file. Settings shows when you last did.
- **If the protection stops.** When syncing has failed for two days, or there has been no new monthly copy for more than 40 days, a line on Home says so. Tap it to see since when, why, and what to do. Having no connection doesn't count.

## On your iPhone

The app is free, needs no App Store and never expires. Added to the home screen it opens full screen from its own icon, works offline and updates itself.

1. Open the link above in **Safari**.
2. Tap **Share** (on iOS 26 and later it can be behind the **⋯** beside the address bar), then **Add to Home Screen**. You may have to scroll down to it.
3. Leave **Open as Web App** on, and tap **Add**.
4. Open the new icon, go to **Settings**, paste the Apps Script URL and the token, tap **Test connection**, enter the USD → IQD rate, then tap **Sync now**. The app says when the rate was set, and asks once it is more than 30 days old.

- **Updates** arrive by themselves. The app opens at once with the version it has, fetches a new one in the background, and shows it the next time you open it after closing it (swiping it away in the app switcher).
- **Don't delete the icon** to fix or refresh something. A new icon starts empty: anything still waiting to sync, the URL, the token and the rate stay with the old one. If you do want a new icon, first check that **Settings → Sync** says "Nothing waiting", copy the URL and the rate, and get the token from the Apps Script project (**Project Settings → Script Properties → `APP_TOKEN`**; the app hides it). Then add the new icon beside the old one, set it up, compare the balance, and only then delete the old one.

## How it fits together

| Part | Where | What it does |
|---|---|---|
| Web app (React, Vite, Tailwind) | GitHub Pages | The UI. Keeps a working copy in the phone's IndexedDB. |
| Apps Script web app (`apps-script/`) | Your Google account | Writes to the "Spending Tracker" Sheet and the receipts folder in Drive, keeps the Money calendar up to date, sends the emails and makes the monthly copy. |

**Secrets never go in this repo.** The app token lives only in the Apps Script project's Script Properties and in the app's Settings on each device.

## One-time setup

Every command below works in PowerShell on Windows as well as on macOS or Linux.

1. Install Node.js 22 or newer and Git. Clone this repo and run:

   ```powershell
   npm install
   ```

2. In <https://script.google.com/home/usersettings>, turn on **Google Apps Script API**.
3. Install clasp and sign in with the Google account that should own the Sheet:

   ```powershell
   npm install -g @google/clasp
   clasp login
   ```

4. The Apps Script project already exists (its ID is in `apps-script/.clasp.json`). To push the code to it:

   ```powershell
   cd apps-script
   clasp push --force
   ```

   On a new Google account, create your own project first with `clasp create-script --type standalone --title "Spending Tracker API" --rootDir .` inside `apps-script/`.

5. Open the project with `clasp open-script`. In the editor, choose the **`setup`** function in the function list and press **Run**. Approve the permissions, including the new ones for Google Calendar and sending email as you: **Advanced → Go to Spending Tracker API (unsafe)**. This warning is normal for your own scripts. `setup`:
   - creates the "Spending Tracker" Sheet and the "Spending Tracker Receipts" Drive folder, and adds any missing Sheet tabs and columns
   - creates the **Money** calendar and the daily check (08:00 Baghdad time)
   - creates `APP_TOKEN` and prints it in the execution log. Keep it private.
   - is safe to run again: it never makes a second Sheet and never touches existing data. If you delete `APP_TOKEN` first, it creates a new token.
6. Deploy it as a web app (it runs as you, and anyone with the URL can call it, but only with the token):

   ```powershell
   clasp create-deployment --description "Spending Tracker API"
   ```

   The URL is `https://script.google.com/macros/s/<deployment id>/exec`. Opening it in a browser shows "Spending Tracker API is running."
7. In the app, open **Settings**, paste the URL and the token, tap **Test connection**, and enter the USD → IQD rate.

## Upgrading from the version with Gemini

0. **Before updating the app**, open the current app's Add screen and save or discard everything under **Ready**, **Waiting** and **Failed**. The update removes the old capture queue, so anything still there is lost.
1. Push and redeploy the Apps Script (next section), then run `setup` once as in step 5 above and approve the new permissions. Until you do, the web app rejects requests.
2. In **Project Settings → Script Properties**, delete `GEMINI_API_KEY` and `GEMINI_MODEL`. Nothing uses them any more.
3. To see the reminders in the iPhone's built-in Calendar app, open <https://calendar.google.com/calendar/syncselect>, tick **Money**, and save.

## Getting your data back

- **The Sheet lost rows, the phone still has them.** The line on Home says so. Tap it, then **No, put them back in the Sheet**.
- **The phone is lost or empty.** Set the app up as in [On your iPhone](#on-your-iphone) and tap **Sync now**: everything comes from the Sheet.
- **Both are damaged.** In Settings, tap **Add back from a copy** and choose a file you saved with **Save a copy**. It adds what the phone doesn't have and sends it to the Sheet. What is on the phone stays as it is.
- **From a monthly copy.** Open the copy in "Spending Tracker Backups", select the rows you need, and paste them under the last row of the same tab in the real Sheet, including the first column. Then tap **Sync now**. A row whose id is already in the tab is left out.

## Changing the Apps Script later

GitHub does it. When a change to `apps-script/` reaches `main`, `.github/workflows/update-google-script.yml` runs the tests, sends the files to Google, and points the **same** deployment at the new version, so the URL stays the same. Nobody needs the code on their computer. GitHub's copy always wins: a change made only in Google's editor is replaced by the next update.

- **To run it yourself:** on GitHub, open **Actions → Update Google script → Run workflow**. It changes nothing if Google already has these files.
- **If a change makes the script use a new Google service:** run any function once in the [editor](https://script.google.com) to approve the new permission.

### Saving the Google sign-in

GitHub needs a sign-in to the Google account that owns the script. Save it once, and again if a run fails with "Google no longer accepts the saved sign-in". Google ends a sign-in that wasn't used for six months.

1. Sign in, in any folder. If Google shows boxes to tick, only the two that say "Create and update Google Apps Script **projects**" and "**deployments**" are needed:

   ```powershell
   npx.cmd --yes @google/clasp@3.4.1 login
   ```

2. Copy the sign-in:

   ```powershell
   Get-Content -Raw ~\.clasprc.json | Set-Clipboard
   ```

3. On GitHub, open **Settings → Secrets and variables → Actions → New repository secret**. The name is `GOOGLE_SIGN_IN`. Paste the sign-in as the secret.

It is a key to your Google scripts. Paste it only there: not in a chat, a file or an email. To make it useless, remove **clasp** at <https://myaccount.google.com/connections>.

## Developing

```powershell
npm run dev
```

```powershell
npm test -- --run
```

```powershell
npm run build
```

- Tests use Vitest, Testing Library and fake-indexeddb. They also cover the Apps Script logic in `apps-script/`, which each file exports for Node only.
- Every push to `main` runs the tests, builds, and deploys to GitHub Pages (`.github/workflows/deploy.yml`). One that changes `apps-script/` also updates the Google script.
- App icons, and the pictures an iPhone shows while the app is opening, are generated from `scripts/make-icons.mjs` with `npm run icons`.
- `index.html` holds a copy of the tab bar and the Home title, so they are on screen before the code has loaded. If you change `TabBar`, `AddButton` or `Screen`, change it there too: a test fails until they match.
