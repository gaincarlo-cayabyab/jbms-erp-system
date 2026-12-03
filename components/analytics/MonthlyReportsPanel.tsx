'use client'

import { useState } from 'react'
import Link from 'next/link'
import { FileSpreadsheet, Printer, CheckCircle2, AlertTriangle, Users } from 'lucide-react'
import { PesoIcon } from '@/components/ui/peso-icon'
import type { MonthlyCashflowAnalytics } from '@/lib/cashflow/analytics'
import type { SalesOrder } from '@/types/sales'
import TablePagination from '@/components/ui/table-pagination'
import { cn } from '@/lib/utils'

const REPORT_PAGE_SIZE = 10

const PHP = (n: number) =>
  new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency: 'PHP',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(n)

export default function MonthlyReportsPanel({
  analytics,
  onCollectBalance,
}: {
  analytics: MonthlyCashflowAnalytics
  onCollectBalance?: (order: SalesOrder) => void
}) {
  const [reportTab, setReportTab] = useState<'statement' | 'zread' | 'subcontractors' | 'ar'>('statement')
  const [zreadPage, setZreadPage] = useState(1)
  const [arPage, setArPage] = useState(1)
  const { kpis, dailyZReadRows, expenseBreakdown, subcontractorLedger, unpaidOrders, periodLabel } = analytics
  const pagedZRead = dailyZReadRows.slice((zreadPage - 1) * REPORT_PAGE_SIZE, zreadPage * REPORT_PAGE_SIZE)
  const pagedUnpaid = unpaidOrders.slice((arPage - 1) * REPORT_PAGE_SIZE, arPage * REPORT_PAGE_SIZE)

  const handleExportZReadCsv = () => {
    const headers = [
      'Date',
      'Opening Cash',
      'POS Sales In',
      'Bank Withdrawals / Other In',
      'True Operating Costs',
      'Net Bank Transfer',
      'Owner Draws',
      'Actual Closing',
      'Variance',
    ]
    const rows = dailyZReadRows.map((r) => [
      r.date,
      r.opening.toFixed(2),
      r.posIn.toFixed(2),
      r.otherIn.toFixed(2),
      r.operatingOut.toFixed(2),
      r.bankNet.toFixed(2),
      r.ownerDraw.toFixed(2),
      r.closing.toFixed(2),
      r.variance.toFixed(2),
    ])
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n')
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `japa_monthly_cashflow_${periodLabel.replace(/\s+/g, '_').toLowerCase()}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs overflow-hidden">
      {/* Header & Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/70 px-5 py-3.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'statement', label: '1. Monthly Cashflow Statement' },
            { id: 'zread', label: `2. Daily Z-Read (${dailyZReadRows.length})` },
            { id: 'subcontractors', label: `3. Sewers & Expense Ledger` },
            { id: 'ar', label: `4. Unpaid Balances (${unpaidOrders.length})` },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setReportTab(t.id as typeof reportTab)}
              className={cn(
                'rounded-xl px-3 py-1.5 text-xs font-bold transition-all',
                reportTab === t.id
                  ? 'bg-indigo-600 text-white shadow-2xs'
                  : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
              )}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 print:hidden">
          <button
            type="button"
            onClick={handleExportZReadCsv}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 transition"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />
            <span>Download CSV</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-700 hover:bg-indigo-100 transition"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>Print Report</span>
          </button>
        </div>
      </div>

      {/* Tab 1: Executive Cashflow Statement */}
      {reportTab === 'statement' && (
        <div className="p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h4 className="text-base font-black text-slate-900">
                Monthly Cashflow &amp; Profit Statement — {periodLabel}
              </h4>
              <p className="text-xs text-slate-500">
                Clearly separates Operating Profit from BDO Bank Transfers and Owner Draws
              </p>
            </div>
            <span className="rounded-full bg-emerald-100 border border-emerald-200 px-3 py-1 text-xs font-extrabold text-emerald-800">
              Operating Cash Margin: {kpis.operatingMarginPct}%
            </span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-2xl border border-slate-200 overflow-hidden">
              <div className="bg-slate-50 px-4 py-2.5 border-b border-slate-200 text-xs font-bold uppercase tracking-wider text-slate-600">
                A. Operating Cash Performance (The Business)
              </div>
              <div className="divide-y divide-slate-100 text-sm">
                <div className="flex justify-between px-4 py-2.5">
                  <span className="text-slate-600">POS Counter Sales &amp; Receipts</span>
                  <span className="font-bold text-emerald-700 tabular-nums">+{PHP(kpis.posCashRevenue)}</span>
                </div>
                <div className="flex justify-between px-4 py-2.5">
                  <span className="text-slate-600">Downpayment Settlements &amp; Other Cash In</span>
                  <span className="font-bold text-emerald-700 tabular-nums">
                    +{PHP(Math.max(0, kpis.storeRevenue - kpis.posCashRevenue))}
                  </span>
                </div>
                <div className="flex justify-between px-4 py-2.5 bg-emerald-50/40 font-bold">
                  <span className="text-slate-900">Total Store Operating Inflows</span>
                  <span className="text-emerald-800 tabular-nums">{PHP(kpis.storeRevenue)}</span>
                </div>
                {expenseBreakdown.map((cat) => (
                  <div key={cat.category} className="flex justify-between px-4 py-2 text-xs">
                    <span className="text-slate-600">
                      - {cat.category} <span className="text-slate-400">({cat.count} tx)</span>
                    </span>
                    <span className="font-semibold text-rose-700 tabular-nums">-{PHP(cat.amount)}</span>
                  </div>
                ))}
                <div className="flex justify-between px-4 py-3 bg-indigo-50/70 font-black">
                  <span className="text-indigo-950">= Net Store Operating Surplus (Profit)</span>
                  <span
                    className={cn(
                      'tabular-nums',
                      kpis.netOperatingProfit >= 0 ? 'text-indigo-800' : 'text-rose-700'
                    )}
                  >
                    {kpis.netOperatingProfit >= 0 ? '+' : ''}
                    {PHP(kpis.netOperatingProfit)}
                  </span>
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 overflow-hidden h-fit">
              <div className="bg-slate-50 px-4 py-2.5 border-b border-slate-200 text-xs font-bold uppercase tracking-wider text-slate-600">
                B. Where the Surplus Went (Treasury &amp; Owner Reconciliation)
              </div>
              <div className="divide-y divide-slate-100 text-sm">
                <div className="flex justify-between px-4 py-2.5">
                  <span className="text-slate-600">Deposited to BDO / Corporate Banks</span>
                  <span className="font-bold text-blue-700 tabular-nums">-{PHP(kpis.bankDepositsOut)}</span>
                </div>
                <div className="flex justify-between px-4 py-2.5">
                  <span className="text-slate-600">Cash Pulled Back from Bank / USD Exchange</span>
                  <span className="font-bold text-teal-700 tabular-nums">+{PHP(kpis.bankWithdrawalsIn)}</span>
                </div>
                <div className="flex justify-between px-4 py-2.5 bg-blue-50/40 font-semibold">
                  <span className="text-slate-800">Net Cash Transferred to Bank Accounts</span>
                  <span className="text-blue-800 tabular-nums">-{PHP(kpis.bankNetOut)}</span>
                </div>
                <div className="flex justify-between px-4 py-2.5">
                  <span className="text-slate-600">Owner / Executive Draws &amp; Personal Bills</span>
                  <span className="font-bold text-violet-700 tabular-nums">-{PHP(kpis.ownerDraws)}</span>
                </div>
                <div className="flex justify-between px-4 py-2.5">
                  <span className="text-slate-600">Open Customer Receivables (Collectible AR)</span>
                  <span className="font-bold text-amber-700 tabular-nums">{PHP(kpis.accountsReceivable)}</span>
                </div>
                <div className="flex justify-between px-4 py-3 bg-indigo-50 border-t border-indigo-200 text-indigo-950 font-black">
                  <span>Current Cash Liquidity (All Accounts)</span>
                  <span className="tabular-nums">{PHP(kpis.totalLiquidCash)}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab 2: Daily Z-Read Summary Table */}
      {reportTab === 'zread' && (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3 text-right">Opening</th>
                <th className="px-4 py-3 text-right">POS Sales In</th>
                <th className="px-4 py-3 text-right">Bank Cash In</th>
                <th className="px-4 py-3 text-right">Store OpEx Out</th>
                <th className="px-4 py-3 text-right">Net BDO Bank</th>
                <th className="px-4 py-3 text-right">Owner Draws</th>
                <th className="px-4 py-3 text-right">Closing</th>
                <th className="px-4 py-3 text-right">Variance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pagedZRead.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-10 text-center text-slate-400">
                    No daily records in {periodLabel}.
                  </td>
                </tr>
              ) : (
                pagedZRead.map((row) => (
                  <tr key={row.date} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2.5 font-mono font-bold text-slate-800">{row.date}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-slate-600">{PHP(row.opening)}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums font-bold text-emerald-700">+{PHP(row.posIn)}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-teal-700">+{PHP(row.otherIn)}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums font-semibold text-rose-700">-{PHP(row.operatingOut)}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-blue-700">{PHP(row.bankNet)}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-violet-700">-{PHP(row.ownerDraw)}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums font-black text-slate-900">{PHP(row.closing)}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">
                      <span
                        className={cn(
                          'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold',
                          Math.abs(row.variance) < 1
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-amber-50 text-amber-800'
                        )}
                      >
                        {Math.abs(row.variance) < 1 ? <CheckCircle2 className="h-3 w-3" /> : <AlertTriangle className="h-3 w-3" />}
                        {PHP(row.variance)}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
          <TablePagination
            currentPage={zreadPage}
            totalItems={dailyZReadRows.length}
            pageSize={REPORT_PAGE_SIZE}
            onPageChange={setZreadPage}
            itemLabel="days"
          />
        </div>
      )}

      {/* Tab 3: Subcontractor (Sewer) & Category Expense Breakdown */}
      {reportTab === 'subcontractors' && (
        <div className="p-5 grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div>
            <h5 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2 flex items-center gap-1.5">
              <Users className="h-3.5 w-3.5 text-indigo-600" />
              Subcontractor / Sewer Payouts ({subcontractorLedger.length})
            </h5>
            <div className="rounded-xl border border-slate-200 divide-y divide-slate-100">
              {subcontractorLedger.length === 0 ? (
                <p className="p-6 text-center text-xs text-slate-400">No subcontractor payouts logged in {periodLabel}.</p>
              ) : (
                subcontractorLedger.map((s) => (
                  <div key={s.payee} className="flex items-center justify-between px-4 py-2.5 text-xs">
                    <div>
                      <Link
                        href={`/purchasing?type=subcon&search=${encodeURIComponent(s.payee)}`}
                        className="font-bold text-indigo-700 hover:underline"
                      >
                        {s.payee} →
                      </Link>
                      <p className="text-[10px] text-slate-400">{s.count} payment(s) · Last: {s.lastDate}</p>
                    </div>
                    <span className="font-black text-rose-700 tabular-nums">{PHP(s.amount)}</span>
                  </div>
                ))
              )}
            </div>
          </div>

          <div>
            <h5 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2 flex items-center gap-1.5">
              <PesoIcon className="h-3.5 w-3.5 text-rose-600" />
              All Expense Categories ({expenseBreakdown.length})
            </h5>
            <div className="rounded-xl border border-slate-200 divide-y divide-slate-100">
              {expenseBreakdown.map((c) => (
                <div key={c.category} className="flex items-center justify-between px-4 py-2.5 text-xs">
                  <div>
                    <p className="font-bold text-slate-900">{c.category}</p>
                    <p className="text-[10px] text-slate-400">{c.count} entries · {c.pct.toFixed(1)}% of Store OpEx</p>
                  </div>
                  <span className="font-black text-slate-900 tabular-nums">{PHP(c.amount)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Tab 4: Unpaid AR & Downpayments */}
      {reportTab === 'ar' && (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3">Order #</th>
                <th className="px-4 py-3">Customer / Reference</th>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3 text-right">Order Total</th>
                <th className="px-4 py-3 text-right">Paid So Far</th>
                <th className="px-4 py-3 text-right">Balance Due</th>
                {onCollectBalance && <th className="px-4 py-3 text-right">Action</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pagedUnpaid.length === 0 ? (
                <tr>
                  <td colSpan={onCollectBalance ? 7 : 6} className="px-4 py-10 text-center text-slate-400">
                    All customer orders are fully settled — zero open balances!
                  </td>
                </tr>
              ) : (
                pagedUnpaid.map((o) => {
                  const due = o.balance_due !== undefined && o.balance_due !== null
                    ? Number(o.balance_due)
                    : Math.max(0, Number(o.total_amount) - Number(o.amount_paid || 0))
                  return (
                    <tr key={o.id} className="hover:bg-amber-50/40">
                      <td className="px-4 py-2.5 font-mono font-bold">
                        <Link
                          href={`/sales?search=${encodeURIComponent(o.order_number)}`}
                          className="text-indigo-700 hover:underline"
                        >
                          {o.order_number}
                        </Link>
                      </td>
                      <td className="px-4 py-2.5 font-semibold text-slate-800">
                        {o.customers?.name || o.recipient_name ? (
                          <Link
                            href={`/customers?search=${encodeURIComponent(o.customers?.name || o.recipient_name || '')}`}
                            className="hover:text-indigo-700 hover:underline"
                          >
                            {o.customers?.name || o.recipient_name}
                          </Link>
                        ) : (
                          'Client'
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-slate-500">{new Date(o.created_at).toLocaleDateString()}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{PHP(Number(o.total_amount) || 0)}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-emerald-700 font-semibold">
                        {PHP(Number(o.amount_paid) || 0)}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums font-black text-rose-700">{PHP(due)}</td>
                      {onCollectBalance && (
                        <td className="px-4 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => onCollectBalance(o)}
                            className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-700 transition"
                          >
                            Collect Balance
                          </button>
                        </td>
                      )}
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
          <TablePagination
            currentPage={arPage}
            totalItems={unpaidOrders.length}
            pageSize={REPORT_PAGE_SIZE}
            onPageChange={setArPage}
            itemLabel="unpaid orders"
          />
        </div>
      )}
    </div>
  )
}
