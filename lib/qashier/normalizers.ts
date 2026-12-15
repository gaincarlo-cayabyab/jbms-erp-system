import crypto from 'node:crypto'

export type JbmsBranchId = 'dagupan_main' | 'manila_branch'

export const DEFAULT_QASHIER_STORE_MAP: Record<string, { branchId: JbmsBranchId; storeName: string }> = {
  Rpx3vSc4eveZLOmEH6je: { branchId: 'dagupan_main', storeName: 'JAPA GLOBAL DAGUPAN' },
  v6ChceZvUgXbQ6xQqJxZ: { branchId: 'manila_branch', storeName: 'JAPA GLOBAL MANILA' },
}

type FirestoreValue = {
  stringValue?: string
  integerValue?: string | number
  doubleValue?: number
  booleanValue?: boolean
  nullValue?: null
  timestampValue?: string
  referenceValue?: string
  arrayValue?: { values?: FirestoreValue[] }
  mapValue?: { fields?: Record<string, FirestoreValue> }
}

/**
 * Recursively unwraps a Google Cloud Firestore REST API typed value into plain JS values.
 */
export function unwrapFirestoreValue(val: unknown): unknown {
  if (val === null || val === undefined) return val
  if (Array.isArray(val)) return val.map(unwrapFirestoreValue)
  if (typeof val !== 'object') return val

  const obj = val as FirestoreValue
  if ('stringValue' in obj) return obj.stringValue ?? null
  if ('booleanValue' in obj) return obj.booleanValue ?? null
  if ('nullValue' in obj) return null
  if ('timestampValue' in obj) return obj.timestampValue ?? null
  if ('referenceValue' in obj) return obj.referenceValue ?? null
  if ('doubleValue' in obj) return Number(obj.doubleValue ?? 0)
  if ('integerValue' in obj) return Number(obj.integerValue ?? 0)
  if ('arrayValue' in obj) {
    const vals = obj.arrayValue?.values
    return Array.isArray(vals) ? vals.map(unwrapFirestoreValue) : []
  }
  if ('mapValue' in obj) {
    const fields = obj.mapValue?.fields || {}
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(fields)) {
      out[k] = unwrapFirestoreValue(v)
    }
    return out
  }

  // Plain object passthrough
  const plain: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
    plain[k] = unwrapFirestoreValue(v)
  }
  return plain
}

/**
 * Unwraps either a Firestore REST document ({ name, fields, ... }) or :runQuery row ({ document: ... })
 * or an already-flat API object into a normalized JS record preserving metadata.
 */
export function unwrapQashierRecord(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== 'object') return {}
  const candidate = input as Record<string, unknown>
  const doc =
    candidate.document && typeof candidate.document === 'object'
      ? (candidate.document as Record<string, unknown>)
      : candidate

  if (doc.fields && typeof doc.fields === 'object') {
    const unwrapped = unwrapFirestoreValue({ mapValue: { fields: doc.fields as Record<string, FirestoreValue> } }) as Record<
      string,
      unknown
    >
    const fullName = typeof doc.name === 'string' ? doc.name : ''
    const docId = fullName ? fullName.split('/').pop() || null : null
    return {
      ...unwrapped,
      ...(docId ? { _firestoreId: docId, _firestorePath: fullName } : {}),
      ...(doc.createTime ? { _createTime: doc.createTime } : {}),
      ...(doc.updateTime ? { _updateTime: doc.updateTime } : {}),
    }
  }

  return candidate
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex')
}

export function toNumber(val: unknown, fallback = 0): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : fallback
  if (typeof val === 'string') {
    const cleaned = val.replace(/[₱P,\s]/g, '').trim()
    const n = Number(cleaned)
    return Number.isFinite(n) ? n : fallback
  }
  return fallback
}

export function toNullableNumber(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null
  const n = toNumber(val, Number.NaN)
  return Number.isFinite(n) ? n : null
}

