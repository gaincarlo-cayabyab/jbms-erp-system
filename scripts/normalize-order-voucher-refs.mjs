import fs from "node:fs";
import path from "node:path";

const ENV_PATH = path.join(process.cwd(), ".env.local");
const DRY_RUN = process.argv.includes("--dry-run");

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

function phtDateCompact(isoStr) {
  const ms = Date.parse(isoStr);
  if (Number.isNaN(ms)) return "00000000";
  return new Date(ms + 8 * 3600 * 1000).toISOString().slice(0, 10).replace(/-/g, "");
}

function isLegacyOrderNo(ordNo) {
  return /^(?:CSV|XLSX)-/i.test(String(ordNo || "").trim());
}

function isLegacyTxNo(txNo) {
  return /^(?:CSV|XLSX)-/i.test(String(txNo || "").trim());
}

async function main() {
  loadEnv();
  console.log(`\n=== JBMS ERP Reference Normalization [${DRY_RUN ? "DRY-RUN" : "LIVE EXECUTE"}] ===\n`);

  const [accountsBefore, orders, txs] = await Promise.all([
    sbFetchAll("cash_accounts", "id,account_name,current_balance", "is_archived=eq.false"),
    sbFetchAll("sales_orders", "id,order_number,tracking_number,created_at"),
    sbFetchAll("cash_transactions", "id,transaction_no,reference_no,source_module,sales_order_id,created_at"),
  ]);

  const orderById = new Map(orders.map((o) => [o.id, o]));
  const desiredOrderNoById = new Map();
  const seenOrderNos = new Set();

  // 1. Plan clean sales_orders.order_number values: POS-<tracking_number>
  const orderUpdates = [];
  for (const o of orders) {
    const curNo = String(o.order_number || "").trim();
    const tracking = String(o.tracking_number || "").trim();
    let targetNo = curNo;
    if (isLegacyOrderNo(curNo) && /^\d{10,}$/.test(tracking)) {
      targetNo = `POS-${tracking}`;
    }
    if (seenOrderNos.has(targetNo)) {
      throw new Error(`Collision detected for sales_orders.order_number: ${targetNo}`);
    }
    seenOrderNos.add(targetNo);
    desiredOrderNoById.set(o.id, targetNo);
    if (targetNo !== curNo) {
      orderUpdates.push({ id: o.id, oldNo: curNo, newNo: targetNo });
    }
  }

  // Group POS transactions by sales_order_id deterministically for split payments
  const posTxByOrderId = new Map();
  for (const t of txs) {
    if (t.source_module === "pos" && t.sales_order_id) {
      if (!posTxByOrderId.has(t.sales_order_id)) posTxByOrderId.set(t.sales_order_id, []);
      posTxByOrderId.get(t.sales_order_id).push(t);
    }
  }
  for (const list of posTxByOrderId.values()) {
    list.sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at) || String(a.id).localeCompare(String(b.id)));
  }

  // 2. Plan clean cash_transactions.transaction_no + reference_no
  const txUpdates = [];
  const seenTxNos = new Set();
  for (const t of txs) {
    const curTxNo = String(t.transaction_no || "").trim();
    const curRef = t.reference_no ? String(t.reference_no).trim() : null;
    let newTxNo = curTxNo;
    let newRef = curRef;

    if (t.source_module === "pos" && t.sales_order_id) {
      const parentOrd = orderById.get(t.sales_order_id);
      const cleanOrderNo = desiredOrderNoById.get(t.sales_order_id);
      const tracking = String(parentOrd?.tracking_number || "").trim();
      if (cleanOrderNo && cleanOrderNo.startsWith("POS-") && tracking) {
        const siblings = posTxByOrderId.get(t.sales_order_id) || [t];
        const idx = siblings.findIndex((x) => x.id === t.id);
        newTxNo = siblings.length > 1 ? `POS-${tracking}-${idx + 1}` : `POS-${tracking}`;
        newRef = cleanOrderNo;
      }
    } else if (isLegacyTxNo(curTxNo)) {
      const ymd = phtDateCompact(t.created_at);
      const mDrw = curTxNo.match(/^CSV-[A-Z0-9]+-DRW-(\d+)$/i);
      const mSync = curTxNo.match(/^CSV-[A-Z0-9]+-SYNC-(\d+)$/i);
      const mOpen = curTxNo.match(/^CSV-[A-Z0-9]+-OPEN-(\d+)$/i);
      const mClose = curTxNo.match(/^CSV-[A-Z0-9]+-CLOSE-(\d+)$/i);

      if (mDrw) {
        const seq = mDrw[1].padStart(4, "0");
        newTxNo = `CSH-${ymd}-${seq}`;
        newRef = `CSH-${ymd}-${seq}`;
      } else if (mSync) {
        const seq = mSync[1].padStart(2, "0");
        newTxNo = `ADJ-${ymd}-${seq}`;
        newRef = `ADJ-${ymd}-${seq}`;
      } else if (mOpen) {
        newTxNo = `FLT-${ymd}-OPEN-${mOpen[1].padStart(2, "0")}`;
        newRef = `FLT-${ymd}-OPEN`;
      } else if (mClose) {
        newTxNo = `FLT-${ymd}-CLOSE-${mClose[1].padStart(2, "0")}`;
        newRef = `FLT-${ymd}-CLOSE`;
      }
    }

    if (seenTxNos.has(newTxNo)) {
      throw new Error(`Collision detected for cash_transactions.transaction_no: ${newTxNo}`);
    }
    seenTxNos.add(newTxNo);
    if (newTxNo !== curTxNo || newRef !== curRef) {
      txUpdates.push({ id: t.id, oldTxNo: curTxNo, newTxNo, oldRef: curRef, newRef });
    }
  }

  console.log(`Total sales_orders scanned:      ${orders.length}`);
  console.log(`Planned sales_orders updates:    ${orderUpdates.length}`);
  console.log(`Sample sales_orders changes:     `, JSON.stringify(orderUpdates.slice(0, 4)));
  console.log(`Total cash_transactions scanned: ${txs.length}`);
  console.log(`Planned cash_tx updates:         ${txUpdates.length}`);
  console.log(`Sample cash_tx changes:          `, JSON.stringify(txUpdates.filter((x) => x.newTxNo.startsWith("POS-")).slice(0, 3).concat(txUpdates.filter((x) => !x.newTxNo.startsWith("POS-")).slice(0, 3))));

  if (DRY_RUN) {
    console.log("\n[DRY-RUN COMPLETE] Zero collisions found. Zero database writes performed.\n");
    return;
  }

  // Execute concurrently in bounded worker batches (15 concurrent requests)
  async function runPool(items, concurrency, fn) {
    let idx = 0;
    async function worker() {
      while (idx < items.length) {
        const myIdx = idx++;
        await fn(items[myIdx], myIdx);
      }
    }
    await Promise.all(Array.from({ length: Math.min(concurrency, Math.max(1, items.length)) }, worker));
  }

  await runPool(orderUpdates, 15, async (u) => {
    await sbFetch(`sales_orders?id=eq.${u.id}`, {
      method: "PATCH",
      body: JSON.stringify({ order_number: u.newNo }),
    });
  });

  await runPool(txUpdates, 15, async (u) => {
    await sbFetch(`cash_transactions?id=eq.${u.id}`, {
      method: "PATCH",
      body: JSON.stringify({ transaction_no: u.newTxNo, reference_no: u.newRef }),
    });
  });

  const accountsAfter = await sbFetchAll("cash_accounts", "id,account_name,current_balance", "is_archived=eq.false");
  const balBefore = new Map(accountsBefore.map((a) => [a.id, Number(a.current_balance)]));
  const balanceDrift = accountsAfter.filter((a) => Math.abs(Number(a.current_balance) - (balBefore.get(a.id) ?? 0)) > 0.001);

  console.log("\nNormalization Complete:");
  console.log(`  sales_orders updated:      ${orderUpdates.length}`);
  console.log(`  cash_transactions updated: ${txUpdates.length}`);
  console.log(`  Account balance drift:     ${balanceDrift.length} (must be 0)`);
  if (balanceDrift.length > 0) {
    throw new Error(`Unexpected account balance drift: ${JSON.stringify(balanceDrift)}`);
  }
}

main().catch((err) => {
  console.error("\n[ERROR]", err);
  process.exit(1);
});
