-- ============================================================
-- Migration: 23_cashflow_accounting_shipping_settlements.sql
-- Purpose:
--   1. Add 4-bucket accounting classification across cash_categories & cash_transactions
--      ('operating_inflow' | 'operating_outflow' | 'treasury_transfer' | 'owner_draw')
--   2. Add linkage columns (sales_order_id, job_order_id, dispatch_vehicle, staff_name)
--   3. Seed Dagupan & MultiPrint real-world categories (BDO Deposit, Sewer/Subcontractor,
--      Staff CA, Incentives, Owner Draws, Till Variance)
--   4. Upgrade sales_orders, job_orders, stock_transfers for vehicle dispatch modes & costing
--   5. Fix complete_pos_checkout (preserve quotation stock, route bank_transfer, save shipping_fee & vehicle)
--   6. Add record_ar_settlement & convert_quotation_to_order RPCs
-- ============================================================

-- 1. Add accounting_bucket to cash_categories
ALTER TABLE public.cash_categories
  ADD COLUMN IF NOT EXISTS accounting_bucket TEXT;

ALTER TABLE public.cash_categories
  DROP CONSTRAINT IF EXISTS cash_categories_accounting_bucket_check;

ALTER TABLE public.cash_categories
  ADD CONSTRAINT cash_categories_accounting_bucket_check
  CHECK (accounting_bucket IS NULL OR accounting_bucket IN (
    'operating_inflow',
    'operating_outflow',
    'treasury_transfer',
    'owner_draw'
  ));

-- Backfill existing categories cleanly
UPDATE public.cash_categories SET accounting_bucket = 'operating_inflow'
WHERE category_name IN (
  'POS Retail Sales',
  'Accounts Receivable Settlement',
  'Miscellaneous Inflow',
  'Customer COD Remittance'
);

UPDATE public.cash_categories SET accounting_bucket = 'treasury_transfer'
WHERE category_name IN (
  'Inter-Branch Transfer In',
  'Inter-Branch Transfer Out',
  'POS Till Float Allocation',
  'POS Cash Drawer Float Return',
  'POS Drawer Safe Drop',
  'Drawer Safe Drop Outflow',
  'Vault Bank Deposit',
  'Register Change Float Addition',
  'Cash Injection from Manager'
);

UPDATE public.cash_categories SET accounting_bucket = 'operating_outflow'
WHERE accounting_bucket IS NULL AND flow_type = 'outflow';

UPDATE public.cash_categories SET accounting_bucket = 'operating_inflow'
WHERE accounting_bucket IS NULL AND flow_type = 'inflow';

-- Seed real-world JAPA Dagupan categories
INSERT INTO public.cash_categories (category_name, flow_type, description, accounting_bucket)
VALUES
  ('BDO Bank Deposit Out', 'outflow', 'Cash deposited from register drawer into corporate BDO bank account (internal transfer, not an expense)', 'treasury_transfer'),
  ('Bank / Vault Withdrawal In', 'inflow', 'Cash withdrawn from BDO/bank/USD or vault into register drawer for operations', 'treasury_transfer'),
  ('Subcontractor / Sewer Payout', 'outflow', 'Piece-rate and labor payments to sewers and outsourced production contractors', 'operating_outflow'),
  ('Staff Cash Advance / Payroll', 'outflow', 'Employee salaries, weekly wages, overtime budgets, and cash advances (CA) paid from drawer', 'operating_outflow'),
  ('Staff Performance Incentive', 'outflow', 'Monthly production, sales, and operator incentive bonuses', 'operating_outflow'),
  ('Owner / Executive Draw', 'outflow', 'Executive draws, personal parcels, and non-store owner bills (tracked outside store OpEx)', 'owner_draw'),
  ('Cash Count Overage', 'inflow', 'Physical drawer cash count surplus/overage or error reversal adjustment', 'treasury_transfer'),
  ('Cash Count Shortage / Reversal', 'outflow', 'Physical drawer shortage or wrong-input contra adjustment', 'treasury_transfer')
