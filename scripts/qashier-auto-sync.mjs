import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

// ── CLI Flags ─────────────────────────────────────────────────────────────────
const args = process.argv.slice(2)
const DRY_RUN = args.includes('--dry-run')
const PROMOTE = args.includes('--promote')
const STAGING_ONLY_PROMOTE = args.includes('--staging-only-promote')
const daysArg = args.find((a) => a.startsWith('--days='))
const DAYS = Math.min(Math.max(parseInt(daysArg ? daysArg.split('=')[1] : '3', 10) || 3, 1), 31)
const branchArg = args.find((a) => a.startsWith('--branch='))
const BRANCH_FILTER = branchArg ? branchArg.split('=')[1].trim() : 'all'

const STORES = [
  { qashierStoreId: 'Rpx3vSc4eveZLOmEH6je', branchId: 'dagupan_main', branchLabel: 'JAPA Dagupan (Main Branch)', storeName: 'JAPA GLOBAL DAGUPAN' },
  { qashierStoreId: 'v6ChceZvUgXbQ6xQqJxZ', branchId: 'manila_branch', branchLabel: 'JAPA Manila', storeName: 'JAPA GLOBAL MANILA' },
].filter((s) => BRANCH_FILTER === 'all' || s.branchId === BRANCH_FILTER)

const GENERIC_CUSTOMERS = new Set(['', '-', 'CASH', 'WALK IN', 'WALK-IN', 'WALKIN', 'CLIENT', 'CUSTOMER'])

// ── Env Loading (Never logs secret values) ────────────────────────────────────
function loadLocalEnv() {
  const envPath = path.join(process.cwd(), '.env.local')
  if (!fs.existsSync(envPath)) return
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

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100
}

function sha256Hex(value) {
  return crypto.createHash('sha256').update(value).digest('hex')
}

function epochSecKey(isoStr) {
  const ms = Date.parse(isoStr)
  return Number.isNaN(ms) ? isoStr : String(Math.floor(ms / 1000))
}

function phtDateKey(isoStr) {
  const ms = Date.parse(isoStr)
  if (Number.isNaN(ms)) return ''
  return new Date(ms + 8 * 3600 * 1000).toISOString().slice(0, 10)
}

function phtDateTimeIso(isoStr) {
  const ms = Date.parse(isoStr)
  if (Number.isNaN(ms)) return isoStr
  return `${new Date(ms + 8 * 3600 * 1000).toISOString().slice(0, 19)}+08:00`
}

function phtWindowIso(daysBack) {
  const nowMs = Date.now()
  const phtNow = new Date(nowMs + 8 * 3600 * 1000)
  const todayStr = phtNow.toISOString().slice(0, 10)
  const todayStart = Date.parse(`${todayStr}T00:00:00+08:00`)
  const startMs = todayStart - (daysBack - 1) * 86400 * 1000
  const endMs = todayStart + 86400 * 1000
  return {
    todayStr,
    startIso: new Date(startMs).toISOString(),
    endIso: new Date(endMs).toISOString(),
    todayStartIso: new Date(todayStart).toISOString(),
    todayEndIso: new Date(endMs).toISOString(),
    todayStartMs: todayStart,
    todayEndMs: endMs - 1,
  }
}

function normalizePhone(raw) {
  const digits = String(raw || '').replace(/\D/g, '')
  if (digits.startsWith('639') && digits.length === 12) return '0' + digits.slice(2)
  return digits.length >= 7 ? digits : ''
}

function mapStaffLabel(raw) {
  const s = String(raw || '').trim().toUpperCase()
  if (s.includes('PEARLY')) return 'JAPA Pearly'
  if (s.includes('LANIE')) return 'JAPA Lanie'
  if (s.includes('ROSE')) return 'JAPA Rose'
  if (s.includes('JOCEL')) return 'JAPA Jocel'
  return raw && String(raw).trim() ? String(raw).trim() : 'JAPA Staff'
}

function computeLoyaltyTier(totalSpent, totalOrders, currentTier) {
  if (currentTier === 'Corporate') return 'Corporate'
  if (totalSpent >= 15000 || totalOrders >= 5) return 'VIP Loyal'
  if (totalOrders >= 2 || totalSpent >= 3000) return 'Repeat Buyer'
  return 'New Customer'
}

// ── Supabase REST Helpers (service_role) ──────────────────────────────────────
function sbHeaders(extra = {}) {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  return {
    apikey: key,
    Authorization: `Bearer ${key}`,
    'Content-Type': 'application/json',
    ...extra,
  }
}

async function sbFetch(relPath, init = {}) {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL.replace(/\/+$/, '')
  const res = await fetch(`${base}/rest/v1/${relPath}`, {
    ...init,
    headers: sbHeaders(init.headers || {}),
  })
  const text = await res.text()
  let data = null
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    data = text
  }
  if (!res.ok) {
    throw new Error(`Supabase ${init.method || 'GET'} ${relPath} failed (${res.status}): ${JSON.stringify(data)}`)
  }
  return data
}

async function sbFetchAll(table, select, filter = '', pageSize = 1000) {
  const out = []
  let offset = 0
  while (true) {
    const sep = filter ? `&${filter}` : ''
    const chunk = await sbFetch(`${table}?select=${encodeURIComponent(select)}${sep}&limit=${pageSize}&offset=${offset}`)
    if (!Array.isArray(chunk) || chunk.length === 0) break
    out.push(...chunk)
    if (chunk.length < pageSize) break
    offset += pageSize
  }
  return out
}

// ── Firestore Value Unwrapper & Normalizers (matches lib/qashier/normalizers.ts) ──
function unwrapFirestoreValue(val) {
  if (val === null || val === undefined) return val
  if (Array.isArray(val)) return val.map(unwrapFirestoreValue)
  if (typeof val !== 'object') return val
  if ('stringValue' in val) return val.stringValue ?? null
  if ('booleanValue' in val) return val.booleanValue ?? null
  if ('nullValue' in val) return null
  if ('timestampValue' in val) return val.timestampValue ?? null
  if ('referenceValue' in val) return val.referenceValue ?? null
  if ('doubleValue' in val) return Number(val.doubleValue ?? 0)
  if ('integerValue' in val) return Number(val.integerValue ?? 0)
  if ('arrayValue' in val) return Array.isArray(val.arrayValue?.values) ? val.arrayValue.values.map(unwrapFirestoreValue) : []
  if ('mapValue' in val) {
    const out = {}
    for (const [k, v] of Object.entries(val.mapValue?.fields || {})) out[k] = unwrapFirestoreValue(v)
    return out
  }
  const plain = {}
  for (const [k, v] of Object.entries(val)) plain[k] = unwrapFirestoreValue(v)
  return plain
}

function unwrapDoc(row) {
  const doc = row?.document && typeof row.document === 'object' ? row.document : row
  if (doc?.fields && typeof doc.fields === 'object') {
    const unwrapped = unwrapFirestoreValue({ mapValue: { fields: doc.fields } })
    const fullName = typeof doc.name === 'string' ? doc.name : ''
    const docId = fullName ? fullName.split('/').pop() || null : null
    return {
      ...unwrapped,
      ...(docId ? { _firestoreId: docId, _firestorePath: fullName } : {}),
      ...(doc.createTime ? { _createTime: doc.createTime } : {}),
      ...(doc.updateTime ? { _updateTime: doc.updateTime } : {}),
    }
  }
  return row || {}
}

function pickString(obj, keys) {
  for (const k of keys) {
    const v = obj[k]
    if (typeof v === 'string' && v.trim()) return v.trim()
    if (typeof v === 'number' && Number.isFinite(v)) return String(v)
  }
  return null
}

function toNumber(val, fallback = 0) {
  if (typeof val === 'number') return Number.isFinite(val) ? val : fallback
  if (typeof val === 'string') {
    const n = Number(val.replace(/[₱P,\s]/g, '').trim())
    return Number.isFinite(n) ? n : fallback
  }
  return fallback
}

function toNullableNumber(val) {
  if (val === null || val === undefined || val === '') return null
  const n = toNumber(val, Number.NaN)
  return Number.isFinite(n) ? n : null
}

function toIsoTimestamp(val) {
  if (typeof val === 'number' && Number.isFinite(val)) {
    const d = new Date(val > 1e12 ? val : val * 1000)
    if (!Number.isNaN(d.getTime())) return d.toISOString()
  }
  if (typeof val === 'string' && val.trim()) {
    const d = new Date(val.trim())
    if (!Number.isNaN(d.getTime())) return d.toISOString()
  }
  return new Date().toISOString()
}

