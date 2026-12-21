import {
  classifyDrawerEntry,
  type CancelledReversalPair,
  type ParsedDrawerEntry,
  type ParsedPosReceipt,
} from './csv-importer'
import { parsePaymentMethodSplits, type ParsedXlsxReceipt } from './qashier-xlsx-parser'

export interface PaymentSplit {
  methodKey: 'cash' | 'gcash' | 'bdo' | 'cheque' | 'other'
  label: string
  amount: number
}

export interface UnifiedSaleReceipt {
  receiptNo: string
  date: string // YYYY-MM-DD (Asia/Manila)
  isoTimestamp: string // +08:00 ISO
  totalAmount: number
  subtotalBeforeDiscount: number
  discountAmount: number
  paymentMethodRaw: string
  paymentSplits: PaymentSplit[]
  staffName: string
  customerName: string
  customerPhone: string
  voided: boolean
  notes: string | null
  source: 'xlsx' | 'csv' | 'staging'
  items: Array<{
    itemName: string
    sku: string | null
    quantity: number
    unitPrice: number
    discountAmount: number
    subtotal: number
  }>
}

export interface ReconciledDaySummary {
  date: string
  hasOpening: boolean
  hasClosing: boolean
  openingBalance: number | null
  actualClosingBalance: number | null
  expectedClosingBalance: number | null
  variance: number | null
  shiftOpenedAt: string | null
  shiftClosedAt: string | null
  cashSales: number
  csvCashSales: number | null
  cashCrossCheckDiff: number | null
  gcashSales: number
  bdoSales: number
  chequeSales: number
  otherSales: number
  opsIn: number
  opsOut: number
  receiptCount: number
  voidedCount: number
  drawerOpsCount: number
  carryoverFromPrev: number | null
}

export interface ReconciledImportBundle {
  dateRangeLabel: string
  drawerOps: ParsedDrawerEntry[]
  cancelledReversals: CancelledReversalPair[]
  salesReceipts: UnifiedSaleReceipt[]
  dailySummaries: ReconciledDaySummary[]
  signCorrectedNotices: Array<{ date: string; kind: 'opening_balance' | 'closing_balance'; amount: number; notes: string }>
  totals: {
    validReceipts: number
    voidedReceipts: number
    cashSales: number
    gcashSales: number
    bdoSales: number
    chequeSales: number
    opsIn: number
    opsOut: number
    bankDepositsOut: number
    ownerDraws: number
    closedShifts: number
    openShifts: number
    hasNonZeroVariance: boolean
  }
}

export function round2(n: number): number {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100
}

export function epochSecKey(isoStr: string): string {
  const ms = Date.parse(isoStr)
  return Number.isNaN(ms) ? isoStr : String(Math.floor(ms / 1000))
}

export function phtDateKey(isoStr: string): string {
  const ms = Date.parse(isoStr)
  if (Number.isNaN(ms)) return ''
  return new Date(ms + 8 * 3600 * 1000).toISOString().slice(0, 10)
}

export function phtDateTimeIso(isoStr: string): string {
  const ms = Date.parse(isoStr)
  if (Number.isNaN(ms)) return isoStr
  const pht = new Date(ms + 8 * 3600 * 1000).toISOString().slice(0, 19)
  return `${pht}+08:00`
}

export function normalizePhoneNumber(raw: string | null | undefined): string {
  const digits = String(raw || '').replace(/\D/g, '')
  if (digits.startsWith('639') && digits.length === 12) return '0' + digits.slice(2)
  return digits.length >= 7 ? digits : ''
}

export function mapStaffLabel(raw: string | null | undefined): string {
  const s = (raw || '').trim().toUpperCase()
  if (s.includes('PEARLY')) return 'JAPA Pearly'
  if (s.includes('LANIE')) return 'JAPA Lanie'
  if (s.includes('ROSE')) return 'JAPA Rose'
  if (s.includes('JOCEL')) return 'JAPA Jocel'
  return raw && raw.trim() ? raw.trim() : 'JAPA Staff'
}

export function computeCustomerLoyaltyTier(
  totalSpent: number,
  totalOrders: number,
  currentTier?: string | null
): 'Corporate' | 'VIP Loyal' | 'Repeat Buyer' | 'New Customer' {
  if (currentTier === 'Corporate') return 'Corporate'
  if (totalSpent >= 15000 || totalOrders >= 5) return 'VIP Loyal'
  if (totalOrders >= 2 || totalSpent >= 3000) return 'Repeat Buyer'
  return 'New Customer'
}

