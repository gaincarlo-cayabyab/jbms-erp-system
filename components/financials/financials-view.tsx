'use client'

import { useState, useEffect, useMemo, useTransition } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { toast } from 'sonner'
import DashboardShell from '@/components/dashboard-shell'
import FinancialsSummaryCards from './financials-summary-cards'
import TablePagination from '@/components/ui/table-pagination'
import ExpenseFormModal from './expense-form-modal'
import { createClient } from '@/lib/supabase/client'
import { fetchPagedQuery } from '@/lib/supabase/paged-query'
import { getExpenses, removeExpense } from '@/lib/financials/expense-service'
import { useBranch } from '@/lib/branch-context'
import { Expense } from '@/types/financials'
import { SalesOrder } from '@/types/sales'
import type { CashAccount, CashReconciliation, CashTransaction } from '@/types/cash'
import { useConfirm } from '@/components/ui/confirm-dialog'
import { requestAppFullscreen } from '@/components/ui/auto-fullscreen'
import CollectBalanceModal from '@/components/sales/collect-balance-modal'
import MonthlyFilterBar from '@/components/analytics/MonthlyFilterBar'
import CashflowChartsSuite from '@/components/analytics/CashflowChartsSuite'
import MonthlyReportsPanel from '@/components/analytics/MonthlyReportsPanel'
import { buildMonthlyCashflowAnalytics, getBucket, normalizeBranch, type AnalyticsFilter } from '@/lib/cashflow/analytics'
import { VehicleBadge } from '@/components/ui/shipping-vehicle-picker'
import SearchableSelect from '@/components/ui/searchable-select'
import { cn } from '@/lib/utils'
import {
  Receipt,
  Plus,
  Search,
  Filter,
  RefreshCw,
  Trash2,
  AlertCircle,
  X,
  ArrowUpRight,
  ArrowDownRight,
  Sparkles,
  FileBarChart2,
  Wallet,
  ExternalLink,
} from 'lucide-react'

interface UnifiedExpenseEntry {
  id: string
  source: 'voucher' | 'cash_tx'
  bucket: 'operating_outflow' | 'owner_draw'
  category: string
  description: string
  payee: string
  payment_method: string
  reference_no: string
  branch: string
  amount: number
  date: string
  sourceModule: string
  salesOrderId?: string | null
  rawExpenseId?: string
}

