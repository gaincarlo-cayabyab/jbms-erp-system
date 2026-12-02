-- ============================================================
-- Migration: 24_suppliers_purchasing_and_subcontractors.sql
-- Purpose:
--   1. MultiPrint-inspired Suppliers & Subcontractors directory (Dagupan sewers & material vendors)
--   2. Purchase Orders (POs) & PO Line Items (Draft -> Ordered -> Partial_Arrived -> Arrived)
--   3. receive_purchase_order RPC: atomically increments inventory_stock + products_and_inventory,
--      recalculates weighted avg cost_price, and records cash/bank disbursement
--   4. Enables RLS + Supabase Realtime for seamless multi-device purchasing updates
-- ============================================================

-- 1. SUPPLIERS & SUBCONTRACTORS TABLE
CREATE TABLE IF NOT EXISTS public.suppliers (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name            TEXT NOT NULL,
  contact_person  TEXT,
  phone           TEXT,
  email           TEXT,
  address         TEXT,
  supplier_type   TEXT NOT NULL DEFAULT 'material_supplier'
                    CHECK (supplier_type IN ('material_supplier', 'subcontractor', 'courier', 'both')),
  category        TEXT,
  payment_terms   TEXT DEFAULT 'COD / Cash',
  branch_id       VARCHAR(32) REFERENCES public.branches(id) DEFAULT 'dagupan_main',
  balance_payable NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  notes           TEXT,
  is_active       BOOLEAN NOT NULL DEFAULT TRUE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. PURCHASE ORDERS TABLE
CREATE TABLE IF NOT EXISTS public.purchase_orders (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  po_number        TEXT NOT NULL UNIQUE,
  supplier_id      UUID REFERENCES public.suppliers(id) ON DELETE SET NULL,
  supplier_name    TEXT NOT NULL,
  branch_id        VARCHAR(32) NOT NULL REFERENCES public.branches(id) DEFAULT 'dagupan_main',
  job_order_id     UUID REFERENCES public.job_orders(id) ON DELETE SET NULL,
  po_type          TEXT NOT NULL DEFAULT 'inventory_restock'
                     CHECK (po_type IN ('inventory_restock', 'subcontractor_job', 'supplies_expense')),
  status           TEXT NOT NULL DEFAULT 'Draft'
                     CHECK (status IN ('Draft', 'Ordered', 'Partial_Arrived', 'Arrived', 'Cancelled')),
  payment_status   TEXT NOT NULL DEFAULT 'Unpaid'
                     CHECK (payment_status IN ('Unpaid', 'Partial', 'Paid')),
  subtotal         NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  shipping_fee     NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  total_amount     NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  amount_paid      NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  dispatch_vehicle TEXT,
  courier_name     TEXT,
  expected_date    DATE,
  received_at      TIMESTAMPTZ,
  notes            TEXT,
  created_by_name  TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. PURCHASE ORDER LINE ITEMS TABLE
CREATE TABLE IF NOT EXISTS public.purchase_order_items (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_order_id UUID NOT NULL REFERENCES public.purchase_orders(id) ON DELETE CASCADE,
  product_id        UUID REFERENCES public.products_and_inventory(id) ON DELETE SET NULL,
  sku               TEXT,
  item_name         TEXT NOT NULL,
  quantity_ordered  INT NOT NULL CHECK (quantity_ordered > 0),
  quantity_received INT NOT NULL DEFAULT 0 CHECK (quantity_received >= 0),
  unit_cost         NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  subtotal          NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_suppliers_type ON public.suppliers(supplier_type);
CREATE INDEX IF NOT EXISTS idx_po_branch ON public.purchase_orders(branch_id);
CREATE INDEX IF NOT EXISTS idx_po_status ON public.purchase_orders(status);
CREATE INDEX IF NOT EXISTS idx_po_items_po ON public.purchase_order_items(purchase_order_id);

-- 4. ROW LEVEL SECURITY & GRANTS
ALTER TABLE public.suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_order_items ENABLE ROW LEVEL SECURITY;

GRANT ALL ON TABLE public.suppliers TO anon, authenticated, service_role, postgres;
GRANT ALL ON TABLE public.purchase_orders TO anon, authenticated, service_role, postgres;
GRANT ALL ON TABLE public.purchase_order_items TO anon, authenticated, service_role, postgres;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'suppliers' AND policyname = 'suppliers: allow all') THEN
    CREATE POLICY "suppliers: allow all" ON public.suppliers FOR ALL TO anon, authenticated USING (TRUE) WITH CHECK (TRUE);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'purchase_orders' AND policyname = 'purchase_orders: allow all') THEN
    CREATE POLICY "purchase_orders: allow all" ON public.purchase_orders FOR ALL TO anon, authenticated USING (TRUE) WITH CHECK (TRUE);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'purchase_order_items' AND policyname = 'purchase_order_items: allow all') THEN
    CREATE POLICY "purchase_order_items: allow all" ON public.purchase_order_items FOR ALL TO anon, authenticated USING (TRUE) WITH CHECK (TRUE);
  END IF;