function classifyCashAction(rawType, notes, amount) {
  const hay = `${rawType || ''} ${notes || ''}`.toUpperCase()
  if (hay.includes('BEGINNING') || hay.includes('OPENING')) return 'OPENING_BALANCE'
  if (hay.includes('ENDING') || hay.includes('CLOSING')) return 'ENDING_BALANCE'
  if (hay.includes('TALLY') || hay.includes('COUNT')) return 'TALLY'
  if (hay.includes('CASH_IN') || hay.includes('CASH IN') || String(rawType || '').toUpperCase() === 'IN') return 'CASH_IN'
  if (hay.includes('CASH_OUT') || hay.includes('CASH OUT') || String(rawType || '').toUpperCase() === 'OUT') return 'CASH_OUT'
  if (hay.includes('SALE') && amount >= 0) return 'CASH_SALE'
  return amount > 0 ? 'CASH_IN' : amount < 0 ? 'CASH_OUT' : 'OTHER'
}

function normalizeCashLog(rawRow, branchId, qashierStoreId, idx) {
  const raw = unwrapDoc(rawRow)
  const qashierRecordId = pickString(raw, ['_firestoreId', 'id', 'cashTransactionId', 'recordId'])
  const summaryLabel = pickString(raw, ['summary', 'type', 'actionType', 'cashType', 'transactionType', 'kind']) ?? (raw.tallyTransaction ? 'Tally' : null)
  const notes = pickString(raw, ['cashTransactionNotes', 'notes', 'note', 'remarks', 'remark', 'reason', 'description'])
  const staffName = pickString(raw, ['staffName', 'staff', 'cashierName', 'employeeName', 'userName', 'createdByName', 'createdBy'])

  let amount = toNumber(raw.amount ?? raw.cashAmount ?? raw.value ?? raw.totalAmount ?? raw.cashInOutAmount, 0)
  const resolvedSummary = summaryLabel ?? (amount < 0 ? 'Cash Out' : 'Cash In')
  if ((resolvedSummary.toUpperCase().includes('OUT') || resolvedSummary.toUpperCase() === 'ENDING BALANCE') && amount > 0 && raw.amount === undefined) {
    amount = -Math.abs(amount)
  }
  const actionType = classifyCashAction(resolvedSummary, notes, amount)
  const occurredAt = toIsoTimestamp(raw.cashTransactionDate ?? raw.occurredAt ?? raw.createdAt ?? raw.timestamp ?? raw._createTime ?? raw.date)
  const isTally = Boolean(raw.tallyTransaction) || actionType === 'TALLY' || actionType === 'ENDING_BALANCE'
  const systemExpected = toNullableNumber(raw.systemExpectedAmount ?? raw.expectedAmount ?? raw.systemAmount ?? (isTally ? raw.previousCashAmount : undefined))
  const manualCounted = toNullableNumber((isTally ? raw.manuallyCountedAmount : undefined) ?? raw.manualCountedAmount ?? raw.actualAmount ?? raw.countedAmount)
  const variance = toNullableNumber(raw.varianceAmount ?? raw.variance) ?? (manualCounted !== null && systemExpected !== null ? round2(manualCounted - systemExpected) : null)
  const stillValid = raw.stillValid === undefined ? true : Boolean(raw.stillValid)
  const hashInput = qashierRecordId
    ? `${branchId}|fs|${qashierRecordId}`
    : `${branchId}|${actionType}|${occurredAt}|${amount.toFixed(2)}|${staffName || ''}|${notes || ''}|${idx}`

  return {
    deterministic_hash: sha256Hex(hashInput),
    qashier_record_id: qashierRecordId,
    branch_id: branchId,
    qashier_store_id: qashierStoreId,
    action_type: actionType,
    summary_label: resolvedSummary,
    amount,
    system_expected_amount: systemExpected,
    manual_counted_amount: manualCounted,
    variance_amount: variance,
    notes,
    staff_name: staffName,
    still_valid: stillValid,
    occurred_at: occurredAt,
    raw_payload: raw,
    synced_at: new Date().toISOString(),
  }
}

function parseFirestorePaymentSplits(raw, netAmount) {
  const detailList = raw.paymentMethodDetailList
  if (Array.isArray(detailList) && detailList.length > 0) {
    const splits = detailList
      .map((entry) => {
        if (!entry || typeof entry !== 'object') return null
        const method = pickString(entry, ['paymentMethodName', 'paymentMethod', 'paymentType', 'name', 'type'])
        const amount = toNumber(entry.amount ?? entry.value ?? entry.paidAmount, 0)
        return method ? { method, amount } : null
      })
      .filter(Boolean)
    if (splits.length > 0) return splits
  }
  const scalar = pickString(raw, ['paymentMethod', 'paymentType', 'payMethod', 'payment'])
  if (!scalar) return []
  return [{ method: scalar, amount: netAmount }]
}

function normalizeSale(rawRow, branchId, qashierStoreId, idx) {
  const raw = unwrapDoc(rawRow)
  const qashierOrderId = pickString(raw, ['_firestoreId', 'id', 'orderId', 'transactionId'])
  const transactedAt = toIsoTimestamp(raw.transactionDate ?? raw.transactedAt ?? raw.createdAt ?? raw.paymentDate ?? raw._createTime ?? raw.date)
  const receiptNo =
    pickString(raw, ['receiptNo', 'receiptNumber', 'receipt_no', 'invoiceNo', 'orderNo', 'transactionNo', 'number']) ||
    qashierOrderId ||
    `QASH-${branchId}-${sha256Hex(`${transactedAt}|${idx}|${JSON.stringify(raw)}`).slice(0, 14)}`

  const phBir = raw.phBir && typeof raw.phBir === 'object' ? raw.phBir : null
  const discount = toNumber(raw.discountAmount ?? raw.totalDiscountAmount ?? raw.totalDiscount ?? raw.discount ?? (phBir ? toNumber(phBir.normalDiscount, 0) + toNumber(phBir.totalBirDiscountAmount, 0) : undefined), 0)
  const fallbackGross = toNumber(raw.grossAmount ?? raw.grossSales ?? (toNumber(phBir?.originalSubtotal, 0) > 0 ? phBir.originalSubtotal : undefined) ?? raw.subtotal ?? raw.amount, 0)
  const net = toNumber(raw.netAmount ?? raw.netSales ?? raw.totalPaid ?? raw.finalAmount ?? raw.totalAmount ?? phBir?.totalAmount ?? raw.total, round2(fallbackGross - discount))
  const gross = fallbackGross > 0 ? fallbackGross : round2(net + discount)
  const tax = toNumber(raw.taxAmount ?? raw.vatAmount ?? phBir?.vatAmount ?? raw.totalTax ?? raw.tax, 0)
  const isVoided = Boolean(raw.voided) || Boolean(raw.isVoided) || Boolean(raw.isVoid) || Boolean(raw.cancelled) || raw.stillValid === false || String(raw.status || '').toUpperCase().includes('VOID')
  const isRefunded = Boolean(raw.refunded) || String(raw.status || '').toUpperCase().includes('REFUND')
  const paymentSplits = parseFirestorePaymentSplits(raw, net)
  const paymentMethod = paymentSplits.length > 1 ? paymentSplits.map((s) => s.method).join(' + ') : paymentSplits[0]?.method || pickString(raw, ['paymentMethod', 'paymentType', 'payMethod', 'payment'])
  const rawItems = raw.transactionItem ?? raw.items ?? raw.orderItems ?? raw.products ?? raw.lineItems ?? []

  return {
    receipt_no: receiptNo,
    branch_id: branchId,
    qashier_store_id: qashierStoreId,
    qashier_order_id: qashierOrderId,
    gross_amount: gross || net,
    discount_amount: discount,
    tax_amount: tax,
    net_amount: net,
    payment_method: paymentMethod,
    payment_splits: paymentSplits,
    status: isVoided ? 'VOIDED' : isRefunded ? 'REFUNDED' : 'COMPLETED',
    customer_qashier_id: pickString(raw, ['customerId', 'customer_qashier_id', 'memberId']),
    customer_name: pickString(raw, ['customerName', 'memberName', 'customer']),
    cashier_name: pickString(raw, ['cashierName', 'staffName', 'cashier', 'employeeName', 'createdByName']),
    items: Array.isArray(rawItems) ? rawItems : [],
    still_valid: raw.stillValid === undefined ? !isVoided : Boolean(raw.stillValid),
    transacted_at: transactedAt,
    raw_payload: raw,
    synced_at: new Date().toISOString(),
  }
}

