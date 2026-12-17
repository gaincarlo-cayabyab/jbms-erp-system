import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const CSV_PATH = path.join(ROOT, "excel", "Cash_Records_(JAPA GLOBAL DAGUPAN) (December 16 to 17).csv");
const MD_PATH = path.join(ROOT, "excel", "Transaction_Details_(JAPA GLOBAL DAGUPAN) (December 16 to 17).md");
const ENV_PATH = path.join(ROOT, ".env.local");

const DRY_RUN = process.argv.includes("--dry-run");
const BRANCH_ID = "dagupan_main";
const BRANCH_NAME = "JAPA Dagupan (Main Branch)";
const GENERIC_CUSTOMERS = new Set(["", "-", "CASH", "WALK IN", "WALK-IN", "WALKIN", "CLIENT", "CUSTOMER"]);

function loadEnv() {
  for (const line of fs.readFileSync(ENV_PATH, "utf8").split(/\r?\n/)) {
    const m = line.match(/^([^#=]+)=(.*)$/);
    if (m) process.env[m[1].trim()] = m[2].trim().replace(/^["']|["']$/g, "");
  }
}

function sbHeaders() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return {
    apikey: key,
    Authorization: `Bearer ${key}`,
    "Content-Type": "application/json",
  };
}

async function sbFetch(relPath, init = {}) {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL.replace(/\/+$/, "");
  const res = await fetch(`${base}/rest/v1/${relPath}`, {
    ...init,
    headers: { ...sbHeaders(), ...(init.headers || {}) },
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!res.ok) {
    throw new Error(`Supabase ${init.method || "GET"} ${relPath} failed (${res.status}): ${JSON.stringify(data)}`);
  }
  return data;
}

async function sbFetchAll(table, select, filter = "", pageSize = 1000) {
  const out = [];
  let offset = 0;
  while (true) {
    const sep = filter ? `&${filter}` : "";
    const chunk = await sbFetch(`${table}?select=${encodeURIComponent(select)}${sep}&limit=${pageSize}&offset=${offset}`);
    if (!Array.isArray(chunk) || chunk.length === 0) break;
    out.push(...chunk);
    if (chunk.length < pageSize) break;
    offset += pageSize;
  }
  return out;
}

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

function parseCsvLine(line) {
  const out = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      out.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

function mapStaffName(raw) {
  const s = (raw || "").trim().toUpperCase();
  if (s.includes("PEARLY")) return "JAPA Pearly";
  if (s.includes("LANIE")) return "JAPA Lanie";
  if (s.includes("ROSE")) return "JAPA Rose";
  if (s.includes("JOCEL")) return "JAPA Jocel";
  return raw ? raw.trim() : "JAPA Staff";
}

function phtToIso(dateYmd, timeHms) {
  return `${dateYmd}T${timeHms}+08:00`;
}

function epochKey(isoStr) {
  const t = Date.parse(isoStr);
  return Number.isNaN(t) ? isoStr : Math.floor(t / 1000);
}

function phtDateOf(isoStr) {
  const ms = Date.parse(isoStr);
  if (Number.isNaN(ms)) return "";
  return new Date(ms + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

function normalizePhone(raw) {
  const digits = String(raw || "").replace(/\D/g, "");
  if (digits.startsWith("639") && digits.length >= 12) return "0" + digits.slice(2, 12);
  if (digits.startsWith("09") && digits.length >= 11) return digits.slice(0, 11);
  return digits.length >= 7 ? digits : "";
}

function isShiftOpening(notes, amount) {
  const n = (notes || "").toUpperCase().trim();
  return (/BEG[A-Z]*\s*(BAL|BZL)|^BEGINJ|^BEGG?IN|OPENING/.test(n) || n === "BEG BALANCE") && amount > 0;
}

function isShiftClosing(notes, amount) {
  const n = (notes || "").toUpperCase().trim();
  return (/ENDING|END\s*BAL|BALACE|BALNCE|BALANCD/.test(n) || n === "END BALANCE") && amount <= 0;
}

function isReversalNote(notes) {
  return /\bREVERSE\b|\bREVERSAL\b/i.test((notes || "").trim());
}

function parseCashRecordsCsv() {
  const raw = fs.readFileSync(CSV_PATH, "utf8").replace(/^\uFEFF/, "");
  const lines = raw.split(/\r?\n/);
  const drawerRows = [];
  const csvReceipts = [];
  let mode = 0;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const cols = parseCsvLine(trimmed);
    const c0 = (cols[0] || "").trim();
    const c1 = (cols[1] || "").trim();
    const c2 = (cols[2] || "").trim();

    if (c0 === "Date" && c1 === "Time" && c2 === "Amount") {
      mode = 1;
      continue;
    }
    if (c0 === "Date" && c1 === "Time" && c2 === "Receipt No.") {
      mode = 2;
      continue;
    }
    const dm = c0.match(/^(\d{4})\/(\d{2})\/(\d{2})$/);
    const tm = c1.match(/^(\d{2}:\d{2}:\d{2})$/);
    if (!dm || !tm) continue;

    const dateYmd = `${dm[1]}-${dm[2]}-${dm[3]}`;
    const timeHms = tm[1];
    if (mode === 1) {
      const amount = round2(Number(String(cols[2] || "0").replace(/[₱,\s"]/g, "")));
      drawerRows.push({
        dateYmd,
        timeHms,
        isoAt: phtToIso(dateYmd, timeHms),
        amount,
        summary: (cols[3] || "").trim(),
        notes: (cols[4] || "").trim(),
        staff: mapStaffName(cols[5]),
      });
    } else if (mode === 2) {
      csvReceipts.push({
        dateYmd,
        timeHms,
        receiptNo: (cols[2] || "").trim(),
        cashAmount: round2(Number(String(cols[3] || "0").replace(/[₱,\s"]/g, ""))),
        summary: (cols[4] || "").trim(),
        voided: String(cols[5] || "").trim().toLowerCase() === "true",
      });
    }
  }

  drawerRows.sort((a, b) => Date.parse(a.isoAt) - Date.parse(b.isoAt));
  const dropped = new Set();
  const cancelledPairs = [];
  for (let i = 0; i < drawerRows.length; i++) {
    if (dropped.has(i)) continue;
    const r = drawerRows[i];
    if (!isReversalNote(r.notes)) continue;
    for (let j = i - 1; j >= 0; j--) {
      if (dropped.has(j)) continue;
      const prev = drawerRows[j];
      if (prev.dateYmd !== r.dateYmd) break;
      if (round2(prev.amount + r.amount) === 0) {
        dropped.add(i);
        dropped.add(j);
        cancelledPairs.push({ day: r.dateYmd, first: prev, reverse: r });
        break;
      }
    }
  }

  return {
    activeRows: drawerRows.filter((_, idx) => !dropped.has(idx)),
    cancelledPairs,
    csvReceipts,
  };
}

function unescapeMd(val) {
  return String(val || "").replace(/\\([*_`~|])/g, "$1").trim();
}

function parseTransactionsMd() {
  const raw = fs.readFileSync(MD_PATH, "utf8");
  const lines = raw.split(/\r?\n/).filter((l) => /^\|\s*\d+\s*\|/.test(l));
  const receipts = new Map();

  for (const l of lines) {
    const parts = l.split("|").slice(1, -1).map(unescapeMd);
    const ts = parts[1];
    const dm = ts.match(/^(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2}:\d{2}:\d{2})$/);
    if (!dm) continue;

    const dateYmd = `${dm[3]}-${dm[2]}-${dm[1]}`;
    const timeHms = dm[4];
    const rawTxNo = parts[2];
    const txNo = rawTxNo.replace(/\s*\(.*?\)\s*$/, "").trim();
    const receiptTotal = round2(Number(String(parts[7] || "0").replace(/,/g, "")));
    const txNotes = parts[9];
    const paymentType = parts[10];
    const staff = mapStaffName(parts[13]);
    const customerName = parts[14].trim();
    const customerPhone = parts[15].trim();
    const voided = parts[16].toLowerCase() === "true";
    const product = parts[19];
    const variant = parts[20] && parts[20] !== "-" ? parts[20] : "";
    const qty = Number(String(parts[21] || "1").replace(/,/g, "")) || 1;
    const price = round2(Number(String(parts[24] || "0").replace(/,/g, "")));
    const itemDiscount = round2(Number(String(parts[25] || "0").replace(/,/g, "")));
    const itemTotal = round2(Number(String(parts[26] || "0").replace(/,/g, "")));

    const key = `${txNo}|${ts}`;
    if (!receipts.has(key)) {
      receipts.set(key, {
        key,
        txNo,
        dateYmd,
        timeHms,
        isoAt: phtToIso(dateYmd, timeHms),
        receiptTotal,
        txNotes,
        paymentType,
        staff,
        customerName,
        customerPhone,
        voided,
        items: [],
      });
    }
    const r = receipts.get(key);
    const displayName = variant && variant !== product && !product.includes(variant) ? `${product} (${variant})` : product;
    r.items.push({
      item_name: displayName || "POS Item",
      quantity: qty,
      unit_price: price,
      discount_amount: itemDiscount,
      subtotal: itemTotal,
    });
  }

  return Array.from(receipts.values()).sort((a, b) => Date.parse(a.isoAt) - Date.parse(b.isoAt));
}

function parsePaymentSplits(paymentType, totalAmount) {
  const pt = (paymentType || "").trim();
  const splits = [];
  if (/^cash$/i.test(pt)) splits.push({ methodKey: "cash", amount: totalAmount });
  else if (/^gcash$/i.test(pt)) splits.push({ methodKey: "gcash", amount: totalAmount });
  else if (/^bdo$/i.test(pt)) splits.push({ methodKey: "bdo", amount: totalAmount });
  else if (/^cheque$/i.test(pt)) splits.push({ methodKey: "cheque", amount: totalAmount });
  else if (pt.includes(";")) {
    for (const seg of pt.split(";")) {
      const m = seg.match(/(Cash|Gcash|BDO|Cheque)\s*:\s*P?([\d.,]+)/i);
      if (m) splits.push({ methodKey: m[1].toLowerCase(), amount: round2(Number(m[2].replace(/,/g, ""))) });
    }
  }
  if (splits.length === 0 && totalAmount > 0) {
    throw new Error(`Unrecognized paymentType "${pt}"`);
  }
  return splits;
}

function classifyDrawerOp(row) {
  const n = row.notes.toUpperCase().trim();
  if (row.amount >= 0) {
    return { category: "Miscellaneous Inflow", source_module: "manual", accounting_bucket: "operating_inflow", dispatch_vehicle: null };
  }
  if (/^BD$|MAM\s*BEL|SIR\s*ARNEL|SIR\s*PATRICK|JYZXR|PARCEL|PERSONAL|MALL|SCHOOL|OWNER|CHURCH/.test(n)) {
    return { category: "Owner / Executive Draw", source_module: "manual", accounting_bucket: "owner_draw", dispatch_vehicle: null };
  }
  if (/SALARY|PAYROLL|WAGE|ALLOWANCE|BUDGET\s*OT/.test(n)) {
    return { category: "Payroll Payout", source_module: "payroll", accounting_bucket: "operating_outflow", dispatch_vehicle: null };
  }
  if (/\bSF\b|SHIPPING|VICTORY|FIVE\s*STAR|FIVESTAR|GENESIS|PARTAS|DAGUPAN\s*BUS|LALAMOVE|GRAB|DELIVERY/.test(n)) {
    return { category: "Courier & Shipping Dispatch", source_module: "opex", accounting_bucket: "operating_outflow", dispatch_vehicle: "courier" };
  }
  if (/FARE|PAMASAHE|TRICYCLE|GAS|FUEL|TOLL|PARKING/.test(n)) {
    return { category: "Transportation & Store Errands", source_module: "opex", accounting_bucket: "operating_outflow", dispatch_vehicle: null };
  }
  if (/WATER|MINERAL|WILKINS|COFFEE|FOOD|LUNCH|SNACK|DINNER|MERIENDA|MEAL|TUYO/.test(n)) {
    return { category: "Staff Meal & Emergency Allowance", source_module: "opex", accounting_bucket: "operating_outflow", dispatch_vehicle: null };
  }
  if (/ZIPPER|PLASTIC|TAPE|CLIPBOARD|OIL|PAPER|INK|SUPPL|TONER/.test(n)) {
    return { category: "Store & Office Supplies", source_module: "opex", accounting_bucket: "operating_outflow", dispatch_vehicle: null };
  }
  return { category: "Other Store Expenses", source_module: "opex", accounting_bucket: "operating_outflow", dispatch_vehicle: null };
}

function computeLoyaltyTier(totalSpent, totalOrders, currentTier) {
  if (currentTier === "Corporate") return "Corporate";
  if (totalSpent >= 15000 || totalOrders >= 5) return "VIP Loyal";
  if (totalOrders >= 2 || totalSpent >= 3000) return "Repeat Buyer";
  return "New Customer";
}

async function main() {
  loadEnv();
  console.log(`\n=== JBMS ERP Import: Dagupan Dec 16 Evening + Z-Read Close [${DRY_RUN ? "DRY-RUN" : "LIVE EXECUTE"}] ===\n`);

  const { activeRows: drawerRows, cancelledPairs, csvReceipts } = parseCashRecordsCsv();
  const receipts = parseTransactionsMd();

  console.log(`Cancelled same-day reversal pairs (${cancelledPairs.length}):`);
  for (const cp of cancelledPairs) {
    console.log(`  [${cp.day}] "${cp.first.notes}" (${cp.first.amount}) <-> "${cp.reverse.notes}" (${cp.reverse.amount})`);
  }

  // Cross-verify Dec 16 Cash Receipts CSV vs Transactions MD
  const validCsvCash = csvReceipts.filter((r) => !r.voided);
  const csvCashTotal = round2(validCsvCash.reduce((s, r) => s + r.cashAmount, 0));
  let txCashTotal = 0, txGcashTotal = 0, txBdoTotal = 0, txChequeTotal = 0;
  for (const rec of receipts) {
    if (rec.voided) continue;
    for (const sp of parsePaymentSplits(rec.paymentType, rec.receiptTotal)) {
      if (sp.methodKey === "cash") txCashTotal += sp.amount;
      else if (sp.methodKey === "gcash") txGcashTotal += sp.amount;
      else if (sp.methodKey === "bdo") txBdoTotal += sp.amount;
      else if (sp.methodKey === "cheque") txChequeTotal += sp.amount;
    }
  }
  txCashTotal = round2(txCashTotal);
  txGcashTotal = round2(txGcashTotal);
  txBdoTotal = round2(txBdoTotal);
  txChequeTotal = round2(txChequeTotal);

  const openings = drawerRows.filter((r) => isShiftOpening(r.notes, r.amount));
  const closings = drawerRows.filter((r) => isShiftClosing(r.notes, r.amount));
  const ops = drawerRows.filter((r) => !isShiftOpening(r.notes, r.amount) && !isShiftClosing(r.notes, r.amount));

  const openBal = round2(openings[0].amount);
  const actualClose = round2(Math.abs(closings[closings.length - 1].amount));
  const totalOpsIn = round2(ops.filter((o) => o.amount >= 0).reduce((s, o) => s + o.amount, 0));
  const totalOpsOut = round2(ops.filter((o) => o.amount < 0).reduce((s, o) => s + Math.abs(o.amount), 0));
  const expectedClose = round2(openBal + txCashTotal + totalOpsIn - totalOpsOut);
  const variance = round2(actualClose - expectedClose);

  console.log(`\nDec 16 Z-Read Reconciliation Audit:`);
  console.log(`  Opening (${openings[0].isoAt}): PHP ${openBal.toFixed(2)}`);
  console.log(`  CSV Section 2 Cash Sales:          PHP ${csvCashTotal.toFixed(2)} (${validCsvCash.length} receipts)`);
  console.log(`  Transactions Sheet Cash Sales:     PHP ${txCashTotal.toFixed(2)}`);
  console.log(`  Non-Cash Sales:                    GCash=PHP ${txGcashTotal.toFixed(2)} | BDO=PHP ${txBdoTotal.toFixed(2)} | Cheque=PHP ${txChequeTotal.toFixed(2)}`);
  console.log(`  Total Drawer Outflows (net rev):   PHP ${totalOpsOut.toFixed(2)} (${ops.length} entries)`);
  console.log(`  Expected Close:                    PHP ${expectedClose.toFixed(2)}`);
  console.log(`  Actual Close (${closings[0].isoAt}): PHP ${actualClose.toFixed(2)}`);
  console.log(`  Z-Read Variance:                   PHP ${variance.toFixed(2)}`);

  if (round2(csvCashTotal - txCashTotal) !== 0 || variance !== 0) {
    throw new Error(`Reconciliation mismatch! csvCash=${csvCashTotal}, txCash=${txCashTotal}, variance=${variance}`);
  }

  // Load Supabase existing Dec 16+ state
  const [accounts, categories, existingOrders, existingCashTx, existingRecons, customers] = await Promise.all([
    sbFetchAll("cash_accounts", "id,branch_id,account_name,account_type,current_balance", `branch_id=eq.${BRANCH_ID}&is_archived=eq.false`),
    sbFetchAll("cash_categories", "id,category_name,flow_type,accounting_bucket"),
    sbFetchAll("sales_orders", "id,order_number,tracking_number,total_amount,created_at", "created_at=gte.2026-12-15T16:00:00Z"),
    sbFetchAll("cash_transactions", "id,transaction_no,cash_account_id,flow_type,amount,reference_no,created_at,status", "created_at=gte.2026-11-30T16:00:00Z"),
    sbFetchAll("cash_reconciliations", "id,cash_account_id,shift_opened_at,shift_closed_at,actual_amount", `branch_id=eq.${BRANCH_ID}&shift_opened_at=gte.2026-12-15T16:00:00Z`),
    sbFetchAll("customers", "id,name,contact_number,branch_id,total_orders,total_spent,last_order_date,loyalty_tier"),
  ]);

  const cashDrawerAcc = accounts.find((a) => a.account_type === "cash_drawer");
  const gcashAcc = accounts.find((a) => a.account_type === "ewallet");
  const bdoAcc = accounts.find((a) => a.account_type === "bank_checking");
  const catByName = new Map(categories.map((c) => [c.category_name, c]));
  const salesCat = catByName.get("POS Retail Sales");

  // Deduplication sets (strip POS- prefix too)
  const seenTracking = new Set();
  for (const o of existingOrders) {
    if (o.tracking_number) seenTracking.add(String(o.tracking_number).trim());
    if (o.order_number) {
      const no = String(o.order_number).trim();
      seenTracking.add(no);
      seenTracking.add(no.replace(/^POS-/i, ""));
    }
  }
  const seenTxNo = new Set(existingCashTx.map((t) => t.transaction_no).filter(Boolean));
  const seenTxFp = new Set(
    existingCashTx.map((t) => `${t.cash_account_id}|${t.flow_type}|${round2(t.amount).toFixed(2)}|${epochKey(t.created_at)}`),
  );
  const seenReconDates = new Set(existingRecons.map((r) => `${r.cash_account_id}|${phtDateOf(r.shift_opened_at)}`));

  let maxDrwSeq = 0;
  for (const t of existingCashTx) {
    const m = String(t.transaction_no || "").match(/^CSH-\d{8}-(\d+)$/);
    if (m) maxDrwSeq = Math.max(maxDrwSeq, Number(m[1]));
  }

  const opsToInsert = [];
  let drwSeq = maxDrwSeq;
  let skippedOpsCount = 0;
  for (const op of ops) {
    const flowType = op.amount >= 0 ? "inflow" : "outflow";
    const absAmt = round2(Math.abs(op.amount));
    const fp = `${cashDrawerAcc.id}|${flowType}|${absAmt.toFixed(2)}|${epochKey(op.isoAt)}`;
    if (seenTxFp.has(fp)) {
      skippedOpsCount++;
      continue;
    }
    drwSeq++;
    const cls = classifyDrawerOp(op);
    const cat = catByName.get(cls.category);
    const ymdCompact = op.dateYmd.replace(/-/g, "");
    const txNo = `CSH-${ymdCompact}-${String(drwSeq).padStart(4, "0")}`;
    opsToInsert.push({
      transaction_no: txNo,
      branch_id: BRANCH_ID,
      cash_account_id: cashDrawerAcc.id,
      category_id: cat.id,
      flow_type: flowType,
      amount: absAmt,
      payment_method: "cash",
      reference_no: txNo,
      source_module: cls.source_module,
      status: "completed",
      payee_or_payer: op.notes || cls.category,
      notes: `[CSV-IMPORT-DEC26] ${op.notes}`,
      created_at: op.isoAt,
      is_safe_drop: false,
      accounting_bucket: cls.accounting_bucket,
      dispatch_vehicle: cls.dispatch_vehicle,
      staff_name: op.staff,
      _categoryName: cls.category,
    });
  }

  const ordersToInsert = [];
  let skippedOrdersCount = 0;
  for (const rec of receipts) {
    if (rec.voided) continue;
    if (seenTracking.has(rec.txNo)) {
      skippedOrdersCount++;
      continue;
    }
    const splits = parsePaymentSplits(rec.paymentType, rec.receiptTotal);
    const itemsSum = round2(rec.items.reduce((s, it) => s + it.subtotal, 0));
    const discountAmt = round2(Math.max(0, itemsSum - rec.receiptTotal));
    const itemSummary = Array.from(new Set(rec.items.map((i) => i.item_name))).slice(0, 3).join(", ");
    const staffShort = rec.staff.replace(/^JAPA\s+/i, "");

    ordersToInsert.push({
      rec,
      splits,
      orderPayload: {
        order_number: `POS-${rec.txNo}`,
        total_amount: rec.receiptTotal,
        payment_status: "Paid",
        order_status: "Confirmed",
        branch: BRANCH_NAME,
        created_at: rec.isoAt,
        order_type: "sale",
        fulfillment_type: "walk_in",
        fulfillment_status: "handed_over",
        payment_terms: "full_payment",
        amount_paid: rec.receiptTotal,
        balance_due: 0,
        recipient_name: rec.customerName || "WALK-IN",
        recipient_phone: rec.customerPhone || null,
        tracking_number: rec.txNo,
        shipping_fee: 0,
        customer_notes: `[DEC26 ${staffShort}] ${itemSummary}${rec.txNotes ? ` | ${rec.txNotes}` : ""}`,
        estimated_cost: 0,
        subtotal_before_discount: itemsSum,
        discount_amount: discountAmt,
      },
    });
  }

  const needRecon = !seenReconDates.has(`${cashDrawerAcc.id}|2026-12-16`);
  const reconPayload = needRecon
    ? {
        branch_id: BRANCH_ID,
        cash_account_id: cashDrawerAcc.id,
        shift_opened_at: openings[0].isoAt,
        shift_closed_at: closings[closings.length - 1].isoAt,
        opening_balance: openBal,
        total_inflows: round2(txCashTotal + totalOpsIn),
        total_outflows: totalOpsOut,
        expected_amount: expectedClose,
        actual_amount: actualClose,
        variance_reason: "[CSV-IMPORT-DEC26] Verified Balanced",
        status: "approved",
      }
    : null;

  let dCash = 0, dGcash = 0, dBdo = 0, newPosLegs = 0;
  for (const op of opsToInsert) dCash += op.flow_type === "inflow" ? op.amount : -op.amount;
  for (const ord of ordersToInsert) {
    for (const sp of ord.splits) {
      newPosLegs++;
      if (sp.methodKey === "cash") dCash += sp.amount;
      else if (sp.methodKey === "gcash") dGcash += sp.amount;
      else dBdo += sp.amount;
    }
  }

  console.log(`\nDeduplication & Insert Plan:`);
  console.log(`  Skipped existing Dec 16 orders:   ${skippedOrdersCount}`);
  console.log(`  Skipped existing Dec 16 drawer:   ${skippedOpsCount}`);
  console.log(`  New Dec 16 sales_orders:          ${ordersToInsert.length}`);
  console.log(`  New Dec 16 POS cash_tx legs:      ${newPosLegs}`);
  console.log(`  New Dec 16 Drawer outflows:       ${opsToInsert.length} (starting CSH seq #${maxDrwSeq + 1})`);
  console.log(`  New Dec 16 Z-Read reconciliation: ${reconPayload ? "1 (approved, PHP 2,847.71)" : "0 (already exists)"}`);

  console.log(`\nNew Drawer Outflows Classified:`);
  for (const o of opsToInsert) {
    console.log(`  ${o.transaction_no} [${o.created_at}] -PHP ${o.amount.toFixed(2)} "${o.payee_or_payer}" -> ${o._categoryName}`);
  }

  console.log(`\nProjected Post-Import Balances:`);
  console.log(`  POS Cash Drawer 01: PHP ${Number(cashDrawerAcc.current_balance).toFixed(2)} -> PHP ${(Number(cashDrawerAcc.current_balance) + dCash).toFixed(2)} (Delta ${dCash >= 0 ? "+" : ""}${dCash.toFixed(2)})`);
  console.log(`  GCash Merchant:     PHP ${Number(gcashAcc.current_balance).toFixed(2)} -> PHP ${(Number(gcashAcc.current_balance) + dGcash).toFixed(2)} (Delta +${dGcash.toFixed(2)})`);
  console.log(`  BDO Checking:       PHP ${Number(bdoAcc.current_balance).toFixed(2)} -> PHP ${(Number(bdoAcc.current_balance) + dBdo).toFixed(2)} (Delta +${dBdo.toFixed(2)})`);

  if (DRY_RUN) {
    console.log("\n[DRY-RUN COMPLETE] Zero database writes performed.\n");
    return;
  }

  // Resolve customers
  const custByPhone = new Map();
  const custByName = new Map();
  for (const c of customers) {
    const np = normalizePhone(c.contact_number);
    if (np && !custByPhone.has(np)) custByPhone.set(np, c);
    const nn = String(c.name || "").trim().toUpperCase();
    if (nn && c.branch_id === BRANCH_ID && !custByName.has(nn)) custByName.set(nn, c);
  }
  const custById = new Map(customers.map((c) => [c.id, c]));
  const touchedCustIds = new Set();
  let createdCustomers = 0;

  for (const item of ordersToInsert) {
    const rawName = (item.rec.customerName || "").trim();
    const upperName = rawName.toUpperCase();
    const normPhone = normalizePhone(item.rec.customerPhone);
    if (GENERIC_CUSTOMERS.has(upperName)) {
      item.orderPayload.customer_id = null;
      continue;
    }
    let match = (normPhone && custByPhone.get(normPhone)) || custByName.get(upperName) || null;
    if (!match) {
      const [insertedCust] = await sbFetch("customers", {
        method: "POST",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({
          name: rawName,
          contact_number: normPhone || item.rec.customerPhone || null,
          customer_type: "Individual",
          loyalty_tier: "New Customer",
          total_orders: 0,
          total_spent: 0,
          last_order_date: item.rec.isoAt,
          allow_credit_terms: false,
          branch_id: BRANCH_ID,
          loyalty_points: 0,
          source: "Walk In",
          sms_opt_in: true,
          email_opt_in: true,
        }),
      });
      match = insertedCust;
      if (normPhone) custByPhone.set(normPhone, match);
      custByName.set(upperName, match);
      custById.set(match.id, match);
      createdCustomers++;
    }
    item.orderPayload.customer_id = match.id;
    touchedCustIds.add(match.id);
  }

  let insertedOrders = 0, insertedItems = 0, insertedPosTx = 0;
  for (const item of ordersToInsert) {
    const [createdOrder] = await sbFetch("sales_orders", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify(item.orderPayload),
    });
    insertedOrders++;

    const linePayloads = item.rec.items.map((it) => ({
      sales_order_id: createdOrder.id,
      product_id: null,
      sku: null,
      item_name: it.item_name,
      quantity: it.quantity,
      unit_price: it.unit_price,
      discount_amount: it.discount_amount,
      subtotal: it.subtotal,
      created_at: item.rec.isoAt,
    }));
    if (linePayloads.length > 0) {
      await sbFetch("sales_order_items", { method: "POST", body: JSON.stringify(linePayloads) });
      insertedItems += linePayloads.length;
    }

    const posTxPayloads = [];
    const itemSummary = Array.from(new Set(item.rec.items.map((i) => i.item_name))).slice(0, 3).join(", ");
    for (let idx = 0; idx < item.splits.length; idx++) {
      const sp = item.splits[idx];
      const txNo = item.splits.length > 1 ? `POS-${item.rec.txNo}-${idx + 1}` : `POS-${item.rec.txNo}`;
      const accountId = sp.methodKey === "cash" ? cashDrawerAcc.id : sp.methodKey === "gcash" ? gcashAcc.id : bdoAcc.id;
      const method = sp.methodKey === "cash" ? "cash" : sp.methodKey === "gcash" ? "ewallet" : sp.methodKey === "bdo" ? "bank_transfer" : "check";
      const label = sp.methodKey === "cash" ? "Cash" : sp.methodKey === "gcash" ? "Gcash" : sp.methodKey === "bdo" ? "BDO" : "Cheque";
      if (seenTxNo.has(txNo)) continue;
      posTxPayloads.push({
        transaction_no: txNo,
        branch_id: BRANCH_ID,
        cash_account_id: accountId,
        category_id: salesCat.id,
        flow_type: "inflow",
        amount: sp.amount,
        payment_method: method,
        reference_no: `POS-${item.rec.txNo}`,
        source_module: "pos",
        status: "completed",
        payee_or_payer: item.rec.customerName || "WALK-IN",
        notes: `[DEC26 EXCEL] ${itemSummary} (${label})`,
        created_at: item.rec.isoAt,
        is_safe_drop: false,
        accounting_bucket: "operating_inflow",
        sales_order_id: createdOrder.id,
        staff_name: item.rec.staff,
      });
    }
    if (posTxPayloads.length > 0) {
      await sbFetch("cash_transactions", { method: "POST", body: JSON.stringify(posTxPayloads) });
      insertedPosTx += posTxPayloads.length;
    }
  }

  const cleanOps = opsToInsert.map(({ _categoryName, ...rest }) => rest);
  if (cleanOps.length > 0) {
    await sbFetch("cash_transactions", { method: "POST", body: JSON.stringify(cleanOps) });
  }

  if (reconPayload) {
    await sbFetch("cash_reconciliations", { method: "POST", body: JSON.stringify(reconPayload) });
  }

  // Recompute CRM rollups for touched customers from full sales_orders history
  let updatedCustomers = 0;
  const custIdsArr = Array.from(touchedCustIds);
  if (custIdsArr.length > 0) {
    const allCustOrders = await sbFetchAll("sales_orders", "customer_id,total_amount,created_at", `customer_id=in.(${custIdsArr.join(",")})`);
    const aggMap = new Map();
    for (const o of allCustOrders) {
      const cur = aggMap.get(o.customer_id) || { count: 0, spent: 0, latestAt: "" };
      cur.count += 1;
      cur.spent = round2(cur.spent + Number(o.total_amount || 0));
      if (!cur.latestAt || Date.parse(o.created_at) > Date.parse(cur.latestAt)) cur.latestAt = o.created_at;
      aggMap.set(o.customer_id, cur);
    }
    for (const cid of custIdsArr) {
      const agg = aggMap.get(cid);
      if (!agg) continue;
      const base = custById.get(cid);
      await sbFetch(`customers?id=eq.${cid}`, {
        method: "PATCH",
        body: JSON.stringify({
          total_orders: agg.count,
          total_spent: agg.spent,
          last_order_date: agg.latestAt,
          loyalty_tier: computeLoyaltyTier(agg.spent, agg.count, base?.loyalty_tier),
        }),
      });
      updatedCustomers++;
    }
  }

  console.log(`\nLive Execution Complete:`);
  console.log(`  sales_orders inserted:         ${insertedOrders}`);
  console.log(`  sales_order_items inserted:    ${insertedItems}`);
  console.log(`  POS cash_transactions:         ${insertedPosTx}`);
  console.log(`  Drawer outflows inserted:      ${cleanOps.length}`);
  console.log(`  cash_reconciliations inserted: ${reconPayload ? 1 : 0}`);
  console.log(`  Customers created / updated:   ${createdCustomers} / ${updatedCustomers}`);
}

main().catch((err) => {
  console.error("\n[ERROR]", err);
  process.exit(1);
});
