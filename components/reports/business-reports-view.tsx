'use client'

import { useState, useEffect, useMemo, useCallback } from 'react'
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
  CheckCircle2,
  AlertTriangle,
  Info,
  Wallet,
  ShoppingCart,
  Users,
  Scissors,
  Layers,
  X,
} from 'lucide-react'
import DashboardShell from '@/components/dashboard-shell'
import BusinessReportsCharts from './business-reports-charts'
import TablePagination from '@/components/ui/table-pagination'
import { createClient } from '@/lib/supabase/client'
import { getExpenses } from '@/lib/financials/expense-service'
import type { CashAccount, CashReconciliation, CashTransaction } from '@/types/cash'
import type { Expense } from '@/types/financials'
import type { SalesOrder } from '@/types/sales'
import type { PurchaseOrder } from '@/types/purchasing'
import type { Customer } from '@/types/customer'
import {
  addDaysYmd,
  buildBusinessReport,
  exportBusinessReportCsv,
  type BusinessReportConfig,
  type ComparePreset,
  type ReportGranularity,
} from '@/lib/reports/business-reports'
import { cn } from '@/lib/utils'

const PAGE_SIZE = 20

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

// Fetch all matching rows safely past PostgREST 1,000-row default cap
async function fetchPagedQuery<T>(
  buildPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
  maxRows = 5000
): Promise<T[]> {
  const results: T[] = []
  const chunk = 1000
  for (let from = 0; from < maxRows; from += chunk) {
    const { data, error } = await buildPage(from, from + chunk - 1)
    if (error || !data || data.length === 0) break
    results.push(...data)
    if (data.length < chunk) break
  }
  return results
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
  const [customers, setCustomers] = useState<Pick<Customer, 'id' | 'branch_id' | 'created_at'>[]>([])

  const [config, setConfig] = useState<BusinessReportConfig>({
    granularity: 'monthly',
    branchId: 'dagupan_main',
    anchorDate: todayStr,
    anchorMonth: todayStr.slice(0, 7),
    anchorYear: todayStr.slice(0, 4),
    compareEnabled: true,
    comparePreset: 'previous_period',
    compareCustomDate: addDaysYmd(todayStr, -1),
    compareCustomMonth: '2026-10',
    compareCustomYear: '2025',
  })

  const [activeTab, setActiveTab] = useState<'charts' | 'scorecard' | 'breakdown' | 'rankings' | 'activity'>('charts')

  // 20-row Pagination states
  const [slotPage, setSlotPage] = useState(1)
  const [itemPage, setItemPage] = useState(1)
  const [customerPage, setCustomerPage] = useState(1)
  const [supplierPage, setSupplierPage] = useState(1)
  const [activityPage, setActivityPage] = useState(1)
  const [activitySearch, setActivitySearch] = useState('')
  const [activityKindFilter, setActivityKindFilter] = useState<string>('all')

  const loadData = useCallback(async () => {
    setIsLoading(true)
    try {
      const supabase = createClient()
      const [txList, soList, accRes, recRes, expRes, poRes, custList] = await Promise.all([
        fetchPagedQuery<CashTransaction>((from, to) =>
          supabase
            .from('cash_transactions')
            .select('*, cash_accounts(id, account_name, branch_id, account_type), cash_categories(id, category_name, flow_type, accounting_bucket)')
            .order('created_at', { ascending: false })
            .range(from, to)
        ),
        fetchPagedQuery<SalesOrder>((from, to) =>
          supabase
            .from('sales_orders')
            .select('*, customers(id, name, contact_number, branch_id), items:sales_order_items(*)')
            .order('created_at', { ascending: false })
            .range(from, to)
        ),
        supabase.from('cash_accounts').select('*').eq('is_active', true),
        supabase.from('cash_reconciliations').select('*').order('shift_opened_at', { ascending: false }).limit(500),
        getExpenses(),
        supabase.from('purchase_orders').select('*').order('created_at', { ascending: false }).limit(1000),
        fetchPagedQuery<Pick<Customer, 'id' | 'branch_id' | 'created_at'>>(
          (from, to) =>
            supabase
              .from('customers')
              .select('id, branch_id, created_at')
              .order('created_at', { ascending: false })
              .range(from, to),
          10000
        ),
      ])

      setTransactions(txList)
      setSalesOrders(soList)
      setAccounts((accRes.data as CashAccount[]) || [])
      setReconciliations((recRes.data as CashReconciliation[]) || [])
      setExpenses(expRes.data || [])
      setPurchaseOrders((poRes.data as PurchaseOrder[]) || [])
      setCustomers(custList)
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
    })
  }, [config, transactions, accounts, reconciliations, salesOrders, expenses, purchaseOrders, customers])

  // Auto-snap on initial load to the latest active month if current month has zero records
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

  // Reset table pagination whenever report config changes
  useEffect(() => {
    setSlotPage(1)
    setItemPage(1)
    setCustomerPage(1)
    setSupplierPage(1)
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

  const { primary, compare } = report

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
    },
    {
      label: 'Bank Deposits & Draws',
      val: primary.bankDeposits + primary.ownerDraws,
      cmpVal: compare ? compare.bankDeposits + compare.ownerDraws : 0,
      favorableUp: null,
      sub: `BDO: ${PHP(primary.bankDeposits)} · Owner Draw: ${PHP(primary.ownerDraws)}`,
      accent: 'text-slate-900',
      icon: Layers,
      iconBg: 'bg-slate-100 text-slate-700',
    },
    {
      label: 'Unpaid Collectibles (AR)',
      val: primary.unpaidArBalance,
      cmpVal: compare?.unpaidArBalance ?? 0,
      favorableUp: false,
      sub: `${primary.newCustomersCount} new customers · ${primary.shiftCount} shift closings`,
      accent: 'text-amber-700',
      icon: Users,
      iconBg: 'bg-amber-50 text-amber-600',
    },
  ]

  return (
    <DashboardShell>
      <div className="p-4 sm:p-6 lg:p-8 space-y-6">
        {/* ── 1. Header ───────────────────────────────────────────────── */}
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-2xl font-black tracking-tight text-slate-900">
                Business Reports
              </h1>
              <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-xs font-bold text-indigo-800">
                Daily · Weekly · Monthly · Yearly
              </span>
              <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-xs font-bold text-emerald-800">
                {primary.branchLabel}
              </span>
            </div>
            <p className="mt-1 text-xs sm:text-sm text-slate-500">
              View daily, weekly, monthly, or yearly sales, expenses, and profits — and compare periods or branches side by side.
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
          {/* Top Row: Granularity Tabs + Store Switcher */}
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

            {/* Store / Branch Filter */}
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

          {/* Bottom Row: Period A Selector + Compare Mode */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="flex items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50/60 px-3 py-1.5">
                <Calendar className="h-3.5 w-3.5 text-indigo-600" />
                <span className="text-[11px] font-bold text-indigo-700">Period A:</span>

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
                      title="Pick any day inside the week (Mon–Sun)"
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

            {/* Comparison Mode Controls */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setConfig((prev) => ({ ...prev, compareEnabled: !prev.compareEnabled }))}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition',
                  config.compareEnabled
                    ? 'border-teal-300 bg-teal-50 text-teal-800'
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
                    onChange={(e) =>
                      setConfig((prev) => ({ ...prev, comparePreset: e.target.value as ComparePreset }))
                    }
                    className="rounded-xl border border-teal-200 bg-teal-50/50 px-3 py-1.5 text-xs font-bold text-slate-800 focus:outline-none"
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
                    <div className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1">
                      <span className="text-[11px] font-bold text-slate-500">Period B:</span>
                      {(config.granularity === 'daily' || config.granularity === 'weekly') && (
                        <input
                          type="date"
                          value={config.compareCustomDate || ''}
                          onChange={(e) =>
                            setConfig((prev) => ({ ...prev, compareCustomDate: e.target.value }))
                          }
                          className="bg-transparent text-xs font-bold text-slate-800 focus:outline-none"
                        />
                      )}
                      {config.granularity === 'monthly' && (
                        <input
                          type="month"
                          value={config.compareCustomMonth || ''}
                          onChange={(e) =>
                            setConfig((prev) => ({ ...prev, compareCustomMonth: e.target.value }))
                          }
                          className="bg-transparent text-xs font-bold text-slate-800 focus:outline-none"
                        />
                      )}
                      {config.granularity === 'yearly' && (
                        <select
                          value={config.compareCustomYear || ''}
                          onChange={(e) =>
                            setConfig((prev) => ({ ...prev, compareCustomYear: e.target.value }))
                          }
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
            <div className="rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2 flex flex-wrap items-center gap-2 text-xs text-slate-600">
              <span className="font-bold text-indigo-700">
                Period A: {primary.branchLabel} · {primary.label}
              </span>
              <span className="text-slate-400 font-bold">VS</span>
              <span className="font-bold text-teal-700">
                Period B: {compare.branchLabel} · {compare.label}
              </span>
            </div>
          )}
        </div>

        {/* ── Print-Only Header ───────────────────────────────────────── */}
        <div className="hidden print:block border-b-2 border-slate-900 pb-3 mb-4">
          <h2 className="text-xl font-black text-slate-900">
            JAPA Global — {config.granularity.toUpperCase()} Business Report ({primary.branchLabel})
          </h2>
          <p className="text-xs text-slate-600 mt-1">
            Period A: {primary.label}
            {compare ? `  |  Compared Against: ${compare.branchLabel} · ${compare.label}` : ''}
          </p>
        </div>

        {/* ── 3. Auto Plain-English Highlights ────────────────────────── */}
        {report.insights.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
            {report.insights.map((ins, idx) => (
              <div
                key={idx}
                className={cn(
                  'rounded-xl border bg-white p-3.5 shadow-2xs flex items-start gap-3',
                  ins.tone === 'positive'
                    ? 'border-l-4 border-l-emerald-500 border-slate-200'
                    : ins.tone === 'warning'
                    ? 'border-l-4 border-l-amber-500 border-slate-200'
                    : 'border-l-4 border-l-indigo-500 border-slate-200'
                )}
              >
                <div className="mt-0.5 shrink-0">
                  {ins.tone === 'positive' ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  ) : ins.tone === 'warning' ? (
                    <AlertTriangle className="h-4 w-4 text-amber-600" />
                  ) : (
                    <Info className="h-4 w-4 text-indigo-600" />
                  )}
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-black text-slate-900">{ins.title}</p>
                  <p className="text-[11px] text-slate-600 mt-0.5 leading-relaxed">{ins.detail}</p>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* ── 4. Six Summary KPI Cards with Period B Comparison ───────── */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {kpiCards.map((c) => {
            const Icon = c.icon
            const diff = c.val - c.cmpVal
            const pct = compare && Math.abs(c.cmpVal) > 0.01 ? Number(((diff / Math.abs(c.cmpVal)) * 100).toFixed(1)) : null
            return (
              <div
                key={c.label}
                className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs flex flex-col justify-between"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-bold uppercase tracking-wider text-slate-500">{c.label}</p>
                    <p className={cn('mt-1.5 text-2xl sm:text-3xl font-black tracking-tight tabular-nums', c.accent)}>
                      {PHP_DEC(c.val)}
                    </p>
                  </div>
                  <div className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl', c.iconBg)}>
                    <Icon className="h-5 w-5" />
                  </div>
                </div>

                <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-500">{c.sub}</span>
                  {compare && (
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] text-slate-400">
                        vs {PHP(c.cmpVal)}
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
              { id: 'charts', label: 'Graphs & Visual Trends', icon: FileBarChart2 },
              { id: 'scorecard', label: compare ? 'Side-by-Side Comparison Scorecard' : 'Profit & Cash Scorecard', icon: ArrowLeftRight },
              { id: 'breakdown', label: `Time Breakdown (${report.overlaySeries.length})`, icon: Calendar },
              { id: 'rankings', label: 'Top Items, Customers & Sewers', icon: Award },
              { id: 'activity', label: `All Activity Entries (${primary.activityRows.length})`, icon: Layers },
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
            {/* TAB 1: GRAPHS & VISUAL TRENDS */}
            {activeTab === 'charts' && <BusinessReportsCharts report={report} />}

            {/* TAB 2: SIDE-BY-SIDE COMPARISON SCORECARD */}
            {activeTab === 'scorecard' && (
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-3">Line Item</th>
                      <th className="px-4 py-3 text-right">
                        {primary.branchLabel} · {primary.shortLabel}
                      </th>
                      {compare && (
                        <>
                          <th className="px-4 py-3 text-right">
                            {compare.branchLabel} · {compare.shortLabel}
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
                        <tr
                          key={row.key}
                          className={cn(
                            'hover:bg-slate-50/70',
                            isHighlight && 'bg-slate-50/90 font-bold'
                          )}
                        >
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
                          <td className="px-4 py-3 text-right font-bold text-slate-900 tabular-nums">
                            {fmtVal(row.primaryVal)}
                          </td>
                          {compare && (
                            <>
                              <td className="px-4 py-3 text-right font-semibold text-slate-600 tabular-nums">
                                {fmtVal(row.compareVal)}
                              </td>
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
            )}

            {/* TAB 3: TIME BREAKDOWN TABLE (20 ROWS MAX PER PAGE) */}
            {activeTab === 'breakdown' && (
              <div className="rounded-xl border border-slate-200 overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500 border-b border-slate-200">
                      <tr>
                        <th className="px-4 py-3">Period Slot</th>
                        <th className="px-4 py-3 text-right">Money In</th>
                        {compare && <th className="px-4 py-3 text-right">Compare Money In</th>}
                        {compare && <th className="px-4 py-3 text-right">Diff</th>}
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
                              {slot.subLabel && (
                                <span className="ml-1.5 text-[10px] font-normal text-slate-400">
                                  ({slot.subLabel})
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-2.5 text-right font-bold text-indigo-700 tabular-nums">
                              {PHP_DEC(slot.primaryMoneyIn)}
                            </td>
                            {compare && (
                              <td className="px-4 py-2.5 text-right text-slate-600 tabular-nums">
                                {PHP_DEC(slot.compareMoneyIn)}
                              </td>
                            )}
                            {compare && (
                              <td className="px-4 py-2.5 text-right tabular-nums">
                                <span className={cn('font-bold', diff >= 0 ? 'text-emerald-700' : 'text-rose-700')}>
                                  {diff >= 0 ? '+' : ''}
                                  {PHP_DEC(diff)}
                                </span>
                              </td>
                            )}
                            <td className="px-4 py-2.5 text-right text-rose-700 tabular-nums">
                              {PHP_DEC(slot.primaryCosts)}
                            </td>
                            <td
                              className={cn(
                                'px-4 py-2.5 text-right font-bold tabular-nums',
                                slot.primaryProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'
                              )}
                            >
                              {PHP_DEC(slot.primaryProfit)}
                            </td>
                            <td className="px-4 py-2.5 text-right font-semibold text-slate-700">
                              {slot.primaryOrders}
                            </td>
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
                  rightSlot={
                    <span className="font-bold text-slate-700">
                      Period Total Money In: {PHP_DEC(primary.moneyIn)}
                    </span>
                  }
                />
              </div>
            )}

            {/* TAB 4: TOP ITEMS, TOP CUSTOMERS & SEWER PAYOUTS (20 ROWS MAX EACH) */}
            {activeTab === 'rankings' && (
              <div className="space-y-6">
                {/* Top Items */}
                <div className="rounded-xl border border-slate-200 overflow-hidden">
                  <div className="bg-slate-50 px-4 py-3 border-b border-slate-200 flex items-center justify-between">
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
                              <td className="px-4 py-2.5 text-right font-bold text-indigo-700 tabular-nums">
                                {PHP_DEC(it.revenue)}
                              </td>
                              <td className="px-4 py-2.5 text-right text-slate-500">{it.sharePct}%</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                  <TablePagination
                    currentPage={itemPage}
                    totalItems={primary.topItems.length}
                    pageSize={PAGE_SIZE}
                    onPageChange={setItemPage}
                    itemLabel="items"
                  />
                </div>

                {/* Top Customers */}
                <div className="rounded-xl border border-slate-200 overflow-hidden">
                  <div className="bg-slate-50 px-4 py-3 border-b border-slate-200 flex items-center justify-between">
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
                              <td className="px-4 py-2.5 text-right font-bold text-emerald-700 tabular-nums">
                                {PHP_DEC(cu.totalPaid)}
                              </td>
                              <td className="px-4 py-2.5 text-right font-semibold text-amber-700 tabular-nums">
                                {cu.balanceDue > 0 ? PHP_DEC(cu.balanceDue) : '—'}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                  <TablePagination
                    currentPage={customerPage}
                    totalItems={primary.topCustomers.length}
                    pageSize={PAGE_SIZE}
                    onPageChange={setCustomerPage}
                    itemLabel="customers"
                  />
                </div>

                {/* Suppliers & Dagupan Sewers */}
                <div className="rounded-xl border border-slate-200 overflow-hidden">
                  <div className="bg-slate-50 px-4 py-3 border-b border-slate-200 flex items-center justify-between">
                    <h4 className="text-xs font-black uppercase tracking-wider text-slate-700">
                      Suppliers &amp; Dagupan Sewers Paid ({primary.supplierPayouts.length})
                    </h4>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50/50 text-[11px] font-bold text-slate-500 border-b border-slate-100">
                        <tr>
                          <th className="px-4 py-2.5">Supplier / Sewer</th>
                          <th className="px-4 py-2.5 text-right">Cash Payouts</th>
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
                              <td className="px-4 py-2.5 text-right font-bold text-rose-700 tabular-nums">
                                {PHP_DEC(sp.amountPaid)}
                              </td>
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
                  <TablePagination
                    currentPage={supplierPage}
                    totalItems={primary.supplierPayouts.length}
                    pageSize={PAGE_SIZE}
                    onPageChange={setSupplierPage}
                    itemLabel="payees"
                  />
                </div>
              </div>
            )}

            {/* TAB 5: ALL ACTIVITY ENTRIES (20 ROWS MAX PER PAGE) */}
            {activeTab === 'activity' && (
              <div className="space-y-4">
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
                      placeholder="Search by ref #, description, customer, or sewer..."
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
                  <TablePagination
                    currentPage={activityPage}
                    totalItems={filteredActivity.length}
                    pageSize={PAGE_SIZE}
                    onPageChange={setActivityPage}
                    itemLabel="entries"
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </DashboardShell>
  )
}
