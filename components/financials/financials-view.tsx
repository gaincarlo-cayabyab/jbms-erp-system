'use client'

import { useState, useEffect, useMemo, useTransition } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { toast } from 'sonner'
import DashboardShell from '@/components/dashboard-shell'
import FinancialsSummaryCards from './financials-summary-cards'
import FinancialsChartsAndAdvisor from './financials-charts-and-advisor'
import TablePagination from '@/components/ui/table-pagination'
import ExpenseFormModal from './expense-form-modal'
import { createClient } from '@/lib/supabase/client'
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
import { buildMonthlyCashflowAnalytics, type AnalyticsFilter } from '@/lib/cashflow/analytics'
import { VehicleBadge } from '@/components/ui/shipping-vehicle-picker'
import {
  DollarSign,
  TrendingUp,
  Receipt,
  Plus,
  Search,
  Filter,
  RefreshCw,
  Calendar,
  CreditCard,
  Building,
  Trash2,
  CheckCircle2,
  AlertCircle,
  X,
  ArrowUpRight,
  ArrowDownRight,
  FileSpreadsheet,
  Sparkles,
} from 'lucide-react'

export default function FinancialsView() {
  const { activeBranchId } = useBranch()
  const searchParams = useSearchParams()
  const [activeTab, setActiveTab] = useState<'income' | 'expenses' | 'pnl'>('income')
  const [salesOrders, setSalesOrders] = useState<SalesOrder[]>([])
  const [expenses, setExpenses] = useState<Expense[]>([])
  const [cashTransactions, setCashTransactions] = useState<CashTransaction[]>([])
  const [cashAccounts, setCashAccounts] = useState<CashAccount[]>([])
  const [reconciliations, setReconciliations] = useState<CashReconciliation[]>([])
  const [posSalesTotal, setPosSalesTotal] = useState(0)
  const [isLoading, setIsLoading] = useState(true)
  const [isUsingMockNotice, setIsUsingMockNotice] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [expenseCategoryFilter, setExpenseCategoryFilter] = useState('all')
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

  // URL query check (e.g. /financials?new=true)
  useEffect(() => {
    if (searchParams.get('new') === 'true') {
      setIsExpenseModalOpen(true)
    }
  }, [searchParams])

  // Load Income (Sales Orders), Expenses, Cashflow & Payroll
  const loadFinancialData = async () => {
    setIsLoading(true)
    setIsUsingMockNotice(null)
    try {
      const supabase = createClient()

      const [soRes, expRes, txRes, accRes, recRes] = await Promise.all([
        supabase
          .from('sales_orders')
          .select('*, customers(*), items:sales_order_items(*)')
          .order('created_at', { ascending: false })
          .limit(1000),
        getExpenses(),
        supabase
          .from('cash_transactions')
          .select('*, cash_accounts(id, account_name, branch_id, account_type), cash_categories(id, category_name, flow_type, accounting_bucket)')
          .order('created_at', { ascending: false })
          .limit(1000),
        supabase.from('cash_accounts').select('*').eq('is_active', true),
        supabase.from('cash_reconciliations').select('*').order('created_at', { ascending: false }).limit(100),
      ])

      if (soRes.error) console.warn('Sales orders error:', soRes.error.message)
      const soList = (soRes.data as SalesOrder[]) || []
      setSalesOrders(soList)

      setExpenses(expRes.data)
      if (expRes.isUsingMock && expRes.error) {
        setIsUsingMockNotice(expRes.error)
      }

      const txList = (txRes.data as CashTransaction[]) || []
      setCashTransactions(txList)
      setCashAccounts((accRes.data as CashAccount[]) || [])
      setReconciliations((recRes.data as CashReconciliation[]) || [])

      const totalPos = txList
        .filter((t) => t.source_module === 'pos' && t.flow_type === 'inflow' && t.status === 'completed')
        .reduce((acc, t) => acc + (Number(t.amount) || 0), 0)
      setPosSalesTotal(totalPos)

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

  // Realtime sync — auto-refresh when sales orders, expenses, or cash transactions change
  useEffect(() => {
    const supabase = createClient()
    const channel = supabase
      .channel('financials-realtime-sync')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'sales_orders' }, () => {
        loadFinancialData()
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'expenses' }, () => {
        loadFinancialData()
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'cash_transactions' }, () => {
        loadFinancialData()
      })
      .subscribe()
    return () => {
      supabase.removeChannel(channel)
    }
  }, [])

  const handleExpenseCreated = (_newExp: Expense) => {
    // Reload full data so all totals (income + expenses) are consistent
    loadFinancialData()
    toast.success('Expense recorded — financials updated.')
  }

  const confirm = useConfirm()

  const handleDeleteExpense = async (id: string, desc: string) => {
    const ok = await confirm({
      title: 'Delete Expense Voucher?',
      message: `Are you sure you want to delete "${desc}"? This will update accounting totals.`,
      confirmText: 'Delete Entry',
      variant: 'danger',
    })
    if (!ok) return
    await removeExpense(id)
    // Reload full financial data so all metrics recalculate correctly
    await loadFinancialData()
    toast.success('Expense entry removed — financials updated.')
  }

  // Financial Metrics Calculations
  const metrics = useMemo(() => {
    const paidOrders = salesOrders.filter((o) => o.payment_status === 'Paid')
    const partialOrders = salesOrders.filter((o) => o.payment_status === 'Partial')
    const unpaidOrders = salesOrders.filter((o) => o.payment_status !== 'Paid')

    // Count POS orders already stored in sales_orders
    const posInSales = paidOrders.filter((o) => o.order_number?.startsWith('INV-'))
    const posInSalesTotal = posInSales.reduce((sum, o) => sum + (Number(o.total_amount) || 0), 0)
    const extraPosTotal = Math.max(0, posSalesTotal - posInSalesTotal)

    const grossRevenue =
      paidOrders.reduce((sum, o) => sum + (Number(o.total_amount) || 0), 0) +
      partialOrders.reduce((sum, o) => sum + (Number(o.amount_paid) || 0), 0) +
      extraPosTotal

    const accountsReceivable = unpaidOrders.reduce((sum, o) => {
      if (o.payment_status === 'Partial' && o.balance_due !== undefined) {
        return sum + (Number(o.balance_due) || 0)
      }
      return sum + (Number(o.total_amount) || 0)
    }, 0)

    const totalExpenses = expenses.reduce(
      (sum, e) => sum + (Number(e.amount) || 0),
      0
    )

    return {
      grossRevenue,
      totalExpenses,
      accountsReceivable,
      paidOrdersCount: paidOrders.length + partialOrders.length,
      unpaidOrdersCount: unpaidOrders.length,
      posSalesTotal,
    }
  }, [salesOrders, expenses, posSalesTotal])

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

  // Filtered Income (Sales Orders)
  const filteredIncome = useMemo(() => {
    return salesOrders.filter((order) => {
      const q = searchQuery.toLowerCase().trim()
      const customerName = (order.customers?.name || order.recipient_name || '').toLowerCase()
      const matchesSearch =
        !q ||
        order.order_number.toLowerCase().includes(q) ||
        customerName.includes(q)

      if (!matchesSearch) return false

      if (paymentStatusFilter !== 'all' && order.payment_status !== paymentStatusFilter) {
        return false
      }

      return true
    })
  }, [salesOrders, searchQuery, paymentStatusFilter])

  // Filtered Expenses
  const filteredExpenses = useMemo(() => {
    return expenses.filter((exp) => {
      const q = searchQuery.toLowerCase().trim()
      const matchesSearch =
        !q ||
        exp.description.toLowerCase().includes(q) ||
        exp.category.toLowerCase().includes(q) ||
        exp.reference_no?.toLowerCase().includes(q)

      if (!matchesSearch) return false

      if (expenseCategoryFilter !== 'all' && exp.category !== expenseCategoryFilter) {
        return false
      }

      return true
    })
  }, [expenses, searchQuery, expenseCategoryFilter])

  const PAGE_SIZE = 20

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

  // Categories list for filter
  const expenseCategories = useMemo(() => {
    const set = new Set<string>()
    expenses.forEach((e) => set.add(e.category))
    return Array.from(set).sort()
  }, [expenses])

  const formatCurrency = (val: number | string) => {
    return new Intl.NumberFormat('en-PH', {
      style: 'currency',
      currency: 'PHP',
      minimumFractionDigits: 2,
    }).format(Number(val) || 0)
  }

  const formatDate = (dateStr: string) => {
    if (!dateStr) return '—'
    return new Date(dateStr).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    })
  }

  return (
    <DashboardShell>
      <div className="p-4 sm:p-6 lg:p-8 space-y-6">
        {/* Page Header */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-bold tracking-tight text-zinc-900">
                Profit &amp; Reports
              </h1>
              <span className="rounded-full bg-blue-100 px-2.5 py-0.5 text-xs font-semibold text-blue-800">
                Monthly Summary
              </span>
            </div>
            <p className="mt-1 text-sm text-zinc-500">
              See how much your shop earned, spent on supplies and bills, and netted each month.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                startTransition(() => {
                  loadFinancialData()
                })
              }}
              disabled={isLoading || isPending}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs font-semibold text-zinc-700 shadow-2xs hover:bg-zinc-50 hover:text-zinc-900 transition disabled:opacity-50"
              title="Refresh Financials"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>

            {/* Direct Link to Cashier POS Terminal */}
            <Link
              href="/pos"
              onClick={() => requestAppFullscreen()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-700 shadow-2xs hover:bg-rose-100 transition active:scale-95"
              title="Launch Cashier POS Register"
            >
              <Receipt className="h-3.5 w-3.5" />
              <span>🛒 Cashier POS</span>
            </Link>

            <button
              type="button"
              onClick={() => setIsExpenseModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-bold text-white shadow-2xs hover:bg-rose-700 transition active:scale-95"
            >
              <Plus className="h-4 w-4" />
              <span>Record Expense</span>
            </button>
          </div>
        </div>

        {/* Metric Cards */}
        <FinancialsSummaryCards
          grossRevenue={metrics.grossRevenue}
          totalExpenses={metrics.totalExpenses}
          accountsReceivable={metrics.accountsReceivable}
          paidOrdersCount={metrics.paidOrdersCount}
          unpaidOrdersCount={metrics.unpaidOrdersCount}
          isLoading={isLoading}
        />

        {/* Informative notice for cloud DB sync */}
        {isUsingMockNotice && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-800 flex items-start gap-2.5">
            <AlertCircle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
            <div className="flex-1">
              <p className="font-semibold">Local Storage Mode Active</p>
              <p className="mt-0.5">{isUsingMockNotice}</p>
            </div>
          </div>
        )}

        {/* Main Tabbed Container */}
        <div className="rounded-xl border border-zinc-200 bg-white shadow-sm overflow-hidden">
          {/* Tab Navigation */}
          <div className="border-b border-zinc-200 bg-zinc-50/50">
            <div className="flex border-b border-zinc-200 px-4 pt-2">
              <button
                type="button"
                onClick={() => {
                  setActiveTab('income')
                  setSearchQuery('')
                }}
                className={`inline-flex items-center gap-1.5 border-b-2 px-4 py-2.5 text-xs font-semibold transition ${
                  activeTab === 'income'
                    ? 'border-emerald-600 text-emerald-700'
                    : 'border-transparent text-zinc-500 hover:text-zinc-800'
                }`}
              >
                <ArrowUpRight className="h-4 w-4 text-emerald-600" />
                <span>Sales Income ({salesOrders.length})</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveTab('expenses')
                  setSearchQuery('')
                  setExpensePage(1)
                }}
                className={`inline-flex items-center gap-1.5 border-b-2 px-4 py-2.5 text-xs font-semibold transition ${
                  activeTab === 'expenses'
                    ? 'border-rose-600 text-rose-700'
                    : 'border-transparent text-zinc-500 hover:text-zinc-800'
                }`}
              >
                <ArrowDownRight className="h-4 w-4 text-rose-600" />
                <span>Shop Expenses ({expenses.length})</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('pnl')}
                className={`inline-flex items-center gap-1.5 border-b-2 px-4 py-2.5 text-xs font-semibold transition ${
                  activeTab === 'pnl'
                    ? 'border-indigo-600 text-indigo-700'
                    : 'border-transparent text-zinc-500 hover:text-zinc-800'
                }`}
              >
                <Sparkles className="h-4 w-4 text-indigo-600" />
                <span>Profit Summary &amp; Charts</span>
              </button>
            </div>

            {/* Search and Filters row (for Income & Expenses tabs) */}
            {activeTab !== 'pnl' && (
              <div className="p-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div className="relative flex-1 max-w-md">
                  <Search className="absolute left-3 top-2.5 h-4 w-4 text-zinc-400" />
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
                        ? 'Search income by order # or customer...'
                        : 'Search expenses by description, category, or ref...'
                    }
                    className="w-full rounded-lg border border-zinc-300 py-2 pl-9 pr-9 text-sm text-zinc-900 placeholder-zinc-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100 transition"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('')
                        setIncomePage(1)
                        setExpensePage(1)
                      }}
                      className="absolute right-2.5 top-2.5 text-zinc-400 hover:text-zinc-600"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {activeTab === 'income' ? (
                    <div className="flex items-center gap-1.5">
                      <Filter className="h-3.5 w-3.5 text-zinc-400" />
                      <select
                        value={paymentStatusFilter}
                        onChange={(e) => {
                          setPaymentStatusFilter(e.target.value)
                          setIncomePage(1)
                        }}
                        className="rounded-lg border border-zinc-300 bg-white py-1.5 px-2.5 text-xs font-medium text-zinc-700 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
                      >
                        <option value="all">All Payment Statuses</option>
                        <option value="Paid">Fully Paid (Realized Revenue)</option>
                        <option value="Partial">Partial Payment</option>
                        <option value="Pending">Pending / Receivables</option>
                        <option value="Overdue">Overdue Invoices</option>
                      </select>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      <Filter className="h-3.5 w-3.5 text-zinc-400" />
                      <select
                        value={expenseCategoryFilter}
                        onChange={(e) => {
                          setExpenseCategoryFilter(e.target.value)
                          setExpensePage(1)
                        }}
                        className="rounded-lg border border-zinc-300 bg-white py-1.5 px-2.5 text-xs font-medium text-zinc-700 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
                      >
                        <option value="all">All Expense Categories</option>
                        {expenseCategories.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {(searchQuery || paymentStatusFilter !== 'all' || expenseCategoryFilter !== 'all') && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('')
                        setPaymentStatusFilter('all')
                        setExpenseCategoryFilter('all')
                        setIncomePage(1)
                        setExpensePage(1)
                      }}
                      className="text-xs text-blue-600 hover:text-blue-800 font-medium px-2 py-1"
                    >
                      Reset filters
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* TAB 1: INCOME TABLE */}
          {activeTab === 'income' && (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm text-zinc-600">
                <thead className="border-b border-zinc-200 bg-zinc-50 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                  <tr>
                    <th scope="col" className="px-6 py-3.5">Sales Order #</th>
                    <th scope="col" className="px-6 py-3.5">Customer / Client</th>
                    <th scope="col" className="px-6 py-3.5">Branch</th>
                    <th scope="col" className="px-6 py-3.5">Payment Status</th>
                    <th scope="col" className="px-6 py-3.5 text-right">Order Amount</th>
                    <th scope="col" className="px-6 py-3.5 text-right">Date</th>
                    <th scope="col" className="px-6 py-3.5 text-center">Settlement</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200">
                  {isLoading ? (
                    Array.from({ length: 4 }).map((_, i) => (
                      <tr key={i} className="animate-pulse">
                        <td className="px-6 py-4"><div className="h-4 w-28 rounded bg-zinc-200" /></td>
                        <td className="px-6 py-4"><div className="h-4 w-36 rounded bg-zinc-200" /></td>
                        <td className="px-6 py-4"><div className="h-4 w-20 rounded bg-zinc-200" /></td>
                        <td className="px-6 py-4"><div className="h-5 w-16 rounded-full bg-zinc-200" /></td>
                        <td className="px-6 py-4 text-right"><div className="h-4 w-20 rounded bg-zinc-200 ml-auto" /></td>
                        <td className="px-6 py-4 text-right"><div className="h-3 w-16 rounded bg-zinc-200 ml-auto" /></td>
                        <td className="px-6 py-4 text-center"><div className="h-4 w-16 rounded bg-zinc-200 mx-auto" /></td>
                      </tr>
                    ))
                  ) : pagedIncome.length > 0 ? (
                    pagedIncome.map((order) => {
                      const isPaid = order.payment_status === 'Paid'
                      return (
                        <tr key={order.id} className="hover:bg-zinc-50/70 transition-colors">
                          <td className="px-6 py-4">
                            <span className="font-mono text-xs font-bold text-blue-700">
                              {order.order_number}
                            </span>
                            {order.dispatch_vehicle && (
                              <div className="mt-1">
                                <VehicleBadge vehicleId={order.dispatch_vehicle} compact />
                              </div>
                            )}
                          </td>
                          <td className="px-6 py-4">
                            <p className="font-semibold text-zinc-900 truncate">
                              {order.customers?.name || order.recipient_name || 'Walk-in Customer'}
                            </p>
                            {order.fulfillment_type && (
                              <p className="text-[10px] text-zinc-400">
                                {order.fulfillment_type === 'walk_in' ? '🛍️ Walk-in (Cash & Carry)' :
                                 order.fulfillment_type === 'pickup' ? '📦 Store Pickup' :
                                 '🚚 Delivery'}
                              </p>
                            )}
                          </td>
                          <td className="px-6 py-4 text-xs text-zinc-600">
                            {order.branch || 'dagupan_main'}
                          </td>
                          <td className="px-6 py-4">
                            <span
                              className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                                isPaid
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : order.payment_status === 'Partial'
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-zinc-100 text-zinc-700'
                              }`}
                            >
                              {order.payment_status}
                            </span>
                          </td>
                          <td className="px-6 py-4 text-right font-bold text-zinc-900">
                            <span className={isPaid ? 'text-emerald-700' : 'text-zinc-800'}>
                              +{formatCurrency(order.total_amount)}
                            </span>
                          </td>
                          <td className="px-6 py-4 text-right text-xs text-zinc-500">
                            {formatDate(order.created_at)}
                          </td>
                          <td className="px-6 py-4 text-center">
                            {!isPaid && order.order_type !== 'quotation' ? (
                              <button
                                type="button"
                                onClick={() => setCollectOrder(order)}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-700 transition"
                              >
                                Collect
                              </button>
                            ) : (
                              <span className="text-[11px] text-zinc-400">—</span>
                            )}
                          </td>
                        </tr>
                      )
                    })
                  ) : (
                    <tr>
                      <td colSpan={7} className="px-6 py-12 text-center text-xs text-zinc-500">
                        No sales order transactions found.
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
                  <span className="font-semibold text-emerald-700">
                    Total Realized: {formatCurrency(metrics.grossRevenue)}
                  </span>
                }
              />
            </div>
          )}

          {/* TAB 2: EXPENSES TABLE */}
          {activeTab === 'expenses' && (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm text-zinc-600">
                <thead className="border-b border-zinc-200 bg-zinc-50 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                  <tr>
                    <th scope="col" className="px-6 py-3.5">Category</th>
                    <th scope="col" className="px-6 py-3.5">Description</th>
                    <th scope="col" className="px-6 py-3.5">Payment Method</th>
                    <th scope="col" className="px-6 py-3.5">Ref No.</th>
                    <th scope="col" className="px-6 py-3.5">Branch</th>
                    <th scope="col" className="px-6 py-3.5 text-right">Amount</th>
                    <th scope="col" className="px-6 py-3.5 text-right">Date</th>
                    <th scope="col" className="px-6 py-3.5 text-center">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200">
                  {isLoading ? (
                    Array.from({ length: 4 }).map((_, i) => (
                      <tr key={i} className="animate-pulse">
                        <td className="px-6 py-4"><div className="h-4 w-24 rounded bg-zinc-200" /></td>
                        <td className="px-6 py-4"><div className="h-4 w-40 rounded bg-zinc-200" /></td>
                        <td className="px-6 py-4"><div className="h-4 w-20 rounded bg-zinc-200" /></td>
                        <td className="px-6 py-4"><div className="h-4 w-20 rounded bg-zinc-200" /></td>
                        <td className="px-6 py-4"><div className="h-4 w-20 rounded bg-zinc-200" /></td>
                        <td className="px-6 py-4 text-right"><div className="h-4 w-20 rounded bg-zinc-200 ml-auto" /></td>
                        <td className="px-6 py-4 text-right"><div className="h-3 w-16 rounded bg-zinc-200 ml-auto" /></td>
                        <td className="px-6 py-4 text-center"><div className="h-6 w-8 rounded bg-zinc-200 mx-auto" /></td>
                      </tr>
                    ))
                  ) : pagedExpenses.length > 0 ? (
                    pagedExpenses.map((exp) => (
                      <tr key={exp.id} className="hover:bg-zinc-50/70 transition-colors">
                        <td className="px-6 py-4">
                          <span className="inline-flex items-center rounded-md bg-zinc-100 border border-zinc-200 px-2 py-0.5 text-xs font-semibold text-zinc-800">
                            {exp.category}
                          </span>
                        </td>
                        <td className="px-6 py-4 font-medium text-zinc-900 max-w-xs truncate">
                          {exp.description}
                        </td>
                        <td className="px-6 py-4 text-xs text-zinc-600">
                          {exp.payment_method}
                        </td>
                        <td className="px-6 py-4 font-mono text-xs text-zinc-500">
                          {exp.reference_no || '—'}
                        </td>
                        <td className="px-6 py-4 text-xs text-zinc-600">
                          {exp.branch || 'Main Branch'}
                        </td>
                        <td className="px-6 py-4 text-right font-bold text-rose-700">
                          -{formatCurrency(exp.amount)}
                        </td>
                        <td className="px-6 py-4 text-right text-xs text-zinc-500">
                          {formatDate(exp.date)}
                        </td>
                        <td className="px-6 py-4 text-center">
                          <button
                            type="button"
                            onClick={() => handleDeleteExpense(exp.id, exp.description)}
                            className="rounded p-1 text-zinc-400 hover:text-rose-600 hover:bg-zinc-100 transition"
                            title="Remove expense"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={8} className="px-6 py-12 text-center text-xs text-zinc-500">
                        No expenses recorded matching the criteria.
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
                itemLabel="expense items"
                rightSlot={
                  <span className="font-semibold text-rose-700">
                    Total Disbursed: {formatCurrency(metrics.totalExpenses)}
                  </span>
                }
              />
            </div>
          )}

          {/* TAB 3: P&L, AI ADVISOR & VISUAL REPORTS */}
          {activeTab === 'pnl' && (
            <div className="p-4 sm:p-6 space-y-8 bg-slate-50/50">
              <MonthlyFilterBar
                filter={analyticsFilter}
                monthOptions={cashflowAnalytics.monthOptions}
                onChange={(next) => {
                  if (next.selectedMonth !== analyticsFilter.selectedMonth) {
                    setHasManualMonthSelect(true)
                  }
                  setAnalyticsFilter(next)
                }}
                onPrintReport={() => window.print()}
              />

              <CashflowChartsSuite analytics={cashflowAnalytics} mode="financials" />

              <MonthlyReportsPanel
                analytics={cashflowAnalytics}
                onCollectBalance={(ord) => setCollectOrder(ord)}
              />

              {/* AI Business Health Evaluator & Interactive Charts */}
              <FinancialsChartsAndAdvisor
                grossRevenue={metrics.grossRevenue}
                totalExpenses={metrics.totalExpenses}
                accountsReceivable={metrics.accountsReceivable}
                salesOrders={salesOrders}
                expenses={expenses}
                posSalesTotal={metrics.posSalesTotal}
              />

              {/* Statement Summary Card */}
              <div className="max-w-3xl mx-auto rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm space-y-6">
                <div>
                  <h2 className="text-base font-bold text-zinc-900">
                    Profit & Loss Statement Summary
                  </h2>
                  <p className="text-xs text-zinc-500">
                    Operating cash flow comparing realized revenue against operational expenditures.
                  </p>
                </div>

                <div className="space-y-3 divide-y divide-zinc-100 text-sm">
                  <div className="flex items-center justify-between pt-2">
                    <span className="font-semibold text-zinc-700">Gross Realized Revenue</span>
                    <span className="font-bold text-emerald-700">
                      +{formatCurrency(metrics.grossRevenue)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between pt-3">
                    <span className="font-semibold text-zinc-700">Total Operating Expenses</span>
                    <span className="font-bold text-rose-700">
                      -{formatCurrency(metrics.totalExpenses)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between pt-4 border-t-2 border-zinc-300">
                    <div>
                      <span className="text-base font-bold text-zinc-900">Net Operating Profit</span>
                      <p className="text-xs text-zinc-500">
                        {metrics.grossRevenue >= metrics.totalExpenses ? 'Net Gain' : 'Net Deficit'}
                      </p>
                    </div>
                    <span
                      className={`text-xl font-bold ${
                        metrics.grossRevenue >= metrics.totalExpenses
                          ? 'text-emerald-700'
                          : 'text-rose-700'
                      }`}
                    >
                      {formatCurrency(metrics.grossRevenue - metrics.totalExpenses)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between pt-3 bg-zinc-50 p-3 rounded-lg border border-zinc-200">
                    <div>
                      <span className="text-xs font-semibold text-zinc-700">
                        Uncollected Accounts Receivable
                      </span>
                      <p className="text-[11px] text-zinc-500">
                        Outstanding client orders awaiting collection
                      </p>
                    </div>
                    <span className="text-sm font-bold text-amber-700">
                      {formatCurrency(metrics.accountsReceivable)}
                    </span>
                  </div>
                </div>

                {/* Progress bar comparison */}
                <div>
                  <div className="flex justify-between text-xs font-semibold text-zinc-600 mb-1.5">
                    <span>Revenue vs. Expense Ratio</span>
                    <span>
                      {metrics.grossRevenue + metrics.totalExpenses > 0
                        ? `${Math.round(
                            (metrics.grossRevenue /
                              (metrics.grossRevenue + metrics.totalExpenses)) *
                              100
                          )}% Revenue / ${Math.round(
                            (metrics.totalExpenses /
                              (metrics.grossRevenue + metrics.totalExpenses)) *
                              100
                          )}% Expenses`
                        : '0% / 0%'}
                    </span>
                  </div>
                  <div className="h-3 w-full overflow-hidden rounded-full bg-zinc-100 flex">
                    <div
                      className="bg-emerald-500 transition-all duration-500"
                      style={{
                        width: `${
                          metrics.grossRevenue + metrics.totalExpenses > 0
                            ? (metrics.grossRevenue /
                                (metrics.grossRevenue + metrics.totalExpenses)) *
                              100
                            : 50
                        }%`,
                      }}
                    />
                    <div
                      className="bg-rose-500 transition-all duration-500"
                      style={{
                        width: `${
                          metrics.grossRevenue + metrics.totalExpenses > 0
                            ? (metrics.totalExpenses /
                                (metrics.grossRevenue + metrics.totalExpenses)) *
                              100
                            : 50
                        }%`,
                      }}
                    />
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Record Expense Modal */}
      <ExpenseFormModal
        isOpen={isExpenseModalOpen}
        onClose={() => setIsExpenseModalOpen(false)}
        onSuccess={handleExpenseCreated}
      />

      {/* Collect AR Balance Modal */}
      <CollectBalanceModal
        isOpen={!!collectOrder}
        order={collectOrder}
        onClose={() => setCollectOrder(null)}
        onSuccess={() => loadFinancialData()}
      />
    </DashboardShell>
  )
}

