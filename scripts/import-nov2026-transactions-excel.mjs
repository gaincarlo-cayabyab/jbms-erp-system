import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

const ROOT = process.cwd()

function loadEnv() {
  const envPath = path.join(ROOT, '.env.local')
  const raw = fs.readFileSync(envPath, 'utf8')
  const url = raw.match(/NEXT_PUBLIC_SUPABASE_URL=(.*)/)?.[1]?.trim()
  const key =
    raw.match(/SUPABASE_SERVICE_ROLE_KEY=(.*)/)?.[1]?.trim() ||
    raw.match(/NEXT_PUBLIC_SUPABASE_ANON_KEY=(.*)/)?.[1]?.trim()
  if (!url || !key) throw new Error('Missing Supabase env vars in .env.local')
  return { url, key }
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
  if (!res.ok) throw new Error(`Supabase error ${res.status} on ${endpoint}: ${text}`)
  return text ? JSON.parse(text) : null
}

function parseExcelRows(xlsxPath) {
  const py = [
    'import zipfile, xml.etree.ElementTree as ET, re, json, sys',
    'with zipfile.ZipFile(sys.argv[1]) as z:',
    '    ns = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}',
    '    shared = []',
    '    if "xl/sharedStrings.xml" in z.namelist():',
    '        ss = ET.fromstring(z.read("xl/sharedStrings.xml"))',
    '        for si in ss.findall(".//m:si", ns):',
    '            shared.append("".join(t.text or "" for t in si.iter("{http://schemas.openxmlformats.org/spreadsheetml/2006/main}t")))',
    '    root = ET.fromstring(z.read("xl/worksheets/sheet1.xml"))',
    '    out = []',
    '    for r in root.findall(".//m:row", ns):',
    '        d = {}',
    '        for c in r.findall("m:c", ns):',
    '            col = re.sub(r"[0-9]", "", c.attrib.get("r", ""))',
    '            t = c.attrib.get("t")',
    '            v = c.find("m:v", ns)',
    '            is_el = c.find("m:is", ns)',
    '            val = shared[int(v.text)] if (t=="s" and v is not None) else ("".join(x.text or "" for x in is_el.iter("{http://schemas.openxmlformats.org/spreadsheetml/2006/main}t")) if (t=="inlineStr" and is_el is not None) else (v.text if v is not None else ""))',
    '            d[col] = (val or "").strip()',
    '        if d.get("B") and d.get("B") != "Receipt No.":',
    '            out.append(d)',
    '    print(json.dumps(out))',
  ].join('\n')

  const stdout = execFileSync('python', ['-c', py, xlsxPath], { maxBuffer: 50 * 1024 * 1024 })
  return JSON.parse(stdout.toString('utf8'))
}

function parseExcelTsToIso(dateStr) {
  const [dPart, tPart] = (dateStr || '').trim().split(' ')
  if (!dPart) return null
  const [dd, mm, yyyy] = dPart.split('/')
  const time = tPart || '12:00:00'
  return new Date(`${yyyy}-${mm}-${dd}T${time}+08:00`).toISOString()
}

function parsePaymentSplits(rawMethod, totalAmount) {
  const s = (rawMethod || 'Cash').trim()
  if (/^cash$/i.test(s)) return [{ channel: 'cash', amount: totalAmount }]
  if (/^gcash$/i.test(s)) return [{ channel: 'ewallet', amount: totalAmount }]
  if (/^bdo$/i.test(s)) return [{ channel: 'bank_transfer', amount: totalAmount }]
  if (/^cheque$/i.test(s)) return [{ channel: 'check', amount: totalAmount }]

  const parts = []
  for (const seg of s.split(';')) {
    const m = seg.trim().match(/([A-Za-z]+)\s*:\s*P?([0-9,.]+)/i)
    if (!m) continue
    const lbl = m[1].toLowerCase()
    const amt = parseFloat(m[2].replace(/,/g, '')) || 0
    if (amt <= 0) continue
    let channel = 'cash'
    if (lbl.includes('gcash')) channel = 'ewallet'
    else if (lbl.includes('bdo')) channel = 'bank_transfer'
    else if (lbl.includes('cheq')) channel = 'check'
    parts.push({ channel, amount: amt })
  }
  return parts.length > 0 ? parts : [{ channel: 'cash', amount: totalAmount }]
}

