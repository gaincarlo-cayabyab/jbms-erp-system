'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { Upload, X, FileSpreadsheet, CheckCircle2, AlertCircle, Loader2, Sparkles, ShieldCheck } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import {
  parsePosCashCsv,
  type DailyZReadSummary,
  type ParsedCashCsvResult,
  type ParsedDrawerEntry,
  type ParsedPosReceipt,
} from '@/lib/cashflow/csv-importer'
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
  newReceipts: ParsedPosReceipt[]
  skippedReceiptsCount: number
  newDrawerOps: ParsedDrawerEntry[]
  skippedOpsCount: number
  newSummaries: DailyZReadSummary[]
  skippedShiftsCount: number
}

const PHP = (n: number) =>
  new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', minimumFractionDigits: 2 }).format(n)

function epochSecKey(isoStr: string): string {
  const ms = Date.parse(isoStr)
  return Number.isNaN(ms) ? isoStr : String(Math.floor(ms / 1000))
}

function phtDateKey(isoStr: string): string {
  const ms = Date.parse(isoStr)
  if (Number.isNaN(ms)) return ''
  return new Date(ms + 8 * 3600 * 1000).toISOString().slice(0, 10)
}

async function resolveTargetDrawerId(
  supabase: ReturnType<typeof createClient>,
  cleanBranch: string,
  drawerAccountId?: string
): Promise<string> {
  if (drawerAccountId) return drawerAccountId
  const { data: drw } = await supabase
    .from('cash_accounts')
    .select('id')
    .eq('branch_id', cleanBranch)
    .eq('account_type', 'cash_drawer')
    .eq('is_archived', false)
    .limit(1)
    .maybeSingle()
  if (!drw?.id) throw new Error('Target Cash Drawer account not found.')
  return drw.id
}

async function computeCsvImportDiff(
  supabase: ReturnType<typeof createClient>,
  res: ParsedCashCsvResult,
  cleanBranch: string,
  branchLabel: string,
  drawerAccountId?: string
): Promise<DuplicateAuditResult> {
  const targetDrawerId = await resolveTargetDrawerId(supabase, cleanBranch, drawerAccountId)

  const allDates = [
    ...res.drawerEntries.map((d) => d.date),
    ...res.posReceipts.map((r) => r.date),
  ].sort()

  const validReceipts = res.posReceipts.filter((r) => !r.voided && r.cashAmount > 0)
  const validOps = res.drawerEntries.filter((e) => e.entryKind === 'transaction' && Math.abs(e.amount) > 0)
  const closedDays = new Set(res.drawerEntries.filter((e) => e.entryKind === 'closing_balance').map((e) => e.date))
  const closedSummaries = res.dailySummaries.filter((d) => closedDays.has(d.date))

  if (allDates.length === 0) {
    return {
      targetDrawerId,
      newReceipts: validReceipts,
      skippedReceiptsCount: 0,
      newDrawerOps: validOps,
      skippedOpsCount: 0,
      newSummaries: closedSummaries,
      skippedShiftsCount: 0,
    }
  }

  const minIso = `${allDates[0]}T00:00:00+08:00`
  const maxIso = `${allDates[allDates.length - 1]}T23:59:59+08:00`

  const [{ data: existingOrders }, { data: existingTx }, { data: existingRecons }] = await Promise.all([
    supabase
      .from('sales_orders')
      .select('tracking_number, total_amount, created_at')
      .eq('branch', branchLabel)
      .gte('created_at', minIso)
      .lte('created_at', maxIso)
      .limit(5000),
    supabase
      .from('cash_transactions')
      .select('reference_no, flow_type, amount, created_at')
      .eq('cash_account_id', targetDrawerId)
      .gte('created_at', minIso)
      .lte('created_at', maxIso)
      .limit(5000),
    supabase
      .from('cash_reconciliations')
      .select('shift_opened_at')
      .eq('cash_account_id', targetDrawerId)
      .gte('shift_opened_at', minIso)
      .lte('shift_opened_at', maxIso)
      .limit(500),
  ])

  const seenTracking = new Set<string>()
  const seenOrderFp = new Set<string>()
  for (const o of existingOrders || []) {
    if (o.tracking_number) seenTracking.add(String(o.tracking_number).trim())
    seenOrderFp.add(`${epochSecKey(o.created_at)}|${Number(o.total_amount).toFixed(2)}`)
  }

  const seenTxFp = new Set<string>()
  for (const t of existingTx || []) {
    if (t.reference_no) {
      const ref = String(t.reference_no).trim()
      seenTracking.add(ref)
      seenTracking.add(ref.replace(/^POS-/i, ''))
    }
    seenTxFp.add(`${epochSecKey(t.created_at)}|${t.flow_type}|${Number(t.amount).toFixed(2)}`)
  }

  const seenShiftDates = new Set<string>()
  for (const r of existingRecons || []) {
    seenShiftDates.add(phtDateKey(r.shift_opened_at))
  }

  const newReceipts = validReceipts.filter((r) => {
    const sec = epochSecKey(r.isoTimestamp)
    const amt = r.cashAmount.toFixed(2)
    return (
      !seenTracking.has(r.receiptNo) &&
      !seenOrderFp.has(`${sec}|${amt}`) &&
      !seenTxFp.has(`${sec}|inflow|${amt}`)
    )
  })

  const newDrawerOps = validOps.filter((op) => {
    const sec = epochSecKey(op.isoTimestamp)
    const amt = Math.abs(op.amount).toFixed(2)
    return !seenTxFp.has(`${sec}|${op.flowType}|${amt}`)
  })

  const newSummaries = closedSummaries.filter((d) => !seenShiftDates.has(d.date))

  return {
    targetDrawerId,
    newReceipts,
    skippedReceiptsCount: validReceipts.length - newReceipts.length,
    newDrawerOps,
    skippedOpsCount: validOps.length - newDrawerOps.length,
    newSummaries,
    skippedShiftsCount: closedSummaries.length - newSummaries.length,
  }
}