// ── Drawer Classifier (mirrors lib/cashflow/csv-importer.ts) ──────────────────
function cleanStaffName(raw) {
  const cleaned = String(raw || '')
    .replace(/\(.*?\)/g, '')
    .replace(/13TH\s*MONTH(\s*PAY)?|FULL SALARY|PARTIAL SALARY|PARTIZL SALARY|PARTIAL PAYMENT TO|PAYMENT TO|SALARY|OVERTIME|PAYROLL|SAHOD|BONUS|ADVANCE|BUDGET|INCENTIVES?|LABOR|\bCA\b|\bOT\b|PAYMENT|SEWER/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  return cleaned || null
}

function resolveOwnerPersonLabel(n) {
  if (/JYZXR/.test(n)) return 'JYZXR'
  if (/YAN\s*YAN|YANYZN|YANYAN/.test(n)) return 'Yanyan'
  if (/SIR\s*PAT(RICK)?/.test(n)) return 'Sir Patrick'
  if (/SIR\s*ARNE[LK]/.test(n)) return 'Sir Arnel'
  return 'Belinda Dee'
}

function classifyDrawerEntry(notes, amount) {
  const n = String(notes || '').toUpperCase().trim()
  const flowType = amount >= 0 ? 'inflow' : 'outflow'

  if (/BEG[A-Z]*\s*(BAL|BZL|BAP|BL)|^BEGG?IN(N|J)?|^BEGINJ|OPENING\s*(BAL|FLOAT)?/.test(n) || n === 'BEG BALANCE') {
    return { entryKind: 'opening_balance', categoryName: 'Register Change Float Addition', accountingBucket: 'treasury_transfer', flowType: 'inflow', dispatchVehicle: null, extractedStaff: null, ownerPersonLabel: null, signCorrected: amount < 0, sourceModule: 'manual' }
  }
  if (/ENDING|END\s*BAL|BALACE|BALNCE|BALANCD|BAPANCE/.test(n) && !/GALANCE/.test(n)) {
    return { entryKind: 'closing_balance', categoryName: 'POS Cash Drawer Float Return', accountingBucket: 'treasury_transfer', flowType: 'outflow', dispatchVehicle: null, extractedStaff: null, ownerPersonLabel: null, signCorrected: amount > 0, sourceModule: 'manual' }
  }
  if (/^OVER\b|\bOVER\b|\bSHORT\b|SHORTAGE|ENDING\s*GALANCE/.test(n) || /REVERS|WRONG\s*(INPUT|NAME|NMAE|ENTRY|AMOUNT)|^WRONG/.test(n)) {
    return { entryKind: 'transaction', categoryName: amount >= 0 ? 'Cash Count Overage' : 'Cash Count Shortage / Reversal', accountingBucket: 'treasury_transfer', flowType, dispatchVehicle: null, extractedStaff: null, ownerPersonLabel: null, sourceModule: 'manual' }
  }
  if (/(DEPOS[IO]+T|DEPO\s*BDO|BDO\s*DEP|DEPOSITBDO|DEPOSIT.*BPI|BANK\s*DEP)/.test(n) && amount < 0) {
    return { entryKind: 'transaction', categoryName: 'BDO Bank Deposit Out', accountingBucket: 'treasury_transfer', flowType: 'outflow', dispatchVehicle: null, extractedStaff: null, ownerPersonLabel: null, sourceModule: 'transfer' }
  }
  if (/BUDGET\s*(TO\s*)?MANILA|PADALA\s*(SA\s*)?MANILA|MANILA\s*BUDGET/.test(n) && amount < 0) {
    return { entryKind: 'transaction', categoryName: 'Inter-Branch Transfer Out', accountingBucket: 'treasury_transfer', flowType: 'outflow', dispatchVehicle: null, extractedStaff: null, ownerPersonLabel: null, sourceModule: 'transfer' }
  }
  if (/WITHDRAW|WITHRAW|DOLLAR|FLOAT|ADD.*CASH|CASH.*ADD|CASH\s*FROM/.test(n) && amount > 0) {
    return { entryKind: 'transaction', categoryName: 'Bank / Vault Withdrawal In', accountingBucket: 'treasury_transfer', flowType: 'inflow', dispatchVehicle: null, extractedStaff: null, ownerPersonLabel: null, sourceModule: 'transfer' }
  }
  if (/SUBCONTR|SEWER|PAYMENT TO (?!.*BDO)/.test(n) && amount < 0) {
    return { entryKind: 'transaction', categoryName: 'Subcontractor / Sewer Payout', accountingBucket: 'operating_outflow', flowType: 'outflow', dispatchVehicle: null, extractedStaff: cleanStaffName(n), ownerPersonLabel: null, sourceModule: 'procurement' }
  }
  if (/INCENTIVE/.test(n) && amount < 0) {
    return { entryKind: 'transaction', categoryName: 'Staff Performance Incentive', accountingBucket: 'operating_outflow', flowType: 'outflow', dispatchVehicle: null, extractedStaff: cleanStaffName(n), ownerPersonLabel: null, sourceModule: 'payroll' }
  }
  if (/SALARY|SALARIES|WAGE|LABOR|ADVANCE|\bCA\b|C\.A\.|\bOT\b|OVERTIME|13TH|BONUS|PAYROLL|SAHOD/.test(n) && amount < 0) {
    return { entryKind: 'transaction', categoryName: 'Staff Cash Advance / Payroll', accountingBucket: 'operating_outflow', flowType: 'outflow', dispatchVehicle: null, extractedStaff: cleanStaffName(n), ownerPersonLabel: null, sourceModule: 'payroll' }
  }
  if (/BOARDING|TUITION|ABULOY|BEREAVE|TULONG/.test(n) && amount < 0) {
    return { entryKind: 'transaction', categoryName: 'Staff Housing & Benefits', accountingBucket: 'operating_outflow', flowType: 'outflow', dispatchVehicle: null, extractedStaff: null, ownerPersonLabel: null, sourceModule: 'opex' }
  }
  if (/ELECTRIC\s*BILL|WATER\s*BILL|PLDT|CONVERGE|WIFI|INTERNET|MERALCO|CENPELCO/.test(n) && amount < 0 && !/CASH\s*TO\s*SIR\s*ARNEL/.test(n)) {
    return { entryKind: 'transaction', categoryName: 'Utilities & OpEx', accountingBucket: 'operating_outflow', flowType: 'outflow', dispatchVehicle: null, extractedStaff: null, ownerPersonLabel: null, sourceModule: 'opex' }
  }
  if (/TOYOTA\s*PAYMENT|GUANZON|\bHULOG\b|AMORT|INSTALLMENT|\bLOAN\b/.test(n) && amount < 0) {
    return { entryKind: 'transaction', categoryName: 'Vehicle & Loan Installments', accountingBucket: 'operating_outflow', flowType: 'outflow', dispatchVehicle: null, extractedStaff: null, ownerPersonLabel: null, sourceModule: 'opex' }
  }
  if (/BARANGAY|\bBRGY\b|CLEARANCE|SKYCRANE|\bRPT\b|TAX\s*DEC|PERMIT|MAYOR|CEDULA|\bBIR\b|\bDTI\b/.test(n) && amount < 0) {
    return { entryKind: 'transaction', categoryName: 'Permits, Taxes & Fees', accountingBucket: 'operating_outflow', flowType: 'outflow', dispatchVehicle: null, extractedStaff: null, ownerPersonLabel: null, sourceModule: 'opex' }
  }
  if (/REIMBURSE\s*SIR\s*JERWIN/.test(n) && amount < 0) {
    return { entryKind: 'transaction', categoryName: 'Other Store Expenses', accountingBucket: 'operating_outflow', flowType: 'outflow', dispatchVehicle: null, extractedStaff: null, ownerPersonLabel: null, sourceModule: 'opex' }
  }
  if (/\bSF\b|\bSR\b|BUDGET\s*DELIVER|JNT|J&T|LALAMOVE|VICTORY|FIVESTAR|FIVE\s*STAR|LBC|RIDER|SHIPPING|GRAB|FLASH|NINJA|SOLID|BUS\s|TERMINAL|CARGO|PANDAS/.test(n) && amount < 0 && !/GAS/.test(n)) {
    let vehicle = 'courier'
    if (/VICTORY|FIVESTAR|FIVE\s*STAR|SOLID|BUS|TERMINAL/.test(n)) vehicle = 'bus'
    else if (/LALAMOVE|GRAB|RIDER|PANDAS/.test(n)) vehicle = 'motorcycle'
    else if (/CARGO|TRUCK/.test(n)) vehicle = 'truck'
    return { entryKind: 'transaction', categoryName: 'Courier & Shipping Dispatch', accountingBucket: 'operating_outflow', flowType: 'outflow', dispatchVehicle: vehicle, extractedStaff: null, ownerPersonLabel: null, sourceModule: 'opex' }
  }
  if (/GAS|DIESEL|FUEL|TRICYCLE|CLICK|MOTOR|FARE|PAMASAHE|TOLL|PARKING/.test(n) && amount < 0) {
    return { entryKind: 'transaction', categoryName: 'Transportation & Store Errands', accountingBucket: 'operating_outflow', flowType: 'outflow', dispatchVehicle: /CLICK|MOTOR|GAS/.test(n) ? 'motorcycle' : null, extractedStaff: null, ownerPersonLabel: null, sourceModule: 'opex' }
  }
  if (/REFUND|CREDIT\s*NOTE|PAYMENT\s*MILSON\s*TSOG/.test(n) && amount < 0) {
    return { entryKind: 'transaction', categoryName: 'Customer Refunds & Credits', accountingBucket: 'operating_outflow', flowType: 'outflow', dispatchVehicle: null, extractedStaff: null, ownerPersonLabel: null, sourceModule: 'sales' }
  }
  // Sir Jerwin is Production Manager and JYJY is unidentified — excluded from Owner Draw.
  if (amount < 0 && /^BD$|MAM\s*(B?EL|BDL|EL)|MAAM\s*BEL|MA'AM\s*BEL|MAMM\s*BEL|BELINDA|SIR\s*ARNE[LK]|SIR\s*PAT(RICK)?|JYZXR|PARCEL|TUBOS\s*ALAHAS|CASH\s*TO\s*(?:.*?\bAND\s+)?(YAN\s*YAN|YANYZN|YANYAN|JYZXR)|(?:LOAD|CREDIT|GROOMING|GROOM|MEDICAL\s*EQUIPMENT).*(YAN\s*YAN|YANYZN|YANYAN|JYZXR|MOOSE|CARAMEL|CRYSTAL)/.test(n)) {
    return { entryKind: 'transaction', categoryName: 'Owner / Executive Draw', accountingBucket: 'owner_draw', flowType: 'outflow', dispatchVehicle: null, extractedStaff: null, ownerPersonLabel: resolveOwnerPersonLabel(n), sourceModule: 'manual' }
  }
  if (/MEAL|FOOD|MERIENDA|LUNCH|DINNER|SNACK|WATER|COFFEE|DRINK|ICE|ALMU|KAPE|PANCIT|PANSIT|JOLLIBEE|MCDO|PANDESAL|BREAD|TINAPAY|PALAMAN|PORK|BABOY|BAKA|ISDA|KAMATIS|WILKINS|MINERAL|ALLOWANCE|TUYO|GULAY|LIEMPO|MANOK|CHICKEN|KARE|CHEESE|\bEGG\b|BIGAS|RICE|ULAM|MANTIKA|PAMALENGKE|PALENGKE|REKADO|GINILING|EGADO|KALDERETA|LITSON|SPAGHETTI|COKE|CAKE|\bMEAT\b|PRITONG/.test(n) && amount < 0) {
    return { entryKind: 'transaction', categoryName: 'Staff Meal & Emergency Allowance', accountingBucket: 'operating_outflow', flowType: 'outflow', dispatchVehicle: null, extractedStaff: null, ownerPersonLabel: null, sourceModule: 'opex' }
  }
  if (/GARTER|POLOSHIRT|TROLLY\s*BAG|POLYDEX|FABRIC\s*ROLL/.test(n) && amount < 0) {
    return { entryKind: 'transaction', categoryName: 'Raw Materials & Direct Stock', accountingBucket: 'operating_outflow', flowType: 'outflow', dispatchVehicle: null, extractedStaff: null, ownerPersonLabel: null, sourceModule: 'procurement' }
  }
  if (/SCISSOR|GUNTING|TOLDA|CAPACITOR|SOLAR\s*LIGHT|KEYBOARD|REPAIR|PRINTER\s*PART|PA-?AYOS|BULB|BOMBILYA|WIRE|SWITCH|SOCKET/.test(n) && amount < 0) {
    return { entryKind: 'transaction', categoryName: 'Repairs, Tools & Equipment', accountingBucket: 'operating_outflow', flowType: 'outflow', dispatchVehicle: null, extractedStaff: null, ownerPersonLabel: null, sourceModule: 'opex' }
  }
  if (amount > 0) {
    return { entryKind: 'transaction', categoryName: 'Miscellaneous Inflow', accountingBucket: 'operating_inflow', flowType: 'inflow', dispatchVehicle: null, extractedStaff: null, ownerPersonLabel: null, sourceModule: 'manual' }
  }
  return {
    entryKind: 'transaction',
    categoryName: /TAPE|DOUBLE\s*SIDED|CLIPBOARD|OIL|NEEDLE|THREAD|BAG|BOOKLET|RESIBO|CLEAN|PAPER|FUSE|PRESSURE FOOT|DESPENSER|ZIPPER|PLASTIC|P!ASTIC|FILON|FABRIC|DECOR/.test(n)
      ? 'Store & Office Supplies'
      : 'Other Store Expenses',
    accountingBucket: 'operating_outflow',
    flowType: 'outflow',
    dispatchVehicle: null,
    extractedStaff: null,
    ownerPersonLabel: null,
    sourceModule: 'opex',
  }
}

function mapSplitMethod(rawMethod) {
  const s = String(rawMethod || '').toLowerCase()
  if (s === 'cash') return { methodKey: 'cash', dbMethod: 'cash', label: 'Cash' }
  if (/gcash|maya|paymaya|qr\s*ph/.test(s)) return { methodKey: 'gcash', dbMethod: 'ewallet', label: rawMethod || 'GCash' }
  if (/cheque|check/.test(s)) return { methodKey: 'cheque', dbMethod: 'check', label: 'Cheque' }
  return { methodKey: 'bdo', dbMethod: 'bank_transfer', label: rawMethod || 'BDO' }
}

function cancelSameDayReversals(entries) {
  const sorted = [...entries].sort((a, b) => Date.parse(a.isoTimestamp) - Date.parse(b.isoTimestamp))
  const dropped = new Set()
  const cancelledPairs = []
  for (let i = 0; i < sorted.length; i++) {
    if (dropped.has(i)) continue
    const r = sorted[i]
    if (!/\bREVERSE\b|\bREVERSAL\b/i.test(r.notes || '')) continue
    for (let j = i - 1; j >= 0; j--) {
      if (dropped.has(j)) continue
      const prev = sorted[j]
      if (prev.date !== r.date) break
      if (Math.round((prev.amount + r.amount) * 100) === 0) {
        dropped.add(i)
        dropped.add(j)
        cancelledPairs.push({
          date: r.date,
          firstNotes: prev.notes,
          reverseNotes: r.notes,
          amount: Math.abs(r.amount),
          firstIsoTimestamp: prev.isoTimestamp,
          firstFlowType: prev.flowType,
          reverseIsoTimestamp: r.isoTimestamp,
          reverseFlowType: r.flowType,
          staff: r.staff || prev.staff,
        })
        break
      }
    }
  }
  const active = sorted.filter((_, idx) => !dropped.has(idx))
  // Pair same-day WRONG INPUT reversals with matching blank-note opposite-sign rows so typos don't inflate OpEx
  const pairedWrongInputIndices = new Set()
  for (let i = 0; i < active.length; i++) {
    const r = active[i]
    if (!/\bWRONG\s*(INPUT|ENTRY|AMOUNT)\b/i.test(r.notes || '')) continue
    for (let j = i - 1; j >= 0; j--) {
      if (pairedWrongInputIndices.has(j)) continue
      const prev = active[j]
      if (prev.date !== r.date) break
      if (!String(prev.notes || '').trim() && Math.round((prev.amount + r.amount) * 100) === 0) {
        pairedWrongInputIndices.add(j)
        prev.categoryName = prev.amount >= 0 ? 'Cash Count Overage' : 'Cash Count Shortage / Reversal'
        prev.accountingBucket = 'treasury_transfer'
        prev.sourceModule = 'manual'
        prev.notes = `Reversed wrong input (paired with ${r.time || ''} ${String(r.notes || '').trim()})`.trim()
        break
      }
    }
  }
  return { active, cancelledCount: cancelledPairs.length, cancelledPairs }
}

// ── Step A: Qashier Firebase Token Exchange (Zero Browser / Zero Extension) ───
async function exchangeFirebaseRefreshToken() {
  const refreshToken = process.env.QASHIER_REFRESH_TOKEN
  const apiKey = process.env.QASHIER_FIREBASE_API_KEY
  if (!refreshToken || !apiKey) {
    throw new Error(
      'Missing QASHIER_REFRESH_TOKEN or QASHIER_FIREBASE_API_KEY in environment / .env.local. See markdown_files/qashier_auto_sync_setup.md (or run with --staging-only-promote --dry-run to test staging promotion without Qashier credentials).'
    )
  }

  const res = await fetch(`https://securetoken.googleapis.com/v1/token?key=${encodeURIComponent(apiKey)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken }).toString(),
  })

  if (res.status === 401 || res.status === 403 || res.status === 429) {
    throw new Error(`Firebase token refresh halted safely (HTTP ${res.status}). Re-copy your refresh token from hq.qashier.com.`)
  }
  if (!res.ok) {
    throw new Error(`Firebase token refresh failed (HTTP ${res.status}).`)
  }
  const data = await res.json()
  if (!data?.id_token) throw new Error('Firebase token response did not contain id_token.')
  return { idToken: data.id_token, apiKey }
}

async function fetchQashierJson(url, init) {
  const res = await fetch(url, init)
  if (res.status === 401 || res.status === 403 || res.status === 429) {
    throw new Error(`QashierHQ read-only request halted safely (HTTP ${res.status}) — refusing to retry.`)
  }
  if (!res.ok) {
    throw new Error(`QashierHQ request failed (HTTP ${res.status}) at ${new URL(url).pathname}`)
  }
  return res.json()
}

async function syncFromQashierToStaging(store, auth, win) {
  const clientId = process.env.QASHIER_CLIENT_ID || 'SA0UpMfUUMYBereWjWtf'
  const firestoreHeaders = {
    Authorization: `Bearer ${auth.idToken}`,
    'Content-Type': 'application/json',
    'x-goog-api-key': auth.apiKey,
  }
  const qashierHeaders = {
    Authorization: `Bearer ${auth.idToken}`,
    'Content-Type': 'application/json',
    'X-Qashier-Client-Id': clientId,
  }

  console.log(`\n[PULL] ${store.storeName} (${store.branchId}) | ${win.startIso.slice(0, 10)} -> ${win.todayStr}`)

  // 1. Read-only CashTransaction query
  const cashUrl = `https://firestore.googleapis.com/v1/projects/qashier/databases/(default)/documents/Client/${encodeURIComponent(clientId)}/Store/${encodeURIComponent(store.qashierStoreId)}:runQuery?key=${encodeURIComponent(auth.apiKey)}`
  const cashRaw = await fetchQashierJson(cashUrl, {
    method: 'POST',
    headers: firestoreHeaders,
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: 'CashTransaction' }],
        where: {
          compositeFilter: {
            op: 'AND',
            filters: [
              { fieldFilter: { field: { fieldPath: 'cashTransactionDate' }, op: 'GREATER_THAN_OR_EQUAL', value: { timestampValue: win.startIso } } },
              { fieldFilter: { field: { fieldPath: 'cashTransactionDate' }, op: 'LESS_THAN', value: { timestampValue: win.endIso } } },
            ],
          },
        },
        orderBy: [
          { field: { fieldPath: 'cashTransactionDate' }, direction: 'ASCENDING' },
          { field: { fieldPath: '__name__' }, direction: 'ASCENDING' },
        ],
        limit: 2000,
      },
    }),
  })
  const cashDocs = Array.isArray(cashRaw) ? cashRaw.filter((r) => r && r.document) : []
  const normalizedCash = cashDocs.map((doc, idx) => normalizeCashLog(doc, store.branchId, store.qashierStoreId, idx))

  // 2. Read-only Transaction query
  const txUrl = `https://firestore.googleapis.com/v1/projects/qashier/databases/(default)/documents/Client/${encodeURIComponent(clientId)}:runQuery?key=${encodeURIComponent(auth.apiKey)}`
  const txRaw = await fetchQashierJson(txUrl, {
    method: 'POST',
    headers: firestoreHeaders,
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: 'Transaction' }],
        where: {
          compositeFilter: {
            op: 'AND',
            filters: [
              { fieldFilter: { field: { fieldPath: 'stillValid' }, op: 'EQUAL', value: { booleanValue: true } } },
              { fieldFilter: { field: { fieldPath: 'storeId' }, op: 'EQUAL', value: { stringValue: store.qashierStoreId } } },
              { fieldFilter: { field: { fieldPath: 'transactionDate' }, op: 'GREATER_THAN_OR_EQUAL', value: { timestampValue: win.startIso } } },
              { fieldFilter: { field: { fieldPath: 'transactionDate' }, op: 'LESS_THAN', value: { timestampValue: win.endIso } } },
            ],
          },
        },
        orderBy: [
          { field: { fieldPath: 'transactionDate' }, direction: 'DESCENDING' },
          { field: { fieldPath: '__name__' }, direction: 'DESCENDING' },
        ],
        limit: 2000,
      },
    }),
  })
  const txDocs = Array.isArray(txRaw) ? txRaw.filter((r) => r && r.document) : []
  const normalizedSales = txDocs.map((doc, idx) => normalizeSale(doc, store.branchId, store.qashierStoreId, idx))

  // 3. Optional Today's Official Report Snapshot
  let dailyReportRow = null
  try {
    const [salesInfo, salesChart, latestTime] = await Promise.all([
      fetchQashierJson('https://api1.qashier.com/v2/private/core/report/full-report/sales-info', {
        method: 'POST',
        headers: qashierHeaders,
        body: JSON.stringify({ clientId, storeId: store.qashierStoreId, dateFrom: win.todayStartMs, dateTo: win.todayEndMs, reportType: 'Offline', source: 'hq' }),
      }),
      fetchQashierJson('https://api1.qashier.com/v2/private/core/report/full-report/sales-chart', {
        method: 'POST',
        headers: qashierHeaders,
        body: JSON.stringify({ clientId, storeId: store.qashierStoreId, dateFrom: win.todayStartIso, dateTo: win.todayEndIso, interval: 'hourly', timezone: 'Asia/Manila' }),
      }),
      fetchQashierJson('https://api1.qashier.com/v2/private/core/report/full-report/latest-transaction-time', {
        method: 'POST',
        headers: qashierHeaders,
        body: JSON.stringify({ clientId, storeId: store.qashierStoreId, dateFrom: win.todayStartMs, dateTo: win.todayEndMs, reportType: 'Offline', source: 'hq' }),
      }),
    ])
    const d = salesInfo?.data && typeof salesInfo.data === 'object' ? salesInfo.data : salesInfo || {}
    const c = salesChart?.data && typeof salesChart.data === 'object' ? salesChart.data : salesChart || {}
    const vals = Array.isArray(c.data) ? c.data : []
    const xs = Array.isArray(c.xaxis) ? c.xaxis : []
    const latestMs = toNullableNumber(latestTime?.data?.latestTransactionTime ?? latestTime?.latestTransactionTime)
    dailyReportRow = {
      branch_id: store.branchId,
      report_date: win.todayStr,
      qashier_store_id: store.qashierStoreId,
      gross_sales: toNumber(d.grossSales, 0),
      net_sales: toNumber(d.netSales, 0),
      gross_profit: toNumber(d.grossProfit, 0),
      total_discount: toNumber(d.totalDiscountGiven, 0),
      total_voided_amount: toNumber(d.totalVoidedAmount, 0),
      voided_transactions: Math.trunc(toNumber(d.totalVoidedTransactions, 0)),
      transaction_count: Math.trunc(toNumber(d.numberOfSalesTransactions, 0)),
      member_sales: toNumber(d.totalMemberSales, 0),
      non_member_sales: toNumber(d.totalNonMemberSales, 0),
      latest_transaction_at: latestMs ? new Date(latestMs).toISOString() : null,
      hourly_series: xs.map((time, i) => ({ time, sales: toNumber(vals[i], 0) })),
      raw_payload: { salesInfo, salesChart, latestTime },
      synced_at: new Date().toISOString(),
    }
  } catch (err) {
    console.warn(`  [WARN] Daily report snapshot skipped (non-fatal): ${err.message}`)
  }

  console.log(`  Pulled ${normalizedCash.length} cash logs, ${normalizedSales.length} sales receipts${dailyReportRow ? ', 1 daily report' : ''}.`)

  if (DRY_RUN) {
    console.log('  [DRY-RUN] Skipping staging upserts.')
    return
  }

  for (let i = 0; i < normalizedCash.length; i += 100) {
    await sbFetch('qashier_cash_logs?on_conflict=deterministic_hash', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify(normalizedCash.slice(i, i + 100)),
    })
  }
  for (let i = 0; i < normalizedSales.length; i += 100) {
    await sbFetch('qashier_sales?on_conflict=branch_id,receipt_no', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify(normalizedSales.slice(i, i + 100)),
    })
  }
  if (dailyReportRow) {
    await sbFetch('qashier_daily_reports?on_conflict=branch_id,report_date', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify([dailyReportRow]),
    })
  }

  await sbFetch('qashier_sync_runs', {
    method: 'POST',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify([
      {
        dataset_type: 'HEADLESS_POLL',
        branch_id: store.branchId,
        qashier_store_id: store.qashierStoreId,
        source_mode: 'HEADLESS_NODE_CRON',
        records_received: normalizedCash.length + normalizedSales.length + (dailyReportRow ? 1 : 0),
        records_upserted: normalizedCash.length + normalizedSales.length + (dailyReportRow ? 1 : 0),
        status: 'SUCCESS',
        error_message: null,
        metadata: { days: DAYS, cashLogs: normalizedCash.length, sales: normalizedSales.length },
      },
    ]),
  })
  console.log('  [OK] Staging tables updated.')
}

