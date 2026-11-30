# Spending Tracker: Design and Implementation Plan

Owner: Alhamzah · Written 2026-11-30 · To be built with Claude Code on a Windows laptop

**How to use this file:** save it in the repo as `docs/spending-tracker-plan.md`. Part 1 is the agreed design (the spec). Part 2 is the build plan, task by task. Claude Code: read both parts before you start. If they disagree, Part 1 wins, so stop and ask.

---

# Part 1: Design

## 1. What and why

This is a personal spending tracker for one person in Iraq. Most purchases there are paid in cash, so nothing can be imported from a bank. Spending is entered on an iPhone 15 (iOS 27) in one of four ways: photograph a receipt, pick a receipt screenshot or PDF, speak, or type. AI turns photos and speech into item lines, and the user checks them and taps Save. Each item becomes one row in a Google Sheet showing what was paid per item and how many were bought, so the user can see what things cost over time. The data lives on the phone, so the app works offline, and in the Google Sheet as a cloud copy that can be downloaded as an Excel file.

**Prior art:** the user's earlier "Cashflow" app, a React Claude artifact with numpad entry, AI receipt scanning (merchant, amount and category only), IQD as the default currency, a monthly donut chart plus daily bars, CSV export, a dark theme with amber accents, the Outfit font, Lucide icons and bottom tabs. This app is a rebuild. It keeps Cashflow's look and categories, stores one row per item instead of one per purchase, and runs as a standalone app.

## 2. Goals

- **G1:** A typical receipt takes about 15 seconds to add: capture, review, then one tap on Save.
- **G2:** There are four ways to add spending:
  - a camera photo of a paper receipt
  - a screenshot or PDF picked from Photos or Files
  - voice, in English
  - manual typing
- **G3:** The Sheet has one row per item, with these fields: date, store, category, item, original text, quantity, unit, unit price, line total, currency, IQD amount, payment method and a receipt image link.
- **G4:** The app works offline. Manual entries are saved on the phone and synced later. Photos and voice notes taken offline wait in a queue until the AI can read them online.
- **G5:** The app shows its own insights: monthly totals by category, price history per item, and a monthly budget per category with warnings.
- **G6:** The same app works in a browser on the Windows laptop.

## 3. Non-goals

- bank or card integrations
- more than one user
- a native iOS app, Siri, widgets or Action-button shortcuts
- push notifications
- tracking income
- Arabic or Kurdish voice input: voice is English only, though Arabic receipts are supported
- syncing while the app is closed, which iOS doesn't allow for web apps

## 4. Anti-goals (failures even if the app technically works)

- AI output reaches the Sheet without the user seeing it first.
- An entry is lost. Anything saved on the phone must eventually reach the Sheet, and retries must never create duplicate rows.
- The Gemini API key or the app token shows up in the frontend code or the git repo.
- Adding spending feels slower than writing it down in Notes.

## 5. Constraints

- The user has no Mac. Their devices are a Windows laptop (i7-13620H, RTX 4060), an iPhone 15 on iOS 27 and an iPad.
- The app must be free to run: hosting on GitHub Pages, the server side on Google Apps Script, and AI on the free tier of the Gemini API. The user hasn't decided whether to pay for AI, so switching to a paid key must only mean changing one setting.
- **Iraq context:**
  - The currencies are IQD and USD. IQD amounts have no decimals.
  - Receipts are mostly in English, with some in Arabic.
  - Receipts are printed on paper or digital (screenshots and PDFs).
- **Verified in Nov 2026:**
  - Iraq is on Google's list of regions where the Gemini API is available.
  - The Claude API does not accept audio, which is why this design uses Gemini instead of Claude.
  - Gemini allows at most 20 MB per inline request.
  - Gemini accepts audio as WAV, MP3, AIFF, AAC, OGG or FLAC. The iPhone records audio/mp4, which isn't on that list, so the app converts recordings to WAV.
- On the free tier, Google may use what you send Gemini to improve its products. The user accepts this for now.
- iOS Safari limits a canvas to about 16.7 million pixels, so image resizing has to stay under that.

## 6. Approaches considered

| | Approach | Trade-off | Decision |
|---|---|---|---|
| A | Static PWA on GitHub Pages, plus a Google Apps Script web app running as the user's Google account, plus Gemini | Free, with no server to run. Apps Script writes to Sheets and Drive as the user, so no Google sign-in setup is needed. Each call takes a few seconds longer, and quotas suit personal use only. | **Chosen** |
| B | PWA plus Vercel or Cloudflare functions, plus Google sign-in (OAuth) | More conventional, but needs a Google Cloud sign-in setup, and its tokens expire every 7 days while that setup is in "Testing" mode | Rejected: too much setup for one user |
| C | PWA plus a Supabase database, copied into Sheets | The most reliable sync, but two cloud systems to keep in step | Rejected: more than one user needs |
| — | Native SwiftUI app | The best fit with the iPhone, but needs a Mac and $99 a year | Rejected by the constraints |
| — | Telegram bot or iOS Shortcut | Little UI to build, but reviewing and editing entries is awkward, and a bot needs a server that's always on | Rejected |

## 7. The decided design

### 7.1 Architecture

```
iPhone (PWA on the home screen)                 Google (user's own account)
┌───────────────────────────────┐  HTTPS POST   ┌──────────────────────────────┐
│ React UI                      │  text/plain   │ Apps Script web app (doPost) │
│ IndexedDB (Dexie): receipts,  │ ────────────▶ │  parse  → Gemini API         │
│ items, budgets, captures      │ ◀──────────── │  upsert / delete / pull → Sheet│
│ Service worker (offline shell)│     JSON      │  receipt images → Drive      │
└───────────────────────────────┘               └──────────────────────────────┘
```

- The phone's IndexedDB holds the working copy. The Sheet holds the cloud copy and is what the app restores from.
- Every request includes a shared secret token, and Apps Script rejects any request without it.
- Requests are sent with `Content-Type: text/plain`, so the browser doesn't send a CORS preflight request, which Apps Script can't answer.

### 7.2 Fixed lists

- **Categories:** Food, Groceries, Transport, Shopping, Health, Café, Bills, Other
- **Units:** `pc`, `kg`, `g`, `l`, `ml`, `pack`
- **Payment methods:** `cash`, `card`, `fib`, `zaincash`, `qi`, `other`. They're shown as Cash, Card, FIB, ZainCash, Qi Card and Other.
- **Currencies:**
  - IQD amounts are whole numbers, shown as `3,000 IQD`.
  - USD amounts have 2 decimals, shown as `$12.50`.
- **Sources:** `photo`, `file`, `voice`, `manual`

### 7.3 Data model

The phone and the Sheet use the same field names, and each Sheet tab's header row uses those names in this order:

- **Receipts tab:** `id, date, store, currency, fx_rate, payment_method, items_total, receipt_total, source, receipt_image, note, created_at, updated_at`
- **Items tab:** `id, receipt_id, date, store, category, item, original_text, quantity, unit, unit_price, line_total, currency, amount_iqd, payment_method, receipt_image, updated_at`
- **Budgets tab:** `category, monthly_limit_iqd, updated_at`

Rules:

- **IDs:**
  - The phone generates each `id` as a UUID v4.
  - Writing to the Sheet is an upsert by id: it updates the row if the id exists and adds it if not, so sending the same data twice is harmless.
  - Saving a receipt replaces all item rows that have its `receipt_id`.
- **Dates:**
  - `date` uses the `YYYY-MM-DD` format and the phone's local date (Asia/Baghdad).
  - `created_at` and `updated_at` are ISO timestamps.
- **Exchange rate:**
  - `fx_rate` is IQD per 1 USD, copied from Settings when a USD receipt is saved. It is `1` for IQD receipts.
  - `amount_iqd = Math.round(line_total × fx_rate)`.
- **Repeated receipt fields:** each item copies `date`, `store`, `currency`, `payment_method` and `receipt_image` from its receipt, so the Items tab makes sense on its own in Sheets or Excel.
- **Item names:**
  - `item` is a short English name in the singular, like "Tomato".
  - `original_text` holds the name as printed or spoken when it differs, for example Arabic. Otherwise it's empty.
- **Discounts and totals:**
  - A line total can be negative, for a discount. Price history ignores these lines.
  - `items_total` is the sum of the line totals.
  - `receipt_total` is the total printed on the receipt and may be empty.
  - If `items_total` and `receipt_total` differ, the app shows a warning but still allows saving.
- **The spreadsheet:**
  - It's named "Spending Tracker" and has the three tabs above.
  - Each tab's header row is frozen.
  - `date` columns are formatted as dates, and the id and timestamp columns as plain text.
- **Receipt images:**
  - They're saved in Drive under `Spending Tracker Receipts/YYYY-MM/`.
  - Each file is named `{date}_{store}_{first 8 characters of receipt id}.jpg` (or `.pdf`).
- **Phone only:**
  - `captures`: queued photos, files and voice notes, with what the AI read from them
  - on each receipt and budget: `sync_status` (`pending` or `synced`) and `deleted` (marks a deletion until it reaches the Sheet)
  - `local_image`: the receipt image until it has been uploaded
  - the user's settings, kept in localStorage

### 7.4 Adding an entry

1. **Capture:** take a photo, pick a file, record voice, or type.
2. **Prepare it:**
   - **Photos and image files** are recompressed on the phone as JPEG at quality 0.8, at most 1280 px wide and at most 16,000,000 pixels in total. Long screenshots therefore stay readable.
   - **PDFs** are sent as they are, up to 10 MB.
   - **Voice:** tap to start and tap to stop, with an automatic stop at 60 s. The recording is converted to 16 kHz mono WAV.
3. **Send it to the AI:**
   - The capture is saved straight away with status `queued`.
   - Online, it goes to the Apps Script `parse` action, which asks Gemini to turn it into a draft.
   - Offline, it stays queued and is sent automatically when the phone is back online.
   - If the AI fails, the capture is marked `failed`, shows the reason, and offers "Retry", "Enter manually" and "Discard".
