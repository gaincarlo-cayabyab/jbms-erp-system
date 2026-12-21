-- =============================================================================
-- Migration 29 (PLAN ONLY — DO NOT APPLY UNTIL PIN AUTH MIGRATES TO JWT/BFF)
-- Purpose: Remove anonymous public SELECT/WRITE exposure on ERP business tables.
--
-- Prerequisites before applying:
--   1. Add JBMS_SESSION_SECRET (>= 32 random bytes) to Vercel Production env vars.
--   2. Move browser Supabase queries for PIN users behind Server Components /
--      authenticated Route Handlers OR mint short-lived Supabase custom JWTs
--      inside POST /api/auth/session so auth.role() = 'authenticated'.
--
-- Reference SQL (review & run only after prerequisites above pass):
-- =============================================================================

-- Example: revoke anon access to PII & financial ledger tables
-- REVOKE SELECT, INSERT, UPDATE, DELETE ON TABLE
--   public.customers,
--   public.cash_accounts,
--   public.cash_transactions,
--   public.cash_reconciliations,
--   public.sales_orders,
--   public.sales_order_items,
--   public.audit_logs,
--   public.purchase_orders,
--   public.job_orders
--   FROM anon;

-- Ensure app_users remains inaccessible to anon (already 0 rows exposed)
ALTER TABLE public.app_users ENABLE ROW LEVEL SECURITY;
