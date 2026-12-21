# QashierHQ → JBMS ERP Auto-Sync & Accurate Cash Drawer Guide (Philippines)

Standard Qashier PH plans do not include the **Enterprise POS Open API**, and QashierHQ's displayed **Amount in Cash Drawer** drifts because of ghost floats inside `previousCashAmount` (e.g., Dec 14 closed at ₱847.48, yet Dec 15 started at ₱2,999.9978 before `BEGINNING BALANCE +847.73`).

JBMS ERP solves this permanently with **three layers working together** — zero Chrome extension required:

1. **Live Till Balance Pill inside `/pos`** — Shows the real JBMS `POS Cash Drawer 01` balance (`Till: ₱X,XXX.XX`) updated via Supabase Realtime. Always trust this number over QashierHQ.
2. **Upgraded Dual CSV + XLSX + Cloud Staging Importer (`Cash & Bank → Import POS Data`)** — Takes 15 seconds for any date range:
   - Slot 1: `Cash Records (.csv)` (single-day or multi-day)
   - Slot 2: `Transaction Details (.xlsx)` (unlocks GCash, BDO, Cheque, split payments, line items, and customer CRM rollups)
   - Or click **From Cloud Staging (`qashier_*`)** to review and promote records already pulled by the headless worker.
   - Auto-cancels same-day `REVERSE` pairs, skips duplicates already in Supabase, and only inserts `cash_reconciliations` Z-Reads for closed days (days with an `ENDING BALANCE`).
3. **Zero-Extension Headless Auto-Sync Worker (`scripts/qashier-auto-sync.mjs`)** — Pure Node.js (`>= 18`, no browser, no Playwright, strictly read-only against QashierHQ).

---

## 3-Step Setup for Headless Auto-Sync

### Step 1: Copy `QASHIER_REFRESH_TOKEN` and `QASHIER_FIREBASE_API_KEY` (One-Time)
No password is stored and no Chrome extension is needed.

1. Open `https://hq.qashier.com` in Chrome while signed in.
2. Press `F12` → **Application** tab → **IndexedDB** → `firebaseLocalStorageDb` → `firebaseLocalStorage`.
3. Click the entry for your session and copy these two values:
   - `apiKey` → save as `QASHIER_FIREBASE_API_KEY`
   - `stsTokenManager.refreshToken` → save as `QASHIER_REFRESH_TOKEN`
4. Add them to your local `.env.local` (never commit `.env.local`):
   ```env
   QASHIER_FIREBASE_API_KEY=your_api_key_here
   QASHIER_REFRESH_TOKEN=your_refresh_token_here
   QASHIER_CLIENT_ID=SA0UpMfUUMYBereWjWtf
   ```

> [!NOTE]
> The worker exchanges the refresh token once per run via Google's standard `securetoken.googleapis.com/v1/token` endpoint, reads `CashTransaction` and `Transaction` from Firestore, and **halts safely without retrying** on HTTP `401`, `403`, or `429`.

### Step 2: Dry-Run Test Locally
```powershell
# Test promoting already-staged rows (no Qashier credentials needed):
node scripts/qashier-auto-sync.mjs --staging-only-promote --dry-run

# Test pulling the last 3 days from QashierHQ (zero database writes):
node scripts/qashier-auto-sync.mjs --days=3 --dry-run
```

### Step 3: Choose Automatic Scheduling (PC or Cloud)

#### Option A — Office Windows PC (Recommended during store hours)
```powershell
# Pull into qashier_* staging every 20 minutes:
.\scripts\setup-qashier-sync-schedule.ps1 -IntervalMinutes 20

# Or auto-promote exact-variance (₱0.00) shifts too:
.\scripts\setup-qashier-sync-schedule.ps1 -IntervalMinutes 20 -Promote

# Remove schedule anytime:
.\scripts\setup-qashier-sync-schedule.ps1 -Remove
```

#### Option B — GitHub Actions (Runs even if the PC is off)
1. In GitHub → **Settings → Secrets and variables → Actions**, add:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `QASHIER_FIREBASE_API_KEY`
   - `QASHIER_REFRESH_TOKEN`
2. Run **Actions → QashierHQ Headless Auto-Sync → Run workflow** to verify with `dry_run: true`.
3. Once verified, uncomment the `schedule:` block inside `.github/workflows/qashier-auto-sync.yml` to run every 30 minutes from `08:00` to `21:30 PHT`.

---

## Safety Rules Built Into Both Importer & Worker
- **Zero Writes to QashierHQ or BIR POS terminals** — strictly read-only `:runQuery` & report fetches.
- **Ignores `previousCashAmount` completely** — calculates Expected Close as `Opening + Cash Sales + Ops In - Ops Out`.
- **No Unreviewed Discrepancies in Auto-Promote** — if a closed shift has a variance ≠ `₱0.00`, `--promote` refuses to insert a `cash_reconciliations` row and prints a warning so you review it inside **Cash & Bank → Import POS Data** first.
- **Nightly Verification** — turn on QashierHQ's built-in **Daily Email Report** purely as a quick manager summary to compare against JBMS ERP totals at closing.