4. **Review:**
   - **Fields:** store, date, currency, payment method, and the item rows (name, quantity, unit, unit price, line total, category)
   - **Checks:** a totals check, warnings and blocking errors
   - **Other:** a thumbnail of the receipt; item names autocomplete from names already used
   - Save stores the entry on the phone as `pending`, then starts a sync.
5. **Manual entry** opens the same review screen with one empty row. Amount fields bring up the iOS decimal keypad.

### 7.5 What the AI receives and returns (Gemini through Apps Script)

**Input:**
- the image, PDF or WAV file
- this context: today's date, the default currency, the fixed lists from 7.2, up to 300 of the most-used item names and up to 100 known stores

**Output:** JSON enforced through Gemini's structured output.

```json
{ "store": "string|null", "date": "YYYY-MM-DD|null", "currency": "IQD|USD|null",
  "payment_method": "cash|card|fib|zaincash|qi|other|null", "receipt_total": "number|null",
  "items": [{ "item": "string", "original_text": "string|null", "quantity": "number",
              "unit": "pc|kg|g|l|ml|pack", "unit_price": "number|null",
              "line_total": "number|null", "category": "<one of 7.2>" }],
  "warnings": ["string"] }
```

The prompt must include these rules:

- **Item names:**
  - Translate item names to short, singular English names.
  - Reuse a known item name when it's the same product.
- **Numbers:**
  - IQD has no decimals: `"3.000"` and `"3,000"` both mean three thousand.
  - Convert Arabic-Indic digits to normal digits.
- **Spoken prices:** a single amount said after an item is the line total, unless the user says "each", "per kilo", "a kilo" or similar.
- **Dates:**
  - If there's no date, return null and the app uses today.
  - Work out relative dates like "yesterday" from today's date.
- **Honesty:** never invent items. Anything that can't be read goes into `warnings`.

**Checks the app runs on every draft** (as pure, tested functions):

- **Fill in missing numbers:**
  - Unit price = line total ÷ quantity.
  - Line total = quantity × unit price.
  - A missing quantity becomes 1.
- **Warnings** (saving is still allowed):
  - quantity × unit price differs from the line total by more than 1 IQD or 0.01 USD
  - a positive IQD amount below 250, the smallest banknote, which probably means the thousands were left off
  - the items' total differs from the receipt total
- **Errors** (saving is blocked):
  - an empty item name
  - a quantity of 0 or less
  - a missing line total
  - a USD receipt saved before a USD→IQD rate is set

### 7.6 Sync

- **Push:**
  - **When it runs:**
    - after every save
    - when the app opens
    - when the phone comes back online
    - when the app returns to the foreground
  - **What it sends:**
    - pending receipts, with their items and image if not uploaded yet
    - deletions
    - budget changes
  - The server writes under a script lock.
  - A receipt only becomes `synced` after the server confirms it, and only if it wasn't edited on the phone while the request was in flight.
- **Pull:**
  - **When it runs:**
    - when the app opens
    - when the app returns to the foreground
    - from "Restore from Sheet" in Settings
    - It always runs after a push.
  - **What it does:**
    - Copies the Sheet's records over the phone's synced records.
    - Keeps the phone's pending records.
    - Removes synced records that are no longer in the Sheet, because they were deleted there.
    - Recalculates `amount_iqd` from `line_total` and the receipt's `fx_rate`, so hand edits in the Sheet stay consistent.
  - **Rows it can't read**, like text in a number column, are skipped and counted. Settings shows "N rows in the Sheet couldn't be read".

### 7.7 Insights

- **Month view:**
  - total spent in IQD
  - a donut chart by category
  - a bar for each day of the month
  - Discounts lower the totals.
- **Price history:**
  - **Search:** pick an item to see its unit price in IQD over time.
  - **Units:** prices are compared per kg, l, pc or pack, with g converted to kg and ml to l.
  - **Also shown:** the last price paid, the number of purchases, and the cheapest store over the last 6 months.
  - Discount lines are excluded.
- **Budgets:**
  - **Limits:** one monthly limit per category, in IQD.
  - **Progress:** spending this month ÷ the limit.
  - **Levels:** a warning at 80% or more, and "over" at 100% or more.
  - **Banner:** shown on the Add screen for any category at the warning level or over.

### 7.8 Settings

- **Connection:**
  - the Apps Script URL and the app token
  - Test connection
- **Money:**
  - the USD→IQD rate, which has no default and must be set before a USD entry can be saved
  - the default currency (IQD) and default payment method (Cash)
- **Data:**
  - Sync now
  - Restore from Sheet
  - Open Sheet
  - Download as Excel, using `https://docs.google.com/spreadsheets/d/{sheetId}/export?format=xlsx`
- **Status:**
  - the last sync time
  - the number of entries waiting to sync
  - the number of rows that were skipped

### 7.9 Look

- **Style:**
  - dark theme with amber accents
  - the Outfit font, bundled with the app so it works offline
  - Lucide icons
- **Bottom tabs:** Add, History, Insights, Budgets, Settings
- **Layout:**
  - designed for phones first, at 390 px wide
  - respects the iPhone's safe areas

## 8. Left to the builder

- **Code and design:** how components are structured, the styling details and the chart details
- **Wording:** any text not fixed above, and the exact Gemini prompt wording as long as it follows the rules in 7.5
- **Gemini model:** which current Flash model to use, set in a Script Property

---

# Part 2: Implementation Plan

> **For agentic workers:** if the superpowers plugin is installed, use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to run this plan task by task. Otherwise, do one task at a time and stop after each one so Alhamzah can check it. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** build an iPhone home-screen web app that turns receipt photos, screenshots, PDFs, voice notes and typed entries into item rows in a Google Sheet, with offline support and in-app insights.

**Architecture:**
- **Frontend:** a static Vite + React PWA on GitHub Pages. It keeps a working copy in IndexedDB and talks to a Google Apps Script web app.
- **Server side:** the Apps Script web app writes to the user's Sheet and Drive and calls Gemini to read receipts and speech.
- **Secrets:** they live only in Apps Script Script Properties and in the phone's Settings.

**Tech stack** (use the latest stable versions at install time):
- **Frontend:** React, TypeScript, Vite, Tailwind CSS v4 (`@tailwindcss/vite`), `vite-plugin-pwa`, `react-router-dom` (HashRouter), Dexie, Recharts, `lucide-react`, `@fontsource/outfit`
- **Tests:** Vitest, jsdom, Testing Library, `fake-indexeddb`
- **Server side:** Google Apps Script (V8), deployed with `@google/clasp`
- **AI:** the Gemini API (`generateContent`)

**Spec:** Part 1 of this file.

## Global Constraints

- **Tools:**
  - Node.js 22 LTS on Windows, with npm.
  - Every command must work in PowerShell. Use `curl.exe`, not `curl`.
- **Secrets:**
  - The repo is public, so no secrets go in code, `.env` files, tests or commits.
  - The Gemini key and the app token live only in Script Properties and the phone's Settings.
- **Hosting:** Vite `base: '/spending-tracker/'`; router is `HashRouter`. Live URL: `https://itsalhamzah.github.io/spending-tracker/`.
- **Data:**
  - Categories, units, payment methods, currencies and sources exactly as in Part 1 §7.2.
  - Sheet tabs and column order exactly as in Part 1 §7.3.
- **Money:**
  - IQD values are whole numbers.
  - USD values are rounded to 2 decimals.
  - `amount_iqd = Math.round(line_total * fx_rate)`.
  - Unit prices are rounded to 2 decimals.
- **Budgets:** warn when ratio ≥ 0.8; over when ratio ≥ 1.0.
- **Captures:**
  - **Images:** JPEG at quality 0.8, width ≤ 1280 px, width × height ≤ 16,000,000.
  - **PDFs:** ≤ 10 MB.
  - **Voice:** ≤ 60 s, as 16 kHz mono 16-bit WAV.
- **Timeouts:** API calls time out after 30 s, and `parse` after 90 s.
- **Review:** nothing from the AI is saved until the user taps Save.
- **Platform:**
  - Primary target: iOS 27 Safari home-screen web app on iPhone 15.
  - Must also work in desktop Chrome and Edge.

## Review Focus

These are inputs and failure modes that Part 1 implies but no feature task would naturally test. Each line has a test pinned in the task that owns the code.

1. **Gemini free-tier limit (HTTP 429), or a bad or empty AI reply:** the capture stays in the queue as `failed` with a readable reason and the Retry and Enter manually options, and nothing is lost. Tests: Task 5 (`parseModelText`, `classifyGeminiError`) and Task 7 (`processQueue keeps a failed capture`).
2. **Numbers as written on Iraqi receipts or typed by hand** (`3,000`, `3.000` IQD, `٣٬٠٠٠`, `$1,250.75`, `12,50` USD) must give the right values, and an IQD amount below 250 gets a warning. Tests: Task 2 (`parseAmount`, `draftWarnings`).
3. **Very tall receipt screenshots** (for example 1170 × 20000 px) must be shrunk only as much as the iOS canvas limit requires, and stay as wide as possible. Test: Task 7 (`targetSize`).
4. **A retry after a timeout when the server had already written the receipt** must not create duplicate rows. Tests: Task 4 (`planUpsert`, `rowsToDeleteForReceipt`) and Task 6 (`a failed push is retried with the same ids`).
5. **Sheet rows edited by hand with bad values** (text in `quantity`, an empty `id`, an unknown category) are skipped and counted, and the app keeps working. Tests: Task 4 (`recordFromRow returns null`) and Task 6 (`pullAll reports skipped`).

---

## Before you start (manual steps for Alhamzah, about 20 minutes)

