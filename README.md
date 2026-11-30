# Spending Tracker

A personal spending tracker for an iPhone home screen. Photograph a receipt, pick a screenshot or PDF, speak, or type. Gemini reads photos and speech into item lines, you check them and tap Save. Each item becomes one row in your own Google Sheet. The app works offline and syncs when it can.

- **App:** <https://itsalhamzah.github.io/spending-tracker/> (open in Safari, then Share → Add to Home Screen)
- **Design and build plan:** [`docs/spending-tracker-plan.md`](docs/spending-tracker-plan.md)

## How it fits together

| Part | Where | What it does |
|---|---|---|
| Web app (React, Vite, Tailwind) | GitHub Pages | The UI. Keeps a working copy in the phone's IndexedDB. |
| Apps Script web app (`apps-script/`) | Your Google account | Writes to the "Spending Tracker" Sheet and the receipts folder in Drive, and asks Gemini to read captures. |
| Gemini API | Google AI Studio key | Turns receipt images, PDFs and voice notes into draft item lines. |

**Secrets never go in this repo.** The Gemini key and the app token live only in the Apps Script project's Script Properties and in the app's Settings on each device.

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

5. Open the project with `clasp open-script`. In the editor, choose **`setup`** in the function list and click **Run**. Approve the permissions: **Advanced → Go to Spending Tracker API (unsafe)**. This warning is normal for your own scripts. `setup`:
   - creates the "Spending Tracker" Sheet (tabs Receipts, Items, Budgets) and the "Spending Tracker Receipts" Drive folder
   - creates `APP_TOKEN` and prints it in the execution log. Keep it private.
   - is safe to run again: it never makes a second Sheet. If you delete `APP_TOKEN` first, it creates a new token.
6. In **Project Settings → Script Properties**, add:
   - `GEMINI_API_KEY`: your key from Google AI Studio
   - `GEMINI_MODEL`: a current Flash model, for example `gemini-3.6-flash`
7. Deploy it as a web app (it runs as you, and anyone with the URL can call it, but only with the token):

   ```powershell
   clasp create-deployment --description "Spending Tracker API"
   ```

   The URL is `https://script.google.com/macros/s/<deployment id>/exec`. Opening it in a browser shows "Spending Tracker API is running."
8. In the app, open **Settings**, paste the URL and the token, tap **Test connection**, and enter the USD → IQD rate.

## Changing the Apps Script later

Push, then update the **same** deployment so the URL stays the same:

```powershell
cd apps-script
clasp push --force
clasp list-deployments
clasp update-deployment <deployment id> --description "Spending Tracker API"
```

Use the deployment ID that has the description "Spending Tracker API", not the `@HEAD` one. If a change makes the script use a new Google service, run any function once in the editor to approve the new permission.

- **Switching to a paid Gemini key** means changing `GEMINI_API_KEY` in Script Properties. Nothing else changes.
- **Changing the model** means changing `GEMINI_MODEL`.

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
- Every push to `main` runs the tests, builds, and deploys to GitHub Pages (`.github/workflows/deploy.yml`).
- App icons are generated from `scripts/make-icons.mjs` with `npm run icons`.