export const GENERIC_CUSTOMER_NAMES = new Set([
  '',
  '-',
  'CASH',
  'WALK IN',
  'WALK-IN',
  'WALKIN',
  'CLIENT',
  'CUSTOMER',
])

/**
 * Cancels same-day exact-opposite REVERSE / REVERSAL pairs (e.g., Dec 1 dup openings, Dec 10 ending balance fix, Dec 16 salary reversals).
 */
export function cancelSameDayReversals(entries: ParsedDrawerEntry[]): {
  active: ParsedDrawerEntry[]
  cancelled: CancelledReversalPair[]
} {
  const sorted = [...entries].sort((a, b) => Date.parse(a.isoTimestamp) - Date.parse(b.isoTimestamp))
  const dropped = new Set<number>()
  const cancelled: CancelledReversalPair[] = []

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
        cancelled.push({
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

  return {
    active: sorted.filter((_, idx) => !dropped.has(idx)),
    cancelled,
  }
}

function xlsxToUnified(rec: ParsedXlsxReceipt): UnifiedSaleReceipt {
  const extraNote = [rec.dollarDiscountNote, rec.transactionNote].filter(Boolean).join(' · ')
  return {
    receiptNo: rec.receiptNo,
    date: rec.date,
    isoTimestamp: rec.isoTimestamp,
    totalAmount: rec.receiptTotal,
    subtotalBeforeDiscount: rec.subtotalBeforeDiscount,
    discountAmount: rec.discountAmount,
    paymentMethodRaw: rec.paymentMethodRaw,
    paymentSplits: rec.paymentSplits,
    staffName: rec.staffName,
    customerName: rec.customerName,
    customerPhone: rec.customerPhone,
    voided: rec.voided,
    notes: extraNote || null,
    source: 'xlsx',
    items: rec.items,
  }
}

function csvReceiptToUnified(rec: ParsedPosReceipt): UnifiedSaleReceipt {
  return {
    receiptNo: rec.receiptNo,
    date: rec.date,
    isoTimestamp: rec.isoTimestamp,
    totalAmount: round2(rec.cashAmount),
    subtotalBeforeDiscount: round2(rec.cashAmount),
    discountAmount: 0,
    paymentMethodRaw: 'Cash',
    paymentSplits: rec.voided ? [] : [{ methodKey: 'cash', label: 'Cash', amount: round2(rec.cashAmount) }],
    staffName: 'JAPA Staff',
    customerName: 'Walk-in Customer',
    customerPhone: '',
    voided: rec.voided,
    notes: rec.summary || null,
    source: 'csv',
    items: [
      {
        itemName: rec.summary || 'POS Counter Sale',
        sku: null,
        quantity: 1,
        unitPrice: round2(rec.cashAmount),
        discountAmount: 0,
        subtotal: round2(rec.cashAmount),
      },
    ],
  }
}

export function detectImportBranch(params: {
  xlsxStoreName?: string | null
  csvDateLabel?: string | null
  staffLabels?: string[]
}): 'dagupan_main' | 'manila_branch' | null {
  const haystack = [params.xlsxStoreName || '', params.csvDateLabel || '', ...(params.staffLabels || [])]
    .join(' ')
    .toUpperCase()
  const hasDagupan = haystack.includes('DAGUPAN')
  const hasManila = haystack.includes('MANILA')
  if (hasDagupan && !hasManila) return 'dagupan_main'
  if (hasManila && !hasDagupan) return 'manila_branch'
  return null
}

/**
 * Reconciles Drawer Cash Records + Optional Transactions XLSX using the true Z-Read formula:
 * Expected Close = Opening + Cash Sales + Cash In Ops - Net Cash Out Ops (ignoring Qashier's broken previousCashAmount).
 */
export function buildReconciledImportBundle(params: {
  drawerEntries: ParsedDrawerEntry[]
  csvReceipts?: ParsedPosReceipt[]
  xlsxReceipts?: ParsedXlsxReceipt[]
  cancelledReversals?: CancelledReversalPair[]
  dateRangeLabel?: string
  preferSource?: 'xlsx' | 'csv' | 'staging'
}): ReconciledImportBundle {
  const { active: activeDrawer, cancelled: newlyCancelled } = cancelSameDayReversals(params.drawerEntries)
  const cancelledReversals = [...(params.cancelledReversals || []), ...newlyCancelled]
  const csvReceipts = params.csvReceipts || []
  const xlsxReceipts = params.xlsxReceipts || []

  // Merge sales receipts: XLSX (full multi-payment + items + customer) takes priority over CSV Section 2 cash-only rows
  const salesMap = new Map<string, UnifiedSaleReceipt>()
  for (const r of csvReceipts) {
    if (!r.receiptNo) continue
    salesMap.set(r.receiptNo, csvReceiptToUnified(r))
  }
  for (const x of xlsxReceipts) {
    if (!x.receiptNo) continue
    const unified = xlsxToUnified(x)
    if (params.preferSource === 'staging') unified.source = 'staging'
    salesMap.set(x.receiptNo, unified)
  }

  const allSales = Array.from(salesMap.values()).sort(
    (a, b) => Date.parse(a.isoTimestamp) - Date.parse(b.isoTimestamp)
  )

  // Map CSV Section 2 cash sums by date purely for cross-verification against XLSX Cash Sales
  const csvCashByDate = new Map<string, number>()
  for (const r of csvReceipts) {
    if (r.voided) continue
    csvCashByDate.set(r.date, round2((csvCashByDate.get(r.date) || 0) + r.cashAmount))
  }

  const allDates = Array.from(
    new Set([
      ...activeDrawer.map((d) => d.date),
      ...allSales.map((s) => s.date),
    ])
  ).sort()

  const dailySummaries: ReconciledDaySummary[] = []
  let prevClose: number | null = null

  const totals = {
    validReceipts: 0,
    voidedReceipts: 0,
    cashSales: 0,
    gcashSales: 0,
    bdoSales: 0,
    chequeSales: 0,
    opsIn: 0,
    opsOut: 0,
    bankDepositsOut: 0,
    ownerDraws: 0,
    closedShifts: 0,
    openShifts: 0,
    hasNonZeroVariance: false,
  }

  for (const d of allDates) {
    const dayDrawer = activeDrawer.filter((x) => x.date === d)
    const daySales = allSales.filter((s) => s.date === d)
    const validSales = daySales.filter((s) => !s.voided)

    const openings = dayDrawer.filter((x) => x.entryKind === 'opening_balance')
    const closings = dayDrawer.filter((x) => x.entryKind === 'closing_balance')
    const ops = dayDrawer.filter((x) => x.entryKind === 'transaction')

    const hasOpening = openings.length > 0
    const hasClosing = closings.length > 0
    // Always treat opening/closing counts as positive absolute balances (protects against Cash Out typo on Beginning Balance!)
    const openingBalance = hasOpening ? round2(Math.abs(openings[0].amount)) : null
    const actualClosingBalance = hasClosing ? round2(Math.abs(closings[closings.length - 1].amount)) : null
    const shiftOpenedAt = hasOpening ? openings[0].isoTimestamp : null
    const shiftClosedAt = hasClosing ? closings[closings.length - 1].isoTimestamp : null

    let opsIn = 0
    let opsOut = 0
    for (const op of ops) {
      if (op.amount >= 0) {
        opsIn = round2(opsIn + op.amount)
      } else {
        const absAmt = Math.abs(op.amount)
        opsOut = round2(opsOut + absAmt)
        if (op.categoryName === 'BDO Bank Deposit Out') {
          totals.bankDepositsOut = round2(totals.bankDepositsOut + absAmt)
        }
        if (op.accountingBucket === 'owner_draw') {
          totals.ownerDraws = round2(totals.ownerDraws + absAmt)
        }
      }
    }

    let cashSales = 0
    let gcashSales = 0
    let bdoSales = 0
    let chequeSales = 0
    let otherSales = 0

    for (const rec of validSales) {
      for (const sp of rec.paymentSplits) {
        if (sp.methodKey === 'cash') cashSales = round2(cashSales + sp.amount)
        else if (sp.methodKey === 'gcash') gcashSales = round2(gcashSales + sp.amount)
        else if (sp.methodKey === 'bdo') bdoSales = round2(bdoSales + sp.amount)
        else if (sp.methodKey === 'cheque') chequeSales = round2(chequeSales + sp.amount)
        else otherSales = round2(otherSales + sp.amount)
      }
    }

    const expectedClosingBalance =
      openingBalance !== null ? round2(openingBalance + cashSales + opsIn - opsOut) : null
    const variance =
      expectedClosingBalance !== null && actualClosingBalance !== null
        ? round2(actualClosingBalance - expectedClosingBalance)
        : null

    if (hasClosing) {
      totals.closedShifts++
      if (variance !== null && Math.abs(variance) > 0.01) {
        totals.hasNonZeroVariance = true
      }
    } else if (hasOpening || ops.length > 0 || validSales.length > 0) {
      totals.openShifts++
    }

    const csvCashSales = csvCashByDate.has(d) ? csvCashByDate.get(d)! : null
    const cashCrossCheckDiff = csvCashSales !== null ? round2(cashSales - csvCashSales) : null
    const carryoverFromPrev =
      prevClose !== null && openingBalance !== null ? round2(openingBalance - prevClose) : null
    if (actualClosingBalance !== null) prevClose = actualClosingBalance

    totals.validReceipts += validSales.length
    totals.voidedReceipts += daySales.length - validSales.length
    totals.cashSales = round2(totals.cashSales + cashSales)
    totals.gcashSales = round2(totals.gcashSales + gcashSales)
    totals.bdoSales = round2(totals.bdoSales + bdoSales)
    totals.chequeSales = round2(totals.chequeSales + chequeSales)
    totals.opsIn = round2(totals.opsIn + opsIn)
    totals.opsOut = round2(totals.opsOut + opsOut)

    dailySummaries.push({
      date: d,
      hasOpening,
      hasClosing,
      openingBalance,
      actualClosingBalance,
      expectedClosingBalance,
      variance,
      shiftOpenedAt,
      shiftClosedAt,
      cashSales,
      csvCashSales,
      cashCrossCheckDiff,
      gcashSales,
      bdoSales,
      chequeSales,
      otherSales,
      opsIn,
      opsOut,
      receiptCount: validSales.length,
      voidedCount: daySales.length - validSales.length,
      drawerOpsCount: ops.length,
      carryoverFromPrev,
    })
  }

  const label =
    params.dateRangeLabel ||
    (allDates.length > 0
      ? allDates.length === 1
        ? allDates[0]
        : `${allDates[0]} ~ ${allDates[allDates.length - 1]}`
      : 'Empty Import')

  const signCorrectedNotices = activeDrawer
    .filter((d) => (d.entryKind === 'opening_balance' || d.entryKind === 'closing_balance') && d.signCorrected)
    .map((d) => ({
      date: d.date,
      kind: d.entryKind as 'opening_balance' | 'closing_balance',
      amount: round2(Math.abs(d.amount)),
      notes: d.notes,
    }))

  return {
    dateRangeLabel: label,
    drawerOps: activeDrawer.filter((d) => d.entryKind === 'transaction' && Math.abs(d.amount) > 0),
    cancelledReversals,
    salesReceipts: allSales,
    dailySummaries,
    signCorrectedNotices,
    totals,
  }
}

// Raw staging row interfaces (matching public.qashier_cash_logs & public.qashier_sales)
export interface QashierStagingCashRow {
  qashier_record_id?: string | null
  branch_id: string
  action_type: string
  summary_label?: string | null
  amount: number
  notes?: string | null
  staff_name?: string | null
  still_valid?: boolean
  occurred_at: string
}

export interface QashierStagingSaleRow {
  receipt_no: string
  branch_id: string
  gross_amount: number
  discount_amount: number
  net_amount: number
  payment_method?: string | null
  payment_splits?: Array<{ method: string; amount: number }> | null
  status: string
  customer_name?: string | null
  cashier_name?: string | null
  items?: Array<Record<string, unknown>> | null
  still_valid?: boolean
  transacted_at: string
  raw_payload?: Record<string, unknown> | null
}

/**
 * Converts Supabase staging rows (qashier_cash_logs + qashier_sales) into the exact same ReconciledImportBundle
 * used by the Dual CSV+XLSX uploader — completely bypassing Qashier's broken previousCashAmount field.
 */
export function buildReconciliationFromStaging(
  cashLogs: QashierStagingCashRow[],
  salesRows: QashierStagingSaleRow[]
): ReconciledImportBundle {
  const drawerEntries: ParsedDrawerEntry[] = cashLogs
    .filter((row) => row.still_valid !== false)
    .map((row, idx) => {
      const iso = phtDateTimeIso(row.occurred_at)
      const date = iso.slice(0, 10)
      const time = iso.slice(11, 19)
      const signedAmt = round2(Number(row.amount) || 0)
      const notes = String(row.notes || '')
      const cls = classifyDrawerEntry(notes, signedAmt)
      return {
        rowIndex: idx + 1,
        date,
        rawDate: date,
        time,
        isoTimestamp: iso,
        amount: signedAmt,
        summary: row.summary_label || (signedAmt >= 0 ? 'Cash In' : 'Cash Out'),
        notes,
        staff: mapStaffLabel(row.staff_name),
        ...cls,
      }
    })

  const xlsxReceipts: ParsedXlsxReceipt[] = salesRows.map((row) => {
    const iso = phtDateTimeIso(row.transacted_at)
    const date = iso.slice(0, 10)
    const time = iso.slice(11, 19)
    const total = round2(Number(row.net_amount) || 0)
    const voided = row.still_valid === false || Boolean(row.status && row.status.toUpperCase() !== 'COMPLETED')

    let paymentSplits: PaymentSplit[] = []
    if (!voided && Array.isArray(row.payment_splits) && row.payment_splits.length > 0) {
      paymentSplits = row.payment_splits
        .map((s) => {
          const parsed = parsePaymentMethodSplits(String(s.method || ''), round2(Number(s.amount) || 0))
          return parsed[0] || null
        })
        .filter((x): x is PaymentSplit => x !== null)
    }
    if (!voided && paymentSplits.length === 0) {
      paymentSplits = parsePaymentMethodSplits(String(row.payment_method || ''), total)
    }

    const rawItems = Array.isArray(row.items) ? row.items : []
    const items = rawItems.map((it) => {
      const qty = Number(it.itemQuantity ?? it.quantity ?? 1) || 1
      const unitPrice = round2(Number(it.originalPrice ?? it.productOriginalPrice ?? it.finalPrice ?? 0))
      const disc = round2(Number(it.discountAmount ?? 0))
      const subtotal = round2(Number(it.finalAmount ?? unitPrice * qty - disc))
      const prodName = String(it.productName ?? it.name ?? 'POS Item').trim()
      const skuVal = it.skuNumber && it.skuNumber !== '-' ? String(it.skuNumber).trim() : null
      return {
        itemName: skuVal && skuVal !== prodName && !prodName.includes(skuVal) ? `${prodName} (${skuVal})` : prodName,
        sku: skuVal,
        quantity: qty,
        unitPrice,
        discountAmount: disc,
        subtotal,
      }
    })
    const itemsSum = round2(items.reduce((s, it) => s + it.subtotal, 0))
    const rawP = row.raw_payload || {}
    const txDiscMap = (rawP.transactionDiscountMap as Record<string, unknown> | undefined) || {}
    const dollarDiscNote = typeof txDiscMap.dollarDiscountNotes === 'string' && txDiscMap.dollarDiscountNotes.trim()
      ? txDiscMap.dollarDiscountNotes.trim()
      : null
    const phone = String(rawP.customerNumber || rawP.consumerPhoneNumber || '').trim()

    return {
      receiptNo: row.receipt_no,
      date,
      time,
      isoTimestamp: iso,
      receiptTotal: total,
      subtotalBeforeDiscount: itemsSum || round2(Number(row.gross_amount) || total),
      discountAmount: round2(Number(row.discount_amount) || Math.max(0, itemsSum - total)),
      paymentMethodRaw: String(row.payment_method || ''),
      paymentSplits,
      staffName: mapStaffLabel(row.cashier_name),
      customerName: String(row.customer_name || 'Walk-in Customer').trim(),
      customerPhone: phone,
      voided,
      voidReason: null,
      transactionNote: typeof rawP.transactionNote === 'string' ? rawP.transactionNote.trim() || null : null,
      dollarDiscountNote: dollarDiscNote,
      storeName: typeof rawP.storeName === 'string' ? rawP.storeName : null,
      items: items.length > 0 ? items : [{ itemName: 'POS Counter Sale', sku: null, quantity: 1, unitPrice: total, discountAmount: 0, subtotal: total }],
    }
  })

  return buildReconciledImportBundle({
    drawerEntries,
    xlsxReceipts,
    preferSource: 'staging',
  })
}
