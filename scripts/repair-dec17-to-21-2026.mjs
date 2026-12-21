import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import ts from 'typescript'

const require = createRequire(import.meta.url)

const DRY_RUN = process.argv.includes('--dry-run')
const BRANCH_ID = 'dagupan_main'
const BRANCH_LABEL = 'JAPA Dagupan (Main Branch)'
const CHECK_DIR = path.join(process.cwd(), 'excel', 'Check_This')

function loadEnv() {
  const envPath = path.join(process.cwd(), '.env.local')
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq === -1) continue
    const key = trimmed.slice(0, eq).trim()
    const val = trimmed.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '')
    if (!process.env[key]) process.env[key] = val
  }
}

function loadTs(relPath, cache = {}) {
  const full = path.resolve(relPath)
  if (cache[full]) return cache[full].exports
  const src = fs.readFileSync(full, 'utf8')
  const transpiled = ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText
  const mod = { exports: {} }
  cache[full] = mod
  const localReq = (id) => {
    if (id.startsWith('.')) {
      const target = path.resolve(path.dirname(full), id.endsWith('.ts') ? id : `${id}.ts`)
      return loadTs(target, cache)
    }
    return require(id)
  }
  new Function('require', 'module', 'exports', transpiled)(localReq, mod, mod.exports)
  return mod.exports
}

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100
}

function sbHeaders(extra = {}) {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  return { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', ...extra }
}

async function sbFetch(relPath, init = {}) {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL.replace(/\/+$/, '')
  const res = await fetch(`${base}/rest/v1/${relPath}`, { ...init, headers: sbHeaders(init.headers || {}) })
  const text = await res.text()
  let data = null
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    data = text
  }
  if (!res.ok) throw new Error(`Supabase ${init.method || 'GET'} ${relPath} (${res.status}): ${JSON.stringify(data)}`)
  return data
}

async function sbFetchAll(table, select, filter = '', pageSize = 1000) {
  const out = []
  let offset = 0
  while (true) {
    const chunk = await sbFetch(`${table}?select=${encodeURIComponent(select)}${filter ? `&${filter}` : ''}&limit=${pageSize}&offset=${offset}`)
    if (!Array.isArray(chunk) || chunk.length === 0) break
    out.push(...chunk)
    if (chunk.length < pageSize) break
    offset += pageSize
  }
  return out
}