function cleanPhone(p) {
  return (p || '').replace(/\D/g, '').replace(/^63/, '0')
}

async function fetchAllCustomersLookup(url, key) {
  const byPhone = new Map()
  const byName = new Map()
  let offset = 0
  while (true) {
    const rows = await sbReq(
      url,
      key,
      `customers?select=id,name,contact_number,branch_id&order=branch_id.asc`,
      { headers: { Range: `${offset}-${offset + 999}` } }
    )
    if (!rows || rows.length === 0) break
    for (const c of rows) {
      const preferDagupan = c.branch_id === 'dagupan_main'
      const normName = (c.name || '').trim().toLowerCase()
      const normPhone = cleanPhone(c.contact_number)
      if (normPhone.length >= 4 && (preferDagupan || !byPhone.has(normPhone))) {
        byPhone.set(normPhone, c)
      }
      if (normName && normName !== 'cash' && normName !== 'walk in' && (preferDagupan || !byName.has(normName))) {
        byName.set(normName, c)
      }
    }
    if (rows.length < 1000) break
    offset += 1000
  }
  return { byPhone, byName }
}

function normalizeStaffName(raw) {
  if (!raw) return 'JAPA Pearly'
  if (raw.toUpperCase().includes('LANIE')) return 'JAPA Lanie'
  if (raw.toUpperCase().includes('PEARLY')) return 'JAPA Pearly'
  return raw
}

