-- ============================================================
-- Migration: 28_qashier_sync_staging.sql
-- Purpose:
--   Staging-first isolated tables for automated read-only sync
--   from QashierHQ (Dagupan Main & Manila Hub) into JBMS ERP.
--   Zero mutations to existing manual ERP ledger tables.
-- ============================================================

-- 1. Branch Mapping Reference (Canonical JBMS branch_id FK)
CREATE TABLE IF NOT EXISTS public.qashier_stores (
  qashier_store_id TEXT PRIMARY KEY,
  qashier_client_id TEXT NOT NULL DEFAULT 'SA0UpMfUUMYBereWjWtf',
  branch_id VARCHAR(32) NOT NULL REFERENCES public.branches(id) ON UPDATE CASCADE,
  store_name TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_qashier_stores_branch_id
  ON public.qashier_stores (branch_id);

-- Seed verified stores discovered from QashierHQ (Client SA0UpMfUUMYBereWjWtf)
INSERT INTO public.qashier_stores (qashier_store_id, qashier_client_id, branch_id, store_name, is_active)
VALUES
  ('Rpx3vSc4eveZLOmEH6je', 'SA0UpMfUUMYBereWjWtf', 'dagupan_main', 'JAPA GLOBAL DAGUPAN', TRUE),
  ('v6ChceZvUgXbQ6xQqJxZ', 'SA0UpMfUUMYBereWjWtf', 'manila_branch', 'JAPA GLOBAL MANILA', TRUE)
ON CONFLICT (qashier_store_id) DO UPDATE SET
  qashier_client_id = EXCLUDED.qashier_client_id,
  branch_id = EXCLUDED.branch_id,
  store_name = EXCLUDED.store_name,
  is_active = EXCLUDED.is_active,
  updated_at = NOW();

-- 2. Cash Management Staging Logs (Cash In, Cash Out, Balance Tallies)
CREATE TABLE IF NOT EXISTS public.qashier_cash_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  deterministic_hash TEXT UNIQUE NOT NULL,
  qashier_record_id TEXT,
  branch_id VARCHAR(32) NOT NULL REFERENCES public.branches(id) ON UPDATE CASCADE,
  qashier_store_id TEXT,
  action_type TEXT NOT NULL,
  summary_label TEXT,
  amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  system_expected_amount NUMERIC(12, 2),
  manual_counted_amount NUMERIC(12, 2),
  variance_amount NUMERIC(12, 2),
  notes TEXT,
  staff_name TEXT,
  still_valid BOOLEAN NOT NULL DEFAULT TRUE,
  occurred_at TIMESTAMPTZ NOT NULL,
  raw_payload JSONB NOT NULL,
  synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_qashier_cash_branch_date
  ON public.qashier_cash_logs (branch_id, occurred_at DESC);

CREATE INDEX IF NOT EXISTS idx_qashier_cash_record_id
  ON public.qashier_cash_logs (qashier_store_id, qashier_record_id)
  WHERE qashier_record_id IS NOT NULL;

-- 3. Sales & Receipts Staging Table
CREATE TABLE IF NOT EXISTS public.qashier_sales (
  receipt_no TEXT NOT NULL,
  branch_id VARCHAR(32) NOT NULL REFERENCES public.branches(id) ON UPDATE CASCADE,
  qashier_store_id TEXT,
  qashier_order_id TEXT,
  gross_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  discount_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  tax_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  net_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  payment_method TEXT,
  payment_splits JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'COMPLETED',
  customer_qashier_id TEXT,
  customer_name TEXT,
  cashier_name TEXT,
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  still_valid BOOLEAN NOT NULL DEFAULT TRUE,
  transacted_at TIMESTAMPTZ NOT NULL,
  raw_payload JSONB NOT NULL,
  synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (branch_id, receipt_no)
);

CREATE INDEX IF NOT EXISTS idx_qashier_sales_date
  ON public.qashier_sales (branch_id, transacted_at DESC);

CREATE INDEX IF NOT EXISTS idx_qashier_sales_order_id
  ON public.qashier_sales (branch_id, qashier_order_id)
  WHERE qashier_order_id IS NOT NULL;

-- 4. Daily Official Full-Report Snapshots (from api1.qashier.com sales-info & sales-chart)
CREATE TABLE IF NOT EXISTS public.qashier_daily_reports (
  branch_id VARCHAR(32) NOT NULL REFERENCES public.branches(id) ON UPDATE CASCADE,
  report_date DATE NOT NULL,
  qashier_store_id TEXT,
  gross_sales NUMERIC(12, 2) NOT NULL DEFAULT 0,
  net_sales NUMERIC(12, 2) NOT NULL DEFAULT 0,
  gross_profit NUMERIC(12, 2) NOT NULL DEFAULT 0,
  total_discount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  total_voided_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  voided_transactions INTEGER NOT NULL DEFAULT 0,
  transaction_count INTEGER NOT NULL DEFAULT 0,
  member_sales NUMERIC(12, 2) NOT NULL DEFAULT 0,
  non_member_sales NUMERIC(12, 2) NOT NULL DEFAULT 0,
  latest_transaction_at TIMESTAMPTZ,
  hourly_series JSONB NOT NULL DEFAULT '[]'::jsonb,
  raw_payload JSONB NOT NULL,
  synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (branch_id, report_date)
);

CREATE INDEX IF NOT EXISTS idx_qashier_daily_reports_date
  ON public.qashier_daily_reports (report_date DESC, branch_id);

-- 5. Qashier Loyalty & Customer Directory Staging
CREATE TABLE IF NOT EXISTS public.qashier_customers (
  qashier_customer_id TEXT PRIMARY KEY,
  full_name TEXT,
  phone TEXT,
  email TEXT,
  loyalty_points NUMERIC(12, 2) NOT NULL DEFAULT 0,
  credit_balance NUMERIC(12, 2) NOT NULL DEFAULT 0,
  total_spent NUMERIC(12, 2) NOT NULL DEFAULT 0,
  visit_count INTEGER NOT NULL DEFAULT 0,
  home_branch_id VARCHAR(32) REFERENCES public.branches(id) ON UPDATE CASCADE,
  home_store_id TEXT,
  home_store_name TEXT,
  knowing_source TEXT,
  still_valid BOOLEAN NOT NULL DEFAULT TRUE,
  joined_at TIMESTAMPTZ,
  last_visit_at TIMESTAMPTZ,
  raw_payload JSONB NOT NULL,
  synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_qashier_customers_branch
  ON public.qashier_customers (home_branch_id, last_visit_at DESC);

-- 6. Sync Audit Trail
CREATE TABLE IF NOT EXISTS public.qashier_sync_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  dataset_type TEXT NOT NULL,
  branch_id VARCHAR(32) REFERENCES public.branches(id) ON UPDATE CASCADE,
  qashier_store_id TEXT,
  source_mode TEXT NOT NULL DEFAULT 'ACTIVE_POLL',
  records_received INTEGER NOT NULL DEFAULT 0,
  records_upserted INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL,
  error_message TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_qashier_sync_runs_created
  ON public.qashier_sync_runs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_qashier_sync_runs_branch_id
  ON public.qashier_sync_runs (branch_id);

-- 7. Row Level Security: Read-only in ERP UI via anon/authenticated, server-only writes via service_role
ALTER TABLE public.qashier_stores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.qashier_cash_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.qashier_sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.qashier_daily_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.qashier_customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.qashier_sync_runs ENABLE ROW LEVEL SECURITY;

GRANT SELECT ON TABLE
  public.qashier_stores,
  public.qashier_cash_logs,
  public.qashier_sales,
  public.qashier_daily_reports,
  public.qashier_customers,
  public.qashier_sync_runs
  TO anon, authenticated;

GRANT ALL ON TABLE
  public.qashier_stores,
  public.qashier_cash_logs,
  public.qashier_sales,
  public.qashier_daily_reports,
  public.qashier_customers,
  public.qashier_sync_runs
  TO service_role, postgres;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'qashier_stores' AND policyname = 'qashier_stores: read all') THEN
    CREATE POLICY "qashier_stores: read all" ON public.qashier_stores FOR SELECT TO anon, authenticated USING (TRUE);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'qashier_cash_logs' AND policyname = 'qashier_cash_logs: read all') THEN
    CREATE POLICY "qashier_cash_logs: read all" ON public.qashier_cash_logs FOR SELECT TO anon, authenticated USING (TRUE);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'qashier_sales' AND policyname = 'qashier_sales: read all') THEN
    CREATE POLICY "qashier_sales: read all" ON public.qashier_sales FOR SELECT TO anon, authenticated USING (TRUE);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'qashier_daily_reports' AND policyname = 'qashier_daily_reports: read all') THEN
    CREATE POLICY "qashier_daily_reports: read all" ON public.qashier_daily_reports FOR SELECT TO anon, authenticated USING (TRUE);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'qashier_customers' AND policyname = 'qashier_customers: read all') THEN
    CREATE POLICY "qashier_customers: read all" ON public.qashier_customers FOR SELECT TO anon, authenticated USING (TRUE);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'qashier_sync_runs' AND policyname = 'qashier_sync_runs: read all') THEN
    CREATE POLICY "qashier_sync_runs: read all" ON public.qashier_sync_runs FOR SELECT TO anon, authenticated USING (TRUE);
  END IF;
END $$;