1. Install Node.js 22 LTS and Git for Windows. Check: `node -v` prints `v22.x`.
2. On GitHub, create an empty **public** repo named `spending-tracker` under `itsalhamzah` and clone it. Put this file at `docs/spending-tracker-plan.md`.
3. In the repo, go to Settings → Pages and set Source to **GitHub Actions**.
4. Get a Gemini API key in Google AI Studio (aistudio.google.com → Get API key). Keep it somewhere private, never in the repo.
5. Go to https://script.google.com/home/usersettings and turn on **Google Apps Script API**.
6. Run `npm install -g @google/clasp`, then `clasp login`. Sign in with the Google account that should own the Sheet.

## File map

```
spending-tracker/
├─ index.html                      viewport-fit=cover, apple-touch-icon link
├─ vite.config.ts                  React, Tailwind, PWA plugin, base path, Vitest config
├─ scripts/make-icons.mjs          generates PNG icons from an inline SVG (uses sharp)
├─ public/icons/                   icon-192.png, icon-512.png, apple-touch-icon-180.png
├─ .github/workflows/deploy.yml    test + build + deploy to GitHub Pages
├─ src/
│  ├─ main.tsx, App.tsx            HashRouter, bottom tabs, sync triggers
│  ├─ domain/types.ts              shared types + fixed lists from §7.2
│  ├─ domain/money.ts              parseAmount, formatAmount, toIqd
│  ├─ domain/units.ts              normalizeUnitPrice
│  ├─ domain/validate.ts           completeDraft, draftWarnings, draftErrors
│  ├─ db/db.ts                     Dexie schema
│  ├─ db/repo.ts                   reads and writes on receipts, items, budgets
│  ├─ settings.ts                  loadSettings, saveSettings (localStorage)
│  ├─ api/client.ts                callApi, ApiError
│  ├─ sync/sync.ts                 pushPending, pullAll, syncNow, installSyncTriggers
│  ├─ capture/image.ts             targetSize, compressImage
│  ├─ capture/audio.ts             encodeWav, recordVoice
│  ├─ capture/queue.ts             enqueueCapture, processQueue, retryCapture, discardCapture
│  ├─ insights/summary.ts          monthlySummary
│  ├─ insights/prices.ts           priceHistory
│  ├─ insights/budgets.ts          budgetStatus, monthBudgets
│  └─ screens/                     Add, Review, History, Insights, Budgets, Settings (+ components/)
├─ tests/                          mirrors src/ and apps-script/ (Vitest)
└─ apps-script/
   ├─ package.json                 { "type": "commonjs" }, so Vitest can require these files
   ├─ .clasp.json, .claspignore    ignore tests/**, package.json, node_modules/**
   ├─ appsscript.json              timeZone Asia/Baghdad, V8, webapp settings
   ├─ Code.js                      doPost router, token check, setup()
   ├─ Sheet.js                     HEADERS, row ↔ record mapping, upserts, reads
   ├─ Drive.js                     saveReceiptFile
   └─ Gemini.js                    prompt, schema, request building, response checks
```

Each Apps Script file ends with `if (typeof module !== 'undefined') module.exports = { ...pureFunctions }`. Apps Script ignores this line, and the tests load the file with `createRequire(import.meta.url)`.

---

### Task 1: PWA shell, tabs and deploy pipeline

**Files:**
- Create: Vite React-TS scaffold, `vite.config.ts`, `index.html`, `src/App.tsx`, `src/screens/{Add,History,Insights,Budgets,Settings}Screen.tsx` (placeholders), `scripts/make-icons.mjs`, `public/icons/*`, `.github/workflows/deploy.yml`, `tests/setup.ts`
- Test: `tests/App.test.tsx`

**Interfaces:**
- Produces:
  - **Routes:** `/add` (default), `/history`, `/insights`, `/budgets`, `/settings`, `/review` (with optional `?capture=<id>` or `?receipt=<id>`)
  - **Exports:** `App` from `src/App.tsx`

- [ ] **Step 1: Scaffold and install.** The folder already holds `docs/`, so when Vite says it isn't empty, choose "Ignore files and continue".

```powershell
npm create vite@latest . -- --template react-ts
npm i react-router-dom dexie recharts lucide-react @fontsource/outfit
npm i -D vite-plugin-pwa tailwindcss @tailwindcss/vite vitest jsdom @testing-library/react @testing-library/jest-dom @testing-library/user-event fake-indexeddb sharp
```

- [ ] **Step 2: Write the failing test**

```tsx
test('shows five tabs and opens on Add', () => {
  render(<App />)
  for (const label of ['Add', 'History', 'Insights', 'Budgets', 'Settings'])
    expect(screen.getByRole('link', { name: label })).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'Add spending' })).toBeInTheDocument()
})
```

- [ ] **Step 3: Run it and confirm it fails.** Run `npx vitest run tests/App.test.tsx`. Expected: FAIL.
- [ ] **Step 4: Build the app shell**
  - `App` with HashRouter and a fixed bottom tab bar using Lucide icons.
  - Dark background with amber accent `#f59e0b`.
  - Outfit font from `@fontsource/outfit`.
  - `padding-bottom: env(safe-area-inset-bottom)`.
- [ ] **Step 5: Configure the build**
  - **`vite.config.ts`:**
    - `base: '/spending-tracker/'`
    - `VitePWA({ registerType: 'autoUpdate', manifest: { name: 'Spending Tracker', short_name: 'Spending', display: 'standalone', start_url: './', scope: './', background_color: '#0b0b0c', theme_color: '#0b0b0c', icons: [192, 512] } })`
    - `test: { environment: 'jsdom', setupFiles: ['tests/setup.ts'] }`
  - **`index.html`:**
    - `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">`
    - `<link rel="apple-touch-icon" href="icons/apple-touch-icon-180.png">`
  - **Icons:** `scripts/make-icons.mjs` renders an amber receipt glyph on a dark background with sharp.
- [ ] **Step 6: Run it and confirm it passes.** Run `npx vitest run` and then `npm run build`. Expected: PASS, and `dist/manifest.webmanifest` and `dist/sw.js` exist.
- [ ] **Step 7: Add the deploy workflow.** `deploy.yml` runs on push to `main`: checkout, setup-node 22, `npm ci`, `npm test -- --run`, `npm run build`, `actions/upload-pages-artifact` (path `dist`), `actions/deploy-pages`.
- [ ] **Step 8: Commit and push**

```powershell
git add -A; git commit -m "feat: PWA shell with tabs and Pages deploy"; git push
```

Then check that `https://itsalhamzah.github.io/spending-tracker/` loads.

---

### Task 2: Types and the money, unit and validation rules

**Files:**
- Create: `src/domain/types.ts`, `src/domain/money.ts`, `src/domain/units.ts`, `src/domain/validate.ts`
- Test: `tests/domain/money.test.ts`, `tests/domain/units.test.ts`, `tests/domain/validate.test.ts`

**Interfaces:**
- Produces (`types.ts`):

```ts
export const CATEGORIES = ['Food','Groceries','Transport','Shopping','Health','Café','Bills','Other'] as const
export const UNITS = ['pc','kg','g','l','ml','pack'] as const
export const PAYMENT_METHODS = ['cash','card','fib','zaincash','qi','other'] as const
export type Category = typeof CATEGORIES[number]; export type Unit = typeof UNITS[number]
export type PaymentMethod = typeof PAYMENT_METHODS[number]
export type Currency = 'IQD' | 'USD'; export type Source = 'photo' | 'file' | 'voice' | 'manual'
export type NormUnit = 'kg' | 'l' | 'pc' | 'pack'
export interface Receipt { id: string; date: string; store: string; currency: Currency; fx_rate: number;
  payment_method: PaymentMethod; items_total: number; receipt_total: number | null; source: Source;
  receipt_image: string | null; note: string; created_at: string; updated_at: string;
  sync_status: 'pending' | 'synced'; deleted: boolean; local_image: Blob | null }   // last 3: phone only
export interface Item { id: string; receipt_id: string; date: string; store: string; category: Category;
  item: string; original_text: string | null; quantity: number; unit: Unit; unit_price: number;
  line_total: number; currency: Currency; amount_iqd: number; payment_method: PaymentMethod;
  receipt_image: string | null; updated_at: string }
export interface Budget { category: Category; monthly_limit_iqd: number; updated_at: string; sync_status: 'pending' | 'synced' }
export interface DraftItem { item: string; original_text: string | null; quantity: number | null; unit: Unit;
  unit_price: number | null; line_total: number | null; category: Category }
export interface ParsedDraft { store: string | null; date: string | null; currency: Currency | null;
  payment_method: PaymentMethod | null; receipt_total: number | null; items: DraftItem[]; warnings: string[] }
export interface Capture { id: string; kind: 'photo' | 'file' | 'voice'; blob: Blob; mime: string; created_at: string;
  status: 'queued' | 'parsing' | 'ready' | 'failed'; draft: ParsedDraft | null; error: string | null }
```

- Produces (functions):
  - `parseAmount(input: string, currency: Currency): number | null`
  - `formatAmount(value: number, currency: Currency): string`
  - `toIqd(lineTotal: number, currency: Currency, fxRate: number): number`
  - `normalizeUnitPrice(unitPriceIqd: number, unit: Unit): { price: number; unit: NormUnit }`
  - `completeDraft(d: ParsedDraft, defaults: { today: string; currency: Currency; payment_method: PaymentMethod }): ParsedDraft`
  - `draftWarnings(d: ParsedDraft): string[]`
  - `draftErrors(d: ParsedDraft, opts: { usdRateSet: boolean }): string[]`

- [ ] **Step 1: Write the failing tests** (lines are numbered from 1 in all messages)

