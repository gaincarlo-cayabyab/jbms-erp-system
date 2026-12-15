# JBMS Qashier Sync Bridge (Manifest V3)

Automated, **strictly read-only** synchronization pipeline between QashierHQ (`https://hq.qashier.com`) and JBMS ERP (`/api/integrations/qashier/sync`).

## Safety Guarantees
- **Read-Only Against QashierHQ:** Never mutates QashierHQ cash drawers, orders, voids, or settings. Reads only via Firestore `:runQuery`, Qashier Full Report endpoints, and paginated `GET /customers`.
- **Staging-First in Supabase:** All synced records write idempotently to `qashier_stores`, `qashier_cash_logs`, `qashier_sales`, `qashier_daily_reports`, `qashier_customers`, and `qashier_sync_runs`.
- **Auth & Rate-Limit Circuit Breaker:** Automatically pauses `chrome.alarms` and sets badge `AUTH` / `429` if QashierHQ reports an expired session (`401`/`403`) or rate limit (`429`).
- **Offline Retry Queue:** Queues failed ERP uploads (up to 50 batches) in `chrome.storage.local` and flushes cleanly once JBMS ERP reconnects.

## Setup Steps
1. Run `supabase/migrations/28_qashier_sync_staging.sql` in Supabase SQL Editor.
2. Add `SUPABASE_SERVICE_ROLE_KEY` and `JBMS_QASHIER_SYNC_SECRET` to `.env.local` (and Vercel Env Vars).
3. In Chrome (`chrome://extensions`), click **Reload (↻)** on the loaded `chrome-extension` folder.
4. Open the extension popup → expand **ERP Server Settings** → enter your JBMS ERP URL (`http://localhost:3000` or Vercel URL) and Sync Secret → **Save Settings** → **Test ERP Connection**.
5. Keep `https://hq.qashier.com` logged in, click **Sync Now (Today)** (or **7-Day Sync**), and enable **Auto-Sync Every 2 Minutes**.
