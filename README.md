# JAPA Core ERP — JBMS Enterprise Operations System

> **Multi-Branch Retail POS, 7-Stage Apparel Production, Inventory, Treasury & Operations ERP**  
> **Organization:** JAPA Global Trading (Dagupan Main Branch & Manila Operations Hub)  
> **Lead Architect & Developer:** Gain Carlo Cayabyab  
> **Live Deployment:** [https://jbms-erp-system.vercel.app](https://jbms-erp-system.vercel.app)  
> **Snapshot Baseline:** December 2, 2026 (`v2.0-multiprint-cashflow` / Supabase Project `wcviadvulpkzkzqwnrdb`)

---

## Overview

**JAPA Core ERP (JBMS ERP System)** is a full-stack, multi-branch Enterprise Resource Planning and Point-of-Sale system built specifically for **JAPA Global Trading**'s apparel, printing, sublimation, heat-press, and retail supply operations across **Dagupan City** and **Manila**.

It combines an interactive kiosk-ready **POS Counter**, a **Print Jobs Board**, **Products & Branch Stock Transfers**, a **Cash & Bank Drawer Engine**, **7,015+ Imported Customers & Loyalty Directory**, **Business Reports & AI Health**, and **Activity History Logging** backed by **Supabase PostgreSQL + Realtime**. Every ERP data table enforces **10 rows max per page** for fast scanning, organized into **3 intuitive MultiPrint sidebar groups** (*Front Desk*, *Print Shop & Stock*, *Money & Reports*).

---

## Core Workspace Sections & Routes

| Area | Route | Roles Allowed | Highlights |
|---|---|---|---|
| **Home Overview** | `/` (`/dashboard`) | `Admin`, `Manager` | 4-Step MultiPrint workflow bar, Dagupan-first default focus, Total Liquid Treasury deck, Dagupan Cashier Till & Monthly Cashflow Pulse (4 Accounting Buckets + Interactive Recharts Graphs), low-stock alerts across 2,556 catalog items |
| **POS Counter** | `/pos` | `Manager`, `Cashier` | Auto-fullscreen kiosk mode, barcode/SKU scan, Cash / GCash / Bank Transfer, 56px touch numpad, discounts, Walk-in / Pickup / Delivery with 6 Dispatch Vehicles & shipping fee totaling, Paid Out / In presets, Save as Quotation |
| **Orders & Quotes** | `/sales` | `Admin`, `Manager` | Zero-retype persistent `sales_order_items` (**401 Nov 2026 orders / 773 itemized lines** across Cash, GCash, BDO & Cheque), estimated cost & margin preview, 1-click Quote -> Confirmed Order -> Print Job Ticket, AR "Collect Balance" settlements, 6 Dispatch Vehicles, **10 rows/page** |
| **Cash & Bank** | `/cash-management` | `Admin`, `Manager` | Multi-tier containers, Safe Drops, Dagupan Paid Out/In presets (Sewers, Courier, Staff Cash Advance, BDO Deposit, Owner Draw), PHP bill/coin denomination counter + auto shift tally, MultiPrint/POS CSV Importer, Analytics & Monthly Z-Read Reports, **10 rows/page** |
| **Income & Expenses** | `/financials` | `Admin` | Sales income, store expenses, and 10-chart Recharts Cashflow Suite, printable Monthly Statement & Z-Read CSV exports, zero double-counting, **10 rows/page** |
| **Business Reports** | `/reports` | `Admin`, `Manager` | **AI Business Teller & Store Health Doctor** (0–100 Grade, 6-Pillar Radar, "For every ₱100 earned" bar, Risks & Next Moves), **Daily / Weekly / Monthly / Yearly** Reports, **Compare Mode** (vs Previous Period, Last Year, Dagupan vs Manila, Custom Period B), **12 Visual Graphs** (Waterfall, Cumulative Race, Rush-Hour Heatmap, AR Aging, Shift Variance, Top Items), Side-by-Side Scorecard, Inventory Valuation, CSV & Print PDF, **10 rows/page** |
| **Customers & Rewards** | `/customers` (`/crm`) | `Admin`, `Manager` | **7,015 real customers** imported from `Customer Management.xlsx` (3,397 Dagupan Main + 3,618 Manila Hub), server-side **10-row pagination**, `get_customer_summary` RPC, loyalty points, instant POS search & balances |
| **Products & Stock** | `/inventory` | `Admin`, `Manager`, `Inventory`, `Staff` | Standardized 2,556-SKU catalog (`Apparel Brands`, `Digital Consumables`, `Silkscreen Supplies`, `Sublimation`, `Media Supplies`), per-branch stock, weighted average PO stock-in, **10 rows/page** |
| **Branch Stock Transfers** | `/transfers` | `Admin`, `Manager`, `Inventory` | Inter-branch stock transfer workflow between Dagupan & Manila with 6 Dispatch Vehicles, courier & waybill tracking, **10 rows/page** |
| **Suppliers & Transfers** | `/purchasing` | `Admin`, `Manager`, `Inventory` | Supplier Purchase Orders (`receive_purchase_order`), Subcontractor / Dagupan Sewer piece-rate payouts (`Somera`, `Daisy`, `Ate Liza`, `Lyn Vidal`, `Claire`), Open AP tracker, embedded Branch Transfers tab, **10 rows/page** |
| **Print Jobs** | `/production` | `Admin`, `Manager`, `Inventory`, `Staff` | Kanban & paginated list (**10 rows/page**), Material & Sewer Job Costing, 6-Vehicle dispatch tag on routing tickets, two-way `Ready`/`Done` sync back to Orders |
| **Activity History** | `/audit` | `Admin` | Immutable change & authorization ledger (`audit_logs`) with branch, actor, role, JSON diffs, and **10-row pagination** |
| **Help Guide** | `/help` | All Roles | Step-by-step plain-English training guides ("What It's For", "How to Use Step 1–4", Real Examples & Tips) covering POS Counter, 7,015 Customers, 4 Accounting Buckets, 12 Business Report Graphs & Z-Read workflows |
| **Authentication & 3D Studio** | `/login` | Public | Dual-panel login with Three.js 3D JAPA Print Studio animation, role/branch selector, shift cashier picker, and bcrypt-verified 4-digit PIN pad (`verify_user_pin` RPC) |

---

## Multi-Branch & Role-Based Access Control (RBAC)

Branch nodes configured in `public.branches`:
- `dagupan_main` — **JAPA Dagupan (Main Branch)** (AB Fernandez Ave, Dagupan City)
- `manila_branch` — **JAPA Manila Operations Hub** (Morayta St, Sampaloc, Manila)

Route access is enforced at the edge in [`proxy.ts`](proxy.ts) using signed/encoded `japa_session` cookies (from PIN login) or Supabase Auth sessions:
- **`Admin`**: All Front Desk, Print Shop & Stock, Money & Reports, and Activity History routes (`/`, `/sales`, `/cash-management`, `/financials`, `/reports`, `/customers`, `/inventory`, `/transfers`, `/purchasing`, `/production`, `/audit`, `/help`)
- **`Manager`**: Operations & branch management + POS (`/`, `/pos`, `/sales`, `/cash-management`, `/reports`, `/customers`, `/inventory`, `/transfers`, `/purchasing`, `/production`, `/help`)
- **`Cashier`**: `/pos`, `/help`
- **`Inventory`**: `/inventory`, `/transfers`, `/purchasing`, `/production`, `/help`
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

- [`supabase/migrations/`](supabase/migrations/) — All 25 ordered SQL migrations (`01_initial_schema.sql` through `25_customers_excel_branches_points_and_summary.sql`)
- [`supabase/schemas/`](supabase/schemas/) — Declarative schema export (`app_users`, RPC functions `verify_user_pin`, `get_users_by_role`, `create_app_user`, `get_customer_summary`, table DDLs)
- [`supabase/full_database_backup.sql`](supabase/full_database_backup.sql) — Complete self-contained restore script: extensions + core auth schema/RPCs + all 25 migrations + live production data snapshot (including **7,015 imported customers**, November 2026 Dagupan imported sales & cash ledger + seeded suppliers/sewers)
- [`supabase/data_backup.sql`](supabase/data_backup.sql) — Live table `INSERT` dump in foreign-key dependency order (`branches`, `customers` [7,015 rows], `products_and_inventory` [2,556 rows], `inventory_stock` [5,112 rows], `cash_accounts` [13 rows], `cash_categories` [23 rows], `audit_logs`, `app_users` [13 verified profiles], plus operational tables)
- [`Customer Management.xlsx`](Customer%20Management.xlsx) — MultiPrint Dagupan & Manila customer export imported via `scripts/import-customers-excel.mjs`
- [`Transaction Details (JAPA GLOBAL DAGUPAN).xlsx`](Transaction%20Details%20%28JAPA%20GLOBAL%20DAGUPAN%29.xlsx) — Complete Nov 1–30, 2026 Dagupan POS receipts (`401` orders / `773` itemized lines across Cash, GCash, BDO & Cheque) imported via `scripts/import-nov2026-transactions-excel.mjs`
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
- **MultiPrint & Cashflow Release Tag:** `v2.0-multiprint-cashflow`
