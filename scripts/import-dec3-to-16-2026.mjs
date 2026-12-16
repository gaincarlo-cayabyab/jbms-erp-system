import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const CSV_PATH = path.join(ROOT, "excel", "Cash_Records_(JAPA GLOBAL DAGUPAN) (December 1 to 16 today).csv");
const MD_PATH = path.join(ROOT, "excel", "Transaction_Details_(JAPA GLOBAL DAGUPAN) (December 1 to 16 today).md");
const ENV_PATH = path.join(ROOT, ".env.local");

const DRY_RUN = process.argv.includes("--dry-run");
const BRANCH_ID = "dagupan_main";
const BRANCH_NAME = "JAPA Dagupan (Main Branch)";
const MIN_IMPORT_DATE = "2026-12-03";

// Known generic walk-in labels that should not create CRM customer rows
const GENERIC_CUSTOMERS = new Set(["", "-", "CASH", "WALK IN", "WALK-IN", "WALKIN", "CLIENT", "CUSTOMER"]);

function loadEnv() {
  if (!fs.existsSync(ENV_PATH)) {
    throw new Error(`.env.local not found at ${ENV_PATH}`);
  }
  for (const line of fs.readFileSync(ENV_PATH, "utf8").split(/\r?\n/)) {
    const m = line.match(/^([^#=]+)=(.*)$/);
    if (m) {
      process.env[m[1].trim()] = m[2].trim().replace(/^["']|["']$/g, "");
    }
  }
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local");
  }
}

function getSupabaseHeaders() {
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
    headers: { ...getSupabaseHeaders(), ...(init.headers || {}) },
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

async function sbFetchAll(table, select = "*", filter = "", pageSize = 1000) {
  const rows = [];
  let offset = 0;
  while (true) {
    const sep = filter ? `&${filter}` : "";
    const chunk = await sbFetch(`${table}?select=${encodeURIComponent(select)}${sep}&limit=${pageSize}&offset=${offset}`);
    if (!Array.isArray(chunk) || chunk.length === 0) break;
    rows.push(...chunk);
    if (chunk.length < pageSize) break;
    offset += pageSize;
  }
  return rows;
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
  const pht = new Date(ms + 8 * 3600 * 1000);
  return pht.toISOString().slice(0, 10);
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
  const n = (notes || "").toUpperCase().trim();
  return /\bREVERSE\b|\bREVERSAL\b/.test(n);
}

function parseCashRecordsCsv() {
  const raw = fs.readFileSync(CSV_PATH, "utf8").replace(/^\uFEFF/, "");
  const lines = raw.split(/\r?\n/);
  const drawerRows = [];
  let inSection1 = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const cols = parseCsvLine(trimmed);
    const c0 = (cols[0] || "").trim();
    const c1 = (cols[1] || "").trim();
    const c2 = (cols[2] || "").trim();

    if (c0 === "Date" && c1 === "Time" && c2 === "Amount") {
      inSection1 = true;
      continue;
    }
    if (c0 === "Date" && c1 === "Time" && c2 === "Receipt No.") {
      inSection1 = false;
      break;
    }
    if (!inSection1) continue;

    const dm = c0.match(/^(\d{4})\/(\d{2})\/(\d{2})$/);
    const tm = c1.match(/^(\d{2}:\d{2}:\d{2})$/);
    if (!dm || !tm) continue;

    const dateYmd = `${dm[1]}-${dm[2]}-${dm[3]}`;
    const timeHms = tm[1];
    const amount = Number(String(cols[2] || "0").replace(/[₱,\s"]/g, ""));
    const summary = (cols[3] || "").trim();
    const notes = (cols[4] || "").trim();
    const staff = mapStaffName(cols[5]);
    drawerRows.push({
      dateYmd,
      timeHms,
      isoAt: phtToIso(dateYmd, timeHms),
      amount: round2(amount),
      summary,
      notes,
      staff,
    });
  }

  // Chronological oldest -> newest for reversal cancellation
  drawerRows.sort((a, b) => Date.parse(a.isoAt) - Date.parse(b.isoAt));

  // Cancel same-day reverse pairs (e.g., Dec 1 duplicate opening + reverse, Dec 10 ENDING BALANCE -906.97 + REVERSE +906.97)
  const droppedIndices = new Set();
  const cancelledPairs = [];
  for (let i = 0; i < drawerRows.length; i++) {
    if (droppedIndices.has(i)) continue;
    const r = drawerRows[i];
    if (!isReversalNote(r.notes)) continue;

    // Look backward on same day for exact opposite amount (-r.amount)
    for (let j = i - 1; j >= 0; j--) {
      if (droppedIndices.has(j)) continue;
      const prev = drawerRows[j];
      if (prev.dateYmd !== r.dateYmd) break;
      if (round2(prev.amount + r.amount) === 0) {
        droppedIndices.add(i);
        droppedIndices.add(j);
        cancelledPairs.push({ day: r.dateYmd, first: prev, reverse: r });
        break;
      }
    }
  }

  const activeRows = drawerRows.filter((_, idx) => !droppedIndices.has(idx));
  return { activeRows, cancelledPairs };
}

function unescapeMd(val) {
  return String(val || "")
    .replace(/\\([*_`~|])/g, "$1")
    .trim();
}

function parseTransactionsMd() {
  const raw = fs.readFileSync(MD_PATH, "utf8");
  const lines = raw.split(/\r?\n/).filter((l) => /^\|\s*\d+\s*\|/.test(l));
  const receipts = new Map();

  for (const l of lines) {
    const parts = l.split("|").slice(1, -1).map(unescapeMd);
    const ts = parts[1];
    const dm = ts.match(/^(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2}:\d{2}:\d{2})$/);
    if (!dm) continue; // skips header row #3 ("Date")

    const dateYmd = `${dm[3]}-${dm[2]}-${dm[1]}`;
    const timeHms = dm[4];
    const rawTxNo = parts[2];
    const txNo = rawTxNo.replace(/\s*\(.*?\)\s*$/, "").trim();
    const status = parts[3];
    const receiptTotal = round2(Number(String(parts[7] || "0").replace(/,/g, "")));
    const orderNotes = parts[8];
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
        rawTxNo,
        dateYmd,
        timeHms,
        isoAt: phtToIso(dateYmd, timeHms),
        status,
        receiptTotal,
        orderNotes,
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
  if (/^cash$/i.test(pt)) {
    splits.push({ methodKey: "cash", amount: totalAmount });
  } else if (/^gcash$/i.test(pt)) {
    splits.push({ methodKey: "gcash", amount: totalAmount });
  } else if (/^bdo$/i.test(pt)) {
    splits.push({ methodKey: "bdo", amount: totalAmount });
  } else if (/^cheque$/i.test(pt)) {
    splits.push({ methodKey: "cheque", amount: totalAmount });
  } else if (pt.includes(";")) {
    for (const seg of pt.split(";")) {
      const m = seg.match(/(Cash|Gcash|BDO|Cheque)\s*:\s*P?([\d.,]+)/i);
      if (m) {
        splits.push({ methodKey: m[1].toLowerCase(), amount: round2(Number(m[2].replace(/,/g, ""))) });
      }
    }
  }
  if (splits.length === 0 && totalAmount > 0) {
    throw new Error(`Unrecognized paymentType "${pt}" for amount ${totalAmount}`);
  }
  return splits;
}

function classifyDrawerOp(row, catByName) {
  const n = row.notes.toUpperCase().trim();
  const isInflow = row.amount >= 0;

  if (isInflow) {
    if (/WITHDRAW|BANK|VAULT/.test(n)) {
      return { category: "Bank / Vault Withdrawal In", source_module: "transfer", accounting_bucket: "treasury_transfer", dispatch_vehicle: null };
    }
    if (/INJECT|MAM\s*BEL|OWNER|ADD\s*FLOAT|CAPITAL/.test(n)) {
      return { category: "Cash Injection from Manager", source_module: "transfer", accounting_bucket: "treasury_transfer", dispatch_vehicle: null };
    }
    if (/REVERSE|OVER|CHANGE|REFUND/.test(n)) {
      return { category: "Cash Count Overage", source_module: "manual", accounting_bucket: "treasury_transfer", dispatch_vehicle: null };
    }
    return { category: "Miscellaneous Inflow", source_module: "manual", accounting_bucket: "operating_inflow", dispatch_vehicle: null };
  }

  // Outflow classifications
  if (/DEPOSIT\s*BDO|BDO\s*DEPOSIT/.test(n)) {
    return { category: "BDO Bank Deposit Out", source_module: "transfer", accounting_bucket: "treasury_transfer", dispatch_vehicle: null };
  }
  if (/SAFE\s*DROP/.test(n)) {
    return { category: "Drawer Safe Drop Outflow", source_module: "transfer", accounting_bucket: "treasury_transfer", dispatch_vehicle: null };
  }
  if (/\bSHORT\b|SHORTAGE/.test(n)) {
    return { category: "Cash Count Shortage / Reversal", source_module: "manual", accounting_bucket: "treasury_transfer", dispatch_vehicle: null };
  }
  if (/^BD$|MAM\s*BEL|SIR\s*ARNEL|SIR\s*PATRICK|JYZXR|PARCEL|PERSONAL|MALL|SCHOOL|OWNER|CHURCH/.test(n)) {
    return { category: "Owner / Executive Draw", source_module: "manual", accounting_bucket: "owner_draw", dispatch_vehicle: null };
  }
  if (/SEWER|SUBCON|TAHI|MANANAHI/.test(n)) {
    return { category: "Subcontractor / Sewer Payout", source_module: "procurement", accounting_bucket: "operating_outflow", dispatch_vehicle: null };
  }
  if (/^CA\b|CASH\s*ADVANCE|\bCA\s/.test(n)) {
    return { category: "Staff Cash Advance / Payroll", source_module: "payroll", accounting_bucket: "operating_outflow", dispatch_vehicle: null };
  }
  if (/INCENTIVE|BONUS/.test(n)) {
    return { category: "Staff Performance Incentive", source_module: "payroll", accounting_bucket: "operating_outflow", dispatch_vehicle: null };
  }
  if (/SALARY|PAYROLL|WAGE|ALLOWANCE|BUDGET\s*OT|BUCGET\s*OT|\bOT\b/.test(n)) {
    return { category: "Payroll Payout", source_module: "payroll", accounting_bucket: "operating_outflow", dispatch_vehicle: null };
  }
  if (/\bCOD\b|PARCEL|J&T|JNT|FLASH/.test(n)) {
    return { category: "Parcel COD Supplier Delivery", source_module: "procurement", accounting_bucket: "operating_outflow", dispatch_vehicle: "courier" };
  }
  if (/\bSF\b|SHIPPING|VICTORY|FIVE\s*STAR|FIVESTAR|GENESIS|PARTAS|DAGUPAN\s*BUS|LALAMOVE|GRAB|DELIVERY/.test(n)) {
    return { category: "Courier & Shipping Dispatch", source_module: "opex", accounting_bucket: "operating_outflow", dispatch_vehicle: "courier" };
  }
  if (/FARE|PAMASAHE|TRICYCLE|GAS|FUEL|TOLL|PARKING/.test(n)) {
    return { category: "Transportation & Store Errands", source_module: "opex", accounting_bucket: "operating_outflow", dispatch_vehicle: null };
  }
  if (/WATER|MINERAL|WILKINS|COFFEE|FOOD|LUNCH|SNACK|DINNER|MERIENDA|MEAL|PIZZA|BREAD|DRINK|ICE|ALAY|GULAY|KARE|LIEMPO|MANOK|PORK|CHICKEN|TUYO/.test(n)) {
    return { category: "Staff Meal & Emergency Allowance", source_module: "opex", accounting_bucket: "operating_outflow", dispatch_vehicle: null };
  }
  if (/ZIPPER|PLASTIC|TAPE|DOUBLE\s*SIDED|CLIPBOARD|OIL|PAPER|INK|SUPPL|TONER|NEEDLE|THREAD|BOND|PEN|HARDWARE|BULB|BROOM|SOAP|ALCOHOL|SCISSOR|GLUE/.test(n)) {
    return { category: "Store & Office Supplies", source_module: "opex", accounting_bucket: "operating_outflow", dispatch_vehicle: null };
  }
  if (/ELECTRIC|POWER|INTERNET|PLDT|CONVERGE|WIFI|LOAD|GLOBE|SMART|RENT|BILL/.test(n)) {
    return { category: "Utilities & OpEx", source_module: "opex", accounting_bucket: "operating_outflow", dispatch_vehicle: null };
  }
  if (/VENDOR|SUPPLIER|PAYMENT|BAL\s|BALANCE|FABRIC|CLOTH|TEXTILE|RIBBING/.test(n)) {
    return { category: "Vendor/Supplier Settlement", source_module: "procurement", accounting_bucket: "operating_outflow", dispatch_vehicle: null };
  }
  const fallback = "Other Store Expenses";
  if (!catByName.has(fallback)) {
    throw new Error(`Missing category "${fallback}"`);
  }
  return { category: fallback, source_module: "opex", accounting_bucket: "operating_outflow", dispatch_vehicle: null };
}

function buildDailyModel(drawerRows, receipts) {
  const days = new Map();
  const ensureDay = (d) => {
    if (!days.has(d)) {
      days.set(d, {
        date: d,
        openings: [],
        closings: [],
        drawerOps: [],
        salesReceipts: [],
      });
    }
    return days.get(d);
  };

  for (const r of drawerRows) {
    const day = ensureDay(r.dateYmd);
    if (isShiftOpening(r.notes, r.amount)) {
      day.openings.push(r);
    } else if (isShiftClosing(r.notes, r.amount)) {
      day.closings.push(r);
    } else {
      day.drawerOps.push(r);
    }
  }

  for (const s of receipts) {
    if (s.voided) continue;
    ensureDay(s.dateYmd).salesReceipts.push(s);
  }

  const sortedDates = Array.from(days.keys()).sort();
  return sortedDates.map((d) => {
    const entry = days.get(d);
    const opening = entry.openings.length > 0 ? round2(entry.openings[0].amount) : null;
    const closing = entry.closings.length > 0 ? round2(Math.abs(entry.closings[entry.closings.length - 1].amount)) : null;
    const shiftOpenedAt = entry.openings.length > 0 ? entry.openings[0].isoAt : phtToIso(d, "08:30:00");
    const shiftClosedAt = entry.closings.length > 0 ? entry.closings[entry.closings.length - 1].isoAt : null;

    let cashInOps = 0;
    let cashOutOps = 0;
    for (const op of entry.drawerOps) {
      if (op.amount >= 0) cashInOps += op.amount;
      else cashOutOps += Math.abs(op.amount);
    }

    let posCash = 0;
    let posGcash = 0;
    let posBdo = 0;
    let posCheque = 0;
    for (const rec of entry.salesReceipts) {
      for (const sp of parsePaymentSplits(rec.paymentType, rec.receiptTotal)) {
        if (sp.methodKey === "cash") posCash += sp.amount;
        else if (sp.methodKey === "gcash") posGcash += sp.amount;
        else if (sp.methodKey === "bdo") posBdo += sp.amount;
        else if (sp.methodKey === "cheque") posCheque += sp.amount;
      }
    }

    const totalInflows = round2(posCash + cashInOps);
    const totalOutflows = round2(cashOutOps);
    const expectedClosing = opening !== null ? round2(opening + totalInflows - totalOutflows) : null;
    const variance = opening !== null && closing !== null ? round2(closing - expectedClosing) : null;

    return {
      ...entry,
      opening,
      closing,
      shiftOpenedAt,
      shiftClosedAt,
      cashInOps: round2(cashInOps),
      cashOutOps: round2(cashOutOps),
      posCash: round2(posCash),
      posGcash: round2(posGcash),
      posBdo: round2(posBdo),
      posCheque: round2(posCheque),
      totalInflows,
      totalOutflows,
      expectedClosing,
      variance,
    };
  });
}

function computeLoyaltyTier(totalSpent, totalOrders, currentTier) {
  if (currentTier === "Corporate") return "Corporate";
  if (totalSpent >= 15000 || totalOrders >= 5) return "VIP Loyal";
  if (totalOrders >= 2 || totalSpent >= 3000) return "Repeat Buyer";
  return "New Customer";
}

async function main() {
  loadEnv();
  console.log(`\n=== JBMS ERP Import: Dagupan Dec 3–16, 2026 [${DRY_RUN ? "DRY-RUN" : "LIVE EXECUTE"}] ===\n`);

  const { activeRows: drawerRows, cancelledPairs } = parseCashRecordsCsv();
  const receipts = parseTransactionsMd();
  const dailyModels = buildDailyModel(drawerRows, receipts);

  console.log(`Cancelled same-day reversal pairs in CSV: ${cancelledPairs.length}`);
  for (const cp of cancelledPairs) {
    console.log(`  [${cp.day}] "${cp.first.notes}" (${cp.first.amount}) <-> "${cp.reverse.notes}" (${cp.reverse.amount})`);
  }

  // Load Supabase state
  const [accounts, categories, existingOrders, existingCashTx, existingRecons, customers] = await Promise.all([
    sbFetchAll("cash_accounts", "id,branch_id,account_name,account_type,current_balance", `branch_id=eq.${BRANCH_ID}&is_archived=eq.false`),
    sbFetchAll("cash_categories", "id,category_name,flow_type,accounting_bucket"),
    sbFetchAll("sales_orders", "id,order_number,tracking_number,total_amount,created_at", "created_at=gte.2026-11-30T16:00:00Z"),
    sbFetchAll("cash_transactions", "id,transaction_no,cash_account_id,flow_type,amount,reference_no,created_at,status", "created_at=gte.2026-11-30T16:00:00Z"),
    sbFetchAll("cash_reconciliations", "id,cash_account_id,shift_opened_at,shift_closed_at,actual_amount,status", `branch_id=eq.${BRANCH_ID}&shift_opened_at=gte.2026-11-30T16:00:00Z`),
    sbFetchAll("customers", "id,name,contact_number,branch_id,total_orders,total_spent,last_order_date,loyalty_tier"),
  ]);

  const cashDrawerAcc = accounts.find((a) => a.account_type === "cash_drawer");
  const gcashAcc = accounts.find((a) => a.account_type === "ewallet");
  const bdoAcc = accounts.find((a) => a.account_type === "bank_checking");
  if (!cashDrawerAcc || !gcashAcc || !bdoAcc) {
    throw new Error("Missing one or more Dagupan accounts (cash_drawer / ewallet / bank_checking)");
  }

  const catByName = new Map(categories.map((c) => [c.category_name, c]));
  const salesCat = catByName.get("POS Retail Sales");
  if (!salesCat) throw new Error("Missing category POS Retail Sales");

  // Build deduplication sets
  const seenOrderTracking = new Set(existingOrders.map((o) => o.tracking_number).filter(Boolean));
  const seenOrderNumber = new Set(existingOrders.map((o) => o.order_number).filter(Boolean));
  const seenTxNo = new Set(existingCashTx.map((t) => t.transaction_no).filter(Boolean));
  const seenTxRef = new Set(existingCashTx.map((t) => t.reference_no).filter(Boolean));
  const seenTxFp = new Set(
    existingCashTx.map((t) => `${t.cash_account_id}|${t.flow_type}|${round2(t.amount).toFixed(2)}|${epochKey(t.created_at)}`),
  );
  const seenReconDays = new Set(existingRecons.map((r) => `${r.cash_account_id}|${phtDateOf(r.shift_opened_at)}`));

  // Next sequential CSV-DEC26-DRW number
  let maxDrwSeq = 0;
  for (const t of existingCashTx) {
    const m = String(t.transaction_no || "").match(/^CSV-DEC26-DRW-(\d+)$/);
    if (m) maxDrwSeq = Math.max(maxDrwSeq, Number(m[1]));
  }

  // Customer lookup maps
  const custByPhone = new Map();
  const custByName = new Map();
  for (const c of customers) {
    const normPhone = normalizePhone(c.contact_number);
    if (normPhone && !custByPhone.has(normPhone)) custByPhone.set(normPhone, c);
    const normName = String(c.name || "").trim().toUpperCase();
    if (normName && c.branch_id === BRANCH_ID && !custByName.has(normName)) custByName.set(normName, c);
  }

  console.log("\nExisting DB state (Dec 1+):");
  console.log(`  POS Cash Drawer 01 balance: PHP ${Number(cashDrawerAcc.current_balance).toFixed(2)}`);
  console.log(`  GCash Merchant balance:     PHP ${Number(gcashAcc.current_balance).toFixed(2)}`);
  console.log(`  BDO Corporate balance:      PHP ${Number(bdoAcc.current_balance).toFixed(2)}`);
  console.log(`  Existing Dec sales_orders:  ${existingOrders.length}`);
  console.log(`  Existing Dec cash_tx:       ${existingCashTx.length} (max DRW seq: ${maxDrwSeq})`);
  console.log(`  Existing Dec recons:        ${existingRecons.length}`);

  console.log("\nDaily Reconciliation Breakdown (2026-12-03 .. 2026-12-16):");
  let skippedPreDec3Orders = 0;
  let skippedPreDec3Ops = 0;
  let skippedDupOrders = 0;
  let skippedDupTx = 0;
  let voidedReceipts = 0;

  for (const r of receipts) {
    if (r.voided) voidedReceipts++;
    else if (r.dateYmd < MIN_IMPORT_DATE) skippedPreDec3Orders++;
  }
  for (const op of drawerRows) {
    if (op.dateYmd < MIN_IMPORT_DATE && !isShiftOpening(op.notes, op.amount) && !isShiftClosing(op.notes, op.amount)) {
      skippedPreDec3Ops++;
    }
  }

  const targetDays = dailyModels.filter((d) => d.date >= MIN_IMPORT_DATE);
  const carryovers = [];
  let prevClosedAmount = null;
  const dec2Recon = existingRecons.find((r) => phtDateOf(r.shift_opened_at) === "2026-12-02");
  if (dec2Recon) prevClosedAmount = round2(dec2Recon.actual_amount);

  let syncIdx = 0;
  for (const d of targetDays) {
    if (prevClosedAmount !== null && d.opening !== null) {
      const diff = round2(d.opening - prevClosedAmount);
      if (diff !== 0) {
        syncIdx++;
        const prevDate = new Date(Date.parse(`${d.date}T00:00:00+08:00`) - 86400000 + 8 * 3600000).toISOString().slice(0, 10);
        carryovers.push({
          transaction_no: `CSV-DEC26-SYNC-${String(syncIdx).padStart(2, "0")}`,
          flow_type: diff > 0 ? "inflow" : "outflow",
          amount: Math.abs(diff),
          category_id: catByName.get(diff > 0 ? "Cash Count Overage" : "Cash Count Shortage / Reversal").id,
          created_at: phtToIso(prevDate, "23:59:00"),
          notes: `[CSV-IMPORT-DEC26] Overnight physical carryover sync (${prevClosedAmount.toFixed(2)} -> ${d.opening.toFixed(2)})`,
        });
      }
    }
    if (d.closing !== null) prevClosedAmount = d.closing;

    const statusTag = d.closing === null ? "OPEN" : `Var=${d.variance?.toFixed(2)}`;
    console.log(
      `  ${d.date} | Open=${d.opening?.toFixed(2) ?? "NONE"} | PosCash=+${d.posCash.toFixed(2)} | OpsIn=+${d.cashInOps.toFixed(2)} OpsOut=-${d.cashOutOps.toFixed(2)} | Close=${d.closing?.toFixed(2) ?? "OPEN"} | ${statusTag} | GCash=+${d.posGcash.toFixed(2)} BDO=+${d.posBdo.toFixed(2)} Chq=+${d.posCheque.toFixed(2)}`,
    );
  }

  console.log(`\nOvernight physical carryover syncs detected (${carryovers.length}):`);
  for (const c of carryovers) {
    console.log(`  ${c.transaction_no} [${c.created_at}] ${c.flow_type} PHP ${c.amount.toFixed(2)} — ${c.notes}`);
  }

  // Build operations list for Dec 3-16 using deterministic offset after Dec 1-2 DRW entries
  let preDec3DrwSeq = 0;
  for (const t of existingCashTx) {
    if (Date.parse(t.created_at) < Date.parse("2026-12-02T16:00:00Z")) {
      const m = String(t.transaction_no || "").match(/^CSV-DEC26-DRW-(\d+)$/);
      if (m) preDec3DrwSeq = Math.max(preDec3DrwSeq, Number(m[1]));
    }
  }
  const opsToInsert = [];
  let drwSeq = preDec3DrwSeq;
  for (const d of targetDays) {
    for (const op of d.drawerOps) {
      drwSeq++;
      const cls = classifyDrawerOp(op, catByName);
      const cat = catByName.get(cls.category);
      const flowType = op.amount >= 0 ? "inflow" : "outflow";
      const absAmt = round2(Math.abs(op.amount));
      const fp = `${cashDrawerAcc.id}|${flowType}|${absAmt.toFixed(2)}|${epochKey(op.isoAt)}`;
      const txNo = `CSV-DEC26-DRW-${String(drwSeq).padStart(4, "0")}`;
      const ymdCompact = d.date.replace(/-/g, "");
      const refNo = `DRW-${ymdCompact}-${drwSeq}`;

      if (seenTxNo.has(txNo) || seenTxRef.has(refNo) || seenTxFp.has(fp)) {
        skippedDupTx++;
        continue;
      }

      opsToInsert.push({
        transaction_no: txNo,
        branch_id: BRANCH_ID,
        cash_account_id: cashDrawerAcc.id,
        category_id: cat.id,
        flow_type: flowType,
        amount: absAmt,
        payment_method: "cash",
        reference_no: refNo,
        source_module: cls.source_module,
        status: "completed",
        payee_or_payer: op.notes || cls.category,
        notes: `[CSV-IMPORT-DEC26] ${op.notes}`,
        created_at: op.isoAt,
        is_safe_drop: cls.category === "Drawer Safe Drop Outflow",
        accounting_bucket: cls.accounting_bucket,
        dispatch_vehicle: cls.dispatch_vehicle,
        staff_name: op.staff,
        _categoryName: cls.category,
      });
    }
  }

  console.log(`\nAmbiguous/classified Dec 16 rows check:`);
  for (const o of opsToInsert.filter((x) => x.created_at.startsWith("2026-12-16"))) {
    console.log(`  ${o.created_at} | ${o.flow_type} PHP ${o.amount.toFixed(2)} | "${o.payee_or_payer}" -> ${o._categoryName} (${o.accounting_bucket})`);
  }

  const catCounts = new Map();
  const otherNotes = [];
  for (const o of opsToInsert) {
    catCounts.set(o._categoryName, (catCounts.get(o._categoryName) || 0) + 1);
    if (o._categoryName === "Other Store Expenses") {
      otherNotes.push(`${o.created_at.slice(0, 10)} PHP ${o.amount}: "${o.payee_or_payer}"`);
    }
  }
  console.log(`\nDrawer Category Counts:`, Object.fromEntries(catCounts));
  if (otherNotes.length > 0) {
    console.log(`Other Store Expenses notes (${otherNotes.length}):`, otherNotes);
  }

  // Build carryover rows after dedupe check
  const carryToInsert = carryovers.filter((c) => {
    const fp = `${cashDrawerAcc.id}|${c.flow_type}|${round2(c.amount).toFixed(2)}|${epochKey(c.created_at)}`;
    if (seenTxNo.has(c.transaction_no) || seenTxFp.has(fp)) {
      skippedDupTx++;
      return false;
    }
    return true;
  }).map((c) => ({
    transaction_no: c.transaction_no,
    branch_id: BRANCH_ID,
    cash_account_id: cashDrawerAcc.id,
    category_id: c.category_id,
    flow_type: c.flow_type,
    amount: c.amount,
    payment_method: "cash",
    reference_no: c.transaction_no,
    source_module: "manual",
    status: "completed",
    payee_or_payer: "Qashier Overnight Balance Sync",
    notes: c.notes,
    created_at: c.created_at,
    is_safe_drop: false,
    accounting_bucket: "treasury_transfer",
    dispatch_vehicle: null,
    staff_name: "JAPA Pearly",
  }));

  // Prepare sales orders & POS payment legs
  const targetReceipts = receipts.filter((r) => !r.voided && r.dateYmd >= MIN_IMPORT_DATE);
  const ordersToInsert = [];
  for (const rec of targetReceipts) {
    const orderNo = `XLSX-DEC26-${rec.txNo}`;
    if (seenOrderTracking.has(rec.txNo) || seenOrderNumber.has(orderNo)) {
      skippedDupOrders++;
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
        order_number: orderNo,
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

  // Reconciliations to insert (closed days Dec 3-15 only)
  const reconsToInsert = [];
  for (const d of targetDays) {
    if (d.closing === null || d.opening === null) continue;
    if (seenReconDays.has(`${cashDrawerAcc.id}|${d.date}`)) continue;
    if (d.variance !== 0) {
      throw new Error(`Refusing non-zero shift variance on ${d.date}: variance=${d.variance}`);
    }
    reconsToInsert.push({
      branch_id: BRANCH_ID,
      cash_account_id: cashDrawerAcc.id,
      shift_opened_at: d.shiftOpenedAt,
      shift_closed_at: d.shiftClosedAt,
      opening_balance: d.opening,
      total_inflows: d.totalInflows,
      total_outflows: d.totalOutflows,
      expected_amount: d.expectedClosing,
      actual_amount: d.closing,
      variance_reason: "[CSV-IMPORT-DEC26] Verified Balanced",
      status: "approved",
    });
  }

  // Projected balance deltas across all Dec 3-16 pending inserts
  let deltaDrawer = 0;
  let deltaGcash = 0;
  let deltaBdo = 0;
  let posLegsCount = 0;

  for (const op of opsToInsert) {
    deltaDrawer += op.flow_type === "inflow" ? op.amount : -op.amount;
  }
  for (const c of carryToInsert) {
    deltaDrawer += c.flow_type === "inflow" ? c.amount : -c.amount;
  }
  for (const ord of ordersToInsert) {
    for (let idx = 0; idx < ord.splits.length; idx++) {
      posLegsCount++;
      const sp = ord.splits[idx];
      if (sp.methodKey === "cash") deltaDrawer += sp.amount;
      else if (sp.methodKey === "gcash") deltaGcash += sp.amount;
      else if (sp.methodKey === "bdo" || sp.methodKey === "cheque") deltaBdo += sp.amount;
    }
  }

  const projDrawer = round2(Number(cashDrawerAcc.current_balance) + deltaDrawer);
  const projGcash = round2(Number(gcashAcc.current_balance) + deltaGcash);
  const projBdo = round2(Number(bdoAcc.current_balance) + deltaBdo);

  console.log("\nImport Plan Summary:");
  console.log(`  Skipped Dec 1-2 orders:          ${skippedPreDec3Orders} (voided excluded: ${voidedReceipts})`);
  console.log(`  Skipped Dec 1-2 drawer ops:      ${skippedPreDec3Ops}`);
  console.log(`  Skipped DB duplicate orders/tx:  ${skippedDupOrders} orders / ${skippedDupTx} cash_tx`);
  console.log(`  New sales_orders (Dec 3-16):     ${ordersToInsert.length}`);
  console.log(`  New POS cash_transactions:       ${posLegsCount}`);
  console.log(`  New Drawer OpEx/Transfers:       ${opsToInsert.length}`);
  console.log(`  New Carryover Sync rows:         ${carryToInsert.length}`);
  console.log(`  New Cash Reconciliations:        ${reconsToInsert.length} (Dec 3–15 approved, Dec 16 open)`);
  console.log("\nProjected Post-Import Balances:");
  console.log(`  POS Cash Drawer 01: PHP ${Number(cashDrawerAcc.current_balance).toFixed(2)} -> PHP ${projDrawer.toFixed(2)} (Delta ${deltaDrawer >= 0 ? "+" : ""}${deltaDrawer.toFixed(2)})`);
  console.log(`  GCash Merchant:     PHP ${Number(gcashAcc.current_balance).toFixed(2)} -> PHP ${projGcash.toFixed(2)} (Delta +${deltaGcash.toFixed(2)})`);
  console.log(`  BDO Checking:       PHP ${Number(bdoAcc.current_balance).toFixed(2)} -> PHP ${projBdo.toFixed(2)} (Delta +${deltaBdo.toFixed(2)})`);

  if (DRY_RUN) {
    console.log("\n[DRY-RUN COMPLETE] Zero database writes performed.\n");
    return;
  }

  // 1. Resolve / upsert customers & track CRM increments
  const custIncrements = new Map();
  const newCustomerOrders = new Map();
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
      createdCustomers++;
    }

    item.orderPayload.customer_id = match.id;
    const prevInc = custIncrements.get(match.id) || { count: 0, spent: 0, latestAt: match.last_order_date || "" };
    prevInc.count += 1;
    prevInc.spent = round2(prevInc.spent + item.rec.receiptTotal);
    if (!prevInc.latestAt || Date.parse(item.rec.isoAt) > Date.parse(prevInc.latestAt)) {
      prevInc.latestAt = item.rec.isoAt;
    }
    custIncrements.set(match.id, prevInc);
    newCustomerOrders.set(match.id, match);
  }

  // 2. Insert sales_orders + sales_order_items + POS payment cash_transactions
  let insertedOrdersCount = 0;
  let insertedItemsCount = 0;
  let insertedPosTxCount = 0;

  for (const item of ordersToInsert) {
    const [insertedOrder] = await sbFetch("sales_orders", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify(item.orderPayload),
    });
    insertedOrdersCount++;

    const linePayloads = item.rec.items.map((it) => ({
      sales_order_id: insertedOrder.id,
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
      await sbFetch("sales_order_items", {
        method: "POST",
        body: JSON.stringify(linePayloads),
      });
      insertedItemsCount += linePayloads.length;
    }

    const posTxPayloads = [];
    const itemSummary = Array.from(new Set(item.rec.items.map((i) => i.item_name))).slice(0, 3).join(", ");
    for (let idx = 0; idx < item.splits.length; idx++) {
      const sp = item.splits[idx];
      const txNo = `XLSX-DEC26-${item.rec.txNo}-${idx + 1}`;
      const accountId =
        sp.methodKey === "cash"
          ? cashDrawerAcc.id
          : sp.methodKey === "gcash"
            ? gcashAcc.id
            : bdoAcc.id;
      const method =
        sp.methodKey === "cash"
          ? "cash"
          : sp.methodKey === "gcash"
            ? "ewallet"
            : sp.methodKey === "bdo"
              ? "bank_transfer"
              : "check";
      const label =
        sp.methodKey === "cash"
          ? "Cash"
          : sp.methodKey === "gcash"
            ? "Gcash"
            : sp.methodKey === "bdo"
              ? "BDO"
              : "Cheque";

      const fp = `${accountId}|inflow|${round2(sp.amount).toFixed(2)}|${epochKey(item.rec.isoAt)}`;
      if (seenTxNo.has(txNo) || seenTxFp.has(fp)) {
        continue;
      }

      posTxPayloads.push({
        transaction_no: txNo,
        branch_id: BRANCH_ID,
        cash_account_id: accountId,
        category_id: salesCat.id,
        flow_type: "inflow",
        amount: sp.amount,
        payment_method: method,
        reference_no: item.rec.txNo,
        source_module: "pos",
        status: "completed",
        payee_or_payer: item.rec.customerName || "WALK-IN",
        notes: `[DEC26 EXCEL] ${itemSummary} (${label})`,
        created_at: item.rec.isoAt,
        is_safe_drop: false,
        accounting_bucket: "operating_inflow",
        sales_order_id: insertedOrder.id,
        staff_name: item.rec.staff,
      });
    }

    if (posTxPayloads.length > 0) {
      await sbFetch("cash_transactions", {
        method: "POST",
        body: JSON.stringify(posTxPayloads),
      });
      insertedPosTxCount += posTxPayloads.length;
    }
  }

  // 3. Insert drawer OpEx/Transfers & Overnight Carryovers (uniform keys per table batch)
  const cleanOps = opsToInsert.map(({ _categoryName, ...rest }) => rest);
  if (cleanOps.length > 0) {
    for (let i = 0; i < cleanOps.length; i += 50) {
      await sbFetch("cash_transactions", {
        method: "POST",
        body: JSON.stringify(cleanOps.slice(i, i + 50)),
      });
    }
  }
  if (carryToInsert.length > 0) {
    await sbFetch("cash_transactions", {
      method: "POST",
      body: JSON.stringify(carryToInsert),
    });
  }

  // 4. Insert cash_reconciliations (Dec 3–15 approved)
  if (reconsToInsert.length > 0) {
    await sbFetch("cash_reconciliations", {
      method: "POST",
      body: JSON.stringify(reconsToInsert),
    });
  }

  // 5. Recompute & sync CRM customer rollups idempotently from sales_orders for all Dec 3–16 customers
  const dec316OrdersWithCust = await sbFetchAll(
    "sales_orders",
    "customer_id",
    "created_at=gte.2026-12-02T16:00:00Z&customer_id=not.is.null",
  );
  const touchedCustIds = Array.from(new Set(dec316OrdersWithCust.map((r) => r.customer_id)));
  const custById = new Map(customers.map((c) => [c.id, c]));
  // Refresh any newly created customers
  if (createdCustomers > 0) {
    for (const [cid, cObj] of newCustomerOrders.entries()) {
      custById.set(cid, cObj);
    }
  }

  let updatedCustomers = 0;
  for (let i = 0; i < touchedCustIds.length; i += 40) {
    const idChunk = touchedCustIds.slice(i, i + 40);
    const idList = idChunk.join(",");
    const allCustOrders = await sbFetchAll(
      "sales_orders",
      "customer_id,total_amount,created_at",
      `customer_id=in.(${idList})`,
    );
    const aggMap = new Map();
    for (const o of allCustOrders) {
      const cur = aggMap.get(o.customer_id) || { count: 0, spent: 0, latestAt: "" };
      cur.count += 1;
      cur.spent = round2(cur.spent + Number(o.total_amount || 0));
      if (!cur.latestAt || Date.parse(o.created_at) > Date.parse(cur.latestAt)) {
        cur.latestAt = o.created_at;
      }
      aggMap.set(o.customer_id, cur);
    }

    for (const cid of idChunk) {
      const agg = aggMap.get(cid);
      if (!agg) continue;
      const base = custById.get(cid);
      const newTier = computeLoyaltyTier(agg.spent, agg.count, base?.loyalty_tier);
      const latestMs = Date.parse(agg.latestAt || "");
      const baseLatestMs = Date.parse(base?.last_order_date || "");
      const sameLastDate = Number.isNaN(latestMs) || (!Number.isNaN(baseLatestMs) && baseLatestMs >= latestMs);
      if (
        base &&
        Number(base.total_orders || 0) === agg.count &&
        round2(Number(base.total_spent || 0)) === agg.spent &&
        sameLastDate &&
        base.loyalty_tier === newTier
      ) {
        continue;
      }
      await sbFetch(`customers?id=eq.${cid}`, {
        method: "PATCH",
        body: JSON.stringify({
          total_orders: agg.count,
          total_spent: agg.spent,
          last_order_date: agg.latestAt,
          loyalty_tier: newTier,
        }),
      });
      updatedCustomers++;
    }
  }

  console.log("\nLive Execution Complete:");
  console.log(`  sales_orders inserted:         ${insertedOrdersCount}`);
  console.log(`  sales_order_items inserted:    ${insertedItemsCount}`);
  console.log(`  POS cash_transactions:         ${insertedPosTxCount}`);
  console.log(`  Drawer OpEx/Sync cash_tx:      ${cleanOps.length + carryToInsert.length}`);
  console.log(`  cash_reconciliations inserted: ${reconsToInsert.length}`);
  console.log(`  Customers created / updated:   ${createdCustomers} / ${updatedCustomers}`);
}

main().catch((err) => {
  console.error("\n[ERROR]", err);
  process.exit(1);
});
