import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const ROOT = path.resolve(__dirname, '..')

function loadEnv() {
  const raw = fs.readFileSync(path.join(ROOT, '.env.local'), 'utf8')
  const url = raw.match(/^NEXT_PUBLIC_SUPABASE_URL=(.+)$/m)[1].trim().replace(/\/+$/, '')
  const key = raw.match(/^NEXT_PUBLIC_SUPABASE_ANON_KEY=(.+)$/m)[1].trim()
  return { url, key }
}

function parseCSVLine(line) {
  const res = []
  let cur = '', inQ = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (ch === '"') {
      if (inQ && line[i + 1] === '"') { cur += '"'; i++ }
      else inQ = !inQ
    } else if (ch === ',' && !inQ) {
      res.push(cur.trim()); cur = ''
    } else cur += ch
  }
  res.push(cur.trim())
  return res
}

function toIsoDateAndTimestamp(ddmmyyyy, timeStr) {
  const [dd, mm, yyyy] = ddmmyyyy.split('/').map((x) => x.padStart(2, '0'))
  const date = `${yyyy}-${mm}-${dd}`
  const parts = (timeStr || '08:00:00').split(':')
  const hh = (parts[0] || '08').padStart(2, '0')
  const mi = (parts[1] || '00').padStart(2, '0')
  const ss = (parts[2] || '00').padStart(2, '0')
  return { date, isoTimestamp: `${date}T${hh}:${mi}:${ss}+08:00` }
}

function classifyDrawer(notes, amount) {
  const n = (notes || '').toUpperCase()
  const flowType = amount >= 0 ? 'inflow' : 'outflow'

  if (/BEGINNING|BEGGINING|BEG\s*BAL|OPENING/.test(n)) {
    return { entryKind: 'opening_balance', categoryName: 'Register Change Float Addition', accountingBucket: 'treasury_transfer', flowType: 'inflow', sourceModule: 'manual' }
  }
  if (/ENDING|END\s*BAL/.test(n)) {
    return { entryKind: 'closing_balance', categoryName: 'POS Cash Drawer Float Return', accountingBucket: 'treasury_transfer', flowType: 'outflow', sourceModule: 'manual' }
  }
  if (/^OVER\b|\bOVER\b|\bSHORT\b|SHORTAGE|REVERS/.test(n)) {
    return { entryKind: 'transaction', categoryName: amount >= 0 ? 'Cash Count Overage' : 'Cash Count Shortage / Reversal', accountingBucket: 'treasury_transfer', flowType, sourceModule: 'manual' }
  }
  if (/DEPOSIT.*BDO|DEPOSITBDO|DEPOSIT.*BPI|BANK DEPOSIT|BDO DEPOSIT/.test(n) && amount < 0) {
    return { entryKind: 'transaction', categoryName: 'BDO Bank Deposit Out', accountingBucket: 'treasury_transfer', flowType: 'outflow', sourceModule: 'transfer' }
  }
  if (/WITHDRAW|WITHRAW|DOLLAR|FLOAT|ADD.*CASH|CASH.*ADD/.test(n) && amount > 0) {
    return { entryKind: 'transaction', categoryName: 'Bank / Vault Withdrawal In', accountingBucket: 'treasury_transfer', flowType: 'inflow', sourceModule: 'transfer' }
  }
  if (/MAM BEL|MAAM BEL|MA\'AM BEL|MAMM BEL|BELINDA|SIR ARNEL|SIR JERWIN|SIR |TUBOS/.test(n) && amount < 0) {
    return { entryKind: 'transaction', categoryName: 'Owner / Executive Draw', accountingBucket: 'owner_draw', flowType: 'outflow', sourceModule: 'manual' }
  }
  if (/INCENTIVE/.test(n) && amount < 0) {
    return { entryKind: 'transaction', categoryName: 'Staff Performance Incentive', accountingBucket: 'operating_outflow', flowType: 'outflow', extractedStaff: n.replace(/INCENTIVES?/g, '').trim() || null, sourceModule: 'payroll' }
  }
  if (/SUBCONTR|SEWER|PAYMENT TO (?!.*BDO)/.test(n) && amount < 0) {
    return { entryKind: 'transaction', categoryName: 'Subcontractor / Sewer Payout', accountingBucket: 'operating_outflow', flowType: 'outflow', extractedStaff: n.replace(/PARTIAL PAYMENT TO|PAYMENT TO|PAYMENT|SEWER/g, '').trim() || null, sourceModule: 'procurement' }
  }
  if (/SALARY|SALARIES|WAGE|ADVANCE|\bCA\b|C\.A\.|\bOT\b|OVERTIME|13TH|BONUS|PAYROLL|SAHOD/.test(n) && amount < 0) {
    return { entryKind: 'transaction', categoryName: 'Staff Cash Advance / Payroll', accountingBucket: 'operating_outflow', flowType: 'outflow', extractedStaff: n.replace(/FULL SALARY|PARTIAL SALARY|SALARY|ADVANCE|BUDGET|CA |OT /g, '').trim() || null, sourceModule: 'payroll' }
  }
  if (/\bSF\b|\bSR\b|JNT|J&T|LALAMOVE|VICTORY|LBC|RIDER|SHIPPING|GRAB|FLASH|NINJA|SOLID|BUS\s|TERMINAL|CARGO|PANDAS/.test(n) && amount < 0 && !/GAS/.test(n)) {
    let vehicle = 'courier'
    if (/VICTORY|SOLID|BUS|TERMINAL/.test(n)) vehicle = 'bus'
    else if (/LALAMOVE|GRAB|RIDER|PANDAS/.test(n)) vehicle = 'motorcycle'
    else if (/CARGO|TRUCK/.test(n)) vehicle = 'truck'
    return { entryKind: 'transaction', categoryName: 'Courier & Shipping Dispatch', accountingBucket: 'operating_outflow', flowType: 'outflow', dispatchVehicle: vehicle, sourceModule: 'opex' }
  }
  if (/GAS|DIESEL|FUEL|TRICYCLE|CLICK|MOTOR|FARE|PAMASAHE|TOLL|PARKING/.test(n) && amount < 0) {
    return { entryKind: 'transaction', categoryName: 'Transportation & Store Errands', accountingBucket: 'operating_outflow', flowType: 'outflow', dispatchVehicle: /CLICK|MOTOR|GAS/.test(n) ? 'motorcycle' : null, sourceModule: 'opex' }
  }
  if (/MEAL|FOOD|MERIENDA|LUNCH|DINNER|SNACK|WATER|COFFEE|DRINK|ICE|ALMU|KAPE|PANCIT|JOLLIBEE|MCDO|PANDESAL|BREAD|PORK|KAMATIS|WILKINS|MINERAL|ALLOWANCE/.test(n) && amount < 0) {
    return { entryKind: 'transaction', categoryName: 'Staff Meal & Emergency Allowance', accountingBucket: 'operating_outflow', flowType: 'outflow', sourceModule: 'opex' }
  }
  if (amount > 0) {
    return { entryKind: 'transaction', categoryName: 'Miscellaneous Inflow', accountingBucket: 'operating_inflow', flowType: 'inflow', sourceModule: 'manual' }
  }
  return {
    entryKind: 'transaction',
    categoryName: /TAPE|OIL|NEEDLE|THREAD|BAG|BOOKLET|RESIBO|CLEAN|PAPER|FUSE|PRESSURE FOOT|DESPENSER/.test(n) ? 'Store & Office Supplies' : 'Other Store Expenses',
    accountingBucket: 'operating_outflow',
    flowType: 'outflow',
    sourceModule: 'opex',
  }
}