```ts
test('parseAmount reads Iraqi formats', () => {
  expect(parseAmount('3,000', 'IQD')).toBe(3000)
  expect(parseAmount('3.000', 'IQD')).toBe(3000)
  expect(parseAmount('٣٬٠٠٠', 'IQD')).toBe(3000)
  expect(parseAmount('3000 IQD', 'IQD')).toBe(3000)
  expect(parseAmount('12.50', 'USD')).toBe(12.5)
  expect(parseAmount('$1,250.75', 'USD')).toBe(1250.75)
  expect(parseAmount('12,50', 'USD')).toBe(12.5)
  expect(parseAmount('abc', 'IQD')).toBeNull()
  expect(parseAmount('', 'IQD')).toBeNull()
})
test('formatAmount', () => {
  expect(formatAmount(3000, 'IQD')).toBe('3,000 IQD')
  expect(formatAmount(-500, 'IQD')).toBe('-500 IQD')
  expect(formatAmount(12.5, 'USD')).toBe('$12.50')
})
test('toIqd', () => {
  expect(toIqd(12.5, 'USD', 1500)).toBe(18750)
  expect(toIqd(3000, 'IQD', 1)).toBe(3000)
  expect(toIqd(0.333, 'USD', 1310)).toBe(436)
})
test('normalizeUnitPrice', () => {
  expect(normalizeUnitPrice(1500, 'kg')).toEqual({ price: 1500, unit: 'kg' })
  expect(normalizeUnitPrice(2, 'g')).toEqual({ price: 2000, unit: 'kg' })
  expect(normalizeUnitPrice(0.5, 'ml')).toEqual({ price: 500, unit: 'l' })
  expect(normalizeUnitPrice(250, 'pc')).toEqual({ price: 250, unit: 'pc' })
})
test('completeDraft fills gaps', () => {
  const d = completeDraft(draft([{ quantity: 2, unit_price: 1500, line_total: null },
                                 { quantity: 2, unit_price: null, line_total: 3000 },
                                 { quantity: null, unit_price: null, line_total: 500 }], { date: null, currency: null }),
                          { today: '2026-11-30', currency: 'IQD', payment_method: 'cash' })
  expect(d.items.map(i => [i.quantity, i.unit_price, i.line_total])).toEqual([[2,1500,3000],[2,1500,3000],[1,500,500]])
  expect(d.date).toBe('2026-11-30'); expect(d.currency).toBe('IQD'); expect(d.payment_method).toBe('cash')
})
test('draftWarnings', () => {
  expect(draftWarnings(draft([{ quantity: 2, unit_price: 1500, line_total: 3500 }])))
    .toContain('Line 1: 2 × 1,500 IQD = 3,000 IQD, not 3,500 IQD')
  expect(draftWarnings(draft([{ quantity: 1, unit_price: 3, line_total: 3 }])))
    .toContain('Line 1: 3 IQD looks too small. Did you mean 3,000 IQD?')
  expect(draftWarnings(draft([{ quantity: 1, unit_price: -500, line_total: -500 }]))).toEqual([])
  expect(draftWarnings(draft([{ quantity: 1, unit_price: 3500, line_total: 3500 }], { receipt_total: 4000 })))
    .toContain('Items add up to 3,500 IQD but the receipt says 4,000 IQD')
})
test('draftErrors', () => {
  expect(draftErrors(draft([{ item: '' }]), { usdRateSet: true })).toContain('Line 1: item name is empty')
  expect(draftErrors(draft([{ quantity: 0 }]), { usdRateSet: true })).toContain('Line 1: quantity must be more than 0')
  expect(draftErrors(draft([{ line_total: null }]), { usdRateSet: true })).toContain('Line 1: line total is missing')
  expect(draftErrors(draft([{}], { currency: 'USD' }), { usdRateSet: false })).toContain('Set the USD → IQD rate in Settings first')
})
```

`draft(items, overrides)` is a test helper.
- It builds `{ store: 'Corner Shop', date: '2026-11-30', currency: 'IQD', payment_method: null, receipt_total: null, warnings: [] }` with the overrides applied.
- Each partial item defaults to `{ item: 'Tomato', original_text: null, quantity: 1, unit: 'pc', unit_price: 1000, line_total: 1000, category: 'Groceries' }`.
- The small-IQD warning looks only at `line_total`, giving at most one message per line.

- [ ] **Step 2: Run them and confirm they fail.** Run `npx vitest run tests/domain`. Expected: FAIL (modules not found).
- [ ] **Step 3: Implement the four modules**
  - **`parseAmount`:**
    - First strip spaces, `IQD`, `د.ع`, `USD` and `$`.
    - Convert digits `٠-٩` and `۰-۹`, and treat `٬` as a thousands mark and `٫` as a decimal point.
    - **IQD:** remove every `,` and `.`.
    - **USD:** if both `,` and `.` appear, `,` separates thousands. A lone `,` followed by exactly 2 final digits is a decimal point.
  - **Number formatting:** `formatAmount` uses `en-US` grouping.
  - **Tolerances:** the line-mismatch tolerance is 1 for IQD and 0.01 for USD. The small-IQD warning only applies when 0 < amount < 250.
- [ ] **Step 4: Run them and confirm they pass.** Run `npx vitest run tests/domain`. Expected: PASS.
- [ ] **Step 5: Commit.** `git add -A; git commit -m "feat: domain types, money and draft validation"`

---

### Task 3: Local database and repository

**Files:**
- Create: `src/db/db.ts`, `src/db/repo.ts`
- Test: `tests/db/repo.test.ts` (starts with `import 'fake-indexeddb/auto'`)

**Interfaces:**
- Consumes: the types, `toIqd` and `completeDraft` from Task 2
- Produces:

```ts
// db.ts: Dexie 'spending' v1
//   receipts: 'id, date, sync_status, deleted'   items: 'id, receipt_id, date, item, category'
//   budgets: 'category, sync_status'              captures: 'id, status, created_at'
export interface SaveMeta { id?: string; source: Source; fx_rate: number; note?: string; local_image?: Blob | null }
saveReceipt(draft: ParsedDraft, meta: SaveMeta): Promise<Receipt>   // draft must already be completed
deleteReceipt(id: string): Promise<void>
getReceipt(id: string): Promise<{ receipt: Receipt; items: Item[] } | undefined>
listReceipts(): Promise<Receipt[]>                 // not deleted; date desc, then created_at desc
itemsBetween(from: string, to: string): Promise<Item[]>   // inclusive dates
knownItemNames(limit?: number): Promise<string[]>  // default 300, most frequent first
knownStores(limit?: number): Promise<string[]>     // default 100, most frequent first
setBudget(category: Category, monthlyLimitIqd: number): Promise<void>
listBudgets(): Promise<Budget[]>
```

How `saveReceipt` works:
- It creates a new receipt, or replaces one when `meta.id` is given, in a single transaction.
- It deletes the old items for the receipt and writes the new ones with new ids.
- It copies the shared fields onto each item, computes `items_total` and `amount_iqd`, and sets `updated_at = new Date().toISOString()` and `sync_status = 'pending'`.
- It keeps the original `created_at` when editing.

How `deleteReceipt` works:
- It removes the receipt's items.
- It keeps the receipt as a marker with `deleted = true` and `sync_status = 'pending'` until the deletion reaches the Sheet.

- [ ] **Step 1: Write the failing tests**

```ts
test('saveReceipt computes totals and IQD amounts', async () => {
  const r = await saveReceipt(usdDraft([{ quantity: 2, unit_price: 5, line_total: 10 }, { quantity: 1, unit_price: 2.5, line_total: 2.5 }]),
                              { source: 'photo', fx_rate: 1500 })
  expect(r.items_total).toBe(12.5); expect(r.sync_status).toBe('pending')
  const { items } = (await getReceipt(r.id))!
  expect(items.map(i => i.amount_iqd)).toEqual([15000, 3750])
  expect(items.every(i => i.store === r.store && i.date === r.date && i.currency === 'USD')).toBe(true)
})
test('saving with the same id replaces items', async () => {
  const r = await saveReceipt(iqdDraft(3), { source: 'manual', fx_rate: 1 })
  await saveReceipt(iqdDraft(1), { id: r.id, source: 'manual', fx_rate: 1 })
  expect((await getReceipt(r.id))!.items).toHaveLength(1)
})
test('deleteReceipt marks the receipt and removes items', async () => {
  const r = await saveReceipt(iqdDraft(2), { source: 'manual', fx_rate: 1 })
  await deleteReceipt(r.id)
  expect(await listReceipts()).toEqual([])
  expect(await db.receipts.get(r.id)).toMatchObject({ deleted: true, sync_status: 'pending' })
  expect(await db.items.where('receipt_id').equals(r.id).count()).toBe(0)
})
test('itemsBetween is inclusive', async () => { /* items dated 2026-10-31, 11-01, 11-30, 12-01 → 2 returned for Nov */ })
test('knownItemNames orders by frequency', async () => { /* Tomato×3, Bread×1 → ['Tomato','Bread'] */ })
```

Test helpers:
- `iqdDraft(n)` builds a completed IQD draft with `n` items of 1,000 IQD.
- `usdDraft(items)` builds a completed USD draft from partial items.
- Call `db.delete()` and reopen the database between tests.

- [ ] **Step 2: Run them and confirm they fail.** Run `npx vitest run tests/db`. Expected: FAIL.
- [ ] **Step 3: Implement `db.ts` and `repo.ts`** to match the interfaces above.
- [ ] **Step 4: Run them and confirm they pass.** Run `npx vitest run tests/db`. Expected: PASS.
- [ ] **Step 5: Commit.** `git add -A; git commit -m "feat: local IndexedDB repository"`

---

### Task 4: Apps Script backend (Sheet, Drive, router)

**Files:**
- Create: `apps-script/{package.json,.claspignore,appsscript.json,Code.js,Sheet.js,Drive.js}`
- Test: `tests/apps-script/sheet.test.ts`

**Interfaces:**
- Produces the **HTTP API** every later task calls:
  - **Request:** a POST to the `/exec` URL with a text body `{"token","action","data"}`.
  - **Responses:** either `{ ok: true, data }` or `{ ok: false, code: 'AUTH'|'BAD_REQUEST'|'RATE_LIMIT'|'AI_FAILED'|'SERVER', message }`.
  - **`ping`** → `{ sheetId, sheetUrl, folderUrl }`
  - **`upsertReceipts`:**
    - Sends `{ receipts: Array<{ receipt: ReceiptRecord; items: ItemRecord[]; image?: { mime: string; base64: string } }> }`.
    - Returns `{ saved: Array<{ id: string; receipt_image: string | null }> }`.
  - **`deleteReceipts`** sends `{ ids: string[] }` and returns `{ deleted: number }`.
  - **`saveBudgets`** sends `{ budgets: BudgetRecord[] }` and returns `{ saved: number }`.
  - **`pull`** returns `{ receipts: ReceiptRecord[]; items: ItemRecord[]; budgets: BudgetRecord[]; skipped: number }`.
  - Record types are exactly the Sheet columns from §7.3. Phone-only fields are never sent.