export default function FinancialsView() {
  const { activeBranchId } = useBranch()
  const searchParams = useSearchParams()
  const [activeTab, setActiveTab] = useState<'pnl' | 'expenses' | 'income'>('pnl')
  const [salesOrders, setSalesOrders] = useState<SalesOrder[]>([])
  const [expenses, setExpenses] = useState<Expense[]>([])
  const [cashTransactions, setCashTransactions] = useState<CashTransaction[]>([])
  const [cashAccounts, setCashAccounts] = useState<CashAccount[]>([])
  const [reconciliations, setReconciliations] = useState<CashReconciliation[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [isUsingMockNotice, setIsUsingMockNotice] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [expenseCategoryFilter, setExpenseCategoryFilter] = useState('all')
  const [expenseBucketFilter, setExpenseBucketFilter] = useState<'operating_outflow' | 'owner_draw' | 'all'>('operating_outflow')
  const [paymentStatusFilter, setPaymentStatusFilter] = useState('all')
  const [incomePage, setIncomePage] = useState(1)
  const [expensePage, setExpensePage] = useState(1)
  const [isExpenseModalOpen, setIsExpenseModalOpen] = useState(false)
  const [collectOrder, setCollectOrder] = useState<SalesOrder | null>(null)
  const [isPending, startTransition] = useTransition()
  const [analyticsFilter, setAnalyticsFilter] = useState<AnalyticsFilter>({
    branchId: activeBranchId === 'manila_branch' ? 'manila_branch' : activeBranchId === 'all' ? 'all' : 'dagupan_main',
    periodMode: 'month',
    selectedMonth: new Date().toISOString().slice(0, 7),
  })
  const [hasManualMonthSelect, setHasManualMonthSelect] = useState(false)

  useEffect(() => {
    setAnalyticsFilter((prev) => ({
      ...prev,
      branchId: activeBranchId === 'manila_branch' ? 'manila_branch' : activeBranchId === 'all' ? 'all' : 'dagupan_main',
    }))
  }, [activeBranchId])

  useEffect(() => {
    if (searchParams.get('new') === 'true') {
      setIsExpenseModalOpen(true)
    }
    const tabParam = searchParams.get('tab')
    if (tabParam === 'expenses' || tabParam === 'income' || tabParam === 'pnl') {
      setActiveTab(tabParam)
    }
  }, [searchParams])

  // Load Income (Sales Orders), Direct Expense Vouchers, Cash Drawer Outflows & Accounts
  const loadFinancialData = async () => {
    setIsLoading(true)
    setIsUsingMockNotice(null)
    try {
      const supabase = createClient()

      const [soList, expRes, txList, accRes, recRes] = await Promise.all([
        fetchPagedQuery<SalesOrder>((from, to) =>
          supabase
            .from('sales_orders')
            .select(
              'id, order_number, customer_id, recipient_name, customer_notes, order_type, order_status, payment_status, fulfillment_type, dispatch_vehicle, branch, total_amount, amount_paid, balance_due, estimated_cost, created_at, customers(id, name, contact_number, branch_id), items:sales_order_items(id, item_name, quantity, unit_price, subtotal)',
              { count: 'exact' }
            )
            .order('created_at', { ascending: false })
            .range(from, to)
        ),
        getExpenses(),
        fetchPagedQuery<CashTransaction>((from, to) =>
          supabase
            .from('cash_transactions')
            .select(
              'id, transaction_no, branch_id, cash_account_id, category_id, flow_type, amount, payment_method, reference_no, source_module, status, payee_or_payer, notes, created_at, accounting_bucket, sales_order_id, staff_name, cash_accounts(id, account_name, branch_id, account_type), cash_categories(id, category_name, flow_type, accounting_bucket)',
              { count: 'exact' }
            )
            .order('created_at', { ascending: false })
            .range(from, to)
        ),
        supabase.from('cash_accounts').select('id, account_name, branch_id, account_type, current_balance, is_active').eq('is_active', true),
        supabase.from('cash_reconciliations').select('*').order('created_at', { ascending: false }).limit(500),
      ])

      setSalesOrders(soList)

      setExpenses(expRes.data)
      if (expRes.isUsingMock && expRes.error) {
        setIsUsingMockNotice(expRes.error)
      }

      setCashTransactions(txList)
      setCashAccounts((accRes.data as unknown as CashAccount[]) || [])
      setReconciliations((recRes.data as unknown as CashReconciliation[]) || [])

      if (!hasManualMonthSelect && txList.length > 0) {
        const curYm = analyticsFilter.selectedMonth
        const hasCur = txList.some((t) => (t.created_at || '').startsWith(curYm))
        if (!hasCur && txList[0].created_at) {
          const latestYm = txList[0].created_at.slice(0, 7)
          if (latestYm && latestYm !== curYm) {
            setAnalyticsFilter((prev) => ({ ...prev, selectedMonth: latestYm }))
          }
        }
      }
    } catch (err: unknown) {
      console.error('Failed to load financial data', err)
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => {
    loadFinancialData()
  }, [])

  // Realtime sync
  useEffect(() => {
    const supabase = createClient()
    const channel = supabase
      .channel('financials-realtime-sync')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'sales_orders' }, () => loadFinancialData())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'expenses' }, () => loadFinancialData())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'cash_transactions' }, () => loadFinancialData())
      .subscribe()
    return () => {
      supabase.removeChannel(channel)
    }
  }, [])

  const handleExpenseCreated = () => {
    loadFinancialData()
    toast.success('Expense recorded — monthly summary & cash drawer updated.')
  }

  const confirm = useConfirm()

  const handleDeleteExpense = async (entry: UnifiedExpenseEntry) => {
    if (entry.source !== 'voucher' || !entry.rawExpenseId) return
    const ok = await confirm({
      title: 'Delete Expense Voucher?',
      message: `Are you sure you want to delete "${entry.description}"? This will update accounting totals.`,
      confirmText: 'Delete Entry',
      variant: 'danger',
    })
    if (!ok) return
    await removeExpense(entry.rawExpenseId)
    await loadFinancialData()
    toast.success('Expense entry removed — financials updated.')
  }

  const cashflowAnalytics = useMemo(() => {
    return buildMonthlyCashflowAnalytics({
      transactions: cashTransactions,
      accounts: cashAccounts,
      reconciliations,
      salesOrders,
      expenses,
      filter: analyticsFilter,
    })
  }, [cashTransactions, cashAccounts, reconciliations, salesOrders, expenses, analyticsFilter])

  // Unify Direct Expense Vouchers + Cash Drawer Operating Outflows (deduped & period/branch matched)
  const unifiedExpenses = useMemo<UnifiedExpenseEntry[]>(() => {
    const list: UnifiedExpenseEntry[] = []
    const voucherRefs = new Set(expenses.map((e) => e.reference_no).filter(Boolean))

    // Helper for period range check matching analyticsFilter
    const matchesPeriod = (dateStr: string) => {
      if (!dateStr) return false
      const d = dateStr.slice(0, 10)
      const ym = dateStr.slice(0, 7)
      if (analyticsFilter.periodMode === 'all_time') return true
      if (analyticsFilter.periodMode === 'month') return ym === analyticsFilter.selectedMonth
      if (analyticsFilter.periodMode === 'custom') {
        if (analyticsFilter.customStart && d < analyticsFilter.customStart) return false
        if (analyticsFilter.customEnd && d > analyticsFilter.customEnd) return false
        return true
      }
      // last_3_months / last_6_months
      const n = analyticsFilter.periodMode === 'last_3_months' ? 3 : 6
      const [y, m] = analyticsFilter.selectedMonth.split('-').map(Number)
      const startDt = new Date(y, m - n, 1)
      const startYm = `${startDt.getFullYear()}-${String(startDt.getMonth() + 1).padStart(2, '0')}`
      return ym >= startYm && ym <= analyticsFilter.selectedMonth
    }

    // 1) Operating Outflows & Owner Draws from cash_transactions
    cashTransactions.forEach((tx) => {
      if (tx.status !== 'completed' || tx.flow_type !== 'outflow') return
      const b = getBucket(tx)
      if (b !== 'operating_outflow' && b !== 'owner_draw') return
      const txBranch = normalizeBranch(tx.branch_id)
      if (analyticsFilter.branchId !== 'all' && txBranch !== analyticsFilter.branchId) return
      if (!matchesPeriod(tx.created_at)) return
      if (tx.reference_no && voucherRefs.has(tx.reference_no)) return

      const catName = tx.cash_categories?.category_name || (b === 'owner_draw' ? 'Owner / Executive Draw' : 'Store Expense')
      list.push({
        id: `tx-${tx.id}`,
        source: 'cash_tx',
        bucket: b,
        category: catName,
        description: tx.notes || tx.payee_or_payer || catName,
        payee: tx.payee_or_payer || tx.staff_name || '—',
        payment_method: (tx.payment_method || 'cash').toUpperCase(),
        reference_no: tx.reference_no || tx.transaction_no,
        branch: txBranch === 'manila_branch' ? 'Manila Hub' : 'Dagupan Main',
        amount: Number(tx.amount) || 0,
        date: tx.created_at,
        sourceModule: tx.source_module || 'manual',
        salesOrderId: tx.sales_order_id,
      })
    })

    // 2) Direct vouchers from expenses table
    expenses.forEach((exp) => {
      const expBranch = normalizeBranch(exp.branch)
      if (analyticsFilter.branchId !== 'all' && expBranch !== analyticsFilter.branchId) return
      if (!matchesPeriod(exp.date || exp.created_at)) return

      list.push({
        id: `exp-${exp.id}`,
        source: 'voucher',
        bucket: 'operating_outflow',
        category: exp.category,
        description: exp.description,
        payee: 'Direct Voucher',
        payment_method: exp.payment_method || 'Cash',
        reference_no: exp.reference_no || '—',
        branch: expBranch === 'manila_branch' ? 'Manila Hub' : 'Dagupan Main',
        amount: Number(exp.amount) || 0,
        date: exp.date || exp.created_at,
        sourceModule: 'voucher',
        rawExpenseId: exp.id,
      })
    })

    return list.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
  }, [cashTransactions, expenses, analyticsFilter])

  const operatingExpenseEntries = useMemo(
    () => unifiedExpenses.filter((e) => e.bucket === 'operating_outflow'),
    [unifiedExpenses]
  )

  const branchSalesOrders = useMemo(() => {
    return salesOrders.filter((order) => {
      if (analyticsFilter.branchId !== 'all' && normalizeBranch(order.branch) !== analyticsFilter.branchId) {
        return false
      }
      if (analyticsFilter.periodMode === 'month') {
        return (order.created_at || '').slice(0, 7) === analyticsFilter.selectedMonth
      }
      return true
    })
  }, [salesOrders, analyticsFilter])

  const filteredIncome = useMemo(() => {
    return branchSalesOrders.filter((order) => {
      const q = searchQuery.toLowerCase().trim()
      const customerName = (order.customers?.name || order.recipient_name || '').toLowerCase()
      const matchesSearch =
        !q ||
        order.order_number.toLowerCase().includes(q) ||
        customerName.includes(q) ||
        (order.customer_notes || '').toLowerCase().includes(q)
      if (!matchesSearch) return false
      if (paymentStatusFilter !== 'all' && order.payment_status !== paymentStatusFilter) return false
      return true
    })
  }, [branchSalesOrders, searchQuery, paymentStatusFilter])

  const filteredExpenses = useMemo(() => {
    return unifiedExpenses.filter((exp) => {
      if (expenseBucketFilter !== 'all' && exp.bucket !== expenseBucketFilter) return false
      if (expenseCategoryFilter !== 'all' && exp.category !== expenseCategoryFilter) return false
      const q = searchQuery.toLowerCase().trim()
      if (!q) return true
      return (
        exp.description.toLowerCase().includes(q) ||
        exp.category.toLowerCase().includes(q) ||
        exp.payee.toLowerCase().includes(q) ||
        exp.reference_no.toLowerCase().includes(q)
      )
    })
  }, [unifiedExpenses, expenseBucketFilter, expenseCategoryFilter, searchQuery])

  const filteredExpenseTotal = useMemo(
    () => filteredExpenses.reduce((sum, e) => sum + e.amount, 0),
    [filteredExpenses]
  )

  const PAGE_SIZE = 10

  const pagedIncome = useMemo(() => {
    const totalPages = Math.max(1, Math.ceil(filteredIncome.length / PAGE_SIZE))
    const safePage = Math.min(incomePage, totalPages)
    return filteredIncome.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)
  }, [filteredIncome, incomePage])

  const pagedExpenses = useMemo(() => {
    const totalPages = Math.max(1, Math.ceil(filteredExpenses.length / PAGE_SIZE))
    const safePage = Math.min(expensePage, totalPages)
    return filteredExpenses.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)
  }, [filteredExpenses, expensePage])

  const expenseCategories = useMemo(() => {
    const set = new Set<string>()
    unifiedExpenses.forEach((e) => set.add(e.category))
    return Array.from(set).sort()
  }, [unifiedExpenses])

  const formatCurrency = (val: number | string) =>
    new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', minimumFractionDigits: 2 }).format(Number(val) || 0)

  const formatDate = (dateStr: string) => {
    if (!dateStr) return '—'
    return new Date(dateStr).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
  }

  return (
    <DashboardShell>
      <div className="p-4 sm:p-6 lg:p-8 space-y-6">
        {/* Crisp Light Header */}
        <div className="rounded-3xl border border-teal-200/90 bg-gradient-to-r from-teal-50/90 via-white to-indigo-50/90 p-5 sm:p-6 shadow-xs flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-2xl font-black tracking-tight text-slate-900">
                Profit &amp; Monthly Summary
              </h1>
              <span className="rounded-full bg-teal-100 border border-teal-200 px-2.5 py-0.5 text-xs font-bold text-teal-800">
                Unified Expenses &amp; Cashflow Statement
              </span>
            </div>
            <p className="mt-1 text-xs sm:text-sm text-slate-600">
              Every peso earned vs. every payroll, sewer payout, courier fee, and supply cost—synced live from Cash Drawers &amp; Vouchers.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => startTransition(() => { loadFinancialData() })}
              disabled={isLoading || isPending}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 shadow-2xs hover:bg-slate-50 transition disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>

            <Link
              href="/reports"
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-bold text-indigo-700 shadow-2xs hover:bg-indigo-100 transition"
            >
              <FileBarChart2 className="h-3.5 w-3.5" />
              <span>AI Period Compare →</span>
            </Link>

            <Link
              href="/cash-management"
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700 shadow-2xs hover:bg-emerald-100 transition"
            >
              <Wallet className="h-3.5 w-3.5" />
              <span>Cash &amp; Bank</span>
            </Link>

            <Link
              href="/pos"
              onClick={() => requestAppFullscreen()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 shadow-2xs hover:bg-rose-100 transition"
            >
              <Receipt className="h-3.5 w-3.5" />
              <span>POS</span>
            </Link>

            <button
              type="button"
              onClick={() => setIsExpenseModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs hover:bg-rose-700 transition active:scale-95"
            >
              <Plus className="h-4 w-4" />
              <span>Record Expense</span>
            </button>
          </div>
        </div>

        {/* Single Unified Period & Branch Filter Bar governing KPIs + Tabs */}
        <MonthlyFilterBar
          filter={analyticsFilter}
          monthOptions={cashflowAnalytics.monthOptions}
          onChange={(next) => {
            if (next.selectedMonth !== analyticsFilter.selectedMonth) {
              setHasManualMonthSelect(true)
            }
            setAnalyticsFilter(next)
            setExpensePage(1)
            setIncomePage(1)
          }}
          onPrintReport={() => window.print()}
        />

        {/* 4 Unified Metric Cards (Real Numbers Matching Statement) */}
        <FinancialsSummaryCards
          grossRevenue={cashflowAnalytics.kpis.storeRevenue}
          totalExpenses={cashflowAnalytics.kpis.trueOperatingOutflows}
          expenseCount={operatingExpenseEntries.length}
          ownerDraws={cashflowAnalytics.kpis.ownerDraws}
          accountsReceivable={cashflowAnalytics.kpis.accountsReceivable}
          paidOrdersCount={cashflowAnalytics.kpis.validOrderCount}
          unpaidOrdersCount={cashflowAnalytics.kpis.unpaidOrderCount}
          periodLabel={cashflowAnalytics.periodLabel}
          isLoading={isLoading}
        />

        {isUsingMockNotice && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-800 flex items-start gap-2.5">
            <AlertCircle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
            <div className="flex-1">
              <p className="font-semibold">Notice</p>
              <p className="mt-0.5">{isUsingMockNotice}</p>
            </div>
          </div>
        )}

        {/* Main Tabbed Container */}
        <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs overflow-hidden">
          <div className="border-b border-slate-200 bg-slate-50/70">
            <div className="flex flex-wrap border-b border-slate-200 px-4 pt-2 gap-1">
              <button
                type="button"
                onClick={() => setActiveTab('pnl')}
                className={cn(
                  'inline-flex items-center gap-1.5 border-b-2 px-4 py-2.5 text-xs font-bold transition',
                  activeTab === 'pnl'
                    ? 'border-indigo-600 text-indigo-700'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                )}
              >
                <Sparkles className="h-4 w-4 text-indigo-600" />
                <span>1. Monthly Summary &amp; Z-Read Charts</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveTab('expenses')
                  setSearchQuery('')
                  setExpensePage(1)
                }}
                className={cn(
                  'inline-flex items-center gap-1.5 border-b-2 px-4 py-2.5 text-xs font-bold transition',
                  activeTab === 'expenses'
                    ? 'border-rose-600 text-rose-700'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                )}
              >
                <ArrowDownRight className="h-4 w-4 text-rose-600" />
                <span>2. Shop Expenses Ledger ({operatingExpenseEntries.length})</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveTab('income')
                  setSearchQuery('')
                  setIncomePage(1)
                }}
                className={cn(
                  'inline-flex items-center gap-1.5 border-b-2 px-4 py-2.5 text-xs font-bold transition',
                  activeTab === 'income'
                    ? 'border-emerald-600 text-emerald-700'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                )}
              >
                <ArrowUpRight className="h-4 w-4 text-emerald-600" />
                <span>3. Sales Income &amp; Receivables ({branchSalesOrders.length})</span>
              </button>
            </div>

            {activeTab !== 'pnl' && (
              <div className="p-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div className="relative flex-1 max-w-md">
                  <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value)
                      setIncomePage(1)
                      setExpensePage(1)
                    }}
                    placeholder={
                      activeTab === 'income'
                        ? 'Search income by order #, customer, or items...'
                        : 'Search expenses by payee, category, note, or ref...'
                    }
                    className="w-full rounded-xl border border-slate-300 bg-white py-2 pl-9 pr-9 text-xs sm:text-sm text-slate-900 placeholder-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('')
                        setIncomePage(1)
                        setExpensePage(1)
                      }}
                      className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {activeTab === 'income' ? (
                    <div className="flex items-center gap-1.5">
                      <Filter className="h-3.5 w-3.5 text-slate-400" />
                      <select
                        value={paymentStatusFilter}
                        onChange={(e) => {
                          setPaymentStatusFilter(e.target.value)
                          setIncomePage(1)
                        }}
                        className="rounded-xl border border-slate-300 bg-white py-1.5 px-2.5 text-xs font-semibold text-slate-700 focus:border-indigo-500 focus:outline-none"
                      >
                        <option value="all">All Payment Statuses</option>
                        <option value="Paid">Fully Paid</option>
                        <option value="Partial">Partial Payment</option>
                        <option value="Pending">Pending / Unpaid AR</option>
                        <option value="Overdue">Overdue Invoices</option>
                      </select>
                    </div>
                  ) : (
                    <>
                      <div className="inline-flex rounded-xl border border-slate-200 bg-white p-0.5">
                        {[
                          { id: 'operating_outflow', label: 'Store Operating Expenses' },
                          { id: 'owner_draw', label: 'Owner Draws' },
                          { id: 'all', label: 'All Outflows' },
                        ].map((b) => (
                          <button
                            key={b.id}
                            type="button"
                            onClick={() => {
                              setExpenseBucketFilter(b.id as typeof expenseBucketFilter)
                              setExpensePage(1)
                            }}
                            className={cn(
                              'rounded-lg px-2.5 py-1 text-[11px] font-bold transition',
                              expenseBucketFilter === b.id
                                ? 'bg-rose-600 text-white shadow-2xs'
                                : 'text-slate-600 hover:bg-slate-50'
                            )}
                          >
                            {b.label}
                          </button>
                        ))}
                      </div>

                      <SearchableSelect
                        compact
                        value={expenseCategoryFilter}
                        onChange={(val) => {
                          setExpenseCategoryFilter(val)
                          setExpensePage(1)
                        }}
                        emptyOptionValue="all"
                        emptyOptionLabel="All Expense Categories"
                        placeholder="All Expense Categories"
                        searchPlaceholder="Search expense category…"
                        buttonClassName="rounded-xl border-slate-300 bg-white min-w-[175px]"
                        options={expenseCategories.map((c) => ({ value: c, label: c }))}
                      />
                    </>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* TAB 1: CLEAN MONTHLY SUMMARY, WATERFALL, EXPENSE DONUT & Z-READ PANEL */}
          {activeTab === 'pnl' && (
            <div className="p-4 sm:p-6 space-y-6 bg-slate-50/50">
              {isLoading && cashTransactions.length === 0 ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                    {Array.from({ length: 4 }).map((_, i) => (
                      <div key={i} className="rounded-2xl bg-white border border-slate-200 p-4 flex items-center justify-center text-xs font-semibold text-slate-400">
                        Loading…
                      </div>
                    ))}
                  </div>
                  <div className="rounded-2xl bg-white border border-slate-200 py-14 flex flex-col items-center justify-center gap-2 text-center">
                    <RefreshCw className="h-4 w-4 animate-spin text-teal-600" />
                    <span className="text-xs font-bold text-slate-600">Loading Monthly Cashflow Waterfall &amp; Expense Charts…</span>
                  </div>
                  <div className="rounded-2xl bg-white border border-slate-200 py-12 flex items-center justify-center gap-2 text-xs font-bold text-slate-500">
                    <span>Loading Monthly Cashflow Statement &amp; Daily Z-Read…</span>
                  </div>
                </div>
              ) : (
                <>
                  <CashflowChartsSuite analytics={cashflowAnalytics} mode="financials" />
                  <MonthlyReportsPanel
                    analytics={cashflowAnalytics}
                    onCollectBalance={(ord) => setCollectOrder(ord)}
                  />
                </>
              )}
            </div>
          )}

          {/* TAB 2: UNIFIED SHOP EXPENSES LEDGER */}
          {activeTab === 'expenses' && (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs text-slate-600">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-5 py-3.5">Date &amp; Source</th>
                    <th className="px-5 py-3.5">Category</th>
                    <th className="px-5 py-3.5">Payee / Description</th>
                    <th className="px-5 py-3.5">Method &amp; Ref</th>
                    <th className="px-5 py-3.5">Branch</th>
                    <th className="px-5 py-3.5 text-right">Amount</th>
                    <th className="px-5 py-3.5 text-center">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {isLoading ? (
                    <tr>
                      <td colSpan={7} className="px-6 py-12 text-center text-xs font-semibold text-slate-500">
                        <RefreshCw className="inline h-3.5 w-3.5 animate-spin mr-1.5 text-rose-600" />
                        Loading shop expenses ledger…
                      </td>
                    </tr>
                  ) : pagedExpenses.length > 0 ? (
                    pagedExpenses.map((exp) => (
                      <tr key={exp.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="px-5 py-3.5 whitespace-nowrap">
                          <p className="font-semibold text-slate-900">{formatDate(exp.date)}</p>
                          <span
                            className={cn(
                              'inline-block mt-0.5 rounded px-1.5 py-0.2 text-[10px] font-bold',
                              exp.bucket === 'owner_draw'
                                ? 'bg-violet-50 text-violet-700 border border-violet-200'
                                : exp.source === 'voucher'
                                ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            )}
                          >
                            {exp.bucket === 'owner_draw'
                              ? 'Owner Draw'
                              : exp.source === 'voucher'
                              ? 'Direct Voucher'
                              : exp.sourceModule === 'procurement'
                              ? 'PO / Sewer Settlement'
                              : 'Cash Register Paid Out'}
                          </span>
                        </td>
                        <td className="px-5 py-3.5">
                          <span className="inline-flex items-center rounded-md bg-rose-50 border border-rose-200 px-2 py-0.5 text-[11px] font-bold text-rose-800">
                            {exp.category}
                          </span>
                        </td>
                        <td className="px-5 py-3.5 max-w-xs">
                          <p className="font-bold text-slate-900 truncate">{exp.payee}</p>
                          <p className="text-[11px] text-slate-500 truncate" title={exp.description}>
                            {exp.description}
                          </p>
                        </td>
                        <td className="px-5 py-3.5">
                          <span className="text-[11px] font-semibold text-slate-700">{exp.payment_method}</span>
                          <p className="font-mono text-[10px] text-slate-400">{exp.reference_no}</p>
                        </td>
                        <td className="px-5 py-3.5 text-slate-600 font-medium whitespace-nowrap">
                          {exp.branch}
                        </td>
                        <td className="px-5 py-3.5 text-right font-black text-rose-700 tabular-nums whitespace-nowrap">
                          -{formatCurrency(exp.amount)}
                        </td>
                        <td className="px-5 py-3.5 text-center whitespace-nowrap">
                          {exp.source === 'voucher' ? (
                            <button
                              type="button"
                              onClick={() => handleDeleteExpense(exp)}
                              className="rounded-lg border border-slate-200 p-1.5 text-slate-400 hover:text-rose-600 hover:border-rose-200 transition"
                              title="Remove expense voucher"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          ) : (
                            <Link
                              href="/cash-management"
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-50"
                              title="Inspect or reverse in Cash & Bank Journal"
                            >
                              <span>Cash Ledger</span>
                              <ExternalLink className="h-3 w-3 text-slate-400" />
                            </Link>
                          )}
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={7} className="px-6 py-12 text-center text-xs text-slate-500">
                        No expenses match the selected month, bucket, or search filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
              <TablePagination
                currentPage={expensePage}
                totalItems={filteredExpenses.length}
                pageSize={PAGE_SIZE}
                onPageChange={setExpensePage}
                itemLabel="expense entries"
                rightSlot={
                  <span className="font-bold text-rose-700 tabular-nums">
                    Showing Total: {formatCurrency(filteredExpenseTotal)}
                  </span>
                }
              />
            </div>
          )}

          {/* TAB 3: SALES INCOME & RECEIVABLES */}
          {activeTab === 'income' && (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs text-slate-600">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-5 py-3.5">Sales Order #</th>
                    <th className="px-5 py-3.5">Customer / Client</th>
                    <th className="px-5 py-3.5">Branch</th>
                    <th className="px-5 py-3.5">Payment Status</th>
                    <th className="px-5 py-3.5 text-right">Order Amount</th>
                    <th className="px-5 py-3.5 text-right">Date</th>
                    <th className="px-5 py-3.5 text-center">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {isLoading ? (
                    <tr>
                      <td colSpan={7} className="px-6 py-12 text-center text-xs font-semibold text-slate-500">
                        <RefreshCw className="inline h-3.5 w-3.5 animate-spin mr-1.5 text-emerald-600" />
                        Loading sales income &amp; receivables…
                      </td>
                    </tr>
                  ) : pagedIncome.length > 0 ? (
                    pagedIncome.map((order) => {
                      const isPaid = order.payment_status === 'Paid'
                      const custName = order.customers?.name || order.recipient_name || 'Walk-in Customer'
                      return (
                        <tr key={order.id} className="hover:bg-slate-50/70 transition-colors">
                          <td className="px-5 py-3.5">
                            <Link
                              href={`/sales?search=${encodeURIComponent(order.order_number)}`}
                              className="font-mono text-xs font-bold text-indigo-700 hover:underline"
                            >
                              {order.order_number}
                            </Link>
                            {order.dispatch_vehicle && (
                              <div className="mt-1">
                                <VehicleBadge vehicleId={order.dispatch_vehicle} compact />
                              </div>
                            )}
                          </td>
                          <td className="px-5 py-3.5">
                            <Link
                              href={`/customers?search=${encodeURIComponent(custName)}`}
                              className="font-bold text-slate-900 hover:text-indigo-700 hover:underline truncate block max-w-[200px]"
                            >
                              {custName}
                            </Link>
                            {order.fulfillment_type && (
                              <p className="text-[10px] text-slate-400">
                                {order.fulfillment_type === 'walk_in'
                                  ? 'Cash & Carry'
                                  : order.fulfillment_type === 'pickup'
                                  ? 'Store Pickup'
                                  : 'Delivery'}
                              </p>
                            )}
                          </td>
                          <td className="px-5 py-3.5 text-slate-600">
                            {normalizeBranch(order.branch) === 'manila_branch' ? 'Manila Hub' : 'Dagupan Main'}
                          </td>
                          <td className="px-5 py-3.5">
                            <span
                              className={cn(
                                'inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold',
                                isPaid
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : order.payment_status === 'Partial'
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-slate-100 text-slate-700'
                              )}
                            >
                              {order.payment_status}
                            </span>
                          </td>
                          <td className="px-5 py-3.5 text-right font-black tabular-nums">
                            <span className={isPaid ? 'text-emerald-700' : 'text-slate-900'}>
                              +{formatCurrency(order.total_amount)}
                            </span>
                          </td>
                          <td className="px-5 py-3.5 text-right text-slate-500 whitespace-nowrap">
                            {formatDate(order.created_at)}
                          </td>
                          <td className="px-5 py-3.5 text-center whitespace-nowrap">
                            {!isPaid && order.order_type !== 'quotation' ? (
                              <button
                                type="button"
                                onClick={() => setCollectOrder(order)}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-700 transition"
                              >
                                Collect
                              </button>
                            ) : (
                              <Link
                                href={`/sales?search=${encodeURIComponent(order.order_number)}`}
                                className="text-[11px] font-semibold text-indigo-600 hover:underline"
                              >
                                View Order
                              </Link>
                            )}
                          </td>
                        </tr>
                      )
                    })
                  ) : (
                    <tr>
                      <td colSpan={7} className="px-6 py-12 text-center text-xs text-slate-500">
                        No sales orders found for this period &amp; branch.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
              <TablePagination
                currentPage={incomePage}
                totalItems={filteredIncome.length}
                pageSize={PAGE_SIZE}
                onPageChange={setIncomePage}
                itemLabel="sales orders"
                rightSlot={
                  <span className="font-bold text-emerald-700">
                    Period Collected Revenue: {formatCurrency(cashflowAnalytics.kpis.storeRevenue)}
                  </span>
                }
              />
            </div>
          )}
        </div>
      </div>

      <ExpenseFormModal
        isOpen={isExpenseModalOpen}
        onClose={() => setIsExpenseModalOpen(false)}
        onSuccess={handleExpenseCreated}
      />

      <CollectBalanceModal
        isOpen={!!collectOrder}
        order={collectOrder}
        onClose={() => setCollectOrder(null)}
        onSuccess={() => loadFinancialData()}
      />
    </DashboardShell>
  )
}
