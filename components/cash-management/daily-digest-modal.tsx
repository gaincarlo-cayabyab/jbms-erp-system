'use client'

import { useState, useEffect, useCallback } from 'react'
import { toast } from 'sonner'
import { X, Copy, Printer, CheckCircle2, Loader2, ClipboardList, Calendar } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'

interface Props {
  isOpen: boolean
  branchId: string
  onClose: () => void
}

interface DigestData {
  date: string
  branchLabel: string
  openingBalance: number | null
  actualClose: number | null
  variance: number | null
  cashSales: number
  gcashSales: number
  bdoSales: number
  chequeSales: number
  totalSales: number
  orderCount: number
  opsIn: number
  opsOut: number
  bdoDeposits: number
  ownerDraws: number
  ownerDrawBreakdown: Array<{ person: string; amt: number }>
  topItems: Array<{ name: string; qty: number; rev: number }>
  outflowBreakdown: Array<{ cat: string; amt: number }>
  drawerCurrentBalance: number
}

const PHP = (n: number) =>
  new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', minimumFractionDigits: 2 }).format(n)

function phtToday(): string {
  return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10)
}

export default function DailyDigestModal({ isOpen, branchId, onClose }: Props) {
  const [date, setDate] = useState(phtToday())
  const [loading, setLoading] = useState(false)
  const [digest, setDigest] = useState<DigestData | null>(null)
  const [copied, setCopied] = useState(false)

  const cleanBranch = branchId.toLowerCase().includes('manila') ? 'manila_branch' : 'dagupan_main'
  const branchLabel = cleanBranch === 'manila_branch' ? 'JAPA Manila' : 'JAPA Dagupan (Main Branch)'

  const loadDigest = useCallback(async (targetDate: string) => {
    setLoading(true)
    setCopied(false)
    try {
      const supabase = createClient()
      const startIso = `${targetDate}T00:00:00+08:00`
      const endIso = `${targetDate}T23:59:59+08:00`

      const [accRes, catRes, txRes, ordRes, recRes] = await Promise.all([
        supabase
          .from('cash_accounts')
          .select('id, account_type, current_balance')
          .eq('branch_id', cleanBranch)
          .eq('is_archived', false),
        supabase.from('cash_categories').select('id, category_name'),
        supabase
          .from('cash_transactions')
          .select('flow_type, accounting_bucket, amount, payment_method, category_id, source_module, status, payee_or_payer, notes')
          .eq('branch_id', cleanBranch)
          .eq('status', 'completed')
          .gte('created_at', startIso)
          .lte('created_at', endIso)
          .limit(2000),
        supabase
          .from('sales_orders')
          .select('id, total_amount, order_status, items:sales_order_items(item_name, quantity, subtotal)')
          .eq('branch', branchLabel)
          .neq('order_status', 'Cancelled')
          .gte('created_at', startIso)
          .lte('created_at', endIso)
          .limit(1000),
        supabase
          .from('cash_reconciliations')
          .select('opening_balance, actual_amount, variance')
          .eq('branch_id', cleanBranch)
          .gte('shift_opened_at', startIso)
          .lte('shift_opened_at', endIso)
          .order('shift_opened_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
      ])

      const catMap = new Map((catRes.data || []).map((c) => [c.id, c.category_name]))
      const drawerAcc = (accRes.data || []).find((a) => a.account_type === 'cash_drawer')

      let cashSales = 0
      let gcashSales = 0
      let bdoSales = 0
      let chequeSales = 0
      let opsIn = 0
      let opsOut = 0
      let bdoDeposits = 0
      let ownerDraws = 0
      const catTotals = new Map<string, number>()
      const drawByPerson = new Map<string, number>()

      for (const tx of txRes.data || []) {
        const amt = Number(tx.amount || 0)
        const catName = catMap.get(tx.category_id) || 'Other'
        if (tx.source_module === 'pos' && tx.flow_type === 'inflow') {
          if (tx.payment_method === 'cash') cashSales += amt
          else if (tx.payment_method === 'ewallet') gcashSales += amt
          else if (tx.payment_method === 'check') chequeSales += amt
          else bdoSales += amt
        } else if (tx.flow_type === 'inflow') {
          if (!/^ADJ-/i.test(tx.notes || '')) opsIn += amt
        } else {
          if (tx.accounting_bucket === 'owner_draw') {
            ownerDraws += amt
            const person = String(tx.payee_or_payer || 'Belinda Dee (CEO)').trim() || 'Belinda Dee (CEO)'
            drawByPerson.set(person, (drawByPerson.get(person) || 0) + amt)
          } else if (catName === 'BDO Bank Deposit Out') bdoDeposits += amt
          else opsOut += amt
          catTotals.set(catName, (catTotals.get(catName) || 0) + amt)
        }
      }

      const itemTotals = new Map<string, { name: string; qty: number; rev: number }>()
      for (const o of ordRes.data || []) {
        const lineItems = (o.items as Array<{ item_name: string; quantity: number; subtotal: number }>) || []
        for (const it of lineItems) {
          const k = String(it.item_name || 'Item').trim()
          const cur = itemTotals.get(k) || { name: k, qty: 0, rev: 0 }
          cur.qty += Number(it.quantity || 0)
          cur.rev += Number(it.subtotal || 0)
          itemTotals.set(k, cur)
        }
      }

      setDigest({
        date: targetDate,
        branchLabel,
        openingBalance: recRes.data ? Number(recRes.data.opening_balance) : null,
        actualClose: recRes.data ? Number(recRes.data.actual_amount) : null,
        variance: recRes.data ? Number(recRes.data.variance) : null,
        cashSales,
        gcashSales,
        bdoSales,
        chequeSales,
        totalSales: cashSales + gcashSales + bdoSales + chequeSales,
        orderCount: (ordRes.data || []).length,
        opsIn,
        opsOut,
        bdoDeposits,
        ownerDraws,
        ownerDrawBreakdown: Array.from(drawByPerson.entries())
          .map(([person, amt]) => ({ person, amt }))
          .sort((a, b) => b.amt - a.amt),
        topItems: Array.from(itemTotals.values())
          .sort((a, b) => b.rev - a.rev)
          .slice(0, 5),
        outflowBreakdown: Array.from(catTotals.entries())
          .map(([cat, amt]) => ({ cat, amt }))
          .sort((a, b) => b.amt - a.amt),
        drawerCurrentBalance: Number(drawerAcc?.current_balance || 0),
      })
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to build daily closing digest')
    } finally {
      setLoading(false)
    }
  }, [cleanBranch, branchLabel])

  useEffect(() => {
    if (!isOpen) return
    let active = true
    const timer = window.setTimeout(() => {
      if (active) void loadDigest(date)
    }, 0)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [isOpen, date, loadDigest])

  if (!isOpen) return null

  const buildPlainText = () => {
    if (!digest) return ''
    const lines = [
      `JAPA ERP — DAILY CLOSING DIGEST`,
      `Branch: ${digest.branchLabel}`,
      `Date: ${digest.date}`,
      `────────────────────────`,
      `SALES SUMMARY (${digest.orderCount} receipts)`,
      `• Cash Sales:  ${PHP(digest.cashSales)}`,
      `• GCash:       ${PHP(digest.gcashSales)}`,
      `• BDO/Bank:    ${PHP(digest.bdoSales)}`,
      `• Cheque:      ${PHP(digest.chequeSales)}`,
      `• TOTAL SALES: ${PHP(digest.totalSales)}`,
      ``,
      `DRAWER & TREASURY`,
      `• Opening Float:  ${digest.openingBalance !== null ? PHP(digest.openingBalance) : 'Open / N/A'}`,
      `• Drawer Ops In:  +${PHP(digest.opsIn)}`,
      `• Store OpEx Out: -${PHP(digest.opsOut)}`,
      `• BDO Deposits:   -${PHP(digest.bdoDeposits)}`,
      `• Owner Draws:    -${PHP(digest.ownerDraws)}`,
      `• Physical Close: ${digest.actualClose !== null ? PHP(digest.actualClose) : `OPEN (Live: ${PHP(digest.drawerCurrentBalance)})`}`,
      `• Z-Read Var:     ${digest.variance !== null ? `${PHP(digest.variance)}${Math.abs(digest.variance) < 0.01 ? ' ✓' : ' !'}` : 'Pending close'}`,
    ]
    if (digest.ownerDrawBreakdown.length > 0) {
      lines.push(``, `OWNER & FAMILY DRAWS`)
      digest.ownerDrawBreakdown.forEach((d) => lines.push(`• ${d.person}: ${PHP(d.amt)}`))
    }
    if (digest.topItems.length > 0) {
      lines.push(``, `TOP SOLD ITEMS`)
      digest.topItems.forEach((it, idx) => lines.push(`${idx + 1}. ${it.name} (${it.qty}x) — ${PHP(it.rev)}`))
    }
    return lines.join('\n')
  }

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(buildPlainText())
      setCopied(true)
      toast.success('Copied! Ready to paste into Messenger or Viber.')
    } catch {
      toast.error('Clipboard blocked — please copy manually from the text box.')
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs">
      <div className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-3xl bg-white border border-slate-200 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50 shrink-0">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-100 text-sky-700">
              <ClipboardList className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-black text-slate-900">Daily Owner Closing Digest</h3>
              <p className="text-xs text-slate-500">Compare nightly with QashierHQ email report &amp; paste straight to Messenger/Viber</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200/70">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 px-6 py-3 border-b border-slate-100 bg-white shrink-0">
          <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-700">
            <Calendar className="h-4 w-4 text-sky-600" />
            <span>Shift Date:</span>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-semibold"
            />
          </label>
          <span className="rounded-full bg-indigo-50 border border-indigo-200 px-2.5 py-0.5 text-[11px] font-bold text-indigo-800">
            {branchLabel}
          </span>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {loading ? (
            <div className="flex items-center justify-center py-12 gap-2 text-xs text-slate-500">
              <Loader2 className="h-5 w-5 animate-spin text-sky-600" />
              Building closing digest for {date}…
            </div>
          ) : digest ? (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs tabular-nums">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-2.5">
                  <p className="text-[10px] font-bold text-emerald-700 uppercase">Total Sales</p>
                  <p className="text-sm font-black text-slate-900 mt-0.5">{PHP(digest.totalSales)}</p>
                  <p className="text-[10px] text-emerald-700">{digest.orderCount} receipts</p>
                </div>
                <div className="rounded-xl border border-rose-200 bg-rose-50/60 p-2.5">
                  <p className="text-[10px] font-bold text-rose-700 uppercase">OpEx Out</p>
                  <p className="text-sm font-black text-slate-900 mt-0.5">{PHP(digest.opsOut)}</p>
                  <p className="text-[10px] text-rose-700">Operating costs</p>
                </div>
                <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-2.5">
                  <p className="text-[10px] font-bold text-blue-700 uppercase">BDO Deposits</p>
                  <p className="text-sm font-black text-slate-900 mt-0.5">{PHP(digest.bdoDeposits)}</p>
                  <p className="text-[10px] text-blue-700">Treasury transfers</p>
                </div>
                <div className="rounded-xl border border-violet-200 bg-violet-50/60 p-2.5">
                  <p className="text-[10px] font-bold text-violet-700 uppercase">Owner Draws</p>
                  <p className="text-sm font-black text-slate-900 mt-0.5">{PHP(digest.ownerDraws)}</p>
                  <p className="text-[10px] text-violet-700">Withdrawals</p>
                </div>
              </div>

              {digest.ownerDrawBreakdown.length > 0 && (
                <div className="rounded-2xl border border-violet-200 bg-violet-50/50 p-3 space-y-1.5 text-xs">
                  <p className="text-[10px] font-black uppercase tracking-wider text-violet-800">
                    Owner &amp; Family Draws Breakdown
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {digest.ownerDrawBreakdown.map((d) => (
                      <span
                        key={d.person}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-white border border-violet-200 px-2.5 py-1 text-[11px] font-bold text-slate-800 tabular-nums"
                      >
                        <span>{d.person}:</span>
                        <span className="text-violet-700">{PHP(d.amt)}</span>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <pre className="rounded-2xl border border-slate-200 bg-slate-950 text-emerald-100 p-4 text-[11px] leading-relaxed font-mono whitespace-pre-wrap overflow-x-auto">
                {buildPlainText()}
              </pre>
            </>
          ) : null}
        </div>

        <div className="flex items-center justify-end gap-2 px-6 py-4 border-t border-slate-200 bg-slate-50 shrink-0">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>Print</span>
          </button>
          <button
            type="button"
            disabled={!digest}
            onClick={() => void handleCopy()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2 text-xs font-bold text-white hover:bg-sky-700 disabled:bg-slate-300 shadow-sm"
          >
            {copied ? <CheckCircle2 className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            <span>{copied ? 'Copied!' : 'Copy for Messenger / Viber'}</span>
          </button>
        </div>
      </div>
    </div>
  )
}