- Produces the **testable functions in `Sheet.js`:**
  - `HEADERS: { Receipts: string[]; Items: string[]; Budgets: string[] }`
  - `rowFromRecord(tab, record): any[]`
  - `recordFromRow(tab, row, formatDate: (d: Date) => string): object | null`
  - `planUpsert(existingIds: string[], records: {id: string}[]): { updates: Array<{ rowIndex: number; record }>; appends: object[] }` (rowIndex counts data rows from 0)
  - `rowsToDeleteForReceipt(receiptIdColumn: string[], receiptId: string): number[]` (row indexes in descending order)
  - For Budgets, `category` is the key in place of `id`.
- Produces the **Apps Script wrappers** (not unit-tested):
  - `upsertReceiptBundle(bundle)`, `deleteReceiptsById(ids)`, `upsertBudgets(budgets)`, `readAll()` and `saveReceiptFile(receipt, image): string`
  - In `Code.js`: `doPost(e)` and `setup()`
- **Script Properties:** `APP_TOKEN`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `SHEET_ID`, `RECEIPTS_FOLDER_ID`

- [ ] **Step 1: Create the Apps Script project.** In `apps-script/`:
  - Run `clasp create-script --type standalone --title "Spending Tracker API"`. clasp 3 renamed some commands, so check `clasp --help` and use `clasp create` on clasp 2.
  - **`appsscript.json`:**
    - `"timeZone": "Asia/Baghdad"`
    - `"runtimeVersion": "V8"`
    - `"webapp": { "executeAs": "USER_DEPLOYING", "access": "ANYONE_ANONYMOUS" }`
  - **`.claspignore`:** `tests/**`, `package.json` and `node_modules/**`.
- [ ] **Step 2: Write the failing tests**

```ts
const S = createRequire(import.meta.url)('../../apps-script/Sheet.js')
test('headers match the spec', () => {
  expect(S.HEADERS.Items).toEqual(['id','receipt_id','date','store','category','item','original_text','quantity','unit',
    'unit_price','line_total','currency','amount_iqd','payment_method','receipt_image','updated_at'])
  expect(S.HEADERS.Receipts).toEqual(['id','date','store','currency','fx_rate','payment_method','items_total',
    'receipt_total','source','receipt_image','note','created_at','updated_at'])
  expect(S.HEADERS.Budgets).toEqual(['category','monthly_limit_iqd','updated_at'])
})
test('item round-trips through a row', () => {
  const row = S.rowFromRecord('Items', item); expect(row[0]).toBe(item.id); expect(row[6]).toBe('')  // null → ''
  expect(S.recordFromRow('Items', row, fmt)).toEqual(item)
})
test('recordFromRow returns null for bad rows', () => {
  expect(S.recordFromRow('Items', withCol(row, 'quantity', 'two'), fmt)).toBeNull()
  expect(S.recordFromRow('Items', withCol(row, 'id', ''), fmt)).toBeNull()
  expect(S.recordFromRow('Items', withCol(row, 'category', 'Snacks'), fmt)).toBeNull()
  expect(S.recordFromRow('Items', withCol(row, 'date', new Date(2026, 10, 30)), fmt).date).toBe('2026-11-30')
})
test('planUpsert updates existing ids, appends new ones, last duplicate wins', () => {
  expect(S.planUpsert(['a','b'], [{ id: 'b', v: 1 }, { id: 'c', v: 1 }, { id: 'c', v: 2 }]))
    .toEqual({ updates: [{ rowIndex: 1, record: { id: 'b', v: 1 } }], appends: [{ id: 'c', v: 2 }] })
})
test('rowsToDeleteForReceipt returns descending indexes', () => {
  expect(S.rowsToDeleteForReceipt(['r1','r2','r1'], 'r1')).toEqual([2, 0])
})
```

- [ ] **Step 3: Run them and confirm they fail.** Run `npx vitest run tests/apps-script/sheet.test.ts`. Expected: FAIL.
- [ ] **Step 4: Implement `Sheet.js`**
  - Write the pure functions above.
  - **Wrappers:**
    - Read and write with batched `getValues`/`setValues`, never one cell at a time.
    - `upsertReceiptBundle` saves the image first if one was sent and `receipt_image` is empty. It then puts the URL on the receipt and its items, upserts the receipt row, deletes that receipt's old item rows (bottom-up), and appends the new item rows.
    - `readAll` counts rows where `recordFromRow` returns null as `skipped`.
  - **`recordFromRow` rules:**
    - Empty cells become `null` in nullable fields (`original_text`, `receipt_image`, `receipt_total`) and `''` in `store` and `note`.
    - Numbers in text form are parsed.
- [ ] **Step 5: Implement `Drive.js` `saveReceiptFile`**
  - It saves into a month folder under `RECEIPTS_FOLDER_ID`, creating the folder if it's missing.
  - Files are named as in §7.3, and the function returns `file.getUrl()`.
- [ ] **Step 6: Implement `Code.js`**
  - **`doPost`:**
    - Parse `e.postData.contents`. If it isn't valid JSON or has no `action`, return `BAD_REQUEST`.
    - If the token doesn't match `APP_TOKEN`, return `AUTH`.
    - Write actions run under `LockService.getScriptLock().waitLock(20000)`.
    - Any thrown error returns `SERVER` with its message.
    - Responses go out through `ContentService...setMimeType(JSON)`.
  - **`setup()`:**
    - Running it again does nothing if `SHEET_ID` already exists.
    - It creates the "Spending Tracker" spreadsheet with the three tabs, frozen headers, date formats, and plain-text formats for the id and timestamp columns.
    - It creates the "Spending Tracker Receipts" folder.
    - It stores both IDs in Script Properties.
    - If `APP_TOKEN` is missing, it sets it to `Utilities.getUuid()` and logs it.
- [ ] **Step 7: Run the tests and confirm they pass.** Run `npx vitest run tests/apps-script`. Expected: PASS.
- [ ] **Step 8: Deploy** (Alhamzah does this with Claude Code guiding)
  1. `clasp push`, then `clasp open-script` (`clasp open` on clasp 2).
  2. In the editor, run `setup` once. Approve the permission screen: Advanced → Go to Spending Tracker API (unsafe). This warning is normal for your own scripts.
  3. Copy `APP_TOKEN` from the execution log.
  4. Deploy as a web app, either with `clasp create-deployment` or in the editor with Deploy → New deployment → Web app. Copy the `/exec` URL and the deployment ID.
  5. To redeploy later without changing the URL, update that same deployment ID (`clasp update-deployment <id>` on clasp 3, `clasp deploy -i <id>` on clasp 2).
- [ ] **Step 9: Verify it live**

```powershell
Invoke-RestMethod -Method Post -Uri "<EXEC_URL>" -ContentType "text/plain" -Body (@{ token="<TOKEN>"; action="ping" } | ConvertTo-Json)
```

Expected: `{"ok":true,"data":{"sheetUrl":...}}`. Running it with a wrong token should return `"code":"AUTH"`. Then send one `upsertReceipts` bundle twice: the Sheet should have one receipt row and its items once. Clean up with `deleteReceipts`.
- [ ] **Step 10: Commit.** `git add -A; git commit -m "feat: Apps Script backend for Sheet and Drive"`. `.clasp.json` holds only the script ID, which is fine to commit.

---

### Task 5: AI parsing with Gemini

**Files:**
- Create: `apps-script/Gemini.js`
- Modify: `apps-script/Code.js` (add the `parse` route)
- Test: `tests/apps-script/gemini.test.ts`

**Interfaces:**
- Consumes: the router from Task 4.
- Produces the **`parse` action:**
  - **Sends:** `{ kind: 'photo'|'file'|'voice'; mime: string; base64: string; context: ParseContext }`
  - **Returns:** `{ draft: ParsedDraft }` (as in Task 2), or the error codes `RATE_LIMIT` or `AI_FAILED`.
  - **`ParseContext`:** `{ today: string; default_currency: Currency; known_items: string[]; known_stores: string[] }`
- Produces the **testable functions:**
  - `buildParseRequest(kind, mime, base64, context): object` builds the `generateContent` body.
  - `parseModelText(text: string): unknown` throws `Error('AI_FAILED')` if the text isn't JSON.
  - `normalizeParsed(raw: unknown): ParsedDraft` cleans up the model's answer:
    - Strings in number fields become numbers: keep `[0-9.-]` and parse, or use null if that fails.
    - Items without a name are dropped.
    - An unknown category becomes `'Other'` and an unknown unit becomes `'pc'`.
    - An unknown currency or payment method becomes `null`, and so does a date that isn't `YYYY-MM-DD`.
    - `warnings` is always an array.
  - `classifyGeminiError(status: number, body: string): 'RATE_LIMIT' | 'AI_FAILED'`
- Produces the **Apps Script function** `callGemini(request): string`, which returns the model's text output.

- [ ] **Step 1: Pick the model.** Run `curl.exe "https://generativelanguage.googleapis.com/v1beta/models?key=<KEY>"`.
  - Choose the newest model whose name contains `flash`, but not `lite`, `live`, `image` or `tts`, and that lists `generateContent`.
  - Check that the Gemini API rate-limits page in AI Studio shows a free tier for it.
  - Save its ID in the `GEMINI_MODEL` Script Property, and the key in `GEMINI_API_KEY`.