async function sbReq(url, key, endpoint, opts = {}) {
  const res = await fetch(`${url}/rest/v1/${endpoint}`, {
    ...opts,
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      ...(opts.headers || {}),
    },
  })
  const text = await res.text()
  if (!res.ok) throw new Error(`${endpoint} (${res.status}): ${text}`)
  return text ? JSON.parse(text) : null
}

async function main() {
  const { url, key } = loadEnv()

  // 1. Ensure we haven't already imported cash_transactions for Nov 2026
  const existingCsvTx = await sbReq(url, key, 'cash_transactions?transaction_no=like.CSV-NOV26-*&select=id&limit=1')
  if (existingCsvTx && existingCsvTx.length > 0) {
    console.log('November 2026 Dagupan CSV transactions already imported. Skipping duplicate import.')
    return
  }

  const existingCsvOrders = await sbReq(url, key, 'sales_orders?order_number=like.CSV-NOV26-*&select=id,order_number&order=order_number.asc&limit=500')

  // 2. Fetch Dagupan cash drawer and cash categories
  const accounts = await sbReq(url, key, "cash_accounts?branch_id=eq.dagupan_main&account_type=eq.cash_drawer&is_archived=eq.false&limit=1")
  if (!accounts.length) throw new Error('POS Cash Drawer 01 — Dagupan not found!')
  const drawer = accounts[0]
  console.log(`Target drawer: ${drawer.account_name} (current balance: ${drawer.current_balance})`)

  const categories = await sbReq(url, key, 'cash_categories?select=id,category_name,flow_type,accounting_bucket')
  const catMap = new Map(categories.map((c) => [c.category_name, c]))

  // 3. Parse CSV
  const csvPath = path.join(ROOT, "Cash Records (JAPA GLOBAL DAGUPAN) data's.csv")
  const lines = fs.readFileSync(csvPath, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim())

  const s1 = [], s2 = []
  let mode = 0
  for (let i = 0; i < lines.length; i++) {
    const c = parseCSVLine(lines[i])
    if (c[0] === 'Date' && c[2] === 'Amount') { mode = 1; continue }
    if (c[0] === 'Date' && c[2] === 'Receipt No.') { mode = 2; continue }
    if (!c[0] || !/^\d{2}\/\d{2}\/\d{4}$/.test(c[0])) continue

    if (mode === 1) {
      const { date, isoTimestamp } = toIsoDateAndTimestamp(c[0], c[1])
      const amount = parseFloat((c[2] || '0').replace(/,/g, '')) || 0
      const cls = classifyDrawer(c[4] || '', amount)
      s1.push({ line: i + 1, date, isoTimestamp, amount, notes: c[4] || '', staff: c[5] || 'JAPA SALES DAGUPAN/PEARLY', ...cls })
    } else if (mode === 2) {
      const { date, isoTimestamp } = toIsoDateAndTimestamp(c[0], c[1])
      const cashAmount = parseFloat((c[3] || '0').replace(/,/g, '')) || 0
      const voided = (c[5] || '').toUpperCase() === 'TRUE'
      const summary = c[4] || 'Counter Sale'
      s2.push({ line: i + 1, date, isoTimestamp, receiptNo: c[2], cashAmount, summary, voided })
    }
  }

  const validS2 = s2.filter((r) => !r.voided && r.cashAmount > 0)
  console.log(`Parsed: ${s1.length} drawer rows, ${validS2.length} valid POS receipts (${s2.length - validS2.length} voided)`)

  const isDryRun = process.argv.includes('--dry-run')

  // 4. Insert valid POS receipts into sales_orders + sales_order_items (or reuse if partial run existed)
  const insertedOrderMap = new Map() // line -> order
  const batchSize = 80
  if (!isDryRun) {
    if (existingCsvOrders && existingCsvOrders.length > 0) {
      const byNum = new Map(existingCsvOrders.map((o) => [o.order_number, o]))
      validS2.forEach((r, idx) => {
        const seq = String(idx + 1).padStart(4, '0')
        const found = byNum.get(`CSV-NOV26-RCPT-${seq}`)
        if (found) insertedOrderMap.set(r.line, found)
      })
      console.log(`Reusing ${insertedOrderMap.size} existing CSV-NOV26 sales_orders.`)
    } else {
      for (let i = 0; i < validS2.length; i += batchSize) {
        const chunk = validS2.slice(i, i + batchSize)
        const orderRows = chunk.map((r, idx) => {
          const seq = String(i + idx + 1).padStart(4, '0')
          const isDp = /\bDP\b|DOWN|BAL\b|BALANCE|PARTIAL/i.test(r.summary)
          return {
            order_number: `CSV-NOV26-RCPT-${seq}`,
            total_amount: r.cashAmount,
            payment_status: isDp ? 'Partial' : 'Paid',
            order_status: isDp ? 'Pending' : 'Confirmed',
            branch: 'JAPA Dagupan (Main Branch)',
            order_type: 'sale',
            fulfillment_type: isDp ? 'pickup' : 'walk_in',
            fulfillment_status: isDp ? 'pending_staging' : 'handed_over',
            payment_terms: isDp ? 'custom_deposit' : 'full_payment',
            amount_paid: r.cashAmount,
            balance_due: 0,
            recipient_name: isDp ? r.summary : 'Walk-in Customer',
            customer_notes: `[CSV-IMPORT-NOV2026] ${r.summary}`,
            created_at: r.isoTimestamp,
          }
        })

        const createdOrders = await sbReq(url, key, 'sales_orders', {
          method: 'POST',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify(orderRows),
        })

        const itemRows = createdOrders.map((ord, idx) => {
          const src = chunk[idx]
          insertedOrderMap.set(src.line, ord)
          return {
            sales_order_id: ord.id,
            sku: null,
            item_name: src.summary || 'POS Sale',
            quantity: 1,
            unit_price: src.cashAmount,
            discount_amount: 0,
            subtotal: src.cashAmount,
          }
        })

        await sbReq(url, key, 'sales_order_items', {
          method: 'POST',
          body: JSON.stringify(itemRows),
        })
      }
      console.log(`Inserted ${insertedOrderMap.size} sales_orders & sales_order_items.`)
    }
  }

  // 5. Build ALL cash_transactions (Opening Anchor + Valid POS Receipts + Drawer Rows + Daily Rollover Adjustments)
  const txRows = []

  // 5a. Initial Opening Anchor on 2026-11-02 morning (₱1,127.69)
  const firstOpening = s1.find((r) => r.entryKind === 'opening_balance')
  if (firstOpening && firstOpening.amount > 0) {
    txRows.push({
      transaction_no: 'CSV-NOV26-OPEN-0001',
      branch_id: 'dagupan_main',
      cash_account_id: drawer.id,
      category_id: catMap.get('Register Change Float Addition').id,
      flow_type: 'inflow',
      accounting_bucket: 'treasury_transfer',
      amount: firstOpening.amount,
      payment_method: 'cash',
      reference_no: 'NOV26-OPEN-BAL',
      source_module: 'manual',
      status: 'completed',
      payee_or_payer: 'Dagupan Register Opening Float',
      staff_name: 'JAPA Pearly',
      notes: '[CSV-IMPORT-NOV2026] Opening Cash Drawer Carryover (Nov 2)',
      created_at: firstOpening.isoTimestamp,
    })
  }

  // 5b. POS Retail Sales inflows from Section 2
  const posSalesCatId = catMap.get('POS Retail Sales').id
  validS2.forEach((r, idx) => {
    const ord = insertedOrderMap.get(r.line)
    txRows.push({
      transaction_no: `CSV-NOV26-SALE-${String(idx + 1).padStart(4, '0')}`,
      branch_id: 'dagupan_main',
      cash_account_id: drawer.id,
      category_id: posSalesCatId,
      flow_type: 'inflow',
      accounting_bucket: 'operating_inflow',
      sales_order_id: ord ? ord.id : null,
      amount: r.cashAmount,
      payment_method: 'cash',
      reference_no: ord ? ord.order_number : `RCPT-${idx + 1}`,
      source_module: 'pos',
      status: 'completed',
      payee_or_payer: r.summary,
      staff_name: 'JAPA Pearly',
      notes: `[CSV-IMPORT-NOV2026] POS Receipt: ${r.summary}`,
      created_at: r.isoTimestamp,
    })
  })

  // 5c. Section 1 operational transactions (excluding opening/closing snapshot rows)
  let s1TxIdx = 0
  for (const r of s1) {
    if (r.entryKind !== 'transaction') continue
    const absAmt = Math.abs(r.amount)
    if (absAmt <= 0) continue
    s1TxIdx++
    const cat = catMap.get(r.categoryName) || catMap.get(r.flowType === 'inflow' ? 'Miscellaneous Inflow' : 'Other Store Expenses')
    txRows.push({
      transaction_no: `CSV-NOV26-DRW-${String(s1TxIdx).padStart(4, '0')}`,
      branch_id: 'dagupan_main',
      cash_account_id: drawer.id,
      category_id: cat.id,
      flow_type: r.flowType,
      accounting_bucket: r.accountingBucket,
      dispatch_vehicle: r.dispatchVehicle || null,
      staff_name: r.extractedStaff || 'JAPA Pearly',
      amount: absAmt,
      payment_method: 'cash',
      reference_no: `DRW-${r.date.replace(/-/g, '')}-${s1TxIdx}`,
      source_module: r.sourceModule,
      status: 'completed',
      payee_or_payer: r.extractedStaff || r.notes || r.categoryName,
      notes: `[CSV-IMPORT-NOV2026] ${r.notes || r.categoryName}`,
      created_at: r.isoTimestamp,
    })
  }

  // 5d. Reconcile inter-day carryover gaps + compute daily cash_reconciliations
  const dateSet = [...new Set([...s1.map((x) => x.date), ...s2.map((x) => x.date)])].sort()
  const recRows = []
  let runningBalance = firstOpening ? firstOpening.amount : 0

  dateSet.forEach((d, dayIdx) => {
    const dayS1 = s1.filter((x) => x.date === d)
    const dayS2 = validS2.filter((x) => x.date === d)

    let opening = 0, ending = 0, addIn = 0, outflows = 0
    for (const r of dayS1) {
      if (r.entryKind === 'opening_balance') opening += r.amount
      else if (r.entryKind === 'closing_balance') ending += Math.abs(r.amount)
      else if (r.amount > 0) addIn += r.amount
      else outflows += Math.abs(r.amount)
    }

    // Align running ledger balance whenever a morning's physical BEGINNING BALANCE was logged after an unlogged carryover change
    if (dayIdx > 0 && opening > 0) {
      const gap = Number((opening - runningBalance).toFixed(2))
      if (Math.abs(gap) >= 0.01) {
        const isPos = gap > 0
        txRows.push({
          transaction_no: `CSV-NOV26-SYNC-${String(dayIdx).padStart(2, '0')}`,
          branch_id: 'dagupan_main',
          cash_account_id: drawer.id,
          category_id: catMap.get(isPos ? 'Cash Count Overage' : 'Cash Count Shortage / Reversal').id,
          flow_type: isPos ? 'inflow' : 'outflow',
          accounting_bucket: 'treasury_transfer',
          amount: Math.abs(gap),
          payment_method: 'cash',
          reference_no: `ROLLOVER-${d}`,
          source_module: 'manual',
          status: 'completed',
          payee_or_payer: 'Overnight Carryover Sync',
          staff_name: 'JAPA Pearly',
          notes: `[CSV-IMPORT-NOV2026] Overnight physical carryover sync (${runningBalance.toFixed(2)} -> ${opening.toFixed(2)})`,
          created_at: `${d}T07:59:00+08:00`,
        })
        runningBalance = Number((runningBalance + gap).toFixed(2))
      }
    }

    const posSales = dayS2.reduce((sum, r) => sum + r.cashAmount, 0)
    const totalInflows = posSales + addIn
    const expected = (opening > 0 ? opening : runningBalance) + totalInflows - outflows
    runningBalance = Number((runningBalance + totalInflows - outflows).toFixed(2))

    recRows.push({
      branch_id: 'dagupan_main',
      cash_account_id: drawer.id,
      shift_opened_at: `${d}T08:30:00+08:00`,
      shift_closed_at: `${d}T19:00:00+08:00`,
      opening_balance: Number((opening > 0 ? opening : runningBalance - totalInflows + outflows).toFixed(2)),
      total_inflows: Number(totalInflows.toFixed(2)),
      total_outflows: Number(outflows.toFixed(2)),
      expected_amount: Number(expected.toFixed(2)),
      actual_amount: Number((ending > 0 ? ending : runningBalance).toFixed(2)),
      variance_reason: Math.abs(ending - expected) > 0.05 ? '[CSV-IMPORT-NOV2026] Typo/adjustment reconciled' : '[CSV-IMPORT-NOV2026] Verified Balanced',
      status: Math.abs(ending - expected) > 1 ? 'discrepancy_flagged' : 'approved',
    })
  })

  // Verify net balance of txRows before pushing
  const normalizedTxRows = txRows.map((tx) => ({
    transaction_no: tx.transaction_no,
    branch_id: tx.branch_id,
    cash_account_id: tx.cash_account_id,
    category_id: tx.category_id,
    flow_type: tx.flow_type,
    accounting_bucket: tx.accounting_bucket,
    sales_order_id: tx.sales_order_id ?? null,
    dispatch_vehicle: tx.dispatch_vehicle ?? null,
    staff_name: tx.staff_name ?? null,
    amount: tx.amount,
    payment_method: tx.payment_method,
    reference_no: tx.reference_no ?? null,
    source_module: tx.source_module,
    status: tx.status,
    payee_or_payer: tx.payee_or_payer ?? null,
    notes: tx.notes ?? null,
    created_at: tx.created_at,
  }))
  const simulatedBalance = normalizedTxRows.reduce((sum, tx) => sum + (tx.flow_type === 'inflow' ? tx.amount : -tx.amount), 0)
  console.log(`Prepared ${normalizedTxRows.length} cash_transactions -> simulated drawer ending balance: ₱${simulatedBalance.toFixed(2)}`)
  if (process.argv.includes('--dry-run')) {
    console.log('Dry-run complete. Exiting before DB writes.')
    return
  }

  for (let i = 0; i < normalizedTxRows.length; i += batchSize) {
    const chunk = normalizedTxRows.slice(i, i + batchSize)
    await sbReq(url, key, 'cash_transactions', {
      method: 'POST',
      body: JSON.stringify(chunk),
    })
  }
  console.log(`Inserted ${normalizedTxRows.length} cash_transactions.`)

  await sbReq(url, key, 'cash_reconciliations', {
    method: 'POST',
    body: JSON.stringify(recRows),
  })
  console.log(`Inserted ${recRows.length} daily cash_reconciliations.`)

  // Verify final live cash drawer balance
  const after = await sbReq(url, key, `cash_accounts?id=eq.${drawer.id}&select=account_name,current_balance`)
  console.log('Verified Live Drawer State:', after[0])
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
