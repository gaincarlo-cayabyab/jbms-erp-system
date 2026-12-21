'use client'

import { useState, useEffect, useMemo, useCallback } from 'react'
import Link from 'next/link'
import { ResponsiveContainer, AreaChart, Area } from 'recharts'
import {
  FileBarChart2,
  Calendar,
  Building2,
  ArrowLeftRight,
  Download,
  Printer,
  RefreshCw,
  TrendingUp,
  TrendingDown,
  Sparkles,
  Award,
  Search,
  Wallet,
  ShoppingCart,
  Users,
  Scissors,
  Layers,
  Package,
  X,
  AlertTriangle,
} from 'lucide-react'
import DashboardShell from '@/components/dashboard-shell'
import AiBusinessTeller from './ai-business-teller'
import BusinessReportsCharts from './business-reports-charts'
import TablePagination from '@/components/ui/table-pagination'
import { createClient } from '@/lib/supabase/client'
import { fetchPagedQuery } from '@/lib/supabase/paged-query'
import { getExpenses } from '@/lib/financials/expense-service'
import type { CashAccount, CashReconciliation, CashTransaction } from '@/types/cash'
import type { Expense } from '@/types/financials'
import type { SalesOrder } from '@/types/sales'
import type { PurchaseOrder } from '@/types/purchasing'
import type { ProductItem } from '@/types/inventory'
import type { JobOrder } from '@/types/production'
import {
  addDaysYmd,
  buildBusinessReport,
  exportBusinessReportCsv,
  type BusinessReportConfig,
  type ComparePreset,
  type CustomerDateSample,
  type ReportGranularity,
} from '@/lib/reports/business-reports'
import { cn } from '@/lib/utils'

const PAGE_SIZE = 10

const PHP = (n: number) =>
  new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency: 'PHP',
    maximumFractionDigits: 0,
  }).format(n)

const PHP_DEC = (n: number) =>
  new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency: 'PHP',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(n)

function todayYmdManila(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
}

function DeltaPill({
  diff,
  pct,
  favorableWhenUp = true,
  isPercentMetric = false,
}: {
  diff: number
  pct: number | null
  favorableWhenUp?: boolean | null
  isPercentMetric?: boolean
}) {
  if (Math.abs(diff) < 0.01) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
        No change
      </span>
    )
  }

  const isUp = diff > 0
  const isGood = favorableWhenUp === null ? null : favorableWhenUp ? isUp : !isUp
  const colorClass =
    isGood === null
      ? 'bg-slate-100 text-slate-700'
      : isGood
      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
      : 'bg-rose-50 text-rose-700 border border-rose-200'

  const Icon = isUp ? TrendingUp : TrendingDown
  const formattedDiff = isPercentMetric
    ? `${isUp ? '+' : ''}${diff.toFixed(1)} pts`
    : `${isUp ? '+' : '-'}${PHP(Math.abs(diff))}`

  return (
    <span className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums', colorClass)}>
      <Icon className="h-3 w-3 shrink-0" />
      <span>{formattedDiff}</span>
      {pct !== null && !isPercentMetric && (
        <span className="opacity-80">({isUp ? '+' : ''}{pct}%)</span>
      )}
    </span>
  )
}

