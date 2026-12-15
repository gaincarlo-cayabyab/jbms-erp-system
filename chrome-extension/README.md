# JBMS Qashier Inspector (Phase 1 — Read-Only)

This Chrome Extension (Manifest V3) passively inspects the API requests made while you browse `https://hq.qashier.com`.

## Safety Guarantees
- **100% Passive Read-Only:** It never sends any network requests to QashierHQ (`GET`, `POST`, `PUT`, `DELETE`, or UI clicks).
- **Zero Disruption:** Calls `response.clone()` when reading JSON responses so QashierHQ works normally.
- **Secret Scrubbing:** Auth tokens, cookies, passwords, and API keys are automatically redacted (`[REDACTED]`) before saving or exporting JSON.

## How to Load in Chrome (1 Minute)
1. Open Chrome and go to `chrome://extensions`.
2. Toggle **Developer mode** ON (top right corner).
3. Click **Load unpacked**.
4. Select this folder: `jbms-erp-system/chrome-extension`.
5. Log in to **https://hq.qashier.com** normally and navigate through:
   - **Cash Management** (switch between **Dagupan** and **Manila**, and change date filters)
   - **Money & Finance → Full Report / Transactions**
   - **Customers**
6. Click the **JBMS Qashier Inspector** icon in Chrome's toolbar, verify endpoints were captured, and click **Download Captured Schemas (.json)**.
7. Share the exported `.json` file back in chat so Phase 2 (Supabase staging SQL) and Phase 3 (Next.js sync endpoint) map 1:1 to your live QashierHQ API!
