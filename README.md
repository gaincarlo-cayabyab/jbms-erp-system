# JAPA Core ERP — JBMS Enterprise Operations System

> **Multi-Branch Retail POS, 7-Stage Apparel Production, Inventory, Treasury & Operations ERP**  
> **Organization:** JAPA Global Trading (Dagupan Main Branch & Manila Operations Hub)  
> **Lead Architect & Developer:** Gain Carlo Cayabyab  
> **Live Deployment:** [https://jbms-erp-system.vercel.app](https://jbms-erp-system.vercel.app)  
> **Snapshot Baseline:** December 2, 2026 (`v1.6-pre-changes-backup` / Supabase Project `wcviadvulpkzkzqwnrdb`)

---

## Overview

**JAPA Core ERP (JBMS ERP System)** is a full-stack, multi-branch Enterprise Resource Planning and Point-of-Sale system built specifically for **JAPA Global Trading**'s apparel, printing, sublimation, heat-press, and retail supply operations across **Dagupan City** and **Manila**.

It combines an interactive kiosk-ready **Cashier POS Terminal**, a **7-Stage Custom Production Kanban**, **Multi-Store Inventory & Inter-Branch Stock Transfers (STO)**, a **Multi-Container Cash Treasury Engine**, **CRM Loyalty & Receivables**, **Financial P&L Analytics**, **Payroll/DTR**, and **Audit Trail Logging** backed by **Supabase PostgreSQL + Realtime**.

---

## Core Modules & Routes

| Module | Route | Roles Allowed | Highlights |
|---|---|---|---|
| **Executive Dashboard** | `/` (`/dashboard`) | `Admin`, `Manager` | Total Liquid Treasury deck, Dagupan Cashier Till & live sales KPIs, low-stock alerts across all 2,556 catalog items, real-time sync |
| **Cashier / POS Terminal** | `/pos` | `Manager`, `Cashier` | Auto-fullscreen & collapsed sidebar kiosk mode, barcode/SKU scan, Cash / GCash / Bank Transfer, 56px touch numpad, discounts, Walk-in / Pickup / Delivery, Payment Terms (Full, 50% Downpayment, Custom Deposit, Pay on Pickup), printable & PNG receipt with JAPA logo |
| **Module 2 · Sales & Quotations** | `/sales` | `Admin`, `Manager` | Quotations vs confirmed orders, fulfillment status, partial payments/balance due, atomic order deletion with stock & cash reversal (Manager PIN guarded) |
| **Module 3 · Cash Management** | `/cash-management` | `Admin`, `Manager` | Multi-tier containers (`cash_drawer`, `manager_safe`, `vault`, `petty_cash`, `bank_checking`, `bank_savings`, `ewallet`), Safe Drops, Paid Out/In, shift blind reconciliations, inter-account transfers, automatic balance triggers |
| **Module 4 · Financials & P&L** | `/financials` | `Admin` | Revenue vs expenses, expense ledger, branch filtering, profitability charts & advisor |
| **Module 5 · CRM / Customers** | `/customers` (`/crm`) | `Admin`, `Manager` | Auto-registration at POS, customer tiers (`New Customer`, `Repeat Buyer`, `VIP Loyal`, `Corporate`), credit limits, spend/order tracking |
| **Module 6 · Multi-Store Inventory** | `/inventory` | `Admin`, `Manager`, `Inventory`, `Staff` | Standardized 4-tab catalog (`Apparel Brands`, `Digital Consumables`, `Silkscreen Supplies`, `Sublimation`, `Media Supplies`), per-branch stock (`quantity_on_hand`, reserved, in-transit, quarantine), safe delete preserving sales history |
| **Module 7 · Stock Transfers (STO)** | `/transfers` | `Admin`, `Manager`, `Inventory` | Inter-branch stock transfer workflow (`draft` -> `requested` -> `dispatched` -> `received` / `variance_flagged`) between Dagupan & Manila |
| **Module 8 · Production Queue** | `/production` | `Admin`, `Manager`, `Inventory`, `Staff` | 7-stage Kanban pipeline (`Queued` -> `Pre_Press` -> `Printing` -> `Finishing` -> `Quality_Check` -> `Ready` -> `Done`), Rush/High/Normal/Low priority tracking, printable Job Ticket routing slips |
| **Module 9 · Attendance & Payroll** | `/payroll` | `Admin` | Staff attendance logs, daily rate, overtime computation, deductions, net payout tracking |
| **Module 10 · Audit & Compliance** | `/audit` | `Admin` | Immutable change & authorization ledger (`audit_logs`) with branch, actor, role, and JSON state diffs |
| **Module 11 · Help & Knowledge Base** | `/help` | All Roles | Built-in operational guides & ERP documentation |
| **Authentication & 3D Studio** | `/login` | Public | Dual-panel login with Three.js 3D JAPA Print Studio animation, role/branch selector, shift cashier picker, and bcrypt-verified 4-digit PIN pad (`verify_user_pin` RPC) |

---

## Multi-Branch & Role-Based Access Control (RBAC)

Branch nodes configured in `public.branches`:
- `dagupan_main` — **JAPA Dagupan (Main Branch)** (AB Fernandez Ave, Dagupan City)
- `manila_branch` — **JAPA Manila Operations Hub** (Morayta St, Sampaloc, Manila)

Route access is enforced at the edge in [`proxy.ts`](proxy.ts) using signed/encoded `japa_session` cookies (from PIN login) or Supabase Auth sessions:
- **`Admin`**: All ERP & financial/payroll/audit routes (`/`, `/sales`, `/cash-management`, `/financials`, `/customers`, `/inventory`, `/transfers`, `/production`, `/payroll`, `/audit`, `/help`)
- **`Manager`**: Operations & branch management + POS (`/`, `/pos`, `/sales`, `/cash-management`, `/customers`, `/inventory`, `/transfers`, `/production`, `/help`)
- **`Cashier`**: `/pos`, `/help`
- **`Inventory`**: `/inventory`, `/transfers`, `/production`, `/help`
- **`Staff` (Production)**: `/production`, `/inventory`, `/help`

---

## Tech Stack

- **Framework:** Next.js `16.4.5` (App Router, Turbopack, `cacheComponents`, `partialPrefetching`)
- **UI / Styling:** React `19.3.0`, TypeScript `5`, Tailwind CSS `4`, `lucide-react`, `sonner`, Web Audio API tactile sound feedback ([`lib/sound-effects.ts`](lib/sound-effects.ts))
- **3D Visuals:** Embedded Three.js print & apparel studio ([`public/print-animation/`](public/print-animation/))
- **Database & Realtime:** Supabase PostgreSQL + PostgREST + pgcrypto + Supabase Realtime (`@supabase/supabase-js` `^2.118.0`, `@supabase/ssr` `^0.12.7`)
- **Hosting:** Vercel (`https://jbms-erp-system.vercel.app`)

---

## Database & Backup Contents

This repository snapshot includes a complete code, configuration, CSV record, schema, migration, and live Supabase data backup prior to upcoming system changes:

- [`supabase/migrations/`](supabase/migrations/) — All 22 ordered SQL migrations (`01_initial_schema.sql` through `22_production_queue_enhancements.sql`)
- [`supabase/schemas/`](supabase/schemas/) — Declarative schema export (`app_users`, RPC functions `verify_user_pin`, `get_users_by_role`, `create_app_user`, table DDLs)
- [`supabase/full_database_backup.sql`](supabase/full_database_backup.sql) — Complete self-contained restore script: extensions + core auth schema/RPCs + all 22 migrations + live production data snapshot
- [`supabase/data_backup.sql`](supabase/data_backup.sql) — Live table `INSERT` dump in foreign-key dependency order (`branches`, `products_and_inventory` [2,556 rows], `inventory_stock` [5,112 rows], `cash_accounts` [13 rows], `cash_categories` [23 rows], `audit_logs` [3 rows], `app_users` [13 verified profiles], plus operational tables)
- [`supabase/live_snapshot.json`](supabase/live_snapshot.json) — Machine-readable JSON snapshot of live REST tables, row counts, and active RPC user roster
- [`scripts/export-supabase-backup.mjs`](scripts/export-supabase-backup.mjs) — Reusable Node script to pull a fresh live Supabase REST snapshot (`node scripts/export-supabase-backup.mjs`)
- [`Inventory Records JAPA GLOBAL DAGUPAN.csv`](Inventory%20Records%20JAPA%20GLOBAL%20DAGUPAN.csv) — Historical Dagupan catalog/inventory CSV import
- [`Cash Records (JAPA GLOBAL DAGUPAN) data's.csv`](Cash%20Records%20%28JAPA%20GLOBAL%20DAGUPAN%29%20data%27s.csv) — Dagupan cash ledger CSV export (`2026-11-01` ~ `2026-11-30`)
- [`markdown_files/`](markdown_files/) & [`text_docs/`](text_docs/) — Architecture specs, multi-branch plans, UI/UX specs, and scope documentation

> **Note on `app_users` & `profiles`:** Both tables have Row Level Security (RLS) enabled in Supabase so credential hashes (`pin_hash`) are never readable via the public `anon` API key. `scripts/export-supabase-backup.mjs` verifies the live active user roster via `get_users_by_role` RPC and restores the verified bcrypt-hashed staff baseline (`supabase/migrations/08_seed_enterprise_users.sql`).

---

## Local Setup & Recovery

### 1. Install Dependencies & Configure Environment
```bash
git clone https://github.com/gaincarlo-cayabyab/jbms-erp-system.git
cd jbms-erp-system
npm install
cp .env.local.example .env.local
```

Edit `.env.local` with your Supabase project URL and anon/publishable key:
```env
NEXT_PUBLIC_SUPABASE_URL=https://your-project-ref.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-supabase-anon-key
```

### 2. Run Locally / Build
```bash
npm run dev
# Production check:
npx tsc --noEmit
npm run build
```

### 3. Restore Database Into a Fresh Supabase Project
Run [`supabase/full_database_backup.sql`](supabase/full_database_backup.sql) inside the **Supabase SQL Editor** (or via `psql "$DATABASE_URL" -f supabase/full_database_backup.sql`) to recreate all extensions, tables, RLS policies, RPCs, balance triggers, Realtime publications, and live records.

### 4. Refresh Live Database Snapshot
```bash
node scripts/export-supabase-backup.mjs
```

---

## Backup Repositories & Branches

- **Primary Repository:** `https://github.com/gaincarlo-cayabyab/jbms-erp-system`
- **Dedicated Private Backup Mirror:** `https://github.com/gaincarlo-cayabyab/jbms-erp-system-v1-backup` (Private)
- **Frozen Pre-Changes Branch & Tag:** `backup/v1-pre-changes-2026-12-02` & `v1.6-pre-changes-backup`