// ── Step B: Safe Zero-Variance Promotion from qashier_* Staging -> Main ERP ───
async function promoteStagingForStore(store) {
  console.log(`\n[PROMOTE AUDIT] ${store.storeName} (${store.branchId})`)

  const [cashRows, salesRows, accounts, categories] = await Promise.all([
    sbFetchAll(
      'qashier_cash_logs',
      'qashier_record_id,branch_id,action_type,summary_label,amount,notes,staff_name,still_valid,occurred_at',
      `branch_id=eq.${store.branchId}&still_valid=eq.true&order=occurred_at.asc`
    ),
    sbFetchAll(
      'qashier_sales',
      'receipt_no,branch_id,gross_amount,discount_amount,net_amount,payment_method,payment_splits,status,customer_name,cashier_name,items,still_valid,transacted_at,raw_payload',
      `branch_id=eq.${store.branchId}&order=transacted_at.asc`
    ),
    sbFetchAll('cash_accounts', 'id,account_type,account_name,current_balance', `branch_id=eq.${store.branchId}&is_archived=eq.false`),
    sbFetchAll('cash_categories', 'id,category_name,flow_type,accounting_bucket'),
  ])

  const drawerAcc = accounts.find((a) => a.account_type === 'cash_drawer')
  const gcashAcc = accounts.find((a) => a.account_type === 'ewallet')
  const bankAcc = accounts.find((a) => a.account_type === 'bank_checking')
  if (!drawerAcc) throw new Error(`No active cash_drawer account for ${store.branchId}`)

  const catMap = new Map(categories.map((c) => [c.category_name, c]))
  const salesCat = catMap.get('POS Retail Sales')
  if (!salesCat) throw new Error('Category "POS Retail Sales" not found.')

  const drawerEntries = cashRows.map((row) => {
    const iso = phtDateTimeIso(row.occurred_at)
    const amt = round2(Number(row.amount) || 0)
    const notes = String(row.notes || '')
    return {
      date: iso.slice(0, 10),
      isoTimestamp: iso,
      amount: amt,
      notes,
      staff: mapStaffLabel(row.staff_name),
      ...classifyDrawerEntry(notes, amt),
    }
  })

  const { active: activeDrawer, cancelledCount, cancelledPairs } = cancelSameDayReversals(drawerEntries)
  const drawerOps = activeDrawer.filter((d) => d.entryKind === 'transaction' && Math.abs(d.amount) > 0)

  const salesReceipts = salesRows.map((row) => {
    const iso = phtDateTimeIso(row.transacted_at)
    const total = round2(Number(row.net_amount) || 0)
    const voided = row.still_valid === false || (row.status && String(row.status).toUpperCase() !== 'COMPLETED')
    let splits = []
    if (!voided && Array.isArray(row.payment_splits) && row.payment_splits.length > 0) {
      splits = row.payment_splits.map((s) => ({ ...mapSplitMethod(s.method), amount: round2(Number(s.amount) || 0) })).filter((s) => s.amount > 0)
    }
    if (!voided && splits.length === 0 && total > 0) {
      splits = [{ ...mapSplitMethod(row.payment_method), amount: total }]
    }
    const items = (Array.isArray(row.items) ? row.items : []).map((it) => {
      const qty = Number(it.itemQuantity ?? it.quantity ?? 1) || 1
      const unitPrice = round2(Number(it.originalPrice ?? it.productOriginalPrice ?? it.finalPrice ?? 0))
      const disc = round2(Number(it.discountAmount ?? 0))
      const subtotal = round2(Number(it.finalAmount ?? unitPrice * qty - disc))
      const prodName = String(it.productName ?? it.name ?? 'POS Item').trim()
      const skuVal = it.skuNumber && it.skuNumber !== '-' ? String(it.skuNumber).trim() : null
      return { itemName: skuVal && skuVal !== prodName && !prodName.includes(skuVal) ? `${prodName} (${skuVal})` : prodName, sku: skuVal, quantity: qty, unitPrice, discountAmount: disc, subtotal }
    })
    const itemsSum = round2(items.reduce((s, it) => s + it.subtotal, 0))
    const rawP = row.raw_payload || {}
    return {
      receiptNo: row.receipt_no,
      date: iso.slice(0, 10),
      isoTimestamp: iso,
      totalAmount: total,
      subtotalBeforeDiscount: itemsSum || round2(Number(row.gross_amount) || total),
      discountAmount: round2(Number(row.discount_amount) || Math.max(0, itemsSum - total)),
      splits,
      staffName: mapStaffLabel(row.cashier_name),
      customerName: String(row.customer_name || 'Walk-in Customer').trim(),
      customerPhone: String(rawP.customerNumber || rawP.consumerPhoneNumber || '').trim(),
      voided,
      items: items.length > 0 ? items : [{ itemName: 'POS Counter Sale', sku: null, quantity: 1, unitPrice: total, discountAmount: 0, subtotal: total }],
      note: typeof rawP.transactionNote === 'string' ? rawP.transactionNote.trim() : '',
    }
  })

  const allDates = Array.from(new Set([...activeDrawer.map((d) => d.date), ...salesReceipts.map((s) => s.date)])).sort()
  if (allDates.length === 0) {
    console.log('  No staged records found for this branch.')
    return
  }

  const minDateMs = Date.parse(`${allDates[0]}T00:00:00+08:00`)
  const maxDateMs = Date.parse(`${allDates[allDates.length - 1]}T23:59:59+08:00`)
  const orderMinIso = new Date(minDateMs - 86400 * 1000).toISOString()
  const orderMaxIso = new Date(maxDateMs + 86400 * 1000).toISOString()
  const paddedMinIso = new Date(minDateMs - 14 * 86400 * 1000).toISOString()

  const [existingOrders, existingTx, existingRecons] = await Promise.all([
    sbFetchAll('sales_orders', 'id,order_number,tracking_number,total_amount,payment_status,order_status,created_at', `branch=eq.${encodeURIComponent(store.branchLabel)}&created_at=gte.${encodeURIComponent(orderMinIso)}&created_at=lte.${encodeURIComponent(orderMaxIso)}`),
    sbFetchAll('cash_transactions', 'transaction_no,reference_no,cash_account_id,flow_type,amount,status,created_at', `branch_id=eq.${store.branchId}&created_at=gte.${encodeURIComponent(paddedMinIso)}&created_at=lte.${encodeURIComponent(orderMaxIso)}`),
    sbFetchAll('cash_reconciliations', 'shift_opened_at,actual_amount', `cash_account_id=eq.${drawerAcc.id}&shift_opened_at=gte.${encodeURIComponent(paddedMinIso)}&shift_opened_at=lte.${encodeURIComponent(orderMaxIso)}`),
  ])

  const seenTracking = new Set()
  const seenOrderFp = new Set()
  const orderByReceiptKey = new Map()
  for (const o of existingOrders) {
    if (o.tracking_number) {
      const k = String(o.tracking_number).trim().replace(/^POS-/i, '')
      seenTracking.add(k)
      orderByReceiptKey.set(k, o)
    }
    if (o.order_number) {
      const k = String(o.order_number).trim().replace(/^POS-/i, '')
      seenTracking.add(k)
      if (!orderByReceiptKey.has(k)) orderByReceiptKey.set(k, o)
    }
    seenOrderFp.add(`${epochSecKey(o.created_at)}|${Number(o.total_amount).toFixed(2)}`)
  }
  const existingTxNos = new Set()
  const seenTxFp = new Set()
  const completedTxFp = new Set()
  const maxCshSeq = new Map()
  for (const t of existingTx) {
    if (t.transaction_no) {
      const no = String(t.transaction_no).trim()
      existingTxNos.add(no)
      const m = no.match(/^CSH-(\d{8})-(\d+)$/)
      if (m) {
        const dk = `${m[1].slice(0, 4)}-${m[1].slice(4, 6)}-${m[1].slice(6, 8)}`
        maxCshSeq.set(dk, Math.max(maxCshSeq.get(dk) || 0, Number(m[2])))
      }
    }
    if (t.reference_no) seenTracking.add(String(t.reference_no).trim().replace(/^POS-/i, ''))
    const fp = `${t.cash_account_id}|${epochSecKey(t.created_at)}|${t.flow_type}|${round2(Number(t.amount)).toFixed(2)}`
    seenTxFp.add(fp)
    if (t.status === 'completed') completedTxFp.add(fp)
  }
  const seenShiftDates = new Set(existingRecons.map((r) => phtDateKey(r.shift_opened_at)))

  const newReceipts = salesReceipts.filter((r) => !r.voided && r.totalAmount > 0 && !seenTracking.has(r.receiptNo) && !seenOrderFp.has(`${epochSecKey(r.isoTimestamp)}|${r.totalAmount.toFixed(2)}`))
  const newOps = drawerOps.filter((op) => !seenTxFp.has(`${drawerAcc.id}|${epochSecKey(op.isoTimestamp)}|${op.flowType}|${round2(Math.abs(op.amount)).toFixed(2)}`))

  // Detect morning entries reversed in the afternoon (avoid leaving orphaned morning rows)
  const orphanReversals = cancelledPairs.filter((pair) => {
    const amtKey = round2(pair.amount).toFixed(2)
    const firstFp = `${drawerAcc.id}|${epochSecKey(pair.firstIsoTimestamp)}|${pair.firstFlowType}|${amtKey}`
    const reverseFp = `${drawerAcc.id}|${epochSecKey(pair.reverseIsoTimestamp)}|${pair.reverseFlowType}|${amtKey}`
    return completedTxFp.has(firstFp) && !seenTxFp.has(reverseFp)
  })

  // Detect receipts voided after prior import (warn only — require human review in ERP modal)
  const lateVoidWarnings = salesReceipts
    .filter((r) => r.voided)
    .map((vr) => {
      const ex = orderByReceiptKey.get(vr.receiptNo.replace(/^POS-/i, ''))
      return ex && ex.order_status !== 'Cancelled' && ex.payment_status !== 'Voided' ? ex.order_number || `POS-${vr.receiptNo}` : null
    })
    .filter(Boolean)
  if (lateVoidWarnings.length > 0) {
    console.warn(`  [WARN] ${lateVoidWarnings.length} receipt(s) voided after prior import (${lateVoidWarnings.join(', ')}) — review inside Cash & Bank -> Import POS Data.`)
  }

  // Per-day Z-Read validation (never insert a Z-Read with non-zero variance automatically!)
  const exactClosedShifts = []
  const skippedVarianceShifts = []
  for (const d of allDates) {
    const dayDrawer = activeDrawer.filter((x) => x.date === d)
    const daySales = salesReceipts.filter((s) => s.date === d && !s.voided)
    const openings = dayDrawer.filter((x) => x.entryKind === 'opening_balance')
    const closings = dayDrawer.filter((x) => x.entryKind === 'closing_balance')
    const ops = dayDrawer.filter((x) => x.entryKind === 'transaction')
    if (openings.length === 0 || closings.length === 0) continue

    const openBal = round2(Math.abs(openings[0].amount))
    const actualClose = round2(Math.abs(closings[closings.length - 1].amount))
    const cashSales = round2(daySales.flatMap((s) => s.splits).filter((sp) => sp.methodKey === 'cash').reduce((sum, sp) => sum + sp.amount, 0))
    const opsIn = round2(ops.filter((o) => o.amount >= 0).reduce((s, o) => s + o.amount, 0))
    const opsOut = round2(ops.filter((o) => o.amount < 0).reduce((s, o) => s + Math.abs(o.amount), 0))
    const expectedClose = round2(openBal + cashSales + opsIn - opsOut)
    const variance = round2(actualClose - expectedClose)
    console.log(`  Shift ${d}: Open=₱${openBal.toFixed(2)} + Cash=₱${cashSales.toFixed(2)} + In=₱${opsIn.toFixed(2)} - Out=₱${opsOut.toFixed(2)} = ₱${expectedClose.toFixed(2)} | Close=₱${actualClose.toFixed(2)} | Var=₱${variance.toFixed(2)}`)
    if (seenShiftDates.has(d)) continue
    if (Math.abs(variance) > 0.01) {
      skippedVarianceShifts.push({ date: d, variance })
      console.warn(`  [SKIP Z-READ] ${d} has variance ₱${variance.toFixed(2)} — review in ERP UI before posting reconciliation.`)
    } else {
      exactClosedShifts.push({
        branch_id: store.branchId,
        cash_account_id: drawerAcc.id,
        shift_opened_at: openings[0].isoTimestamp,
        shift_closed_at: closings[closings.length - 1].isoTimestamp,
        opening_balance: openBal,
        total_inflows: round2(cashSales + opsIn),
        total_outflows: opsOut,
        expected_amount: expectedClose,
        actual_amount: actualClose,
        variance_reason: '[QASHIER-AUTO-SYNC] Exact Z-Read match',
        status: 'approved',
      })
    }
  }

  console.log(`  Staged range: ${allDates[0]} ~ ${allDates[allDates.length - 1]} | ${cancelledCount} REVERSE pairs cancelled | ${orphanReversals.length} orphan afternoon reversal(s)`)
  console.log(`  New receipts: ${newReceipts.length} (skipped ${salesReceipts.filter((r) => !r.voided && r.totalAmount > 0).length - newReceipts.length} dupes)`)
  console.log(`  New drawer ops: ${newOps.length} (skipped ${drawerOps.length - newOps.length} dupes)`)
  console.log(`  Exact new Z-Reads: ${exactClosedShifts.length} | Skipped variance Z-Reads: ${skippedVarianceShifts.length}`)

  if (DRY_RUN) {
    console.log('  [DRY-RUN] Zero main ERP writes performed.')
    return
  }

  if (newReceipts.length === 0 && newOps.length === 0 && orphanReversals.length === 0 && exactClosedShifts.length === 0) {
    console.log('  [OK] Main ERP already up to date.')
    return
  }

  // Match / create customers (lazy-load only when there are new receipts to save)
  const existingCustomers = newReceipts.length > 0 ? await sbFetchAll('customers', 'id,name,contact_number,branch_id,loyalty_tier') : []
  const custByPhone = new Map()
  const custByName = new Map()
  const custTierById = new Map()
  for (const c of existingCustomers) {
    const np = normalizePhone(c.contact_number)
    if (np && !custByPhone.has(np)) custByPhone.set(np, c)
    const nn = String(c.name || '').trim().toUpperCase()
    if (nn && c.branch_id === store.branchId && !custByName.has(nn)) custByName.set(nn, c)
    custTierById.set(c.id, c.loyalty_tier)
  }

  const touchedCustIds = new Set()
  const customerIdFor = new Map()
  for (const rec of newReceipts) {
    const rawName = rec.customerName.trim()
    const upperName = rawName.toUpperCase()
    const normPhone = normalizePhone(rec.customerPhone)
    if (GENERIC_CUSTOMERS.has(upperName)) {
      customerIdFor.set(rec.receiptNo, null)
      continue
    }
    let match = (normPhone && custByPhone.get(normPhone)) || custByName.get(upperName) || null
    if (!match) {
      const [created] = await sbFetch('customers', {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({
          name: rawName,
          contact_number: normPhone || rec.customerPhone || null,
          customer_type: 'Individual',
          loyalty_tier: 'New Customer',
          total_orders: 0,
          total_spent: 0,
          last_order_date: rec.isoTimestamp,
          allow_credit_terms: false,
          branch_id: store.branchId,
          loyalty_points: 0,
          source: 'Walk In',
          sms_opt_in: true,
          email_opt_in: true,
        }),
      })
      match = created
      if (normPhone) custByPhone.set(normPhone, match)
      custByName.set(upperName, match)
      custTierById.set(match.id, match.loyalty_tier)
    }
    customerIdFor.set(rec.receiptNo, match.id)
    touchedCustIds.add(match.id)
  }

  // Insert sales_orders + sales_order_items + cash_transactions (uniform keys!)
  const posTxBatch = []
  for (let i = 0; i < newReceipts.length; i += 40) {
    const chunk = newReceipts.slice(i, i + 40)
    const orderPayload = chunk.map((r) => {
      const ordNo = `POS-${r.receiptNo.replace(/^POS-/i, '')}`
      const summary = Array.from(new Set(r.items.map((it) => it.itemName))).slice(0, 3).join(', ')
      return {
        order_number: ordNo,
        tracking_number: r.receiptNo,
        total_amount: r.totalAmount,
        subtotal_before_discount: r.subtotalBeforeDiscount,
        discount_amount: r.discountAmount,
        payment_status: 'Paid',
        order_status: 'Confirmed',
        branch: store.branchLabel,
        order_type: 'sale',
        fulfillment_type: 'walk_in',
        fulfillment_status: 'handed_over',
        payment_terms: 'full_payment',
        amount_paid: r.totalAmount,
        balance_due: 0,
        customer_id: customerIdFor.get(r.receiptNo) || null,
        recipient_name: r.customerName || 'Walk-in Customer',
        recipient_phone: r.customerPhone || null,
        shipping_fee: 0,
        customer_notes: `[QASHIER-AUTO-SYNC] ${summary}${r.note ? ` | ${r.note}` : ''}`,
        estimated_cost: 0,
        created_at: r.isoTimestamp,
      }
    })
    const createdOrders = await sbFetch('sales_orders', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify(orderPayload),
    })
    const orderIdByNo = new Map(createdOrders.map((o) => [o.order_number, o.id]))

    const itemBatch = []
    chunk.forEach((r, idx) => {
      const ordNo = orderPayload[idx].order_number
      const orderId = orderIdByNo.get(ordNo) || null
      if (orderId) {
        for (const it of r.items) {
          itemBatch.push({
            sales_order_id: orderId,
            product_id: null,
            sku: it.sku || null,
            item_name: it.itemName,
            quantity: it.quantity,
            unit_price: it.unitPrice,
            discount_amount: it.discountAmount,
            subtotal: it.subtotal,
            created_at: r.isoTimestamp,
          })
        }
      }
      const summary = Array.from(new Set(r.items.map((it) => it.itemName))).slice(0, 3).join(', ')
      r.splits.forEach((sp, spIdx) => {
        const txNo = r.splits.length > 1 ? `${ordNo}-${spIdx + 1}` : ordNo
        if (existingTxNos.has(txNo)) return
        const accId = sp.methodKey === 'cash' ? drawerAcc.id : sp.methodKey === 'gcash' ? gcashAcc?.id || drawerAcc.id : bankAcc?.id || drawerAcc.id
        posTxBatch.push({
          transaction_no: txNo,
          branch_id: store.branchId,
          cash_account_id: accId,
          category_id: salesCat.id,
          flow_type: 'inflow',
          accounting_bucket: 'operating_inflow',
          sales_order_id: orderId,
          dispatch_vehicle: null,
          staff_name: r.staffName,
          amount: sp.amount,
          payment_method: sp.dbMethod,
          reference_no: ordNo,
          source_module: 'pos',
          status: 'completed',
          payee_or_payer: r.customerName || 'Walk-in Customer',
          notes: `[QASHIER-AUTO-SYNC] ${summary} (${sp.label})`,
          is_safe_drop: false,
          created_at: r.isoTimestamp,
        })
      })
    })
    for (let j = 0; j < itemBatch.length; j += 120) {
      await sbFetch('sales_order_items', { method: 'POST', body: JSON.stringify(itemBatch.slice(j, j + 120)) })
    }
  }

  const opsBatch = []
  for (const op of newOps) {
    const seq = (maxCshSeq.get(op.date) || 0) + 1
    maxCshSeq.set(op.date, seq)
    const txNo = `CSH-${op.date.replace(/-/g, '')}-${String(seq).padStart(4, '0')}`
    const cat = catMap.get(op.categoryName) || catMap.get(op.flowType === 'inflow' ? 'Miscellaneous Inflow' : 'Other Store Expenses')
    if (!cat) continue
    opsBatch.push({
      transaction_no: txNo,
      branch_id: store.branchId,
      cash_account_id: drawerAcc.id,
      category_id: cat.id,
      flow_type: op.flowType,
      accounting_bucket: op.accountingBucket,
      sales_order_id: null,
      dispatch_vehicle: op.dispatchVehicle || null,
      staff_name: op.extractedStaff || op.staff || 'Cashier',
      amount: round2(Math.abs(op.amount)),
      payment_method: 'cash',
      reference_no: txNo,
      source_module: op.sourceModule,
      status: 'completed',
      payee_or_payer: op.ownerPersonLabel || op.extractedStaff || op.notes || op.categoryName,
      notes: `[QASHIER-AUTO-SYNC] ${op.notes || op.categoryName}`,
      is_safe_drop: false,
      created_at: op.isoTimestamp,
    })
  }

  for (const pair of orphanReversals) {
    const seq = (maxCshSeq.get(pair.date) || 0) + 1
    maxCshSeq.set(pair.date, seq)
    const txNo = `CSH-${pair.date.replace(/-/g, '')}-${String(seq).padStart(4, '0')}`
    const cat = catMap.get(pair.reverseFlowType === 'inflow' ? 'Cash Count Overage' : 'Cash Count Shortage / Reversal') || catMap.get(pair.reverseFlowType === 'inflow' ? 'Miscellaneous Inflow' : 'Other Store Expenses')
    if (!cat) continue
    opsBatch.push({
      transaction_no: txNo,
      branch_id: store.branchId,
      cash_account_id: drawerAcc.id,
      category_id: cat.id,
      flow_type: pair.reverseFlowType,
      accounting_bucket: 'treasury_transfer',
      sales_order_id: null,
      dispatch_vehicle: null,
      staff_name: pair.staff || 'Cashier',
      amount: round2(pair.amount),
      payment_method: 'cash',
      reference_no: txNo,
      source_module: 'manual',
      status: 'completed',
      payee_or_payer: `Reversal: ${pair.reverseNotes || pair.firstNotes}`,
      notes: `[QASHIER-AUTO-SYNC] Compensating afternoon reversal for prior "${pair.firstNotes}"`,
      is_safe_drop: false,
      created_at: pair.reverseIsoTimestamp,
    })
  }

  const allTx = [...posTxBatch, ...opsBatch]
  for (let i = 0; i < allTx.length; i += 80) {
    await sbFetch('cash_transactions', { method: 'POST', body: JSON.stringify(allTx.slice(i, i + 80)) })
  }

  if (exactClosedShifts.length > 0) {
    await sbFetch('cash_reconciliations', { method: 'POST', body: JSON.stringify(exactClosedShifts) })
  }

  // Update touched customers' rollups
  const custIdsArr = Array.from(touchedCustIds)
  if (custIdsArr.length > 0) {
    const orders = await sbFetchAll('sales_orders', 'customer_id,total_amount,created_at', `customer_id=in.(${custIdsArr.join(',')})`)
    const aggMap = new Map()
    for (const o of orders) {
      const cur = aggMap.get(o.customer_id) || { count: 0, spent: 0, latestAt: '' }
      cur.count += 1
      cur.spent = round2(cur.spent + Number(o.total_amount || 0))
      if (!cur.latestAt || Date.parse(o.created_at) > Date.parse(cur.latestAt)) cur.latestAt = o.created_at
      aggMap.set(o.customer_id, cur)
    }
    for (const cid of custIdsArr) {
      const agg = aggMap.get(cid)
      if (!agg) continue
      await sbFetch(`customers?id=eq.${cid}`, {
        method: 'PATCH',
        body: JSON.stringify({
          total_orders: agg.count,
          total_spent: agg.spent,
          last_order_date: agg.latestAt,
          loyalty_tier: computeLoyaltyTier(agg.spent, agg.count, custTierById.get(cid)),
        }),
      })
    }
  }

  console.log(`  [PROMOTED] ${newReceipts.length} orders, ${allTx.length} cash_tx, ${exactClosedShifts.length} exact Z-Reads.`)
}

async function main() {
  loadLocalEnv()
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in environment / .env.local.')
  }
  if (STORES.length === 0) {
    throw new Error(`Invalid --branch=${BRANCH_FILTER}. Expected all, dagupan_main, or manila_branch.`)
  }

  console.log('=== JBMS Headless QashierHQ Auto-Sync Worker (Read-Only) ===')
  console.log(`Mode: ${DRY_RUN ? 'DRY-RUN' : 'LIVE'} | Days: ${DAYS} | Branch: ${BRANCH_FILTER} | Promote: ${PROMOTE || STAGING_ONLY_PROMOTE}`)

  if (!STAGING_ONLY_PROMOTE) {
    const auth = await exchangeFirebaseRefreshToken()
    const win = phtWindowIso(DAYS)
    for (const store of STORES) {
      await syncFromQashierToStaging(store, auth, win)
    }
  } else {
    console.log('[INFO] --staging-only-promote enabled: skipping QashierHQ API calls.')
  }

  if (PROMOTE || STAGING_ONLY_PROMOTE) {
    for (const store of STORES) {
      await promoteStagingForStore(store)
    }
  }

  console.log('\nDone.\n')
}

main().catch((err) => {
  console.error('\n[ERROR]', err.message)
  process.exit(1)
})
