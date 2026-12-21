'use client'

import { useState, useEffect, useMemo } from 'react'
import { toast } from 'sonner'
import {
  Upload,
  X,
  FileSpreadsheet,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Sparkles,
  ShieldCheck,
  Cloud,
  FileText,
  RefreshCw,
  AlertTriangle,
  Clock,
  Lightbulb,
  ArrowLeftRight,
  Ban,
  GitMerge,
  Split,
} from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import {
  parsePosCashCsv,
  type CancelledReversalPair,
  type ParsedCashCsvResult,
  type ParsedDrawerEntry,
} from '@/lib/cashflow/csv-importer'
import { parseQashierTransactionsXlsx, type ParsedXlsxResult } from '@/lib/cashflow/qashier-xlsx-parser'
import {
  buildReconciledImportBundle,
  buildReconciliationFromStaging,
  computeCustomerLoyaltyTier,
  detectImportBranch,
  epochSecKey,
  GENERIC_CUSTOMER_NAMES,
  normalizePhoneNumber,
  phtDateKey,
  round2,
  type PaymentSplit,
  type QashierStagingCashRow,
  type QashierStagingSaleRow,
  type ReconciledDaySummary,
  type ReconciledImportBundle,
  type UnifiedSaleReceipt,
} from '@/lib/cashflow/pos-reconciler'
import { cn } from '@/lib/utils'

interface Props {
  isOpen: boolean
  branchId: string
  drawerAccountId?: string
  onClose: () => void
  onSuccess: () => void
}

interface OrphanReversalItem {
  pair: CancelledReversalPair
  reverseFlowType: 'inflow' | 'outflow'
  reverseIsoAt: string
}

interface SplitUpgradeItem {
  receipt: UnifiedSaleReceipt
  existingOrderId: string
  existingOrderNo: string
  existingTotal: number
  missingSplits: PaymentSplit[]
}

interface VoidedAfterImportItem {
  receipt: UnifiedSaleReceipt
  existingOrderId: string
  existingOrderNo: string
  existingTotal: number
  completedTxRows: Array<{
    id: string
    transaction_no: string
    cash_account_id: string
    category_id: string
    flow_type: string
    accounting_bucket: string
    amount: number
    payment_method: string
    payee_or_payer: string | null
    branch_id: string
  }>
}

interface DuplicateAuditResult {
  targetDrawerId: string
  gcashAccountId: string | null
  bankAccountId: string | null
  prevShiftClose: { date: string; actualAmount: number } | null
  newReceipts: UnifiedSaleReceipt[]
  skippedReceiptsCount: number
  newDrawerOps: ParsedDrawerEntry[]
  skippedOpsCount: number
  newSummaries: ReconciledDaySummary[]
  skippedShiftsCount: number
  existingTxNos: Set<string>
  maxCshSeqByDate: Map<string, number>
  maxAdjSeqByDate: Map<string, number>
  carryoversToPost: Array<{ date: string; isoAt: string; diff: number }>
  missingGapWarnings: Array<{ prevDate: string; nextDate: string; gapDays: number; rawDiff: number }>
  staleNextDayAdjs: Array<{ id: string; transaction_no: string; date: string; amount: number; flow_type: string }>
  orphanReversals: OrphanReversalItem[]
  splitUpgrades: SplitUpgradeItem[]
  voidedAfterImport: VoidedAfterImportItem[]
  projectedDrawerDelta: number
  projectedGcashDelta: number
  projectedBankDelta: number
}

interface StagingRunRow {
  id: string
  dataset_type: string
  records_received: number
  records_upserted: number
  status: string
  created_at: string
}

interface ProgressState {
  phase: 'parse' | 'staging' | 'audit' | 'import'
  title: string
  detail: string
  percent: number
  stepIndex: number
  steps: string[]
}

const HELPFUL_TIPS = [
  'Safe Re-Import: Uploading a full-day export after a half-day import skips morning entries and continues CSH- voucher numbering seamlessly.',
  'Split Payments: Adding Transaction Details (.xlsx) catches GCash, BDO, Cheque, and mixed Cash+GCash receipts that CSV alone omits.',
  'Mid-Shift Protection: Days without an ENDING BALANCE stay marked OPEN — no premature Z-Read reconciliation is posted until closing.',
  'True Drawer Balance: JBMS calculates Opening + Cash Sales + Ops In − Ops Out, ignoring QashierHQ’s drifted previousCashAmount.',
  'Reversal Guard: If a morning drawer entry is reversed in the afternoon, JBMS detects the orphan entry so your closing balance stays at ₱0.00 variance.',
  'Targeted Speed: Customer matching only queries buyers inside this batch instead of scanning all 7,000+ CRM records.',
  'Zero Duplicates: Every receipt is fingerprinted by receipt #, order #, reference #, and exact second + amount across midnight UTC/PHT boundaries.',
]

const PHP = (n: number) =>
  new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', minimumFractionDigits: 2 }).format(n)

function paymentMethodToDb(key: PaymentSplit['methodKey']): string {
  if (key === 'cash') return 'cash'
  if (key === 'gcash') return 'ewallet'
  if (key === 'bdo') return 'bank_transfer'
  if (key === 'cheque') return 'check'
  return 'bank_transfer'
}

