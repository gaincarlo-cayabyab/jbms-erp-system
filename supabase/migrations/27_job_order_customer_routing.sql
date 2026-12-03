-- ============================================================
-- Migration: 27_job_order_customer_routing.sql
-- Purpose:
--   1. Add direct customer_id reference on job_orders for
--      standalone print jobs created without a Sales Order
--   2. Add optional required_stages JSONB column for explicit
--      per-workstation/per-job workflow routing persistence
-- ============================================================

DO $$
BEGIN
  ALTER TABLE public.job_orders
    ADD COLUMN IF NOT EXISTS customer_id UUID REFERENCES public.customers(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS required_stages JSONB;

  CREATE INDEX IF NOT EXISTS idx_job_orders_customer_id
    ON public.job_orders(customer_id);
END $$;