export default function CsvImportModal({ isOpen, branchId, drawerAccountId, onClose, onSuccess }: Props) {
  const [fileName, setFileName] = useState('')
  const [parsed, setParsed] = useState<ParsedCashCsvResult | null>(null)
  const [auditDiff, setAuditDiff] = useState<DuplicateAuditResult | null>(null)
  const [checkingDupes, setCheckingDupes] = useState(false)
  const [importing, setImporting] = useState(false)

  if (!isOpen) return null

  const cleanBranch = branchId.toLowerCase().includes('manila') ? 'manila_branch' : 'dagupan_main'
  const branchLabel = cleanBranch === 'manila_branch' ? 'JAPA Manila' : 'JAPA Dagupan (Main Branch)'

  const handleFile = async (file: File) => {
    try {
      const text = await file.text()
      const res = parsePosCashCsv(text)
      if (res.drawerEntries.length === 0 && res.posReceipts.length === 0) {
        toast.error('No valid Date,Time,Amount or Receipt rows found in that CSV.')
        return
      }
      setFileName(file.name)
      setParsed(res)
      setAuditDiff(null)
      setCheckingDupes(true)
      try {
        const supabase = createClient()
        const diff = await computeCsvImportDiff(supabase, res, cleanBranch, branchLabel, drawerAccountId)
        setAuditDiff(diff)
      } catch (err: unknown) {
        toast.error(err instanceof Error ? err.message : 'Could not scan existing ERP records')
      } finally {
        setCheckingDupes(false)
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to parse CSV')
    }
  }

  const handleImport = async () => {
    if (!parsed) return
    setImporting(true)
    try {
      const supabase = createClient()
      const importTag = `CSV-${Date.now().toString().slice(-6)}`
      const shortBatch = Date.now().toString().slice(-4)

      // 1. Deduplicate against live Supabase state & load categories
      const diff = await computeCsvImportDiff(supabase, parsed, cleanBranch, branchLabel, drawerAccountId)
      setAuditDiff(diff)
      const { targetDrawerId, newReceipts, newDrawerOps, newSummaries, skippedReceiptsCount, skippedOpsCount } = diff

      if (newReceipts.length === 0 && newDrawerOps.length === 0 && newSummaries.length === 0) {
        toast.info('All records in this CSV are already in the ERP. Nothing new to import.')
        return
      }

      const { data: cats } = await supabase
        .from('cash_categories')
        .select('id, category_name, flow_type, accounting_bucket')
      const catMap = new Map((cats || []).map((c) => [c.category_name, c]))

      // 2. Insert only non-duplicate POS Receipts into sales_orders & cash_transactions
      const orderMap = new Map<number, string>()
      for (let i = 0; i < newReceipts.length; i += 60) {
        const chunk = newReceipts.slice(i, i + 60)
        const orderPayload = chunk.map((r, idx) => {
          const hasRealReceipt = /^\d{10,}$/.test(r.receiptNo)
          return {
            order_number: hasRealReceipt
              ? `POS-${r.receiptNo}`
              : `${importTag}-RCPT-${String(i + idx + 1).padStart(4, '0')}`,
            tracking_number: r.receiptNo,
          total_amount: r.cashAmount,
          payment_status: r.isDownpayment ? 'Partial' : 'Paid',
          order_status: r.isDownpayment ? 'Pending' : 'Confirmed',
          branch: branchLabel,
          order_type: 'sale',
          fulfillment_type: r.isDownpayment ? 'pickup' : 'walk_in',
          fulfillment_status: r.isDownpayment ? 'pending_staging' : 'handed_over',
          payment_terms: r.isDownpayment ? 'custom_deposit' : 'full_payment',
          amount_paid: r.cashAmount,
          balance_due: 0,
          recipient_name: r.isDownpayment ? r.summary : 'Walk-in Customer',
          customer_notes: `[${importTag}] ${r.summary}`,
          created_at: r.isoTimestamp,
          }
        })

        const { data: createdOrders, error: ordErr } = await supabase
          .from('sales_orders')
          .insert(orderPayload)
          .select('id')
        if (ordErr) throw new Error(ordErr.message)
        ;(createdOrders || []).forEach((o, idx) => orderMap.set(chunk[idx].rowIndex, o.id))
      }

      // 3. Build cash_transactions for new receipts + new drawer entries only
      const posCat = catMap.get('POS Retail Sales')
      const txPayload: Array<Record<string, unknown>> = []

      newReceipts.forEach((r, idx) => {
        if (!posCat) return
        const hasRealReceipt = /^\d{10,}$/.test(r.receiptNo)
        txPayload.push({
          transaction_no: hasRealReceipt
            ? `POS-${r.receiptNo}`
            : `POS-${r.date.replace(/-/g, '')}-${shortBatch}-${String(idx + 1).padStart(3, '0')}`,
          branch_id: cleanBranch,
          cash_account_id: targetDrawerId,
          category_id: posCat.id,
          flow_type: 'inflow',
          accounting_bucket: 'operating_inflow',
          sales_order_id: orderMap.get(r.rowIndex) || null,
          dispatch_vehicle: null,
          staff_name: 'POS Cashier',
          amount: r.cashAmount,
          payment_method: 'cash',
          reference_no: r.receiptNo,
          source_module: 'pos',
          status: 'completed',
          payee_or_payer: r.summary,
          notes: `[${importTag}] POS Receipt: ${r.summary}`,
          created_at: r.isoTimestamp,
        })
      })

      let drwIdx = 0
      for (const entry of newDrawerOps) {
        const absAmt = Math.abs(entry.amount)
        drwIdx++
        const cat =
          catMap.get(entry.categoryName) ||
          catMap.get(entry.flowType === 'inflow' ? 'Miscellaneous Inflow' : 'Other Store Expenses')
        if (!cat) continue
        txPayload.push({
          transaction_no: `CSH-${entry.date.replace(/-/g, '')}-${shortBatch}-${String(drwIdx).padStart(3, '0')}`,
          branch_id: cleanBranch,
          cash_account_id: targetDrawerId,
          category_id: cat.id,
          flow_type: entry.flowType,
          accounting_bucket: entry.accountingBucket,
          sales_order_id: null,
          dispatch_vehicle: entry.dispatchVehicle || null,
          staff_name: entry.extractedStaff || entry.staff || 'Cashier',
          amount: absAmt,
          payment_method: 'cash',
          reference_no: `${importTag}-D-${drwIdx}`,
          source_module: entry.sourceModule,
          status: 'completed',
          payee_or_payer: entry.extractedStaff || entry.notes || entry.categoryName,
          notes: `[${importTag}] ${entry.notes || entry.categoryName}`,
          created_at: entry.isoTimestamp,
        })
      }

      for (let i = 0; i < txPayload.length; i += 80) {
        const { error: txErr } = await supabase.from('cash_transactions').insert(txPayload.slice(i, i + 80))
        if (txErr) throw new Error(txErr.message)
      }

      // 4. Insert non-duplicate closed Daily Z-Read cash_reconciliations
      if (newSummaries.length > 0) {
        const recPayload = newSummaries.map((d) => ({
          branch_id: cleanBranch,
          cash_account_id: targetDrawerId,
          shift_opened_at: `${d.date}T08:30:00+08:00`,
          shift_closed_at: `${d.date}T19:00:00+08:00`,
          opening_balance: Number(d.openingBalance.toFixed(2)),
          total_inflows: Number((d.posSales + d.otherCashIn + d.bankTransfersIn).toFixed(2)),
          total_outflows: Number((d.operatingOutflows + d.bankDepositsOut + d.ownerDraws).toFixed(2)),
          expected_amount: Number(d.expectedEnding.toFixed(2)),
          actual_amount: Number((d.actualEnding || d.expectedEnding).toFixed(2)),
          variance_reason: `[${importTag}] Imported Z-Read`,
          status: Math.abs(d.variance) > 1 ? 'discrepancy_flagged' : 'approved',
        }))
        const { error: recErr } = await supabase.from('cash_reconciliations').insert(recPayload)
        if (recErr) throw new Error(recErr.message)
      }

      const totalSkipped = skippedReceiptsCount + skippedOpsCount
      toast.success(
        `Imported ${newReceipts.length} receipts & ${drwIdx} cash entries into ${branchLabel}` +
          (totalSkipped > 0 ? ` (${totalSkipped} duplicates skipped)` : '!')
      )
      onSuccess()
      onClose()
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Import failed')
    } finally {
      setImporting(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs">
      <div className="w-full max-w-2xl rounded-3xl bg-white border border-slate-200 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
              <FileSpreadsheet className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-black text-slate-900">Import POS Cash Records CSV</h3>
              <p className="text-xs text-slate-500">Auto-separates Sales, Store OpEx, BDO Bank Deposits &amp; Owner Draws</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200/70">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          <label className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50/70 p-6 cursor-pointer hover:border-indigo-400 hover:bg-indigo-50/30 transition">
            <Upload className="h-8 w-8 text-indigo-600 mb-2" />
            <span className="text-sm font-bold text-slate-800">
              {fileName ? `Loaded: ${fileName}` : 'Choose POS Cash Records (.csv) file'}
            </span>
            <span className="text-xs text-slate-500 mt-1">
              Supports JAPA 2-section exports (Cash In/Out + POS Receipts)
            </span>
            <input
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) handleFile(f)
              }}
            />
          </label>

          {parsed && (
            <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/60 p-4">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-slate-800 flex items-center gap-1.5">
                  <Sparkles className="h-4 w-4 text-indigo-600" />
                  Smart Audit Preview ({parsed.dateRangeLabel})
                </span>
                <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 font-bold text-indigo-800">
                  Target: {branchLabel}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                <div className="rounded-xl bg-white p-2.5 border border-emerald-200">
                  <p className="text-[10px] font-bold text-emerald-700 uppercase">POS Sales ({parsed.totals.validReceiptsCount})</p>
                  <p className="text-sm font-black text-slate-900 mt-0.5">{PHP(parsed.totals.posSalesTotal)}</p>
                </div>
                <div className="rounded-xl bg-white p-2.5 border border-rose-200">
                  <p className="text-[10px] font-bold text-rose-700 uppercase">Store OpEx Out</p>
                  <p className="text-sm font-black text-slate-900 mt-0.5">{PHP(parsed.totals.operatingOutflowsTotal)}</p>
                </div>
                <div className="rounded-xl bg-white p-2.5 border border-blue-200">
                  <p className="text-[10px] font-bold text-blue-700 uppercase">Net BDO Transfers</p>
                  <p className="text-sm font-black text-slate-900 mt-0.5">{PHP(parsed.totals.bankNetOutTotal)}</p>
                </div>
                <div className="rounded-xl bg-white p-2.5 border border-violet-200">
                  <p className="text-[10px] font-bold text-violet-700 uppercase">Owner Draws</p>
                  <p className="text-sm font-black text-slate-900 mt-0.5">{PHP(parsed.totals.ownerDrawsTotal)}</p>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 pt-1 border-t border-slate-200">
                <span className="flex items-center gap-1 text-emerald-700 font-semibold">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {parsed.dailySummaries.length} shifts
                  {parsed.totals.cancelledReversalPairsCount > 0
                    ? ` • ${parsed.totals.cancelledReversalPairsCount} reverse pairs auto-cancelled`
                    : ''}
                </span>
                <span className="flex items-center gap-1 text-amber-700">
                  <AlertCircle className="h-3.5 w-3.5" />
                  {parsed.totals.voidedReceiptsCount} voided receipts excluded automatically
                </span>
              </div>

              {checkingDupes && (
                <div className="flex items-center gap-2 rounded-xl bg-slate-100 px-3 py-2 text-xs text-slate-600">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-600" />
                  Scanning ERP ledger to skip already-imported records…
                </div>
              )}

              {auditDiff && !checkingDupes && (
                <div
                  className={cn(
                    'flex items-start gap-2 rounded-xl border px-3 py-2 text-xs',
                    auditDiff.newReceipts.length + auditDiff.newDrawerOps.length + auditDiff.newSummaries.length === 0
                      ? 'border-amber-200 bg-amber-50 text-amber-900'
                      : 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  )}
                >
                  <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    {auditDiff.newReceipts.length + auditDiff.newDrawerOps.length + auditDiff.newSummaries.length === 0 ? (
                      <p className="font-bold">Already up to date — 0 new entries will be added.</p>
                    ) : (
                      <p className="font-bold">
                        Ready to import: {auditDiff.newReceipts.length} new receipts, {auditDiff.newDrawerOps.length} new drawer entries,{' '}
                        {auditDiff.newSummaries.length} Z-Read shifts.
                      </p>
                    )}
                    {(auditDiff.skippedReceiptsCount > 0 || auditDiff.skippedOpsCount > 0 || auditDiff.skippedShiftsCount > 0) && (
                      <p className="text-[11px] opacity-90">
                        Auto-skipping duplicates already in ERP: {auditDiff.skippedReceiptsCount} receipts, {auditDiff.skippedOpsCount}{' '}
                        drawer entries, {auditDiff.skippedShiftsCount} shifts.
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 px-6 py-4 border-t border-slate-200 bg-slate-50">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={
              !parsed ||
              checkingDupes ||
              importing ||
              (auditDiff !== null &&
                auditDiff.newReceipts.length === 0 &&
                auditDiff.newDrawerOps.length === 0 &&
                auditDiff.newSummaries.length === 0)
            }
            onClick={handleImport}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white transition',
              !parsed ||
                checkingDupes ||
                importing ||
                (auditDiff !== null &&
                  auditDiff.newReceipts.length === 0 &&
                  auditDiff.newDrawerOps.length === 0 &&
                  auditDiff.newSummaries.length === 0)
                ? 'bg-slate-300 cursor-not-allowed'
                : 'bg-emerald-600 hover:bg-emerald-700 shadow-sm'
            )}
          >
            {importing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
            <span>
              {importing
                ? 'Importing to Database…'
                : auditDiff &&
                    auditDiff.newReceipts.length === 0 &&
                    auditDiff.newDrawerOps.length === 0 &&
                    auditDiff.newSummaries.length === 0
                  ? 'Already Up to Date'
                  : 'Confirm & Import Records'}
            </span>
          </button>
        </div>
      </div>
    </div>
  )
}
