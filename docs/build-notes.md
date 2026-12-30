# Build notes

Decisions made while building the app from [the plan](spending-tracker-plan.md), where the plan was silent, conflicted with how a browser or Apps Script really behaves, or could be improved cheaply. Each line says what was decided, why, and what it costs if the call was wrong.

## Setup

- run commands in bash in this Linux cloud container instead of PowerShell — the session is a cloud container, not the Windows laptop — repo scripts (package.json, workflow) stay shell-neutral so they still work in PowerShell; cost if wrong: a Windows-only quirk surfaces later on the laptop.
- push each task to both `claude/kind-allen-lwl5b0` and `main` — user chose option (a) so Pages deploys from main as the plan intends; cost if wrong: none beyond an extra branch.

## Task 1

- scaffolded with create-vite (v9.4, Vite 8 / React 19 / TS 7) into a scratch folder and copied in, dropping the demo assets and generic README — non-interactive equivalent of "Ignore files and continue"; Task 12 writes the real README — cost if wrong: none.
- added the Vitest `test` block + tests/setup.ts before Step 3 (plan has it in Step 5) — so RED fails on the assertion, not on "document is not defined" — cost if wrong: none.
- added a placeholder ReviewScreen on /review now — Interfaces says Task 1 produces the /review route — cost if wrong: none.
- workbox globPatterns add woff2/png/svg — the default precache skips fonts and §7.9 needs the bundled Outfit font offline — cost if wrong: ~200 KB more precache.
- added `test` (vitest) and `icons` npm scripts — Step 7's `npm test -- --run` needs a test script — cost if wrong: none.

## Task 2

- draftErrors also blocks a draft with no items ("Add at least one item") — §7.5 lists four errors, but an emptied Review form would otherwise save an empty receipt to the Sheet — cost if wrong: a zero-item receipt can't be saved (no use case).
- toIqd ignores fx_rate when currency is IQD — §7.3 says fx_rate is 1 for IQD; guards against a hand-edited rate on an IQD receipt in the Sheet — cost if wrong: none for valid data.
- parseAmount also accepts a leading minus (discount lines, §7.3), strips right-to-left marks, and rounds USD to 2 decimals (Global Constraints) — cost if wrong: none.
- completeDraft treats an empty-string date like null (uses today) — a cleared date field must not save a receipt with no date — cost if wrong: none.
- extra exports beyond the interface — CURRENCIES, SOURCES, PAYMENT_METHOD_LABELS (types.ts), round2, roundMoney (money.ts), itemsTotal (validate.ts) — later tasks need the same rules; additive only — cost if wrong: none.

## Task 3

- added phone-only `line: number` to Item (0-based position on its receipt) — item ids are random v4 and IndexedDB returns rows in key order, so lines came back shuffled (mutation-checked) on Review and would reach the Sheet out of order — cost if wrong: one extra phone-only field.
- deleteReceipt also bumps updated_at and clears local_image — otherwise an upsert in flight would see an unchanged updated_at, mark the deletion marker synced (Task 6 rule) and the deletion would never reach the Sheet (mutation-checked) — cost if wrong: none.
- saveReceipt throws on an incomplete draft, forces fx_rate 1 for IQD, trims item/store names, stores empty original_text as null, and on edit keeps receipt_image, note and local_image; getReceipt returns undefined for deletion markers — cost if wrong: none.

## Task 4

