import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const ROOT = path.resolve(__dirname, '..')

const IS_DRY_RUN = process.argv.includes('--dry-run')

function loadEnv() {
  const raw = fs.readFileSync(path.join(ROOT, '.env.local'), 'utf8')
  const url = raw.match(/^NEXT_PUBLIC_SUPABASE_URL=(.+)$/m)[1].trim().replace(/\/+$/, '')
  const serviceKey = raw.match(/^SUPABASE_SERVICE_ROLE_KEY=(.+)$/m)?.[1]?.trim()
  const anonKey = raw.match(/^NEXT_PUBLIC_SUPABASE_ANON_KEY=(.+)$/m)?.[1]?.trim()
  return { url, key: serviceKey || anonKey }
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

async function insertAdaptive(url, key, table, rows, initialChunk = 25) {
  for (let i = 0; i < rows.length; i += initialChunk) {
    const slice = rows.slice(i, i + initialChunk)
    try {
      await sbReq(url, key, table, { method: 'POST', body: JSON.stringify(slice) })
    } catch (err) {
      if (String(err.message).includes('57014') && slice.length > 1) {
        const half = Math.max(1, Math.floor(slice.length / 2))
        await insertAdaptive(url, key, table, slice, half)
      } else {
        throw err
      }
    }
  }
}

async function fetchAllPages(url, key, baseEndpoint) {
  const rows = []
  const pageSize = 1000
  let offset = 0
  while (true) {
    const sep = baseEndpoint.includes('?') ? '&' : '?'
    const chunk = await sbReq(url, key, `${baseEndpoint}${sep}limit=${pageSize}&offset=${offset}`)
    if (!chunk || chunk.length === 0) break
    rows.push(...chunk)
    if (chunk.length < pageSize) break
    offset += pageSize
  }
  return rows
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

function toIsoDateAndTimestamp(dateStr, timeStr) {
  const clean = dateStr.trim()
  const parts = clean.split('/')
  let yyyy, mm, dd
  if (parts[0].length === 4) {
    ;[yyyy, mm, dd] = parts.map((x) => x.padStart(2, '0'))
  } else {
    ;[dd, mm, yyyy] = parts.map((x) => x.padStart(2, '0'))
  }
  const date = `${yyyy}-${mm}-${dd}`
  const tparts = (timeStr || '08:00:00').split(':')
  const hh = (tparts[0] || '08').padStart(2, '0')
  const mi = (tparts[1] || '00').padStart(2, '0')
  const ss = (tparts[2] || '00').padStart(2, '0')
  return { date, isoTimestamp: `${date}T${hh}:${mi}:${ss}+08:00` }
}

function toCompactTimeSeconds(timeStr) {
  const parts = (timeStr || '00:00:00').split(':').map(Number)
  return (parts[0] || 0) * 3600 + (parts[1] || 0) * 60 + (parts[2] || 0)
}

function classifyDrawer(notes, amount) {
  const n = (notes || '').toUpperCase().trim()
  const flowType = amount >= 0 ? 'inflow' : 'outflow'

  if (/BEG[A-Z]*\s*(BAL|BZL)|^BEGINJ|^BEGG?IN|OPENING/.test(n) && amount > 0) {
    return { entryKind: 'opening_balance', categoryName: 'Register Change Float Addition', accountingBucket: 'treasury_transfer', flowType: 'inflow', sourceModule: 'manual' }
  }
  if (/ENDING|END\s*BAL|BALACE|BALNCE|BALANCD/.test(n) && amount <= 0) {
    return { entryKind: 'closing_balance', categoryName: 'POS Cash Drawer Float Return', accountingBucket: 'treasury_transfer', flowType: 'outflow', sourceModule: 'manual' }
  }
  if (/ENDING.*GALANCE|ENDING.*BALANCE|^OVER\b|\bOVER\b|\bSHORT\b|SHORTAGE|REVERS|WRONG\s*(INPUT|NAME|NMAE|ENTRY|AMOUNT)|^WRONG/.test(n)) {
    return { entryKind: 'transaction', categoryName: amount >= 0 ? 'Cash Count Overage' : 'Cash Count Shortage / Reversal', accountingBucket: 'treasury_transfer', flowType, sourceModule: 'manual' }
  }
  if (/DEPOSIT.*BDO|DEPOSITBDO|DEPOSIT.*BPI|BANK DEPOSIT|BDO DEPOSIT/.test(n) && amount < 0) {
    return { entryKind: 'transaction', categoryName: 'BDO Bank Deposit Out', accountingBucket: 'treasury_transfer', flowType: 'outflow', sourceModule: 'transfer' }
  }
  if (/CASH\s*FROM/.test(n) && amount < 0) {
    // Typo negative entry immediately corrected via WRONG INPUT -> keep symmetric in treasury_transfer
    return { entryKind: 'transaction', categoryName: 'Cash Count Shortage / Reversal', accountingBucket: 'treasury_transfer', flowType: 'outflow', sourceModule: 'manual' }
  }
  if ((/WITHDRAW|WITHRAW|DOLLAR|FLOAT|ADD.*CASH|CASH.*ADD|CASH\s*(FROM|TO)\s*(MAM|MAAM|SIR|BD)/.test(n) || /EXCHANGE/.test(n)) && amount > 0) {
    return { entryKind: 'transaction', categoryName: 'Bank / Vault Withdrawal In', accountingBucket: 'treasury_transfer', flowType: 'inflow', sourceModule: 'transfer' }
  }
  if (/INCENTIVE/.test(n) && amount < 0) {
    return { entryKind: 'transaction', categoryName: 'Staff Performance Incentive', accountingBucket: 'operating_outflow', flowType: 'outflow', extractedStaff: n.replace(/INCENTIVES?/g, '').trim() || null, sourceModule: 'payroll' }
  }
  if (/SUBCONTR|SEWER|PAYMENT TO (?!.*BDO)/.test(n) && amount < 0) {
    return { entryKind: 'transaction', categoryName: 'Subcontractor / Sewer Payout', accountingBucket: 'operating_outflow', flowType: 'outflow', extractedStaff: n.replace(/PARTIAL PAYMENT TO|FULL SALARY SEWER C\/O|PAYMENT TO|PAYMENT SEWER|PAYMENT|SEWER/g, '').trim() || null, sourceModule: 'procurement' }
  }
  if (/SALARY|SALRY|SALARIES|WAGE|ADVANCE|\bCA\b|C\.A\.|\bOT\b|OVERTIME|13TH|BONUS|PAYROLL|SAHOD|PARTIZL\s*SAL/.test(n) && amount < 0) {
    return { entryKind: 'transaction', categoryName: 'Staff Cash Advance / Payroll', accountingBucket: 'operating_outflow', flowType: 'outflow', extractedStaff: n.replace(/FULL SALARY|PARTIAL SALARY|PARTIZL SALARY|SALARY|SALRY|ADVANCE|BUDGET|CA |OT /g, '').trim() || null, sourceModule: 'payroll' }
  }
  if (/MAM BEL|MAAM BEL|MA\'AM BEL|MAMM BEL|BELINDA|SIR ARNEL|SIR JERWIN|SIR PAT|TUBOS/.test(n) && amount < 0) {
    return { entryKind: 'transaction', categoryName: 'Owner / Executive Draw', accountingBucket: 'owner_draw', flowType: 'outflow', sourceModule: 'manual' }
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
    categoryName: /TAPE|OIL|NEEDLE|THREAD|BAG|BOOKLET|RESIBO|CLEAN|PAPER|FUSE|PRESSURE FOOT|DESPENSER|ZIPPER|PLASTIC|P!ASTIC|FILON|FABRIC/.test(n) ? 'Store & Office Supplies' : 'Other Store Expenses',
    accountingBucket: 'operating_outflow',
    flowType: 'outflow',
    sourceModule: 'opex',
  }
}

function readXlsxRows(xlsxPath) {
  const pyScript = `
import json, sys, zipfile, xml.etree.ElementTree as ET, re
path = sys.argv[1]
with zipfile.ZipFile(path) as z:
  ss = []
  if 'xl/sharedStrings.xml' in z.namelist():
    root = ET.fromstring(z.read('xl/sharedStrings.xml'))
    ns = {'s': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
    for si in root.findall('.//s:si', ns):
      ss.append(''.join(t.text or '' for t in si.findall('.//s:t', ns)))
  sheet = ET.fromstring(z.read('xl/worksheets/sheet1.xml'))
  ns = {'s': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
  rows = []
  for row in sheet.findall('.//s:row', ns):
    obj = {}
    for c in row.findall('s:c', ns):
      ref = c.attrib.get('r', '')
      m = re.match(r'^([A-Z]+)', ref)
      if not m: continue
      col = m.group(1)
      t = c.attrib.get('t')
      v = c.find('s:v', ns)
      is_elem = c.find('s:is/s:t', ns)
      val = ''
      if v is not None and v.text is not None:
        val = ss[int(v.text)] if t == 's' else v.text
      elif is_elem is not None and is_elem.text is not None:
        val = is_elem.text
      obj[col] = val
    rows.append(obj)
  print(json.dumps(rows))
`
  const out = execFileSync('python', ['-c', pyScript, xlsxPath], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  return JSON.parse(out)
}

function parsePaymentSplits(rawPayment, totalAmount) {
  const p = (rawPayment || '').trim()
  if (/credit\s*note/i.test(p)) {
    return [{ method: 'credit_note', amount: totalAmount }]
  }
  const splits = []
  if (p.includes(':')) {
    for (const part of p.split(';')) {
      const m = part.match(/(Cash|Gcash|BDO|BPI|Cheque)\s*:\s*P?\s*([0-9,.]+)/i)
      if (m) {
        const amt = parseFloat(m[2].replace(/,/g, '')) || 0
        if (amt > 0) splits.push({ method: m[1].toLowerCase(), amount: amt })
      }
    }
  }
  if (splits.length === 0 && totalAmount > 0) {
    const lower = p.toLowerCase()
    if (lower.includes('gcash')) splits.push({ method: 'gcash', amount: totalAmount })
    else if (lower.includes('bdo')) splits.push({ method: 'bdo', amount: totalAmount })
    else if (lower.includes('bpi')) splits.push({ method: 'bpi', amount: totalAmount })
    else if (lower.includes('cheque') || lower.includes('check')) splits.push({ method: 'cheque', amount: totalAmount })
    else splits.push({ method: 'cash', amount: totalAmount })
  }
  return splits
}

function parseDiscountAmount(rawColI) {
  const s = (rawColI || '').trim()
  if (!s || s === '-') return 0
  const m = s.match(/-?\s*([0-9]+(?:,[0-9]{3})*(?:\.[0-9]+)?)/)
  return m ? Math.abs(parseFloat(m[1].replace(/,/g, '')) || 0) : 0
}

function parseXlsxTimestamp(rawDate) {
  const [datePart, timePart] = (rawDate || '').trim().split(/\s+/)
  return toIsoDateAndTimestamp(datePart, timePart || '12:00:00').isoTimestamp
}

function buildCustomerLookup(customers) {
  const byPhone = new Map()
  const byName = new Map()
  for (const c of customers) {
    const digits = (c.contact_number || '').replace(/\D/g, '')
    if (digits.length >= 7) {
      byPhone.set(digits, c)
      if (digits.length >= 10) byPhone.set(digits.slice(-10), c)
    }
    const norm = (c.name || '').trim().toUpperCase().replace(/\s+/g, ' ')
    if (norm && norm.length >= 3 && !byName.has(norm)) {
      byName.set(norm, c)
    }
  }
  return (rawName, rawPhone) => {
    const digits = (rawPhone || '').replace(/\D/g, '')
    if (digits.length >= 7) {
      if (byPhone.has(digits)) return byPhone.get(digits)
      if (digits.length >= 10 && byPhone.has(digits.slice(-10))) return byPhone.get(digits.slice(-10))
    }
    const norm = (rawName || '').trim().toUpperCase().replace(/\s+/g, ' ')
    if (!norm || ['CASH', 'WALK-IN', 'WALK IN', 'WALK-IN CUSTOMER', '-', 'N/A'].includes(norm)) return null
    return byName.get(norm) || null
  }
}

async function processMonthImport(ctx, spec) {
  const { url, key, accounts, catMap, findCustomer } = ctx
  const { tag, label, csvRelPath, xlsxRelPath, historicalSettled, insertOpeningAnchor, insertClosingHandover = false, excludeOpenDpReceipts = new Set() } = spec

  console.log(`\n==================== ${label} (${tag}) ====================`)

  // 1. Parse CSV
  const csvLines = fs.readFileSync(path.join(ROOT, csvRelPath), 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim())
  const rawS1 = []
  const rawS2 = []
  let mode = 0
  for (let i = 0; i < csvLines.length; i++) {
    const c = parseCSVLine(csvLines[i])
    if (c[0] === 'Date' && c[2] === 'Amount') { mode = 1; continue }
    if (c[0] === 'Date' && c[2] === 'Receipt No.') { mode = 2; continue }
    if (!c[0] || !/^\d{2,4}\/\d{2}\/\d{2,4}$/.test(c[0])) continue

    if (mode === 1) {
      const { date, isoTimestamp } = toIsoDateAndTimestamp(c[0], c[1])
      const amount = parseFloat((c[2] || '0').replace(/,/g, '')) || 0
      const cls = classifyDrawer(c[4] || '', amount)
      rawS1.push({ line: i + 1, date, time: c[1] || '08:00:00', timeSec: toCompactTimeSeconds(c[1]), isoTimestamp, amount, notes: (c[4] || '').trim(), staff: c[5] || 'JAPA SALES DAGUPAN/PEARLY', ...cls })
    } else if (mode === 2) {
      const { date, isoTimestamp } = toIsoDateAndTimestamp(c[0], c[1])
      const cashAmount = parseFloat((c[3] || '0').replace(/,/g, '')) || 0
      const voided = (c[5] || '').toUpperCase() === 'TRUE'
      const rawRcpt = (c[2] || '').replace(/\s*\(Voided\)$/i, '').trim()
      rawS2.push({ line: i + 1, date, time: c[1] || '08:00:00', isoTimestamp, receiptNo: rawRcpt, cashAmount, summary: (c[4] || 'Counter Sale').trim(), voided })
    }
  }

  // Re-assign morning late-logged closing balance to previous active day (e.g., Oct 16 09:10:04 closing before Oct 16 09:10:15 opening)
  const s1ActiveDates = [...new Set(rawS1.map((x) => x.date))].sort()
  for (let i = 0; i < rawS1.length; i++) {
    const r = rawS1[i]
    if (r.entryKind === 'closing_balance') {
      const sameDayFirstOpen = rawS1.find((o) => o.date === r.date && o.entryKind === 'opening_balance')
      if (sameDayFirstOpen && r.line < sameDayFirstOpen.line) {
        const prevIdx = s1ActiveDates.indexOf(r.date) - 1
        if (prevIdx >= 0) {
          r.shiftDate = s1ActiveDates[prevIdx]
          continue
        }
      }
    }
    r.shiftDate = r.date
  }

  // Cancel accidental duplicate opening/closing pairs paired with immediate same-day REVERSE
  // Case A: Dec 1 extra 2x BEGINNING (+28978.93) + 2x REVERSE (-28978.93)
  // Case B: Oct 28 early ENDING (-2490.00) + REVERSE (+2490.00)
  // Case C: Oct 31 typo ENDING GALANCE (+1127.69) + REVERSE (-1127.69)
  const cancelledIndices = new Set()
  for (let i = 0; i < rawS1.length; i++) {
    if (cancelledIndices.has(i)) continue
    const r = rawS1[i]
    if (/^REVERSE\b/i.test(r.notes)) {
      // Check matching close/open or positive typo ENDING GALANCE on same shiftDate with exact opposite amount
      const matchIdx = rawS1.findIndex((other, oi) =>
        oi !== i &&
        !cancelledIndices.has(oi) &&
        other.shiftDate === r.shiftDate &&
        Math.abs(other.amount + r.amount) < 0.01 &&
        (
          (other.entryKind === 'closing_balance' && r.amount > 0) ||
          (other.entryKind === 'opening_balance' && r.amount < 0 && rawS1.filter((x, xi) => !cancelledIndices.has(xi) && xi !== oi && x.shiftDate === other.shiftDate && x.entryKind === 'opening_balance').length > 0) ||
          (/ENDING.*GALANCE/i.test(other.notes) && r.amount < 0)
        )
      )
      if (matchIdx !== -1) {
        cancelledIndices.add(i)
        cancelledIndices.add(matchIdx)
      }
    }
  }
  const s1 = rawS1.filter((_, idx) => !cancelledIndices.has(idx))
  const validS2 = rawS2.filter((r) => !r.voided && r.cashAmount > 0)

  console.log(`CSV parsed: rawS1=${rawS1.length}, cancelledPairs=${cancelledIndices.size / 2}, cleanS1=${s1.length}, validS2=${validS2.length} (sum ₱${validS2.reduce((s, r) => s + r.cashAmount, 0).toFixed(2)})`)

  // 2. Parse XLSX and group by Receipt No.
  const xlsxAll = readXlsxRows(path.join(ROOT, xlsxRelPath)).slice(2)
  const xlsxGroups = new Map()
  let xlsxVoidedCount = 0
  for (const r of xlsxAll) {
    const rcpt = (r.B || '').trim()
    if (!rcpt) continue
    if ((r.P || '').toLowerCase() === 'true') { xlsxVoidedCount++; continue }
    if (!xlsxGroups.has(rcpt)) xlsxGroups.set(rcpt, [])
    xlsxGroups.get(rcpt).push(r)
  }
  console.log(`XLSX parsed: ${xlsxGroups.size} valid receipts (${xlsxVoidedCount} voided item lines)`)

  // 3. Check idempotency in DB (including orders whose line items failed mid-batch)
  const existingOrders = await fetchAllPages(url, key, `sales_orders?or=(order_number.like.CSV-${tag}-*,order_number.like.XLSX-${tag}-*)&select=id,order_number,tracking_number,items:sales_order_items(id)`)
  const orderByNum = new Map(existingOrders.map((o) => [o.order_number, o]))
  const orderByRcpt = new Map(existingOrders.filter((o) => o.tracking_number).map((o) => [o.tracking_number, o]))
  const ordersMissingItems = new Set(existingOrders.filter((o) => !o.items || o.items.length === 0).map((o) => o.order_number))

  const existingTx = await fetchAllPages(url, key, `cash_transactions?or=(transaction_no.like.CSV-${tag}-*,transaction_no.like.XLSX-${tag}-*)&select=id,transaction_no`)
  const existingTxNos = new Set(existingTx.map((t) => t.transaction_no))

  const minDate = s1ActiveDates[0]
  const maxDate = s1ActiveDates[s1ActiveDates.length - 1]
  const existingRecs = await sbReq(url, key, `cash_reconciliations?cash_account_id=eq.${accounts.drawer.id}&shift_opened_at=gte.${minDate}T00:00:00Z&shift_opened_at=lte.${maxDate}T23:59:59Z&select=id,shift_opened_at`)
  const existingRecDates = new Set((existingRecs || []).map((r) => new Date(new Date(r.shift_opened_at).getTime() + 8 * 3600000).toISOString().slice(0, 10)))

  // 4. Upsert/prepare Sales Orders + Items for CSV receipts AND non-CSV XLSX receipts
  const ordersToCreate = []
  const backfillItemRows = []
  let matchedCustomerCount = 0

  // Helper to inspect an XLSX receipt group
  function extractXlsxMeta(rcptNo, fallbackDateIso, fallbackSummary, fallbackAmount) {
    const items = xlsxGroups.get(rcptNo)
    if (!items || items.length === 0) {
      return {
        createdAt: fallbackDateIso,
        totalAmount: fallbackAmount,
        discountAmount: 0,
        subtotalBeforeDiscount: fallbackAmount,
        rawPayment: 'Cash',
        customerName: 'Walk-in Customer',
        customerPhone: null,
        staffName: 'JAPA Pearly',
        itemNames: [fallbackSummary],
        lineItems: [{
          sku: null,
          item_name: fallbackSummary || 'POS Sale',
          quantity: 1,
          unit_price: fallbackAmount,
          discount_amount: 0,
          subtotal: fallbackAmount,
        }],
        isCreditNote: false,
      }
    }
    const r0 = items[0]
    const totalAmount = parseFloat(r0.G || '0') || 0
    const colIDiscount = parseDiscountAmount(r0.I)
    const rawCustName = (r0.N || '').trim() || 'Walk-in Customer'
    const rawCustPhone = (r0.O || '').trim() || null
    const rawPayment = (r0.J || 'Cash').trim()
    const isCreditNote = /credit\s*note/i.test(rawPayment)
    const staffShort = /pearly/i.test(r0.M || '') ? 'JAPA Pearly' : ((r0.M || '').split('/').pop() || 'JAPA Staff')
    const lineItems = items.map((row) => {
      const qty = parseFloat(row.U || '1') || 1
      const unitP = parseFloat(row.X || '0') || 0
      const lineSub = parseFloat(row.Z || '0') || 0
      const gross = qty * unitP
      const lineDisc = Math.max(0, Number((gross - lineSub).toFixed(2)))
      const sku = row.T && row.T !== '-' ? row.T.trim() : null
      return {
        sku,
        item_name: (row.S || 'POS Item').trim(),
        quantity: qty,
        unit_price: unitP,
        discount_amount: lineDisc,
        subtotal: lineSub,
      }
    })
    const totalLineDisc = Number(lineItems.reduce((s, x) => s + x.discount_amount, 0).toFixed(2))
    const discountAmount = colIDiscount > 0 ? colIDiscount : totalLineDisc
    return {
      createdAt: parseXlsxTimestamp(r0.A),
      totalAmount,
      discountAmount,
      subtotalBeforeDiscount: Number((totalAmount + discountAmount).toFixed(2)),
      rawPayment,
      customerName: rawCustName,
      customerPhone: rawCustPhone,
      staffName: staffShort,
      itemNames: [...new Set(lineItems.map((x) => x.item_name))],
      lineItems,
      isCreditNote,
    }
  }

  // 4a. CSV Section 2 Receipts (enriched from XLSX when matching Receipt No. exists)
  validS2.forEach((r, idx) => {
    const seq = String(idx + 1).padStart(4, '0')
    const orderNumber = `CSV-${tag}-RCPT-${seq}`
    const existingOrd = orderByNum.get(orderNumber) || orderByRcpt.get(r.receiptNo)
    const meta = extractXlsxMeta(r.receiptNo, r.isoTimestamp, r.summary, r.cashAmount)

    if (existingOrd) {
      if (ordersMissingItems.has(existingOrd.order_number)) {
        for (const li of meta.lineItems) {
          backfillItemRows.push({
            sales_order_id: existingOrd.id,
            sku: li.sku,
            item_name: li.item_name,
            quantity: li.quantity,
            unit_price: li.unit_price,
            discount_amount: li.discount_amount,
            subtotal: li.subtotal,
          })
        }
      }
      return
    }

    const cust = findCustomer(meta.customerName, meta.customerPhone)
    if (cust) matchedCustomerCount++

    const isOpenDp = !historicalSettled && !excludeOpenDpReceipts.has(r.receiptNo) && meta.itemNames.some((n) => /\bDP\b|DOWNPAY/i.test(n))
    const summaryLine = meta.itemNames.slice(0, 4).join(', ')

    ordersToCreate.push({
      receiptNo: r.receiptNo,
      csvLine: r.line,
      orderRow: {
        order_number: orderNumber,
        customer_id: cust ? cust.id : null,
        total_amount: meta.totalAmount,
        payment_status: isOpenDp ? 'Partial' : 'Paid',
        order_status: isOpenDp ? 'Pending' : 'Confirmed',
        branch: 'JAPA Dagupan (Main Branch)',
        order_type: 'sale',
        fulfillment_type: isOpenDp ? 'pickup' : 'walk_in',
        fulfillment_status: isOpenDp ? 'pending_staging' : 'handed_over',
        payment_terms: isOpenDp ? 'custom_deposit' : 'full_payment',
        amount_paid: meta.totalAmount,
        balance_due: 0,
        recipient_name: meta.customerName !== 'Walk-in Customer' ? meta.customerName : (isOpenDp ? r.summary : 'Walk-in Customer'),
        recipient_phone: meta.customerPhone,
        tracking_number: r.receiptNo,
        shipping_fee: 0,
        subtotal_before_discount: meta.subtotalBeforeDiscount,
        discount_amount: meta.discountAmount,
        customer_notes: `[${tag} ${meta.staffName.replace('JAPA ', '')}] ${summaryLine}${meta.isCreditNote ? ' [Credit Note]' : ''}`,
        created_at: meta.createdAt || r.isoTimestamp,
      },
      lineItems: meta.lineItems,
      meta,
      fromCsv: true,
    })
  })

  // 4b. Non-CSV XLSX Receipts (GCash / BDO / Cheque / Credit Note / ₱0)
  const csvReceiptSet = new Set(validS2.map((r) => r.receiptNo))
  for (const [rcptNo] of xlsxGroups.entries()) {
    if (csvReceiptSet.has(rcptNo)) continue
    const orderNumber = `XLSX-${tag}-${rcptNo}`
    const existingOrd = orderByNum.get(orderNumber) || orderByRcpt.get(rcptNo)
    const meta = extractXlsxMeta(rcptNo, null, 'POS Item', 0)

    if (existingOrd) {
      if (ordersMissingItems.has(existingOrd.order_number)) {
        for (const li of meta.lineItems) {
          backfillItemRows.push({
            sales_order_id: existingOrd.id,
            sku: li.sku,
            item_name: li.item_name,
            quantity: li.quantity,
            unit_price: li.unit_price,
            discount_amount: li.discount_amount,
            subtotal: li.subtotal,
          })
        }
      }
      continue
    }

    const cust = findCustomer(meta.customerName, meta.customerPhone)
    if (cust) matchedCustomerCount++

    const isOpenDp = !historicalSettled && !excludeOpenDpReceipts.has(rcptNo) && meta.itemNames.some((n) => /\bDP\b|DOWNPAY/i.test(n))
    const summaryLine = meta.itemNames.slice(0, 4).join(', ')

    ordersToCreate.push({
      receiptNo: rcptNo,
      csvLine: null,
      orderRow: {
        order_number: orderNumber,
        customer_id: cust ? cust.id : null,
        total_amount: meta.totalAmount,
        payment_status: isOpenDp ? 'Partial' : 'Paid',
        order_status: isOpenDp ? 'Pending' : 'Confirmed',
        branch: 'JAPA Dagupan (Main Branch)',
        order_type: 'sale',
        fulfillment_type: isOpenDp ? 'pickup' : 'walk_in',
        fulfillment_status: isOpenDp ? 'pending_staging' : 'handed_over',
        payment_terms: isOpenDp ? 'custom_deposit' : 'full_payment',
        amount_paid: meta.totalAmount,
        balance_due: 0,
        recipient_name: meta.customerName,
        recipient_phone: meta.customerPhone,
        tracking_number: rcptNo,
        shipping_fee: 0,
        subtotal_before_discount: meta.subtotalBeforeDiscount,
        discount_amount: meta.discountAmount,
        customer_notes: `[${tag} ${meta.staffName.replace('JAPA ', '')}] ${summaryLine}${meta.isCreditNote ? ' [Credit Note]' : ''}`,
        created_at: meta.createdAt,
      },
      lineItems: meta.lineItems,
      meta,
      fromCsv: false,
    })
  }

  console.log(`Prepared ${ordersToCreate.length} new sales_orders (${matchedCustomerCount} linked to CRM customers) + ${backfillItemRows.length} backfill item rows for existing orders.`)

  if (!IS_DRY_RUN && backfillItemRows.length > 0) {
    await insertAdaptive(url, key, 'sales_order_items', backfillItemRows, 15)
    console.log(`Backfilled ${backfillItemRows.length} missing sales_order_items.`)
  }

  if (!IS_DRY_RUN && ordersToCreate.length > 0) {
    const batchSize = 20
    for (let i = 0; i < ordersToCreate.length; i += batchSize) {
      const chunk = ordersToCreate.slice(i, i + batchSize)
      const created = await sbReq(url, key, 'sales_orders', {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify(chunk.map((x) => x.orderRow)),
      })
      const itemRows = []
      created.forEach((ord, idx) => {
        orderByNum.set(ord.order_number, ord)
        if (ord.tracking_number) orderByRcpt.set(ord.tracking_number, ord)
        for (const li of chunk[idx].lineItems) {
          itemRows.push({
            sales_order_id: ord.id,
            sku: li.sku,
            item_name: li.item_name,
            quantity: li.quantity,
            unit_price: li.unit_price,
            discount_amount: li.discount_amount,
            subtotal: li.subtotal,
          })
        }
      })
      await insertAdaptive(url, key, 'sales_order_items', itemRows, 15)
    }
    console.log(`Inserted ${ordersToCreate.length} sales_orders + their line items.`)
  }

  // 5. Build cash_transactions
  const txRows = []
  const posSalesCatId = catMap.get('POS Retail Sales').id

  // 5a. Initial Opening Anchor (October only; December carries live directly from Nov 30 closing)
  const firstOpening = s1.find((r) => r.entryKind === 'opening_balance')
  if (insertOpeningAnchor && firstOpening && firstOpening.amount > 0) {
    const txNo = `CSV-${tag}-OPEN-0001`
    if (!existingTxNos.has(txNo)) {
      txRows.push({
        transaction_no: txNo,
        branch_id: 'dagupan_main',
        cash_account_id: accounts.drawer.id,
        category_id: catMap.get('Register Change Float Addition').id,
        flow_type: 'inflow',
        accounting_bucket: 'treasury_transfer',
        sales_order_id: null,
        dispatch_vehicle: null,
        amount: firstOpening.amount,
        payment_method: 'cash',
        reference_no: `${tag}-OPEN-BAL`,
        source_module: 'manual',
        status: 'completed',
        payee_or_payer: 'Dagupan Register Opening Float',
        staff_name: 'JAPA Pearly',
        notes: `[CSV-IMPORT-${tag}] Opening Cash Drawer Float (${minDate})`,
        created_at: firstOpening.isoTimestamp,
      })
    }
  }

  // 5b. CSV Section 2 Cash POS Receipts -> Cash Drawer
  validS2.forEach((r, idx) => {
    const txNo = `CSV-${tag}-SALE-${String(idx + 1).padStart(4, '0')}`
    if (existingTxNos.has(txNo)) return
    const ord = orderByRcpt.get(r.receiptNo) || orderByNum.get(`CSV-${tag}-RCPT-${String(idx + 1).padStart(4, '0')}`)
    txRows.push({
      transaction_no: txNo,
      branch_id: 'dagupan_main',
      cash_account_id: accounts.drawer.id,
      category_id: posSalesCatId,
      flow_type: 'inflow',
      accounting_bucket: 'operating_inflow',
      sales_order_id: ord ? ord.id : null,
      dispatch_vehicle: null,
      amount: r.cashAmount,
      payment_method: 'cash',
      reference_no: ord ? ord.order_number : r.receiptNo,
      source_module: 'pos',
      status: 'completed',
      payee_or_payer: ord ? ord.recipient_name : r.summary,
      staff_name: 'JAPA Pearly',
      notes: `[CSV-IMPORT-${tag}] POS Receipt ${r.receiptNo}: ${r.summary}`,
      created_at: r.isoTimestamp,
    })
  })

  // 5c. Non-Cash XLSX Payment Splits (GCash / BDO / BPI / Cheque) — skip Cash (already in CSV) & Credit Note (store credit, no cash inflow!)
  let addedGcashTotal = 0
  let addedBdoTotal = 0
  let skippedCreditNotes = 0
  for (const [rcptNo] of xlsxGroups.entries()) {
    const meta = extractXlsxMeta(rcptNo, null, 'POS Item', 0)
    if (meta.isCreditNote) { skippedCreditNotes++; continue }
    const splits = parsePaymentSplits(meta.rawPayment, meta.totalAmount)
    const ord = orderByRcpt.get(rcptNo) || orderByNum.get(`XLSX-${tag}-${rcptNo}`)

    let splitIdx = 0
    for (const sp of splits) {
      if (sp.method === 'cash' || sp.method === 'credit_note' || sp.amount <= 0) continue
      splitIdx++
      const txNo = `XLSX-${tag}-${rcptNo}-${splitIdx}`
      if (existingTxNos.has(txNo)) continue

      const isGcash = sp.method === 'gcash'
      const isCheque = sp.method === 'cheque'
      const targetAcc = isGcash ? accounts.gcash : accounts.bdo
      if (isGcash) addedGcashTotal += sp.amount
      else addedBdoTotal += sp.amount

      txRows.push({
        transaction_no: txNo,
        branch_id: 'dagupan_main',
        cash_account_id: targetAcc.id,
        category_id: posSalesCatId,
        flow_type: 'inflow',
        accounting_bucket: 'operating_inflow',
        sales_order_id: ord ? ord.id : null,
        dispatch_vehicle: null,
        amount: sp.amount,
        payment_method: isGcash ? 'ewallet' : isCheque ? 'check' : 'bank_transfer',
        reference_no: rcptNo,
        source_module: 'pos',
        status: 'completed',
        payee_or_payer: meta.customerName,
        staff_name: meta.staffName,
        notes: `[${tag} EXCEL] ${meta.itemNames.slice(0, 3).join(', ')} (${meta.rawPayment})`,
        created_at: meta.createdAt,
      })
    }
  }

  // 5d. Section 1 Drawer Entries
  let s1TxIdx = 0
  for (const r of s1) {
    if (r.entryKind !== 'transaction') continue
    const absAmt = Math.abs(r.amount)
    if (absAmt <= 0) continue
    s1TxIdx++
    const txNo = `CSV-${tag}-DRW-${String(s1TxIdx).padStart(4, '0')}`
    if (existingTxNos.has(txNo)) continue

    const cat = catMap.get(r.categoryName) || catMap.get(r.flowType === 'inflow' ? 'Miscellaneous Inflow' : 'Other Store Expenses')
    txRows.push({
      transaction_no: txNo,
      branch_id: 'dagupan_main',
      cash_account_id: accounts.drawer.id,
      category_id: cat.id,
      flow_type: r.flowType,
      accounting_bucket: r.accountingBucket,
      sales_order_id: null,
      dispatch_vehicle: r.dispatchVehicle || null,
      staff_name: r.extractedStaff || 'JAPA Pearly',
      amount: absAmt,
      payment_method: 'cash',
      reference_no: `DRW-${r.date.replace(/-/g, '')}-${s1TxIdx}`,
      source_module: r.sourceModule,
      status: 'completed',
      payee_or_payer: r.extractedStaff || r.notes || r.categoryName,
      notes: `[CSV-IMPORT-${tag}] ${r.notes || r.categoryName}`,
      created_at: r.isoTimestamp,
    })
  }

  // 5e. Daily Reconciliations + Overnight Carryover Syncs
  const allDates = [...new Set([...s1.map((x) => x.shiftDate), ...validS2.map((x) => x.date)])].sort()
  const recRows = []
  let runningBalance = firstOpening ? firstOpening.amount : 0

  allDates.forEach((d, dayIdx) => {
    const dayS1 = s1.filter((x) => x.shiftDate === d)
    const dayS2 = validS2.filter((x) => x.date === d)

    const openings = dayS1.filter((x) => x.entryKind === 'opening_balance')
    const closings = dayS1.filter((x) => x.entryKind === 'closing_balance')
    const ops = dayS1.filter((x) => x.entryKind === 'transaction')

    // Skip open morning-only snapshot day (Dec 3 with 0 sales, 0 ops, 0 close)
    if (dayS2.length === 0 && ops.length === 0 && closings.length === 0 && openings.length > 0) {
      return
    }

    const opening = openings.length > 0 ? openings[0].amount : runningBalance
    if (dayIdx > 0 && openings.length > 0) {
      const gap = Number((opening - runningBalance).toFixed(2))
      if (Math.abs(gap) >= 0.01) {
        const isPos = gap > 0
        const syncTxNo = `CSV-${tag}-SYNC-${String(dayIdx).padStart(2, '0')}`
        if (!existingTxNos.has(syncTxNo)) {
          txRows.push({
            transaction_no: syncTxNo,
            branch_id: 'dagupan_main',
            cash_account_id: accounts.drawer.id,
            category_id: catMap.get(isPos ? 'Cash Count Overage' : 'Cash Count Shortage / Reversal').id,
            flow_type: isPos ? 'inflow' : 'outflow',
            accounting_bucket: 'treasury_transfer',
            sales_order_id: null,
            dispatch_vehicle: null,
            amount: Math.abs(gap),
            payment_method: 'cash',
            reference_no: `ROLLOVER-${d}`,
            source_module: 'manual',
            status: 'completed',
            payee_or_payer: 'Overnight Carryover Sync',
            staff_name: 'JAPA Pearly',
            notes: `[CSV-IMPORT-${tag}] Overnight carryover sync (${runningBalance.toFixed(2)} -> ${opening.toFixed(2)})`,
            created_at: `${d}T07:59:00+08:00`,
          })
        }
        runningBalance = Number((runningBalance + gap).toFixed(2))
      }
    } else if (dayIdx === 0 && openings.length > 0) {
      runningBalance = opening
    }

    const posSales = dayS2.reduce((sum, r) => sum + r.cashAmount, 0)
    const addIn = ops.filter((r) => r.amount > 0).reduce((s, r) => s + r.amount, 0)
    const outflows = ops.filter((r) => r.amount < 0).reduce((s, r) => s + Math.abs(r.amount), 0)
    const totalInflows = Number((posSales + addIn).toFixed(2))
    const expected = Number((opening + totalInflows - outflows).toFixed(2))
    const ending = closings.length > 0 ? Math.abs(closings[closings.length - 1].amount) : expected
    const variance = Number((ending - expected).toFixed(2))
    runningBalance = ending

    if (!existingRecDates.has(d)) {
      recRows.push({
        branch_id: 'dagupan_main',
        cash_account_id: accounts.drawer.id,
        shift_opened_at: `${d}T08:30:00+08:00`,
        shift_closed_at: `${d}T19:30:00+08:00`,
        opening_balance: Number(opening.toFixed(2)),
        total_inflows: totalInflows,
        total_outflows: Number(outflows.toFixed(2)),
        expected_amount: expected,
        actual_amount: Number(ending.toFixed(2)),
        variance_reason: Math.abs(variance) > 0.05 ? `[CSV-IMPORT-${tag}] Variance ₱${variance.toFixed(2)}` : `[CSV-IMPORT-${tag}] Verified Balanced`,
        status: Math.abs(variance) > 1 ? 'discrepancy_flagged' : 'approved',
      })
    }
  })

  const maxVariance = recRows.reduce((m, r) => Math.max(m, Math.abs(r.actual_amount - r.expected_amount)), 0)
  const drawerEnd = runningBalance

  if (insertClosingHandover && drawerEnd > 0) {
    const closeTxNo = `CSV-${tag}-CLOSE-0001`
    if (!existingTxNos.has(closeTxNo)) {
      txRows.push({
        transaction_no: closeTxNo,
        branch_id: 'dagupan_main',
        cash_account_id: accounts.drawer.id,
        category_id: catMap.get('POS Cash Drawer Float Return').id,
        flow_type: 'outflow',
        accounting_bucket: 'treasury_transfer',
        sales_order_id: null,
        dispatch_vehicle: null,
        amount: drawerEnd,
        payment_method: 'cash',
        reference_no: `${tag}-CLOSE-HANDOVER`,
        source_module: 'manual',
        status: 'completed',
        payee_or_payer: 'Month-End Carryover to Next Month',
        staff_name: 'JAPA Pearly',
        notes: `[CSV-IMPORT-${tag}] Month-end physical drawer carryover handed to Nov 2 opening float`,
        created_at: `${maxDate}T20:18:00+08:00`,
      })
    }
  }

  console.log(`Prepared ${txRows.length} cash_transactions (GCash inflow +₱${addedGcashTotal.toFixed(2)}, BDO/Cheque inflow +₱${addedBdoTotal.toFixed(2)}, skipped Credit Notes=${skippedCreditNotes}).`)
  console.log(`Prepared ${recRows.length} cash_reconciliations (max daily variance: ₱${maxVariance.toFixed(2)}, final drawer balance: ₱${drawerEnd.toFixed(2)}).`)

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

  if (!IS_DRY_RUN) {
    await insertAdaptive(url, key, 'cash_transactions', normalizedTxRows, 25)
    if (recRows.length > 0) {
      await insertAdaptive(url, key, 'cash_reconciliations', recRows, 15)
    }
    console.log(`Committed ${normalizedTxRows.length} cash_transactions & ${recRows.length} cash_reconciliations for ${tag}.`)
  }

  return { addedGcashTotal, addedBdoTotal, drawerEnd, hadNewNonCashTx: txRows.some((t) => t.transaction_no.startsWith(`XLSX-${tag}-`)) }
}

async function syncCustomersAndAccounts(url, key) {
  console.log('\n==================== POST-IMPORT SYNC ====================')
  const updatedAccs = await sbReq(url, key, "cash_accounts?branch_id=eq.dagupan_main&is_archived=eq.false&select=account_name,current_balance&order=account_name.asc")
  console.log('Live Dagupan Account Balances (auto-synced by DB trigger):')
  for (const a of updatedAccs) {
    if (Number(a.current_balance) !== 0) {
      console.log(`  ${a.account_name}: ₱${Number(a.current_balance).toFixed(2)}`)
    }
  }

  // 2. Recompute CRM customer lifetime totals across ALL non-cancelled sales_orders (Oct + Nov + Dec)
  const allOrders = await fetchAllPages(url, key, 'sales_orders?select=customer_id,total_amount,order_status,created_at&customer_id=not.is.null')
  const allCustomers = await fetchAllPages(url, key, 'customers?select=id,customer_type,total_orders,total_spent,loyalty_tier,loyalty_points')
  const custById = new Map(allCustomers.map((c) => [c.id, c]))

  const agg = new Map()
  for (const o of allOrders) {
    if (!o.customer_id || o.order_status === 'Cancelled') continue
    const prev = agg.get(o.customer_id) || { count: 0, spent: 0, lastDate: o.created_at }
    prev.count += 1
    prev.spent = Number((prev.spent + Number(o.total_amount || 0)).toFixed(2))
    if (o.created_at > prev.lastDate) prev.lastDate = o.created_at
    agg.set(o.customer_id, prev)
  }

  const updates = []
  for (const [custId, stat] of agg.entries()) {
    const cur = custById.get(custId)
    if (!cur) continue
    const pts = Math.floor(stat.spent / 100)
    const isB2B = ['Corporate', 'Government', 'Reseller', 'Govt Account'].includes(cur.customer_type || '')
    const tier = isB2B ? cur.loyalty_tier : (stat.count >= 5 || stat.spent >= 15000 ? 'VIP Loyal' : stat.count >= 2 ? 'Repeat Buyer' : 'New Customer')
    if (cur.total_orders !== stat.count || Math.abs((cur.total_spent || 0) - stat.spent) > 0.01 || cur.loyalty_points !== pts || cur.loyalty_tier !== tier) {
      updates.push({ id: custId, total_orders: stat.count, total_spent: stat.spent, loyalty_points: pts, loyalty_tier: tier, last_order_date: stat.lastDate })
    }
  }

  console.log(`CRM Customer aggregates: ${agg.size} customers with orders across Oct+Nov+Dec; ${updates.length} customers need updated totals/tiers.`)
  if (!IS_DRY_RUN && updates.length > 0) {
    for (let i = 0; i < updates.length; i += 25) {
      await Promise.all(
        updates.slice(i, i + 25).map((u) =>
          sbReq(url, key, `customers?id=eq.${u.id}`, {
            method: 'PATCH',
            body: JSON.stringify({
              total_orders: u.total_orders,
              total_spent: u.total_spent,
              loyalty_points: u.loyalty_points,
              loyalty_tier: u.loyalty_tier,
              last_order_date: u.last_order_date,
            }),
          })
        )
      )
    }
    console.log(`Updated ${updates.length} customer records in Supabase.`)
  }
}

async function main() {
  const { url, key } = loadEnv()
  console.log(IS_DRY_RUN ? 'Running in DRY-RUN mode (no DB writes)...' : 'Running in LIVE COMMIT mode...')

  const [rawAccounts, rawCategories, customers] = await Promise.all([
    sbReq(url, key, "cash_accounts?branch_id=eq.dagupan_main&is_archived=eq.false&select=id,account_name,account_type,current_balance"),
    sbReq(url, key, 'cash_categories?select=id,category_name,flow_type,accounting_bucket'),
    fetchAllPages(url, key, 'customers?select=id,name,contact_number'),
  ])

  const drawer = rawAccounts.find((a) => a.account_type === 'cash_drawer')
  const gcash = rawAccounts.find((a) => a.account_type === 'ewallet')
  const bdo = rawAccounts.find((a) => /BDO/i.test(a.account_name))
  if (!drawer || !gcash || !bdo) throw new Error('Missing Dagupan cash/bank accounts!')

  const accounts = { drawer, gcash, bdo }
  const catMap = new Map(rawCategories.map((c) => [c.category_name, c]))
  const findCustomer = buildCustomerLookup(customers)

  const ctx = { url, key, accounts, catMap, findCustomer }

  await processMonthImport(ctx, {
    tag: 'OCT26',
    label: 'October 1 to 31, 2026',
    csvRelPath: 'excel/Cash Records (JAPA GLOBAL DAGUPAN) (October 1 to 31, 2026).csv',
    xlsxRelPath: 'excel/Transaction Details (JAPA GLOBAL DAGUPAN) (October 1 to 31, 2026).xlsx',
    historicalSettled: true,
    insertOpeningAnchor: true,
    insertClosingHandover: true,
  })

  await processMonthImport(ctx, {
    tag: 'DEC26',
    label: 'December 1 to 3, 2026',
    csvRelPath: 'excel/Cash Records (JAPA GLOBAL DAGUPAN) (December 1 to 3, 2026).csv',
    xlsxRelPath: 'excel/Transaction Details (JAPA GLOBAL DAGUPAN) (December 1 to 3, 2026).xlsx',
    historicalSettled: false,
    insertOpeningAnchor: false,
    insertClosingHandover: false,
    // Robinson Mislang Lozano 1st DP paid at 16:25 and final balance paid 85m later at 17:50 on Dec 1
    excludeOpenDpReceipts: new Set(['0112202616252457']),
  })

  await syncCustomersAndAccounts(url, key)
  console.log('\nDone.')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