async function main() {
  const isDryRun = process.argv.includes('--dry-run')
  const { url, key } = loadEnv()
  const xlsxPath = path.join(ROOT, 'Transaction Details (JAPA GLOBAL DAGUPAN).xlsx')

  console.log('Parsing Transaction Details (JAPA GLOBAL DAGUPAN).xlsx...')
  const rawRows = parseExcelRows(xlsxPath)

  // Group rows by Receipt No., filtering voided receipts
  const receiptsMap = new Map()
  let voidCount = 0
  for (const r of rawRows) {
    if ((r.P || '').toLowerCase() === 'true') {
      voidCount++
      continue
    }
    const receiptNo = r.B
    let entry = receiptsMap.get(receiptNo)
    if (!entry) {
      const totalAmount = parseFloat((r.G || '0').replace(/,/g, '')) || 0
      const pctDisc = parseFloat((r.H || '0').replace(/[^0-9.-]/g, '')) || 0
      const discRaw = r.I || ''
      const discMatch = discRaw.match(/-?([0-9,.]+)/)
      const dollarDisc = discMatch ? Math.abs(parseFloat(discMatch[1].replace(/,/g, '')) || 0) : 0
      entry = {
        receiptNo,
        isoTimestamp: parseExcelTsToIso(r.A),
        totalAmount,
        discountAmount: dollarDisc + pctDisc,
        discountNote: discRaw,
        paymentMethodRaw: r.J || 'Cash',
        splits: parsePaymentSplits(r.J, totalAmount),
        staffName: normalizeStaffName(r.M),
        customerName: (r.N || 'CASH').trim(),
        customerPhone: (r.O || '').trim(),
        items: [],
      }
      receiptsMap.set(receiptNo, entry)
    }
    const qty = Math.max(0.01, parseFloat((r.U || '1').replace(/,/g, '')) || 1)
    const finalAmt = parseFloat((r.Z || '0').replace(/,/g, '')) || 0
    const unitBefore = parseFloat((r.X || '0').replace(/,/g, '')) || (qty > 0 ? finalAmt / qty : finalAmt)
    const itemDisc = Math.abs(parseFloat((r.W || '0').replace(/[^0-9.-]/g, '')) || 0)
    const skuRaw = (r.T || '').trim()
    entry.items.push({
      item_name: (r.S || 'Counter Item').trim(),
      sku: skuRaw && skuRaw !== '-' ? skuRaw : null,
      quantity: qty,
      unit_price: Number(unitBefore.toFixed(2)),
      discount_amount: Number(itemDisc.toFixed(2)),
      subtotal: Number(finalAmt.toFixed(2)),
    })
  }

  const validReceipts = [...receiptsMap.values()].filter((r) => r.totalAmount > 0)
  console.log(`Valid receipts: ${validReceipts.length} (skipped ${voidCount} voided item lines), total item rows: ${validReceipts.reduce((s, r) => s + r.items.length, 0)}`)

  // Lookup existing orders, accounts, categories, and customers
  const [existingOrders, existingTxs, accounts, categories, custLookup] = await Promise.all([
    sbReq(url, key, 'sales_orders?select=id,order_number,total_amount,created_at,tracking_number&order=created_at.asc&limit=1000'),
    sbReq(url, key, 'cash_transactions?select=id,transaction_no,reference_no,cash_account_id,amount,payment_method&limit=2000'),
    sbReq(url, key, 'cash_accounts?branch_id=eq.dagupan_main&is_active=eq.true&select=id,account_name,account_type,current_balance'),
    sbReq(url, key, 'cash_categories?select=id,category_name'),
    fetchAllCustomersLookup(url, key),
  ])

  const gcashAcc = accounts.find((a) => a.account_type === 'ewallet')
  const bdoAcc = accounts.find((a) => a.account_type === 'bank_checking')
  const posCat = categories.find((c) => c.category_name === 'POS Retail Sales')
  if (!gcashAcc || !bdoAcc || !posCat) {
    throw new Error('Missing JAPA Dagupan GCash Merchant, BDO Corporate Checking, or POS Retail Sales category')
  }

  const orderByTs = new Map()
  const orderByReceiptNo = new Map()
  for (const o of existingOrders) {
    if (o.created_at) orderByTs.set(new Date(o.created_at).toISOString(), o)
    if (o.tracking_number) orderByReceiptNo.set(o.tracking_number, o)
  }

  const existingTxNos = new Set(existingTxs.map((t) => t.transaction_no))
  let matchedCustomers = 0
  let updatedOrdersCount = 0
  let insertedOrdersCount = 0
  let replacedItemsCount = 0
  let insertedNonCashTxsCount = 0
  let addedGcashBalance = 0
  let addedBdoBalance = 0

  const matchCustomer = (rec) => {
    const rawName = rec.customerName
    if (!rawName || /^cash$/i.test(rawName) || /^walk\s*in$/i.test(rawName)) return null
    const cPhone = cleanPhone(rec.customerPhone)
    const cName = rawName.toLowerCase()
    return (cPhone.length >= 6 ? custLookup.byPhone.get(cPhone) : null) || custLookup.byName.get(cName) || null
  }

  for (const rec of validReceipts) {
    const cust = matchCustomer(rec)
    if (cust) matchedCustomers++

    const shippingFee = rec.items
      .filter((i) => /^sf$/i.test(i.item_name) || /shipping\s*fee/i.test(i.item_name))
      .reduce((s, i) => s + i.subtotal, 0)
    const itemSummary = rec.items.map((i) => i.item_name).slice(0, 3).join(', ')
    const isDp = /\bDP\b|DOWN|BAL\b|BALANCE|PARTIAL/i.test(itemSummary) || /\bDP\b/i.test(rec.discountNote)
    const recipientName =
      rec.customerName && !/^cash$/i.test(rec.customerName) ? rec.customerName : 'Walk-in Customer'
    const recipientPhone = rec.customerPhone && rec.customerPhone !== '24839' ? rec.customerPhone : null

    const existingOrd = orderByReceiptNo.get(rec.receiptNo) || orderByTs.get(rec.isoTimestamp)

    const orderPatch = {
      customer_id: cust ? cust.id : null,
      total_amount: Number(rec.totalAmount.toFixed(2)),
      payment_status: isDp ? 'Partial' : 'Paid',
      order_status: isDp ? 'Pending' : 'Confirmed',
      fulfillment_type: shippingFee > 0 ? 'delivery' : isDp ? 'pickup' : 'walk_in',
      fulfillment_status: shippingFee > 0 ? 'delivered' : isDp ? 'pending_staging' : 'handed_over',
      payment_terms: isDp ? 'custom_deposit' : 'full_payment',
      amount_paid: Number(rec.totalAmount.toFixed(2)),
      balance_due: 0,
      recipient_name: recipientName,
      recipient_phone: recipientPhone,
      tracking_number: rec.receiptNo,
      shipping_fee: Number(shippingFee.toFixed(2)),
      discount_amount: Number(rec.discountAmount.toFixed(2)),
      subtotal_before_discount: Number((rec.totalAmount + rec.discountAmount).toFixed(2)),
      customer_notes: `[${rec.staffName.replace('JAPA ', '')}] ${itemSummary}`,
    }

    let orderId = existingOrd?.id
    if (existingOrd) {
      updatedOrdersCount++
      if (!isDryRun) {
        await sbReq(url, key, `sales_orders?id=eq.${existingOrd.id}`, {
          method: 'PATCH',
          body: JSON.stringify(orderPatch),
        })
        await sbReq(url, key, `sales_order_items?sales_order_id=eq.${existingOrd.id}`, {
          method: 'DELETE',
        })
      }
    } else {
      insertedOrdersCount++
      if (!isDryRun) {
        const created = await sbReq(url, key, 'sales_orders', {
          method: 'POST',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify({
            ...orderPatch,
            order_number: `XLSX-NOV26-${rec.receiptNo}`,
            branch: 'JAPA Dagupan (Main Branch)',
            order_type: 'sale',
            created_at: rec.isoTimestamp,
          }),
        })
        orderId = created?.[0]?.id
      }
    }

    replacedItemsCount += rec.items.length
    if (!isDryRun && orderId) {
      await sbReq(url, key, 'sales_order_items', {
        method: 'POST',
        body: JSON.stringify(
          rec.items.map((it) => ({
            sales_order_id: orderId,
            sku: it.sku,
            item_name: it.item_name,
            quantity: it.quantity,
            unit_price: it.unit_price,
            discount_amount: it.discount_amount,
            subtotal: it.subtotal,
          }))
        ),
      })
    }

    // Insert missing non-cash splits into cash_transactions (never touch Cash Drawer balance!)
    let splitIdx = 0
    for (const sp of rec.splits) {
      if (sp.channel === 'cash') continue // Cash Drawer rows already exact from Cash Records CSV!
      splitIdx++
      const txNo = `XLSX-NOV26-${rec.receiptNo}-${splitIdx}`
      if (existingTxNos.has(txNo)) continue

      const targetAcc = sp.channel === 'ewallet' ? gcashAcc : bdoAcc
      if (sp.channel === 'ewallet') addedGcashBalance += sp.amount
      else addedBdoBalance += sp.amount

      insertedNonCashTxsCount++
      if (!isDryRun) {
        await sbReq(url, key, 'cash_transactions', {
          method: 'POST',
          body: JSON.stringify({
            transaction_no: txNo,
            branch_id: 'dagupan_main',
            cash_account_id: targetAcc.id,
            category_id: posCat.id,
            flow_type: 'inflow',
            accounting_bucket: 'operating_inflow',
            sales_order_id: orderId || null,
            amount: Number(sp.amount.toFixed(2)),
            payment_method: sp.channel,
            reference_no: rec.receiptNo,
            source_module: 'pos',
            status: 'completed',
            payee_or_payer: recipientName,
            staff_name: rec.staffName,
            notes: `[NOV26 EXCEL] ${itemSummary} (${rec.paymentMethodRaw})`,
            created_at: rec.isoTimestamp,
          }),
        })
      }
    }
  }

  // Update GCash & BDO account balances to reflect new completed inflows
  if (!isDryRun) {
    if (addedGcashBalance > 0) {
      await sbReq(url, key, `cash_accounts?id=eq.${gcashAcc.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          current_balance: Number((Number(gcashAcc.current_balance || 0) + addedGcashBalance).toFixed(2)),
        }),
      })
    }
    if (addedBdoBalance > 0) {
      await sbReq(url, key, `cash_accounts?id=eq.${bdoAcc.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          current_balance: Number((Number(bdoAcc.current_balance || 0) + addedBdoBalance).toFixed(2)),
        }),
      })
    }
  }

  console.log('\n=== Import Summary ===')
  console.log('Dry Run:', isDryRun)
  console.log('Updated existing CSV orders:', updatedOrdersCount)
  console.log('Inserted new GCash/BDO/Cheque orders:', insertedOrdersCount)
  console.log('Matched customer profiles:', matchedCustomers)
  console.log('Total itemized sales_order_items:', replacedItemsCount)
  console.log('Inserted non-cash cash_transactions:', insertedNonCashTxsCount)
  console.log('Added GCash Merchant balance:', addedGcashBalance.toFixed(2))
  console.log('Added BDO Corporate balance:', addedBdoBalance.toFixed(2))
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