- [ ] **Step 2: Smoke-test the request shape**
  - Send one text-only `generateContent` call with `generationConfig: { responseMimeType: 'application/json', responseJsonSchema: <small schema> }`.
  - Expected: `candidates[0].content.parts[0].text` is valid JSON.
  - If the API rejects `responseJsonSchema`, use `responseSchema` with `nullable: true`, and update the schema style in Step 4.
- [ ] **Step 3: Write the failing tests**

```ts
const G = createRequire(import.meta.url)('../../apps-script/Gemini.js')
const ctx = { today: '2026-11-30', default_currency: 'IQD', known_items: ['Tomato'], known_stores: ['Corner Shop'] }
test('builds a photo request', () => {
  const body = G.buildParseRequest('photo', 'image/jpeg', 'AAAA', ctx)
  const parts = body.contents[0].parts
  expect(parts).toContainEqual({ inline_data: { mime_type: 'image/jpeg', data: 'AAAA' } })
  const prompt = parts.find(p => p.text).text
  expect(prompt).toContain('2026-11-30'); expect(prompt).toContain('Tomato')
  expect(prompt).toContain('"3.000" and "3,000" both mean three thousand')
  expect(body.generationConfig.responseMimeType).toBe('application/json')
})
test('voice request mentions speech', () => {
  const body = G.buildParseRequest('voice', 'audio/wav', 'AAAA', ctx)
  expect(body.contents[0].parts.find(p => p.text).text).toContain('spoken')
})
test('parseModelText rejects non-JSON', () => {
  expect(() => G.parseModelText('Sorry, I cannot read this')).toThrow('AI_FAILED')
  expect(() => G.parseModelText('')).toThrow('AI_FAILED')
})
test('normalizeParsed cleans model output', () => {
  const d = G.normalizeParsed({ store: 'X', date: '30/11/2026', currency: 'EUR', items: [
    { item: '', quantity: 1 },
    { item: 'Bread', quantity: '2', line_total: '1,000', category: 'Bakery', unit: 'loaf' }] })
  expect(d.date).toBeNull(); expect(d.currency).toBeNull(); expect(d.warnings).toEqual([])
  expect(d.items).toEqual([{ item: 'Bread', original_text: null, quantity: 2, unit: 'pc',
    unit_price: null, line_total: 1000, category: 'Other' }])
})
test('classifyGeminiError', () => {
  expect(G.classifyGeminiError(429, '')).toBe('RATE_LIMIT')
  expect(G.classifyGeminiError(503, '')).toBe('AI_FAILED')
  expect(G.classifyGeminiError(400, 'bad')).toBe('AI_FAILED')
})
```

- [ ] **Step 4: Implement `Gemini.js`**
  - **Prompt:** a `PARSE_PROMPT` built from `context`, containing every rule in §7.5 word for word in meaning. Voice requests add: "This is a spoken English description of purchases."
  - **Schema:** a `DRAFT_SCHEMA` that matches §7.5, with enums for currency, payment method, unit and category.
  - **`callGemini`:**
    - POST to `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent` with the header `x-goog-api-key` and `muteHttpExceptions: true`.
    - On a 5xx error, retry once after 2 s.
    - Otherwise use `classifyGeminiError` to pick the error code.
  - **Route:** in `Code.js`, `parse` runs `normalizeParsed(parseModelText(callGemini(buildParseRequest(...))))` without the script lock.
- [ ] **Step 5: Run the tests and confirm they pass.** Run `npx vitest run tests/apps-script`. Expected: PASS.
- [ ] **Step 6: Deploy and check with real receipts.** `clasp push`, then update the same deployment.

```powershell
$b64 = [Convert]::ToBase64String([IO.File]::ReadAllBytes("receipt.jpg"))
$body = @{ token="<TOKEN>"; action="parse"; data=@{ kind="photo"; mime="image/jpeg"; base64=$b64;
  context=@{ today="2026-11-30"; default_currency="IQD"; known_items=@(); known_stores=@() } } } | ConvertTo-Json -Depth 6
Invoke-RestMethod -Method Post -Uri "<EXEC_URL>" -ContentType "text/plain" -Body $body
```

Expected: `ok: true`, with items that match the receipt. Repeat with an Arabic receipt (English `item`, Arabic `original_text`), a PDF receipt (`kind="file"`, `application/pdf`) and a short WAV recorded on the laptop.
- [ ] **Step 7: Commit.** `git add -A; git commit -m "feat: Gemini receipt and voice parsing"`

---

### Task 6: API client, settings and sync

**Files:**
- Create: `src/settings.ts`, `src/api/client.ts`, `src/sync/sync.ts`
- Test: `tests/api/client.test.ts`, `tests/sync/sync.test.ts`

**Interfaces:**
- Consumes: the repo and `db` from Task 3, `toIqd` from Task 2, and the HTTP API from Tasks 4 and 5
- Produces:

```ts
export interface Settings { apiUrl: string; token: string; usdToIqd: number | null; defaultCurrency: Currency;
  defaultPayment: PaymentMethod; lastSyncAt: string | null; sheetUrl: string | null; sheetId: string | null; skippedRows: number }
loadSettings(): Settings; saveSettings(patch: Partial<Settings>): Settings     // localStorage key 'spending.settings'
export type ApiErrorCode = 'AUTH'|'BAD_REQUEST'|'RATE_LIMIT'|'AI_FAILED'|'SERVER'|'NETWORK'|'NOT_CONFIGURED'
export class ApiError extends Error { code: ApiErrorCode }
callApi<T>(action: string, data?: unknown, opts?: { timeoutMs?: number }): Promise<T>   // throws ApiError
pushPending(): Promise<{ pushed: number; failed: number }>
pullAll(): Promise<{ skipped: number }>
syncNow(): Promise<{ pushed: number; failed: number; skipped: number }>   // push then pull; one run at a time
installSyncTriggers(): () => void    // runs syncNow on start, 'online', visibilitychange→visible; returns cleanup
```

**`callApi`:**
- It sends `fetch(apiUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ token, action, data }), redirect: 'follow', signal })`.
- The timeout defaults to 30 s, and the `parse` caller passes 90 s.
- **Errors:**
  - If the response isn't JSON (usually a Google sign-in page), throw `SERVER` with the message `Unexpected response. Check the web app deployment is set to "Anyone".`
  - If `fetch` itself fails or times out, throw `NETWORK`.
  - If the URL or token is empty, throw `NOT_CONFIGURED`.

**`pushPending`:**
- Pending receipts marked `deleted` go out in one `deleteReceipts` call and are then removed from the phone.
- Other pending receipts go out through `upsertReceipts` in batches of 10, with `image` included when `local_image` is set.
- When the server confirms, a receipt is marked synced, gets `receipt_image` (on it and its items) and has `local_image` cleared, but only if its `updated_at` still equals the value that was sent.
- Pending budgets go out through `saveBudgets`.

**`pullAll`:** runs inside one Dexie transaction and follows §7.6. It saves `skipped` to settings.

**`syncNow`:** after a push and pull that both succeed, it saves `lastSyncAt = new Date().toISOString()`.

- [ ] **Step 1: Write the failing tests** (mock `fetch` with `vi.fn`, and use fake-indexeddb)

```ts
test('callApi posts text/plain with token and action', async () => { /* assert fetch init.headers, JSON body {token, action, data} */ })
test('callApi maps errors', async () => {
  await expect(call({ ok: false, code: 'AUTH', message: 'x' })).rejects.toMatchObject({ code: 'AUTH' })
  await expect(callWithFetchRejecting()).rejects.toMatchObject({ code: 'NETWORK' })
  await expect(callReturningHtml()).rejects.toMatchObject({ code: 'SERVER' })
  await expect(callWithEmptySettings()).rejects.toMatchObject({ code: 'NOT_CONFIGURED' })
})
test('pushPending marks synced and stores the image URL', async () => { /* server returns receipt_image 'https://drive/x' → receipt+items have it, local_image null */ })
test('a failed push is retried with the same ids', async () => {
  /* 1st fetch rejects → receipt stays pending, failed: 1; 2nd call sends the same receipt.id and item ids */
})
test('an edit during push keeps the receipt pending', async () => { /* change updated_at before mocked fetch resolves */ })
test('deleted receipts are sent with deleteReceipts and removed locally', async () => {})
test('pullAll merges and reports skipped', async () => {
  /* local: A pending, B synced, C synced; server: A', B', D (+ skipped: 3)
     → A unchanged, B replaced by B', C removed, D added, amount_iqd recomputed, settings.skippedRows === 3 */
})
test('syncNow runs one at a time', async () => { /* two concurrent calls → push request sent once */ })
```

- [ ] **Step 2: Run them and confirm they fail.** Run `npx vitest run tests/api tests/sync`. Expected: FAIL.
- [ ] **Step 3: Implement `settings.ts`, `client.ts` and `sync.ts`** to match the interfaces above.
- [ ] **Step 4: Run them and confirm they pass.** Run `npx vitest run tests/api tests/sync`. Expected: PASS.
- [ ] **Step 5: Commit.** `git add -A; git commit -m "feat: API client and offline-first sync"`

---

### Task 7: Capture pipeline (images, voice, queue)

**Files:**
- Create: `src/capture/image.ts`, `src/capture/audio.ts`, `src/capture/queue.ts`
- Test: `tests/capture/image.test.ts`, `tests/capture/audio.test.ts`, `tests/capture/queue.test.ts`

**Interfaces:**
- Consumes:
  - `callApi` and `ApiError` from Task 6
  - `db.captures`, `knownItemNames` and `knownStores` from Task 3
  - `loadSettings` from Task 6
- Produces:

```ts
targetSize(width: number, height: number): { width: number; height: number }
compressImage(file: Blob): Promise<Blob>                 // JPEG 0.8 via createImageBitmap + canvas at targetSize
encodeWav(samples: Float32Array, sampleRate: number): ArrayBuffer   // mono 16-bit PCM
recordVoice(): Promise<{ stop(): Promise<Blob>; cancel(): void }>   // call from the tap handler; auto-stops at 60 s; Blob is audio/wav
blobToBase64(blob: Blob): Promise<string>
enqueueCapture(kind: Capture['kind'], blob: Blob): Promise<Capture>  // compresses images, checks PDF size, stores, then calls processQueue() if online
processQueue(): Promise<void>      // queued → parsing → ready | failed; NETWORK puts it back to queued
retryCapture(id: string): Promise<void>; discardCapture(id: string): Promise<void>
```