async function main() {
  loadEnv()
  console.log(`\n=== Repair Dec 17-21 Live ERP Data [${DRY_RUN ? 'DRY-RUN' : 'LIVE EXECUTE'}] ===\n`)

  const { parseQashierTransactionsXlsx } = loadTs('lib/cashflow/qashier-xlsx-parser.ts')
  const x1 = await parseQashierTransactionsXlsx(fs.readFileSync(path.join(CHECK_DIR, 'Transaction Details (JAPA GLOBAL DAGUPAN) (1).xlsx')))
  const x2 = await parseQashierTransactionsXlsx(fs.readFileSync(path.join(CHECK_DIR, 'Transaction Details (JAPA GLOBAL DAGUPAN) (2).xlsx')))
  const receiptByNo = new Map([...x2.receipts, ...x1.receipts].map((r) => [r.receiptNo, r]))

  const [accounts, categories, orders, txs, items] = await Promise.all([
    sbFetchAll('cash_accounts', 'id,account_type,account_name,current_balance', `branch_id=eq.${BRANCH_ID}&is_archived=eq.false`),
    sbFetchAll('cash_categories', 'id,category_name,accounting_bucket'),
    sbFetchAll('sales_orders', 'id,order_number,tracking_number,total_amount,subtotal_before_discount,discount_amount,payment_status,order_status,fulfillment_type,fulfillment_status,payment_terms,customer_notes,created_at', `branch=eq.${encodeURIComponent(BRANCH_LABEL)}&created_at=gte.2026-12-16T16:00:00Z`),
    sbFetchAll('cash_transactions', 'id,transaction_no,cash_account_id,category_id,flow_type,accounting_bucket,amount,sales_order_id,reference_no,source_module,staff_name,payee_or_payer,dispatch_vehicle,notes,created_at', `branch_id=eq.${BRANCH_ID}&created_at=gte.2026-12-16T16:00:00Z`),
    sbFetchAll('sales_order_items', 'id,sales_order_id,item_name,sku,quantity,unit_price,discount_amount,subtotal,created_at', 'created_at=gte.2026-12-16T16:00:00Z'),
  ])

  const drawerAcc = accounts.find((a) => a.account_type === 'cash_drawer')
  const catByName = new Map(categories.map((c) => [c.category_name, c]))
  const txByNo = new Map(txs.map((t) => [t.transaction_no, t]))
  const skipOrderNos = new Set(['POS-1712202616053230', 'POS-1712202616114320']) // Already clean from Dec 17 morning script

  // 1. Identify bogus rows to delete
  const toDelete = ['ADJ-20261218-01', 'CSH-20261221-0001'].map((no) => txByNo.get(no)).filter(Boolean)
  console.log(`1. Bogus rows to DELETE (${toDelete.length}):`)
  for (const r of toDelete) console.log(`   - ${r.transaction_no} (${r.flow_type} ₱${r.amount}) "${r.notes}"`)

  // 2. Identify tiny Dec 21 opening carryover (45,628.08 - 45,628.03 = +0.05)
  const hasAdj21 = txByNo.has('ADJ-20261221-01')
  console.log(`2. Insert ADJ-20261221-01 (+₱0.05 Dec 19 close -> Dec 21 opening): ${hasAdj21 ? 'SKIP (already exists)' : 'YES'}`)

  // 3. Identify misclassified drawer rows to PATCH
  const patches = [
    {
      no: 'CSH-20261218-0004',
      label: 'DEPOSOIT BDO BDEE -> BDO Bank Deposit Out (treasury_transfer)',
      body: {
        category_id: catByName.get('BDO Bank Deposit Out').id,
        accounting_bucket: 'treasury_transfer',
        source_module: 'transfer',
      },
    },
    {
      no: 'CSH-20261219-0011',
      label: 'LABOR LYCA AT SISTER -> Staff Cash Advance / Payroll',
      body: {
        category_id: catByName.get('Staff Cash Advance / Payroll').id,
        accounting_bucket: 'operating_outflow',
        source_module: 'payroll',
        staff_name: 'LYCA AT SISTER',
        payee_or_payer: 'LYCA AT SISTER',
      },
    },
    {
      no: 'CSH-20261219-0010',
      label: 'CHEESE -> Staff Meal & Emergency Allowance',
      body: {
        category_id: catByName.get('Staff Meal & Emergency Allowance').id,
        accounting_bucket: 'operating_outflow',
        source_module: 'opex',
      },
    },
    {
      no: 'CSH-20261219-0002',
      label: 'Clean RJ GALZOTE staff_name & payee_or_payer',
      body: {
        staff_name: 'RJ GALZOTE',
        payee_or_payer: 'RJ GALZOTE',
      },
    },
    {
      no: 'CSH-20261221-0003',
      label: 'SF FIVESTAR dispatch_vehicle -> bus',
      body: {
        dispatch_vehicle: 'bus',
      },
    },
    {
      no: 'CSH-20261221-0004',
      label: 'CASH TO YANYAN -> Other Store Expenses (matches Dec 5/10/16 convention)',
      body: {
        category_id: catByName.get('Other Store Expenses').id,
        accounting_bucket: 'operating_outflow',
        source_module: 'opex',
      },
    },
  ].filter((p) => txByNo.has(p.no))

  console.log(`3. Drawer rows to PATCH (${patches.length}):`)
  for (const p of patches) console.log(`   - ${p.no}: ${p.label}`)

  // 4. Identify sales_orders + sales_order_items + POS cash_tx notes to repair
  const targetOrders = orders.filter((o) => !skipOrderNos.has(o.order_number) && receiptByNo.has(String(o.tracking_number || o.order_number).replace(/^POS-/i, '')))
  const itemsToReplaceCount = targetOrders.reduce((s, o) => s + (receiptByNo.get(String(o.tracking_number || o.order_number).replace(/^POS-/i, ''))?.items.length || 0), 0)
  const dpResetCount = targetOrders.filter((o) => o.payment_status !== 'Paid' || o.order_status !== 'Confirmed').length
  console.log(`4. Sales orders to repair: ${targetOrders.length} orders, ${itemsToReplaceCount} clean line items, ${dpResetCount} DP status resets -> Paid/Confirmed`)

  // Projected drawer balance
  let projectedDelta = 0
  for (const r of toDelete) projectedDelta += r.flow_type === 'inflow' ? -Number(r.amount) : Number(r.amount)
  if (!hasAdj21) projectedDelta += 0.05
  console.log(`\nProjected POS Cash Drawer 01 balance: ₱${Number(drawerAcc.current_balance).toFixed(2)} -> ₱${round2(Number(drawerAcc.current_balance) + projectedDelta).toFixed(2)} (expected: ₱1393.08)\n`)

  if (DRY_RUN) {
    console.log('[DRY-RUN COMPLETE] Zero database writes performed.\n')
    return
  }

  // Execute 1: Delete bogus rows
  for (const r of toDelete) {
    await sbFetch(`cash_transactions?id=eq.${r.id}`, { method: 'DELETE' })
    console.log(`  [DELETED] ${r.transaction_no}`)
  }

  // Execute 2: Insert ADJ-20261221-01 (+0.05)
  if (!hasAdj21) {
    const overCat = catByName.get('Cash Count Overage')
    await sbFetch('cash_transactions', {
      method: 'POST',
      body: JSON.stringify({
        transaction_no: 'ADJ-20261221-01',
        branch_id: BRANCH_ID,
        cash_account_id: drawerAcc.id,
        category_id: overCat.id,
        flow_type: 'inflow',
        accounting_bucket: 'treasury_transfer',
        sales_order_id: null,
        dispatch_vehicle: null,
        staff_name: 'ERP Auto-Reconcile',
        amount: 0.05,
        payment_method: 'cash',
        reference_no: 'ADJ-20261221-01',
        source_module: 'manual',
        status: 'completed',
        payee_or_payer: 'Overnight carryover sync (2026-12-21)',
        notes: '[REPAIR-DEC26] Aligns Dec 19 close (45628.03) to Dec 21 physical opening (45628.08)',
        is_safe_drop: false,
        created_at: '2026-12-21T09:36:18+08:00',
      }),
    })
    console.log('  [INSERTED] ADJ-20261221-01 (+₱0.05)')
  }

  // Execute 3: Patch misclassified drawer rows
  for (const p of patches) {
    await sbFetch(`cash_transactions?id=eq.${txByNo.get(p.no).id}`, {
      method: 'PATCH',
      body: JSON.stringify(p.body),
    })
    console.log(`  [PATCHED] ${p.no}`)
  }

  // Execute 4: Repair sales_orders, replace sales_order_items, update POS cash_transactions.notes
  const posTxByOrderId = new Map()
  for (const t of txs) {
    if (!t.sales_order_id) continue
    const arr = posTxByOrderId.get(t.sales_order_id) || []
    arr.push(t)
    posTxByOrderId.set(t.sales_order_id, arr)
  }

  let replacedItems = 0
  let updatedPosTxNotes = 0
  for (const o of targetOrders) {
    const rcptNo = String(o.tracking_number || o.order_number).replace(/^POS-/i, '')
    const rec = receiptByNo.get(rcptNo)
    const itemSummary = Array.from(new Set(rec.items.map((it) => it.itemName))).slice(0, 3).join(', ')
    const staffShort = rec.staffName.replace(/^JAPA\s+/i, '')
    const extraNote = [rec.dollarDiscountNote, rec.transactionNote].filter(Boolean).join(' · ')
    const tagMatch = String(o.customer_notes || '').match(/^\[(POS-IMPORT-\d+|QASHIER-STAGING|DEC26)/)
    const tag = tagMatch ? tagMatch[1] : 'POS-IMPORT'

    await sbFetch(`sales_orders?id=eq.${o.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        subtotal_before_discount: round2(rec.subtotalBeforeDiscount || rec.receiptTotal),
        discount_amount: round2(rec.discountAmount || 0),
        payment_status: 'Paid',
        order_status: 'Confirmed',
        fulfillment_type: 'walk_in',
        fulfillment_status: 'handed_over',
        payment_terms: 'full_payment',
        customer_notes: `[${tag} ${staffShort}] ${itemSummary}${extraNote ? ` | ${extraNote}` : ''}`,
      }),
    })

    // Replace corrupted sales_order_items for this order
    await sbFetch(`sales_order_items?sales_order_id=eq.${o.id}`, { method: 'DELETE' })
    const cleanLines = rec.items.map((it) => ({
      sales_order_id: o.id,
      product_id: null,
      sku: it.sku || null,
      item_name: it.itemName,
      quantity: it.quantity,
      unit_price: round2(it.unitPrice),
      discount_amount: round2(it.discountAmount),
      subtotal: round2(it.subtotal),
      created_at: rec.isoTimestamp,
    }))
    if (cleanLines.length > 0) {
      await sbFetch('sales_order_items', { method: 'POST', body: JSON.stringify(cleanLines) })
      replacedItems += cleanLines.length
    }

    // Update linked POS cash_transactions.notes
    for (const linkedTx of posTxByOrderId.get(o.id) || []) {
      const payLabelMatch = String(linkedTx.notes || '').match(/\(([^)]+)\)\s*$/)
      const payLabel = payLabelMatch ? payLabelMatch[1] : linkedTx.payment_method
      await sbFetch(`cash_transactions?id=eq.${linkedTx.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ notes: `[${tag}] ${itemSummary} (${payLabel})` }),
      })
      updatedPosTxNotes++
    }
  }

  // Final verification read
  const [finalAccs, finalItems] = await Promise.all([
    sbFetchAll('cash_accounts', 'account_name,account_type,current_balance', `branch_id=eq.${BRANCH_ID}&is_archived=eq.false`),
    sbFetchAll('sales_order_items', 'item_name', 'created_at=gte.2026-12-16T16:00:00Z'),
  ])
  const stillBad = finalItems.filter((it) => !it.item_name || it.item_name === 'POS Item' || it.item_name.startsWith(' ('))

  console.log(`\n=== LIVE REPAIR COMPLETE ===`)
  console.log(`  Orders repaired: ${targetOrders.length} | Clean line items written: ${replacedItems} | POS tx notes updated: ${updatedPosTxNotes}`)
  console.log(`  Remaining bad/blank item_name rows (Dec 17+): ${stillBad.length} of ${finalItems.length}`)
  for (const a of finalAccs) {
    if (['cash_drawer', 'ewallet', 'bank_checking'].includes(a.account_type)) {
      console.log(`  ${a.account_name}: ₱${Number(a.current_balance).toFixed(2)}`)
    }
  }
}

main().catch((err) => {
  console.error('\n[ERROR]', err)
  process.exit(1)
})