export default function BusinessReportsView() {
  const todayStr = useMemo(() => todayYmdManila(), [])

  const [isLoading, setIsLoading] = useState(true)
  const [hasAppliedInitialLatestJump, setHasAppliedInitialLatestJump] = useState(false)

  const [transactions, setTransactions] = useState<CashTransaction[]>([])
  const [accounts, setAccounts] = useState<CashAccount[]>([])
  const [reconciliations, setReconciliations] = useState<CashReconciliation[]>([])
  const [salesOrders, setSalesOrders] = useState<SalesOrder[]>([])
  const [expenses, setExpenses] = useState<Expense[]>([])
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>([])
  const [customers, setCustomers] = useState<CustomerDateSample[]>([])
  const [products, setProducts] = useState<ProductItem[]>([])
  const [jobOrders, setJobOrders] = useState<JobOrder[]>([])

  const [config, setConfig] = useState<BusinessReportConfig>({
    granularity: 'monthly',
    branchId: 'dagupan_main',
    anchorDate: todayStr,
    anchorMonth: todayStr.slice(0, 7),
    anchorYear: todayStr.slice(0, 4),
    compareEnabled: false,
    comparePreset: 'previous_period',
    compareCustomDate: addDaysYmd(todayStr, -1),
    compareCustomMonth: '2026-10',
    compareCustomYear: '2025',
  })

  const [activeTab, setActiveTab] = useState<'charts' | 'scorecard' | 'breakdown' | 'rankings' | 'operations'>('charts')

  // 20-row Pagination states
  const [slotPage, setSlotPage] = useState(1)
  const [zreadPage, setZreadPage] = useState(1)
  const [itemPage, setItemPage] = useState(1)
  const [customerPage, setCustomerPage] = useState(1)
  const [supplierPage, setSupplierPage] = useState(1)
  const [arPage, setArPage] = useState(1)
  const [lowStockPage, setLowStockPage] = useState(1)
  const [activityPage, setActivityPage] = useState(1)
  const [activitySearch, setActivitySearch] = useState('')
  const [activityKindFilter, setActivityKindFilter] = useState<string>('all')

  const loadData = useCallback(async () => {
    setIsLoading(true)
    try {
      const supabase = createClient()
      const [txList, soList, accRes, recList, expRes, poList, custList, prodList, jobList] = await Promise.all([
        fetchPagedQuery<CashTransaction>((from, to) =>
          supabase
            .from('cash_transactions')
            .select(
              'id, transaction_no, branch_id, cash_account_id, category_id, flow_type, amount, payment_method, reference_no, source_module, status, payee_or_payer, notes, created_at, accounting_bucket, sales_order_id, cash_accounts(id, account_name, branch_id, account_type), cash_categories(id, category_name, flow_type, accounting_bucket)',
              { count: 'exact' }
            )
            .order('created_at', { ascending: false })
            .range(from, to)
        ),
        fetchPagedQuery<SalesOrder>((from, to) =>
          supabase
            .from('sales_orders')
            .select(
              'id, order_number, customer_id, recipient_name, order_type, order_status, payment_status, branch, total_amount, amount_paid, balance_due, estimated_cost, created_at, customers(id, name, contact_number, branch_id), items:sales_order_items(id, item_name, quantity, subtotal)',
              { count: 'exact' }
            )
            .order('created_at', { ascending: false })
            .range(from, to)
        ),
        supabase.from('cash_accounts').select('id, account_name, account_type, branch_id, current_balance, is_active').eq('is_active', true),
        fetchPagedQuery<CashReconciliation>(
          (from, to) =>
            supabase
              .from('cash_reconciliations')
              .select('*', { count: 'exact' })
              .order('shift_opened_at', { ascending: false })
              .range(from, to),
          5000
        ),
        getExpenses(),
        fetchPagedQuery<PurchaseOrder>(
          (from, to) =>
            supabase
              .from('purchase_orders')
              .select('id, po_number, supplier_name, branch_id, po_type, status, payment_status, total_amount, amount_paid, created_at', { count: 'exact' })
              .order('created_at', { ascending: false })
              .range(from, to),
          5000
        ),
        fetchPagedQuery<CustomerDateSample>(
          (from, to) =>
            supabase
              .from('customers')
              .select('id, branch_id, created_at', { count: 'exact' })
              .order('created_at', { ascending: false })
              .range(from, to),
          10000
        ),
        fetchPagedQuery<ProductItem>(
          (from, to) =>
            supabase
              .from('products_and_inventory')
              .select('id, sku, item_name, stock_quantity, reorder_level, cost_price, unit_price', { count: 'exact' })
              .order('stock_quantity', { ascending: true })
              .range(from, to),
          5000
        ),
        fetchPagedQuery<JobOrder>(
          (from, to) =>
            supabase
              .from('job_orders')
              .select('id, job_number, stage_status, branch_id, estimated_cost, created_at', { count: 'exact' })
              .order('created_at', { ascending: false })
              .range(from, to),
          5000
        ),
      ])

      setTransactions(txList)
      setSalesOrders(soList)
      setAccounts((accRes.data as unknown as CashAccount[]) || [])
      setReconciliations(recList)
      setExpenses(expRes.data || [])
      setPurchaseOrders(poList)
      setCustomers(custList)
      setProducts(prodList)
      setJobOrders(jobList)
    } catch (err) {
      console.error('Error loading Business Reports data:', err)
    } finally {
      setIsLoading(false)
    }
  }, [])

  useEffect(() => {
    loadData()
  }, [loadData])

  const report = useMemo(() => {
    return buildBusinessReport({
      config,
      transactions,
      accounts,
      reconciliations,
      salesOrders,
      expenses,
      purchaseOrders,
      customers,
      products,
      jobOrders,
    })
  }, [config, transactions, accounts, reconciliations, salesOrders, expenses, purchaseOrders, customers, products, jobOrders])

  // Auto-snap on initial load to latest active month/date if today's month is empty
  useEffect(() => {
    if (isLoading || hasAppliedInitialLatestJump) return
    setHasAppliedInitialLatestJump(true)
    if (report.latestActiveDate && report.primary.moneyIn === 0 && report.primary.storeCosts === 0) {
      setConfig((prev) => ({
        ...prev,
        anchorDate: report.latestActiveDate!,
        anchorMonth: report.latestActiveMonth || prev.anchorMonth,
        anchorYear: report.latestActiveDate!.slice(0, 4),
      }))
    }
  }, [isLoading, hasAppliedInitialLatestJump, report.latestActiveDate, report.latestActiveMonth, report.primary.moneyIn, report.primary.storeCosts])

  // Reset pagers on filter change
  useEffect(() => {
    setSlotPage(1)
    setZreadPage(1)
    setItemPage(1)
    setCustomerPage(1)
    setSupplierPage(1)
    setArPage(1)
    setLowStockPage(1)
    setActivityPage(1)
  }, [config])

  const filteredActivity = useMemo(() => {
    return report.primary.activityRows.filter((row) => {
      if (activityKindFilter !== 'all' && row.kind !== activityKindFilter) return false
      if (activitySearch.trim()) {
        const q = activitySearch.toLowerCase()
        const hay = `${row.refNo} ${row.title} ${row.categoryOrCustomer} ${row.paymentMethod} ${row.date}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [report.primary.activityRows, activityKindFilter, activitySearch])

  const pagedSlots = useMemo(
    () => report.overlaySeries.slice((slotPage - 1) * PAGE_SIZE, slotPage * PAGE_SIZE),
    [report.overlaySeries, slotPage]
  )
  const pagedZReads = useMemo(
    () => report.primary.dailyZReadRows.slice((zreadPage - 1) * PAGE_SIZE, zreadPage * PAGE_SIZE),
    [report.primary.dailyZReadRows, zreadPage]
  )
  const pagedItems = useMemo(
    () => report.primary.topItems.slice((itemPage - 1) * PAGE_SIZE, itemPage * PAGE_SIZE),
    [report.primary.topItems, itemPage]
  )
  const pagedCustomers = useMemo(
    () => report.primary.topCustomers.slice((customerPage - 1) * PAGE_SIZE, customerPage * PAGE_SIZE),
    [report.primary.topCustomers, customerPage]
  )
  const pagedSuppliers = useMemo(
    () => report.primary.supplierPayouts.slice((supplierPage - 1) * PAGE_SIZE, supplierPage * PAGE_SIZE),
    [report.primary.supplierPayouts, supplierPage]
  )
  const pagedAr = useMemo(
    () => report.cashPosition.openArOrders.slice((arPage - 1) * PAGE_SIZE, arPage * PAGE_SIZE),
    [report.cashPosition.openArOrders, arPage]
  )
  const pagedLowStock = useMemo(
    () => report.inventorySummary.lowStockItems.slice((lowStockPage - 1) * PAGE_SIZE, lowStockPage * PAGE_SIZE),
    [report.inventorySummary.lowStockItems, lowStockPage]
  )
  const pagedActivity = useMemo(
    () => filteredActivity.slice((activityPage - 1) * PAGE_SIZE, activityPage * PAGE_SIZE),
    [filteredActivity, activityPage]
  )

  const jumpToLatestActive = () => {
    if (!report.latestActiveDate) return
    setConfig((prev) => ({
      ...prev,
      anchorDate: report.latestActiveDate!,
      anchorMonth: report.latestActiveMonth || prev.anchorMonth,
      anchorYear: report.latestActiveDate!.slice(0, 4),
    }))
  }

  const { primary, compare, cashPosition, inventorySummary, productionSummary } = report

  const swapPeriods = () => {
    if (!compare) return
    setConfig((prev) => ({
      ...prev,
      comparePreset: 'custom',
      anchorDate: compare.startDate,
      anchorMonth: compare.startDate.slice(0, 7),
      anchorYear: compare.startDate.slice(0, 4),
      compareCustomDate: primary.startDate,
      compareCustomMonth: primary.startDate.slice(0, 7),
      compareCustomYear: primary.startDate.slice(0, 4),
    }))
  }

  const kpiCards = [
    {
      label: 'Total Money In',
      val: primary.moneyIn,
      cmpVal: compare?.moneyIn ?? 0,
      favorableUp: true,
      sub: `${primary.posSales > 0 ? `POS ${PHP(primary.posSales)}` : 'Operating inflows'} · ${primary.ordersCount} orders`,
      accent: 'text-indigo-700',
      icon: Wallet,
      iconBg: 'bg-indigo-50 text-indigo-600',
      sparkColor: '#4F46E5',
      sparkKey: 'primaryMoneyIn' as const,
      sparkCmpKey: 'compareMoneyIn' as const,
    },
    {
      label: 'Store Costs',
      val: primary.storeCosts,
      cmpVal: compare?.storeCosts ?? 0,
      favorableUp: false,
      sub: 'Sewers, suppliers, bills & advances',
      accent: 'text-rose-700',
      icon: Scissors,
      iconBg: 'bg-rose-50 text-rose-600',
      sparkColor: '#E11D48',
      sparkKey: 'primaryCosts' as const,
      sparkCmpKey: 'compareCosts' as const,
    },
    {
      label: 'Net Store Profit',
      val: primary.netProfit,
      cmpVal: compare?.netProfit ?? 0,
      favorableUp: true,
      sub: `Margin: ${primary.profitMarginPct}%${compare ? ` (vs ${compare.profitMarginPct}%)` : ''}`,
      accent: primary.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700',
      icon: TrendingUp,
      iconBg: 'bg-emerald-50 text-emerald-600',
      sparkColor: '#059669',
      sparkKey: 'primaryProfit' as const,
      sparkCmpKey: 'compareProfit' as const,
    },
    {
      label: 'Average Sale & Orders',
      val: primary.avgOrderValue,
      cmpVal: compare?.avgOrderValue ?? 0,
      favorableUp: true,
      sub: `${primary.ordersCount} orders · ${primary.quotesCount} quotes (${primary.quoteConversionPct}% won)`,
      accent: 'text-blue-700',
      icon: ShoppingCart,
      iconBg: 'bg-blue-50 text-blue-600',
      sparkColor: '#2563EB',
      sparkKey: 'primaryOrders' as const,
      sparkCmpKey: 'compareOrders' as const,
    },
    {
      label: 'Live Cash On Hand',
      val: cashPosition.totalLiquidCash,
      cmpVal: primary.bankDeposits,
      favorableUp: null,
      sub: `Dagupan Drawer: ${PHP(cashPosition.dagupanDrawerCash)} · BDO Sent: ${PHP(primary.bankDeposits)}`,
      accent: 'text-slate-900',
      icon: Layers,
      iconBg: 'bg-slate-100 text-slate-700',
      sparkColor: '#0D9488',
      sparkKey: 'primaryCumIn' as const,
      sparkCmpKey: 'compareCumIn' as const,
      hideCompare: true,
    },
    {
      label: 'Unpaid Collectibles (AR)',
      val: cashPosition.openArTotal,
      cmpVal: compare?.unpaidArCreatedInPeriod ?? 0,
      favorableUp: false,
      sub: `${cashPosition.openArCount} open invoices · ${primary.newCustomersCount} new customers`,
      accent: 'text-amber-700',
      icon: Users,
      iconBg: 'bg-amber-50 text-amber-600',
      sparkColor: '#D97706',
      sparkKey: 'primaryCumProfit' as const,
      sparkCmpKey: 'compareCumProfit' as const,
      hideCompare: true,
    },
  ]

  return (
    <DashboardShell>
      <div className="p-4 sm:p-6 lg:p-8 space-y-6">
        {/* ── 1. Page Header ──────────────────────────────────────────── */}
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-2xl font-black tracking-tight text-slate-900">
                Business Reports &amp; AI Health
              </h1>
              <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-xs font-bold text-indigo-800">
                Daily · Weekly · Monthly · Yearly
              </span>
              <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-xs font-bold text-emerald-800">
                {primary.branchLabel}
              </span>
            </div>
            <p className="mt-1 text-xs sm:text-sm text-slate-500">
              Your AI store health diagnosis, 12 cashflow graphs, rush-hour heatmap, and side-by-side comparisons.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 print:hidden">
            {report.latestActiveDate && (
              <button
                type="button"
                onClick={jumpToLatestActive}
                className="inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-800 hover:bg-amber-100 transition"
                title="Jump to most recent date with recorded store transactions"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Latest Data ({report.latestActiveDate})</span>
              </button>
            )}
            <button
              type="button"
              onClick={loadData}
              disabled={isLoading}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 transition disabled:opacity-50"
            >
              <RefreshCw className={cn('h-3.5 w-3.5', isLoading && 'animate-spin')} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={() => exportBusinessReportCsv(report)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-100 transition"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Download CSV</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs hover:bg-indigo-700 transition"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>Print / PDF</span>
            </button>
          </div>
        </div>

        {/* ── 2. Report Filter & Comparison Control Panel ─────────────── */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs space-y-3.5 print:hidden">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-slate-500 uppercase tracking-wider mr-1">
                Report Type:
              </span>
              <div className="inline-flex rounded-xl bg-slate-100 p-1">
                {(['daily', 'weekly', 'monthly', 'yearly'] as ReportGranularity[]).map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() =>
                      setConfig((prev) => ({
                        ...prev,
                        granularity: g,
                        comparePreset:
                          g === 'monthly' && prev.comparePreset === 'same_last_month'
                            ? 'previous_period'
                            : g === 'yearly' &&
                              (prev.comparePreset === 'same_last_month' || prev.comparePreset === 'same_last_year')
                            ? 'previous_period'
                            : prev.comparePreset,
                      }))
                    }
                    className={cn(
                      'rounded-lg px-3.5 py-1.5 text-xs font-bold capitalize transition-all',
                      config.granularity === g
                        ? 'bg-white text-indigo-700 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    )}
                  >
                    {g}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5">
                <Building2 className="h-3.5 w-3.5 text-emerald-600" />
                <select
                  value={config.branchId}
                  onChange={(e) => setConfig((prev) => ({ ...prev, branchId: e.target.value }))}
                  disabled={config.compareEnabled && config.comparePreset === 'branch_vs_branch'}
                  className="bg-transparent text-xs font-bold text-slate-800 focus:outline-none disabled:opacity-60"
                >
                  <option value="dagupan_main">JAPA Dagupan (Main Branch)</option>
                  <option value="manila_branch">JAPA Manila Hub</option>
                  <option value="all">All Branches Combined</option>
                </select>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="flex items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50/70 px-3 py-1.5">
                <span className="inline-flex h-4 w-4 items-center justify-center rounded bg-indigo-600 text-[10px] font-black text-white">
                  A
                </span>
                <span className="text-[11px] font-bold text-indigo-800">Period A:</span>

                {config.granularity === 'daily' && (
                  <input
                    type="date"
                    value={config.anchorDate}
                    onChange={(e) => setConfig((prev) => ({ ...prev, anchorDate: e.target.value || prev.anchorDate }))}
                    className="bg-transparent text-xs font-bold text-slate-900 focus:outline-none"
                  />
                )}

                {config.granularity === 'weekly' && (
                  <div className="flex items-center gap-2">
                    <input
                      type="date"
                      value={config.anchorDate}
                      onChange={(e) => setConfig((prev) => ({ ...prev, anchorDate: e.target.value || prev.anchorDate }))}
                      className="bg-transparent text-xs font-bold text-slate-900 focus:outline-none"
                    />
                    <span className="text-[11px] font-semibold text-indigo-700 hidden sm:inline">
                      ({primary.label})
                    </span>
                  </div>
                )}

                {config.granularity === 'monthly' && (
                  <select
                    value={config.anchorMonth}
                    onChange={(e) => setConfig((prev) => ({ ...prev, anchorMonth: e.target.value }))}
                    className="bg-transparent text-xs font-bold text-slate-900 focus:outline-none"
                  >
                    {report.availableMonths.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                )}

                {config.granularity === 'yearly' && (
                  <select
                    value={config.anchorYear}
                    onChange={(e) => setConfig((prev) => ({ ...prev, anchorYear: e.target.value }))}
                    className="bg-transparent text-xs font-bold text-slate-900 focus:outline-none"
                  >
                    {report.availableYears.map((y) => (
                      <option key={y} value={y}>
                        Year {y}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {config.granularity === 'daily' && (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setConfig((prev) => ({ ...prev, anchorDate: addDaysYmd(prev.anchorDate, -1) }))}
                    className="rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100"
                  >
                    ← Prev Day
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfig((prev) => ({ ...prev, anchorDate: addDaysYmd(prev.anchorDate, 1) }))}
                    className="rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100"
                  >
                    Next Day →
                  </button>
                </div>
              )}

              {config.granularity === 'weekly' && (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setConfig((prev) => ({ ...prev, anchorDate: addDaysYmd(prev.anchorDate, -7) }))}
                    className="rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100"
                  >
                    ← Prev Week
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfig((prev) => ({ ...prev, anchorDate: addDaysYmd(prev.anchorDate, 7) }))}
                    className="rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100"
                  >
                    Next Week →
                  </button>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setConfig((prev) => ({ ...prev, compareEnabled: !prev.compareEnabled }))}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition',
                  config.compareEnabled
                    ? 'border-amber-300 bg-amber-50 text-amber-900 shadow-2xs'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                )}
              >
                <ArrowLeftRight className="h-3.5 w-3.5" />
                <span>Compare: {config.compareEnabled ? 'ON' : 'OFF'}</span>
              </button>

              {config.compareEnabled && (
                <>
                  <select
                    value={config.comparePreset}
                    onChange={(e) => {
                      const nextPreset = e.target.value as ComparePreset
                      setConfig((prev) => ({
                        ...prev,
                        comparePreset: nextPreset,
                        compareCustomDate: prev.compareCustomDate || compare?.startDate || prev.anchorDate,
                        compareCustomMonth: prev.compareCustomMonth || compare?.startDate.slice(0, 7) || prev.anchorMonth,
                        compareCustomYear: prev.compareCustomYear || compare?.startDate.slice(0, 4) || prev.anchorYear,
                      }))
                    }}
                    className="rounded-xl border border-amber-300 bg-amber-50/70 px-3 py-1.5 text-xs font-bold text-slate-900 focus:outline-none"
                  >
                    <option value="previous_period">
                      vs Previous{' '}
                      {config.granularity === 'daily'
                        ? 'Day'
                        : config.granularity === 'weekly'
                        ? 'Week'
                        : config.granularity === 'monthly'
                        ? 'Month'
                        : 'Year'}
                    </option>
                    {(config.granularity === 'daily' || config.granularity === 'weekly') && (
                      <option value="same_last_month">vs 4 Weeks Ago (Same Weekday)</option>
                    )}
                    {config.granularity !== 'yearly' && (
                      <option value="same_last_year">vs Same Period Last Year</option>
                    )}
                    <option value="branch_vs_branch">vs Other Branch (Dagupan vs Manila)</option>
                    <option value="custom">vs Custom Period B...</option>
                  </select>

                  {config.comparePreset === 'custom' && (
                    <div className="flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50/60 px-2.5 py-1">
                      <span className="inline-flex h-4 w-4 items-center justify-center rounded bg-amber-500 text-[10px] font-black text-white">
                        B
                      </span>
                      <span className="text-[11px] font-bold text-amber-800">Period B:</span>
                      {(config.granularity === 'daily' || config.granularity === 'weekly') && (
                        <input
                          type="date"
                          value={config.compareCustomDate || ''}
                          onChange={(e) => setConfig((prev) => ({ ...prev, compareCustomDate: e.target.value }))}
                          className="bg-transparent text-xs font-bold text-slate-800 focus:outline-none"
                        />
                      )}
                      {config.granularity === 'monthly' && (
                        <select
                          value={config.compareCustomMonth || compare?.startDate.slice(0, 7) || config.anchorMonth}
                          onChange={(e) => setConfig((prev) => ({ ...prev, compareCustomMonth: e.target.value }))}
                          className="bg-transparent text-xs font-bold text-slate-900 focus:outline-none"
                        >
                          {report.availableMonths.map((m) => (
                            <option key={m.value} value={m.value}>
                              {m.label}
                            </option>
                          ))}
                        </select>
                      )}
                      {config.granularity === 'yearly' && (
                        <select
                          value={config.compareCustomYear || ''}
                          onChange={(e) => setConfig((prev) => ({ ...prev, compareCustomYear: e.target.value }))}
                          className="bg-transparent text-xs font-bold text-slate-800 focus:outline-none"
                        >
                          {report.availableYears.map((y) => (
                            <option key={y} value={y}>
                              {y}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>

          {compare && (
            <div className="rounded-2xl border border-slate-200 bg-gradient-to-r from-indigo-50/70 via-white to-amber-50/70 p-3 flex flex-wrap items-center justify-between gap-3">
              {/* Period A Badge Card */}
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-xs font-black text-white shadow-2xs">
                  A
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-black text-indigo-900 truncate">
                    {primary.branchLabel} · {primary.label}
                  </p>
                  <p className="text-[11px] font-semibold text-slate-600 tabular-nums">
                    Sales: <strong className="text-slate-900">{PHP(primary.moneyIn)}</strong> · Profit:{' '}
                    <strong className={primary.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'}>
                      {PHP(primary.netProfit)}
                    </strong>
                    {primary.activeDaysCount > 0 && ` · ${PHP(primary.dailyAvgMoneyIn)}/day (${primary.activeDaysCount}d)`}
                  </p>
                </div>
              </div>

              {/* Center VS + Swap Button */}
              <div className="flex items-center gap-2 shrink-0">
                <span className="rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-[10px] font-black text-slate-500 shadow-2xs">
                  VS
                </span>
                <DeltaPill
                  diff={primary.moneyIn - compare.moneyIn}
                  pct={
                    Math.abs(compare.moneyIn) > 0.01
                      ? Number((((primary.moneyIn - compare.moneyIn) / Math.abs(compare.moneyIn)) * 100).toFixed(1))
                      : null
                  }
                  favorableWhenUp
                />
                {config.comparePreset !== 'branch_vs_branch' && (
                  <button
                    type="button"
                    onClick={swapPeriods}
                    title="Swap Period A and Period B"
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10px] font-bold text-slate-700 hover:bg-slate-100 transition"
                  >
                    <ArrowLeftRight className="h-3 w-3 text-indigo-600" />
                    <span>Swap</span>
                  </button>
                )}
              </div>

              {/* Period B Badge Card */}
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-amber-500 text-xs font-black text-white shadow-2xs">
                  B
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-black text-amber-900 truncate">
                    {compare.branchLabel} · {compare.label}
                  </p>
                  <p className="text-[11px] font-semibold text-slate-600 tabular-nums">
                    Sales: <strong className="text-slate-900">{PHP(compare.moneyIn)}</strong> · Profit:{' '}
                    <strong className={compare.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'}>
                      {PHP(compare.netProfit)}
                    </strong>
                    {compare.activeDaysCount > 0 && ` · ${PHP(compare.dailyAvgMoneyIn)}/day (${compare.activeDaysCount}d)`}
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* ── 3. AI Business Teller & Store Health Doctor ─────────────── */}
        {isLoading && transactions.length === 0 ? (
          <div className="rounded-3xl border border-indigo-200 bg-gradient-to-br from-indigo-50/60 via-white to-sky-50/60 p-8 sm:p-10 flex flex-col items-center justify-center gap-2 text-center shadow-xs">
            <div className="flex items-center gap-2 text-sm font-bold text-indigo-800">
              <RefreshCw className="h-4 w-4 animate-spin text-indigo-600" />
              <span>Loading AI Business Teller &amp; 6-Pillar Store Health…</span>
            </div>
            <p className="text-xs text-slate-500">Reading sales, cash drawers, payroll &amp; comparison periods…</p>
          </div>
        ) : (
          <AiBusinessTeller report={report} />
        )}

        {/* ── 4. Six Sparkline KPI Cards ──────────────────────────────── */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {kpiCards.map((c) => {
            const Icon = c.icon
            const diff = c.val - c.cmpVal
            const pct = compare && !c.hideCompare && Math.abs(c.cmpVal) > 0.01 ? Number(((diff / Math.abs(c.cmpVal)) * 100).toFixed(1)) : null
            const sparkData = report.overlaySeries.map((s) => ({
              v: Number(s[c.sparkKey] || 0),
              cmp: compare ? Number(s[c.sparkCmpKey] || 0) : undefined,
            }))
            const cardLoading = isLoading && transactions.length === 0
            return (
              <div
                key={c.label}
                className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs flex flex-col justify-between transition hover:shadow-md"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold uppercase tracking-wider text-slate-500">{c.label}</p>
                    {cardLoading ? (
                      <p className="mt-2 text-base font-bold text-slate-400 animate-pulse">Loading…</p>
                    ) : (
                      <p className={cn('mt-1.5 text-2xl sm:text-3xl font-black tracking-tight tabular-nums', c.accent)}>
                        {PHP_DEC(c.val)}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    {!cardLoading && sparkData.length > 1 && (
                      <div className="h-10 w-24">
                        <ResponsiveContainer width="100%" height="100%">
                          <AreaChart data={sparkData}>
                            {compare && !c.hideCompare && (
                              <Area
                                type="monotone"
                                dataKey="cmp"
                                stroke="#D97706"
                                fill="transparent"
                                strokeDasharray="3 3"
                                strokeWidth={1.4}
                                isAnimationActive={false}
                              />
                            )}
                            <Area
                              type="monotone"
                              dataKey="v"
                              stroke={c.sparkColor}
                              fill={c.sparkColor}
                              fillOpacity={0.18}
                              strokeWidth={2}
                              isAnimationActive={false}
                            />
                          </AreaChart>
                        </ResponsiveContainer>
                      </div>
                    )}
                    <div className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl', c.iconBg)}>
                      <Icon className="h-5 w-5" />
                    </div>
                  </div>
                </div>

                <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-500">{cardLoading ? 'Loading records…' : c.sub}</span>
                  {!cardLoading && compare && !c.hideCompare && (
                    <div className="flex items-center gap-1.5">
                      <span className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                        <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                        [B] {PHP(c.cmpVal)}
                      </span>
                      <DeltaPill diff={diff} pct={pct} favorableWhenUp={c.favorableUp} />
                    </div>
                  )}
                </div>
              </div>
            )
          })}
        </div>

        {/* ── 5. Main Tabbed Report Workspace ─────────────────────────── */}
        <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs overflow-hidden">
          <div className="flex flex-wrap items-center gap-1 border-b border-slate-200 bg-slate-50/70 px-4 pt-2 print:hidden">
            {[
              { id: 'charts', label: '12 Visual Graphs & Heatmap', icon: FileBarChart2 },
              { id: 'scorecard', label: compare ? 'Side-by-Side Comparison Scorecard' : 'Profit & Cash Scorecard', icon: ArrowLeftRight },
              { id: 'breakdown', label: `Time Slots & Daily Z-Reads (${report.overlaySeries.length})`, icon: Calendar },
              { id: 'rankings', label: 'Top Items, Customers, Sewers & AR', icon: Award },
              { id: 'operations', label: `Stock Value, Jobs & Activity (${primary.activityRows.length})`, icon: Package },
            ].map((tab) => {
              const Icon = tab.icon
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id as typeof activeTab)}
                  className={cn(
                    'inline-flex items-center gap-1.5 border-b-2 px-3.5 py-2.5 text-xs font-bold transition',
                    activeTab === tab.id
                      ? 'border-indigo-600 text-indigo-700 bg-white rounded-t-lg'
                      : 'border-transparent text-slate-500 hover:text-slate-800'
                  )}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{tab.label}</span>
                </button>
              )
            })}
          </div>

          <div className="p-4 sm:p-6">
            {isLoading && transactions.length === 0 ? (
              <div className="py-16 flex flex-col items-center justify-center gap-2 text-center text-slate-500">
                <RefreshCw className="h-5 w-5 animate-spin text-indigo-600" />
                <p className="text-xs font-bold text-slate-700">Loading charts, scorecard &amp; transaction breakdowns…</p>
              </div>
            ) : (
              <>
            {/* TAB 1: 12 GRAPHS & HEATMAP */}
            {activeTab === 'charts' && <BusinessReportsCharts report={report} />}

            {/* TAB 2: SIDE-BY-SIDE COMPARISON SCORECARD */}
            {activeTab === 'scorecard' && (
              <div className="space-y-5">
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                    <p className="text-[10px] font-bold uppercase text-slate-500">Dagupan Register Drawer</p>
                    <p className="text-lg font-black text-slate-900 mt-1 tabular-nums">{PHP_DEC(cashPosition.dagupanDrawerCash)}</p>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                    <p className="text-[10px] font-bold uppercase text-slate-500">Dagupan All Cash &amp; Bank</p>
                    <p className="text-lg font-black text-emerald-700 mt-1 tabular-nums">{PHP_DEC(cashPosition.dagupanCash)}</p>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                    <p className="text-[10px] font-bold uppercase text-slate-500">Manila All Cash &amp; Bank</p>
                    <p className="text-lg font-black text-indigo-700 mt-1 tabular-nums">{PHP_DEC(cashPosition.manilaCash)}</p>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                    <p className="text-[10px] font-bold uppercase text-slate-500">Catalog Stock Value</p>
                    <p className="text-lg font-black text-slate-900 mt-1 tabular-nums">{PHP_DEC(inventorySummary.inventoryCostValue)}</p>
                  </div>
                </div>

                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500 border-b border-slate-200">
                      <tr>
                        <th className="px-4 py-3">Line Item</th>
                        <th className="px-4 py-3 text-right text-indigo-800">
                          <span className="inline-flex items-center gap-1.5">
                            <span className="h-2 w-2 rounded-full bg-indigo-600" />
                            [A] {primary.branchLabel} · {primary.shortLabel}
                          </span>
                        </th>
                        {compare && (
                          <>
                            <th className="px-4 py-3 text-right text-amber-800">
                              <span className="inline-flex items-center gap-1.5">
                                <span className="h-2 w-2 rounded-full bg-amber-500" />
                                [B] {compare.branchLabel} · {compare.shortLabel}
                              </span>
                            </th>
                            <th className="px-4 py-3 text-right">Difference &amp; % Change</th>
                          </>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {report.scorecardRows.map((row, idx) => {
                        const prevGroup = idx > 0 ? report.scorecardRows[idx - 1].group : null
                        const showGroupHeader = row.group !== prevGroup
                        const fmtVal = (v: number) =>
                          row.format === 'currency'
                            ? PHP_DEC(v)
                            : row.format === 'percent'
                            ? `${v.toFixed(1)}%`
                            : v.toLocaleString()
                        const isHighlight = row.key === 'moneyIn' || row.key === 'storeCosts' || row.key === 'netProfit'

                        return (
                          <tr key={row.key} className={cn('hover:bg-slate-50/70', isHighlight && 'bg-slate-50/90 font-bold')}>
                            <td className="px-4 py-3">
                              {showGroupHeader && (
                                <span className="block text-[10px] font-black uppercase tracking-wider text-indigo-600 mb-0.5">
                                  {row.group}
                                </span>
                              )}
                              <span className={cn('text-slate-800', isHighlight && 'font-black text-slate-900')}>
                                {row.label}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-right font-bold text-slate-900 tabular-nums">{fmtVal(row.primaryVal)}</td>
                            {compare && (
                              <>
                                <td className="px-4 py-3 text-right font-semibold text-slate-600 tabular-nums">{fmtVal(row.compareVal)}</td>
                                <td className="px-4 py-3 text-right">
                                  <DeltaPill
                                    diff={row.diff}
                                    pct={row.pctChange}
                                    favorableWhenUp={row.favorableWhenUp}
                                    isPercentMetric={row.format !== 'currency'}
                                  />
                                </td>
                              </>
                            )}
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* TAB 3: TIME SLOTS + DAILY Z-READ RECONCILIATION TABLE */}
            {activeTab === 'breakdown' && (
              <div className="space-y-6">
                <div className="rounded-xl border border-slate-200 overflow-hidden">
                  <div className="bg-slate-50 px-4 py-3 border-b border-slate-200">
                    <h4 className="text-xs font-black uppercase tracking-wider text-slate-700">
                      Slot-by-Slot Performance ({primary.label})
                    </h4>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50/50 text-[11px] font-bold uppercase tracking-wider text-slate-500 border-b border-slate-200">
                        <tr>
                          <th className="px-4 py-3">Period Slot</th>
                          <th className="px-4 py-3 text-right text-indigo-800">[A] Money In</th>
                          {compare && <th className="px-4 py-3 text-right text-amber-800">[B] Compare In</th>}
                          {compare && <th className="px-4 py-3 text-right">Diff (A − B)</th>}
                          <th className="px-4 py-3 text-right">Store Costs</th>
                          <th className="px-4 py-3 text-right">Net Profit</th>
                          <th className="px-4 py-3 text-right">Orders</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {pagedSlots.map((slot) => {
                          const diff = slot.primaryMoneyIn - slot.compareMoneyIn
                          return (
                            <tr key={slot.slotLabel} className="hover:bg-slate-50">
                              <td className="px-4 py-2.5 font-bold text-slate-800">
                                {slot.slotLabel}
                                {slot.subLabel && <span className="ml-1.5 text-[10px] font-normal text-slate-400">({slot.subLabel})</span>}
                              </td>
                              <td className="px-4 py-2.5 text-right font-bold text-indigo-700 tabular-nums">{PHP_DEC(slot.primaryMoneyIn)}</td>
                              {compare && <td className="px-4 py-2.5 text-right text-slate-600 tabular-nums">{PHP_DEC(slot.compareMoneyIn)}</td>}
                              {compare && (
                                <td className="px-4 py-2.5 text-right tabular-nums">
                                  <span className={cn('font-bold', diff >= 0 ? 'text-emerald-700' : 'text-rose-700')}>
                                    {diff >= 0 ? '+' : ''}
                                    {PHP_DEC(diff)}
                                  </span>
                                </td>
                              )}
                              <td className="px-4 py-2.5 text-right text-rose-700 tabular-nums">{PHP_DEC(slot.primaryCosts)}</td>
                              <td className={cn('px-4 py-2.5 text-right font-bold tabular-nums', slot.primaryProfit >= 0 ? 'text-emerald-700' : 'text-rose-700')}>
                                {PHP_DEC(slot.primaryProfit)}
                              </td>
                              <td className="px-4 py-2.5 text-right font-semibold text-slate-700">{slot.primaryOrders}</td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                  <TablePagination
                    currentPage={slotPage}
                    totalItems={report.overlaySeries.length}
                    pageSize={PAGE_SIZE}
                    onPageChange={setSlotPage}
                    itemLabel="time slots"
                  />
                </div>

                {/* Daily Z-Read Summary Table */}
                <div className="rounded-xl border border-slate-200 overflow-hidden">
                  <div className="bg-slate-50 px-4 py-3 border-b border-slate-200">
                    <h4 className="text-xs font-black uppercase tracking-wider text-slate-700">
                      Daily Drawer Summary &amp; Z-Read Cash Flow ({primary.dailyZReadRows.length} days)
                    </h4>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50/50 text-[11px] font-bold uppercase tracking-wider text-slate-500 border-b border-slate-200">
                        <tr>
                          <th className="px-4 py-3">Date</th>
                          <th className="px-4 py-3 text-right">Opening</th>
                          <th className="px-4 py-3 text-right">Money In</th>
                          <th className="px-4 py-3 text-right">Store Costs</th>
                          <th className="px-4 py-3 text-right">Net to BDO</th>
                          <th className="px-4 py-3 text-right">Owner Draw</th>
                          <th className="px-4 py-3 text-right">Closing</th>
                          <th className="px-4 py-3 text-right">Count Diff</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {pagedZReads.length === 0 ? (
                          <tr>
                            <td colSpan={8} className="px-4 py-6 text-center text-slate-400">
                              No daily Z-Read movements inside {primary.label}.
                            </td>
                          </tr>
                        ) : (
                          pagedZReads.map((z) => (
                            <tr key={z.date} className="hover:bg-slate-50">
                              <td className="px-4 py-2.5 font-bold text-slate-900">{z.date}</td>
                              <td className="px-4 py-2.5 text-right text-slate-600 tabular-nums">{PHP_DEC(z.opening)}</td>
                              <td className="px-4 py-2.5 text-right font-bold text-emerald-700 tabular-nums">{PHP_DEC(z.posIn)}</td>
                              <td className="px-4 py-2.5 text-right text-rose-700 tabular-nums">{PHP_DEC(z.operatingOut)}</td>
                              <td className="px-4 py-2.5 text-right text-blue-700 tabular-nums">{PHP_DEC(z.bankNet)}</td>
                              <td className="px-4 py-2.5 text-right text-violet-700 tabular-nums">{PHP_DEC(z.ownerDraw)}</td>
                              <td className="px-4 py-2.5 text-right font-bold text-slate-900 tabular-nums">{PHP_DEC(z.closing)}</td>
                              <td className={cn('px-4 py-2.5 text-right font-bold tabular-nums', Math.abs(z.variance) < 1 ? 'text-emerald-700' : 'text-amber-700')}>
                                {z.variance >= 0 ? '+' : ''}
                                {PHP_DEC(z.variance)}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                  <TablePagination
                    currentPage={zreadPage}
                    totalItems={primary.dailyZReadRows.length}
                    pageSize={PAGE_SIZE}
                    onPageChange={setZreadPage}
                    itemLabel="days"
                  />
                </div>
              </div>
            )}

            {/* TAB 4: TOP ITEMS, CUSTOMERS, SEWERS & UNPAID AR */}
            {activeTab === 'rankings' && (
              <div className="space-y-6">
                {/* Top Items */}
                <div className="rounded-xl border border-slate-200 overflow-hidden">
                  <div className="bg-slate-50 px-4 py-3 border-b border-slate-200">
                    <h4 className="text-xs font-black uppercase tracking-wider text-slate-700">
                      Top Print Jobs &amp; Items Sold ({primary.topItems.length})
                    </h4>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50/50 text-[11px] font-bold text-slate-500 border-b border-slate-100">
                        <tr>
                          <th className="px-4 py-2.5">Item / Job Description</th>
                          <th className="px-4 py-2.5 text-right">Qty</th>
                          <th className="px-4 py-2.5 text-right">Orders</th>
                          <th className="px-4 py-2.5 text-right">Revenue</th>
                          <th className="px-4 py-2.5 text-right">Share %</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {pagedItems.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="px-4 py-6 text-center text-slate-400">
                              No itemized sales in this period.
                            </td>
                          </tr>
                        ) : (
                          pagedItems.map((it) => (
                            <tr key={it.itemName} className="hover:bg-slate-50">
                              <td className="px-4 py-2.5 font-semibold text-slate-900">{it.itemName}</td>
                              <td className="px-4 py-2.5 text-right text-slate-600">{it.qty.toLocaleString()}</td>
                              <td className="px-4 py-2.5 text-right text-slate-600">{it.orderCount}</td>
                              <td className="px-4 py-2.5 text-right font-bold text-indigo-700 tabular-nums">{PHP_DEC(it.revenue)}</td>
                              <td className="px-4 py-2.5 text-right text-slate-500">{it.sharePct}%</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                  <TablePagination currentPage={itemPage} totalItems={primary.topItems.length} pageSize={PAGE_SIZE} onPageChange={setItemPage} itemLabel="items" />
                </div>

                {/* Top Customers */}
                <div className="rounded-xl border border-slate-200 overflow-hidden">
                  <div className="bg-slate-50 px-4 py-3 border-b border-slate-200">
                    <h4 className="text-xs font-black uppercase tracking-wider text-slate-700">
                      Top Customers in Period ({primary.topCustomers.length})
                    </h4>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50/50 text-[11px] font-bold text-slate-500 border-b border-slate-100">
                        <tr>
                          <th className="px-4 py-2.5">Customer</th>
                          <th className="px-4 py-2.5">Phone &amp; Branch</th>
                          <th className="px-4 py-2.5 text-right">Orders</th>
                          <th className="px-4 py-2.5 text-right">Total Paid</th>
                          <th className="px-4 py-2.5 text-right">Balance Due</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {pagedCustomers.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="px-4 py-6 text-center text-slate-400">
                              No customer orders in this period.
                            </td>
                          </tr>
                        ) : (
                          pagedCustomers.map((cu) => (
                            <tr key={cu.id} className="hover:bg-slate-50">
                              <td className="px-4 py-2.5 font-semibold text-slate-900">{cu.name}</td>
                              <td className="px-4 py-2.5 text-slate-600">
                                {cu.phone} · <span className="font-medium text-indigo-700">{cu.branchLabel}</span>
                              </td>
                              <td className="px-4 py-2.5 text-right text-slate-600">{cu.orderCount}</td>
                              <td className="px-4 py-2.5 text-right font-bold text-emerald-700 tabular-nums">{PHP_DEC(cu.totalPaid)}</td>
                              <td className="px-4 py-2.5 text-right font-semibold text-amber-700 tabular-nums">
                                {cu.balanceDue > 0 ? PHP_DEC(cu.balanceDue) : '—'}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                  <TablePagination currentPage={customerPage} totalItems={primary.topCustomers.length} pageSize={PAGE_SIZE} onPageChange={setCustomerPage} itemLabel="customers" />
                </div>

                {/* Suppliers & Sewers */}
                <div className="rounded-xl border border-slate-200 overflow-hidden">
                  <div className="bg-slate-50 px-4 py-3 border-b border-slate-200">
                    <h4 className="text-xs font-black uppercase tracking-wider text-slate-700">
                      Suppliers &amp; Dagupan Sewers Paid ({primary.supplierPayouts.length})
                    </h4>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50/50 text-[11px] font-bold text-slate-500 border-b border-slate-100">
                        <tr>
                          <th className="px-4 py-2.5">Supplier / Sewer</th>
                          <th className="px-4 py-2.5 text-right">Payouts / POs</th>
                          <th className="px-4 py-2.5 text-right">Amount Paid</th>
                          <th className="px-4 py-2.5 text-right">Open PO Balance</th>
                          <th className="px-4 py-2.5 text-right">Last Date</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {pagedSuppliers.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="px-4 py-6 text-center text-slate-400">
                              No supplier or sewer payouts recorded in this period.
                            </td>
                          </tr>
                        ) : (
                          pagedSuppliers.map((sp) => (
                            <tr key={sp.payee} className="hover:bg-slate-50">
                              <td className="px-4 py-2.5 font-semibold text-slate-900">{sp.payee}</td>
                              <td className="px-4 py-2.5 text-right text-slate-600">{sp.payoutCount || sp.poCount}</td>
                              <td className="px-4 py-2.5 text-right font-bold text-rose-700 tabular-nums">{PHP_DEC(sp.amountPaid)}</td>
                              <td className="px-4 py-2.5 text-right text-amber-700 tabular-nums">
                                {sp.poOpenBalance > 0 ? PHP_DEC(sp.poOpenBalance) : '—'}
                              </td>
                              <td className="px-4 py-2.5 text-right text-slate-500">{sp.lastDate}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                  <TablePagination currentPage={supplierPage} totalItems={primary.supplierPayouts.length} pageSize={PAGE_SIZE} onPageChange={setSupplierPage} itemLabel="payees" />
                </div>

                {/* Open Unpaid Customer Receivables */}
                <div className="rounded-xl border border-amber-200 overflow-hidden">
                  <div className="bg-amber-50/70 px-4 py-3 border-b border-amber-200 flex items-center justify-between">
                    <h4 className="text-xs font-black uppercase tracking-wider text-amber-900">
                      Open Unpaid Customer Balances ({cashPosition.openArCount} orders · {PHP_DEC(cashPosition.openArTotal)})
                    </h4>
                    <Link href="/sales" className="text-xs font-bold text-indigo-700 hover:underline print:hidden">
                      Open Orders &amp; Collect →
                    </Link>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50/60 text-[11px] font-bold text-slate-500 border-b border-slate-100">
                        <tr>
                          <th className="px-4 py-2.5">Order #</th>
                          <th className="px-4 py-2.5">Customer</th>
                          <th className="px-4 py-2.5">Date</th>
                          <th className="px-4 py-2.5 text-right">Order Total</th>
                          <th className="px-4 py-2.5 text-right">Paid</th>
                          <th className="px-4 py-2.5 text-right">Balance Due</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {pagedAr.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="px-4 py-6 text-center text-emerald-700 font-semibold">
                              All orders paid — zero unpaid customer collectibles!
                            </td>
                          </tr>
                        ) : (
                          pagedAr.map((ord) => {
                            const paid = Number(ord.amount_paid) || 0
                            const due =
                              ord.balance_due !== undefined && ord.balance_due !== null
                                ? Number(ord.balance_due)
                                : Math.max(0, Number(ord.total_amount) - paid)
                            return (
                              <tr key={ord.id} className="hover:bg-amber-50/30">
                                <td className="px-4 py-2.5 font-mono font-bold text-slate-800">{ord.order_number}</td>
                                <td className="px-4 py-2.5 font-semibold text-slate-900">
                                  {ord.customers?.name || ord.recipient_name || 'Walk-in'}
                                </td>
                                <td className="px-4 py-2.5 text-slate-500">{ord.created_at.slice(0, 10)}</td>
                                <td className="px-4 py-2.5 text-right text-slate-600 tabular-nums">{PHP_DEC(Number(ord.total_amount) || 0)}</td>
                                <td className="px-4 py-2.5 text-right text-emerald-700 tabular-nums">{PHP_DEC(paid)}</td>
                                <td className="px-4 py-2.5 text-right font-bold text-rose-700 tabular-nums">{PHP_DEC(due)}</td>
                              </tr>
                            )
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                  <TablePagination currentPage={arPage} totalItems={cashPosition.openArOrders.length} pageSize={PAGE_SIZE} onPageChange={setArPage} itemLabel="unpaid orders" />
                </div>
              </div>
            )}

            {/* TAB 5: STOCK VALUATION, PRINT JOBS & FULL ACTIVITY LOG */}
            {activeTab === 'operations' && (
              <div className="space-y-6">
                {/* Inventory + Print Jobs Valuation Cards */}
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                    <p className="text-[11px] font-bold uppercase text-slate-500">Inventory Shelf Cost Value</p>
                    <p className="text-xl font-black text-slate-900 mt-1 tabular-nums">{PHP_DEC(inventorySummary.inventoryCostValue)}</p>
                    <p className="text-[11px] text-slate-500 mt-1">
                      {inventorySummary.totalSkus.toLocaleString()} SKUs · {inventorySummary.totalUnits.toLocaleString()} total units
                    </p>
                  </div>
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
                    <p className="text-[11px] font-bold uppercase text-emerald-800">Potential Retail Stock Value</p>
                    <p className="text-xl font-black text-emerald-800 mt-1 tabular-nums">{PHP_DEC(inventorySummary.inventoryRetailValue)}</p>
                    <p className="text-[11px] text-emerald-700 mt-1">
                      Potential profit margin: {PHP(inventorySummary.potentialGrossProfit)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-4">
                    <p className="text-[11px] font-bold uppercase text-amber-800">Low &amp; Out-of-Stock Alerts</p>
                    <p className="text-xl font-black text-amber-900 mt-1">
                      {inventorySummary.lowStockCount} Low · {inventorySummary.outOfStockCount} Empty
                    </p>
                    <p className="text-[11px] text-amber-700 mt-1">Items at or below reorder threshold</p>
                  </div>
                  <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-4">
                    <p className="text-[11px] font-bold uppercase text-indigo-800">Print Shop Queue</p>
                    <p className="text-xl font-black text-indigo-900 mt-1">
                      {productionSummary.activeJobs} Active · {productionSummary.readyJobs} Ready
                    </p>
                    <p className="text-[11px] text-indigo-700 mt-1">
                      {productionSummary.completedJobs} done · {productionSummary.overdueJobs} overdue
                    </p>
                  </div>
                </div>

                {/* Low Stock Priority Table */}
                {inventorySummary.lowStockItems.length > 0 && (
                  <div className="rounded-xl border border-amber-200 overflow-hidden">
                    <div className="bg-amber-50/80 px-4 py-3 border-b border-amber-200 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <AlertTriangle className="h-4 w-4 text-amber-700" />
                        <h4 className="text-xs font-black uppercase tracking-wider text-amber-950">
                          Low Stock Items Needing Restock ({inventorySummary.lowStockItems.length})
                        </h4>
                      </div>
                      <Link href="/inventory" className="text-xs font-bold text-indigo-700 hover:underline print:hidden">
                        Manage Stock →
                      </Link>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 text-[11px] font-bold text-slate-500 border-b border-slate-100">
                          <tr>
                            <th className="px-4 py-2.5">SKU</th>
                            <th className="px-4 py-2.5">Item Name</th>
                            <th className="px-4 py-2.5">Category</th>
                            <th className="px-4 py-2.5 text-right">In Stock</th>
                            <th className="px-4 py-2.5 text-right">Reorder At</th>
                            <th className="px-4 py-2.5 text-right">Retail Price</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {pagedLowStock.map((p) => (
                            <tr key={p.id} className="hover:bg-amber-50/40">
                              <td className="px-4 py-2 font-mono text-[11px] text-slate-600">{p.sku}</td>
                              <td className="px-4 py-2 font-semibold text-slate-900">{p.item_name}</td>
                              <td className="px-4 py-2 text-slate-500">{p.category || p.tab || 'General'}</td>
                              <td className="px-4 py-2 text-right font-bold text-rose-700">{p.stock_quantity}</td>
                              <td className="px-4 py-2 text-right text-slate-500">{p.reorder_level}</td>
                              <td className="px-4 py-2 text-right font-semibold text-slate-800 tabular-nums">{PHP_DEC(Number(p.unit_price) || 0)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <TablePagination currentPage={lowStockPage} totalItems={inventorySummary.lowStockItems.length} pageSize={PAGE_SIZE} onPageChange={setLowStockPage} itemLabel="low-stock items" />
                  </div>
                )}

                {/* Searchable Full Activity Entries Log */}
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="relative flex-1 min-w-[240px] max-w-md">
                      <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                      <input
                        type="text"
                        value={activitySearch}
                        onChange={(e) => {
                          setActivitySearch(e.target.value)
                          setActivityPage(1)
                        }}
                        placeholder="Search entries by ref #, description, customer, or sewer..."
                        className="w-full rounded-xl border border-slate-200 py-2 pl-9 pr-9 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
                      />
                      {activitySearch && (
                        <button
                          type="button"
                          onClick={() => {
                            setActivitySearch('')
                            setActivityPage(1)
                          }}
                          className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-600"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {['all', 'Cash In', 'Paid Out', 'Bank Transfer', 'Owner Draw', 'Order'].map((kind) => (
                        <button
                          key={kind}
                          type="button"
                          onClick={() => {
                            setActivityKindFilter(kind)
                            setActivityPage(1)
                          }}
                          className={cn(
                            'rounded-lg px-2.5 py-1.5 text-xs font-bold border transition',
                            activityKindFilter === kind
                              ? 'bg-indigo-600 text-white border-indigo-600'
                              : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                          )}
                        >
                          {kind === 'all' ? 'All Entries' : kind}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-200 overflow-hidden">
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500 border-b border-slate-200">
                          <tr>
                            <th className="px-4 py-3">Date &amp; Time</th>
                            <th className="px-4 py-3">Type</th>
                            <th className="px-4 py-3">Ref #</th>
                            <th className="px-4 py-3">Details</th>
                            <th className="px-4 py-3">Branch &amp; Method</th>
                            <th className="px-4 py-3 text-right">Amount</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {pagedActivity.length === 0 ? (
                            <tr>
                              <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                                No matching entries in {primary.label}.
                              </td>
                            </tr>
                          ) : (
                            pagedActivity.map((row) => (
                              <tr key={row.id} className="hover:bg-slate-50">
                                <td className="px-4 py-2.5 whitespace-nowrap">
                                  <span className="font-bold text-slate-900">{row.date}</span>
                                  <span className="block text-[10px] text-slate-400">{row.timeLabel}</span>
                                </td>
                                <td className="px-4 py-2.5">
                                  <span
                                    className={cn(
                                      'inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold',
                                      row.kind === 'Cash In' || row.kind === 'Order'
                                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                        : row.kind === 'Paid Out'
                                        ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                        : row.kind === 'Owner Draw'
                                        ? 'bg-violet-50 text-violet-700 border border-violet-200'
                                        : 'bg-blue-50 text-blue-700 border border-blue-200'
                                    )}
                                  >
                                    {row.kind}
                                  </span>
                                </td>
                                <td className="px-4 py-2.5 font-mono text-[11px] text-slate-600">{row.refNo}</td>
                                <td className="px-4 py-2.5">
                                  <p className="font-semibold text-slate-900 max-w-xs truncate">{row.title}</p>
                                  <p className="text-[11px] text-slate-500 max-w-xs truncate">{row.categoryOrCustomer}</p>
                                </td>
                                <td className="px-4 py-2.5 text-slate-600">
                                  <span className="font-semibold">{row.branchLabel}</span> · {row.paymentMethod}
                                </td>
                                <td
                                  className={cn(
                                    'px-4 py-2.5 text-right font-bold tabular-nums',
                                    row.signedAmount >= 0 ? 'text-emerald-700' : 'text-rose-700'
                                  )}
                                >
                                  {row.signedAmount >= 0 ? '+' : '-'}
                                  {PHP_DEC(Math.abs(row.signedAmount))}
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                    <TablePagination currentPage={activityPage} totalItems={filteredActivity.length} pageSize={PAGE_SIZE} onPageChange={setActivityPage} itemLabel="entries" />
                  </div>
                </div>
              </div>
            )}
              </>
            )}
          </div>
        </div>
      </div>
    </DashboardShell>
  )
}