export function toIsoTimestamp(val: unknown, fallbackIso?: string): string {
  if (typeof val === 'number' && Number.isFinite(val)) {
    const ms = val > 1e12 ? val : val * 1000
    const d = new Date(ms)
    if (!Number.isNaN(d.getTime())) return d.toISOString()
  }
  if (typeof val === 'string' && val.trim()) {
    const raw = val.trim()
    if (/^\d{10,13}$/.test(raw)) {
      const n = Number(raw)
      const d = new Date(raw.length === 13 ? n : n * 1000)
      if (!Number.isNaN(d.getTime())) return d.toISOString()
    }
    // Parse Qashier local date strings without timezone as UTC+8 (Asia/Manila)
    if (/^\d{4}[/-]\d{2}[/-]\d{2}([\sT]\d{2}:\d{2}(:\d{2})?)?$/.test(raw)) {
      const normalized = raw.replace(/\//g, '-').replace(' ', 'T')
      const withTime = normalized.includes('T') ? normalized : `${normalized}T00:00:00`
      const withSeconds = /T\d{2}:\d{2}$/.test(withTime) ? `${withTime}:00` : withTime
      const d = new Date(`${withSeconds}+08:00`)
      if (!Number.isNaN(d.getTime())) return d.toISOString()
    }
    const d = new Date(raw)
    if (!Number.isNaN(d.getTime())) return d.toISOString()
  }
  if (val && typeof val === 'object') {
    const obj = val as Record<string, unknown>
    if ('seconds' in obj) {
      const sec = Number(obj.seconds || 0)
      const ns = Number(obj.nanoseconds || 0)
      const d = new Date(sec * 1000 + Math.floor(ns / 1e6))
      if (!Number.isNaN(d.getTime())) return d.toISOString()
    }
  }
  return fallbackIso || new Date().toISOString()
}

export function resolveJbmsBranchId(
  qashierStoreId: string | null | undefined,
  storeMap: Record<string, { branchId: JbmsBranchId; storeName: string }> = DEFAULT_QASHIER_STORE_MAP
): JbmsBranchId | null {
  if (!qashierStoreId) return null
  const found = storeMap[qashierStoreId] || DEFAULT_QASHIER_STORE_MAP[qashierStoreId]
  return found ? found.branchId : null
}

function pickString(obj: Record<string, unknown>, keys: string[]): string | null {
  for (const k of keys) {
    const v = obj[k]
    if (typeof v === 'string' && v.trim()) return v.trim()
    if (typeof v === 'number' && Number.isFinite(v)) return String(v)
  }
  return null
}

function classifyCashAction(rawType: string | null, notes: string | null, amount: number): string {
  const hay = `${rawType || ''} ${notes || ''}`.toUpperCase()
  if (hay.includes('BEGINNING') || hay.includes('OPENING')) return 'OPENING_BALANCE'
  if (hay.includes('ENDING') || hay.includes('CLOSING')) return 'ENDING_BALANCE'
  if (hay.includes('TALLY') || hay.includes('COUNT')) return 'TALLY'
  if (hay.includes('CASH_IN') || hay.includes('CASH IN') || (rawType || '').toUpperCase() === 'IN') return 'CASH_IN'
  if (hay.includes('CASH_OUT') || hay.includes('CASH OUT') || (rawType || '').toUpperCase() === 'OUT') return 'CASH_OUT'
  if (hay.includes('SALE') && amount >= 0) return 'CASH_SALE'
  if (amount > 0) return 'CASH_IN'
  if (amount < 0) return 'CASH_OUT'
  return 'OTHER'
}

export function normalizeCashLogRecord(
  rawInput: unknown,
  branchId: JbmsBranchId,
  qashierStoreId: string,
  occurrenceIdx: number
) {
  const raw = unwrapQashierRecord(rawInput)
  const qashierRecordId = pickString(raw, ['_firestoreId', 'id', 'cashTransactionId', 'recordId'])

  const summaryLabel =
    pickString(raw, ['summary', 'type', 'actionType', 'cashType', 'transactionType', 'kind']) ??
    (raw.tallyTransaction ? 'Tally' : null)
  const notes = pickString(raw, ['cashTransactionNotes', 'notes', 'note', 'remarks', 'remark', 'reason', 'description'])
  const staffName = pickString(raw, ['staffName', 'staff', 'cashierName', 'employeeName', 'userName', 'createdByName', 'createdBy'])

  let amount = toNumber(raw.amount ?? raw.cashAmount ?? raw.value ?? raw.totalAmount ?? raw.cashInOutAmount, 0)
  const resolvedSummaryLabel = summaryLabel ?? (amount < 0 ? 'Cash Out' : 'Cash In')
  const upperSummary = resolvedSummaryLabel.toUpperCase()
  if ((upperSummary.includes('OUT') || upperSummary === 'ENDING BALANCE') && amount > 0 && raw.amount === undefined) {
    amount = -Math.abs(amount)
  }

  const actionType = classifyCashAction(resolvedSummaryLabel, notes, amount)
  const occurredAt = toIsoTimestamp(
    raw.cashTransactionDate ?? raw.occurredAt ?? raw.createdAt ?? raw.timestamp ?? raw._createTime ?? raw.date
  )

  const isTally = Boolean(raw.tallyTransaction) || actionType === 'TALLY' || actionType === 'ENDING_BALANCE'
  const systemExpected = toNullableNumber(
    raw.systemExpectedAmount ?? raw.expectedAmount ?? raw.systemAmount ?? (isTally ? raw.previousCashAmount : undefined)
  )
  const manualCounted = toNullableNumber(
    (isTally ? raw.manuallyCountedAmount : undefined) ??
      raw.manualCountedAmount ??
      raw.actualAmount ??
      raw.countedAmount
  )
  const variance =
    toNullableNumber(raw.varianceAmount ?? raw.variance) ??
    (manualCounted !== null && systemExpected !== null ? Number((manualCounted - systemExpected).toFixed(2)) : null)

  const stillValid = raw.stillValid === undefined ? true : Boolean(raw.stillValid)

  const hashInput = qashierRecordId
    ? `${branchId}|fs|${qashierRecordId}`
    : `${branchId}|${actionType}|${occurredAt}|${amount.toFixed(2)}|${staffName || ''}|${notes || ''}|${occurrenceIdx}`

  return {
    deterministic_hash: sha256Hex(hashInput),
    qashier_record_id: qashierRecordId,
    branch_id: branchId,
    qashier_store_id: qashierStoreId,
    action_type: actionType,
    summary_label: resolvedSummaryLabel,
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

function parsePaymentSplits(raw: Record<string, unknown>, netAmount: number): Array<{ method: string; amount: number }> {
  const detailList = raw.paymentMethodDetailList
  if (Array.isArray(detailList) && detailList.length > 0) {
    const splits = detailList
      .map((entry) => {
        if (!entry || typeof entry !== 'object') return null
        const obj = entry as Record<string, unknown>
        const method = pickString(obj, ['paymentMethodName', 'paymentMethod', 'paymentMethodKey', 'method', 'name', 'type'])
        if (!method) return null
        return {
          method,
          amount: Number(toNumber(obj.amount ?? obj.paidAmount ?? obj.total, 0).toFixed(2)),
        }
      })
      .filter((s): s is { method: string; amount: number } => Boolean(s && (s.amount > 0 || detailList.length === 1)))
    if (splits.length > 0) return splits
  }

  if (raw.paymentMethodMap && typeof raw.paymentMethodMap === 'object' && !Array.isArray(raw.paymentMethodMap)) {
    const entries = Object.entries(raw.paymentMethodMap as Record<string, unknown>)
      .map(([method, val]) => ({
        method: String(method || 'UNKNOWN').trim(),
        amount: Number(toNumber(val, 0).toFixed(2)),
      }))
      .filter((s) => s.method && s.amount > 0)
    if (entries.length > 0) return entries
  }

  const candidates = raw.payments ?? raw.paymentSplits ?? raw.paymentMethods ?? raw.paymentDetails
  if (Array.isArray(candidates) && candidates.length > 0) {
    return candidates.map((entry) => {
      if (entry && typeof entry === 'object') {
        const obj = entry as Record<string, unknown>
        return {
          method: String(obj.paymentMethod ?? obj.method ?? obj.name ?? obj.type ?? 'UNKNOWN'),
          amount: toNumber(obj.amount ?? obj.paidAmount ?? obj.total, 0),
        }
      }
      return { method: String(entry), amount: netAmount }
    })
  }
  const scalarMethod = pickString(raw, ['paymentMethod', 'paymentType', 'payMethod', 'payment'])
  if (!scalarMethod) return []
  if (scalarMethod.includes(';')) {
    const out: Array<{ method: string; amount: number }> = []
    for (const seg of scalarMethod.split(';')) {
      const m = seg.trim().match(/^([^:]+):\s*[₱P]?\s*([0-9,.+-]+)/i)
      if (m) out.push({ method: m[1].trim(), amount: toNumber(m[2], 0) })
    }
    if (out.length > 0) return out
  }
  return [{ method: scalarMethod, amount: netAmount }]
}

export function normalizeSalesRecord(rawInput: unknown, branchId: JbmsBranchId, qashierStoreId: string, idx: number) {
  const raw = unwrapQashierRecord(rawInput)
  const qashierOrderId = pickString(raw, ['_firestoreId', 'id', 'orderId', 'transactionId'])
  const transactedAt = toIsoTimestamp(
    raw.transactionDate ?? raw.transactedAt ?? raw.createdAt ?? raw.paymentDate ?? raw._createTime ?? raw.date
  )

  const receiptNo =
    pickString(raw, ['receiptNo', 'receiptNumber', 'receipt_no', 'invoiceNo', 'orderNo', 'transactionNo', 'number']) ||
    qashierOrderId ||
    `QASH-${branchId}-${sha256Hex(`${transactedAt}|${idx}|${JSON.stringify(raw)}`).slice(0, 14)}`

  const phBir = raw.phBir && typeof raw.phBir === 'object' ? (raw.phBir as Record<string, unknown>) : null
  const phBirDiscount = phBir
    ? toNumber(phBir.normalDiscount, 0) + toNumber(phBir.totalBirDiscountAmount, 0)
    : undefined

  const discount = toNumber(
    raw.discountAmount ??
      raw.totalDiscountAmount ??
      raw.totalDiscount ??
      raw.discount ??
      (phBirDiscount !== undefined ? phBirDiscount : undefined),
    0
  )
  const fallbackGross = toNumber(
    raw.grossAmount ??
      raw.grossSales ??
      (toNumber(phBir?.originalSubtotal, 0) > 0 ? phBir?.originalSubtotal : undefined) ??
      raw.subtotal ??
      raw.amount,
    0
  )
  const net = toNumber(
    raw.netAmount ??
      raw.netSales ??
      raw.totalPaid ??
      raw.finalAmount ??
      raw.totalAmount ??
      phBir?.totalAmount ??
      raw.total,
    Number((fallbackGross - discount).toFixed(2))
  )
  const gross = fallbackGross > 0 ? fallbackGross : Number((net + discount).toFixed(2))
  const tax = toNumber(raw.taxAmount ?? raw.vatAmount ?? phBir?.vatAmount ?? raw.totalTax ?? raw.tax, 0)

  const isVoided =
    Boolean(raw.voided) ||
    Boolean(raw.isVoided) ||
    Boolean(raw.isVoid) ||
    Boolean(raw.cancelled) ||
    raw.stillValid === false ||
    String(raw.status || '').toUpperCase().includes('VOID')
  const isRefunded = Boolean(raw.refunded) || String(raw.status || '').toUpperCase().includes('REFUND')
  const status = isVoided ? 'VOIDED' : isRefunded ? 'REFUNDED' : 'COMPLETED'

  const paymentSplits = parsePaymentSplits(raw, net)
  const scalarMethod = pickString(raw, ['paymentMethod', 'paymentType', 'payMethod', 'payment'])
  const paymentMethod =
    paymentSplits.length > 1
      ? paymentSplits.map((s) => s.method).join(' + ')
      : paymentSplits[0]?.method || scalarMethod

  const rawItems = raw.transactionItem ?? raw.items ?? raw.orderItems ?? raw.products ?? raw.lineItems ?? []
  const items = Array.isArray(rawItems) ? rawItems : []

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
    status,
    customer_qashier_id: pickString(raw, ['customerId', 'customer_qashier_id', 'memberId']),
    customer_name: pickString(raw, ['customerName', 'memberName', 'customer']),
    cashier_name: pickString(raw, ['cashierName', 'staffName', 'cashier', 'employeeName', 'createdByName']),
    items,
    still_valid: raw.stillValid === undefined ? !isVoided : Boolean(raw.stillValid),
    transacted_at: transactedAt,
    raw_payload: raw,
    synced_at: new Date().toISOString(),
  }
}

export function normalizeCustomerRecord(
  rawInput: unknown,
  storeMap: Record<string, { branchId: JbmsBranchId; storeName: string }> = DEFAULT_QASHIER_STORE_MAP
) {
  const raw = unwrapQashierRecord(rawInput)
  const customerId = pickString(raw, ['id', 'qashier_customer_id', '_firestoreId', 'customerId'])
  if (!customerId) return null

  const homeStoreId = pickString(raw, ['storeId', 'homeStoreId'])
  const homeBranchId = resolveJbmsBranchId(homeStoreId, storeMap)
  const homeStoreName = pickString(raw, ['storeName']) || (homeStoreId ? storeMap[homeStoreId]?.storeName || null : null)

  return {
    qashier_customer_id: customerId,
    full_name: pickString(raw, ['name', 'fullName', 'full_name']),
    phone: pickString(raw, ['phoneNumber', 'phone', 'mobile']),
    email: pickString(raw, ['email']),
    loyalty_points: toNumber(raw.point ?? raw.loyaltyPoints ?? raw.loyalty_points, 0),
    credit_balance: toNumber(raw.credit ?? raw.creditBalance, 0),
    total_spent: toNumber(raw.totalSpent ?? raw.total_spent, 0),
    visit_count: Math.trunc(toNumber(raw.frequency ?? raw.visitCount ?? raw.visit_count, 0)),
    home_branch_id: homeBranchId,
    home_store_id: homeStoreId,
    home_store_name: homeStoreName,
    knowing_source: pickString(raw, ['knowingSource']),
    still_valid: raw.stillValid === undefined ? true : Boolean(raw.stillValid),
    joined_at: raw.joinTime ? toIsoTimestamp(raw.joinTime) : null,
    last_visit_at: raw.lastVisitTime ? toIsoTimestamp(raw.lastVisitTime) : null,
    raw_payload: raw,
    synced_at: new Date().toISOString(),
  }
}

export function normalizeDailyReportRecord(
  salesInfo: Record<string, unknown>,
  salesChart: Record<string, unknown> | null,
  latestTxTimeMs: number | null,
  branchId: JbmsBranchId,
  qashierStoreId: string,
  reportDate: string
) {
  const data = (salesInfo.data && typeof salesInfo.data === 'object' ? salesInfo.data : salesInfo) as Record<string, unknown>
  const chartData = (salesChart?.data && typeof salesChart.data === 'object' ? salesChart.data : salesChart) as Record<
    string,
    unknown
  > | null

  const values = Array.isArray(chartData?.data) ? chartData.data : []
  const xaxis = Array.isArray(chartData?.xaxis) ? chartData.xaxis : []
  const hourlySeries = xaxis.map((time, idx) => ({
    time,
    sales: toNumber(values[idx], 0),
  }))

  return {
    branch_id: branchId,
    report_date: reportDate,
    qashier_store_id: qashierStoreId,
    gross_sales: toNumber(data.grossSales, 0),
    net_sales: toNumber(data.netSales, 0),
    gross_profit: toNumber(data.grossProfit, 0),
    total_discount: toNumber(data.totalDiscountGiven, 0),
    total_voided_amount: toNumber(data.totalVoidedAmount, 0),
    voided_transactions: Math.trunc(toNumber(data.totalVoidedTransactions, 0)),
    transaction_count: Math.trunc(toNumber(data.numberOfSalesTransactions, 0)),
    member_sales: toNumber(data.totalMemberSales, 0),
    non_member_sales: toNumber(data.totalNonMemberSales, 0),
    latest_transaction_at: latestTxTimeMs ? new Date(latestTxTimeMs).toISOString() : null,
    hourly_series: hourlySeries,
    raw_payload: {
      salesInfo: data,
      salesChart: chartData,
      latestTransactionTime: latestTxTimeMs,
    },
    synced_at: new Date().toISOString(),
  }
}

export function dedupeByKey<T>(rows: T[], keyFn: (row: T) => string): T[] {
  const map = new Map<string, T>()
  for (const row of rows) {
    map.set(keyFn(row), row)
  }
  return Array.from(map.values())
}