**Failure messages** (stored in `capture.error`):
- `RATE_LIMIT`: `AI limit reached. Try again in a minute.`
- `AI_FAILED`: `Couldn't read this. Retry or enter it manually.`
- `AUTH` or `NOT_CONFIGURED`: `Check Settings: Apps Script URL and token.`
- `SERVER`: the error's message.

**Other rules:**
- The context sent with each capture is `{ today: local YYYY-MM-DD, default_currency, known_items, known_stores }`.
- A PDF over 10 MB is rejected with `Error('PDF is larger than 10 MB')`.

**`recordVoice`:**
- Gets the microphone with `getUserMedia({ audio: true })` and records with `MediaRecorder`, which gives audio/mp4 on iOS.
- When stopped, it converts the recording: `AudioContext.decodeAudioData` → `OfflineAudioContext(1, ceil(duration × 16000), 16000)` → `encodeWav`.
- Finally it stops all tracks.

- [ ] **Step 1: Write the failing tests**

```ts
test('targetSize', () => {
  expect(targetSize(4032, 3024)).toEqual({ width: 1280, height: 960 })
  expect(targetSize(1170, 5200)).toEqual({ width: 1170, height: 5200 })
  expect(targetSize(800, 600)).toEqual({ width: 800, height: 600 })
  const tall = targetSize(1170, 20000)
  expect(tall.width).toBe(967); expect(tall.width * tall.height).toBeLessThanOrEqual(16_000_000)
})
test('encodeWav writes a valid header and samples', () => {
  const v = new DataView(encodeWav(new Float32Array([0, 1, -1]), 16000))
  expect(v.byteLength).toBe(50)
  expect(String.fromCharCode(...new Uint8Array(v.buffer, 0, 4))).toBe('RIFF')
  expect(String.fromCharCode(...new Uint8Array(v.buffer, 8, 4))).toBe('WAVE')
  expect(v.getUint16(22, true)).toBe(1); expect(v.getUint32(24, true)).toBe(16000); expect(v.getUint16(34, true)).toBe(16)
  expect([v.getInt16(44, true), v.getInt16(46, true), v.getInt16(48, true)]).toEqual([0, 32767, -32768])
})
test('processQueue stores the draft when parse succeeds', async () => {
  /* mock callApi → { draft } → capture.status 'ready'; callApi called with ('parse', {kind, mime, base64, context:{today, known_items}}, {timeoutMs: 90000}) */
})
test('processQueue keeps a failed capture', async () => {
  /* callApi throws ApiError('RATE_LIMIT') → status 'failed', error 'AI limit reached. Try again in a minute.', blob still stored */
  /* callApi throws ApiError('NETWORK') → status 'queued' */
})
test('enqueueCapture rejects PDFs over 10 MB', async () => {
  await expect(enqueueCapture('file', new Blob([new Uint8Array(10 * 1024 * 1024 + 1)], { type: 'application/pdf' })))
    .rejects.toThrow('PDF is larger than 10 MB')
})
```

How `targetSize` works: multiply before dividing so the width cap gives exact integers.

```ts
let W = w, H = h
if (W > 1280) { H = Math.floor(H * 1280 / W); W = 1280 }
if (W * H > 16_000_000) { const s = Math.sqrt(16_000_000 / (W * H)); W = Math.floor(W * s); H = Math.floor(H * s) }
```

- [ ] **Step 2: Run them and confirm they fail.** Run `npx vitest run tests/capture`. Expected: FAIL.
- [ ] **Step 3: Implement the three modules.** `compressImage` and `recordVoice` need a real browser, so they're checked on the iPhone in Task 12.
- [ ] **Step 4: Run them and confirm they pass.** Run `npx vitest run tests/capture`. Expected: PASS.
- [ ] **Step 5: Commit.** `git add -A; git commit -m "feat: capture queue, image compression, WAV voice"`

---

### Task 8: Add and Review screens

**Files:**
- Modify: `src/screens/AddScreen.tsx`
- Create: `src/screens/ReviewScreen.tsx`, `src/screens/components/ItemRow.tsx`
- Test: `tests/screens/add.test.tsx`, `tests/screens/review.test.tsx`

**Interfaces:**
- Consumes:
  - from Task 7: `enqueueCapture`, `processQueue`, `retryCapture`, `discardCapture`, `recordVoice`
  - from Task 2: `completeDraft`, `draftWarnings`, `draftErrors`, `parseAmount`, `formatAmount`
  - from Task 3: `saveReceipt`, `getReceipt`, `knownItemNames`
  - from Task 6: `pushPending`, `loadSettings`
- Produces the routes `/review?capture=<id>`, `/review?receipt=<id>` and `/review` (manual entry).

**Add screen:**
- **Heading:** "Add spending"
- **Four buttons:**
  - **Scan receipt:** `<input type="file" accept="image/*" capture="environment">`
  - **Upload:** `accept="image/*,application/pdf"`
  - **Voice:** tap to start and tap to stop, with a running timer
  - **Type it:** opens `/review`
- **Lists:**
  - "Ready to review" for captures that are `ready`.
  - "Waiting" for `queued` and `parsing` captures.
  - "Failed" captures show their error with Retry, Enter manually and Discard buttons.
- **Status:** an "Offline" badge when `!navigator.onLine`, and the number of entries waiting to sync.

**Review screen:**
- **Header fields:** store (with autocomplete), date, currency, payment method.
- **Item rows:**
  - Fields: name (with a `<datalist>` from `knownItemNames`), quantity, unit, unit price, line total, category.
  - Amount fields use `inputmode="decimal"` and run `parseAmount` when the field loses focus.
- **Other parts:**
  - Add row and remove row buttons.
  - A totals line like `Items 3,500 IQD · Receipt 4,000 IQD`, with ✓ when they match.
  - Warnings, from the AI and from `draftWarnings`.
  - A capture thumbnail that opens full size when tapped.
- **Checks:** errors and warnings are worked out on `completeDraft(form)`, not on the raw form.
- **New manual rows** default to unit `pc` and category `Other`.
- **Buttons:**
  - **Save** is disabled while `draftErrors` returns anything, and the errors are listed.
  - **Discard.**
- **What Save does:**
  1. `saveReceipt(completeDraft(...), { id?, source, fx_rate: currency === 'USD' ? usdToIqd : 1, local_image })`. `local_image` is the capture blob for photos and files, and null for voice and manual entries.
  2. Delete the capture.
  3. Start `pushPending()` without waiting for it.
  4. Go to `/add` and show the toast "Saved".

- [ ] **Step 1: Write the failing tests** (RTL, fake-indexeddb, `vi.mock` for `pushPending`)

```tsx
test('review shows a ready capture with the totals warning', async () => {
  /* seed capture ready with draft: store 'Corner Shop', items 3,500 total, receipt_total 4000 */
  expect(await screen.findByDisplayValue('Corner Shop')).toBeInTheDocument()
  expect(screen.getByText('Items add up to 3,500 IQD but the receipt says 4,000 IQD')).toBeInTheDocument()
})
test('Save writes the receipt, removes the capture and returns to Add', async () => {
  /* click Save → 1 receipt with 2 items in db, captures empty, heading 'Add spending' visible, pushPending called */
})
test('Save is disabled when an item name is empty', async () => {})
test('USD without a rate blocks saving', async () => {
  /* settings.usdToIqd null, currency USD → Save disabled, text 'Set the USD → IQD rate in Settings first' */
})
test('manual entry starts with one empty row and today', async () => {
  /* vi.setSystemTime('2026-11-30T10:00:00+03:00'); type item 'Bread', line total '3,000' → saved line_total 3000, date '2026-11-30' */
})
test('editing a receipt keeps its id', async () => {})
test('Add screen lists failed captures with Retry', async () => {})
```

- [ ] **Step 2: Run them and confirm they fail.** Run `npx vitest run tests/screens`. Expected: FAIL.
- [ ] **Step 3: Build both screens** as described above.
- [ ] **Step 4: Run them and confirm they pass.** Run `npx vitest run tests/screens`. Expected: PASS.
- [ ] **Step 5: Commit.** `git add -A; git commit -m "feat: add and review screens"`

---

### Task 9: History screen and delete

**Files:**
- Modify: `src/screens/HistoryScreen.tsx`, `src/screens/ReviewScreen.tsx`
- Test: `tests/screens/history.test.tsx`

**Interfaces:**
- Consumes: `listReceipts` and `deleteReceipt` from Task 3, `pushPending` from Task 6, `formatAmount` from Task 2

**History screen:**
- Receipts are grouped under the headings "Today", "Yesterday" and then dates like "Mon 24 Nov".
- **Each card shows:**
  - the store, or "No store"
  - the number of items
  - the total in the receipt's currency, plus the IQD amount for USD receipts
  - a dot while it's waiting to sync
- Tapping a card opens `/review?receipt=<id>`.

**Delete:**
- The Review screen gets a Delete button when it's editing a saved receipt.
- **Confirmation:** an in-app dialog asks "Delete this receipt? It will also be removed from the Sheet."
- **Confirming:**
  1. Runs `deleteReceipt`.
  2. Starts `pushPending()`.
  3. Goes to `/history`.

- [ ] **Step 1: Write the failing tests**

```tsx
test('groups by Today and Yesterday', async () => {
  /* vi.setSystemTime('2026-11-30T12:00:00+03:00'); receipts dated 2026-11-30 and 2026-11-29 → headings 'Today', 'Yesterday' */
})
test('deleting from review removes it from history', async () => {})
```

