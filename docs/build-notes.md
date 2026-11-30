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
- quantities use the new parseQuantity ("0.5", "1,5" → decimals; Task 2 carry resolved); amount fields show formatForInput ("3,000", "12.50"), which parseAmount reads back unchanged; IQD unit prices show as whole dinars — cost if wrong: an IQD unit price like 333.33 is shown and saved as 333 when the field is edited.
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

- the "Saved" toast can show again on browser Back (it rides location.state).
- captures taken before Settings has a URL/token fail with "Check Settings…" and need a Retry each once connected.
- there is no UI for a receipt's `note` (the column exists and is kept on edit; the spec lists no note field on Review).
- the price chart spaces purchases evenly instead of by time.
- deleting a receipt leaves its image file in Drive.

## Final review

- Self-review of the whole branch (no separate reviewer agent was used). No critical or important findings; the five Review Focus items in the plan are each pinned by tests and were traced through the code.
