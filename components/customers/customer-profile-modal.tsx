'use client'

import { useState, useEffect, useMemo } from 'react'
import Link from 'next/link'
import {
  ResponsiveContainer,
  ComposedChart,
  BarChart,
  Bar,
  Line,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts'
import {
  X,
  Phone,
  Mail,
  MapPin,
  Sparkles,
  Calendar,
  TrendingUp,
  ShoppingBag,
  Clock,
  CreditCard,
  Award,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Building2,
  ArrowRight,
  Receipt,
} from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { Customer } from '@/types/customer'
import { SalesOrder } from '@/types/sales'
import { CashTransaction } from '@/types/cash'
import { getLoyaltyBadge } from '@/components/pos/pos-customer-selector'
import { requestAppFullscreen } from '@/components/ui/auto-fullscreen'
import TablePagination from '@/components/ui/table-pagination'
import { cn } from '@/lib/utils'

interface CustomerProfileModalProps {
  customer: Customer | null
  isOpen: boolean
  onClose: () => void
}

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

function shortPeso(v: number): string {
  if (v >= 1_000_000) return `₱${(v / 1_000_000).toFixed(1)}M`
  if (v >= 1_000) return `₱${(v / 1_000).toFixed(1)}k`
  return `₱${v}`
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const WEEKDAY_MON_FIRST = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

export default function CustomerProfileModal({
  customer,
  isOpen,
  onClose,
}: CustomerProfileModalProps) {
  const [orders, setOrders] = useState<SalesOrder[]>([])
  const [cashTxs, setCashTxs] = useState<CashTransaction[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const [orderPage, setOrderPage] = useState(1)
  const [activeTab, setActiveTab] = useState<'overview' | 'orders'>('overview')

  useEffect(() => {
    if (!isOpen || !customer) return
    setOrderPage(1)
    setActiveTab('overview')

    let active = true
    async function loadCustomerOrders() {
      if (!customer) return
      setIsLoading(true)
      try {
        const supabase = createClient()
        let { data: ordData } = await supabase
          .from('sales_orders')
          .select('*, items:sales_order_items(*)')
          .eq('customer_id', customer.id)
          .order('created_at', { ascending: false })
          .limit(500)

        // Fallback match by phone if no customer_id matches yet
        if ((!ordData || ordData.length === 0) && customer.contact_number && customer.contact_number.length >= 7) {
          const fallback = await supabase
            .from('sales_orders')
            .select('*, items:sales_order_items(*)')
            .eq('recipient_phone', customer.contact_number)
            .order('created_at', { ascending: false })
            .limit(200)
          ordData = fallback.data
        }

        const loadedOrders = (ordData as SalesOrder[]) || []
        let loadedTxs: CashTransaction[] = []
        const ordIds = loadedOrders.map((o) => o.id).filter(Boolean)
        if (ordIds.length > 0) {
          const { data: txData } = await supabase
            .from('cash_transactions')
            .select('id, sales_order_id, amount, payment_method, flow_type, created_at')
            .in('sales_order_id', ordIds.slice(0, 200))
          loadedTxs = (txData as CashTransaction[]) || []
        }

        if (active) {
          setOrders(loadedOrders)
          setCashTxs(loadedTxs)
        }
      } catch (err) {
        console.error('Failed loading customer history:', err)
      } finally {
        if (active) setIsLoading(false)
      }
    }

    loadCustomerOrders()
    return () => {
      active = false
    }
  }, [isOpen, customer])

  // Compute deep Per-Customer Analytics & AI Report
  const profileStats = useMemo(() => {
    const validOrders = orders.filter((o) => o.order_status !== 'Cancelled' && o.order_type !== 'quotation')
    const sortedAsc = [...validOrders].sort((a, b) => a.created_at.localeCompare(b.created_at))

    const totalOrders = validOrders.length
    const totalSpent = validOrders.reduce((s, o) => s + (Number(o.total_amount) || 0), 0)
    const totalPaid = validOrders.reduce((s, o) => s + (Number(o.amount_paid ?? o.total_amount) || 0), 0)
    const openBalance = validOrders.reduce((s, o) => {
      const due =
        o.balance_due !== undefined && o.balance_due !== null
          ? Number(o.balance_due)
          : Math.max(0, (Number(o.total_amount) || 0) - (Number(o.amount_paid) || 0))
      return s + due
    }, 0)
    const avgOrder = totalOrders > 0 ? totalSpent / totalOrders : 0

    // Frequency calculations
    let avgGapDays: number | null = null
    let daysSinceLast: number | null = null
    let nextExpectedStr: string | null = null
    if (sortedAsc.length > 0) {
      const lastDate = new Date(sortedAsc[sortedAsc.length - 1].created_at)
      daysSinceLast = Math.max(0, Math.floor((Date.now() - lastDate.getTime()) / 86400000))
      if (sortedAsc.length >= 2) {
        const firstDate = new Date(sortedAsc[0].created_at)
        const spanDays = Math.max(1, (lastDate.getTime() - firstDate.getTime()) / 86400000)
        avgGapDays = Number((spanDays / (sortedAsc.length - 1)).toFixed(1))
        const nextEst = new Date(lastDate.getTime() + avgGapDays * 86400000)
        nextExpectedStr = nextEst.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
      }
    }

    // Payment method mix from cash_transactions tied to orders
    const txByOrder = new Map<string, CashTransaction[]>()
    const payMap: Record<string, { name: string; amount: number; count: number; fill: string }> = {
      cash: { name: 'Cash', amount: 0, count: 0, fill: '#10B981' },
      ewallet: { name: 'GCash', amount: 0, count: 0, fill: '#2563EB' },
      bank_transfer: { name: 'BDO / Bank', amount: 0, count: 0, fill: '#4F46E5' },
      check: { name: 'Cheque', amount: 0, count: 0, fill: '#F59E0B' },
    }
    for (const tx of cashTxs) {
      if (tx.flow_type !== 'inflow') continue
      if (tx.sales_order_id) {
        const list = txByOrder.get(tx.sales_order_id) || []
        list.push(tx)
        txByOrder.set(tx.sales_order_id, list)
      }
      const ch = payMap[tx.payment_method] || payMap.cash
      ch.amount += Number(tx.amount) || 0
      ch.count += 1
    }
    const paymentChannels = Object.values(payMap).filter((p) => p.amount > 0).sort((a, b) => b.amount - a.amount)

    // Order Timeline Chart Data
    let cumSpend = 0
    const orderTimeline = sortedAsc.map((o) => {
      const amt = Number(o.total_amount) || 0
      cumSpend += amt
      const dt = new Date(o.created_at)
      return {
        dateLabel: dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
        amount: amt,
        cumulative: Number(cumSpend.toFixed(2)),
        itemsCount: o.items?.length || 1,
      }
    })

    // Top Items + Weekday Frequency
    const itemMap = new Map<string, { qty: number; revenue: number; count: number }>()
    const dowMap = new Map<string, { day: string; orders: number; spend: number }>(
      WEEKDAY_MON_FIRST.map((d) => [d, { day: d, orders: 0, spend: 0 }])
    )
    for (const o of sortedAsc) {
      const dt = new Date(o.created_at)
      const dow = WEEKDAYS[dt.getDay()]
      const dEntry = dowMap.get(dow)
      if (dEntry) {
        dEntry.orders += 1
        dEntry.spend += Number(o.total_amount) || 0
      }

      if (o.items && o.items.length > 0) {
        for (const li of o.items) {
          const nm = li.item_name || 'Print Item'
          const prev = itemMap.get(nm) || { qty: 0, revenue: 0, count: 0 }
          prev.qty += Number(li.quantity) || 1
          prev.revenue += Number(li.subtotal) || 0
          prev.count += 1
          itemMap.set(nm, prev)
        }
      }
    }

    const topItems = [...itemMap.entries()]
      .sort((a, b) => b[1].revenue - a[1].revenue)
      .slice(0, 7)
      .map(([name, info]) => ({
        name: name.length > 22 ? `${name.slice(0, 22)}…` : name,
        fullName: name,
        revenue: Number(info.revenue.toFixed(2)),
        qty: info.qty,
        orders: info.count,
      }))

    const weekdayPattern = WEEKDAY_MON_FIRST.map((d) => dowMap.get(d)!)
    const favDay = [...weekdayPattern].sort((a, b) => b.orders - a.orders)[0]

    // AI Customer Intelligence Rating (0 - 100)
    const points = Number(customer?.loyalty_points) || 0
    let aiScore = 40
    if (totalOrders >= 10) aiScore += 25
    else if (totalOrders >= 4) aiScore += 18
    else if (totalOrders >= 1) aiScore += 10
    if (totalSpent >= 50000) aiScore += 18
    else if (totalSpent >= 10000) aiScore += 12
    else if (totalSpent > 0) aiScore += 6
    if (points >= 1000) aiScore += 12
    else if (points > 0) aiScore += 6
    if (openBalance > 0) aiScore -= 10
    else aiScore += 5
    aiScore = Math.max(20, Math.min(99, aiScore))

    const customerTierLabel =
      totalOrders >= 8 || totalSpent >= 40000
        ? 'VIP Super Regular'
        : totalOrders >= 3
        ? 'Steady Repeat Buyer'
        : totalOrders >= 1
        ? 'Active Buyer'
        : points > 0
        ? 'Rewards Member (Historical)'
        : 'New / Occasional Lead'

    const topPrefItem = topItems[0]?.fullName
    const prefPay = paymentChannels[0]?.name || 'Cash'

    let aiNarrative = ''
    if (totalOrders === 0) {
      aiNarrative = `${customer?.name} is registered in ${
        (customer?.branch_id || '').includes('manila') ? 'Manila Hub' : 'Dagupan Main'
      } with ${points.toLocaleString()} loyalty points, and has no linked November POS orders in this view yet. Attach this profile at POS Counter on their next visit to track ordering frequency and favorite print specs automatically.`
    } else {
      const freqPhrase =
        avgGapDays !== null
          ? `Orders roughly every ${avgGapDays} days`
          : `Placed 1 recorded order recently`
      const dayPhrase = favDay && favDay.orders > 0 ? `, most often on ${favDay.day}` : ''
      const itemPhrase = topPrefItem ? ` Top purchased product: ${topPrefItem}.` : ''
      aiNarrative = `${customer?.name} has ${totalOrders} verified order${totalOrders > 1 ? 's' : ''} totaling ${PHP_DEC(totalSpent)} (average ${PHP_DEC(avgOrder)} per receipt) using primarily ${prefPay}. ${freqPhrase}${dayPhrase}.${itemPhrase}`
    }

    const alerts: string[] = []
    if (openBalance > 0) {
      alerts.push(`Has ${PHP_DEC(openBalance)} unpaid order balance — follow up at pickup or call.`)
    }
    if (avgGapDays !== null && daysSinceLast !== null && daysSinceLast > avgGapDays * 2) {
      alerts.push(`Usually orders every ${avgGapDays} days, last visited ${daysSinceLast} days ago — good candidate for a quick promo check-in.`)
    }

    return {
      validOrders,
      txByOrder,
      totalOrders,
      totalSpent,
      totalPaid,
      openBalance,
      avgOrder,
      avgGapDays,
      daysSinceLast,
      nextExpectedStr,
      paymentChannels,
      orderTimeline,
      topItems,
      weekdayPattern,
      favDay,
      aiScore,
      customerTierLabel,
      aiNarrative,
      alerts,
    }
  }, [orders, cashTxs, customer])

  if (!isOpen || !customer) return null

  const badgeInfo = getLoyaltyBadge(customer.loyalty_tier, customer.customer_type)
  const isManila = (customer.branch_id || '').includes('manila')
  const pagedOrders = profileStats.validOrders.slice((orderPage - 1) * PAGE_SIZE, orderPage * PAGE_SIZE)

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-950/60 backdrop-blur-xs animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-5xl max-h-[92vh] rounded-3xl bg-white shadow-2xl border border-slate-200 overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* ── Hero Header (Crisp Light Theme) ───────────────────────────── */}
        <div className="bg-gradient-to-r from-indigo-50 via-white to-sky-50 border-b border-indigo-100 px-6 py-5 text-slate-900 shrink-0">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-start gap-4 min-w-0">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-indigo-600 border border-indigo-700 text-xl font-black text-white shadow-xs">
                {customer.name?.charAt(0).toUpperCase() || 'C'}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-lg sm:text-xl font-black tracking-tight text-slate-900 truncate">
                    {customer.name}
                  </h2>
                  <span className={cn('inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold border', badgeInfo.badgeClass)}>
                    {badgeInfo.label}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
                    <Building2 className="h-3 w-3" />
                    {isManila ? 'Manila Hub' : 'Dagupan Main'}
                  </span>
                </div>

                <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                  {customer.contact_number && (
                    <span className="flex items-center gap-1 font-mono">
                      <Phone className="h-3 w-3 text-emerald-600" /> {customer.contact_number}
                    </span>
                  )}
                  {customer.email && (
                    <span className="flex items-center gap-1 truncate max-w-xs">
                      <Mail className="h-3 w-3 text-sky-600" /> {customer.email}
                    </span>
                  )}
                  {customer.address && (
                    <span className="flex items-center gap-1 truncate max-w-xs">
                      <MapPin className="h-3 w-3 text-amber-600" /> {customer.address}
                    </span>
                  )}
                  <span className="flex items-center gap-1 text-amber-600 font-bold">
                    <Sparkles className="h-3 w-3" />
                    {(Number(customer.loyalty_points) || 0).toLocaleString()} pts
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <Link
                href="/sales?new=true"
                className="hidden md:inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-white px-3 py-2 text-xs font-bold text-indigo-700 hover:bg-indigo-50 transition"
              >
                <span>Draft Order</span>
              </Link>
              <Link
                href="/pos"
                onClick={() => requestAppFullscreen()}
                className="hidden sm:inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700 shadow-xs transition"
              >
                <Receipt className="h-3.5 w-3.5" />
                <span>Ring POS Order</span>
                <ArrowRight className="h-3 w-3" />
              </Link>
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>

          {/* Sub-Tabs */}
          <div className="mt-4 flex items-center gap-2 border-t border-indigo-100 pt-3">
            <button
              type="button"
              onClick={() => setActiveTab('overview')}
              className={cn(
                'rounded-xl px-3.5 py-1.5 text-xs font-bold transition',
                activeTab === 'overview'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
              )}
            >
              AI Customer Report &amp; Frequency Graphs
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('orders')}
              className={cn(
                'rounded-xl px-3.5 py-1.5 text-xs font-bold transition',
                activeTab === 'orders'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
              )}
            >
              Past Orders &amp; Items ({profileStats.totalOrders})
            </button>
          </div>
        </div>

        {/* ── Scrollable Body ─────────────────────────────────────────── */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5 bg-slate-50/60">
          {isLoading ? (
            <div className="py-16 flex flex-col items-center justify-center text-slate-500 gap-2">
              <Loader2 className="h-7 w-7 animate-spin text-indigo-600" />
              <p className="text-xs font-semibold">Analyzing past orders, items &amp; buying frequency...</p>
            </div>
          ) : activeTab === 'overview' ? (
            <>
              {/* 4 KPI Summary Cards */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Total Lifetime Spend</p>
                  <p className="mt-1 text-xl font-black text-indigo-700 tabular-nums">{PHP_DEC(profileStats.totalSpent)}</p>
                  <p className="mt-1 text-[11px] text-slate-500">Avg order: {PHP_DEC(profileStats.avgOrder)}</p>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Order Frequency</p>
                  <p className="mt-1 text-xl font-black text-emerald-700">
                    {profileStats.avgGapDays !== null ? `Every ${profileStats.avgGapDays}d` : `${profileStats.totalOrders} orders`}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    {profileStats.nextExpectedStr
                      ? `Est. next: ${profileStats.nextExpectedStr}`
                      : profileStats.totalOrders === 1
                      ? '1 visit logged'
                      : 'No orders yet'}
                  </p>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Orders &amp; Loyalty</p>
                  <p className="mt-1 text-xl font-black text-slate-900">
                    {profileStats.totalOrders} orders
                  </p>
                  <p className="mt-1 text-[11px] text-amber-700 font-semibold">
                    {(Number(customer.loyalty_points) || 0).toLocaleString()} rewards pts
                  </p>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Favorite Day &amp; Balance</p>
                  <p className="mt-1 text-xl font-black text-slate-900">
                    {profileStats.favDay && profileStats.favDay.orders > 0 ? profileStats.favDay.day : '—'}
                  </p>
                  <p className={cn('mt-1 text-[11px] font-bold', profileStats.openBalance > 0 ? 'text-rose-700' : 'text-emerald-700')}>
                    {profileStats.openBalance > 0 ? `Unpaid: ${PHP_DEC(profileStats.openBalance)}` : 'All paid (₱0 due)'}
                  </p>
                </div>
              </div>

              {/* AI Customer Report Card */}
              <div className="rounded-2xl border border-indigo-200 bg-gradient-to-r from-indigo-50/90 via-white to-emerald-50/60 p-4 sm:p-5 shadow-2xs space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-xs">
                      <Sparkles className="h-4 w-4" />
                    </div>
                    <div>
                      <h3 className="text-sm font-black text-slate-900">
                        AI Customer Report · {profileStats.customerTierLabel}
                      </h3>
                      <p className="text-[11px] text-slate-500">Ordering habits, frequency &amp; personalized insights</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="rounded-xl bg-indigo-600 px-3 py-1 text-xs font-black text-white">
                      Engagement Score: {profileStats.aiScore}/100
                    </span>
                  </div>
                </div>

                <p className="text-xs sm:text-sm text-slate-700 leading-relaxed bg-white/80 rounded-xl border border-indigo-100 p-3.5">
                  {profileStats.aiNarrative}
                </p>

                {profileStats.alerts.length > 0 ? (
                  <div className="space-y-1.5">
                    {profileStats.alerts.map((al, i) => (
                      <div key={i} className="flex items-center gap-2 text-xs font-semibold text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                        <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                        <span>{al}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="flex items-center gap-2 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                    <span>Healthy buying pattern with clean payment track record.</span>
                  </div>
                )}
              </div>

              {/* Charts Row */}
              {profileStats.totalOrders === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-xs text-slate-500">
                  <ShoppingBag className="h-8 w-8 text-slate-300 mx-auto mb-2" />
                  <p className="font-bold text-slate-700">No linked orders found yet for {customer.name}</p>
                  <p className="mt-1">Charts will populate automatically as soon as orders are created or linked to this profile.</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                  {/* Chart 1: Order Spend Timeline (7 cols) */}
                  <div className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
                    <div className="flex items-center gap-2 mb-3">
                      <TrendingUp className="h-4 w-4 text-indigo-600" />
                      <h4 className="text-xs font-black uppercase tracking-wider text-slate-800">
                        Order History &amp; Cumulative Spend
                      </h4>
                    </div>
                    <div className="h-56">
                      <ResponsiveContainer width="100%" height="100%">
                        <ComposedChart data={profileStats.orderTimeline} margin={{ top: 5, right: 8, left: 0, bottom: 5 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                          <XAxis dataKey="dateLabel" tick={{ fontSize: 10, fill: '#64748B' }} />
                          <YAxis tickFormatter={shortPeso} tick={{ fontSize: 10, fill: '#64748B' }} width={52} />
                          <Tooltip
                            formatter={(val) => PHP_DEC(Number(val) || 0)}
                            contentStyle={{ borderRadius: '12px', fontSize: '11px' }}
                          />
                          <Bar dataKey="amount" name="Order Amount" fill="#4F46E5" radius={[5, 5, 0, 0]} barSize={20} />
                          <Line type="monotone" dataKey="cumulative" name="Total Lifetime Spend" stroke="#10B981" strokeWidth={2.5} dot={{ r: 3 }} />
                        </ComposedChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  {/* Chart 2: Preferred Weekday & Payment Mix (5 cols) */}
                  <div className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs space-y-4">
                    <div>
                      <div className="flex items-center gap-2 mb-2">
                        <Clock className="h-4 w-4 text-amber-600" />
                        <h4 className="text-xs font-black uppercase tracking-wider text-slate-800">
                          Orders by Day of Week
                        </h4>
                      </div>
                      <div className="h-32">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={profileStats.weekdayPattern}>
                            <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                            <XAxis dataKey="day" tick={{ fontSize: 10, fill: '#64748B' }} />
                            <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: '#64748B' }} width={24} />
                            <Tooltip contentStyle={{ borderRadius: '12px', fontSize: '11px' }} />
                            <Bar dataKey="orders" name="Orders" fill="#F59E0B" radius={[4, 4, 0, 0]} />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    </div>

                    {profileStats.paymentChannels.length > 0 && (
                      <div className="border-t border-slate-100 pt-3">
                        <div className="flex items-center gap-2 mb-2">
                          <CreditCard className="h-3.5 w-3.5 text-blue-600" />
                          <h4 className="text-[11px] font-black uppercase tracking-wider text-slate-700">
                            Payment Channels Used
                          </h4>
                        </div>
                        <div className="flex items-center gap-4">
                          <div className="h-20 w-20 shrink-0">
                            <ResponsiveContainer width="100%" height="100%">
                              <PieChart>
                                <Pie data={profileStats.paymentChannels} dataKey="amount" nameKey="name" innerRadius={20} outerRadius={35}>
                                  {profileStats.paymentChannels.map((c, idx) => (
                                    <Cell key={idx} fill={c.fill} />
                                  ))}
                                </Pie>
                              </PieChart>
                            </ResponsiveContainer>
                          </div>
                          <div className="flex-1 space-y-1">
                            {profileStats.paymentChannels.map((p) => (
                              <div key={p.name} className="flex items-center justify-between text-xs">
                                <span className="flex items-center gap-1.5 font-semibold text-slate-700">
                                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: p.fill }} />
                                  {p.name} ({p.count})
                                </span>
                                <span className="font-bold text-slate-900 tabular-nums">{PHP(p.amount)}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Chart 3: Most Bought Products / Print Services (12 cols) */}
                  {profileStats.topItems.length > 0 && (
                    <div className="lg:col-span-12 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
                      <div className="flex items-center gap-2 mb-3">
                        <Award className="h-4 w-4 text-emerald-600" />
                        <h4 className="text-xs font-black uppercase tracking-wider text-slate-800">
                          Most Frequently Ordered Items &amp; Print Jobs
                        </h4>
                      </div>
                      <div className="h-52">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={profileStats.topItems} layout="vertical" margin={{ top: 4, right: 16, left: 10, bottom: 4 }}>
                            <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                            <XAxis type="number" tickFormatter={shortPeso} tick={{ fontSize: 10, fill: '#64748B' }} />
                            <YAxis type="category" dataKey="name" width={160} tick={{ fontSize: 10.5, fill: '#334155' }} />
                            <Tooltip
                              formatter={(val) => PHP_DEC(Number(val) || 0)}
                              contentStyle={{ borderRadius: '12px', fontSize: '11px' }}
                            />
                            <Bar dataKey="revenue" name="Total Spend" fill="#10B981" radius={[0, 6, 6, 0]} />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>
          ) : (
            /* TAB 2: PAST ORDERS TABLE (10 ROWS PER PAGE) */
            <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-2xs">
              <div className="bg-slate-50 px-4 py-3 border-b border-slate-200 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Calendar className="h-4 w-4 text-indigo-600" />
                  <h4 className="text-xs font-black uppercase tracking-wider text-slate-800">
                    Complete Order History ({profileStats.validOrders.length} orders · 10 per page)
                  </h4>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50/70 text-[11px] font-bold uppercase tracking-wider text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-3">Date &amp; Order #</th>
                      <th className="px-4 py-3">Items Ordered</th>
                      <th className="px-4 py-3">Payment Method</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {pagedOrders.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-10 text-center text-slate-400">
                          No past orders linked to {customer.name} yet.
                        </td>
                      </tr>
                    ) : (
                      pagedOrders.map((ord) => {
                        const ordTxs = profileStats.txByOrder.get(ord.id) || []
                        const payLabel =
                          ordTxs.length > 0
                            ? ordTxs.map((t) => `${t.payment_method.toUpperCase()} (${PHP(Number(t.amount))})`).join(' + ')
                            : ord.payment_status
                        return (
                          <tr key={ord.id} className="hover:bg-slate-50/70">
                            <td className="px-4 py-3 whitespace-nowrap align-top">
                              <p className="font-bold text-slate-900">
                                {new Date(ord.created_at).toLocaleDateString('en-US', {
                                  month: 'short',
                                  day: 'numeric',
                                  year: 'numeric',
                                })}
                              </p>
                              <Link
                                href={`/sales?search=${encodeURIComponent(ord.order_number)}`}
                                className="font-mono text-[10px] font-bold text-indigo-700 hover:underline mt-0.5 block"
                              >
                                {ord.order_number} →
                              </Link>
                              {ord.tracking_number && (
                                <p className="font-mono text-[10px] text-slate-400">Rcpt: {ord.tracking_number}</p>
                              )}
                            </td>
                            <td className="px-4 py-3 align-top">
                              {ord.items && ord.items.length > 0 ? (
                                <div className="space-y-1">
                                  {ord.items.map((li) => (
                                    <div key={li.id} className="flex items-center justify-between gap-3 text-[11px]">
                                      <span className="font-medium text-slate-800">
                                        <strong className="text-indigo-700">{li.quantity}×</strong> {li.item_name}
                                      </span>
                                      <span className="text-slate-500 tabular-nums shrink-0">{PHP_DEC(Number(li.subtotal) || 0)}</span>
                                    </div>
                                  ))}
                                </div>
                              ) : (
                                <span className="text-slate-600">{ord.customer_notes || 'Counter Order'}</span>
                              )}
                            </td>
                            <td className="px-4 py-3 align-top text-slate-700 font-semibold text-[11px]">
                              {payLabel}
                            </td>
                            <td className="px-4 py-3 align-top">
                              <span
                                className={cn(
                                  'inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold border',
                                  ord.payment_status === 'Paid'
                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                    : 'bg-amber-50 text-amber-700 border-amber-200'
                                )}
                              >
                                {ord.payment_status}
                              </span>
                            </td>
                            <td className="px-4 py-3 align-top text-right font-black text-slate-900 tabular-nums">
                              {PHP_DEC(Number(ord.total_amount) || 0)}
                            </td>
                          </tr>
                        )
                      })
                    )}
                  </tbody>
                </table>
              </div>
              <TablePagination
                currentPage={orderPage}
                totalItems={profileStats.validOrders.length}
                pageSize={PAGE_SIZE}
                onPageChange={setOrderPage}
                itemLabel="past orders"
              />
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
