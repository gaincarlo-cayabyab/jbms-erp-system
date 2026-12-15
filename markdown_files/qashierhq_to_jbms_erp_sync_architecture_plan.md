# Architecture & Implementation Plan: QashierHQ → JBMS ERP (JAPA Global Trading)

> **Target Agent / Builder:** Antigravity  
> **Target System:** JBMS ERP/POS (Next.js + Supabase)  
> **Source System:** QashierHQ (`https://hq.qashier.com`) — Dagupan Main Branch & Manila Branch  
> **Primary Objective:** Establish an automated, near-real-time (1–2 minute interval) read-only data pipeline from QashierHQ into JBMS ERP covering **Cash Management (`Cash In`, `Cash Out`, `Tally`)**, **Sales & Payment Breakdowns**, and **Customers**.

---

## 1. Strict Safety & Operational Guardrails

Before writing any code or running network tests, adhere strictly to these non-negotiable rules:

1. **Zero-Mutation Guarantee on QashierHQ (Strict Read-Only):**
   - The Chrome Extension and any helper scripts **MUST ONLY** execute HTTP `GET` requests (or passively intercept existing `fetch`/`XMLHttpRequest` responses triggered by QashierHQ's own UI).
   - **NEVER** send `POST`, `PUT`, `PATCH`, or `DELETE` requests to `hq.qashier.com` or any Qashier backend domain.
   - **NEVER** automate UI button clicks that trigger cash drawer actions, voids, refunds, or store setting updates.
   - Your physical BIR-registered POS terminals and QashierHQ cloud records must remain 100% untouched.

2. **Database Isolation in JBMS ERP (Staging-First Architecture):**
   - Even though overwriting JBMS ERP tables during development is acceptable to the owner, **all incoming Qashier data must first land in dedicated staging tables** (`qashier_cash_logs`, `qashier_sales`, `qashier_customers`, `qashier_sync_runs`).
   - Do not directly mutate existing manual JBMS accounting/inventory tables until the staging tables pass reconciliation checks against QashierHQ's UI totals.
   - All Supabase writes must use **idempotent `UPSERT` operations** with deterministic unique keys so overlapping polling windows never create duplicate cashflow or sales entries.

3. **Rate-Limiting & Anti-Lockout Discipline:**
   - Auto-polling interval **must not be faster than 60 seconds** (recommended default: **120 seconds / 2 minutes**).
   - If QashierHQ returns HTTP `401`, `403`, or `429` (session expired, Terminal PIN required, or rate-limited), the extension must **immediately halt auto-polling**, display a clear `"Session Expired — Please Log In"` badge, and wait for manual user intervention. Never implement aggressive retry loops against QashierHQ.

---

## 2. System Architecture Overview

```text
┌─────────────────────────────────────────────────────────────────────────┐
│  QashierHQ Web App (https://hq.qashier.com)                             │
│  - Authenticated User Session (Cookies / Bearer Token / Terminal PIN)   │
│  - Endpoints: Cash Management, Full Report / Orders, Customers          │
└───────────────────────────────┬─────────────────────────────────────────┘
                                │
                                │  1. Passive Network Interception (Phase 1)
                                │  2. Authenticated Read-Only GET Polling (Phase 3)
                                ▼
┌─────────────────────────────────────────────────────────────────────────┐
│  Custom Chrome Extension (Manifest V3 — "JBMS Qashier Sync")            │
│  - Content Script / Page-Context Hook: Captures API URLs, Headers & JSON│
│  - Popup UI: "Sync Now" button, "Auto-Sync (2m)" toggle, Branch Mapper  │
│  - Background Service Worker (chrome.alarms): Periodic GET + Forwarding │
└───────────────────────────────┬─────────────────────────────────────────┘
                                │
                                │  HTTPS POST (JSON Payload + x-jbms-sync-key)
                                ▼
┌─────────────────────────────────────────────────────────────────────────┐
│  JBMS ERP Next.js Backend (/api/integrations/qashier/sync)              │
│  - Validates API Secret & Payload Schema (Zod)                          │
│  - Normalizes Dagupan & Manila Branch Identifiers                       │
│  - Computes Deterministic Hashes for Idempotency                        │
│  - Performs Batch Upserts via Supabase Service Role Client              │
└───────────────────────────────┬─────────────────────────────────────────┘
                                │
                                ▼
┌─────────────────────────────────────────────────────────────────────────┐
│  Supabase PostgreSQL (JBMS ERP Database)                                │
│  - qashier_cash_logs   (Cash In, Cash Out, Tally System vs. Manual)     │
│  - qashier_sales       (Receipts, Line Items, Payment Methods, Voids)   │
│  - qashier_customers   (Profiles, Phone/Email, Loyalty/Visit Metrics)   │
│  - qashier_sync_runs   (Audit trail of every sync batch & status)       │
└─────────────────────────────────────────────────────────────────────────┘
```

---

## 3. Phased Execution Plan for Antigravity

### Phase 1: API Endpoint & Payload Discovery (Zero Supabase Writes)
Because `hq.qashier.com` is a Single-Page Application (SPA), all tables shown on screen are hydrated via internal JSON APIs. Before writing backend parsers, capture the exact request signatures:

1. Build a minimal **Manifest V3 Chrome Extension** (`qashier-inspector`) with a `MAIN` world content script that wraps `window.fetch` and `XMLHttpRequest.prototype.open/send` exclusively on `https://hq.qashier.com/*`.
2. When the user navigates through:
   - `https://hq.qashier.com/cash-management` (switching between **Dagupan** and **Manila**, and switching date ranges)
   - `Money & Finance > Full Report` / `Transactions`
   - `Customers`
3. The script logs the exact **Request URL**, **Query Parameters** (e.g., `storeId`, `startDate`, `endDate`, `page`), **Required Auth Headers** (e.g., `Authorization`, `x-access-token`, or cookie-based session), and **Response JSON Schema**.
4. Include a **"Download Captured Schemas (.json)"** button in the extension popup so the owner can inspect or feed the exact JSON structures back into Antigravity for 100% accurate field mapping.

---

### Phase 2: Supabase Staging Schema & Idempotency Design

Create a dedicated SQL migration in JBMS ERP (`supabase/migrations/20261214_qashier_sync_tables.sql`). Ensure every table supports multi-branch filtering (`DAGUPAN` vs. `MANILA`) and prevents duplicate rows on repeated syncs.

```sql
-- 1. Branch Mapping Reference
create table if not exists public.qashier_stores (
  qashier_store_id text primary key,
  jbms_branch_code text not null check (jbms_branch_code in ('DAGUPAN', 'MANILA')),
  store_name text not null,
  updated_at timestamptz not null default now()
);

-- 2. Cash Management Logs (Cash In, Cash Out, End-of-Day Tally)
create table if not exists public.qashier_cash_logs (
  id uuid primary key default gen_random_uuid(),
  deterministic_hash text unique not null, -- SHA-256(store_id || action_type || occurred_at || amount || staff_name)
  qashier_record_id text,                  -- Native ID if exposed by Qashier API
  jbms_branch_code text not null,
  action_type text not null,               -- 'CASH_IN', 'CASH_OUT', 'TALLY', 'CASH_SALE'
  amount numeric(12, 2) not null default 0,
  system_expected_amount numeric(12, 2),   -- Populated for TALLY events
  manual_counted_amount numeric(12, 2),    -- Populated for TALLY events
  variance_amount numeric(12, 2),          -- manual - system
  notes text,
  staff_name text,
  occurred_at timestamptz not null,
  raw_payload jsonb not null,
  synced_at timestamptz not null default now()
);

create index idx_qashier_cash_branch_date on public.qashier_cash_logs (jbms_branch_code, occurred_at desc);

-- 3. Sales & Transactions
create table if not exists public.qashier_sales (
  receipt_no text not null,
  jbms_branch_code text not null,
  qashier_order_id text,
  gross_amount numeric(12, 2) not null default 0,
  discount_amount numeric(12, 2) not null default 0,
  tax_amount numeric(12, 2) not null default 0,
  net_amount numeric(12, 2) not null default 0,
  payment_method text,                     -- 'CASH', 'QR_PH', 'CARD', 'GCASH', etc.
  status text not null default 'COMPLETED',-- 'COMPLETED', 'VOIDED', 'REFUNDED'
  customer_qashier_id text,
  cashier_name text,
  items jsonb not null default '[]'::jsonb,
  transacted_at timestamptz not null,
  raw_payload jsonb not null,
  synced_at timestamptz not null default now(),
  primary key (jbms_branch_code, receipt_no)
);

create index idx_qashier_sales_date on public.qashier_sales (jbms_branch_code, transacted_at desc);

-- 4. Customers
create table if not exists public.qashier_customers (
  qashier_customer_id text primary key,
  full_name text,
  phone text,
  email text,
  loyalty_points numeric(12, 2) default 0,
  total_spent numeric(12, 2) default 0,
  visit_count integer default 0,
  home_branch_code text,
  last_visit_at timestamptz,
  raw_payload jsonb not null,
  synced_at timestamptz not null default now()
);

-- 5. Sync Audit Log
create table if not exists public.qashier_sync_runs (
  id uuid primary key default gen_random_uuid(),
  dataset_type text not null,              -- 'CASH_MANAGEMENT', 'SALES', 'CUSTOMERS'
  jbms_branch_code text,
  records_received integer not null default 0,
  records_upserted integer not null default 0,
  status text not null,                    -- 'SUCCESS', 'PARTIAL', 'ERROR'
  error_message text,
  created_at timestamptz not null default now()
);
```

---

### Phase 3: Next.js Ingestion Endpoint (`/api/integrations/qashier/sync`)

Build a secure App Router API endpoint in JBMS ERP (`src/app/api/integrations/qashier/sync/route.ts`):

- **Authentication:** Validate a custom header `x-jbms-sync-secret` against `process.env.JBMS_QASHIER_SYNC_SECRET`.
- **CORS Configuration:** Explicitly allow `chrome-extension://<EXTENSION_ID>` and `https://hq.qashier.com` for `POST` and `OPTIONS` preflight requests.
- **Validation & Normalization:**
  - Validate incoming payloads using `zod`.
  - Map Qashier's `storeId` to `'DAGUPAN'` or `'MANILA'` via `qashier_stores`.
  - For `CASH_MANAGEMENT` entries lacking a native primary key, generate a server-side SHA-256 `deterministic_hash` from `${storeId}|${actionType}|${occurredAtISO}|${amount}|${staffName}` so duplicate syncs safely update in place.
  - Execute Supabase `.upsert(rows, { onConflict: ... })` using the server-side `SUPABASE_SERVICE_ROLE_KEY`.
  - Write a summary entry into `qashier_sync_runs` and return `{ ok: true, upserted: rows.length }`.

---

### Phase 4: Production Chrome Extension (`jbms-qashier-bridge`)

Structure the Chrome Extension cleanly inside a `/chrome-extension` folder in the JBMS ERP repository so it is version-controlled alongside the web app:

```text
/chrome-extension
├── manifest.json          # Manifest V3 (permissions: storage, alarms; host_permissions: hq.qashier.com + JBMS domain)
├── interceptor.js         # Runs in world: "MAIN" on hq.qashier.com to capture auth tokens & endpoint templates
├── content.js             # Isolated bridge passing captured session metadata to chrome.storage.local
├── background.js          # Service worker managing chrome.alarms (2-min interval) & read-only GET polling
├── popup.html             # Clean light-themed UI matching JBMS ERP aesthetic
└── popup.js               # Controls: "Sync Now", "Auto-Sync (Every 2m)" toggle, Branch status, Last Sync timestamp
```

#### Key Extension Behaviors:
1. **Passive + Active Hybrid Mode:**
   - **Passive:** Whenever a staff member or owner manually views `hq.qashier.com/cash-management`, `Transactions`, or `Customers`, the extension immediately forwards the freshly loaded JSON to JBMS ERP in the background.
   - **Active Auto-Poll (`chrome.alarms` every 2 minutes):** While the QashierHQ tab remains open, `background.js` executes read-only `GET` requests for **today's date range** across both Dagupan and Manila `storeId`s using the captured session headers/cookies and forwards new records to `/api/integrations/qashier/sync`.
2. **Resilient Error Handling:**
   - On HTTP `401`/`403` from QashierHQ: Pause `chrome.alarms`, set badge text to `AUTH`, and notify the user to refresh/re-login to QashierHQ (and re-enter the Terminal PIN if prompted).
   - On network failure to JBMS ERP: Queue failed payloads in `chrome.storage.local` (capped at 50 batches) and flush automatically on the next successful connection.

---

## 4. JBMS ERP Dashboard Integration (Frontend Views)

Once data flows reliably into the `qashier_*` staging tables, build a dedicated **"POS Live Feed (Qashier)"** module inside JBMS ERP (matching JBMS ERP's clean light-themed UI):

1. **Branch Filter Bar:** Toggle between `All Branches`, `Dagupan (Main)`, and `Manila`, plus a date range picker (defaulting to `Today`).
2. **Live Cashflow & Drawer Reconciliation Card:**
   - Displays `Opening Float (Cash In)`, `Cash Sales`, `Payouts / Expenses (Cash Out)`, `Expected Drawer Cash`, and `Actual Tally Counted` (highlighting any `variance_amount !== 0`).
3. **Sales & Payment Mix Breakdown:**
   - Real-time gross vs. net sales, voided receipt alerts, and totals grouped by payment method (Cash, QR Ph, Cards, E-Wallets).
4. **Customer Directory Sync View:**
   - Searchable customer list with visit count, total spend, and home branch tag, ready to link with JBMS ERP customer accounts.
5. **Sync Health Indicator:**
   - Top-right status pill showing the latest timestamp from `qashier_sync_runs` (e.g., `Synced 45s ago • Dagupan & Manila Active`).

---

## 5. Step-by-Step Build Checklist for Antigravity

- [ ] **Step 1:** Scaffold `/chrome-extension` (Phase 1 Inspector build) to capture the exact `GET` endpoints, headers, and JSON shapes from `hq.qashier.com/cash-management`, `Transactions`, and `Customers`.
- [ ] **Step 2:** Inspect the captured JSON samples with the owner and confirm the `storeId` values for **Dagupan** and **Manila**.
- [ ] **Step 3:** Generate and apply the Supabase migration (`qashier_stores`, `qashier_cash_logs`, `qashier_sales`, `qashier_customers`, `qashier_sync_runs`).
- [ ] **Step 4:** Implement `/api/integrations/qashier/sync` in Next.js with Zod validation, SHA-256 deterministic hashing, and idempotent Supabase upserts.
- [ ] **Step 5:** Upgrade `/chrome-extension` to Phase 4 (adding `Sync Now`, 2-minute `chrome.alarms` auto-polling, `401/403` auto-pause safety, and retry queue).
- [ ] **Step 6:** Build the light-themed **POS Live Feed (Qashier)** UI inside JBMS ERP and verify that totals match QashierHQ 1:1 across both branches.