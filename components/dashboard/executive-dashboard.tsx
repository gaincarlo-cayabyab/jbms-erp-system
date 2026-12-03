'use client'

import { useState, useEffect, useCallback } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import {
  TrendingUp,
  Layers,
  AlertTriangle,
  Clock,
  ArrowRight,
  RefreshCw,
  Users,
  Wallet,
  ShoppingCart,
  Package,
  CheckCircle2,
  Calendar,
  Building2,
  FileText,
  DollarSign,
  ChevronRight,
  Sparkles,
  Receipt,
  BarChart3,
  HelpCircle,
  Banknote,
  Landmark,
} from 'lucide-react'
import StatCard from '@/components/stat-card'
import { cn } from '@/lib/utils'
import { createClient } from '@/lib/supabase/client'
import { fetchPagedQuery } from '@/lib/supabase/paged-query'
import { useBranch } from '@/lib/branch-context'
import { getExpenses } from '@/lib/financials/expense-service'
import type { SalesOrder } from '@/types/sales'
import type { JobOrder } from '@/types/production'
import type { ProductItem } from '@/types/inventory'
import { requestAppFullscreen } from '@/components/ui/auto-fullscreen'
import type { Expense } from '@/types/financials'
import type { CashAccount, CashReconciliation, CashTransaction } from '@/types/cash'
import { buildMonthlyCashflowAnalytics, type AnalyticsFilter } from '@/lib/cashflow/analytics'

const fmt = (n: number) =>
  new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' }).format(n)

interface ActivityItem {
  id: string
  type: 'sale' | 'job' | 'inventory' | 'customer'
  title: string
  subtitle: string
  timestamp: string
  amount?: number
  statusBadge: {
    label: string
    colorClass: string
  }
  href: string
}