END $$;

-- 5. ENABLE SUPABASE REALTIME
DO $$
BEGIN
  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.suppliers;
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.purchase_orders;
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.purchase_order_items;
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
END $$;

-- 6. ATOMIC RECEIVE PURCHASE ORDER & RECORD PAYMENT RPC
CREATE OR REPLACE FUNCTION public.receive_purchase_order(
  p_po_id           UUID,
  p_pay_now         NUMERIC DEFAULT 0,
  p_payment_method  TEXT DEFAULT 'cash',
  p_cash_account_id UUID DEFAULT NULL,
  p_staff_name      TEXT DEFAULT 'Inventory / Manager'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_po              RECORD;
  v_item            RECORD;
  v_prod            RECORD;
  v_clean_branch    TEXT;
  v_new_stock       INT;
  v_avg_cost        NUMERIC;
  v_new_paid        NUMERIC;
  v_new_pay_status  TEXT;
  v_cash_account_id UUID := p_cash_account_id;
  v_category_id     UUID;
  v_tx_pm           TEXT;
  v_tx_no           TEXT;
  v_cat_name        TEXT;
BEGIN
  SELECT * INTO v_po FROM public.purchase_orders WHERE id = p_po_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Purchase order not found.');
  END IF;

  v_clean_branch := CASE
    WHEN lower(COALESCE(v_po.branch_id, 'dagupan_main')) LIKE '%manila%' THEN 'manila_branch'
    ELSE 'dagupan_main'
  END;

  -- Increment stock & recalculate weighted average cost_price for linked products
  IF v_po.status <> 'Arrived' THEN
    FOR v_item IN SELECT * FROM public.purchase_order_items WHERE purchase_order_id = p_po_id LOOP
      UPDATE public.purchase_order_items
      SET quantity_received = v_item.quantity_ordered
      WHERE id = v_item.id;

      IF v_item.product_id IS NOT NULL THEN
        SELECT * INTO v_prod FROM public.products_and_inventory WHERE id = v_item.product_id;
        IF FOUND THEN
          v_new_stock := GREATEST(0, COALESCE(v_prod.stock_quantity, 0)) + v_item.quantity_ordered;
          IF v_new_stock > 0 AND v_item.unit_cost > 0 THEN
            v_avg_cost := ROUND(
              ((GREATEST(0, COALESCE(v_prod.stock_quantity, 0)) * COALESCE(v_prod.cost_price, 0)) +
               (v_item.quantity_ordered * v_item.unit_cost)) / v_new_stock,
              2
            );
          ELSE
            v_avg_cost := COALESCE(NULLIF(v_item.unit_cost, 0), v_prod.cost_price, 0);
          END IF;

          UPDATE public.products_and_inventory
          SET stock_quantity = v_new_stock,
              cost_price = v_avg_cost
          WHERE id = v_item.product_id;

          INSERT INTO public.inventory_stock (branch_id, product_id, quantity_on_hand, reorder_level, last_updated)
          VALUES (v_clean_branch, v_item.product_id, v_item.quantity_ordered, COALESCE(v_prod.reorder_level, 10), NOW())
          ON CONFLICT (branch_id, product_id) DO UPDATE SET
            quantity_on_hand = public.inventory_stock.quantity_on_hand + EXCLUDED.quantity_on_hand,
            last_updated = NOW();
        END IF;
      END IF;
    END LOOP;
  END IF;

  v_new_paid := COALESCE(v_po.amount_paid, 0) + GREATEST(0, COALESCE(p_pay_now, 0));
  v_new_pay_status := CASE
    WHEN v_new_paid >= COALESCE(v_po.total_amount, 0) - 0.01 AND COALESCE(v_po.total_amount, 0) > 0 THEN 'Paid'
    WHEN v_new_paid > 0 THEN 'Partial'
    ELSE v_po.payment_status
  END;

  UPDATE public.purchase_orders
  SET
    status = 'Arrived',
    received_at = COALESCE(received_at, NOW()),
    amount_paid = v_new_paid,
    payment_status = v_new_pay_status
  WHERE id = p_po_id;

  -- Record payment outflow in Cash Management if paying now
  IF COALESCE(p_pay_now, 0) > 0 THEN
    IF lower(p_payment_method) = 'gcash' THEN
      v_tx_pm := 'ewallet';
      IF v_cash_account_id IS NULL THEN
        SELECT id INTO v_cash_account_id FROM public.cash_accounts
        WHERE branch_id = v_clean_branch AND account_type = 'ewallet' AND is_archived = FALSE LIMIT 1;
      END IF;
    ELSIF lower(p_payment_method) IN ('bank_transfer', 'bank') THEN
      v_tx_pm := 'bank_transfer';
      IF v_cash_account_id IS NULL THEN
        SELECT id INTO v_cash_account_id FROM public.cash_accounts
        WHERE branch_id = v_clean_branch AND account_type IN ('bank_checking', 'bank_savings') AND is_archived = FALSE LIMIT 1;
      END IF;
    ELSE
      v_tx_pm := 'cash';
      IF v_cash_account_id IS NULL THEN
        SELECT id INTO v_cash_account_id FROM public.cash_accounts
        WHERE branch_id = v_clean_branch AND account_type = 'cash_drawer' AND is_archived = FALSE LIMIT 1;
      END IF;
    END IF;

    v_cat_name := CASE
      WHEN v_po.po_type = 'subcontractor_job' THEN 'Subcontractor / Sewer Payout'
      ELSE 'Vendor/Supplier Settlement'
    END;

    SELECT id INTO v_category_id FROM public.cash_categories WHERE category_name = v_cat_name LIMIT 1;
    IF v_category_id IS NULL THEN
      SELECT id INTO v_category_id FROM public.cash_categories WHERE flow_type = 'outflow' LIMIT 1;
    END IF;

    v_tx_no := 'CDV-' || to_char(NOW(), 'YYYYMMDD') || '-' || floor(random() * 9000 + 1000)::TEXT;

    IF v_cash_account_id IS NOT NULL AND v_category_id IS NOT NULL THEN
      INSERT INTO public.cash_transactions (
        transaction_no, branch_id, cash_account_id, category_id,
        flow_type, accounting_bucket, dispatch_vehicle, staff_name,
        amount, payment_method, reference_no, source_module,
        status, payee_or_payer, notes
      ) VALUES (
        v_tx_no,
        v_clean_branch,
        v_cash_account_id,
        v_category_id,
        'outflow',
        'operating_outflow',
        v_po.dispatch_vehicle,
        p_staff_name,
        p_pay_now,
        v_tx_pm,
        v_po.po_number,
        'procurement',
        'completed',
        v_po.supplier_name,
        'PO Arrival / Settlement for ' || v_po.po_number || ' (' || v_po.supplier_name || ')'
      );
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'po_number', v_po.po_number,
    'payment_status', v_new_pay_status,
    'amount_paid', v_new_paid
  );
EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object('success', false, 'error', SQLERRM);
END;
$$;

GRANT EXECUTE ON FUNCTION public.receive_purchase_order TO anon, authenticated;

-- 7. SEED REAL DAGUPAN SUPPLIERS & SEWER SUBCONTRACTORS (IDEMPOTENT)
INSERT INTO public.suppliers (name, contact_person, supplier_type, category, payment_terms, branch_id, notes)
SELECT * FROM (VALUES
  ('Sewer Somera', 'Somera', 'subcontractor', 'Sewing & Assembly', 'COD / Piece-Rate', 'dagupan_main', 'Apparel assembly & bulk jersey stitching'),
  ('Sewer Daisy', 'Daisy', 'subcontractor', 'Jackets & Sewing', 'COD / Piece-Rate', 'dagupan_main', 'Custom jackets (IPSJ) & sewing'),
  ('Sewer Ate Liza Cariño', 'Liza Cariño', 'subcontractor', 'Sewing & Finishing', 'COD / Piece-Rate', 'dagupan_main', 'Garment sewing & trimming'),
  ('Sewer Lyn Vidal', 'Lyn Vidal', 'subcontractor', 'Sewing & Assembly', 'COD / Piece-Rate', 'dagupan_main', 'Piece-rate stitching'),
  ('Sewer Claire', 'Claire', 'subcontractor', 'Sewing & Assembly', 'COD / Piece-Rate', 'dagupan_main', 'Uniform & shorts assembly'),
  ('Quaff / Digital Consumables PH', 'Sales Desk', 'material_supplier', 'Sublimation, Mugs & Inks', 'Bank / COD', 'dagupan_main', 'Transfer paper, inks, sublimation mugs'),
  ('JAPA Manila Supply Hub', 'Manila Dispatch', 'both', 'Polydex Fabrics & KYO Vinyl', 'Inter-Branch / PO', 'manila_branch', 'Primary bulk fabric & vinyl replenishment source')
) AS s(name, contact_person, supplier_type, category, payment_terms, branch_id, notes)
WHERE NOT EXISTS (
  SELECT 1 FROM public.suppliers existing WHERE lower(existing.name) = lower(s.name)
);
