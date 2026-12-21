'use client'

import { useState } from 'react'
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
} from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { parsePosCashCsv, type ParsedCashCsvResult } from '@/lib/cashflow/csv-importer'
import { parseQashierTransactionsXlsx, type ParsedXlsxResult } from '@/lib/cashflow/qashier-xlsx-parser'
import {
  buildReconciledImportBundle,
  buildReconciliationFromStaging,
  computeCustomerLoyaltyTier,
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
import type { ParsedDrawerEntry } from '@/lib/cashflow/csv-importer'
import { cn } from '@/lib/utils'

interface Props {
  isOpen: boolean
  branchId: string
  drawerAccountId?: string
  onClose: () => void
  onSuccess: () => void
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

const PHP = (n: number) =>
  new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', minimumFractionDigits: 2 }).format(n)

function paymentMethodToDb(key: PaymentSplit['methodKey']): string {
  if (key === 'cash') return 'cash'
  if (key === 'gcash') return 'ewallet'
  if (key === 'bdo') return 'bank_transfer'
  if (key === 'cheque') return 'check'
  return 'bank_transfer'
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

async function computeLiveImportDiff(
  supabase: ReturnType<typeof createClient>,
  bundle: ReconciledImportBundle,
  cleanBranch: string,
  branchLabel: string,
  drawerAccountId?: string,
  includeCarryovers = true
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
      projectedDrawerDelta: 0,
      projectedGcashDelta: 0,
      projectedBankDelta: 0,
    }
  }

  // Pad range backward by 5 days so we find previous shift close & existing sequences cleanly
  const minDateObj = new Date(`${allDates[0]}T00:00:00+08:00`)
  const paddedMinIso = new Date(minDateObj.getTime() - 5 * 86400 * 1000).toISOString()
  const maxIso = `${allDates[allDates.length - 1]}T23:59:59+08:00`

  const [existingOrders, existingTx, existingRecons] = await Promise.all([
    fetchAllRows<{ order_number: string | null; tracking_number: string | null; total_amount: number; created_at: string }>(
      (from, to) =>
        supabase
          .from('sales_orders')
          .select('order_number, tracking_number, total_amount, created_at')
          .eq('branch', branchLabel)
          .gte('created_at', `${allDates[0]}T00:00:00+08:00`)
          .lte('created_at', maxIso)
          .order('created_at', { ascending: true })
          .range(from, to)
    ),
    fetchAllRows<{
      transaction_no: string | null
      reference_no: string | null
      cash_account_id: string
      flow_type: string
      amount: number
      created_at: string
    }>((from, to) =>
      supabase
        .from('cash_transactions')
        .select('transaction_no, reference_no, cash_account_id, flow_type, amount, created_at')
        .eq('branch_id', cleanBranch)
        .gte('created_at', paddedMinIso)
        .lte('created_at', maxIso)
        .order('created_at', { ascending: true })
        .range(from, to)
    ),
    fetchAllRows<{ shift_opened_at: string; shift_closed_at: string | null; actual_amount: number }>((from, to) =>
      supabase
        .from('cash_reconciliations')
        .select('shift_opened_at, shift_closed_at, actual_amount')
        .eq('cash_account_id', drawerId)
        .gte('shift_opened_at', paddedMinIso)
        .lte('shift_opened_at', maxIso)
        .order('shift_opened_at', { ascending: true })
        .range(from, to)
    ),
  ])

  const seenTracking = new Set<string>()
  const seenOrderFp = new Set<string>()
  for (const o of existingOrders) {
    if (o.tracking_number) {
      const tr = String(o.tracking_number).trim()
      seenTracking.add(tr)
      seenTracking.add(tr.replace(/^POS-/i, ''))
    }
    if (o.order_number) {
      const on = String(o.order_number).trim()
      seenTracking.add(on)
      seenTracking.add(on.replace(/^POS-/i, ''))
    }
    seenOrderFp.add(`${epochSecKey(o.created_at)}|${Number(o.total_amount).toFixed(2)}`)
  }

  const existingTxNos = new Set<string>()
  const seenTxFp = new Set<string>()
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
    seenTxFp.add(`${t.cash_account_id}|${epochSecKey(t.created_at)}|${t.flow_type}|${round2(Number(t.amount)).toFixed(2)}`)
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

  const newDrawerOps = validOps.filter((op) => {
    const sec = epochSecKey(op.isoTimestamp)
    const amt = round2(Math.abs(op.amount)).toFixed(2)
    return !seenTxFp.has(`${drawerId}|${sec}|${op.flowType}|${amt}`)
  })

  const newSummaries = closedSummaries.filter((d) => !seenShiftDates.has(d.date))

  // Compute overnight carryover adjustments (skip if ADJ-YYYYMMDD-* already posted for that day)
  const carryoversToPost: Array<{ date: string; isoAt: string; diff: number }> = []
  let rollingPrevClose = prevShiftClose ? prevShiftClose.actualAmount : null
  for (const d of bundle.dailySummaries) {
    if (d.hasOpening && d.openingBalance !== null && rollingPrevClose !== null) {
      const diff = round2(d.openingBalance - rollingPrevClose)
      if (Math.abs(diff) > 0.01 && !maxAdjSeqByDate.has(d.date)) {
        const openMs = Date.parse(d.shiftOpenedAt || `${d.date}T08:00:00+08:00`)
        const adjIso = new Date(openMs - 1000 + 8 * 3600 * 1000).toISOString().slice(0, 19) + '+08:00'
        carryoversToPost.push({ date: d.date, isoAt: adjIso, diff })
      }
    }
    if (d.hasClosing && d.actualClosingBalance !== null) {
      rollingPrevClose = d.actualClosingBalance
    }
  }

  let projectedDrawerDelta = 0
  let projectedGcashDelta = 0
  let projectedBankDelta = 0

  for (const op of newDrawerOps) {
    projectedDrawerDelta = round2(projectedDrawerDelta + (op.flowType === 'inflow' ? Math.abs(op.amount) : -Math.abs(op.amount)))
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
    projectedDrawerDelta,
    projectedGcashDelta,
    projectedBankDelta,
  }
}

export default function CsvImportModal({ isOpen, branchId, drawerAccountId, onClose, onSuccess }: Props) {
  const [sourceTab, setSourceTab] = useState<'files' | 'staging'>('files')
  const [csvFileName, setCsvFileName] = useState('')
  const [xlsxFileName, setXlsxFileName] = useState('')
  const [csvParsed, setCsvParsed] = useState<ParsedCashCsvResult | null>(null)
  const [xlsxParsed, setXlsxParsed] = useState<ParsedXlsxResult | null>(null)
  const [bundle, setBundle] = useState<ReconciledImportBundle | null>(null)
  const [auditDiff, setAuditDiff] = useState<DuplicateAuditResult | null>(null)
  const [checkingDupes, setCheckingDupes] = useState(false)
  const [importing, setImporting] = useState(false)
  const [includeCarryovers, setIncludeCarryovers] = useState(true)

  // Cloud Staging state
  const [loadingStaging, setLoadingStaging] = useState(false)
  const [stagingRuns, setStagingRuns] = useState<StagingRunRow[]>([])
  const [stagingCounts, setStagingCounts] = useState<{ cash: number; sales: number } | null>(null)
  const [stagingDays, setStagingDays] = useState<7 | 14 | 30>(7)

  if (!isOpen) return null

  const cleanBranch = branchId.toLowerCase().includes('manila') ? 'manila_branch' : 'dagupan_main'
  const branchLabel = cleanBranch === 'manila_branch' ? 'JAPA Manila' : 'JAPA Dagupan (Main Branch)'

  const runBundleAudit = async (nextBundle: ReconciledImportBundle, withCarryovers: boolean) => {
    setBundle(nextBundle)
    setAuditDiff(null)
    setCheckingDupes(true)
    try {
      const supabase = createClient()
      const diff = await computeLiveImportDiff(
        supabase,
        nextBundle,
        cleanBranch,
        branchLabel,
        drawerAccountId,
        withCarryovers
      )
      setAuditDiff(diff)
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Could not scan existing ERP records')
    } finally {
      setCheckingDupes(false)
    }
  }

  const rebuildFromFiles = async (nextCsv: ParsedCashCsvResult | null, nextXlsx: ParsedXlsxResult | null) => {
    if (!nextCsv && !nextXlsx) {
      setBundle(null)
      setAuditDiff(null)
      return
    }
    const nextBundle = buildReconciledImportBundle({
      drawerEntries: nextCsv?.drawerEntries || [],
      csvReceipts: nextCsv?.posReceipts || [],
      xlsxReceipts: nextXlsx?.receipts || [],
      cancelledReversals: nextCsv?.cancelledReversals || [],
      dateRangeLabel: nextCsv?.dateRangeLabel || nextXlsx?.dateRangeLabel,
    })
    await runBundleAudit(nextBundle, includeCarryovers)
  }

  const handleCsvFile = async (file: File) => {
    try {
      const text = await file.text()
      const res = parsePosCashCsv(text)
      if (res.drawerEntries.length === 0 && res.posReceipts.length === 0) {
        toast.error('No valid Date/Time, Amount, or Receipt rows found in that CSV.')
        return
      }
      setCsvFileName(file.name)
      setCsvParsed(res)
      await rebuildFromFiles(res, xlsxParsed)
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to parse Cash Records CSV')
    }
  }

  const handleXlsxFile = async (file: File) => {
    try {
      const buf = await file.arrayBuffer()
      const res = await parseQashierTransactionsXlsx(buf)
      if (res.receipts.length === 0) {
        toast.error('No valid receipt rows found in that Transaction Details (.xlsx) file.')
        return
      }
      setXlsxFileName(file.name)
      setXlsxParsed(res)
      await rebuildFromFiles(csvParsed, res)
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to parse Transaction Details .xlsx')
    }
  }

  const loadCloudStaging = async (daysWindow: 7 | 14 | 30 = stagingDays) => {
    setLoadingStaging(true)
    setBundle(null)
    setAuditDiff(null)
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
        toast.info(`No staged Qashier rows found for ${branchLabel} in the last ${daysWindow} days.`)
        return
      }

      const nextBundle = buildReconciliationFromStaging(cashRows, salesRows)
      await runBundleAudit(nextBundle, includeCarryovers)
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Could not load Qashier Cloud Staging tables')
    } finally {
      setLoadingStaging(false)
    }
  }

  const handleToggleCarryovers = async (checked: boolean) => {
    setIncludeCarryovers(checked)
    if (bundle) {
      await runBundleAudit(bundle, checked)
    }
  }

  const handleImport = async () => {
    if (!bundle) return
    setImporting(true)
    try {
      const supabase = createClient()
      const importTag = sourceTab === 'staging' ? 'QASHIER-STAGING' : `POS-IMPORT-${Date.now().toString().slice(-6)}`

      const diff = await computeLiveImportDiff(
        supabase,
        bundle,
        cleanBranch,
        branchLabel,
        drawerAccountId,
        includeCarryovers
      )
      setAuditDiff(diff)

      const activeCarryovers = includeCarryovers ? diff.carryoversToPost : []
      if (
        diff.newReceipts.length === 0 &&
        diff.newDrawerOps.length === 0 &&
        diff.newSummaries.length === 0 &&
        activeCarryovers.length === 0
      ) {
        toast.info('All records are already in the ERP. Nothing new to import.')
        return
      }

      // 1. Load categories & customers for matching
      const [{ data: cats, error: catErr }, existingCustomers] = await Promise.all([
        supabase.from('cash_categories').select('id, category_name, flow_type, accounting_bucket'),
        fetchAllRows<{
          id: string
          name: string
          contact_number: string | null
          branch_id: string
          loyalty_tier: string | null
        }>((from, to) =>
          supabase
            .from('customers')
            .select('id, name, contact_number, branch_id, loyalty_tier')
            .order('id', { ascending: true })
            .range(from, to)
        ),
      ])
      if (catErr) throw new Error(catErr.message)

      const catMap = new Map((cats || []).map((c) => [c.category_name, c]))
      const posCat = catMap.get('POS Retail Sales')
      if (!posCat) throw new Error('Category "POS Retail Sales" not found in cash_categories.')

      // 2. Match / create customers for non-generic buyer names (defensive so CRM never blocks sales import)
      const custByPhone = new Map<string, { id: string; loyalty_tier: string | null }>()
      const custByName = new Map<string, { id: string; loyalty_tier: string | null }>()
      const custTierById = new Map<string, string | null>()
      for (const c of existingCustomers) {
        const np = normalizePhoneNumber(c.contact_number)
        if (np && !custByPhone.has(np)) custByPhone.set(np, c)
        const nn = String(c.name || '').trim().toUpperCase()
        if (nn && c.branch_id === cleanBranch && !custByName.has(nn)) custByName.set(nn, c)
        custTierById.set(c.id, c.loyalty_tier)
      }

      const customerIdForReceipt = new Map<string, string | null>()
      const touchedCustIds = new Set<string>()
      let createdCustomers = 0

      for (const rec of diff.newReceipts) {
        const rawName = (rec.customerName || '').trim()
        const upperName = rawName.toUpperCase()
        const normPhone = normalizePhoneNumber(rec.customerPhone)
        if (GENERIC_CUSTOMER_NAMES.has(upperName)) {
          customerIdForReceipt.set(rec.receiptNo, null)
          continue
        }
        let match = (normPhone && custByPhone.get(normPhone)) || custByName.get(upperName) || null
        if (!match) {
          const { data: insertedCust, error: custInsErr } = await supabase
            .from('customers')
            .insert({
              name: rawName,
              contact_number: normPhone || rec.customerPhone || null,
              customer_type: 'Individual',
              loyalty_tier: 'New Customer',
              total_orders: 0,
              total_spent: 0,
              last_order_date: rec.isoTimestamp,
              allow_credit_terms: false,
              branch_id: cleanBranch,
              loyalty_points: 0,
              source: 'Walk In',
              sms_opt_in: true,
              email_opt_in: true,
            })
            .select('id, loyalty_tier')
            .single()

          if (!custInsErr && insertedCust) {
            match = insertedCust
            if (normPhone) custByPhone.set(normPhone, match)
            custByName.set(upperName, match)
            custTierById.set(match.id, match.loyalty_tier)
            createdCustomers++
          }
        }
        customerIdForReceipt.set(rec.receiptNo, match?.id || null)
        if (match?.id) touchedCustIds.add(match.id)
      }

      // 3. Insert sales_orders + sales_order_items + POS cash_transactions legs (uniform keys!)
      let insertedOrders = 0
      let insertedItems = 0
      const posTxPayload: Array<Record<string, unknown>> = []

      for (let i = 0; i < diff.newReceipts.length; i += 40) {
        const chunk = diff.newReceipts.slice(i, i + 40)
        const orderPayload = chunk.map((r) => {
          const hasRealReceipt = /^\d{10,}$/.test(r.receiptNo)
          const itemSummary = Array.from(new Set(r.items.map((it) => it.itemName)))
            .slice(0, 3)
            .join(', ')
          const staffShort = r.staffName.replace(/^JAPA\s+/i, '')
          const isDownpayment = /\bDP\b|DOWN|BAL\b|BALANCE|PARTIAL/i.test(`${itemSummary} ${r.notes || ''}`)
          return {
            order_number: hasRealReceipt ? `POS-${r.receiptNo}` : `POS-${r.receiptNo.replace(/^POS-/i, '')}`,
            tracking_number: r.receiptNo,
            total_amount: round2(r.totalAmount),
            subtotal_before_discount: round2(r.subtotalBeforeDiscount || r.totalAmount),
            discount_amount: round2(r.discountAmount || 0),
            payment_status: isDownpayment ? 'Partial' : 'Paid',
            order_status: isDownpayment ? 'Pending' : 'Confirmed',
            branch: branchLabel,
            order_type: 'sale',
            fulfillment_type: isDownpayment ? 'pickup' : 'walk_in',
            fulfillment_status: isDownpayment ? 'pending_staging' : 'handed_over',
            payment_terms: isDownpayment ? 'custom_deposit' : 'full_payment',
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

      // 4. Build drawer ops (`CSH-YYYYMMDD-XXXX`) + optional overnight carryovers (`ADJ-YYYYMMDD-XX`)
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
          payee_or_payer: entry.extractedStaff || entry.notes || entry.categoryName,
          notes: `[${importTag}] ${entry.notes || entry.categoryName}`,
          is_safe_drop: false,
          created_at: entry.isoTimestamp,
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

      // 5. Insert cash_reconciliations ONLY for closed shifts (omitting GENERATED column `variance`!)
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

      // 6. Refresh CRM rollups for touched customers (best-effort)
      const custIdsArr = Array.from(touchedCustIds)
      if (custIdsArr.length > 0) {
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
          for (const cid of custIdsArr) {
            const agg = aggMap.get(cid)
            if (!agg) continue
            await supabase
              .from('customers')
              .update({
                total_orders: agg.count,
                total_spent: agg.spent,
                last_order_date: agg.latestAt,
                loyalty_tier: computeCustomerLoyaltyTier(agg.spent, agg.count, custTierById.get(cid)),
              })
              .eq('id', cid)
          }
        } catch {
          // Non-fatal: orders & ledger are already committed cleanly
        }
      }

      const totalSkipped = diff.skippedReceiptsCount + diff.skippedOpsCount + diff.skippedShiftsCount
      toast.success(
        `Synced ${insertedOrders} orders (${insertedItems} items), ${opsTxPayload.length} drawer entries & ${diff.newSummaries.length} Z-Reads into ${branchLabel}` +
          (createdCustomers > 0 ? ` • ${createdCustomers} new customers` : '') +
          (totalSkipped > 0 ? ` • ${totalSkipped} duplicates skipped` : '')
      )
      onSuccess()
      onClose()
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Import failed')
    } finally {
      setImporting(false)
    }
  }

  const activeCarryoversCount = includeCarryovers ? auditDiff?.carryoversToPost.length || 0 : 0
  const totalNewCount = auditDiff
    ? auditDiff.newReceipts.length + auditDiff.newDrawerOps.length + auditDiff.newSummaries.length + activeCarryoversCount
    : 0
  const importDisabled = !bundle || checkingDupes || importing || loadingStaging || (auditDiff !== null && totalNewCount === 0)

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
                Dual Cash Records CSV + Transactions XLSX uploader or Cloud Staging sync — ignores Qashier&apos;s broken drawer balance
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200/70">
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="flex items-center justify-between px-6 pt-3 pb-2 border-b border-slate-100 bg-white shrink-0 gap-3 flex-wrap">
          <div className="inline-flex rounded-xl bg-slate-100 p-1 text-xs font-bold">
            <button
              type="button"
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
          <span className="rounded-full bg-indigo-50 border border-indigo-200 px-3 py-1 text-xs font-bold text-indigo-800">
            Branch: {branchLabel}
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
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    if (f) void handleCsvFile(f)
                  }}
                />
              </label>

              {/* Slot 2: Transaction Details XLSX */}
              <label
                className={cn(
                  'flex flex-col items-center justify-center rounded-2xl border-2 border-dashed p-5 cursor-pointer transition text-center',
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
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    if (f) void handleXlsxFile(f)
                  }}
                />
              </label>
            </div>
          ) : (
            <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                  <Cloud className="h-4 w-4 text-emerald-600" />
                  <span>Supabase Staging Feed (`qashier_cash_logs` + `qashier_sales`)</span>
                </div>
                <div className="flex items-center gap-2">
                  {([7, 14, 30] as const).map((d) => (
                    <button
                      key={d}
                      type="button"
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
                    disabled={loadingStaging}
                    onClick={() => void loadCloudStaging(stagingDays)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                  >
                    <RefreshCw className={cn('h-3 w-3', loadingStaging && 'animate-spin')} />
                    Refresh
                  </button>
                </div>
              </div>

              {loadingStaging && (
                <div className="flex items-center gap-2 text-xs text-slate-600 py-2">
                  <Loader2 className="h-4 w-4 animate-spin text-emerald-600" />
                  Loading staged Qashier records for {branchLabel}…
                </div>
              )}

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
                              {d.openingBalance !== null ? PHP(d.openingBalance) : '—'}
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

              {/* Warnings / Metadata */}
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

              {bundle.totals.hasNonZeroVariance && (
                <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
                  <span>
                    One or more closed days have a non-zero variance. Double-check that both <strong>CSV + XLSX</strong> cover the same date range before importing (flagged shifts are saved with status <code>discrepancy_flagged</code>).
                  </span>
                </div>
              )}

              {/* Live Duplicate Audit Banner */}
              {checkingDupes && (
                <div className="flex items-center gap-2 rounded-xl bg-slate-100 px-3 py-2 text-xs text-slate-600">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-600" />
                  Scanning live ERP ledger to skip already-imported receipts, drawer entries &amp; shifts…
                </div>
              )}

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
                          Ready to import: {auditDiff.newReceipts.length} new sales orders, {auditDiff.newDrawerOps.length} new drawer ops,{' '}
                          {auditDiff.newSummaries.length} Z-Read shifts
                          {activeCarryoversCount > 0 ? `, ${activeCarryoversCount} ADJ carryover` : ''}.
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

                  {auditDiff.carryoversToPost.length > 0 && (
                    <label className="flex items-start gap-2 rounded-xl border border-indigo-200 bg-indigo-50/70 px-3 py-2 text-[11px] text-indigo-900 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={includeCarryovers}
                        onChange={(e) => void handleToggleCarryovers(e.target.checked)}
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
        <div className="flex items-center justify-end gap-2 px-6 py-4 border-t border-slate-200 bg-slate-50 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100"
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
                ? 'Importing to Database…'
                : auditDiff && totalNewCount === 0
                  ? 'Already Up to Date'
                  : 'Confirm & Import Records'}
            </span>
          </button>
        </div>
      </div>
    </div>
  )
}