- pulled pure, tested helpers out of the wrappers — handleRequest(contents, deps) + badRequest (Code.js), receiptFileName (Drive.js), columnFormat (Sheet.js) — the token check is security-critical and the plan left Code.js untested — cost if wrong: none.
- `pull` also runs under the script lock (plan: write actions only) — so a pull never sees a receipt whose item rows are mid-replacement — cost if wrong: a pull waits up to 20 s behind a write.
- upsertReceiptBundle reuses the receipt_image already in the Sheet when the request has none — a retry after a timeout would otherwise save a second Drive file (Review Focus 4, extended to Drive) — cost if wrong: an image can't be replaced (no such flow).
- appendRows_ grows the sheet when needed and deleteRows_ keeps a spare row — a new sheet has 1,000 rows and setValues past the end throws; Sheets refuses to delete every non-frozen row — cost if wrong: none.
- setup() sets the spreadsheet time zone to Asia/Baghdad (same as the script), makes every non-number, non-date column plain text (not only ids/timestamps) and deletes unused columns — date cells read back as the same day; names like "1/2" aren't auto-converted — cost if wrong: none.
- added doGet() returning "Spending Tracker API is running." — lets the user check the deployment in a browser; returns no data — cost if wrong: none.
- thrown errors keep their code only for BAD_REQUEST/RATE_LIMIT/AI_FAILED; anything else is SERVER — cost if wrong: none.
- deleting a receipt leaves its image file in Drive — spec is silent and deleting files is destructive — cost if wrong: orphaned images in Drive.
- oxlint no-unused-vars off for apps-script/** — Apps Script files share one global scope, so entry points and cross-file helpers look unused — cost if wrong: none.
- committed before the Step 9 live check — the container may be recycled while waiting for manual steps; fixes from the live check land as follow-up commits — cost if wrong: none.

## Task 5

- GEMINI_MODEL = gemini-3.6-flash — newest Flash model that answered on the free key with our exact schema style (a model without a free tier fails on a free key, which stands in for the AI Studio rate-limit page check) — cost if wrong: 3.7/3.8 may have failed for a schema reason, so switching to them later may need a schema tweak.
- tried saving the key as an environment network secret so the prompt could be tested from the container; the credential form only supports Authorization: Bearer and Gemini needs x-goog-api-key, so steps ran on the laptop instead. Created personal environment "spending-tracker" (Google hosts allowlisted + setup script npm ci & clasp) and moved this session to it — cost if wrong: an unused extra environment.
- a model reply with no readable items is AI_FAILED (draftFromModelText) — Review Focus 1 ("bad or empty AI reply" → failed with Retry / Enter manually); otherwise an empty draft lands in "Ready to review" with nothing to save — cost if wrong: the model's warnings for an unreadable capture show only in the server message.
- extra pure, tested helpers — checkParseData (validates kind/mime/base64/today, trims known lists to 300/100, bad default currency → IQD), modelTextFromResponse (skips thought parts; blocked/empty → AI_FAILED), draftFromModelText; parseModelText strips ```json fences; normalizeParsed rejects non-objects and impossible dates (2026-02-30); classifyGeminiError also maps RESOURCE_EXHAUSTED bodies to RATE_LIMIT — cost if wrong: none.
- Sheet.js exports its fixed lists and a test pins them to src/domain/types.ts — the lists live in two places — cost if wrong: none.
- the prompt's example name is "Onion", not spec's "Tomato" — so the test that known items reach the prompt can't pass on the example alone — cost if wrong: none.
- callGemini accepts GEMINI_MODEL with or without "models/" and sends the body as UTF-8 (the prompt has Arabic digits) — cost if wrong: none.
- committed before the Step 6 live check — the container may be recycled while waiting on manual steps — cost if wrong: none.
- Step 6 ran in the container with synthetic receipts instead of on the laptop with real ones — the user asked me to handle it myself; the Apps Script hop (web app → UrlFetchApp → Gemini) is not exercised live yet: first real use is Task 8 / Task 12 — cost if wrong: a scope or UrlFetchApp problem shows up at first scan (the app shows the SERVER message).
- the user pasted the Gemini key into chat; used it for Step 6 only, from a 0600 temp file outside the repo, deleted afterwards; advised rotating it in AI Studio and updating GEMINI_API_KEY — cost if wrong: none.

## Task 6

- blobToBase64 lives in src/api/base64.ts — the plan has Task 7 producing it, but Task 6's push already needs it for receipt images; Task 7 reuses it (pre-flight missed this T7→T6 dependency) — cost if wrong: none.
- upsert batches hold ≤10 receipts AND ≤3 images — each image is a Drive write on the server; keeps a request inside the 30 s timeout — cost if wrong: more requests when many photos are waiting.
- the first failed request stops the push and counts everything left as failed — offline or a wrong token would fail every batch, each after up to 30 s — cost if wrong: none.
- pushPending coalesces — a call while a push runs makes it run once more afterwards (a receipt saved mid-push still goes out) — cost if wrong: none.
- pull copies the receipt's shared fields (date, store, currency, payment_method, receipt_image) onto its items and recomputes amount_iqd from the receipt — §7.3 invariant; fixing a receipt in the Sheet's Receipts tab updates its items on the phone — cost if wrong: hand edits to those five columns on the Items tab are overridden on the phone by the receipt's values.
- pull ignores item rows whose receipt isn't in the Sheet, sets `line` from Sheet row order (Task 3 carry), and applies the same pending/synced rules to budgets — cost if wrong: none.
- syncNow rethrows pull errors so "Sync now" can show them; installSyncTriggers swallows them; lastSyncAt is saved only when the push had 0 failures and the pull succeeded — cost if wrong: none.
- added tsconfig.test.json to the TypeScript build so `npm run build` (and CI) type-checks tests; typed two parameters in plan-supplied test lines — cost if wrong: a test type error now blocks deploys.

## Task 7

- added src/domain/dates.ts localDate() — the parse context needs the phone-local today; Tasks 8/10/11 reuse it — cost if wrong: none.
- queue failure handling — NETWORK puts the capture back to queued and stops the run; RATE_LIMIT/AUTH/NOT_CONFIGURED mark it failed and stop (the rest stay queued, as they'd fail the same way); AI_FAILED/SERVER/other errors mark it failed and move on — cost if wrong: after a rate limit, later captures wait for the next trigger or a Retry.
- each run first re-queues captures left 'parsing' by an app that closed mid-read; processQueue skips while navigator.onLine is false and coalesces like pushPending — cost if wrong: two desktop tabs could read the same capture twice.
- enqueueCapture refuses files that are neither images nor PDFs ("Pick an image or a PDF.") — cost if wrong: none.
- recordVoice takes an optional onLimit callback so the UI can finish by itself at 60 s, and releases the microphone when the recorder stops; compressImage paints white under transparent screenshots and frees the canvas — cost if wrong: none.
- tests/setup.ts makes Node's Blob and File the globals — jsdom's Blob can't be stored by fake-indexeddb and Dexie flattens a non-global Blob class when it updates a record; a browser has one Blob class — cost if wrong: a jsdom-only API that type-checks Blob would misbehave in tests.

## Task 8

- added dexie-react-hooks (useLiveQuery) so the Add screen's lists and waiting-to-sync count update as the queue and sync work in the background — cost if wrong: one small dependency.
- App exports AppRoutes so screens can be tested in a MemoryRouter — cost if wrong: none.
- quantities use the new parseQuantity ("0.5", "1,5" → decimals; Task 2 carry resolved); amount fields show formatForInput ("3,000", "12.50"), which parseAmount reads back unchanged; IQD unit prices show as whole dinars — corrected on 29 December 2026: 333.33 used to become 333 as soon as the field was left; now it is kept unless it is retyped.
- editing a USD receipt keeps the rate it was saved with (and counts as "rate set"); a receipt switched to USD takes Settings' rate — spec says the rate is copied "when a USD receipt is saved"; re-pricing old receipts at today's rate would change past totals — cost if wrong: an edited old USD receipt isn't re-priced.
- editing keeps the receipt's source, note and local_image; Discard becomes "Cancel" (back to History) when editing — cost if wrong: none.
- Save/Discard sit in a sticky bar above the tab bar so Save is one tap away on long receipts (G1) — cost if wrong: none.
- receipt_total is shown in the totals line but isn't an editable field — §7.4 lists store, date, currency and payment as the header fields — cost if wrong: a misread printed total can't be corrected (the warning still allows saving).
- "Enter manually" on a failed capture opens /review?capture=<id> with one empty row and the capture's image; Save keeps the image and removes the capture — cost if wrong: none.
- voice adds a Cancel button, a "Microphone access is blocked…" message, and finishes by itself at 60 s (onLimit); a missing entry shows "This entry isn't here any more" — cost if wrong: none.
- useObjectUrl returns no preview if a blob URL can't be made (Vitest's jsdom createObjectURL can't read Node Blobs) — a preview must never break the screen — cost if wrong: none.

## Task 9

- dayLabel/addDays/MONTHS in src/domain/dates.ts build "Tue 24 Nov" from fixed names, adding the year for other years — Intl's en-GB output adds a comma only when the year is shown and browsers' locale data differ — cost if wrong: none.
- History computes each card's item count and IQD amount (sum of amount_iqd) from db.items in the same live query, since listReceipts has no counts (pre-flight note) — cost if wrong: none for personal-scale data.
- added an empty state ("No receipts yet." + Add spending) and a Cancel in the delete dialog; Delete is offered only when editing a saved receipt — cost if wrong: none.

## Task 10

- the donut keeps the fixed category order (slices for zero categories drop out) and its colours are the dataviz reference dark slots 1–8 in category order, validated adjacent + wrap-around on the #151517 card (PASS); all-pairs fails, as documented for 8 hues, so identity also rides an always-visible list (name, amount, share) and 2px surface gaps — spec §7.7 requires a donut — cost if wrong: with categories missing, two hard-to-tell colours can touch; the list still names every slice.
- "Other" takes the palette's red slot; a grey "Other" failed the chroma floor and sat ΔE 14.5 from violet — cost if wrong: none.
- single-series marks (day bars, price line) use the brand amber #f59e0b: 3:1 contrast passes; the lightness band is a multi-series check — cost if wrong: none.
- added a month hero figure, collapsible table views ("Daily amounts", "All purchases"), tooltips (value first), an empty-month message, a no-purchases message, and the Next-month button stops at the current month — dataviz accessibility pass / §7.7 — cost if wrong: none.
- priceHistory breaks a most-common-unit tie by the latest purchase's unit; the price chart spaces purchases evenly (index axis) rather than by time — cost if wrong: uneven gaps between purchases aren't visible on the axis (dates are on the ticks and tooltip).
- InsightsScreen is lazy-loaded (React.lazy) — Recharts doubled the bundle; main chunk 878 KB → 406 KB, charts 473 KB load on first visit and are still precached for offline — cost if wrong: a brief blank frame the first time Insights opens.
- added dates helpers weekdayDate, shortDate, addMonths, monthLabel (tested) — cost if wrong: none.

## Task 11

- budgetAlert() words the banner and rounds percentages down — 99.6% reads "99% of budget used", never "100%" while still under the limit — cost if wrong: none.
- progress bars use the status colours (good #0aac23 under 80%, amber #f59e0b at warn as spec says, critical #dc3c3d over) and always pair them with a text label + icon ("85% used", "Over budget") — dataviz: status colour never alone — cost if wrong: none.
- clearing a limit saves 0 (no limit; monthBudgets skips it); text that isn't a number keeps the saved limit; negative limits become 0; unchanged values aren't re-saved — cost if wrong: none.
- category rows reuse the Insights category colours as small swatches, so a category has one colour across screens — cost if wrong: none.

## Task 12

- App starts background work in useBackgroundWork — installSyncTriggers plus processQueue on launch, 'online' and return to foreground (Task 7 carry resolved), and navigator.storage.persist() — cost if wrong: none.
- saveSettings fires a 'spending:settings' window event and useSettings() listens (and to 'storage'), so Settings' last-sync time and skipped rows update while a background sync runs — cost if wrong: none.
- the USD rate is read with parseAmount(…, 'USD') (allows 1,310 and 1310.5) and refused below 100 IQD per USD with "Enter the IQD for 1 USD, like 1,310." — catches "1.31" typed for 1,310 — cost if wrong: a real rate under 100 can't be entered (none exists for IQD).
- the app token field is type=password; Sync now reports "Synced N entries." / "Up to date." / failures; Restore asks first ("Entries waiting to sync are kept."); Open Sheet / Download as Excel appear once Test connection has stored the Sheet id — cost if wrong: none.
- README has setup, Script Properties, redeploy-without-changing-URL (clasp update-deployment, find the id with clasp list-deployments) and keeps the deployment id and token out of the repo — cost if wrong: none.

## Pre-flight (interfaces between tasks)

- T2 → T11: spec §7.3 gives budgets `deleted`; T2 Budget omits it. Ruling: keep T2's Budget without `deleted` — no budget-delete flow exists anywhere in the plan; limit 0 = no budget (monthBudgets filters limit > 0) — cost if wrong: add one field + Dexie index later

## Known small issues (not fixed)

- there is no UI for a receipt's `note` (the column exists and is kept on edit; the spec lists no note field on Review).
- deleting a receipt leaves its image file in Drive.
- (fixed in December: the "Saved" toast on Back, and the price chart spacing. The capture queue is gone.)

## Final review

- Self-review of the whole branch (no separate reviewer agent was used). No critical or important findings; the five Review Focus items in the plan are each pinned by tests and were traced through the code.

## Money system build (December 2026)

### What changed

- The Gemini capture is gone: no API key, no scan, upload or voice recording, no waiting queue. You type what you spent in one box on Home (use the iPhone keyboard's mic for voice). The phone reads the text on the spot, with no network.
- Home has three modes: Spent, Received and Move. It shows Safe to spend, what is due soon and your budget banner.
- New tabs: Payments (recurring payments with Paid, Skip and End) and Savings (named places with goals and balances). Budgets moved inside Insights. Settings opens from the gear on Home.
- Safe to spend is everyday money minus the money set aside for upcoming payments.
- A "Money" Google Calendar gets one event per active payment, with alerts 3 days before and on the day at 09:00. A daily check at 08:00 Baghdad time fixes anything out of step and emails you when something is due within 3 days or overdue.
- The Sheet has new tabs (Income, Savings, Moves, Recurring) and two new Receipts columns. `setup` adds what is missing and touches nothing existing.
- History and Insights now include money in, payments and moves.
- The phone database moved to version 2; existing receipts count as paid from everyday money.

### Decisions taken during the build

- Every task was pushed to the working branch only. The live app (`main`) updates at the very end, so you never see a half-built system.
- The first screen-test file for Add was trimmed, not deleted, and its two badge tests moved to Home. The old Add tab test was rewritten for Home.
- A recurring payment keeps a `due_day` column so a payment on the 31st returns to the 31st after a short month. The calendar event is found by a tag, so the phone never overwrites a server-owned column. This differs slightly from the spec's column list.
- In the text reader, payment words (cash, card) and date words (yesterday) are removed from a line before it looks for `at <store>`, so "tea 1000 at corner shop card yesterday" gives the store "Corner Shop".
- Once an entry is in dollars (`$`), its amounts are read as dollars: "$12.50" is 12.5.
- The backend deploy was moved from Task 6 to the end: the new code needs Calendar and email permissions, and until you approve them the web app rejects every request. Deploying early would have broken sync.
- The reminder scan covers the earliest and latest due dates of active payments, not only one year back and two years ahead, so no payment can be missed.
- The everyday side of a move always counts, even if the savings place is later archived; ignoring it would overstate Safe to spend.
- The Insights → Budgets link was added in the Home task and only tested in the Insights task.
- The Home "Type it" button is gone. **Edit before saving** (shown in Spent mode) is the way to the Review screen; with nothing typed it opens a blank form.
- A Move amount is in the chosen place's currency. A dollar place uses the Settings rate, and the move is blocked with "Set the USD → IQD rate in Settings first" if there is none.
- The preview hides "1 pc" and shows amounts like "3,000 IQD".
- A savings place can be archived only at balance 0; otherwise it says "Move the money out first". Archived places are not listed.
- Money moves are written by one shared helper used by Home and Savings, so the dollar rules live in one place.
- "Not enough yet" compares like with like: the same currency directly, otherwise both in IQD at today's rate (no warning without a rate).
- An empty or 0 starting balance saves nothing; an Update balance with no difference says "No change".
- History rows: a payment shows its name and "Paid"; money in shows its note or "Money in"; moves show "To <place>" or "From <place>"; updates show "Balance update". Newest first within a day.
- In and Out on Insights are plain grouped numbers. The "plain" number formatter moved to the shared money helpers.

### Known small issues (not fixed)

- You can type a past due date for a payment (the date picker suggests today or later for a new one, but nothing checks it on Save).
- Dialogs have no Escape key or focus handling, and Skip has no undo. "Skip this one" in the payment form doesn't ask first.
- A parsed Move amount keeps its number if the place's currency is changed after typing.
- The calendar scan misses events of payments that were ended long ago and fall outside the window; the daily check reads the Recurring tab twice.
- A place archived on another device at the very same moment can still receive a move.
- Several tests are missing for edge cases (cross-currency shortage, History ordering). The behaviour was checked by hand.

## Overnight fixes (7 December 2026)

Branch `claude/overnight-fixes`. Each fix has a test that failed first.

- Text reader: the Arabic comma (،) separates items; a comma between Arabic digits is a thousands separator ("coffee ٣,٠٠٠" was read as 3 IQD); plurals like sandwiches, peaches, boxes become Sandwich, Peach, Box, while fries, chips, jeans stay plural; "tea pack 1500" is one pack; "at Mazi and Sons" keeps the whole store; "fish and chips 7000" is one item. A part before "and" joins the next only when it has no number, so a bad amount is still reported, never swallowed.
- Category guesses: Pepsi, Indomie, sauces, fries, tissues, wipes, toilet paper and similar go to Groceries. His own earlier choice still wins.
- `useToday` re-renders screens at local midnight and when the home-screen app comes back from the background (iOS freezes timers while it is hidden). Safe to spend, Due soon, Payments, History, Savings, Insights and the budget banner use it.
- Home clears the "Saved" message from the history entry after showing it.
- A new savings place and its starting balance are saved in one transaction.
- Dollar savings balances are rounded to cents before the IQD figure is worked out.
- `payRecurring` refuses an amount that isn't above 0 and a dollar payment without a rate, before writing anything.
- Price history uses a time axis (whole days), so gaps between purchases show.
- New tests: a record-table request failing part way through a push, then the retry; a dollar payment at a rate.
- Checked in a headless browser on the built app: the Home preview and the price chart.
- Nothing in `apps-script/` changed, so no `clasp push` or redeploy is needed.

## UI polish (7 December 2026)

Branch `claude/ui-polish`, on top of `claude/overnight-fixes`. Same look (dark, amber, Outfit); the changes are about order, density and feedback.

- Home: quick entry comes right after Safe to spend (logging is the most common job); Due soon follows as one compact list with Skip and Paid on each row. Everyday money is drawn as a bar: amber = safe to spend, amber stripes = set aside, red = what is missing. The four figures sit in a grid; a pencil marks Everyday as tappable. An empty Home offers "Enter the money you have now".
- History: one card per day, with the day's spending in the header. A receipt without a store is named by its items ("Taxi", "Tomato, Bread +1"); a store with one item shows the item under it. Money in is green.
- Payments: one list, "About N IQD a month" for repeating payments (yearly ÷ 12, every 6 months ÷ 6; one-time left out), overdue in red, today/tomorrow in amber, "Show ended (n)".
- Forms: a new payment or a blank Review form no longer opens with a list of errors; they show once something is typed. Save stays disabled until the form is complete.
- Buttons: disabled buttons are grey, not a dim amber. Section titles are sentence case. Keyboard focus is visible.
- Checked with screenshots of every screen at iPhone size (390 × 844) before and after.

## UX research redesign

Changes from [the UX research](ux-research.md), recommendations 1–4, 6–8, 11, 12 (partly) and 14 (partly).

- 4 tabs (Home, History, Insights, Money) instead of 5; Money is a hub for Savings, Payments, Budgets and Settings — Apple and Material both say fewer tabs, and tabs are places, not actions — cost if wrong: Savings and Payments are one tap further away.
- a + button on every screen except Home, /add and Review opens the entry box in a sheet; Home keeps its inline box, so it has no + button — cost if wrong: none.
- /add now opens Home with the entry box focused instead of redirecting, and the manifest has an "Add spending" shortcut to it; iOS ignores manifest shortcuts, Android and desktop use them — cost if wrong: none.
- one shared toast (toast-store.ts + ToastHost) replaces the per-screen toasts; it clears when the screen changes; a toast with an action stays 6 s — cost if wrong: none.
- Saved after a typed purchase offers Undo, which deletes the receipt the normal way (deletion marker, then sync) — so an undo after a sync still reaches the Sheet — cost if wrong: an undone purchase leaves a deleted row in the Sheet's history until it is removed there.
- Usual chips: items bought at least twice in 90 days (payments and discount lines left out), most frequent first, at the latest quantity and price; a tap types the text into the box rather than saving at once — so a different price is one edit away — cost if wrong: one extra tap.
- price hints in the preview compare with the last unit price for the same unit and currency and show only changes of 5% or more — cost if wrong: none.
- budget levels gained 'ahead'; 'warn' is now 80% used OR more than 20% ahead of the month's pace (from 20% used; in a month's first 3 days it needs 50% used, so a start-of-month stock-up doesn't warn; going over always does); warnings are orange, not the amber accent — cost if wrong: earlier warnings than before.
- the per-day figure on Budgets is rounded down to the nearest 250 IQD on purpose (exact when under 250) (precise "money left" figures can invite spending, Ghosh & Huang) — cost if wrong: none.
- the Home month card leaves out receipts made by recurring payments and draws its lines as inline SVG, so Home doesn't load the chart library — cost if wrong: none.
- Insights' donut is replaced by sorted bars with the change against the previous month; each row opens History filtered by category and month — cost if wrong: none.
- History filters live in the URL (?category, ?month, ?q), so Back keeps them; with a category chosen, the day and filtered totals count only that category's items while rows still show whole receipts — cost if wrong: a row's amount can be larger than its share of the total.
- review fixes: the text reader ends a store at "and <item with a number>" ("bread 500 at Mazi and taxi 5000" is two items; "at Tom and Jerry" stays one store) — cost if wrong: a store name followed by a number after "and" reads as an item.
- review fixes: the + sheet closes whenever the screen changes, so it no longer reopens by itself after Edit before saving, Discard or Back.
- review fixes: Due soon is back directly under the balance, above the entry box (spec §7.1).
- review fixes: the "ahead of pace" warning needs 50% used in a month's first 3 days (going over always warns); a start-of-month stock-up shows "ahead" on Budgets but not on Home.
- review fixes: the per-day figure rounds down to 250 IQD, and shows the exact figure when that would be 0.
- review fixes: a failed Undo shows the error as a toast.
- review fixes: on screens with the + button the toast sits above it; the duplicate `navigator.storage.persist()` call in main.tsx is gone (useBackgroundWork has it).
- not done here: one overall budget (5), evening reminder and push (9), per-item review card for photo and voice (10), weekly review (13) — each needs a design decision or the Apps Script side.
- undo for money in and moves: Saved toasts with Undo now also follow Received, Move (Home and Savings), Update balance and the Everyday update on Home; Undo marks the record deleted and syncs — cost if wrong: Undo can only be tapped for about 6 seconds, and "Add savings place" still has none.

## Plain sentences in the entry box (28 December 2026)

Branch `claude/quirky-hopper-pqpa94`. The entry box reads sentences as they are spoken, with rules on the phone: no AI and no extra service. `src/entry/tokenize.ts` marks numbers, units, currency, days, payment and verbs; `src/entry/parseText.ts` reads each piece and then puts the pieces together.

- One amount for several things ("I spent 5000 on bread, milk and eggs") is one line that names them all, quantity 1, because their own prices aren't known — cost if wrong: no price history for those items.
- An amount and a place with no item ("I spent 5000 at KFC") is a line named after the place — cost if wrong: none, it can be edited.
- A number under 250 before a name is a quantity, never a price in IQD ("3 coffees" needs a price) — cost if wrong: "5 taxi" is reported instead of saved as 5 IQD.
- "from X" is a place, like "at X" ("chicken from KFC"), except in "from X to Y" — cost if wrong: "cheese from Turkey" gets the store Turkey.
- An amount in dinars beside one in dollars is reported; before, "netflix $12, coffee 3000" saved the coffee as $3,000 — cost if wrong: two entries instead of one.
- "I received", "got 50000 from dad", "didn't buy" and other verbs it doesn't know after "I" are reported, never saved as spending.
- The preview shows the place, day and payment it read under the items, so a wrong guess shows before Add.
- One entry still has one store: "5000 at KFC, then a taxi for 3000" files both under KFC.
- Checked against 1,105 written sentences, each with its wanted result written first (`tests/entry/spoken.txt`, run by `spoken.test.ts`). The first version read 582 of the first 738. After fixes, new sentences it had not seen came out right 166 of 201, then 122 of 127 times on the first try, and 43 of 50 for sentences that must not be saved; those were fixed too. Four wanted results were changed after seeing the answer ("lunch KFC 8000" is Lunch at KFC).
- Also checked by script, not kept in the repo: 500,897 sentences built from 95 shapes, all right after the fixes. They found what the written list had missed, such as "5000 on 2 kg of tomatoes" losing the kg. A small version is in `spoken.test.ts`.
- Not understood yet, so refused: "I needed a charger so I bought one for 10,000", "my phone broke so I paid 25,000 to fix it", "I just finished lunch, it was 6,000", and Arabic. Saved with an odd name: "a coffee for me and a tea for my friend, 5,000" (Coffee And Tea Friend).
- Places he has bought from are passed to the reader, so "bread 500 mazi" finds Mazi. A regular payment's name isn't a place. Without capitals, "from mazi bread 500" at a place he has never used is read as the item and place "Mazi Bread" — cost if wrong: one edit; the preview shows it.
- Income, plans, questions and other people's spending ("Ali owes me 50,000", "I'll buy a phone for 200,000") are refused by lists of words in `words.ts` — cost if wrong: one it doesn't know could be added as spending, though the preview shows it before Add.
- Nothing in `apps-script/` changed, so no `clasp push` or redeploy is needed.

## UI refresh and debts (29 December 2026)

Branch `claude/quirky-hopper-pqpa94`. Designs: `superpowers/specs/2026-12-29-ui-refresh-design.md` and `2026-12-29-debts-design.md`; research: the last section of `ux-research.md`.

**The Google script must be updated for debts to reach the Sheet** (README, "Changing the Apps Script later"): it creates the `Debts` tab by itself at the first sync. Until then debts wait on the phone, everything else syncs, and Settings and Money say so.

Home and lists
- The main number is Safe to spend, or "Short by" when it is below zero; tapping it shows the calculation — cost if wrong: none.
- The entry box is above Due soon again, because it is used many times a day and was behind the tab bar with three payments due; Due soon shows two rows and "N more" — reverses the December review fix that put Due soon first — cost if wrong: a late payment is one swipe lower, though late rows come first and are red.
- The + is in the middle of the tab bar on every screen, Home too, because the floating one covered amounts — cost if wrong: none.
- Rows leave "IQD" out and keep "$"; screen readers still hear the currency — cost if wrong: none, dinars are the only other currency.
- Skip, End and Delete act at once and offer Undo; only Restore from Sheet still asks — cost if wrong: Undo lasts about 6 seconds.
- Insights compares the current month with the same days of the last one. Before, 18 days were set against a whole month, so nearly everything looked cheaper.
- Payments are left out of the daily chart, which says so — cost if wrong: the chart adds up to less than the big number.
- Moves can't be edited, only deleted and entered again — cost if wrong: a little typing.
- A category the app doesn't know, typed into the Sheet by hand, looks like Other. It would have crashed the new rows.

Debts
- One row per event, and what is left is worked out, never stored — cost if wrong: none, a mistake is fixed by editing the row.
- Lending and borrowing change everyday money but are never spending or income — cost if wrong: a loan that never comes back isn't in Insights.
- "Ali owes me 50,000" describes a debt that already exists, so everyday money stays as it is; "I lent Ali 50,000" moves it. The sentence under the box says which, with a link to change it.
- "I gave Ali 20,000" and "Ali gave me 20,000" could be a gift, a payment or a loan, so they are not read as debts; under the box one tap turns the sentence into "I lent Ali 20,000" — cost if wrong: one tap.
- What he owes is held back from Safe to spend when the money came into everyday or is due within 30 days — cost if wrong: Safe to spend is lower than he expects; the calculation lists it.
- Paybacks clear debts with a due date first, the earliest first.
- Not included: reminders by email or calendar for debts, interest, instalments, and splitting a bill.

## Speed and the iPhone app (29 December 2026)

Branch `claude/dreamy-heisenberg-qvasc0`. Nothing in `apps-script/` changed, so no `clasp push` or redeploy is needed.

A real iPhone app
- It stays a home-screen web app: that is free, never expires and needs no upkeep. An app signed with a free Apple ID stops after 7 days, and TestFlight and the App Store need the paid program. A wrapper would run the same code in the same engine, so no faster start is expected.
- `start_url`, `scope` and the manifest are untouched, so the icon already on the phone keeps its data.

Launch and updates
- `index.html` holds a copy of the Home title and the tab bar. If `TabBar`, `AddButton` or `Screen` changes, it must follow: `tests/index-html.test.tsx` fails until it does.
- The offline copy of `index.html` has a fingerprint, so an update that gets an older page from GitHub's cache is refused and tried again. Without it the app could not open again until the next deploy.
- If the code of Insights can't be read, the app starts again in its new version, but only when Insights is being shown, so nothing being typed is lost.

Speed
- A pull writes only the rows that differ. Whole rows are compared, because a cell edited by hand in the Sheet keeps its `updated_at`.
- The first sync and the reading of everything ever bought wait half a second, so Home comes first. Add and Edit wait for that reading, so no category is saved that was guessed without it.
- History draws 20 days at once and the rest right after. Its rows are plain links, because thousands of router links slowed every letter typed in the search.
- Tried and dropped, no gain: loading every screen separately, and reading Insights ahead of time.

Three older bugs fixed after it
- A purchase saved and sent while an older pull was still on its way could vanish from the phone until the next sync. A pull now notices that this phone has changed the Sheet meanwhile, drops that answer and asks again. In a random check with something saved during every sync, the old code went wrong in almost half of the cases and the new code in none of 2,544.
- Review: if a sync had removed the receipt that was open, tapping Delete left Save and Delete disabled. It now says the entry isn't here any more, and a delete that fails gives the reason and can be tried again.
- A usual-purchase chip whose name the entry box reads differently ("Lunch At Work", "Starbucks", "Milk 2L") saved a slightly different item. The box now remembers which chips were tapped and keeps their names, also when the price or the amount is changed. Names that are typed are read as before.

## Dictation and data entry fixes (29 December 2026)

Branch `claude/brave-ramanujan-l0f6f2`. Nothing in `apps-script/` changed, so no `clasp push` or redeploy is needed.

Dictated text (`src/entry/speech.ts`)
- What the phone's keyboard microphone writes is repaired before it is read: "for thousand", "5000 dinner", "5003 coffees", commas at pauses, spoken punctuation, fractions and clock times. No AI and no extra service.
- A correction counts: "5000, sorry, 6000" is 6,000. This is the user's own decision; those sentences used to be refused. Where it isn't clear what is taken back ("taxi 5000 no bus 6000"), it is refused.
- "Taxi for thousand" is 4,000, but "I bought gum for thousand" is refused, because it can be 1,000 or 4,000.
- A price that belongs to nothing, or a quantity in the middle of a sentence, is reported and never dropped.
- Checked with 136 sentences the rules were not written for: 107 right, 18 refused, 2 wrong amounts. The version before had 60 right and 30 wrong amounts.
- "Lunch at thousand" is refused, because it can be 1,000 or 8,000.
- The user dictated 20 sentences with the keyboard microphone: every amount, day and currency was right. Two names were misheard and are now repaired: "launch" is lunch, except in "boat launch" and "launch party", and "at car for" is at Carrefour. The sentences themselves are not kept here, because this repository is public.
- "Last month rent 200000" is a bill, saved today. "Last week taxi 5000" is refused, because the day isn't known.
- Still wrong: "taxi 5003" with nothing after it is 5,003, and "texting 5000" can't be told from a name.

Amounts and pasted text (`src/entry/pasted.ts`, `src/domain/money.ts`)
- A small decimal in dinars means thousands: "milk 1.5" is 1,500, also in debts. In dollars it stays 1.5.
- The total, tax and change of a pasted receipt are not items. A total that doesn't match the items is reported.
- A bank or card message is one purchase; its balance is ignored.
- Money that comes in ("income", "wage", "bonus", "allowance") is refused.
- Two shops or two days in one entry are refused, because an entry has one store and one day — cost if wrong: two entries instead of one. A second shop that the app doesn't know and that is named without "at" is still missed.
- The patterns must not have two parts that can take the same spaces: a long gap after "total" took 35 seconds until that was fixed.

Review, debts and money
- Changing one price or total on Review changes the other, and what couldn't be read is shown at the top.
- Return saves the debt, payment and money forms, and tapping twice can't save twice.

Microphone test (`public/mic-test.html`)
- A page of its own that shows what speech recognition can do on the phone. It sends nothing. It isn't linked from the app or kept offline. Remove it, and its two lines in `vite.config.ts`, once the choice is made.
- First results from the user's iPhone (Safari 27.3 in a tab, online): Apple's recogniser in the page heard 2 of 8 tries, both right; in the other 6 the microphone opened and no words came. That fits the iOS 27 bug whose fix reached WebKit on 14 December 2026. The keyboard's microphone wrote the sentence right the one time it was tried. The raw microphone heard sound in 2 of 3 tries.
- So there is no microphone button for now. Run the page again after the next iOS update. Not tried yet: from the home screen, without internet, and the memory test.

## Faster typing and odd prices (29 December 2026)

Branch `claude/brave-ramanujan-l0f6f2`. Nothing in `apps-script/` changed, so no `clasp push` or redeploy is needed.

Suggestions (`src/entry/suggest.ts`)
- They come before the usual purchases, in the same row, from two letters on. They are taken from everything bought before, most often first, at the latest price. Regular payments, discounts and deleted receipts are left out.
- A tap replaces the words being typed and leaves a space, so the next name can follow at once. A line break he typed stays.
- With a quantity in front ("2 kg tom") the price is worked out for that many. If the unit differs, no notes add up to it, or it is more than 50 pieces, only the name is put in. After "I spent 5000 on" it is only the name too.
- After "at" or "from" only places are offered. Nothing is offered in a sentence about a debt.
- "500,tom" gets a space after the comma, because "500,3 kg" would be read as another price.

Odd prices (`isOddPrice` in `src/domain/validate.ts`)
- A cash price that isn't a multiple of 250 is asked about before Add: keep it, or take the nearest one. Several are asked about together, and can only be kept.
- Not asked: by card, in dollars, when the total was worked out ("7 pens at 110 each"), or when the price is the same as the last time — cost if wrong: one more tap.
- The answer counts until the box is empty, so typing on doesn't ask again. Review and debts don't ask.

## Custom payment schedules and notes (29 December 2026)

Branch `claude/brave-ramanujan-l0f6f2`. **The Google script must be updated for custom schedules and notes to reach the Sheet and the calendar** (README, "Changing the Apps Script later"). Until then both stay on the phone, everything else syncs, and Settings and Money say so.

- Schedule has "Custom", with a box for the number of months, from 1 to 120. It starts at 2, which is what the user needed. There are no days or weeks, because a due day belongs to a month — cost if wrong: a weekly payment can't be entered, and adding it needs a new column in the Sheet.
- `every_months` is now any whole number. A custom 3 is saved as 3, so it shows as "Every 3 months" when it is opened again.
- The script before this stores a custom payment and then leaves it out when it is read back, and a pull removes from the phone what the Sheet doesn't return. So the phone holds these payments back until an answer has `payment_details: true`, and sends them right after it.
- A payment that was monthly and is changed to a custom schedule keeps its old row in the Sheet, and its old calendar event, until the script is updated.
- A payment has a note for the provider or the place, so that the name can say what it is ("Cellular plan", with the note "Asiacell"). It shows under the name in Payments and Home, goes with each payment into History, where a search finds it, and into the calendar event and the email.
- The note is a new last column of the Recurring tab, which the script adds by itself. Before that the payment syncs without its note, and a pull keeps the phone's note. The first answer of the updated script sends the notes out; after that an empty note in the Sheet means that there is none.

## Short prices (30 December 2026)

Branch `claude/brave-ramanujan-l0f6f2`. Nothing in `apps-script/` changed, so no `clasp push` or redeploy is needed.

- "Taxi 7" is 7,000 and can be added at once. The question "Did you mean thousands?" is gone from the entry box, as the user asked. It counts for prices from 1 to 249 in dinars; dollars stay as typed. Debts, and Review for a price typed there, still ask — cost if wrong: a price that really is below 250 needs a tap on "Keep 7 IQD".
- "Keep 7 IQD" is in the row itself and is there from the first moment, so that Add doesn't move under a finger. The price stays kept until the box is empty. A price that is the same as the last time for that item, or that adds up to a printed total, is kept without asking.
- The price is multiplied before the line is worked out: "2.5 kg at 15 each" is 37,500, not 38,000.

- Which prices count as short is decided in `src/entry/shortPrices.ts`. Besides 1 to 249 dinars: a price for each below 100 ("5 shirts 50 each"), and a price below 1,000 written just like that for something nobody gets for so little ("rent 500", "2 shoes 125 each") or that cost at least 100 times as much the last time ("electricity 300"). These have the same "Keep 500 IQD" — cost if wrong: one tap.

The reader (`readShortRun` and `mayBePrice` in `src/entry/parseText.ts`)
- With the question gone, a short price that vanished into a name would be saved unseen: "taxi 5 coffee 3" was one item called "Taxi 5 Coffee". Short prices with nothing between them are now separate items, because the user doesn't want to type commas.
- That happens only for things the app knows (a category, the lists `COMMON` and `EDIBLE`, or his own history), each with its price right after its name. Everything else is refused with "Put each thing on its own line", because the number can also say how many or which one: "eggs 6 bread 500", "2 burgers 2 pepsi 14", "taxi 7 milk 3000", "huawei 9 case 5".
- With full prices a small number mostly does say how many, so "cable 2 meters 4000", "lunch 3 shawarma 9000" and "2 burgers 2 pepsi 14000" can still be added.
- A number stays in the name before a measure ("generator 10 amp 80", "hotel 1 night 60", "panadol 500 mg 2") and after a word that takes one, up to a largest number for each word ("iphone 15 case 10", but "samsung 200" is a price). "iPhone 15" and "size 42" alone are refused: that isn't what they cost.
- "taxi7 milk 3" and "taxi 7milk 3" are read as if the space were there. "Taxi 7/milk 3" and "25/12 taxi 5" are refused, and "25 dec taxi 5" asks which day: dates of that kind can't be read yet.
- "Shoes" got the category Other, because names are saved in the singular and the list only had "shoes".
- Checked with 1,018 sentences written to trip it up: 17 still give something else than was meant, down from 264. The most likely ones: "burger 2 pepsi 8" is two purchases, "pizza 4 cheese 10" too, and "taxi 5 cash lunch 12 card" is all by card. Of 28,091 generated ones, 18 full-price ones such as "2 pizza 2 milk 12,000" are read as one meal, as before.
- Refused now and accepted before: "2 shirts 1 jeans 60000", "burger 3 cheese 9000", "taxi 7000/milk 3000", "eggs (30) 6000" and a few more like them.

## For life: paid from, safe sync, copies, missing money (30 December 2026)

Branch `claude/stoic-thompson-a5jhcm`, after an evaluation of whether the app can be used for decades. **The Google script must be updated for the monthly copy, and for naming the rows that can't be read** (README, "Changing the Apps Script later"). It needs no new permission. Everything else works with the older script too.

Paid from (`src/money/paid-from.ts`)
- A purchase can come out of a savings place. The payment method "Qi Card" stands for the place of that name when there is exactly one, and so do FIB and ZainCash. Before, a purchase by Qi Card lowered everyday money and never the card's balance.
- With Qi Card as the default payment in Settings, every purchase comes from that place unless something else is said — cost if wrong: the line under the preview shows it before Add.
- Older purchases stay as they were saved. Each can be moved in Review.

Safe sync (`src/sync/missing.ts`)
- A pull still removes up to five missing entries at once, because deleting a few rows in the Sheet by hand is allowed. More than five, or all of a tab that had at least two, are held until he answers. The answer "remove" counts only for as many as he was told of.
- A receipt that would lose items counts as one entry and keeps all its items meanwhile. What is deleted in the app is never asked about.
- The script now lists the rows it leaves out, by tab, row number, id and column. The phone keeps its copy of those. An older script only counts them: then nothing at all is removed while there are any, because any missing entry may be one of them — cost if wrong: entries deleted in the Sheet stay on the phone until the bad row is corrected.
- Of two rows with one id the first counts, in the script and on the phone. Before, the last one did, while an edit in the app changed the first.
- `tests/apps-script/google.ts` runs the real script over a pretend Sheet, Drive and mail, so the script and the phone are tested together.

Copies (`apps-script/Backup.js`, `src/backup/backup.ts`)
- The monthly copy is made by the daily check, so it needs no new trigger. When it fails, the daily email says why, and it is tried again the next day.
- A copy of the Sheet is only a Sheet: the script isn't in it, but it is in this repository.
- The file from the phone is JSON with the Sheet's column names. Photos aren't in it, and neither are the URL and the token. Adding back never changes or removes what is on the phone — cost if wrong: entries deleted since the copy was made come back, which the question says.

Missing money (`src/insights/unexplained.ts`, `src/money/count.ts`)
- Unexplained is the sum of the balance updates of a month, for everyday money and for savings places. The first balance of each isn't in it, unless money had been recorded there before.
- It isn't added to "Out", because it isn't known what it was spent on.
- The reminder comes 30 days after the last count and can wait a week. A count that matched left no entry, so its date was kept on the phone only. (Since the next section it leaves an entry of 0.)

Smaller fixes
- Safe to spend holds back every instalment that is late or due within 30 days. Paying one of them then leaves it as it was. A monthly payment that is due today also holds back the next one when that is 30 days away or less.
- A refund is a receipt below zero (`src/domain/refund.ts`). The entry box reads one thing at a time as a refund. "Refund 15000" without a name is called "Money Back".
- "Loan payment 200,000", "loan installment" and "loan bank" are spending, no longer money lent to somebody called Payment. "Loan Ali 20000" is still a debt.
- The price chart draws its dots only up to 24 purchases. After that they hid the line.
- The two GitHub Pages actions went from v4 to v5, because v4 runs on a version of Node that GitHub is retiring. The inputs used here are the same.

## Sixteen fixes and additions (30 December 2026)

Branch `claude/brave-ramanujan-l0f6f2`, built in six parts side by side. **The Google script must be updated for own categories to reach the Sheet** (README, "Changing the Apps Script later"). Everything else works with the older script.

Cash counts and corrections (`src/money/counts.ts`, `src/money/pots.ts`)
- Right after a count the balance is what was counted. Before, correcting or adding a purchase from before a count took the money off a second time. Now the first count after the entry changes by as much, the other way, in the same transaction, so "Unexplained" shrinks by just that much. A transaction around such a write must include `COUNT_TABLES`.
- A count is a move of type `update`, also when the difference is 0. Counts that matched before this version were kept only as a date, so they don't protect anything.
- Rows from the Sheet or from a copy never change a count — cost if wrong: who corrects an old row in the Sheet by hand must correct the count there too.
- A debt written down after a count, with a place chosen, moves money now, also with an older date. "Already counted" is the way to say otherwise.
- `tests/money/counts-ledger.test.ts` plays random histories against a separate simple ledger.

Dollar places (`src/money/day-rate.ts`)
- Dollars out of a dollar place are those dollars at any rate. Before, a new rate changed what old purchases had taken.
- Dinars out of a dollar place keep the rate they were saved with, in `fx_rate`. For all other dinars `fx_rate` is still 1. Older rows without one go on following the current rate.

Old purchases by card (`src/money/old-purchases.ts`)
- Offered only for a place whose name matches the way of paying, and nothing moves without the button. Regular payments aren't in the list, because they always had their own "Paid from" — cost if wrong: one of those is corrected in Review.
- When money was moved by hand from the card to everyday money since then, the list warns that they may count twice.

A payment marked Paid by mistake (`src/money/due-again.ts`)
- Deleting the receipt puts the due date back if the payment was last written within 400 ms of the receipt. Paid writes both together, and Home takes no second tap for 400 ms. Anything else is asked or left as it is, and the message always names the date — cost if wrong: a due date changed by hand in the Sheet after paying isn't noticed; there is Undo.
- Whatever deletes a receipt that may be a payment calls `removeReceipt`, not `deleteReceipt`.
- Past payments are found by `recurring_id` without an index: the whole table is read, as History does.

Budgets (`src/insights/budgets.ts`)
- Rent paid on the 1st said "ahead of pace". Pace and the 80% warning are now about what the limit leaves after regular payments. The category Bills only warns when the limit is reached, because rent may be typed by hand — cost if wrong: no banner for Bills at 80–99%.

The entry box
- A text is in one place at a time: the box, or Review (`entry-review.ts`). It travels in the navigation state, so a reload keeps it. Saved ones are remembered until the app closes, so going back can't save them twice.
- The chosen day is kept with the day the text said then. Another day typed later wins — cost if wrong: one tap.
- `keyboard-room.ts` measures the keyboard with `visualViewport`, only while the entry box has the focus. It ignores zoom, less than 120 px covered and less than 140 px in sight; then the layout stays as it was. After a blur it waits 300 ms before anything moves, or a tap in the sheet would miss. It was tried only with a pretend keyboard in Chromium, not on an iPhone.
- Buy again uses its text only when `readEntry` gives back the same receipt. Everything else, and a box that has text already, goes to Review.

The reader
- A misplaced comma (`commaSlip.ts`), an unclear day (`calendar.ts`) or an unclear count (`times.ts`) is refused with both readings, never guessed. "Milk 1,5" is still 1,500. `tests/entry/made-up-lists.test.ts` reads 6,000 made-up lists, and none may come out wrong.
- The day comes before the month, and a day still to come is the last one. "25 dec taxi 5" and "25/12 taxi 5000" were refused before and are read now. "1/2 taxi 5000" is 1 February, because nobody buys half a taxi, but "1/2 chicken 7000" is a part — cost if wrong: the day, which shows on its button.
- "Fri" and the other short names count where they stand as a day: at the start of a part, after "on" or "last", or after the price. "Sun cream" and "Mon Cheri" keep their names (`NO_DAY`) — cost if wrong: another product with "Sun" in its name loses that word and gets a Sunday.
- "With Ali" (`company.ts`) isn't saved, so that the price history of Dinner stays whole; the line under the preview says so. "Burger with fries" keeps its name.
- "Did you mean Mazi?" (`nearShop.ts`) compares only with shops bought from before, from four letters on, and changes nothing without a tap.
- Still read wrong: "lunch 10 burger 12,500" on one line is one thing called "Lunch 10 Burger", as before. "Went to dinner and paid 45000" takes Dinner for the shop.

Own categories (`src/categories/`)
- A category is stored under the name it was made with. A rename changes only the shown name, in the new tab "Categories" — cost if wrong: the Sheet shows the old word in Items.
- The script before this stores a row with an unknown category and then leaves it out of its answers, and a pull would take the purchase off the phone. So the phone keeps such rows back until an answer has a `categories` list, and sends them right after it.
- The script now reads any category that isn't empty. A slip of the pen in the Sheet shows as a category of its own, which looks like Other.
- Hidden, never deleted. New items skip a hidden category; how prices are read doesn't change.
- Four colours were added to the eight. With several of them, colour alone doesn't tell all apart, so the icon and the name always stand beside it.
- Dexie version 4 adds the table. A copy from the phone is now version 2; older ones can still be added back.

The year (`src/insights/year.ts`, `YearView.tsx`)
- The current year stands against last year up to the same day, and the running month too. Last year is compared only if its purchases start by 7 January or there are some in the December before it.
- Kept is in − out + unexplained. It counts from the month money in was first recorded, and has no percentage when more went than came in — cost if wrong: Kept looks low when income isn't entered.
- Total money asks `computeBalances` for each month end. Dollars count at today's rate in every month — cost if wrong: gains and losses from the rate don't show.

The age of the dollar rate (`src/money/rate-age.ts`)
- `saveSettings` keeps the day with every saved rate. A rate from before that gets the day it was noticed, and is old more than 30 days after it. Only typing, or "It's still …", counts as setting it.
- Money mentions it only for a dollar place, payment or open debt, or dollars spent or received in the last 60 days.

## Watching over the record (30 December 2026)

**Update the Google script** (push it and update the deployment) for the email about days without an entry, and for "Nothing spent" to quiet it. It needs no new permission. Everything else here works with the script before it.

Reminders on Home (`OneReminder.tsx`)
- One quiet reminder at a time: days without an entry, then a copy outside Google, then the monthly count. The copy comes before the count because one tap settles it for three months; a count nobody wants to do would keep it away for good — cost if wrong: the count waits until the copy is saved or put off.
- Real warnings (`StoppedWarning.tsx`, `SheetWarning.tsx`) always show, and can't be put away.

Protection that stopped (`src/sync/stopped.ts`)
- Home says when syncing has failed and last worked two or more days ago, or when the newest monthly copy is more than 40 days old (none at all: more than 3 days after the script first said so). While syncing fails nothing is said about copies, because their date is only as new as the last sync.
- Days count up to the newest failed try, or for copies up to the last sync, not up to today. Until the first try since opening has ended, nothing is said about syncing — cost if wrong: the line comes one try later.
- A browser reports a web app that is gone just like a missing connection. So after a network error the app asks its own website and the script's URL whether anything answers. Nothing answers: offline, not a failure — cost if wrong: such a failure stays silent. Settings asks the same before it says "No connection".
- An iPhone cuts off requests when the app is left. That, and a connection that breaks off while sending, may be chance, so they count from their own first day — cost if wrong: two days.
- `setup` puts the daily check back only when its trigger is gone. One that Google switched off must be deleted first, which the sheet says.
- Every sync downloads everything. Once that takes over 30 seconds it fails each time; the app now says so, but the cure is a change to the app.

A copy outside Google (`src/backup/copy-due.ts`, `useSaveCopy.ts`)
- Asked for 90 days after the last one, or when there never was one and the oldest entry is 30 days old. The X waits 30 days.
- The day is kept when the share sheet reports success, or when the file was downloaded. Where it went isn't known — cost if wrong: a copy sent to Google Drive counts too.
- It is kept on the phone only: a new phone says "Never saved" and asks once.

Nothing added for a while (`apps-script/Quiet.js`, `src/entry/quiet.ts`)
- Notes go out 3, 10 and 30 days after the last entry, then none until something is added. `QUIET_NOTE_SENT` keeps which one went out for which day, so a missed check only delays a note and a second check doesn't repeat it — cost if wrong: one note too many or a day late.
- What counts is the day something was added (`created_at`, in Baghdad), not the day it was for. A row without a readable one counts by its date. A moment still to come never counts, or one wrong clock would silence the notes for years.
- The email about payments stays as it is; the note stands below it. An email about a failed copy or calendar takes the note along too — cost if wrong: its own subject isn't seen that day.
- "Nothing spent" holds up to and including today. The phone sends the day with every pull as `nothingUntil`; an older script ignores it. The script keeps the latest in `NOTHING_UNTIL` and refuses a day later than tomorrow.
- `created_at` has no index on the phone. The rows of the last 3 days are read by date first, and everything only when those settle nothing. With 20,000 receipts the line came together with the balance.
- A day chosen before typing shows under the empty box and stays when the box is cleared; a debt typed then gets that day too — cost if wrong: an entry on that day, which is shown before Add.
- Focus in the entry box is set inside the tap (`EntryBox.startOn`, with `flushSync` when Received or Move is open). Tried in Chromium, not on an iPhone.

Dollars bought and sold (`src/money/exchange.ts`, `exchange-form.ts`, `ExchangeFields.tsx`)
- A move to or from a dollar place took amount × the rate in Settings from everyday money. That rate is often the official one, so buying $500 at the market price left everyday money tens of thousands too high until the next count. Now the dinars that changed hands are typed beside the dollars and saved in `amount_iqd`, with the rate they imply in `fx_rate`. No new column.
- That rate is kept unrounded, as for a dollar debt paid in dinars: a pull works `amount_iqd` out again and gets the same dinars. Left alone, or typed the same, it is the rate in Settings, exactly as before. Older moves keep what they were saved with.
- More than a quarter away from the rate in Settings a price is asked about before Add. The market is some 10% off, a wrong zero ten times — cost if wrong: a smaller slip shows only in "… IQD for $100", and with a very old rate every purchase of dollars is asked about.
- Without a rate in Settings the typed dinars are enough, and only a price below 100 dinars for a dollar is asked about — cost if wrong: the first such move can have a wrong zero.
- "Use 1,680 as the rate from now on" is offered from 1% difference, off by default. Another price needs another tick. Undo of the move leaves the rate.
- An emptied field follows the dollars again 300 ms after it is left, not at once: the tap that leaves it would otherwise add a figure he hasn't seen.
- What was paid above the rate in Settings isn't spending and isn't Unexplained: total money is lower by it, because dollars count at the rate in Settings.

Shops and biggest purchases (`src/insights/shops.ts`, `WhereItWent.tsx`)
- A shop is the same without regard to capitals and to spaces at the ends (`shopKey`, which History asks too). It is shown as it is written most in that month or year, the newest on a tie — cost if wrong: "KFC" and "KFC Mansour" are two shops, and a name can be spelled differently in two months.
- Regular payments aren't shops: their "store" is only their own name. The line under the list says how much they took and how much has no shop, so that all of it adds up to the total at the top.
- "8 times" counts receipts, without refunds. A shop with everything refunded is left out, and one with more refunded than spent comes last — cost if wrong: History shows one more entry for such a shop.
- The biggest purchases are lines of receipts, compared in dinars. A refund isn't matched with what it was for, so something returned can still be in the list. With fewer than five purchases there is no list.
- Both sections follow "By category" in the month and in the year — cost if wrong: "By day" is one flick further down.
- History takes `shop` and `year` in its address. A shop there is exact, not a search, so its total is the one in Insights. The categories of a year open there too.

## GitHub updates the Google script (30 December 2026)

The code is only on GitHub, so `clasp push` from a laptop is not possible. `.github/workflows/update-google-script.yml` does it (README, "Changing the Apps Script later"). It needs the secret `GOOGLE_SIGN_IN`.

- `scripts/update-google-script.mjs` calls Google itself instead of installing clasp: clasp is 277 MB of packages, and all of them would see the sign-in — cost if wrong: about 100 lines to look after.
- It compares with the version that the web app runs, not with the newest files in the project. So a run that broke off is finished by the next one, and a run with nothing to do makes no version (Google keeps at most 200).
- The repository and its logs are public, so the deployment id is found by its description and never printed.
- A sign-in that isn't used for six months ends. Nothing keeps it alive: GitHub also stops scheduled runs in a quiet repository, so the next update fails with a message that says what to do — cost if wrong: one more sign-in.
