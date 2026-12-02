'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { Upload, X, FileSpreadsheet, CheckCircle2, AlertCircle, Loader2, Sparkles } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { parsePosCashCsv, type ParsedCashCsvResult } from '@/lib/cashflow/csv-importer'
import { cn } from '@/lib/utils'

interface Props {
  isOpen: boolean
  branchId: string
  drawerAccountId?: string
  onClose: () => void
  onSuccess: () => void
}

const PHP = (n: number) =>
  new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', minimumFractionDigits: 2 }).format(n)

export default function CsvImportModal({ isOpen, branchId, drawerAccountId, onClose, onSuccess }: Props) {
  const [fileName, setFileName] = useState('')
  const [parsed, setParsed] = useState<ParsedCashCsvResult | null>(null)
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

      // 1. Resolve cash drawer & categories
      let targetDrawerId = drawerAccountId
      if (!targetDrawerId) {
        const { data: drw } = await supabase
          .from('cash_accounts')
          .select('id')
          .eq('branch_id', cleanBranch)
          .eq('account_type', 'cash_drawer')
          .eq('is_archived', false)
          .limit(1)
          .maybeSingle()
        targetDrawerId = drw?.id
      }
      if (!targetDrawerId) throw new Error('Target Cash Drawer account not found.')

      const { data: cats } = await supabase
        .from('cash_categories')
        .select('id, category_name, flow_type, accounting_bucket')
      const catMap = new Map((cats || []).map((c) => [c.category_name, c]))

      // 2. Insert POS Receipts into sales_orders & cash_transactions
      const validReceipts = parsed.posReceipts.filter((r) => !r.voided && r.cashAmount > 0)
      const orderMap = new Map<number, string>()
      for (let i = 0; i < validReceipts.length; i += 60) {
        const chunk = validReceipts.slice(i, i + 60)
        const orderPayload = chunk.map((r, idx) => ({
          order_number: `${importTag}-RCPT-${String(i + idx + 1).padStart(4, '0')}`,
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
        }))

        const { data: createdOrders, error: ordErr } = await supabase
          .from('sales_orders')
          .insert(orderPayload)
          .select('id')
        if (ordErr) throw new Error(ordErr.message)
        ;(createdOrders || []).forEach((o, idx) => orderMap.set(chunk[idx].rowIndex, o.id))
      }

      // 3. Build cash_transactions
      const posCat = catMap.get('POS Retail Sales')
      const txPayload: Array<Record<string, unknown>> = []

      validReceipts.forEach((r, idx) => {
        if (!posCat) return
        txPayload.push({
          transaction_no: `${importTag}-S-${String(idx + 1).padStart(4, '0')}`,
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
          reference_no: `${importTag}-RCPT-${String(idx + 1).padStart(4, '0')}`,
          source_module: 'pos',
          status: 'completed',
          payee_or_payer: r.summary,
          notes: `[${importTag}] POS Receipt: ${r.summary}`,
          created_at: r.isoTimestamp,
        })
      })

      let drwIdx = 0
      for (const entry of parsed.drawerEntries) {
        if (entry.entryKind !== 'transaction') continue
        const absAmt = Math.abs(entry.amount)
        if (absAmt <= 0) continue
        drwIdx++
        const cat =
          catMap.get(entry.categoryName) ||
          catMap.get(entry.flowType === 'inflow' ? 'Miscellaneous Inflow' : 'Other Store Expenses')
        if (!cat) continue
        txPayload.push({
          transaction_no: `${importTag}-D-${String(drwIdx).padStart(4, '0')}`,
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

      // 4. Insert Daily Z-Read cash_reconciliations
      if (parsed.dailySummaries.length > 0) {
        const recPayload = parsed.dailySummaries.map((d) => ({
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
        await supabase.from('cash_reconciliations').insert(recPayload)
      }

      toast.success(`Imported ${validReceipts.length} POS receipts & ${drwIdx} cash entries into ${branchLabel}!`)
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

              <div className="flex items-center justify-between text-[11px] text-slate-600 pt-1 border-t border-slate-200">
                <span className="flex items-center gap-1 text-emerald-700 font-semibold">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {parsed.dailySummaries.length} Daily Z-Read shifts detected
                </span>
                <span className="flex items-center gap-1 text-amber-700">
                  <AlertCircle className="h-3.5 w-3.5" />
                  {parsed.totals.voidedReceiptsCount} voided receipts excluded automatically
                </span>
              </div>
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
            disabled={!parsed || importing}
            onClick={handleImport}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white transition',
              !parsed || importing
                ? 'bg-slate-300 cursor-not-allowed'
                : 'bg-emerald-600 hover:bg-emerald-700 shadow-sm'
            )}
          >
            {importing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
            <span>{importing ? 'Importing to Database…' : 'Confirm & Import Records'}</span>
          </button>
        </div>
      </div>
    </div>
  )
}