- [ ] **Step 2: Run them and confirm they fail.** Run `npx vitest run tests/screens/history.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Build the History screen and the Delete flow.**
- [ ] **Step 4: Run them and confirm they pass.** Expected: PASS.
- [ ] **Step 5: Commit.** `git add -A; git commit -m "feat: history and delete"`

---

### Task 10: Insights (monthly summary and price history)

**Files:**
- Create: `src/insights/summary.ts`, `src/insights/prices.ts`
- Modify: `src/screens/InsightsScreen.tsx`
- Test: `tests/insights/summary.test.ts`, `tests/insights/prices.test.ts`

**Interfaces:**
- Consumes: `itemsBetween` and `knownItemNames` from Task 3, `normalizeUnitPrice` and `formatAmount` from Task 2
- Produces:

```ts
monthlySummary(items: Item[], month: string /* 'YYYY-MM' */): {
  total_iqd: number
  byCategory: Array<{ category: Category; total_iqd: number }>   // only non-zero, largest first
  byDay: Array<{ date: string; total_iqd: number }>              // every day of the month, zeros included
}
priceHistory(items: Item[], name: string, today: string): {
  points: Array<{ date: string; store: string; price: number; unit: NormUnit }>   // oldest first
  unit: NormUnit | null; last: { date: string; store: string; price: number } | null
  cheapest: { store: string; price: number } | null; count: number
}
```

**How `priceHistory` works:**
- **Matching:** names match ignoring case and surrounding spaces.
- **Excluded lines:** `line_total < 0` (discounts) and `quantity <= 0`.
- **Price:** `normalizeUnitPrice(amount_iqd / quantity, unit)`.
- **Mixed units:** if purchases use different units, keep only the most common one.
- **Cheapest store:**
  - It's the lowest price within the 183 days before `today`.
  - Ties go to the most recent purchase.

**Insights screen:**
- **Month view:**
  - a month switcher like `‹ Nov 2026 ›`
  - the total
  - a Recharts donut by category and bars by day
- **Price history section:**
  - a search box with autocomplete
  - a line chart of unit prices
  - the text `Last paid 1,500 IQD/kg at Corner Shop on 24 Nov` and `Cheapest in 6 months: 1,250 IQD/kg at Mazi`

- [ ] **Step 1: Write the failing tests**

```ts
test('monthlySummary counts only the month', () => {
  /* items 2026-10-31, 2026-11-01 (Groceries 3000), 2026-11-30 (Café 2000, discount -500), 2026-12-01 */
  const s = monthlySummary(items, '2026-11')
  expect(s.total_iqd).toBe(4500); expect(s.byDay).toHaveLength(30)
  expect(s.byCategory[0]).toEqual({ category: 'Groceries', total_iqd: 3000 })
})
test('priceHistory normalizes units and finds the cheapest store', () => {
  /* 'Tomato' 1 kg 1500 at A (2026-11-24); 'tomato ' 500 g 1000 IQD at B (2026-10-01) → 2000/kg;
     1 kg 900 at C dated 2026-04-01 (older than 183 days); discount line -200 */
  const h = priceHistory(items, 'TOMATO', '2026-11-30')
  expect(h.unit).toBe('kg'); expect(h.count).toBe(3)
  expect(h.last).toEqual({ date: '2026-11-24', store: 'A', price: 1500 })
  expect(h.cheapest).toEqual({ store: 'A', price: 1500 })
})
test('priceHistory keeps the most common unit', () => { /* 2× kg, 1× pc → unit 'kg', count 2 */ })
```

- [ ] **Step 2: Run them and confirm they fail.** Run `npx vitest run tests/insights`. Expected: FAIL.
- [ ] **Step 3: Implement both functions and the screen.**
- [ ] **Step 4: Run them and confirm they pass.** Expected: PASS.
- [ ] **Step 5: Commit.** `git add -A; git commit -m "feat: monthly insights and price history"`

---

### Task 11: Budgets and alerts

**Files:**
- Create: `src/insights/budgets.ts`, `src/screens/components/BudgetBanner.tsx`
- Modify: `src/screens/BudgetsScreen.tsx`, `src/screens/AddScreen.tsx`
- Test: `tests/insights/budgets.test.ts`, `tests/screens/budgets.test.tsx`

**Interfaces:**
- Consumes:
  - from Task 3: `setBudget`, `listBudgets` and `itemsBetween`
  - from Task 6: `pushPending`
  - from Task 2: `parseAmount` and `formatAmount`
- Produces:

```ts
budgetStatus(spentIqd: number, limitIqd: number): { ratio: number; level: 'ok' | 'warn' | 'over' }
monthBudgets(items: Item[], budgets: Budget[], month: string): Array<{ category: Category; spent_iqd: number;
  limit_iqd: number; ratio: number; level: 'ok' | 'warn' | 'over' }>   // only categories with limit > 0
```

**Budgets screen:**
- **Each category row has:**
  - a limit field in IQD (`inputmode="numeric"`, read with `parseAmount`)
  - a progress bar: amber at `warn`, red at `over`
  - the text `spent / limit`
- When the field loses focus, the limit is saved with `setBudget` and `pushPending()` starts.

**Banner on the Add screen:** for each category at `warn` or `over`, show `Groceries: 85% of budget used` or `Café: over budget (112%)`.

- [ ] **Step 1: Write the failing tests**

```ts
test('budgetStatus thresholds', () => {
  expect(budgetStatus(79_999, 100_000).level).toBe('ok')
  expect(budgetStatus(80_000, 100_000).level).toBe('warn')
  expect(budgetStatus(100_000, 100_000).level).toBe('over')
})
test('monthBudgets skips categories without a limit', () => {})
test('Add screen shows the banner', async () => {
  /* Groceries limit 100000, spent 85000 this month → text 'Groceries: 85% of budget used' */
})
```

- [ ] **Step 2: Run them and confirm they fail.** Expected: FAIL.
- [ ] **Step 3: Implement the functions, the Budgets screen and the banner.**
- [ ] **Step 4: Run them and confirm they pass.** Expected: PASS.
- [ ] **Step 5: Commit.** `git add -A; git commit -m "feat: budgets and alerts"`

---

### Task 12: Settings, final wiring and the iPhone check

**Files:**
- Modify: `src/screens/SettingsScreen.tsx`, `src/App.tsx`
- Create: `README.md`
- Test: `tests/screens/settings.test.tsx`

**Interfaces:**
- Consumes:
  - from Task 6: `loadSettings`, `saveSettings`, `callApi`, `syncNow`, `pullAll` and `installSyncTriggers`
  - from Task 2: `parseAmount`

**Settings screen:** all of the items in §7.8.
- **Test connection:**
  - It calls `ping`.
  - On success it shows "Connected" and saves `sheetUrl` and `sheetId`.
- **Restore from Sheet** asks for confirmation, then runs `pullAll`.
- **Download as Excel** links to `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=xlsx`.
- **Skipped rows:** if `skippedRows > 0`, show `N rows in the Sheet couldn't be read`.

**`App.tsx`:** on mount, call `installSyncTriggers()` and `navigator.storage?.persist?.()`.

**`README.md`:** the setup steps (Before you start, plus Task 4 Step 8) and how to redeploy the Apps Script without changing the URL.

- [ ] **Step 1: Write the failing tests**

```tsx
test('Test connection saves the sheet link', async () => {
  /* mock callApi('ping') → { sheetId: 'abc', sheetUrl: 'https://docs.google.com/spreadsheets/d/abc' } → 'Connected' shown */
  expect(screen.getByRole('link', { name: 'Download as Excel' }))
    .toHaveAttribute('href', 'https://docs.google.com/spreadsheets/d/abc/export?format=xlsx')
})
test('USD rate accepts "1,310"', async () => { /* blur → loadSettings().usdToIqd === 1310 */ })
test('shows skipped rows', async () => { /* skippedRows 3 → "3 rows in the Sheet couldn't be read" */ })
```

- [ ] **Step 2: Run them and confirm they fail.** Expected: FAIL.
- [ ] **Step 3: Build the Settings screen** and wire up `App.tsx`.
- [ ] **Step 4: Run the full suite and the build.** Run `npx vitest run` and then `npm run build`. Expected: everything passes and the build succeeds.
- [ ] **Step 5: Commit and push.** `git add -A; git commit -m "feat: settings and sync wiring"; git push`. Wait for the Pages deploy to go green.
- [ ] **Step 6: iPhone acceptance check** (Alhamzah runs this. Claude Code waits for the results and fixes failures one at a time.)
  1. **Install:** open `https://itsalhamzah.github.io/spending-tracker/` in Safari, then Share → Add to Home Screen. The app opens full-screen with its icon, and every tab works.
  2. **Connect:** in Settings, paste the URL and token. Test connection shows Connected. Enter the USD→IQD rate.
  3. **Paper receipt:** scan a printed English receipt. The review shows the right items. Save it. Within about 10 s, rows appear in the Items and Receipts tabs, and the image link opens the photo in Drive.
  4. **Digital receipts:** upload a long receipt screenshot and a PDF receipt. Both are read correctly.
  5. **Arabic receipt:** item names come out in English, with the Arabic in `original_text`.
  6. **Voice:** say "Two kilos of tomatoes for three thousand and a Pepsi for five hundred at the corner shop". You get 2 items with the right quantities and units.
  7. **Offline:** turn on Airplane mode, then add a manual entry and take a receipt photo. Both are saved. Turn Airplane mode off and reopen the app. The manual entry syncs, and the photo is read and shows under "Ready to review".
  8. **Sheet edits:** change a quantity in the Sheet and reopen the app. History shows the change.
  9. **Budgets:** set a low Groceries budget. The banner appears on the Add screen.
  10. **Excel:** in Settings, Download as Excel gives you an .xlsx file.
  11. **Laptop:** open the same URL in Chrome or Edge on the laptop and enter the URL and token in Settings. History shows the same receipts.
- [ ] **Step 7: Commit any fixes** from the iPhone check. `git add -A; git commit -m "fix: issues from iPhone acceptance check"; git push`