export default function ExecutiveDashboard() {
  const searchParams = useSearchParams()
  const accessDenied = searchParams?.get('error') === 'access_denied'
  const { activeBranchId } = useBranch()

  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [lastUpdated, setLastUpdated] = useState<Date>(new Date())

  // Raw data from modules
  const [salesOrders, setSalesOrders] = useState<SalesOrder[]>([])
  const [jobOrders, setJobOrders] = useState<JobOrder[]>([])
  const [products, setProducts] = useState<ProductItem[]>([])
  const [customerCount, setCustomerCount] = useState<number>(0)
  const [expenses, setExpenses] = useState<Expense[]>([])
  const [cashAccounts, setCashAccounts] = useState<CashAccount[]>([])
  const [cashTransactions, setCashTransactions] = useState<CashTransaction[]>([])
  const [reconciliations, setReconciliations] = useState<CashReconciliation[]>([])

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

  // User state
  const [userRole, setUserRole] = useState('Admin')

  const fetchData = useCallback(async () => {
    try {
      const supabase = createClient()

      // Fetch user profile
      const { data: authData } = await supabase.auth.getUser()
      if (authData.user) {
        const { data: prof } = await supabase
          .from('profiles')
          .select('role, full_name')
          .eq('id', authData.user.id)
          .single()
        if (prof?.role) setUserRole(prof.role)
      }

      // Parallel fetch from Supabase tables
      const [
        salesRes,
        jobsRes,
        p1Res,
        p2Res,
        p3Res,
        customersSumRes,
        expensesRes,
        cashAccountsRes,
        cashTxRes,
        recsRes,
      ] = await Promise.allSettled([
        fetchPagedQuery<SalesOrder>((from, to) =>
          supabase
            .from('sales_orders')
            .select('*, customers(name), items:sales_order_items(*)', { count: 'exact' })
            .order('created_at', { ascending: false })
            .range(from, to)
        ),
        supabase.from('job_orders').select('*').order('created_at', { ascending: false }),
        supabase.from('products_and_inventory').select('*').order('sku', { ascending: true }).range(0, 999),
        supabase.from('products_and_inventory').select('*').order('sku', { ascending: true }).range(1000, 1999),
        supabase.from('products_and_inventory').select('*').order('sku', { ascending: true }).range(2000, 2999),
        supabase.rpc('get_customer_summary', { p_branch_id: activeBranchId || 'all' }),
        getExpenses(),
        supabase.from('cash_accounts').select('*'),
        fetchPagedQuery<CashTransaction>((from, to) =>
          supabase
            .from('cash_transactions')
            .select('*, cash_accounts(id, account_name, branch_id, account_type), cash_categories(id, category_name, flow_type, accounting_bucket)', { count: 'exact' })
            .order('created_at', { ascending: false })
            .range(from, to)
        ),
        supabase.from('cash_reconciliations').select('*').order('created_at', { ascending: false }).limit(500),
      ])

      if (salesRes.status === 'fulfilled' && salesRes.value) {
        let orders = salesRes.value
        if (activeBranchId && activeBranchId !== 'all') {
          orders = orders.filter((o) => {
            if (!o.branch) return true
            const b = o.branch.toLowerCase()
            return activeBranchId === 'dagupan_main' ? b.includes('dagupan') : b.includes('manila')
          })
        }
        setSalesOrders(orders)
      }

      if (jobsRes.status === 'fulfilled' && jobsRes.value.data) {
        setJobOrders(jobsRes.value.data as JobOrder[])
      }

      const b1 = p1Res.status === 'fulfilled' ? (p1Res.value.data as ProductItem[]) || [] : []
      const b2 = p2Res.status === 'fulfilled' ? (p2Res.value.data as ProductItem[]) || [] : []
      const b3 = p3Res.status === 'fulfilled' ? (p3Res.value.data as ProductItem[]) || [] : []
      let prods = [...b1, ...b2, ...b3]

      // If viewing a specific branch, apply branch-level inventory_stock numbers across all 3 ranges
      if (activeBranchId && activeBranchId !== 'all') {
        const [sb1, sb2, sb3] = await Promise.all([
          supabase
            .from('inventory_stock')
            .select('product_id, quantity_on_hand, reserved_quantity, in_transit_quantity, quarantine_quantity, reorder_level')
            .eq('branch_id', activeBranchId)
            .range(0, 999),
          supabase
            .from('inventory_stock')
            .select('product_id, quantity_on_hand, reserved_quantity, in_transit_quantity, quarantine_quantity, reorder_level')
            .eq('branch_id', activeBranchId)
            .range(1000, 1999),
          supabase
            .from('inventory_stock')
            .select('product_id, quantity_on_hand, reserved_quantity, in_transit_quantity, quarantine_quantity, reorder_level')
            .eq('branch_id', activeBranchId)
            .range(2000, 2999),
        ])

        const bStock = [...(sb1.data || []), ...(sb2.data || []), ...(sb3.data || [])]
        if (bStock.length > 0) {
          const bsMap = new Map(bStock.map((s) => [s.product_id, s]))
          prods = prods.map((p) => {
            const bs = bsMap.get(p.id)
            if (bs) {
              return {
                ...p,
                stock_quantity: bs.quantity_on_hand ?? p.stock_quantity,
                reserved_stock: bs.reserved_quantity ?? p.reserved_stock,
                in_transit_stock: bs.in_transit_quantity ?? p.in_transit_stock,
                quarantine_stock: bs.quarantine_quantity ?? p.quarantine_stock,
                reorder_level: bs.reorder_level ?? p.reorder_level,
              }
            }
            return p
          })
        }
      }
      setProducts(prods)

      if (customersSumRes.status === 'fulfilled' && customersSumRes.value.data) {
        const sumData = customersSumRes.value.data as { total?: number }
        setCustomerCount(Number(sumData?.total) || 0)
      }

      if (expensesRes.status === 'fulfilled') {
        let exps = expensesRes.value.data || []
        if (activeBranchId && activeBranchId !== 'all') {
          exps = exps.filter((e) => {
            if (!e.branch) return true
            const b = e.branch.toLowerCase()
            return activeBranchId === 'dagupan_main' ? b.includes('dagupan') : b.includes('manila')
          })
        }
        setExpenses(exps)
      }

      if (cashAccountsRes.status === 'fulfilled' && cashAccountsRes.value.data) {
        setCashAccounts(cashAccountsRes.value.data as CashAccount[])
      }

      if (cashTxRes.status === 'fulfilled' && cashTxRes.value) {
        const txs = cashTxRes.value
        setCashTransactions(txs)
        if (!hasManualMonthSelect && txs.length > 0) {
          const curYm = analyticsFilter.selectedMonth
          const hasCur = txs.some((t) => (t.created_at || '').startsWith(curYm))
          if (!hasCur && txs[0].created_at) {
            const latestYm = txs[0].created_at.slice(0, 7)
            if (latestYm && latestYm !== curYm) {
              setAnalyticsFilter((prev) => ({ ...prev, selectedMonth: latestYm }))
            }
          }
        }
      }

      if (recsRes.status === 'fulfilled' && recsRes.value.data) {
        setReconciliations(recsRes.value.data as CashReconciliation[])
      }

      setLastUpdated(new Date())
    } catch {
      // Graceful fallback
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [activeBranchId, hasManualMonthSelect, analyticsFilter.selectedMonth])

  useEffect(() => {
    fetchData()
  }, [fetchData])

  // Realtime synchronization across all operational tables
  useEffect(() => {
    const supabase = createClient()
    const channel = supabase
      .channel('dashboard-realtime-sync')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'sales_orders' }, () => {
        fetchData()
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'products_and_inventory' }, () => {
        fetchData()
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'inventory_stock' }, () => {
        fetchData()
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'job_orders' }, () => {
        fetchData()
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'expenses' }, () => {
        fetchData()
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'cash_transactions' }, () => {
        fetchData()
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'cash_accounts' }, () => {
        fetchData()
      })
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [fetchData])

  async function handleRefresh() {
    setRefreshing(true)
    await fetchData()
  }

  // ── Metrics Calculation ────────────────────────────────────────────────────

  // 1. Sales & Revenue & Net Profit
  const totalRevenue = salesOrders.reduce((sum, o) => sum + (Number(o.total_amount) || 0), 0)
  const paidOrders = salesOrders.filter((o) => o.payment_status === 'Paid')
  const pendingSales = salesOrders.filter((o) => o.payment_status !== 'Paid' && o.order_type !== 'quotation')
  const accountsReceivable = pendingSales.reduce(
    (sum, o) =>
      sum +
      (o.balance_due !== undefined && o.balance_due !== null
        ? Number(o.balance_due)
        : Math.max(0, Number(o.total_amount) - Number(o.amount_paid || 0))),
    0
  )

  const cashflowAnalytics = buildMonthlyCashflowAnalytics({
    transactions: cashTransactions,
    accounts: cashAccounts,
    reconciliations,
    salesOrders,
    expenses,
    filter: analyticsFilter,
  })

  // Today's Sales Calculation
  const todayStr = new Date().toISOString().slice(0, 10)
  const todaySalesOrders = salesOrders.filter(
    (o) => o.created_at && o.created_at.slice(0, 10) === todayStr
  )
  const todayRevenue = todaySalesOrders.reduce(
    (sum, o) => sum + (Number(o.total_amount) || 0),
    0
  )

  // Cashier Till Balances (Focus on Dagupan Cash Drawer 01)
  const dagupanTill = cashAccounts.find(
    (a) => a.account_type === 'cash_drawer' && a.branch_id === 'dagupan_main'
  )
  const manilaTill = cashAccounts.find(
    (a) => a.account_type === 'cash_drawer' && a.branch_id === 'manila_branch'
  )
  const primaryTill = activeBranchId === 'manila_branch' ? manilaTill : dagupanTill
  const primaryTillBalance = Number(primaryTill?.current_balance) || 0
  const secondaryTill = activeBranchId === 'manila_branch' ? dagupanTill : manilaTill
  const secondaryTillBalance = Number(secondaryTill?.current_balance) || 0

  // Total Liquid Cash across all accounts (Till, Safes, Vaults & Commercial Reserves)
  const branchCashAccounts = cashAccounts.filter((a) => {
    if (!activeBranchId || activeBranchId === 'all') return true
    return a.branch_id === activeBranchId
  })
  const totalLiquidCash = branchCashAccounts.reduce(
    (sum, a) => sum + (Number(a.current_balance) || 0),
    0
  )

  const periodRev = cashTransactions.length > 0 ? cashflowAnalytics.kpis.storeRevenue : totalRevenue
  const periodExp = cashTransactions.length > 0 ? cashflowAnalytics.kpis.trueOperatingOutflows : expenses.reduce((sum, e) => sum + (Number(e.amount) || 0), 0)
  const netProfit = periodRev - periodExp
  const profitMargin = periodRev > 0 ? Math.round((netProfit / periodRev) * 100) : 0
  const healthScore = Math.max(
    25,
    Math.min(
      99,
      50 +
        (profitMargin >= 30 ? 30 : profitMargin > 0 ? 15 : periodRev === 0 && periodExp === 0 ? 10 : -20) +
        (periodRev > 10000 ? 15 : periodRev > 0 ? 5 : 0) -
        (accountsReceivable > 25000 ? 15 : 0)
    )
  )

  // 2. Production
  const activeJobs = jobOrders.filter(
    (j) => !['Completed', 'Delivered', 'Done', 'Cancelled'].includes(j.stage_status)
  )
  const completedJobs = jobOrders.filter((j) =>
    ['Completed', 'Delivered', 'Done'].includes(j.stage_status)
  )

  // 3. Inventory — Low stock warnings
  const lowStockItems = products.filter((p) => {
    const stock = Number(p.stock_quantity) || 0
    const reorder = Number(p.reorder_level) || 10
    return stock > 0 && stock <= reorder
  })

  // 4. Build Unified Recent Activity
  const activities: ActivityItem[] = []

  // Add recent sales
  salesOrders.slice(0, 5).forEach((o) => {
    activities.push({
      id: `so-${o.id}`,
      type: 'sale',
      title: `Sales Order ${o.order_number}`,
      subtitle: `Customer: ${o.customers?.name || 'Walk-in'} • Amount: ${fmt(o.total_amount)}`,
      timestamp: new Date(o.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      amount: o.total_amount,
      statusBadge: {
        label: o.payment_status,
        colorClass:
          o.payment_status === 'Paid'
            ? 'bg-emerald-100 text-emerald-800'
            : 'bg-amber-100 text-amber-800',
      },
      href: '/sales',
    })
  })

  // Add active jobs
  jobOrders.slice(0, 4).forEach((j) => {
    activities.push({
      id: `jo-${j.id}`,
      type: 'job',
      title: `Job Order ${j.job_number}`,
      subtitle: `Area: ${j.production_area || 'Standard'} • Stage: ${j.stage_status.replace('_', ' ')}`,
      timestamp: new Date(j.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      statusBadge: {
        label: j.stage_status.replace('_', ' '),
        colorClass: 'bg-violet-100 text-violet-800',
      },
      href: '/production',
    })
  })

  // Add low stock warnings (only active low-stock items)
  lowStockItems.slice(0, 3).forEach((p) => {
    activities.push({
      id: `inv-${p.id}`,
      type: 'inventory',
      title: `Low Stock: ${p.item_name}`,
      subtitle: `Only ${p.stock_quantity} left (Reorder Level: ${p.reorder_level})`,
      timestamp: 'Action Needed',
      statusBadge: {
        label: 'Low Stock',
        colorClass: 'bg-amber-100 text-amber-800 font-semibold',
      },
      href: '/inventory?status=low_stock',
    })
  })

  // Seed default activities if fresh database
  if (activities.length === 0) {
    activities.push(
      {
        id: 'seed-1',
        type: 'sale',
        title: 'Orders & Quotes Ready',
        subtitle: 'Create a customer quote or ring up walk-in orders anytime',
        timestamp: 'Live',
        statusBadge: { label: 'Ready', colorClass: 'bg-emerald-100 text-emerald-800' },
        href: '/sales',
      },
      {
        id: 'seed-2',
        type: 'job',
        title: 'Print Shop Floor Board',
        subtitle: 'Track Design, Printing, Sewing, and Ready for Pickup tickets',
        timestamp: 'Live',
        statusBadge: { label: 'Active', colorClass: 'bg-violet-100 text-violet-800' },
        href: '/production',
      }
    )
  }

  // Quick navigation items (MultiPrint plain-English flow)
  const quickActions = [
    {
      label: 'Open POS Counter',
      desc: 'Walk-in sales & receipts',
      href: '/pos',
      icon: Receipt,
      color: 'bg-rose-50 text-rose-700 hover:bg-rose-100 border-rose-200',
    },
    {
      label: 'New Order / Quote',
      desc: 'Create quote & convert',
      href: '/sales?new=true',
      icon: ShoppingCart,
      color: 'bg-blue-50 text-blue-700 hover:bg-blue-100 border-blue-200',
    },
    {
      label: 'Start Print Job',
      desc: 'Send order to workshop',
      href: '/production',
      icon: Layers,
      color: 'bg-violet-50 text-violet-700 hover:bg-violet-100 border-violet-200',
    },
    {
      label: 'Cash Paid Out / Drop',
      desc: 'Couriers, sewers & bank',
      href: '/cash-management',
      icon: Wallet,
      color: 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border-emerald-200',
    },
    {
      label: 'Check Products & Stock',
      desc: 'Update branch shelf counts',
      href: '/inventory',
      icon: Package,
      color: 'bg-amber-50 text-amber-700 hover:bg-amber-100 border-amber-200',
    },
    {
      label: 'Find Customer / Points',
      desc: `${customerCount.toLocaleString()} client profiles`,
      href: '/customers',
      icon: Users,
      color: 'bg-cyan-50 text-cyan-700 hover:bg-cyan-100 border-cyan-200',
    },
  ]

  // Module health summary cards
  const moduleHub = [
    { label: 'Customers', count: `${customerCount.toLocaleString()} profiles`, href: '/customers', status: 'Live' },
    { label: 'Orders & Quotes', count: `${salesOrders.length} orders`, href: '/sales', status: 'Live' },
    { label: 'Print Jobs', count: `${jobOrders.length} jobs`, href: '/production', status: 'Live' },
    { label: 'Products & Stock', count: `${products.length.toLocaleString()} items`, href: '/inventory', status: 'Live' },
    { label: 'Suppliers & POs', count: 'Sewers & Restock', href: '/purchasing', status: 'Live' },
    { label: 'Cash & Bank', count: `${cashAccounts.length} accounts`, href: '/cash-management', status: 'Live' },
    { label: 'Profit & Reports', count: cashflowAnalytics.periodLabel, href: '/financials', status: 'Live' },
    { label: 'Business Reports', count: 'Daily · Weekly · Monthly · Yearly', href: '/reports', status: 'Live' },
  ]

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6">
      {/* Access Denied Alert */}
      {accessDenied && (
        <div className="flex items-center gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-amber-900 shadow-sm animate-in fade-in slide-in-from-top-2">
          <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold">Access Restricted</p>
            <p className="text-xs text-amber-700">
              Your current profile does not have permission to view Profit &amp; Reports or System History. Ask an Administrator if you need access.
            </p>
          </div>
        </div>
      )}

      {/* ── Top Executive Header ────────────────────────────────────────────── */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-zinc-900">
            Store Home Overview
          </h1>
          <p className="mt-0.5 text-xs sm:text-sm text-zinc-500">
            Everything for your print shop in one clear view — orders, cash drawer, print jobs, and profit.
          </p>
        </div>

        {/* Refresh & Last Synced */}
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={handleRefresh}
            disabled={refreshing}
            className="flex items-center gap-2 rounded-xl border border-zinc-200 bg-white px-3.5 py-2 text-xs font-semibold text-zinc-700 shadow-sm transition hover:bg-zinc-50 active:scale-95 disabled:opacity-50"
          >
            <RefreshCw className={cn('h-3.5 w-3.5 text-zinc-500', refreshing && 'animate-spin')} />
            {refreshing ? 'Syncing…' : 'Refresh Data'}
          </button>
          <div className="hidden sm:block text-right">
            <p className="text-[10px] text-zinc-400 uppercase tracking-wider font-semibold">Last Synced</p>
            <p className="text-xs font-medium text-zinc-600">
              {lastUpdated.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
            </p>
          </div>
        </div>
      </div>

      {/* ── MultiPrint-Style Guided Daily Workflow Bar ────────────────────── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { step: 'Step 1 · Take Order', title: 'New Quote or POS Sale', sub: 'Price shirts, prints & shipping', href: '/sales?new=true', badge: 'bg-blue-100 text-blue-700', hover: 'hover:border-blue-300' },
          { step: 'Step 2 · Produce', title: 'Print & Sewer Board', sub: `${activeJobs.length} active print job(s)`, href: '/production', badge: 'bg-violet-100 text-violet-700', hover: 'hover:border-violet-300' },
          { step: 'Step 3 · Collect Cash', title: 'Collect Remaining Balance', sub: `${fmt(accountsReceivable)} unpaid orders`, href: '/sales', badge: 'bg-emerald-100 text-emerald-700', hover: 'hover:border-emerald-300' },
          { step: 'Step 4 · Close Day', title: 'Drawer Paid Out & Z-Read', sub: `${fmt(primaryTillBalance)} in active drawer`, href: '/cash-management', badge: 'bg-amber-100 text-amber-800', hover: 'hover:border-amber-300' },
        ].map((card) => (
          <Link
            key={card.title}
            href={card.href}
            className={cn(
              'rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs transition hover:shadow-md active:scale-[0.99] flex flex-col justify-between gap-1.5',
              card.hover
            )}
          >
            <span className={cn('self-start rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider', card.badge)}>
              {card.step}
            </span>
            <div>
              <p className="text-xs sm:text-sm font-extrabold text-slate-900">{card.title}</p>
              <p className="text-[11px] text-slate-500 mt-0.5">{card.sub}</p>
            </div>
          </Link>
        ))}
      </div>

      {/* ── Store Health Summary Card ─────────────────────────── */}
      <div className="rounded-2xl border border-indigo-200 bg-linear-to-r from-indigo-50/90 via-white to-blue-50/90 p-4 sm:p-5 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-indigo-600 text-white shadow-md shadow-indigo-600/20">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-sm font-bold text-zinc-900">Store Health ({cashflowAnalytics.periodLabel})</span>
                <span
                  className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold border ${
                    healthScore >= 75
                      ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                      : healthScore >= 50
                      ? 'bg-amber-100 text-amber-800 border-amber-300'
                      : 'bg-rose-100 text-rose-800 border-rose-300'
                  }`}
                >
                  {healthScore >= 75
                    ? '🟢 Strong Profit'
                    : healthScore >= 50
                    ? '🟡 Steady / Break-Even'
                    : '🔴 Needs Attention'}{' '}
                  · {healthScore}/100
                </span>
              </div>
              <p className="text-xs text-zinc-600 mt-0.5">
                {netProfit >= 0
                  ? `Store Profit: +${fmt(netProfit)} (${profitMargin}% margin) · Money In: ${fmt(periodRev)} · Store Costs: ${fmt(periodExp)}`
                  : `Store Deficit: ${fmt(netProfit)} · Store Costs (${fmt(periodExp)}) exceeded Money In (${fmt(periodRev)})`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 self-start sm:self-auto">
            <Link
              href="/financials"
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-white px-3.5 py-2 text-xs font-bold text-indigo-700 shadow-2xs hover:bg-indigo-50 transition active:scale-95"
            >
              <BarChart3 className="h-3.5 w-3.5 text-indigo-600" />
              <span>Profit &amp; Reports →</span>
            </Link>
            <Link
              href="/help"
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs font-semibold text-zinc-700 shadow-2xs hover:bg-zinc-50 transition active:scale-95"
            >
              <HelpCircle className="h-3.5 w-3.5 text-zinc-500" />
              <span>Help Guide</span>
            </Link>
          </div>
        </div>
      </div>

      {/* ── Core Executive Command Deck (Sales, Cashier Till, Total Liquid Treasury) ── */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* 1. Total Gross Revenue & Today's Sales */}
        <Link href="/sales" className="block transition-transform active:scale-[0.99]">
          <StatCard
            title="Total Gross Revenue"
            value={fmt(totalRevenue)}
            subtitle={
              todaySalesOrders.length > 0
                ? `Today: +${fmt(todayRevenue)} (${todaySalesOrders.length} order${todaySalesOrders.length === 1 ? '' : 's'})`
                : salesOrders.length > 0
                ? `Today: ₱0.00 • ${salesOrders.length} all-time orders`
                : 'No sales recorded yet'
            }
            icon={TrendingUp}
            colorClass="bg-blue-50 text-blue-600 border border-blue-200/80 ring-2 ring-blue-500/10"
            trend={{
              value: todaySalesOrders.length > 0 ? `+${fmt(todayRevenue)} today` : 'Live sales tracker',
              positive: todayRevenue > 0 || totalRevenue > 0,
            }}
          />
        </Link>

        {/* 2. POS Cashier Available Cash (Mainly Dagupan Cashier Till) */}
        <Link href="/cash-management" className="block transition-transform active:scale-[0.99]">
          <StatCard
            title={activeBranchId === 'manila_branch' ? 'POS Cashier (Manila)' : 'POS Cashier (Dagupan)'}
            value={fmt(primaryTillBalance)}
            subtitle={
              activeBranchId === 'all'
                ? `Dagupan Main Till • Manila: ${fmt(secondaryTillBalance)}`
                : `${primaryTill?.account_name || 'POS Cash Drawer 01'} · Level 1 Active Till`
            }
            icon={Banknote}
            colorClass="bg-emerald-50 text-emerald-600 border border-emerald-200/80 ring-2 ring-emerald-500/10"
            trend={{
              value: 'Live cash in drawer',
              positive: primaryTillBalance > 0,
              neutral: primaryTillBalance === 0,
            }}
          />
        </Link>

        {/* 3. Total Liquid Treasury across all Safes, Vaults & Banks */}
        <Link href="/cash-management" className="block transition-transform active:scale-[0.99]">
          <StatCard
            title="Total Liquid Treasury"
            value={fmt(totalLiquidCash)}
            subtitle={
              activeBranchId === 'all'
                ? 'Across 13 Store Safes, Vaults & Bank Accounts'
                : `${branchCashAccounts.length} Active Safes, Vaults & Reserves`
            }
            icon={Landmark}
            colorClass="bg-indigo-50 text-indigo-600 border border-indigo-200/80 ring-2 ring-indigo-500/10"
            trend={{
              value: 'Vaults, safes & banks',
              positive: totalLiquidCash > 0,
              neutral: totalLiquidCash === 0,
            }}
          />
        </Link>
      </div>

      {/* ── Live Attention Queues (Connected Cross-Module Action Deck) ──── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Queue 1: Unpaid Customer Balances -> /sales & /financials */}
        <div className="rounded-2xl border border-amber-200/90 bg-white p-4 shadow-2xs flex flex-col">
          <div className="flex items-center justify-between border-b border-amber-100 pb-2.5 mb-3">
            <div>
              <h3 className="text-xs font-black uppercase tracking-wider text-amber-800">
                Open Client Balances ({pendingSales.length})
              </h3>
              <p className="text-[11px] text-slate-500">Total collectible AR: {fmt(accountsReceivable)}</p>
            </div>
            <Link
              href="/sales?status=Pending"
              className="text-[11px] font-bold text-amber-700 hover:underline shrink-0"
            >
              Collect All →
            </Link>
          </div>
          <div className="space-y-2 flex-1">
            {pendingSales.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-400">Zero open unpaid balances!</p>
            ) : (
              pendingSales.slice(0, 4).map((ord) => {
                const due =
                  ord.balance_due !== undefined && ord.balance_due !== null && Number(ord.balance_due) > 0
                    ? Number(ord.balance_due)
                    : Math.max(0, Number(ord.total_amount) - Number(ord.amount_paid || 0))
                return (
                  <Link
                    key={ord.id}
                    href={`/sales?search=${encodeURIComponent(ord.order_number)}`}
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2 hover:border-amber-300 hover:bg-amber-50/40 transition"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 truncate">
                        {ord.customers?.name || ord.recipient_name || 'Walk-in Client'}
                      </p>
                      <p className="text-[10px] font-mono text-slate-500">{ord.order_number}</p>
                    </div>
                    <span className="shrink-0 text-xs font-black text-rose-700 tabular-nums">
                      {fmt(due)}
                    </span>
                  </Link>
                )
              })
            )}
          </div>
        </div>

        {/* Queue 2: Low Stock Items -> /inventory & /purchasing */}
        <div className="rounded-2xl border border-orange-200/90 bg-white p-4 shadow-2xs flex flex-col">
          <div className="flex items-center justify-between border-b border-orange-100 pb-2.5 mb-3">
            <div>
              <h3 className="text-xs font-black uppercase tracking-wider text-orange-800">
                Low Stock Alerts ({lowStockItems.length})
              </h3>
              <p className="text-[11px] text-slate-500">SKUs at or below branch reorder point</p>
            </div>
            <Link
              href="/inventory?status=low_stock"
              className="text-[11px] font-bold text-orange-700 hover:underline shrink-0"
            >
              View Stock →
            </Link>
          </div>
          <div className="space-y-2 flex-1">
            {lowStockItems.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-400">All catalog items are well-stocked!</p>
            ) : (
              lowStockItems.slice(0, 4).map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900 truncate">{item.item_name}</p>
                    <p className="text-[10px] font-mono text-slate-500">
                      {item.sku} · <strong className="text-amber-700">{item.stock_quantity} left</strong>
                    </p>
                  </div>
                  <Link
                    href={`/purchasing?restockSku=${encodeURIComponent(item.sku)}`}
                    className="shrink-0 rounded-lg bg-orange-100 px-2 py-1 text-[10px] font-bold text-orange-800 hover:bg-orange-200 transition"
                  >
                    Restock PO →
                  </Link>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Queue 3: Active Print Floor Jobs + Deep Links -> /production & /reports */}
        <div className="rounded-2xl border border-violet-200/90 bg-white p-4 shadow-2xs flex flex-col">
          <div className="flex items-center justify-between border-b border-violet-100 pb-2.5 mb-3">
            <div>
              <h3 className="text-xs font-black uppercase tracking-wider text-violet-800">
                Active Print Floor ({activeJobs.length})
              </h3>
              <p className="text-[11px] text-slate-500">Live production, pressing &amp; sewing tickets</p>
            </div>
            <Link
              href="/production"
              className="text-[11px] font-bold text-violet-700 hover:underline shrink-0"
            >
              Print Board →
            </Link>
          </div>
          <div className="space-y-2 flex-1">
            {activeJobs.length === 0 ? (
              <div className="py-4 text-center space-y-2">
                <p className="text-xs text-slate-500">No print jobs queued on the shop floor right now.</p>
                <div className="flex items-center justify-center gap-2">
                  <Link
                    href="/production?new=true"
                    className="inline-flex items-center gap-1 rounded-lg bg-violet-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-violet-700 transition"
                  >
                    + New Print Ticket
                  </Link>
                  <Link
                    href="/reports"
                    className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-[11px] font-bold text-indigo-700 hover:bg-indigo-100 transition"
                  >
                    AI Reports →
                  </Link>
                </div>
              </div>
            ) : (
              activeJobs.slice(0, 4).map((job) => (
                <Link
                  key={job.id}
                  href={`/production?search=${encodeURIComponent(job.job_number)}`}
                  className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2 hover:border-violet-300 transition"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900 truncate font-mono">{job.job_number}</p>
                    <p className="text-[10px] text-slate-500 truncate">{job.production_area || 'Print Shop'}</p>
                  </div>
                  <span className="shrink-0 rounded-full bg-violet-100 px-2 py-0.5 text-[10px] font-bold text-violet-800">
                    {job.stage_status.replace(/_/g, ' ')}
                  </span>
                </Link>
              ))
            )}
          </div>
        </div>
      </div>

      {/* ── Main Activity & Quick Actions Grid ──────────────────────────────── */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Left 2 Cols: Unified Recent Activity Log */}
        <div className="rounded-2xl border border-zinc-200 bg-white shadow-sm lg:col-span-2 overflow-hidden flex flex-col">
          <div className="flex items-center justify-between border-b border-zinc-100 px-6 py-4">
            <div className="flex items-center gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
                <FileText className="h-4 w-4" />
              </div>
              <h2 className="text-sm font-bold text-zinc-800">Unified Activity Feed</h2>
            </div>
            <Link
              href="/sales"
              className="flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-700"
            >
              View Sales History <ChevronRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="divide-y divide-zinc-100 flex-1 overflow-y-auto">
            {activities.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center py-12 px-6 text-center">
                <CheckCircle2 className="h-8 w-8 text-emerald-500 mb-2" />
                <p className="text-xs font-bold text-zinc-700">All Operations Clear</p>
                <p className="text-[11px] text-zinc-400 mt-0.5">
                  No active stock alerts or pending exceptions. System is synchronized.
                </p>
              </div>
            ) : (
              activities.map((act) => (
                <Link
                  key={act.id}
                  href={act.href}
                  className="flex items-center justify-between px-6 py-3.5 transition-colors hover:bg-zinc-50/80 group"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div
                      className={cn(
                        'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-xs font-bold',
                        act.type === 'sale' && 'bg-blue-100 text-blue-700',
                        act.type === 'job' && 'bg-violet-100 text-violet-700',
                        act.type === 'inventory' && 'bg-amber-100 text-amber-700',
                        act.type === 'customer' && 'bg-cyan-100 text-cyan-700'
                      )}
                    >
                      {act.type === 'sale' && <ShoppingCart className="h-4 w-4" />}
                      {act.type === 'job' && <Layers className="h-4 w-4" />}
                      {act.type === 'inventory' && <Package className="h-4 w-4" />}
                      {act.type === 'customer' && <Users className="h-4 w-4" />}
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-zinc-900 group-hover:text-blue-600 transition-colors">
                        {act.title}
                      </p>
                      <p className="truncate text-[11px] text-zinc-500">{act.subtitle}</p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0 ml-3">
                    <span
                      className={cn(
                        'rounded-full px-2 py-0.5 text-[10px] font-semibold tracking-wide',
                        act.statusBadge.colorClass
                      )}
                    >
                      {act.statusBadge.label}
                    </span>
                    <span className="text-[11px] text-zinc-400 font-medium hidden sm:inline">
                      {act.timestamp}
                    </span>
                  </div>
                </Link>
              ))
            )}
          </div>

          <div className="mt-auto border-t border-zinc-100 bg-zinc-50 px-6 py-3 text-center">
            <p className="text-[11px] text-zinc-500">
              Live feed across Orders, Print Jobs, Stock &amp; Cash Drawer
            </p>
          </div>
        </div>

        {/* Right 1 Col: Quick Actions & Production Progress */}
        <div className="space-y-6">
          {/* Quick Actions Panel */}
          <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-bold text-zinc-800">Quick Actions</h2>
              <span className="text-[10px] uppercase tracking-wider font-semibold text-zinc-400">
                Dispatch
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2">
              {quickActions.map((qa) => {
                const Icon = qa.icon
                return (
                  <Link
                    key={qa.label}
                    href={qa.href}
                    onClick={() => {
                      if (qa.href === '/pos') {
                        requestAppFullscreen()
                      }
                    }}
                    className={cn(
                      'flex items-center justify-between rounded-xl border p-2.5 transition-all duration-150',
                      qa.color
                    )}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/80 shadow-xs">
                        <Icon className="h-3.5 w-3.5" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold leading-tight truncate">{qa.label}</p>
                        <p className="text-[10px] opacity-75 truncate">{qa.desc}</p>
                      </div>
                    </div>
                    <ArrowRight className="h-3.5 w-3.5 shrink-0 opacity-60" />
                  </Link>
                )
              })}
            </div>
          </div>

          {/* Workflow Pipeline */}
          <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">
              Production Workflow Pipeline
            </h3>
            <div className="space-y-2.5">
              {[
                {
                  stage: 'Pre-Press / Design',
                  count: `${jobOrders.filter((j) => ['Pre_Press', 'Queued', 'Pending'].includes(j.stage_status)).length} Orders`,
                  pct: `${Math.round((jobOrders.filter((j) => ['Pre_Press', 'Queued', 'Pending'].includes(j.stage_status)).length / Math.max(jobOrders.length, 1)) * 100)}%`,
                  color: 'bg-blue-500',
                },
                {
                  stage: 'Printing / Fabrication',
                  count: `${jobOrders.filter((j) => ['Printing', 'In_Production'].includes(j.stage_status)).length} Orders`,
                  pct: `${Math.round((jobOrders.filter((j) => ['Printing', 'In_Production'].includes(j.stage_status)).length / Math.max(jobOrders.length, 1)) * 100)}%`,
                  color: 'bg-violet-500',
                },
                {
                  stage: 'Finishing & Assembly',
                  count: `${jobOrders.filter((j) => j.stage_status === 'Finishing').length} Orders`,
                  pct: `${Math.round((jobOrders.filter((j) => j.stage_status === 'Finishing').length / Math.max(jobOrders.length, 1)) * 100)}%`,
                  color: 'bg-amber-500',
                },
                {
                  stage: 'Quality Check & Completed',
                  count: `${jobOrders.filter((j) => ['Quality_Check', 'Done', 'Completed', 'Delivered'].includes(j.stage_status)).length} Orders`,
                  pct: `${Math.round((jobOrders.filter((j) => ['Quality_Check', 'Done', 'Completed', 'Delivered'].includes(j.stage_status)).length / Math.max(jobOrders.length, 1)) * 100)}%`,
                  color: 'bg-emerald-500',
                },
              ].map((pipe) => (
                <div key={pipe.stage}>
                  <div className="flex justify-between text-xs font-semibold text-slate-700 mb-1">
                    <span>{pipe.stage}</span>
                    <span className="text-slate-500 text-[11px] font-mono">{pipe.count}</span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className={cn('h-full rounded-full transition-all duration-500', pipe.color)}
                      style={{ width: pipe.pct }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* ── All ERP Modules Hub ────────────────────────────────────────────── */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between mb-4">
          <div>
            <h2 className="text-sm font-bold text-slate-800">All Shop Sections</h2>
            <p className="text-xs text-slate-500">
              Jump straight to any workspace in 1 click.
            </p>
          </div>
          <span className="mt-2 sm:mt-0 inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 border border-emerald-200">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> All Subsystems Active
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 xl:grid-cols-8">
          {moduleHub.map((mod) => (
            <Link
              key={mod.label}
              href={mod.href}
              className="group flex flex-col items-center rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 text-center transition hover:border-indigo-300 hover:bg-indigo-50/40 hover:shadow-2xs active:scale-[0.98]"
            >
              <span className="text-xs font-bold text-slate-800 group-hover:text-indigo-700 transition-colors truncate w-full">
                {mod.label}
              </span>
              <span className="mt-1 text-[11px] font-medium text-slate-500 truncate w-full">{mod.count}</span>
              <span className="mt-2 inline-flex items-center rounded-full bg-emerald-100/80 px-2 py-0.5 text-[9px] font-bold text-emerald-800 uppercase tracking-wider">
                {mod.status}
              </span>
            </Link>
          ))}
        </div>
      </div>
    </div>
  )
}