function sanitizePostgrestValue(raw: string): string {
  return raw.replace(/["\\,()%*_]/g, ' ').replace(/\s+/g, ' ').trim()
}

async function fetchAllRows<T>(
  queryFactory: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
  pageSize = 1000
): Promise<T[]> {
  const out: T[] = []
  let from = 0
  while (true) {
    const { data, error } = await queryFactory(from, from + pageSize - 1)
    if (error) throw new Error(error.message)
    if (!data || data.length === 0) break
    out.push(...data)
    if (data.length < pageSize) break
    from += pageSize
  }
  return out
}

async function resolveBranchAccounts(
  supabase: ReturnType<typeof createClient>,
  cleanBranch: string,
  drawerAccountId?: string
): Promise<{ drawerId: string; gcashId: string | null; bankId: string | null }> {
  const { data: accounts, error } = await supabase
    .from('cash_accounts')
    .select('id, account_type, is_archived')
    .eq('branch_id', cleanBranch)
    .eq('is_archived', false)

  if (error) throw new Error(error.message)
  const list = accounts || []
  const drawer =
    (drawerAccountId && list.find((a) => a.id === drawerAccountId)) ||
    list.find((a) => a.account_type === 'cash_drawer')
  if (!drawer?.id) throw new Error('Target POS Cash Drawer account not found for this branch.')

  const gcash = list.find((a) => a.account_type === 'ewallet')
  const bank = list.find((a) => a.account_type === 'bank_checking')
  return {
    drawerId: drawer.id,
    gcashId: gcash?.id || null,
    bankId: bank?.id || null,
  }
}

/**
 * Targeted customer lookup — queries only buyers present in this import batch instead of downloading 7,000+ rows.
 */
async function fetchTargetedCustomers(
  supabase: ReturnType<typeof createClient>,
  receipts: UnifiedSaleReceipt[]
): Promise<Array<{ id: string; name: string; contact_number: string | null; branch_id: string; loyalty_tier: string | null }>> {
  const phones = new Set<string>()
  const names = new Set<string>()
  for (const r of receipts) {
    const rawName = (r.customerName || '').trim()
    if (GENERIC_CUSTOMER_NAMES.has(rawName.toUpperCase())) continue
    const np = normalizePhoneNumber(r.customerPhone)
    if (np) phones.add(np)
    const cleaned = sanitizePostgrestValue(rawName)
    if (cleaned.length >= 2) names.add(cleaned)
  }
  if (phones.size === 0 && names.size === 0) return []

  const results = new Map<string, { id: string; name: string; contact_number: string | null; branch_id: string; loyalty_tier: string | null }>()
  const phoneList = Array.from(phones)
  const nameList = Array.from(names)

  const queries: Array<PromiseLike<unknown>> = []
  for (let i = 0; i < phoneList.length; i += 60) {
    const slice = phoneList.slice(i, i + 60)
    queries.push(
      supabase
        .from('customers')
        .select('id, name, contact_number, branch_id, loyalty_tier')
        .in('contact_number', slice)
        .then(({ data }) => {
          for (const c of data || []) results.set(c.id, c)
        })
    )
  }
  for (let i = 0; i < nameList.length; i += 20) {
    const orExpr = nameList
      .slice(i, i + 20)
      .map((n) => `name.ilike."${n}"`)
      .join(',')
    queries.push(
      supabase
        .from('customers')
        .select('id, name, contact_number, branch_id, loyalty_tier')
        .or(orExpr)
        .then(({ data }) => {
          for (const c of data || []) results.set(c.id, c)
        })
    )
  }

  await Promise.all(queries)
  return Array.from(results.values())
}

async function computeLiveImportDiff(
  supabase: ReturnType<typeof createClient>,
  bundle: ReconciledImportBundle,
  cleanBranch: string,
  branchLabel: string,
  drawerAccountId?: string,
  includeCarryovers = true,
  includeOrphanReversals = true,
  includeSplitUpgrades = true
): Promise<DuplicateAuditResult> {
  const { drawerId, gcashId, bankId } = await resolveBranchAccounts(supabase, cleanBranch, drawerAccountId)

  const allDates = Array.from(
    new Set([
      ...bundle.dailySummaries.map((d) => d.date),
      ...bundle.drawerOps.map((d) => d.date),
      ...bundle.salesReceipts.map((s) => s.date),
    ])
  ).sort()

  const validReceipts = bundle.salesReceipts.filter((r) => !r.voided && r.totalAmount > 0)
  const voidedReceipts = bundle.salesReceipts.filter((r) => r.voided)
  const validOps = bundle.drawerOps.filter((e) => Math.abs(e.amount) > 0)
  const closedSummaries = bundle.dailySummaries.filter((d) => d.hasClosing && d.openingBalance !== null)

  if (allDates.length === 0) {
    return {
      targetDrawerId: drawerId,
      gcashAccountId: gcashId,
      bankAccountId: bankId,
      prevShiftClose: null,
      newReceipts: validReceipts,
      skippedReceiptsCount: 0,
      newDrawerOps: validOps,
      skippedOpsCount: 0,
      newSummaries: closedSummaries,
      skippedShiftsCount: 0,
      existingTxNos: new Set<string>(),
      maxCshSeqByDate: new Map<string, number>(),
      maxAdjSeqByDate: new Map<string, number>(),
      carryoversToPost: [],
      missingGapWarnings: [],
      staleNextDayAdjs: [],
      orphanReversals: [],
      splitUpgrades: [],
      voidedAfterImport: [],
      projectedDrawerDelta: 0,
      projectedGcashDelta: 0,
      projectedBankDelta: 0,
    }
  }

  // Pad backward 14 days for reconciliations/sequences across holidays, and ±1 day for PHT/UTC order boundaries
  const minDateMs = Date.parse(`${allDates[0]}T00:00:00+08:00`)
  const maxDateMs = Date.parse(`${allDates[allDates.length - 1]}T23:59:59+08:00`)
  const orderMinIso = new Date(minDateMs - 86400 * 1000).toISOString()
  const orderMaxIso = new Date(maxDateMs + 86400 * 1000).toISOString()
  const paddedMinIso = new Date(minDateMs - 14 * 86400 * 1000).toISOString()

  const [existingOrders, existingTx, existingRecons] = await Promise.all([
    fetchAllRows<{
      id: string
      order_number: string | null
      tracking_number: string | null
      total_amount: number
      payment_status: string | null
      order_status: string | null
      created_at: string
    }>((from, to) =>
      supabase
        .from('sales_orders')
        .select('id, order_number, tracking_number, total_amount, payment_status, order_status, created_at')
        .eq('branch', branchLabel)
        .gte('created_at', orderMinIso)
        .lte('created_at', orderMaxIso)
        .order('created_at', { ascending: true })
        .range(from, to)
    ),
    fetchAllRows<{
      id: string
      transaction_no: string | null
      reference_no: string | null
      sales_order_id: string | null
      branch_id: string
      cash_account_id: string
      category_id: string
      flow_type: string
      accounting_bucket: string
      amount: number
      payment_method: string
      payee_or_payer: string | null
      status: string
      created_at: string
    }>((from, to) =>
      supabase
        .from('cash_transactions')
        .select(
          'id, transaction_no, reference_no, sales_order_id, branch_id, cash_account_id, category_id, flow_type, accounting_bucket, amount, payment_method, payee_or_payer, status, created_at'
        )
        .eq('branch_id', cleanBranch)
        .gte('created_at', paddedMinIso)
        .lte('created_at', orderMaxIso)
        .order('created_at', { ascending: true })
        .range(from, to)
    ),
    fetchAllRows<{ shift_opened_at: string; shift_closed_at: string | null; actual_amount: number }>((from, to) =>
      supabase
        .from('cash_reconciliations')
        .select('shift_opened_at, shift_closed_at, actual_amount')
        .eq('cash_account_id', drawerId)
        .gte('shift_opened_at', paddedMinIso)
        .lte('shift_opened_at', orderMaxIso)
        .order('shift_opened_at', { ascending: true })
        .range(from, to)
    ),
  ])

  const seenTracking = new Set<string>()
  const seenOrderFp = new Set<string>()
  const orderByReceiptKey = new Map<string, (typeof existingOrders)[number]>()

  for (const o of existingOrders) {
    if (o.tracking_number) {
      const tr = String(o.tracking_number).trim()
      const stripped = tr.replace(/^POS-/i, '')
      seenTracking.add(tr)
      seenTracking.add(stripped)
      orderByReceiptKey.set(stripped, o)
    }
    if (o.order_number) {
      const on = String(o.order_number).trim()
      const stripped = on.replace(/^POS-/i, '')
      seenTracking.add(on)
      seenTracking.add(stripped)
      if (!orderByReceiptKey.has(stripped)) orderByReceiptKey.set(stripped, o)
    }
    seenOrderFp.add(`${epochSecKey(o.created_at)}|${Number(o.total_amount).toFixed(2)}`)
  }

  const existingTxNos = new Set<string>()
  const seenTxFp = new Set<string>()
  const completedTxFp = new Set<string>()
  const txByOrderId = new Map<string, typeof existingTx>()
  const maxCshSeqByDate = new Map<string, number>()
  const maxAdjSeqByDate = new Map<string, number>()

  for (const t of existingTx) {
    if (t.transaction_no) {
      const txNo = String(t.transaction_no).trim()
      existingTxNos.add(txNo)
      const cshM = txNo.match(/^CSH-(\d{8})-(\d+)$/)
      if (cshM) {
        const dKey = `${cshM[1].slice(0, 4)}-${cshM[1].slice(4, 6)}-${cshM[1].slice(6, 8)}`
        maxCshSeqByDate.set(dKey, Math.max(maxCshSeqByDate.get(dKey) || 0, Number(cshM[2])))
      }
      const adjM = txNo.match(/^ADJ-(\d{8})-(\d+)$/)
      if (adjM) {
        const dKey = `${adjM[1].slice(0, 4)}-${adjM[1].slice(4, 6)}-${adjM[1].slice(6, 8)}`
        maxAdjSeqByDate.set(dKey, Math.max(maxAdjSeqByDate.get(dKey) || 0, Number(adjM[2])))
      }
    }
    if (t.reference_no) {
      const ref = String(t.reference_no).trim()
      seenTracking.add(ref)
      seenTracking.add(ref.replace(/^POS-/i, ''))
    }
    const fp = `${t.cash_account_id}|${epochSecKey(t.created_at)}|${t.flow_type}|${round2(Number(t.amount)).toFixed(2)}`
    seenTxFp.add(fp)
    if (t.status === 'completed') completedTxFp.add(fp)
    if (t.sales_order_id) {
      const arr = txByOrderId.get(t.sales_order_id) || []
      arr.push(t)
      txByOrderId.set(t.sales_order_id, arr)
    }
  }

  const seenShiftDates = new Set<string>()
  let prevShiftClose: { date: string; actualAmount: number } | null = null
  for (const r of existingRecons) {
    const dk = phtDateKey(r.shift_opened_at)
    seenShiftDates.add(dk)
    if (dk < allDates[0]) {
      prevShiftClose = { date: dk, actualAmount: round2(Number(r.actual_amount)) }
    }
  }

  const newReceipts = validReceipts.filter((r) => {
    const sec = epochSecKey(r.isoTimestamp)
    const amt = r.totalAmount.toFixed(2)
    return (
      !seenTracking.has(r.receiptNo) &&
      !seenTracking.has(`POS-${r.receiptNo}`) &&
      !seenOrderFp.has(`${sec}|${amt}`)
    )
  })

  // Edge Case: CSV-only morning receipt upgraded by full XLSX/staging split payment (e.g. Cash + GCash)
  const splitUpgrades: SplitUpgradeItem[] = []
  for (const r of validReceipts) {
    if (r.source === 'csv') continue
    const existing = orderByReceiptKey.get(r.receiptNo.replace(/^POS-/i, ''))
    if (!existing) continue
    if (existing.order_status === 'Cancelled' || existing.payment_status === 'Voided') continue
    if (r.totalAmount - Number(existing.total_amount) <= 0.01) continue
    const linked = (txByOrderId.get(existing.id) || []).filter((tx) => tx.status === 'completed')
    const missingSplits = r.paymentSplits.filter((sp) => {
      const dbMethod = paymentMethodToDb(sp.methodKey)
      return !linked.some(
        (tx) => tx.payment_method === dbMethod && Math.abs(round2(tx.amount) - round2(sp.amount)) <= 0.01
      )
    })
    if (missingSplits.length > 0) {
      splitUpgrades.push({
        receipt: r,
        existingOrderId: existing.id,
        existingOrderNo: existing.order_number || `POS-${r.receiptNo}`,
        existingTotal: round2(Number(existing.total_amount)),
        missingSplits,
      })
    }
  }

  // Edge Case: Receipt was imported earlier when active, then voided later in the afternoon
  const voidedAfterImport: VoidedAfterImportItem[] = []
  for (const vr of voidedReceipts) {
    const existing = orderByReceiptKey.get(vr.receiptNo.replace(/^POS-/i, ''))
    if (!existing) continue
    if (existing.order_status === 'Cancelled' || existing.payment_status === 'Voided') continue
    const completedTxRows = (txByOrderId.get(existing.id) || [])
      .filter((tx) => tx.status === 'completed' && tx.transaction_no)
      .map((tx) => ({
        id: tx.id,
        transaction_no: String(tx.transaction_no),
        cash_account_id: tx.cash_account_id,
        category_id: tx.category_id,
        flow_type: tx.flow_type,
        accounting_bucket: tx.accounting_bucket,
        amount: round2(Number(tx.amount)),
        payment_method: tx.payment_method,
        payee_or_payer: tx.payee_or_payer,
        branch_id: tx.branch_id,
      }))
    voidedAfterImport.push({
      receipt: vr,
      existingOrderId: existing.id,
      existingOrderNo: existing.order_number || `POS-${vr.receiptNo}`,
      existingTotal: round2(Number(existing.total_amount)),
      completedTxRows,
    })
  }

  // Edge Case: Morning drawer entry was imported earlier, then REVERSED in the afternoon
  const orphanReversals: OrphanReversalItem[] = []
  for (const pair of bundle.cancelledReversals) {
    if (!pair.firstIsoTimestamp || !pair.firstFlowType || !pair.reverseIsoTimestamp || !pair.reverseFlowType) continue
    const amtKey = round2(pair.amount).toFixed(2)
    const firstFp = `${drawerId}|${epochSecKey(pair.firstIsoTimestamp)}|${pair.firstFlowType}|${amtKey}`
    const reverseFp = `${drawerId}|${epochSecKey(pair.reverseIsoTimestamp)}|${pair.reverseFlowType}|${amtKey}`
    if (completedTxFp.has(firstFp) && !seenTxFp.has(reverseFp)) {
      orphanReversals.push({
        pair,
        reverseFlowType: pair.reverseFlowType,
        reverseIsoAt: pair.reverseIsoTimestamp,
      })
    }
  }

  const newDrawerOps = validOps.filter((op) => {
    const sec = epochSecKey(op.isoTimestamp)
    const amt = round2(Math.abs(op.amount)).toFixed(2)
    return !seenTxFp.has(`${drawerId}|${sec}|${op.flowType}|${amt}`)
  })

  const newSummaries = closedSummaries.filter((d) => !seenShiftDates.has(d.date))

  // Compute overnight carryover adjustments ONLY across adjacent store days (<= 2 calendar days, allowing Sunday closure).
  // If a full day is missing in between (e.g., importing Dec 18-21 before Dec 17), warn instead of creating a bogus ADJ-!
  const carryoversToPost: Array<{ date: string; isoAt: string; diff: number }> = []
  const missingGapWarnings: Array<{ prevDate: string; nextDate: string; gapDays: number; rawDiff: number }> = []
  let rollingPrevClose: { date: string; amount: number } | null = prevShiftClose
    ? { date: prevShiftClose.date, amount: prevShiftClose.actualAmount }
    : null

  for (const d of bundle.dailySummaries) {
    if (d.hasOpening && d.openingBalance !== null && rollingPrevClose !== null) {
      const diff = round2(d.openingBalance - rollingPrevClose.amount)
      const gapDays = Math.round(
        (Date.parse(`${d.date}T00:00:00+08:00`) - Date.parse(`${rollingPrevClose.date}T00:00:00+08:00`)) / 86400000
      )
      if (Math.abs(diff) > 0.01) {
        if (gapDays > 2) {
          missingGapWarnings.push({
            prevDate: rollingPrevClose.date,
            nextDate: d.date,
            gapDays,
            rawDiff: diff,
          })
        } else if (!maxAdjSeqByDate.has(d.date)) {
          const openMs = Date.parse(d.shiftOpenedAt || `${d.date}T08:00:00+08:00`)
          const adjIso = new Date(openMs - 1000 + 8 * 3600 * 1000).toISOString().slice(0, 19) + '+08:00'
          carryoversToPost.push({ date: d.date, isoAt: adjIso, diff })
        }
      }
    }
    if (d.hasClosing && d.actualClosingBalance !== null) {
      rollingPrevClose = { date: d.date, amount: d.actualClosingBalance }
    }
  }

  // Self-healing detector: if importing a previously missing day (e.g. Dec 17) after a later day (Dec 18),
  // spot any stale ADJ- row posted on the next day before this day existed!
  const staleNextDayAdjs: Array<{ id: string; transaction_no: string; date: string; amount: number; flow_type: string }> = []
  for (const t of existingTx) {
    const txNo = String(t.transaction_no || '').trim()
    if (!/^ADJ-\d{8}-\d+$/.test(txNo) || t.status !== 'completed') continue
    const adjDate = phtDateKey(t.created_at)
    const priorClosed = bundle.dailySummaries.find((s) => s.hasClosing && s.date < adjDate)
    if (!priorClosed) continue
    const gap = Math.round(
      (Date.parse(`${adjDate}T00:00:00+08:00`) - Date.parse(`${priorClosed.date}T00:00:00+08:00`)) / 86400000
    )
    if (gap <= 2) {
      staleNextDayAdjs.push({
        id: t.id,
        transaction_no: txNo,
        date: adjDate,
        amount: round2(Number(t.amount)),
        flow_type: t.flow_type,
      })
    }
  }

  let projectedDrawerDelta = 0
  let projectedGcashDelta = 0
  let projectedBankDelta = 0

  for (const op of newDrawerOps) {
    projectedDrawerDelta = round2(projectedDrawerDelta + (op.flowType === 'inflow' ? Math.abs(op.amount) : -Math.abs(op.amount)))
  }
  if (includeOrphanReversals) {
    for (const orv of orphanReversals) {
      projectedDrawerDelta = round2(
        projectedDrawerDelta + (orv.reverseFlowType === 'inflow' ? orv.pair.amount : -orv.pair.amount)
      )
    }
  }
  if (includeCarryovers) {
    for (const c of carryoversToPost) {
      projectedDrawerDelta = round2(projectedDrawerDelta + c.diff)
    }
  }
  for (const rec of newReceipts) {
    for (const sp of rec.paymentSplits) {
      if (sp.methodKey === 'cash') projectedDrawerDelta = round2(projectedDrawerDelta + sp.amount)
      else if (sp.methodKey === 'gcash') projectedGcashDelta = round2(projectedGcashDelta + sp.amount)
      else projectedBankDelta = round2(projectedBankDelta + sp.amount)
    }
  }
  if (includeSplitUpgrades) {
    for (const up of splitUpgrades) {
      for (const sp of up.missingSplits) {
        if (sp.methodKey === 'cash') projectedDrawerDelta = round2(projectedDrawerDelta + sp.amount)
        else if (sp.methodKey === 'gcash') projectedGcashDelta = round2(projectedGcashDelta + sp.amount)
        else projectedBankDelta = round2(projectedBankDelta + sp.amount)
      }
    }
  }

  return {
    targetDrawerId: drawerId,
    gcashAccountId: gcashId,
    bankAccountId: bankId,
    prevShiftClose,
    newReceipts,
    skippedReceiptsCount: validReceipts.length - newReceipts.length,
    newDrawerOps,
    skippedOpsCount: validOps.length - newDrawerOps.length,
    newSummaries,
    skippedShiftsCount: closedSummaries.length - newSummaries.length,
    existingTxNos,
    maxCshSeqByDate,
    maxAdjSeqByDate,
    carryoversToPost,
    missingGapWarnings,
    staleNextDayAdjs,
    orphanReversals,
    splitUpgrades,
    voidedAfterImport,
    projectedDrawerDelta,
    projectedGcashDelta,
    projectedBankDelta,
  }
}

export default function CsvImportModal({ isOpen, branchId, drawerAccountId, onClose, onSuccess }: Props) {
  const [sourceTab, setSourceTab] = useState<'files' | 'staging'>('files')
  const [branchOverride, setBranchOverride] = useState<'dagupan_main' | 'manila_branch' | null>(null)
  const [csvFileName, setCsvFileName] = useState('')
  const [xlsxFileName, setXlsxFileName] = useState('')
  const [csvParsed, setCsvParsed] = useState<ParsedCashCsvResult | null>(null)
  const [xlsxParsed, setXlsxParsed] = useState<ParsedXlsxResult | null>(null)
  const [bundle, setBundle] = useState<ReconciledImportBundle | null>(null)
  const [auditDiff, setAuditDiff] = useState<DuplicateAuditResult | null>(null)
  const [progress, setProgress] = useState<ProgressState | null>(null)
  const [elapsedSec, setElapsedSec] = useState(0)
  const [tipIdx, setTipIdx] = useState(0)
  const [importing, setImporting] = useState(false)
  const [checkingDupes, setCheckingDupes] = useState(false)
  const [loadingStaging, setLoadingStaging] = useState(false)

  // Smart reconciliation toggles
  const [includeCarryovers, setIncludeCarryovers] = useState(true)
  const [includeOrphanReversals, setIncludeOrphanReversals] = useState(true)
  const [includeSplitUpgrades, setIncludeSplitUpgrades] = useState(true)
  const [applyLateVoids, setApplyLateVoids] = useState(false)

  // Cloud Staging state
  const [stagingRuns, setStagingRuns] = useState<StagingRunRow[]>([])
  const [stagingCounts, setStagingCounts] = useState<{ cash: number; sales: number } | null>(null)
  const [stagingDays, setStagingDays] = useState<7 | 14 | 30>(7)

  const isBusy = progress !== null || checkingDupes || importing || loadingStaging

  // Smooth elapsed stopwatch + rotating tips while busy (state updated inside interval callbacks only)
  useEffect(() => {
    if (!isBusy) return
    const startedAt = Date.now()
    const tick = window.setInterval(() => {
      setElapsedSec((Date.now() - startedAt) / 1000)
    }, 100)
    const tipTimer = window.setInterval(() => {
      setTipIdx((prev) => (prev + 1) % HELPFUL_TIPS.length)
    }, 3200)
    return () => {
      window.clearInterval(tick)
      window.clearInterval(tipTimer)
    }
  }, [isBusy])

  const defaultBranch: 'dagupan_main' | 'manila_branch' = branchId.toLowerCase().includes('manila')
    ? 'manila_branch'
    : 'dagupan_main'
  const cleanBranch = branchOverride || defaultBranch
  const branchLabel = cleanBranch === 'manila_branch' ? 'JAPA Manila' : 'JAPA Dagupan (Main Branch)'

  const detectedBranch = useMemo(() => {
    if (sourceTab !== 'files' || (!csvParsed && !xlsxParsed)) return null
    return detectImportBranch({
      xlsxStoreName: xlsxParsed?.storeName,
      csvDateLabel: csvParsed?.dateRangeLabel,
      staffLabels: csvParsed?.dailySummaries.map((d) => d.staffLabel) || [],
    })
  }, [sourceTab, csvParsed, xlsxParsed])

  const branchMismatch = detectedBranch !== null && detectedBranch !== cleanBranch

  const coverageNotice = useMemo(() => {
    if (sourceTab !== 'files' || !csvParsed || !xlsxParsed) return null
    const csvDates = Array.from(
      new Set([...csvParsed.drawerEntries.map((d) => d.date), ...csvParsed.posReceipts.map((r) => r.date)])
    ).sort()
    const xlsxDates = Array.from(new Set(xlsxParsed.receipts.map((r) => r.date))).sort()
    if (csvDates.length === 0 || xlsxDates.length === 0) return null
    const missingInXlsx = csvDates.filter((d) => !xlsxDates.includes(d))
    const missingInCsv = xlsxDates.filter((d) => !csvDates.includes(d))
    if (missingInXlsx.length === 0 && missingInCsv.length === 0) return null
    return {
      csvRange: csvDates.length === 1 ? csvDates[0] : `${csvDates[0]} ~ ${csvDates[csvDates.length - 1]}`,
      xlsxRange: xlsxDates.length === 1 ? xlsxDates[0] : `${xlsxDates[0]} ~ ${xlsxDates[xlsxDates.length - 1]}`,
      missingInXlsx,
      missingInCsv,
    }
  }, [sourceTab, csvParsed, xlsxParsed])

  if (!isOpen) return null

  const startWork = (nextProgress: ProgressState) => {
    setElapsedSec(0)
    setProgress(nextProgress)
  }

  const runBundleAudit = async (
    nextBundle: ReconciledImportBundle,
    targetBranch: 'dagupan_main' | 'manila_branch',
    opts?: { carryovers?: boolean; orphans?: boolean; splits?: boolean }
  ) => {
    const withCarryovers = opts?.carryovers ?? includeCarryovers
    const withOrphans = opts?.orphans ?? includeOrphanReversals
    const withSplits = opts?.splits ?? includeSplitUpgrades
    const targetLabel = targetBranch === 'manila_branch' ? 'JAPA Manila' : 'JAPA Dagupan (Main Branch)'
    setBundle(nextBundle)
    setAuditDiff(null)
    setCheckingDupes(true)
    setProgress({
      phase: 'audit',
      title: 'Scanning live ERP ledger for duplicates & partial shifts…',
      detail: `Checking ${nextBundle.dailySummaries.length} day(s) of orders, cash entries, reversals & Z-Reads in ${targetLabel}`,
      percent: 72,
      stepIndex: 2,
      steps: ['Read files', 'Reconcile math', 'Audit live ERP'],
    })
    try {
      const supabase = createClient()
      const diff = await computeLiveImportDiff(
        supabase,
        nextBundle,
        targetBranch,
        targetLabel,
        targetBranch === defaultBranch ? drawerAccountId : undefined,
        withCarryovers,
        withOrphans,
        withSplits
      )
      setAuditDiff(diff)
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Could not scan existing ERP records')
    } finally {
      setCheckingDupes(false)
      setProgress(null)
    }
  }

  const rebuildFromFiles = async (
    nextCsv: ParsedCashCsvResult | null,
    nextXlsx: ParsedXlsxResult | null,
    targetBranch: 'dagupan_main' | 'manila_branch' = cleanBranch
  ) => {
    if (!nextCsv && !nextXlsx) {
      setBundle(null)
      setAuditDiff(null)
      setProgress(null)
      return
    }
    setProgress({
      phase: 'parse',
      title: 'Reconciling cash drawer & payment splits…',
      detail: 'Matching Opening/Closing counts, cancelling same-day REVERSE pairs & cross-checking receipts',
      percent: 45,
      stepIndex: 1,
      steps: ['Read files', 'Reconcile math', 'Audit live ERP'],
    })
    const nextBundle = buildReconciledImportBundle({
      drawerEntries: nextCsv?.drawerEntries || [],
      csvReceipts: nextCsv?.posReceipts || [],
      xlsxReceipts: nextXlsx?.receipts || [],
      cancelledReversals: nextCsv?.cancelledReversals || [],
      dateRangeLabel: nextCsv?.dateRangeLabel || nextXlsx?.dateRangeLabel,
    })
    await runBundleAudit(nextBundle, targetBranch)
  }

  const handleCsvFile = async (file: File) => {
    startWork({
      phase: 'parse',
      title: `Reading ${file.name}…`,
      detail: 'Parsing Cash In/Out drawer logs and POS cash receipts',
      percent: 20,
      stepIndex: 0,
      steps: ['Read files', 'Reconcile math', 'Audit live ERP'],
    })
    try {
      const text = await file.text()
      const res = parsePosCashCsv(text)
      if (res.drawerEntries.length === 0 && res.posReceipts.length === 0) {
        setProgress(null)
        toast.error('No valid Date/Time, Amount, or Receipt rows found in that CSV.')
        return
      }
      setCsvFileName(file.name)
      setCsvParsed(res)
      await rebuildFromFiles(res, xlsxParsed)
    } catch (err: unknown) {
      setProgress(null)
      toast.error(err instanceof Error ? err.message : 'Failed to parse Cash Records CSV')
    }
  }

  const handleXlsxFile = async (file: File) => {
    startWork({
      phase: 'parse',
      title: `Unpacking ${file.name}…`,
      detail: 'Extracting Transaction Details Excel sheets, itemized SKUs & Cash/GCash/BDO split payments',
      percent: 22,
      stepIndex: 0,
      steps: ['Read files', 'Reconcile math', 'Audit live ERP'],
    })
    try {
      const buf = await file.arrayBuffer()
      const res = await parseQashierTransactionsXlsx(buf)
      if (res.receipts.length === 0) {
        setProgress(null)
        toast.error('No valid receipt rows found in that Transaction Details (.xlsx) file.')
        return
      }
      setXlsxFileName(file.name)
      setXlsxParsed(res)
      await rebuildFromFiles(csvParsed, res)
    } catch (err: unknown) {
      setProgress(null)
      toast.error(err instanceof Error ? err.message : 'Failed to parse Transaction Details .xlsx')
    }
  }

  const loadCloudStaging = async (daysWindow: 7 | 14 | 30 = stagingDays) => {
    setLoadingStaging(true)
    setBundle(null)
    setAuditDiff(null)
    startWork({
      phase: 'staging',
      title: `Fetching last ${daysWindow} days from Qashier Cloud Staging…`,
      detail: `Loading qashier_cash_logs and qashier_sales for ${branchLabel}`,
      percent: 32,
      stepIndex: 0,
      steps: ['Fetch staging', 'Reconcile math', 'Audit live ERP'],
    })
    try {
      const supabase = createClient()
      const cutoffIso = new Date(Date.now() - daysWindow * 86400 * 1000).toISOString()

      const [runsRes, cashRows, salesRows] = await Promise.all([
        supabase
          .from('qashier_sync_runs')
          .select('id, dataset_type, records_received, records_upserted, status, created_at')
          .eq('branch_id', cleanBranch)
          .order('created_at', { ascending: false })
          .limit(5),
        fetchAllRows<QashierStagingCashRow>((from, to) =>
          supabase
            .from('qashier_cash_logs')
            .select('qashier_record_id, branch_id, action_type, summary_label, amount, notes, staff_name, still_valid, occurred_at')
            .eq('branch_id', cleanBranch)
            .gte('occurred_at', cutoffIso)
            .order('occurred_at', { ascending: true })
            .range(from, to)
        ),
        fetchAllRows<QashierStagingSaleRow>((from, to) =>
          supabase
            .from('qashier_sales')
            .select(
              'receipt_no, branch_id, gross_amount, discount_amount, net_amount, payment_method, payment_splits, status, customer_name, cashier_name, items, still_valid, transacted_at, raw_payload'
            )
            .eq('branch_id', cleanBranch)
            .gte('transacted_at', cutoffIso)
            .order('transacted_at', { ascending: true })
            .range(from, to)
        ),
      ])

      if (runsRes.error) throw new Error(runsRes.error.message)
      setStagingRuns((runsRes.data || []) as StagingRunRow[])
      setStagingCounts({ cash: cashRows.length, sales: salesRows.length })

      if (cashRows.length === 0 && salesRows.length === 0) {
        setProgress(null)
        toast.info(`No staged Qashier rows found for ${branchLabel} in the last ${daysWindow} days.`)
        return
      }

      setProgress({
        phase: 'staging',
        title: `Reconciling ${cashRows.length} cash logs & ${salesRows.length} receipts…`,
        detail: 'Calculating daily Z-Reads and checking duplicates against the live ledger',
        percent: 58,
        stepIndex: 1,
        steps: ['Fetch staging', 'Reconcile math', 'Audit live ERP'],
      })
      const nextBundle = buildReconciliationFromStaging(cashRows, salesRows)
      await runBundleAudit(nextBundle, cleanBranch)
    } catch (err: unknown) {
      setProgress(null)
      toast.error(err instanceof Error ? err.message : 'Could not load Qashier Cloud Staging tables')
    } finally {
      setLoadingStaging(false)
    }
  }

  const handleToggleOption = async (
    key: 'carryovers' | 'orphans' | 'splits',
    checked: boolean
  ) => {
    if (key === 'carryovers') setIncludeCarryovers(checked)
    if (key === 'orphans') setIncludeOrphanReversals(checked)
    if (key === 'splits') setIncludeSplitUpgrades(checked)
    if (bundle) {
      await runBundleAudit(bundle, cleanBranch, {
        carryovers: key === 'carryovers' ? checked : includeCarryovers,
        orphans: key === 'orphans' ? checked : includeOrphanReversals,
        splits: key === 'splits' ? checked : includeSplitUpgrades,
      })
    }
  }

  const handleSwitchBranch = async (target: 'dagupan_main' | 'manila_branch') => {
    setBranchOverride(target)
    if (bundle) {
      await runBundleAudit(bundle, target)
    }
  }

  const handleImport = async () => {
    if (!bundle || branchMismatch) return
    const importSteps = ['Verify dupes', 'Match buyers', 'Save orders', 'Post ledger', 'Close Z-Reads', 'Update CRM']
    setImporting(true)
    startWork({
      phase: 'import',
      title: 'Step 1/6 — Re-verifying duplicates before writing…',
      detail: 'Ensuring no concurrent POS sales or duplicate uploads slipped in',
      percent: 10,
      stepIndex: 0,
      steps: importSteps,
    })

    try {
      const supabase = createClient()
      const importTag = sourceTab === 'staging' ? 'QASHIER-STAGING' : `POS-IMPORT-${Date.now().toString().slice(-6)}`

      const diff = await computeLiveImportDiff(
        supabase,
        bundle,
        cleanBranch,
        branchLabel,
        cleanBranch === defaultBranch ? drawerAccountId : undefined,
        includeCarryovers,
        includeOrphanReversals,
        includeSplitUpgrades
      )
      setAuditDiff(diff)

      const activeCarryovers = includeCarryovers ? diff.carryoversToPost : []
      const activeOrphans = includeOrphanReversals ? diff.orphanReversals : []
      const activeUpgrades = includeSplitUpgrades ? diff.splitUpgrades : []
      const activeVoids = applyLateVoids ? diff.voidedAfterImport : []

      if (
        diff.newReceipts.length === 0 &&
        diff.newDrawerOps.length === 0 &&
        diff.newSummaries.length === 0 &&
        activeCarryovers.length === 0 &&
        activeOrphans.length === 0 &&
        activeUpgrades.length === 0 &&
        activeVoids.length === 0
      ) {
        toast.info('All records are already in the ERP. Nothing new to import.')
        return
      }

      // Step 2: Load categories & targeted customers only (huge speed win!)
      setProgress({
        phase: 'import',
        title: `Step 2/6 — Matching ${diff.newReceipts.length} buyers (fast targeted lookup)…`,
        detail: 'Loading payment categories & checking only customer names/phones in this batch',
        percent: 24,
        stepIndex: 1,
        steps: importSteps,
      })

      const [{ data: cats, error: catErr }, existingCustomers] = await Promise.all([
        supabase.from('cash_categories').select('id, category_name, flow_type, accounting_bucket'),
        fetchTargetedCustomers(supabase, diff.newReceipts),
      ])
      if (catErr) throw new Error(catErr.message)

      const catMap = new Map((cats || []).map((c) => [c.category_name, c]))
      const posCat = catMap.get('POS Retail Sales')
      if (!posCat) throw new Error('Category "POS Retail Sales" not found in cash_categories.')

      const custByPhone = new Map<string, { id: string; loyalty_tier: string | null }>()
      const custByName = new Map<string, { id: string; loyalty_tier: string | null }>()
      const custTierById = new Map<string, string | null>()
      for (const c of existingCustomers) {
        const np = normalizePhoneNumber(c.contact_number)
        if (np && !custByPhone.has(np)) custByPhone.set(np, c)
        const nn = String(c.name || '').trim().toUpperCase()
        if (nn && (!custByName.has(nn) || c.branch_id === cleanBranch)) custByName.set(nn, c)
        custTierById.set(c.id, c.loyalty_tier)
      }

      const customerIdForReceipt = new Map<string, string | null>()
      const touchedCustIds = new Set<string>()
      const toCreateMap = new Map<string, { name: string; phone: string | null; lastOrder: string }>()

      for (const rec of diff.newReceipts) {
        const rawName = (rec.customerName || '').trim()
        const upperName = rawName.toUpperCase()
        const normPhone = normalizePhoneNumber(rec.customerPhone)
        if (GENERIC_CUSTOMER_NAMES.has(upperName)) {
          customerIdForReceipt.set(rec.receiptNo, null)
          continue
        }
        const match = (normPhone && custByPhone.get(normPhone)) || custByName.get(upperName) || null
        if (match) {
          customerIdForReceipt.set(rec.receiptNo, match.id)
          touchedCustIds.add(match.id)
        } else {
          const dedupKey = normPhone || upperName
          if (!toCreateMap.has(dedupKey)) {
            toCreateMap.set(dedupKey, { name: rawName, phone: normPhone || rec.customerPhone || null, lastOrder: rec.isoTimestamp })
          }
        }
      }

      // Batch-insert new customers instead of 1-by-1 sequential POSTs!
      let createdCustomers = 0
      const newCustList = Array.from(toCreateMap.values())
      for (let i = 0; i < newCustList.length; i += 40) {
        const slice = newCustList.slice(i, i + 40)
        const { data: insertedCusts, error: custInsErr } = await supabase
          .from('customers')
          .insert(
            slice.map((c) => ({
              name: c.name,
              contact_number: c.phone,
              customer_type: 'Individual',
              loyalty_tier: 'New Customer',
              total_orders: 0,
              total_spent: 0,
              last_order_date: c.lastOrder,
              allow_credit_terms: false,
              branch_id: cleanBranch,
              loyalty_points: 0,
              source: 'Walk In',
              sms_opt_in: true,
              email_opt_in: true,
            }))
          )
          .select('id, name, contact_number, loyalty_tier')
        if (!custInsErr && insertedCusts) {
          createdCustomers += insertedCusts.length
          for (const ic of insertedCusts) {
            const np = normalizePhoneNumber(ic.contact_number)
            if (np) custByPhone.set(np, ic)
            custByName.set(String(ic.name || '').trim().toUpperCase(), ic)
            custTierById.set(ic.id, ic.loyalty_tier)
          }
        }
      }

      for (const rec of diff.newReceipts) {
        if (customerIdForReceipt.has(rec.receiptNo)) continue
        const rawName = (rec.customerName || '').trim()
        const upperName = rawName.toUpperCase()
        const normPhone = normalizePhoneNumber(rec.customerPhone)
        const match = (normPhone && custByPhone.get(normPhone)) || custByName.get(upperName) || null
        customerIdForReceipt.set(rec.receiptNo, match?.id || null)
        if (match?.id) touchedCustIds.add(match.id)
      }

      // Step 3: Insert sales_orders + sales_order_items
      let insertedOrders = 0
      let insertedItems = 0
      const posTxPayload: Array<Record<string, unknown>> = []
      const orderBatches = Math.max(1, Math.ceil(diff.newReceipts.length / 40))

      for (let i = 0; i < diff.newReceipts.length; i += 40) {
        const batchNum = Math.floor(i / 40) + 1
        setProgress({
          phase: 'import',
          title: `Step 3/6 — Saving sales orders (batch ${batchNum}/${orderBatches})…`,
          detail: `Writing ${Math.min(i + 40, diff.newReceipts.length)} of ${diff.newReceipts.length} receipts & itemized SKUs`,
          percent: 34 + Math.round((batchNum / orderBatches) * 24),
          stepIndex: 2,
          steps: importSteps,
        })

        const chunk = diff.newReceipts.slice(i, i + 40)
        const orderPayload = chunk.map((r) => {
          const hasRealReceipt = /^\d{10,}$/.test(r.receiptNo)
          const itemSummary = Array.from(new Set(r.items.map((it) => it.itemName)))
            .slice(0, 3)
            .join(', ')
          const staffShort = r.staffName.replace(/^JAPA\s+/i, '')
          // Match Dec 1-16 POS ledger convention: Qashier records collected tender today (balance_due = 0), so status stays Paid/Confirmed
          return {
            order_number: hasRealReceipt ? `POS-${r.receiptNo}` : `POS-${r.receiptNo.replace(/^POS-/i, '')}`,
            tracking_number: r.receiptNo,
            total_amount: round2(r.totalAmount),
            subtotal_before_discount: round2(r.subtotalBeforeDiscount || r.totalAmount),
            discount_amount: round2(r.discountAmount || 0),
            payment_status: 'Paid',
            order_status: 'Confirmed',
            branch: branchLabel,
            order_type: 'sale',
            fulfillment_type: 'walk_in',
            fulfillment_status: 'handed_over',
            payment_terms: 'full_payment',
            amount_paid: round2(r.totalAmount),
            balance_due: 0,
            customer_id: customerIdForReceipt.get(r.receiptNo) || null,
            recipient_name: r.customerName || 'Walk-in Customer',
            recipient_phone: r.customerPhone || null,
            shipping_fee: 0,
            customer_notes: `[${importTag} ${staffShort}] ${itemSummary}${r.notes ? ` | ${r.notes}` : ''}`,
            estimated_cost: 0,
            created_at: r.isoTimestamp,
          }
        })

        const { data: createdOrders, error: ordErr } = await supabase
          .from('sales_orders')
          .insert(orderPayload)
          .select('id, order_number')
        if (ordErr) throw new Error(ordErr.message)
        insertedOrders += (createdOrders || []).length

        const orderIdByNo = new Map((createdOrders || []).map((o) => [o.order_number, o.id]))
        const lineItemsBatch: Array<Record<string, unknown>> = []

        chunk.forEach((r, idx) => {
          const ordNo = orderPayload[idx].order_number
          const orderId = orderIdByNo.get(ordNo) || null
          if (orderId && r.items.length > 0) {
            for (const it of r.items) {
              lineItemsBatch.push({
                sales_order_id: orderId,
                product_id: null,
                sku: it.sku || null,
                item_name: it.itemName,
                quantity: it.quantity,
                unit_price: round2(it.unitPrice),
                discount_amount: round2(it.discountAmount),
                subtotal: round2(it.subtotal),
                created_at: r.isoTimestamp,
              })
            }
          }

          const itemSummary = Array.from(new Set(r.items.map((it) => it.itemName)))
            .slice(0, 3)
            .join(', ')
          const splits = r.paymentSplits.length > 0 ? r.paymentSplits : [{ methodKey: 'cash' as const, label: 'Cash', amount: r.totalAmount }]
          splits.forEach((sp, spIdx) => {
            const txNo = splits.length > 1 ? `${ordNo}-${spIdx + 1}` : ordNo
            if (diff.existingTxNos.has(txNo)) return
            const targetAccountId =
              sp.methodKey === 'cash'
                ? diff.targetDrawerId
                : sp.methodKey === 'gcash'
                  ? diff.gcashAccountId || diff.targetDrawerId
                  : diff.bankAccountId || diff.targetDrawerId
            posTxPayload.push({
              transaction_no: txNo,
              branch_id: cleanBranch,
              cash_account_id: targetAccountId,
              category_id: posCat.id,
              flow_type: 'inflow',
              accounting_bucket: 'operating_inflow',
              sales_order_id: orderId,
              dispatch_vehicle: null,
              staff_name: r.staffName,
              amount: round2(sp.amount),
              payment_method: paymentMethodToDb(sp.methodKey),
              reference_no: ordNo,
              source_module: 'pos',
              status: 'completed',
              payee_or_payer: r.customerName || 'Walk-in Customer',
              notes: `[${importTag}] ${itemSummary || 'POS Sale'} (${sp.label})`,
              is_safe_drop: false,
              created_at: r.isoTimestamp,
            })
          })
        })

        if (lineItemsBatch.length > 0) {
          for (let j = 0; j < lineItemsBatch.length; j += 120) {
            const { error: itemErr } = await supabase.from('sales_order_items').insert(lineItemsBatch.slice(j, j + 120))
            if (itemErr) throw new Error(itemErr.message)
          }
          insertedItems += lineItemsBatch.length
        }
      }

      // Split-payment upgrades for previously CSV-only receipts
      let upgradedOrders = 0
      for (const up of activeUpgrades) {
        const { error: upErr } = await supabase
          .from('sales_orders')
          .update({
            total_amount: round2(up.receipt.totalAmount),
            amount_paid: round2(up.receipt.totalAmount),
            subtotal_before_discount: round2(up.receipt.subtotalBeforeDiscount || up.receipt.totalAmount),
            discount_amount: round2(up.receipt.discountAmount || 0),
          })
          .eq('id', up.existingOrderId)
        if (!upErr) upgradedOrders++

        up.missingSplits.forEach((sp, idx) => {
          const txNo = `${up.existingOrderNo}-S${idx + 1}`
          if (diff.existingTxNos.has(txNo)) return
          const targetAccountId =
            sp.methodKey === 'cash'
              ? diff.targetDrawerId
              : sp.methodKey === 'gcash'
                ? diff.gcashAccountId || diff.targetDrawerId
                : diff.bankAccountId || diff.targetDrawerId
          posTxPayload.push({
            transaction_no: txNo,
            branch_id: cleanBranch,
            cash_account_id: targetAccountId,
            category_id: posCat.id,
            flow_type: 'inflow',
            accounting_bucket: 'operating_inflow',
            sales_order_id: up.existingOrderId,
            dispatch_vehicle: null,
            staff_name: up.receipt.staffName,
            amount: round2(sp.amount),
            payment_method: paymentMethodToDb(sp.methodKey),
            reference_no: up.existingOrderNo,
            source_module: 'pos',
            status: 'completed',
            payee_or_payer: up.receipt.customerName || 'Walk-in Customer',
            notes: `[${importTag}] Split-payment backfill (${sp.label})`,
            is_safe_drop: false,
            created_at: up.receipt.isoTimestamp,
          })
        })
      }

      // Step 4: Drawer ops + orphan reversals + carryovers + late void reversals
      setProgress({
        phase: 'import',
        title: 'Step 4/6 — Posting drawer ops, split legs & adjustments…',
        detail: `Appending ${diff.newDrawerOps.length} drawer entries, ${activeOrphans.length} orphan reversal(s), ${activeCarryovers.length} ADJ carryover(s)`,
        percent: 66,
        stepIndex: 3,
        steps: importSteps,
      })

      const opsTxPayload: Array<Record<string, unknown>> = []
      const cshSeq = new Map(diff.maxCshSeqByDate)
      for (const entry of diff.newDrawerOps) {
        const absAmt = round2(Math.abs(entry.amount))
        const nextSeq = (cshSeq.get(entry.date) || 0) + 1
        cshSeq.set(entry.date, nextSeq)
        const txNo = `CSH-${entry.date.replace(/-/g, '')}-${String(nextSeq).padStart(4, '0')}`
        const cat =
          catMap.get(entry.categoryName) ||
          catMap.get(entry.flowType === 'inflow' ? 'Miscellaneous Inflow' : 'Other Store Expenses')
        if (!cat) continue
        opsTxPayload.push({
          transaction_no: txNo,
          branch_id: cleanBranch,
          cash_account_id: diff.targetDrawerId,
          category_id: cat.id,
          flow_type: entry.flowType,
          accounting_bucket: entry.accountingBucket,
          sales_order_id: null,
          dispatch_vehicle: entry.dispatchVehicle || null,
          staff_name: entry.extractedStaff || entry.staff || 'Cashier',
          amount: absAmt,
          payment_method: 'cash',
          reference_no: txNo,
          source_module: entry.sourceModule,
          status: 'completed',
          payee_or_payer: entry.ownerPersonLabel || entry.extractedStaff || entry.notes || entry.categoryName,
          notes: `[${importTag}] ${entry.notes || entry.categoryName}`,
          is_safe_drop: false,
          created_at: entry.isoTimestamp,
        })
      }

      // Compensating legs for morning entries reversed in the afternoon (timestamped at reverseIsoAt for idempotency!)
      for (const orv of activeOrphans) {
        const nextSeq = (cshSeq.get(orv.pair.date) || 0) + 1
        cshSeq.set(orv.pair.date, nextSeq)
        const txNo = `CSH-${orv.pair.date.replace(/-/g, '')}-${String(nextSeq).padStart(4, '0')}`
        const cat =
          catMap.get(orv.reverseFlowType === 'inflow' ? 'Cash Count Overage' : 'Cash Count Shortage / Reversal') ||
          catMap.get(orv.reverseFlowType === 'inflow' ? 'Miscellaneous Inflow' : 'Other Store Expenses')
        if (!cat) continue
        opsTxPayload.push({
          transaction_no: txNo,
          branch_id: cleanBranch,
          cash_account_id: diff.targetDrawerId,
          category_id: cat.id,
          flow_type: orv.reverseFlowType,
          accounting_bucket: 'treasury_transfer',
          sales_order_id: null,
          dispatch_vehicle: null,
          staff_name: orv.pair.staff || 'Cashier',
          amount: round2(orv.pair.amount),
          payment_method: 'cash',
          reference_no: txNo,
          source_module: 'manual',
          status: 'completed',
          payee_or_payer: `Reversal: ${orv.pair.reverseNotes || orv.pair.firstNotes}`,
          notes: `[${importTag}] Compensating afternoon reversal for prior "${orv.pair.firstNotes}"`,
          is_safe_drop: false,
          created_at: orv.reverseIsoAt,
        })
      }

      const adjSeq = new Map(diff.maxAdjSeqByDate)
      for (const co of activeCarryovers) {
        const isIn = co.diff >= 0
        const cat =
          catMap.get(isIn ? 'Cash Count Overage' : 'Cash Count Shortage / Reversal') ||
          catMap.get(isIn ? 'Miscellaneous Inflow' : 'Other Store Expenses')
        if (!cat) continue
        const nextSeq = (adjSeq.get(co.date) || 0) + 1
        adjSeq.set(co.date, nextSeq)
        const txNo = `ADJ-${co.date.replace(/-/g, '')}-${String(nextSeq).padStart(2, '0')}`
        opsTxPayload.push({
          transaction_no: txNo,
          branch_id: cleanBranch,
          cash_account_id: diff.targetDrawerId,
          category_id: cat.id,
          flow_type: isIn ? 'inflow' : 'outflow',
          accounting_bucket: 'treasury_transfer',
          sales_order_id: null,
          dispatch_vehicle: null,
          staff_name: 'ERP Auto-Reconcile',
          amount: round2(Math.abs(co.diff)),
          payment_method: 'cash',
          reference_no: txNo,
          source_module: 'manual',
          status: 'completed',
          payee_or_payer: `Overnight carryover sync (${co.date})`,
          notes: `[${importTag}] Reconciles previous close to ${co.date} opening balance`,
          is_safe_drop: false,
          created_at: co.isoAt,
        })
      }

      const allCashTx = [...posTxPayload, ...opsTxPayload]
      for (let i = 0; i < allCashTx.length; i += 80) {
        const { error: txErr } = await supabase.from('cash_transactions').insert(allCashTx.slice(i, i + 80))
        if (txErr) throw new Error(txErr.message)
      }

      // Optional late-void audit reversal (strictly opt-in via checkbox)
      let reversedVoidedCount = 0
      for (const v of activeVoids) {
        await supabase
          .from('sales_orders')
          .update({
            payment_status: 'Voided',
            order_status: 'Cancelled',
            customer_notes: `[${importTag}] Voided on QashierHQ after prior import`,
          })
          .eq('id', v.existingOrderId)

        for (const orig of v.completedTxRows) {
          await supabase
            .from('cash_transactions')
            .update({
              status: 'reversed',
              reversal_reason: `[${importTag}] Receipt voided in QashierHQ export`,
              approved_at: new Date().toISOString(),
            })
            .eq('id', orig.id)
          const compFlow = orig.flow_type === 'inflow' ? 'outflow' : 'inflow'
          const revNo = `REV-${orig.transaction_no}`
          if (!diff.existingTxNos.has(revNo)) {
            await supabase.from('cash_transactions').insert({
              transaction_no: revNo,
              branch_id: orig.branch_id,
              cash_account_id: orig.cash_account_id,
              category_id: orig.category_id,
              flow_type: compFlow,
              accounting_bucket: orig.accounting_bucket,
              sales_order_id: v.existingOrderId,
              dispatch_vehicle: null,
              staff_name: 'ERP Audit Reversal',
              amount: orig.amount,
              payment_method: orig.payment_method,
              reference_no: orig.transaction_no,
              source_module: 'manual',
              status: 'completed',
              reversal_of: orig.id,
              reversal_reason: 'Voided on QashierHQ after prior import',
              payee_or_payer: `Reversal: ${orig.payee_or_payer || v.existingOrderNo}`,
              notes: `[${importTag}] Void reversal for ${orig.transaction_no}`,
              is_safe_drop: false,
            })
          }
        }
        reversedVoidedCount++
      }

      // Step 5: Insert cash_reconciliations ONLY for closed shifts (omitting GENERATED column `variance`!)
      setProgress({
        phase: 'import',
        title: `Step 5/6 — Saving ${diff.newSummaries.length} closed Z-Read shift(s)…`,
        detail: 'Open shifts without an ENDING BALANCE stay open for your evening upload',
        percent: 84,
        stepIndex: 4,
        steps: importSteps,
      })

      if (diff.newSummaries.length > 0) {
        const recPayload = diff.newSummaries.map((d) => {
          const openBal = round2(d.openingBalance || 0)
          const totalInflows = round2(d.cashSales + d.opsIn)
          const totalOutflows = round2(d.opsOut)
          const expectedAmt = round2(d.expectedClosingBalance ?? openBal + totalInflows - totalOutflows)
          const actualAmt = round2(d.actualClosingBalance ?? expectedAmt)
          const varianceVal = round2(actualAmt - expectedAmt)
          return {
            branch_id: cleanBranch,
            cash_account_id: diff.targetDrawerId,
            shift_opened_at: d.shiftOpenedAt || `${d.date}T08:30:00+08:00`,
            shift_closed_at: d.shiftClosedAt || `${d.date}T19:00:00+08:00`,
            opening_balance: openBal,
            total_inflows: totalInflows,
            total_outflows: totalOutflows,
            expected_amount: expectedAmt,
            actual_amount: actualAmt,
            variance_reason: `[${importTag}] ${Math.abs(varianceVal) > 0.01 ? 'Discrepancy flagged — review logs' : 'Exact Z-Read match'}`,
            status: Math.abs(varianceVal) > 0.01 ? 'discrepancy_flagged' : 'approved',
          }
        })
        const { error: recErr } = await supabase.from('cash_reconciliations').insert(recPayload)
        if (recErr) throw new Error(recErr.message)
      }

      // Step 6: Update CRM loyalty rollups for touched buyers
      const custIdsArr = Array.from(touchedCustIds)
      if (custIdsArr.length > 0) {
        setProgress({
          phase: 'import',
          title: `Step 6/6 — Updating loyalty tiers for ${custIdsArr.length} customer(s)…`,
          detail: 'Recomputing total orders, spend & last visit date',
          percent: 94,
          stepIndex: 5,
          steps: importSteps,
        })
        try {
          const custOrders = await fetchAllRows<{ customer_id: string; total_amount: number; created_at: string }>(
            (from, to) =>
              supabase
                .from('sales_orders')
                .select('customer_id, total_amount, created_at')
                .in('customer_id', custIdsArr)
                .order('created_at', { ascending: true })
                .range(from, to)
          )
          const aggMap = new Map<string, { count: number; spent: number; latestAt: string }>()
          for (const o of custOrders) {
            const cur = aggMap.get(o.customer_id) || { count: 0, spent: 0, latestAt: '' }
            cur.count += 1
            cur.spent = round2(cur.spent + Number(o.total_amount || 0))
            if (!cur.latestAt || Date.parse(o.created_at) > Date.parse(cur.latestAt)) cur.latestAt = o.created_at
            aggMap.set(o.customer_id, cur)
          }
          await Promise.all(
            custIdsArr.map((cid) => {
              const agg = aggMap.get(cid)
              if (!agg) return Promise.resolve()
              return supabase
                .from('customers')
                .update({
                  total_orders: agg.count,
                  total_spent: agg.spent,
                  last_order_date: agg.latestAt,
                  loyalty_tier: computeCustomerLoyaltyTier(agg.spent, agg.count, custTierById.get(cid)),
                })
                .eq('id', cid)
            })
          )
        } catch {
          // Non-fatal: orders & ledger are already committed cleanly
        }
      }

      const extras: string[] = []
      if (createdCustomers > 0) extras.push(`${createdCustomers} new customers`)
      if (activeOrphans.length > 0) extras.push(`${activeOrphans.length} afternoon reversals synced`)
      if (upgradedOrders > 0) extras.push(`${upgradedOrders} split-payment upgrades`)
      if (reversedVoidedCount > 0) extras.push(`${reversedVoidedCount} voided orders reversed`)
      const totalSkipped = diff.skippedReceiptsCount + diff.skippedOpsCount + diff.skippedShiftsCount
      if (totalSkipped > 0) extras.push(`${totalSkipped} duplicates skipped`)

      toast.success(
        `Synced ${insertedOrders} orders (${insertedItems} items), ${opsTxPayload.length} drawer entries & ${diff.newSummaries.length} Z-Reads into ${branchLabel}` +
          (extras.length > 0 ? ` • ${extras.join(' • ')}` : '')
      )
      onSuccess()
      onClose()
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Import failed')
    } finally {
      setImporting(false)
      setProgress(null)
    }
  }

  const activeCarryoversCount = includeCarryovers ? auditDiff?.carryoversToPost.length || 0 : 0
  const activeOrphansCount = includeOrphanReversals ? auditDiff?.orphanReversals.length || 0 : 0
  const activeUpgradesCount = includeSplitUpgrades ? auditDiff?.splitUpgrades.length || 0 : 0
  const activeVoidsCount = applyLateVoids ? auditDiff?.voidedAfterImport.length || 0 : 0
  const totalNewCount = auditDiff
    ? auditDiff.newReceipts.length +
      auditDiff.newDrawerOps.length +
      auditDiff.newSummaries.length +
      activeCarryoversCount +
      activeOrphansCount +
      activeUpgradesCount +
      activeVoidsCount
    : 0
  const importDisabled =
    !bundle || isBusy || branchMismatch || (auditDiff !== null && totalNewCount === 0)

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs">
      <div className="w-full max-w-4xl max-h-[92vh] flex flex-col rounded-3xl bg-white border border-slate-200 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50 shrink-0">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
              <FileSpreadsheet className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-black text-slate-900">Import &amp; Reconcile POS Data</h3>
              <p className="text-xs text-slate-500">
                Safe for half-day re-imports, split payments &amp; reversals — ignores Qashier&apos;s broken drawer balance
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={importing}
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200/70 disabled:opacity-40"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="flex items-center justify-between px-6 pt-3 pb-2 border-b border-slate-100 bg-white shrink-0 gap-3 flex-wrap">
          <div className="inline-flex rounded-xl bg-slate-100 p-1 text-xs font-bold">
            <button
              type="button"
              disabled={importing}
              onClick={() => {
                setSourceTab('files')
                if (csvParsed || xlsxParsed) void rebuildFromFiles(csvParsed, xlsxParsed)
                else {
                  setBundle(null)
                  setAuditDiff(null)
                }
              }}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition',
                sourceTab === 'files' ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              )}
            >
              <Upload className="h-3.5 w-3.5" />
              <span>Upload Exports (CSV + XLSX)</span>
            </button>
            <button
              type="button"
              disabled={importing}
              onClick={() => {
                setSourceTab('staging')
                void loadCloudStaging(stagingDays)
              }}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition',
                sourceTab === 'staging' ? 'bg-white text-emerald-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              )}
            >
              <Cloud className="h-3.5 w-3.5" />
              <span>From Cloud Staging (qashier_*)</span>
            </button>
          </div>
          <span
            className={cn(
              'rounded-full border px-3 py-1 text-xs font-bold',
              branchMismatch
                ? 'bg-rose-50 border-rose-300 text-rose-800'
                : 'bg-indigo-50 border-indigo-200 text-indigo-800'
            )}
          >
            Target Branch: {branchLabel}
          </span>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {sourceTab === 'files' ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {/* Slot 1: Cash Records CSV */}
              <label
                className={cn(
                  'flex flex-col items-center justify-center rounded-2xl border-2 border-dashed p-5 cursor-pointer transition text-center',
                  isBusy && 'pointer-events-none opacity-60',
                  csvParsed
                    ? 'border-emerald-300 bg-emerald-50/40 hover:bg-emerald-50/70'
                    : 'border-slate-300 bg-slate-50/70 hover:border-indigo-400 hover:bg-indigo-50/30'
                )}
              >
                <FileText className={cn('h-7 w-7 mb-2', csvParsed ? 'text-emerald-600' : 'text-indigo-600')} />
                <span className="text-xs font-black text-slate-900">
                  {csvFileName ? `✓ ${csvFileName}` : '1. Cash Records (.csv)'}
                </span>
                <span className="text-[11px] text-slate-500 mt-1">
                  {csvParsed
                    ? `${csvParsed.drawerEntries.length} drawer rows • ${csvParsed.posReceipts.length} cash receipts`
                    : 'Single-day or multi-day Cash Management export'}
                </span>
                <input
                  type="file"
                  accept=".csv,text/csv"
                  disabled={isBusy}
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    if (f) void handleCsvFile(f)
                    e.target.value = ''
                  }}
                />
              </label>

              {/* Slot 2: Transaction Details XLSX */}
              <label
                className={cn(
                  'flex flex-col items-center justify-center rounded-2xl border-2 border-dashed p-5 cursor-pointer transition text-center',
                  isBusy && 'pointer-events-none opacity-60',
                  xlsxParsed
                    ? 'border-emerald-300 bg-emerald-50/40 hover:bg-emerald-50/70'
                    : 'border-slate-300 bg-slate-50/70 hover:border-emerald-400 hover:bg-emerald-50/30'
                )}
              >
                <FileSpreadsheet className={cn('h-7 w-7 mb-2', xlsxParsed ? 'text-emerald-600' : 'text-emerald-700')} />
                <span className="text-xs font-black text-slate-900">
                  {xlsxFileName ? `✓ ${xlsxFileName}` : '2. Transaction Details (.xlsx)'}
                </span>
                <span className="text-[11px] text-slate-500 mt-1">
                  {xlsxParsed
                    ? `${xlsxParsed.validReceiptCount} receipts (${xlsxParsed.totalRowCount} line items) • Cash/GCash/BDO/Split`
                    : 'Recommended — unlocks GCash, BDO, Cheque, splits, items & customers'}
                </span>
                <input
                  type="file"
                  accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                  disabled={isBusy}
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    if (f) void handleXlsxFile(f)
                    e.target.value = ''
                  }}
                />
              </label>
            </div>
          ) : (
            <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                  <Cloud className="h-4 w-4 text-emerald-600" />
                  <span>Supabase Staging Feed (qashier_cash_logs + qashier_sales)</span>
                </div>
                <div className="flex items-center gap-2">
                  {([7, 14, 30] as const).map((d) => (
                    <button
                      key={d}
                      type="button"
                      disabled={isBusy}
                      onClick={() => {
                        setStagingDays(d)
                        void loadCloudStaging(d)
                      }}
                      className={cn(
                        'rounded-lg px-2.5 py-1 text-[11px] font-bold border transition',
                        stagingDays === d
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                      )}
                    >
                      {d}d
                    </button>
                  ))}
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void loadCloudStaging(stagingDays)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                  >
                    <RefreshCw className={cn('h-3 w-3', loadingStaging && 'animate-spin')} />
                    Refresh
                  </button>
                </div>
              </div>

              {!loadingStaging && stagingCounts && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                  <span>
                    Loaded <strong>{stagingCounts.cash}</strong> cash logs &amp; <strong>{stagingCounts.sales}</strong> sales receipts (last {stagingDays} days).
                  </span>
                  {stagingRuns[0] && (
                    <span className="text-slate-500">
                      Latest sync run: {new Date(stagingRuns[0].created_at).toLocaleString('en-PH')} ({stagingRuns[0].status})
                    </span>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Live Engaging Loading / Progress Panel */}
          {progress && (
            <div className="rounded-2xl border border-indigo-200 bg-gradient-to-br from-indigo-50 via-white to-emerald-50 p-4 shadow-sm space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-xs">
                    <Loader2 className="h-4.5 w-4.5 animate-spin" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-black text-slate-900 truncate">{progress.title}</p>
                    <p className="text-[11px] text-slate-600 mt-0.5">{progress.detail}</p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0 rounded-full bg-white border border-slate-200 px-2.5 py-1 text-[11px] font-bold text-slate-700 tabular-nums">
                  <Clock className="h-3 w-3 text-indigo-600" />
                  <span>{elapsedSec.toFixed(1)}s</span>
                  <span className="text-indigo-700 ml-1">{Math.round(progress.percent)}%</span>
                </div>
              </div>

              {/* Animated Progress Bar */}
              <div className="h-2.5 w-full rounded-full bg-slate-200/80 overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-indigo-600 via-sky-500 to-emerald-500 transition-all duration-300 ease-out"
                  style={{ width: `${Math.max(8, Math.min(100, progress.percent))}%` }}
                />
              </div>

              {/* Step Pills */}
              <div className="flex flex-wrap gap-1.5">
                {progress.steps.map((label, idx) => {
                  const done = idx < progress.stepIndex
                  const active = idx === progress.stepIndex
                  return (
                    <span
                      key={label}
                      className={cn(
                        'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold transition',
                        done
                          ? 'bg-emerald-100 text-emerald-800'
                          : active
                            ? 'bg-indigo-600 text-white shadow-2xs'
                            : 'bg-slate-100 text-slate-400'
                      )}
                    >
                      {done ? <CheckCircle2 className="h-3 w-3" /> : active ? <Loader2 className="h-2.5 w-2.5 animate-spin" /> : null}
                      <span>{label}</span>
                    </span>
                  )
                })}
              </div>

              {/* Rotating Smart Tip Ticker */}
              <div className="flex items-start gap-2 rounded-xl bg-white/90 border border-indigo-100 px-3 py-2 text-[11px] text-slate-700">
                <Lightbulb className="h-3.5 w-3.5 shrink-0 mt-0.5 text-amber-500" />
                <span>
                  <strong className="text-indigo-700">Did you know? </strong>
                  {HELPFUL_TIPS[tipIdx]}
                </span>
              </div>
            </div>
          )}

          {/* Branch Mismatch Protection Banner */}
          {branchMismatch && detectedBranch && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-rose-300 bg-rose-50 px-4 py-3 text-xs text-rose-900">
              <div className="flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-rose-600" />
                <div>
                  <p className="font-black">Branch Mismatch Detected — Import Paused for Safety</p>
                  <p className="text-[11px] text-rose-800 mt-0.5">
                    These files look like{' '}
                    <strong>{detectedBranch === 'manila_branch' ? 'JAPA Manila' : 'JAPA Dagupan (Main Branch)'}</strong>,
                    but your target is <strong>{branchLabel}</strong>.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleSwitchBranch(detectedBranch)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-rose-700 shadow-xs"
              >
                <ArrowLeftRight className="h-3.5 w-3.5" />
                <span>Switch target to {detectedBranch === 'manila_branch' ? 'Manila' : 'Dagupan'}</span>
              </button>
            </div>
          )}

          {/* Date Coverage Mismatch Banner */}
          {coverageNotice && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
              <span>
                <strong>Partial date overlap:</strong> CSV covers <code>{coverageNotice.csvRange}</code>, while XLSX covers{' '}
                <code>{coverageNotice.xlsxRange}</code>.
                {coverageNotice.missingInXlsx.length > 0 && (
                  <> Days missing from XLSX ({coverageNotice.missingInXlsx.join(', ')}) will use cash-only receipts without GCash/BDO.</>
                )}
                {coverageNotice.missingInCsv.length > 0 && (
                  <> Days missing from CSV ({coverageNotice.missingInCsv.join(', ')}) won&apos;t have drawer opening/closing counts.</>
                )}
              </span>
            </div>
          )}

          {/* Smart Audit Preview */}
          {bundle && (
            <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/60 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-bold text-slate-800 flex items-center gap-1.5">
                  <Sparkles className="h-4 w-4 text-indigo-600" />
                  Reconciled Audit Preview ({bundle.dateRangeLabel})
                </span>
                <div className="flex items-center gap-2 text-[11px] font-bold">
                  <span className="rounded-full bg-emerald-100 text-emerald-800 px-2.5 py-0.5">
                    {bundle.totals.closedShifts} closed Z-Read{bundle.totals.closedShifts === 1 ? '' : 's'}
                  </span>
                  {bundle.totals.openShifts > 0 && (
                    <span className="rounded-full bg-amber-100 text-amber-800 px-2.5 py-0.5">
                      {bundle.totals.openShifts} open shift{bundle.totals.openShifts === 1 ? '' : 's'} (no Z-Read yet)
                    </span>
                  )}
                </div>
              </div>

              {/* Payment Breakdown KPIs */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
                <div className="rounded-xl bg-white p-2.5 border border-emerald-200">
                  <p className="text-[10px] font-bold text-emerald-700 uppercase">Cash Sales</p>
                  <p className="text-sm font-black text-slate-900 mt-0.5 tabular-nums">{PHP(bundle.totals.cashSales)}</p>
                </div>
                <div className="rounded-xl bg-white p-2.5 border border-sky-200">
                  <p className="text-[10px] font-bold text-sky-700 uppercase">GCash / E-Wallet</p>
                  <p className="text-sm font-black text-slate-900 mt-0.5 tabular-nums">{PHP(bundle.totals.gcashSales)}</p>
                </div>
                <div className="rounded-xl bg-white p-2.5 border border-blue-200">
                  <p className="text-[10px] font-bold text-blue-700 uppercase">BDO / Cheque</p>
                  <p className="text-sm font-black text-slate-900 mt-0.5 tabular-nums">
                    {PHP(round2(bundle.totals.bdoSales + bundle.totals.chequeSales))}
                  </p>
                </div>
                <div className="rounded-xl bg-white p-2.5 border border-rose-200">
                  <p className="text-[10px] font-bold text-rose-700 uppercase">Drawer Outflows</p>
                  <p className="text-sm font-black text-slate-900 mt-0.5 tabular-nums">{PHP(bundle.totals.opsOut)}</p>
                </div>
                <div className="rounded-xl bg-white p-2.5 border border-violet-200">
                  <p className="text-[10px] font-bold text-violet-700 uppercase">Owner Draws</p>
                  <p className="text-sm font-black text-slate-900 mt-0.5 tabular-nums">{PHP(bundle.totals.ownerDraws)}</p>
                </div>
              </div>

              {/* Per-day Z-Read Table */}
              {bundle.dailySummaries.length > 0 && (
                <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
                  <table className="w-full text-[11px]">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold">
                      <tr>
                        <th className="px-2.5 py-2 text-left">Date</th>
                        <th className="px-2 py-2 text-right">Open</th>
                        <th className="px-2 py-2 text-right">Cash Sales</th>
                        <th className="px-2 py-2 text-right">GCash/BDO/Chq</th>
                        <th className="px-2 py-2 text-right">Ops Out</th>
                        <th className="px-2 py-2 text-right">Close</th>
                        <th className="px-2.5 py-2 text-right">Variance</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 tabular-nums">
                      {bundle.dailySummaries.map((d) => {
                        const nonCash = round2(d.gcashSales + d.bdoSales + d.chequeSales + d.otherSales)
                        const hasVar = d.variance !== null && Math.abs(d.variance) > 0.01
                        const hasXCheckDiff = d.cashCrossCheckDiff !== null && Math.abs(d.cashCrossCheckDiff) > 0.01
                        return (
                          <tr key={d.date} className={cn(hasVar && 'bg-amber-50/60')}>
                            <td className="px-2.5 py-1.5 font-bold text-slate-800 whitespace-nowrap">
                              {d.date}
                              <span className="ml-1 text-[10px] font-medium text-slate-400">({d.receiptCount})</span>
                            </td>
                            <td className="px-2 py-1.5 text-right text-slate-700">
                              {d.openingBalance !== null ? (
                                PHP(d.openingBalance)
                              ) : (
                                <span
                                  className="rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-bold text-slate-500"
                                  title="Upload full day export including BEGINNING BALANCE to close this shift"
                                >
                                  No Open Bal
                                </span>
                              )}
                            </td>
                            <td className="px-2 py-1.5 text-right font-semibold text-emerald-700">
                              {PHP(d.cashSales)}
                              {hasXCheckDiff && (
                                <span
                                  className="block text-[9px] font-bold text-amber-700"
                                  title="Difference vs Cash Records CSV Section 2"
                                >
                                  vs CSV: {d.cashCrossCheckDiff! > 0 ? '+' : ''}
                                  {d.cashCrossCheckDiff!.toFixed(2)}
                                </span>
                              )}
                            </td>
                            <td className="px-2 py-1.5 text-right text-sky-700">{PHP(nonCash)}</td>
                            <td className="px-2 py-1.5 text-right text-rose-700">-{PHP(d.opsOut)}</td>
                            <td className="px-2 py-1.5 text-right">
                              {d.hasClosing && d.actualClosingBalance !== null ? (
                                <span className="font-bold text-slate-900">{PHP(d.actualClosingBalance)}</span>
                              ) : (
                                <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                                  OPEN
                                </span>
                              )}
                            </td>
                            <td className="px-2.5 py-1.5 text-right font-bold">
                              {d.variance !== null ? (
                                <span className={hasVar ? 'text-amber-700' : 'text-emerald-700'}>
                                  {d.variance === 0 ? '₱0.00 ✓' : `${d.variance > 0 ? '+' : ''}${PHP(d.variance)}`}
                                </span>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Metadata */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 pt-1 border-t border-slate-200">
                <span className="flex items-center gap-1 text-emerald-700 font-semibold">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {bundle.totals.validReceipts} valid receipts
                  {bundle.cancelledReversals.length > 0
                    ? ` • ${bundle.cancelledReversals.length} REVERSE pairs auto-cancelled`
                    : ''}
                </span>
                <span className="flex items-center gap-1 text-amber-700">
                  <AlertCircle className="h-3.5 w-3.5" />
                  {bundle.totals.voidedReceipts} voided receipts excluded
                </span>
              </div>

              {bundle.signCorrectedNotices.length > 0 && (
                <div className="flex items-start gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-[11px] text-indigo-950">
                  <Sparkles className="h-4 w-4 shrink-0 mt-0.5 text-indigo-600" />
                  <span>
                    <strong>Auto-corrected cashier sign typo:</strong>{' '}
                    {bundle.signCorrectedNotices
                      .map((s) => `${s.date} "${s.notes}" (${s.kind === 'opening_balance' ? 'Opening' : 'Closing'} Balance → ${PHP(s.amount)})`)
                      .join(', ')}
                    . It will NOT be logged as an expense!
                  </span>
                </div>
              )}

              {bundle.totals.hasNonZeroVariance && (
                <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
                  <span>
                    One or more closed days have a non-zero variance. Verify that both <strong>CSV + XLSX</strong> cover the full day (morning to closing) before importing — flagged shifts are marked <code>discrepancy_flagged</code>.
                  </span>
                </div>
              )}

              {/* Live Duplicate Audit & Smart Edge-Case Controls */}
              {auditDiff && !checkingDupes && (
                <div className="space-y-2">
                  <div
                    className={cn(
                      'flex items-start gap-2 rounded-xl border px-3 py-2.5 text-xs',
                      totalNewCount === 0
                        ? 'border-amber-200 bg-amber-50 text-amber-900'
                        : 'border-emerald-200 bg-emerald-50 text-emerald-900'
                    )}
                  >
                    <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5" />
                    <div className="space-y-1 flex-1">
                      {totalNewCount === 0 ? (
                        <p className="font-bold">Already up to date — 0 new entries will be added.</p>
                      ) : (
                        <p className="font-bold">
                          Ready to sync: {auditDiff.newReceipts.length} new sales orders, {auditDiff.newDrawerOps.length} new drawer ops,{' '}
                          {auditDiff.newSummaries.length} Z-Read shifts
                          {activeOrphansCount > 0 ? `, ${activeOrphansCount} afternoon reversal` : ''}
                          {activeUpgradesCount > 0 ? `, ${activeUpgradesCount} split upgrade` : ''}
                          {activeCarryoversCount > 0 ? `, ${activeCarryoversCount} ADJ carryover` : ''}
                          {activeVoidsCount > 0 ? `, ${activeVoidsCount} late void reversal` : ''}.
                        </p>
                      )}
                      {(auditDiff.skippedReceiptsCount > 0 || auditDiff.skippedOpsCount > 0 || auditDiff.skippedShiftsCount > 0) && (
                        <p className="text-[11px] opacity-90">
                          Auto-skipping duplicates already in ERP: {auditDiff.skippedReceiptsCount} orders, {auditDiff.skippedOpsCount}{' '}
                          drawer ops, {auditDiff.skippedShiftsCount} shifts.
                        </p>
                      )}
                      {totalNewCount > 0 && (
                        <p className="text-[11px] font-semibold text-emerald-800 pt-0.5 tabular-nums">
                          Projected balance deltas — Drawer: {auditDiff.projectedDrawerDelta >= 0 ? '+' : ''}
                          {PHP(auditDiff.projectedDrawerDelta)} • GCash: {auditDiff.projectedGcashDelta >= 0 ? '+' : ''}
                          {PHP(auditDiff.projectedGcashDelta)} • Bank/BDO: {auditDiff.projectedBankDelta >= 0 ? '+' : ''}
                          {PHP(auditDiff.projectedBankDelta)}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Hole B: Morning entry reversed in afternoon */}
                  {auditDiff.orphanReversals.length > 0 && (
                    <label className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] text-amber-950 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={includeOrphanReversals}
                        onChange={(e) => void handleToggleOption('orphans', e.target.checked)}
                        className="mt-0.5 rounded border-amber-400 text-amber-600 focus:ring-amber-500"
                      />
                      <span className="flex-1">
                        <strong className="inline-flex items-center gap-1">
                          <GitMerge className="h-3.5 w-3.5 text-amber-700" />
                          Sync afternoon reversal(s) for previously imported morning entries:
                        </strong>{' '}
                        {auditDiff.orphanReversals
                          .map(
                            (o) =>
                              `${o.pair.date}: ${o.reverseFlowType === 'inflow' ? '+' : '-'}${PHP(o.pair.amount)} ("${o.pair.reverseNotes}")`
                          )
                          .join(', ')}{' '}
                        — keeps the live till balance exact instead of leaving an orphaned morning entry.
                      </span>
                    </label>
                  )}

                  {/* Hole D: Split-payment upgrade from prior CSV-only import */}
                  {auditDiff.splitUpgrades.length > 0 && (
                    <label className="flex items-start gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-[11px] text-sky-950 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={includeSplitUpgrades}
                        onChange={(e) => void handleToggleOption('splits', e.target.checked)}
                        className="mt-0.5 rounded border-sky-300 text-sky-600 focus:ring-sky-500"
                      />
                      <span className="flex-1">
                        <strong className="inline-flex items-center gap-1">
                          <Split className="h-3.5 w-3.5 text-sky-700" />
                          Backfill missing GCash/BDO/Cheque split legs ({auditDiff.splitUpgrades.length}):
                        </strong>{' '}
                        {auditDiff.splitUpgrades
                          .slice(0, 3)
                          .map(
                            (u) =>
                              `${u.existingOrderNo} (${PHP(u.existingTotal)} → ${PHP(u.receipt.totalAmount)})`
                          )
                          .join(', ')}
                        {auditDiff.splitUpgrades.length > 3 ? ` +${auditDiff.splitUpgrades.length - 3} more` : ''}.
                      </span>
                    </label>
                  )}

                  {/* Hole A: Voided after prior import */}
                  {auditDiff.voidedAfterImport.length > 0 && (
                    <label className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-950 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={applyLateVoids}
                        onChange={(e) => setApplyLateVoids(e.target.checked)}
                        className="mt-0.5 rounded border-rose-300 text-rose-600 focus:ring-rose-500"
                      />
                      <span className="flex-1">
                        <strong className="inline-flex items-center gap-1">
                          <Ban className="h-3.5 w-3.5 text-rose-600" />
                          Voided after earlier import ({auditDiff.voidedAfterImport.length}) — opt-in audit reversal:
                        </strong>{' '}
                        {auditDiff.voidedAfterImport
                          .slice(0, 4)
                          .map((v) => `${v.existingOrderNo} (${PHP(v.existingTotal)})`)
                          .join(', ')}
                        . Check only if you want JBMS to mark those orders Cancelled and post compensating REV- ledger entries.
                      </span>
                    </label>
                  )}

                  {/* Missing day gap warning (prevents bogus out-of-order ADJ-) */}
                  {auditDiff.missingGapWarnings.length > 0 && (
                    <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] text-amber-950">
                      <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
                      <span>
                        <strong>Missing shift day detected — no ADJ- created:</strong>{' '}
                        {auditDiff.missingGapWarnings
                          .map((g) => `${g.gapDays}-day gap between ${g.prevDate} close and ${g.nextDate} open (diff ${g.rawDiff >= 0 ? '+' : ''}${PHP(g.rawDiff)})`)
                          .join('; ')}
                        . Import the missing day first so the till balance stays exact.
                      </span>
                    </div>
                  )}

                  {/* Stale next-day ADJ- notice when backfilling a missing day */}
                  {auditDiff.staleNextDayAdjs.length > 0 && (
                    <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-950">
                      <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-rose-600" />
                      <span>
                        <strong>Check prior adjustment:</strong>{' '}
                        {auditDiff.staleNextDayAdjs
                          .map((a) => `${a.transaction_no} (${a.flow_type} ${PHP(a.amount)} on ${a.date})`)
                          .join(', ')}{' '}
                        may have been created before this missing day was imported — void/remove it after importing to prevent double-counting.
                      </span>
                    </div>
                  )}

                  {/* Overnight carryover */}
                  {auditDiff.carryoversToPost.length > 0 && (
                    <label className="flex items-start gap-2 rounded-xl border border-indigo-200 bg-indigo-50/70 px-3 py-2 text-[11px] text-indigo-900 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={includeCarryovers}
                        onChange={(e) => void handleToggleOption('carryovers', e.target.checked)}
                        className="mt-0.5 rounded border-indigo-300 text-indigo-600 focus:ring-indigo-500"
                      />
                      <span>
                        <strong>Post overnight carryover sync (ADJ-):</strong>{' '}
                        {auditDiff.carryoversToPost
                          .map((c) => `${c.date}: ${c.diff >= 0 ? '+' : ''}${PHP(c.diff)}`)
                          .join(', ')}{' '}
                        — aligns live POS Cash Drawer balance with the shift&apos;s physical opening count.
                      </span>
                    </label>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 px-6 py-4 border-t border-slate-200 bg-slate-50 shrink-0">
          <div className="text-[11px] text-slate-500">
            {isBusy ? (
              <span className="inline-flex items-center gap-1.5 font-semibold text-indigo-700">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Working… please keep this window open
              </span>
            ) : auditDiff ? (
              <span>Scanned against live {branchLabel} ledger</span>
            ) : (
              <span>Tip: Drop both CSV + XLSX for full accuracy</span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={importing}
              onClick={onClose}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={importDisabled}
              onClick={() => void handleImport()}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white transition',
                importDisabled ? 'bg-slate-300 cursor-not-allowed' : 'bg-emerald-600 hover:bg-emerald-700 shadow-sm'
              )}
            >
              {importing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
              <span>
                {importing
                  ? `Syncing (${Math.round(progress?.percent || 0)}%)…`
                  : branchMismatch
                    ? 'Fix Branch First'
                    : auditDiff && totalNewCount === 0
                      ? 'Already Up to Date'
                      : 'Confirm & Import Records'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