ON CONFLICT (category_name) DO UPDATE SET
  flow_type = EXCLUDED.flow_type,
  description = EXCLUDED.description,
  accounting_bucket = EXCLUDED.accounting_bucket;

-- 2. Enhance cash_transactions with accounting_bucket, links, vehicle, staff_name
ALTER TABLE public.cash_transactions
  ADD COLUMN IF NOT EXISTS accounting_bucket TEXT,
  ADD COLUMN IF NOT EXISTS sales_order_id UUID REFERENCES public.sales_orders(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS dispatch_vehicle TEXT,
  ADD COLUMN IF NOT EXISTS staff_name TEXT;

ALTER TABLE public.cash_transactions
  DROP CONSTRAINT IF EXISTS cash_transactions_accounting_bucket_check;

ALTER TABLE public.cash_transactions
  ADD CONSTRAINT cash_transactions_accounting_bucket_check
  CHECK (accounting_bucket IS NULL OR accounting_bucket IN (
    'operating_inflow',
    'operating_outflow',
    'treasury_transfer',
    'owner_draw'
  ));

CREATE INDEX IF NOT EXISTS idx_cash_transactions_bucket ON public.cash_transactions(accounting_bucket);
CREATE INDEX IF NOT EXISTS idx_cash_transactions_sales_order ON public.cash_transactions(sales_order_id);

-- Backfill existing cash_transactions rows from cash_categories
UPDATE public.cash_transactions ct
SET accounting_bucket = COALESCE(
  (SELECT cc.accounting_bucket FROM public.cash_categories cc WHERE cc.id = ct.category_id),
  CASE
    WHEN ct.source_module = 'transfer' THEN 'treasury_transfer'
    WHEN ct.flow_type = 'inflow' THEN 'operating_inflow'
    ELSE 'operating_outflow'
  END
)
WHERE ct.accounting_bucket IS NULL;

-- Trigger to auto-populate accounting_bucket on INSERT/UPDATE
CREATE OR REPLACE FUNCTION public.assign_cash_transaction_bucket()
RETURNS TRIGGER AS $$
DECLARE
  v_cat_bucket TEXT;
BEGIN
  IF NEW.accounting_bucket IS NULL THEN
    SELECT accounting_bucket INTO v_cat_bucket
    FROM public.cash_categories
    WHERE id = NEW.category_id;

    NEW.accounting_bucket := COALESCE(
      v_cat_bucket,
      CASE
        WHEN NEW.source_module = 'transfer' THEN 'treasury_transfer'
        WHEN NEW.flow_type = 'inflow' THEN 'operating_inflow'
        ELSE 'operating_outflow'
      END
    );
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_assign_cash_tx_bucket ON public.cash_transactions;
CREATE TRIGGER trg_assign_cash_tx_bucket
BEFORE INSERT OR UPDATE ON public.cash_transactions
FOR EACH ROW EXECUTE FUNCTION public.assign_cash_transaction_bucket();

-- 3. Upgrade sales_orders, job_orders, and stock_transfers for vehicle dispatch modes & job costing
ALTER TABLE public.sales_orders
  ADD COLUMN IF NOT EXISTS dispatch_vehicle TEXT,
  ADD COLUMN IF NOT EXISTS estimated_cost NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS subtotal_before_discount NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS discount_amount NUMERIC(12, 2) NOT NULL DEFAULT 0.00;

ALTER TABLE public.job_orders
  ADD COLUMN IF NOT EXISTS dispatch_vehicle TEXT,
  ADD COLUMN IF NOT EXISTS material_cost NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS sewer_cost NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS estimated_cost NUMERIC(12, 2) NOT NULL DEFAULT 0.00;

ALTER TABLE public.stock_transfers
  ADD COLUMN IF NOT EXISTS dispatch_vehicle TEXT,
  ADD COLUMN IF NOT EXISTS courier_name TEXT,
  ADD COLUMN IF NOT EXISTS tracking_number TEXT;

-- Expand expenses payment_method & add branch index
CREATE INDEX IF NOT EXISTS idx_sales_orders_created_at ON public.sales_orders(created_at);
CREATE INDEX IF NOT EXISTS idx_cash_reconciliations_opened ON public.cash_reconciliations(shift_opened_at);

-- 4. Drop old 19-arg overload and recreate upgraded complete_pos_checkout RPC
DROP FUNCTION IF EXISTS public.complete_pos_checkout(
  TEXT, JSONB, NUMERIC, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, UUID, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, TEXT, TEXT
);

CREATE OR REPLACE FUNCTION public.complete_pos_checkout(
  p_branch_id          TEXT,
  p_items              JSONB,
  p_total              NUMERIC,
  p_payment_method     TEXT,
  p_invoice_no         TEXT,
  p_order_type         TEXT DEFAULT 'sale',
  p_fulfillment_type   TEXT DEFAULT 'walk_in',
  p_fulfillment_status TEXT DEFAULT 'handed_over',
  p_payment_terms      TEXT DEFAULT 'full_payment',
  p_amount_paid        NUMERIC DEFAULT 0,
  p_balance_due        NUMERIC DEFAULT 0,
  p_customer_id        UUID DEFAULT NULL,
  p_recipient_name     TEXT DEFAULT NULL,
  p_recipient_phone    TEXT DEFAULT NULL,
  p_shipping_address   TEXT DEFAULT NULL,
  p_courier_name       TEXT DEFAULT NULL,
  p_pickup_date        TIMESTAMPTZ DEFAULT NULL,
  p_customer_notes     TEXT DEFAULT NULL,
  p_cashier_name       TEXT DEFAULT 'JAPA Cashier',
  p_shipping_fee       NUMERIC DEFAULT 0,
  p_dispatch_vehicle   TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_order_id        UUID;
  v_customer_id     UUID := p_customer_id;
  v_customer_name   TEXT := p_recipient_name;
  v_item            JSONB;
  v_product_id_str  TEXT;
  v_product_id      UUID;
  v_qty             INT;
  v_cash_account_id UUID;
  v_category_id     UUID;
  v_tx_no           TEXT;
  v_clean_branch    TEXT;
  v_order_status    TEXT;
  v_payment_status  TEXT;
  v_pm_norm         TEXT;
  v_tx_pm           TEXT;
  v_est_cost        NUMERIC := 0;
  v_item_cost       NUMERIC := 0;
BEGIN
  v_clean_branch := CASE
    WHEN lower(p_branch_id) LIKE '%manila%' THEN 'manila_branch'
    ELSE 'dagupan_main'
  END;

  v_pm_norm := lower(COALESCE(p_payment_method, 'cash'));

  -- 0. CRM Resolution & Auto-Registration
  IF v_customer_id IS NOT NULL THEN
    SELECT name INTO v_customer_name FROM public.customers WHERE id = v_customer_id;
    IF v_customer_name IS NULL THEN
      v_customer_name := p_recipient_name;
    END IF;
  ELSE
    IF p_recipient_name IS NOT NULL
       AND trim(p_recipient_name) <> ''
       AND lower(trim(p_recipient_name)) NOT IN ('walk-in', 'walk-in customer', 'general', 'general customer') THEN

      IF p_recipient_phone IS NOT NULL AND trim(p_recipient_phone) <> '' THEN
        SELECT id, name INTO v_customer_id, v_customer_name
          FROM public.customers
          WHERE contact_number = trim(p_recipient_phone)
          LIMIT 1;
      END IF;

      IF v_customer_id IS NULL THEN
        SELECT id, name INTO v_customer_id, v_customer_name
          FROM public.customers
          WHERE lower(trim(name)) = lower(trim(p_recipient_name))
          LIMIT 1;
      END IF;

      IF v_customer_id IS NULL THEN
        INSERT INTO public.customers (
          name, contact_number, address,
          customer_type, loyalty_tier,
          total_orders, total_spent,
          balance, credit_limit, created_at
        ) VALUES (
          trim(p_recipient_name),
          COALESCE(trim(p_recipient_phone), 'N/A'),
          p_shipping_address,
          'Individual',
          'New Customer',
          0, 0.00, 0.00, 0.00, NOW()
        )
        RETURNING id INTO v_customer_id;
        v_customer_name := trim(p_recipient_name);
      END IF;
    END IF;
  END IF;

  -- Update customer loyalty metrics only on real sales (not quotations)
  IF v_customer_id IS NOT NULL AND p_order_type = 'sale' THEN
    UPDATE public.customers
      SET
        total_orders = COALESCE(total_orders, 0) + 1,
        total_spent = COALESCE(total_spent, 0) + COALESCE(p_amount_paid, 0),
        last_order_date = NOW(),
        loyalty_tier = CASE
          WHEN customer_type IN ('Corporate', 'Reseller', 'Government') THEN 'Corporate'
          WHEN (COALESCE(total_spent, 0) + COALESCE(p_amount_paid, 0)) >= 25000 OR (COALESCE(total_orders, 0) + 1) >= 10 THEN 'VIP Loyal'
          WHEN (COALESCE(total_spent, 0) + COALESCE(p_amount_paid, 0)) >= 5000 OR (COALESCE(total_orders, 0) + 1) >= 2 THEN 'Repeat Buyer'
          ELSE 'New Customer'
        END
      WHERE id = v_customer_id;
  END IF;

  -- 1. Stock deduction ONLY on confirmed sales (never deduct for Draft quotations)
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_product_id_str := v_item->>'product_id';
    v_qty            := COALESCE((v_item->>'quantity')::INT, 1);

    IF v_product_id_str ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      v_product_id := v_product_id_str::UUID;

      SELECT COALESCE(cost_price, 0) INTO v_item_cost
      FROM public.products_and_inventory
      WHERE id = v_product_id;

      v_est_cost := v_est_cost + (COALESCE(v_item_cost, 0) * v_qty);

      IF p_order_type = 'sale' THEN
        UPDATE public.inventory_stock
          SET quantity_on_hand = GREATEST(0, quantity_on_hand - v_qty),
              last_updated = NOW()
          WHERE product_id = v_product_id
            AND branch_id  = v_clean_branch;

        UPDATE public.products_and_inventory
          SET stock_quantity = GREATEST(0, stock_quantity - v_qty)
          WHERE id = v_product_id;
      END IF;
    END IF;
  END LOOP;

  v_order_status := CASE
    WHEN p_order_type = 'quotation' THEN 'Draft'
    WHEN p_balance_due > 0 THEN 'Pending'
    ELSE 'Confirmed'
  END;

  v_payment_status := CASE
    WHEN p_order_type = 'quotation' THEN 'Pending'
    WHEN p_balance_due > 0 AND COALESCE(p_amount_paid, 0) > 0 THEN 'Partial'
    WHEN p_balance_due > 0 THEN 'Pending'
    ELSE 'Paid'
  END;

  -- 2. Insert sales_order record (including shipping_fee, dispatch_vehicle, estimated_cost)
  INSERT INTO public.sales_orders (
    order_number, total_amount, payment_status, order_status,
    branch, order_type, fulfillment_type, fulfillment_status,
    payment_terms, amount_paid, balance_due,
    customer_id, recipient_name, recipient_phone,
    shipping_address, courier_name, dispatch_vehicle, shipping_fee,
    pickup_date, customer_notes, estimated_cost
  ) VALUES (
    p_invoice_no,
    p_total,
    v_payment_status,
    v_order_status,
    CASE WHEN v_clean_branch = 'manila_branch' THEN 'JAPA Manila' ELSE 'JAPA Dagupan (Main Branch)' END,
    p_order_type,
    p_fulfillment_type,
    p_fulfillment_status,
    p_payment_terms,
    COALESCE(p_amount_paid, 0),
    COALESCE(p_balance_due, 0),
    v_customer_id,
    COALESCE(v_customer_name, p_recipient_name, 'Walk-in Customer'),
    p_recipient_phone,
    p_shipping_address,
    p_courier_name,
    p_dispatch_vehicle,
    COALESCE(p_shipping_fee, 0),
    p_pickup_date,
    p_customer_notes,
    v_est_cost
  ) RETURNING id INTO v_order_id;

  -- 3. Insert sales_order_items (works for both Sales and Quotations!)
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_product_id_str := v_item->>'product_id';
    v_product_id := NULL;
    IF v_product_id_str ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      v_product_id := v_product_id_str::UUID;
    END IF;

    INSERT INTO public.sales_order_items (
      sales_order_id, product_id, sku, item_name,
      quantity, unit_price, discount_amount, subtotal
    ) VALUES (
      v_order_id,
      v_product_id,
      v_item->>'sku',
      COALESCE(v_item->>'item_name', 'Item'),
      COALESCE((v_item->>'quantity')::INT, 1),
      COALESCE((v_item->>'unit_price')::NUMERIC, 0),
      COALESCE((v_item->>'discount_amount')::NUMERIC, 0),
      COALESCE((v_item->>'subtotal')::NUMERIC, 0)
    );
  END LOOP;

  -- 4. Cash Management entry (only for confirmed sales with payment > 0)
  IF p_order_type = 'sale' AND p_amount_paid > 0 THEN
    IF v_pm_norm = 'gcash' THEN
      SELECT id INTO v_cash_account_id FROM public.cash_accounts
      WHERE branch_id = v_clean_branch AND account_type = 'ewallet' AND is_archived = FALSE LIMIT 1;
      v_tx_pm := 'ewallet';
    ELSIF v_pm_norm IN ('bank_transfer', 'bank', 'card') THEN
      SELECT id INTO v_cash_account_id FROM public.cash_accounts
      WHERE branch_id = v_clean_branch AND account_type IN ('bank_checking', 'bank_savings') AND is_archived = FALSE
      ORDER BY account_type ASC LIMIT 1;
      v_tx_pm := 'bank_transfer';
    ELSE
      SELECT id INTO v_cash_account_id FROM public.cash_accounts
      WHERE branch_id = v_clean_branch AND account_type = 'cash_drawer' AND is_archived = FALSE LIMIT 1;
      v_tx_pm := 'cash';
    END IF;

    -- Fallback to cash drawer if specific bank/ewallet account missing
    IF v_cash_account_id IS NULL THEN
      SELECT id INTO v_cash_account_id FROM public.cash_accounts
      WHERE branch_id = v_clean_branch AND account_type = 'cash_drawer' AND is_archived = FALSE LIMIT 1;
    END IF;

    SELECT id INTO v_category_id
      FROM public.cash_categories
      WHERE category_name = 'POS Retail Sales'
      LIMIT 1;

    v_tx_no := 'CRV-' || to_char(NOW(), 'YYYYMMDD') || '-' || floor(random() * 9000 + 1000)::TEXT;

    IF v_cash_account_id IS NOT NULL AND v_category_id IS NOT NULL THEN
      INSERT INTO public.cash_transactions (
        transaction_no,
        branch_id,
        cash_account_id,
        category_id,
        flow_type,
        accounting_bucket,
        sales_order_id,
        dispatch_vehicle,
        staff_name,
        amount,
        payment_method,
        reference_no,
        source_module,
        status,
        payee_or_payer,
        notes
      ) VALUES (
        v_tx_no,
        v_clean_branch,
        v_cash_account_id,
        v_category_id,
        'inflow',
        'operating_inflow',
        v_order_id,
        p_dispatch_vehicle,
        p_cashier_name,
        p_amount_paid,
        v_tx_pm,
        p_invoice_no,
        'pos',
        'completed',
        COALESCE(v_customer_name, p_recipient_name, 'Walk-in Customer') || ' (' || p_cashier_name || ')',
        'POS Checkout – ' || COALESCE(v_customer_name, 'Walk-in') || ' · ' || jsonb_array_length(p_items)::TEXT || ' item(s)'
      );
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'success',       true,
    'order_id',      v_order_id,
    'invoice_no',    p_invoice_no,
    'customer_id',   v_customer_id,
    'customer_name', COALESCE(v_customer_name, 'Walk-in Customer')
  );

EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object('success', false, 'error', SQLERRM);
END;
$$;

GRANT EXECUTE ON FUNCTION public.complete_pos_checkout TO anon, authenticated;

-- 5. Record AR Balance / Downpayment Settlement RPC
CREATE OR REPLACE FUNCTION public.record_ar_settlement(
  p_sales_order_id   UUID,
  p_amount           NUMERIC,
  p_payment_method   TEXT DEFAULT 'cash',
  p_branch_id        TEXT DEFAULT 'dagupan_main',
  p_cash_account_id  UUID DEFAULT NULL,
  p_notes            TEXT DEFAULT NULL,
  p_staff_name       TEXT DEFAULT 'Cashier'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_order           RECORD;
  v_clean_branch    TEXT;
  v_new_paid        NUMERIC;
  v_new_balance     NUMERIC;
  v_new_pay_status  TEXT;
  v_new_ord_status  TEXT;
  v_cash_account_id UUID := p_cash_account_id;
  v_category_id     UUID;
  v_tx_pm           TEXT;
  v_tx_no           TEXT;
  v_pay_amt         NUMERIC := GREATEST(0, COALESCE(p_amount, 0));
BEGIN
  IF v_pay_amt <= 0 THEN
    RETURN jsonb_build_object('success', false, 'error', 'Payment amount must be greater than zero.');
  END IF;

  SELECT * INTO v_order FROM public.sales_orders WHERE id = p_sales_order_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Sales order not found.');
  END IF;

  v_clean_branch := CASE
    WHEN lower(COALESCE(p_branch_id, v_order.branch, 'dagupan_main')) LIKE '%manila%' THEN 'manila_branch'
    ELSE 'dagupan_main'
  END;

  v_new_paid := COALESCE(v_order.amount_paid, 0) + v_pay_amt;
  v_new_balance := GREATEST(0, COALESCE(v_order.total_amount, 0) - v_new_paid);

  IF v_new_balance <= 0.01 THEN
    v_new_balance := 0;
    v_new_pay_status := 'Paid';
    v_new_ord_status := CASE
      WHEN v_order.order_status IN ('Draft', 'Pending') THEN 'Confirmed'
      ELSE v_order.order_status
    END;
  ELSE
    v_new_pay_status := 'Partial';
    v_new_ord_status := v_order.order_status;
  END IF;

  UPDATE public.sales_orders
  SET
    amount_paid = v_new_paid,
    balance_due = v_new_balance,
    payment_status = v_new_pay_status,
    order_status = v_new_ord_status,
    order_type = 'sale'
  WHERE id = p_sales_order_id;

  -- Update customer loyalty total_spent if linked
  IF v_order.customer_id IS NOT NULL THEN
    UPDATE public.customers
    SET
      total_spent = COALESCE(total_spent, 0) + v_pay_amt,
      last_order_date = NOW(),
      loyalty_tier = CASE
        WHEN customer_type IN ('Corporate', 'Reseller', 'Government') THEN 'Corporate'
        WHEN (COALESCE(total_spent, 0) + v_pay_amt) >= 25000 OR COALESCE(total_orders, 0) >= 10 THEN 'VIP Loyal'
        WHEN (COALESCE(total_spent, 0) + v_pay_amt) >= 5000 OR COALESCE(total_orders, 0) >= 2 THEN 'Repeat Buyer'
        ELSE COALESCE(loyalty_tier, 'New Customer')
      END
    WHERE id = v_order.customer_id;
  END IF;

  -- Resolve cash account and payment method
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

  IF v_cash_account_id IS NULL THEN
    SELECT id INTO v_cash_account_id FROM public.cash_accounts
    WHERE branch_id = v_clean_branch AND account_type = 'cash_drawer' AND is_archived = FALSE LIMIT 1;
  END IF;

  SELECT id INTO v_category_id
  FROM public.cash_categories
  WHERE category_name = 'Accounts Receivable Settlement'
  LIMIT 1;

  v_tx_no := 'CRV-' || to_char(NOW(), 'YYYYMMDD') || '-' || floor(random() * 9000 + 1000)::TEXT;

  IF v_cash_account_id IS NOT NULL AND v_category_id IS NOT NULL THEN
    INSERT INTO public.cash_transactions (
      transaction_no, branch_id, cash_account_id, category_id,
      flow_type, accounting_bucket, sales_order_id, staff_name,
      amount, payment_method, reference_no, source_module,
      status, payee_or_payer, notes
    ) VALUES (
      v_tx_no,
      v_clean_branch,
      v_cash_account_id,
      v_category_id,
      'inflow',
      'operating_inflow',
      p_sales_order_id,
      p_staff_name,
      v_pay_amt,
      v_tx_pm,
      v_order.order_number,
      'sales',
      'completed',
      COALESCE(v_order.recipient_name, 'Customer') || ' (' || p_staff_name || ')',
      COALESCE(p_notes, 'Balance Settlement for ' || v_order.order_number)
    );
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'order_number', v_order.order_number,
    'amount_paid', v_new_paid,
    'balance_due', v_new_balance,
    'payment_status', v_new_pay_status
  );
EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object('success', false, 'error', SQLERRM);
END;
$$;

GRANT EXECUTE ON FUNCTION public.record_ar_settlement TO anon, authenticated;

-- 6. Convert Quotation -> Confirmed Order & Optional Stock Deduction RPC
CREATE OR REPLACE FUNCTION public.convert_quotation_to_sale(
  p_sales_order_id UUID,
  p_deduct_stock   BOOLEAN DEFAULT TRUE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_order        RECORD;
  v_item         RECORD;
  v_clean_branch TEXT;
BEGIN
  SELECT * INTO v_order FROM public.sales_orders WHERE id = p_sales_order_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Quotation not found');
  END IF;

  v_clean_branch := CASE
    WHEN lower(COALESCE(v_order.branch, 'dagupan_main')) LIKE '%manila%' THEN 'manila_branch'
    ELSE 'dagupan_main'
  END;

  IF p_deduct_stock AND v_order.order_type = 'quotation' THEN
    FOR v_item IN SELECT * FROM public.sales_order_items WHERE sales_order_id = p_sales_order_id LOOP
      IF v_item.product_id IS NOT NULL THEN
        UPDATE public.inventory_stock
          SET quantity_on_hand = GREATEST(0, quantity_on_hand - v_item.quantity),
              last_updated = NOW()
          WHERE product_id = v_item.product_id AND branch_id = v_clean_branch;

        UPDATE public.products_and_inventory
          SET stock_quantity = GREATEST(0, stock_quantity - v_item.quantity)
          WHERE id = v_item.product_id;
      END IF;
    END LOOP;
  END IF;

  UPDATE public.sales_orders
  SET
    order_type = 'sale',
    order_status = CASE WHEN v_order.order_status = 'Draft' THEN 'Confirmed' ELSE v_order.order_status END,
    fulfillment_status = CASE WHEN v_order.fulfillment_status = 'draft' THEN 'pending_staging' ELSE v_order.fulfillment_status END
  WHERE id = p_sales_order_id;

  RETURN jsonb_build_object('success', true, 'order_id', p_sales_order_id);
EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object('success', false, 'error', SQLERRM);
END;
$$;

GRANT EXECUTE ON FUNCTION public.convert_quotation_to_sale TO anon, authenticated;
