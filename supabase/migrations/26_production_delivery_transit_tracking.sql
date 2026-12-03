-- ============================================================
-- Migration: 26_production_delivery_transit_tracking.sql
-- Purpose:
--   1. Add 'Out_For_Delivery' stage support to job_orders
--   2. Track dispatched_at, completed_at, updated_at timestamps
--      for Shop-to-Doorstep & Claimed auto-archive lifecycles
-- ============================================================

DO $$
BEGIN
  ALTER TABLE public.job_orders
    ADD COLUMN IF NOT EXISTS dispatched_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

  ALTER TABLE public.job_orders DROP CONSTRAINT IF EXISTS job_orders_stage_status_check;
  ALTER TABLE public.job_orders ADD CONSTRAINT job_orders_stage_status_check
    CHECK (stage_status IN (
      'Queued', 'Pending', 'Pre_Press', 'Printing', 'In_Production',
      'Finishing', 'Quality_Check', 'Ready', 'Ready_For_Pickup',
      'Out_For_Delivery', 'Done', 'Completed', 'Cancelled'
    ));
END $$;

CREATE OR REPLACE FUNCTION public.touch_job_orders_timestamps()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at := NOW();
  IF NEW.stage_status IN ('Out_For_Delivery') AND OLD.stage_status IS DISTINCT FROM NEW.stage_status THEN
    NEW.dispatched_at := COALESCE(NEW.dispatched_at, NOW());
  END IF;
  IF NEW.stage_status IN ('Done', 'Completed') AND OLD.stage_status IS DISTINCT FROM NEW.stage_status THEN
    NEW.completed_at := COALESCE(NEW.completed_at, NOW());
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_touch_job_orders_timestamps ON public.job_orders;
CREATE TRIGGER trg_touch_job_orders_timestamps
BEFORE UPDATE ON public.job_orders
FOR EACH ROW EXECUTE FUNCTION public.touch_job_orders_timestamps();
