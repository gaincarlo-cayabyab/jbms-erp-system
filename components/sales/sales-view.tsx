'use client'

import { useState, useEffect, useMemo, useTransition } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { toast } from 'sonner'
import DashboardShell from '@/components/dashboard-shell'
import SalesSummaryCards from './sales-summary-cards'
import OrderFormModal from './order-form-modal'
import OrderDetailModal, { type LinkedJobSummary } from './order-detail-modal'
import { createClient } from '@/lib/supabase/client'
import { fetchPagedQuery } from '@/lib/supabase/paged-query'
import {
  getOrderDisplayReference,
  isPosCounterSale,
  matchesOrderSearch,
} from '@/lib/sales/order-reference'
import { Customer } from '@/types/customer'
import { SalesOrder, OrderStatus, PaymentStatus } from '@/types/sales'
import {
  FileText,
  Plus,
  Search,
  Filter,
  RefreshCw,
  Building,
  User,
  Calendar,
  AlertTriangle,
  CheckCircle2,
  SlidersHorizontal,
  X,
  Eye,
  FileCheck,
  Receipt,
  Edit2,
  Trash2,
  Ban,
  Truck,
  Navigation,
} from 'lucide-react'
import { useConfirm } from '@/components/ui/confirm-dialog'
import ManagerPinModal from '@/components/ui/manager-pin-modal'
import CollectBalanceModal from './collect-balance-modal'
import TablePagination from '@/components/ui/table-pagination'
import { VehicleBadge } from '@/components/ui/shipping-vehicle-picker'
import {
  DeliveryTransitModal,
  type TransitDispatchUpdate,
} from '@/components/ui/delivery-transit-tracker'
import {
  orderToDeliveryTransitData,
  recordJobClaimedTimestamp,
  withTransitMarker,
  TRANSIT_MARKER,
} from '@/lib/production-stage-utils'
import { requestAppFullscreen } from '@/components/ui/auto-fullscreen'

export default function SalesView() {
  const confirm = useConfirm()
  const searchParams = useSearchParams()
  const [orders, setOrders] = useState<SalesOrder[]>([])
  const [customers, setCustomers] = useState<Customer[]>([])
  const [jobByOrderId, setJobByOrderId] = useState<Record<string, LinkedJobSummary>>({})
  const [isLoading, setIsLoading] = useState(true)
  const [fetchError, setFetchError] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<string>('all')
  const [paymentFilter, setPaymentFilter] = useState<string>('all')
  const [activeTab, setActiveTab] = useState<'all' | 'quotes' | 'orders' | 'pos' | 'transit'>('all')
  const [transitSubFilter, setTransitSubFilter] = useState<'all' | 'awaiting' | 'in_transit' | 'delivered'>('all')
  const [currentPage, setCurrentPage] = useState(1)
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [editingOrder, setEditingOrder] = useState<SalesOrder | null>(null)
  const [selectedOrder, setSelectedOrder] = useState<SalesOrder | null>(null)
  const [transitOrder, setTransitOrder] = useState<SalesOrder | null>(null)
  const [isUpdatingTransit, setIsUpdatingTransit] = useState(false)
  const [collectOrder, setCollectOrder] = useState<SalesOrder | null>(null)
  const [pinModalOpen, setPinModalOpen] = useState(false)
  const [pendingDeleteOrder, setPendingDeleteOrder] = useState<SalesOrder | null>(null)
  const [isPending, startTransition] = useTransition()

  // URL query params: /sales?new=true, ?search=..., ?status=..., ?payment=...
  useEffect(() => {
    if (searchParams.get('new') === 'true') {
      setIsModalOpen(true)
    }
    const qParam = searchParams.get('search')
    if (qParam) {
      setSearchQuery(qParam)
      setCurrentPage(1)
    }
    const statusParam = searchParams.get('status')
    if (statusParam) {
      if (statusParam === 'Pending' || statusParam === 'Partial' || statusParam === 'Overdue') {
        setPaymentFilter(statusParam)
      } else {
        setStatusFilter(statusParam)
      }
      setCurrentPage(1)
    }
    const payParam = searchParams.get('payment')
    if (payParam) {
      setPaymentFilter(payParam)
      setCurrentPage(1)
    }
  }, [searchParams])

  // Fetch orders and customers from Supabase
  const loadData = async () => {
    setIsLoading(true)
    setFetchError(null)
    try {
      const supabase = createClient()

      // Fetch sales_orders with joined customer and line items (paginated beyond 1,000 rows)
      const ordersData = await fetchPagedQuery<SalesOrder>((from, to) =>
        supabase
          .from('sales_orders')
          .select('*, customers(*), items:sales_order_items(*)', { count: 'exact' })
          .order('created_at', { ascending: false })
          .range(from, to)
      )

      // Fetch active & top buyers first so important customers load inside default page limit
      const { data: customersData, error: customersError } = await supabase
        .from('customers')
        .select('*')
        .order('total_spent', { ascending: false })
        .order('name', { ascending: true })
        .limit(1000)

      if (customersError) {
        console.warn('Customer list warning:', customersError.message)
      }

      setOrders((ordersData as SalesOrder[]) || [])
      setCustomers((customersData as Customer[]) || [])

      // Fetch linked Print Shop Job Orders for 1-click cross-module badges
      const { data: linkedJobsData } = await supabase
        .from('job_orders')
        .select('id, job_number, stage_status, sales_order_id, notes')
        .not('sales_order_id', 'is', null)

      const jobMap: Record<string, LinkedJobSummary & { notes?: string | null }> = {}
      for (const j of linkedJobsData || []) {
        if (j.sales_order_id) {
          const isTransitViaNote =
            (j.stage_status === 'Ready' || j.stage_status === 'Ready_For_Pickup') &&
            (j.notes || '').includes(TRANSIT_MARKER)
          jobMap[j.sales_order_id] = {
            id: j.id,
            job_number: j.job_number,
            stage_status: isTransitViaNote ? 'Out_For_Delivery' : j.stage_status,
            notes: j.notes,
          }
        }
      }
      setJobByOrderId(jobMap)
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to fetch sales data.'
      setFetchError(msg)
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => {
    loadData()
  }, [])

  // Realtime subscription for incoming sales and orders (e.g. from POS checkout or reversals)
  useEffect(() => {
    const supabase = createClient()
    const channel = supabase
      .channel('sales-realtime-sync')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'sales_orders' },
        () => { loadData() }
      )
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [])

  const handleOrderSaved = async (savedOrder: SalesOrder, isEdit?: boolean) => {
    if (isEdit) {
      toast.success(`Order "${savedOrder.order_number}" updated successfully.`)
    } else {
      toast.success(`Order/Quotation "${savedOrder.order_number}" created successfully.`)
    }
    setEditingOrder(null)
    await loadData()
  }

  const handleEditOrder = (order: SalesOrder) => {
    setEditingOrder(order)
    setIsModalOpen(true)
  }

  const formatCurrency = (val: number | string) => {
    return new Intl.NumberFormat('en-PH', {
      style: 'currency',
      currency: 'PHP',
      minimumFractionDigits: 2,
    }).format(Number(val) || 0)
  }

  const handleDeleteOrder = (order: SalesOrder) => {
    setPendingDeleteOrder(order)
    setPinModalOpen(true)
  }

  const handleAuthorizedDelete = async ({
    authorizedBy,
    role,
    reason,
  }: {
    authorizedBy: string
    role: string
    reason: string
  }) => {
    if (!pendingDeleteOrder) return
    try {
      const supabase = createClient()
      const { data, error } = await supabase.rpc('delete_sales_order_with_reversal', {
        p_order_id: pendingDeleteOrder.id,
        p_authorized_by: `${authorizedBy} (${role})`,
        p_reason: reason,
      })

      if (error) throw new Error(error.message)
      if (data && typeof data === 'object' && 'success' in data && !(data as { success: boolean }).success) {
        throw new Error((data as { error?: string }).error || 'Failed to delete order')
      }

      if (selectedOrder?.id === pendingDeleteOrder.id) {
        setSelectedOrder(null)
      }
      toast.success(
        `Order ${pendingDeleteOrder.order_number} deleted. Inventory stock & cash drawer reconciled.`
      )
      setPinModalOpen(false)
      setPendingDeleteOrder(null)
      await loadData()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to delete order'
      toast.error(`Error deleting order: ${msg}`)
      throw err // allow ManagerPinModal to show the error message
    }
  }

  const handleCancelOrder = async (order: SalesOrder) => {
    const ok = await confirm({
      title: `Cancel Order ${order.order_number}?`,
      message: `Mark this order as Cancelled? This preserves the audit trail while voiding the transaction.`,
      confirmText: 'Cancel Order',
      variant: 'warning',
    })
    if (!ok) return

    try {
      const supabase = createClient()
      const { error } = await supabase
        .from('sales_orders')
        .update({ order_status: 'Cancelled' })
        .eq('id', order.id)

      if (error) throw new Error(error.message)

      toast.success(`Order ${order.order_number} marked as Cancelled.`)
      await loadData()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to cancel order'
      toast.error(`Error cancelling order: ${msg}`)
    }
  }

  const handleConvertQuotation = async (order: SalesOrder) => {
    try {
      const supabase = createClient()
      const { data, error } = await supabase.rpc('convert_quotation_to_sale', {
        p_sales_order_id: order.id,
        p_deduct_stock: true,
      })
      if (error) throw error
      const res = data as { success?: boolean; error?: string }
      if (!res?.success) throw new Error(res?.error || 'Conversion failed')
      toast.success(`Quotation ${order.order_number} converted to Confirmed Order!`)
      await loadData()
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Could not convert quotation')
    }
  }

  const handleSendToProduction = async (order: SalesOrder) => {
    try {
      const supabase = createClient()
      const now = new Date()
      const jobNo = `JO-${now.getFullYear().toString().slice(-2)}${String(now.getMonth() + 1).padStart(2, '0')}-${Math.floor(1000 + Math.random() * 9000)}`
      const itemsText = (order.items || [])
        .map((it) => `${it.quantity}× ${it.item_name}`)
        .join(' · ')
      const targetBranch = order.branch?.toLowerCase().includes('manila') ? 'manila_branch' : 'dagupan_main'
      const deadlineStr = (order.pickup_date || order.due_date || new Date(Date.now() + 2 * 86400000).toISOString()).split('T')[0]

      const { error: joError } = await supabase.from('job_orders').insert({
        job_number: jobNo,
        sales_order_id: order.id,
        branch_id: targetBranch,
        production_area: 'Sublimation & Apparel',
        stage_status: 'Queued',
        priority: 'Normal',
        deadline: deadlineStr,
        dispatch_vehicle: order.dispatch_vehicle || null,
        material_cost: 0,
        sewer_cost: 0,
        estimated_cost: Number(order.estimated_cost) || 0,
        specifications: itemsText || order.customer_notes || `Order ${order.order_number}`,
        notes: `Linked from ${order.order_number} (${order.customers?.name || order.recipient_name || 'Customer'})`,
      })
      if (joError) throw joError

      await supabase
        .from('sales_orders')
        .update({
          order_status: 'In_Production',
          fulfillment_status:
            order.fulfillment_type === 'delivery' ? 'pending_dispatch' : 'pending_staging',
        })
        .eq('id', order.id)

      toast.success(`Print Ticket ${jobNo} created on the Shop Floor Board!`)
      await loadData()
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to create job order')
    }
  }

  const handleStartOrderTransit = async (order: SalesOrder, update: TransitDispatchUpdate) => {
    try {
      setIsUpdatingTransit(true)
      const supabase = createClient()
      const { error } = await supabase
        .from('sales_orders')
        .update({
          order_status: 'Ready',
          fulfillment_type: 'delivery',
          fulfillment_status: 'out_for_delivery',
          dispatch_vehicle: update.dispatchVehicle || order.dispatch_vehicle || 'motorcycle',
          courier_name: update.courierName || null,
          tracking_number: update.trackingNumber || null,
        })
        .eq('id', order.id)

      if (error) throw new Error(error.message)

      const linkedJob = jobByOrderId[order.id] as
        | (LinkedJobSummary & { notes?: string | null })
        | undefined
      if (linkedJob) {
        await supabase
          .from('job_orders')
          .update({
            stage_status: 'Ready',
            dispatch_vehicle: update.dispatchVehicle || order.dispatch_vehicle || null,
            notes: withTransitMarker(linkedJob.notes, true),
          })
          .eq('id', linkedJob.id)
      }

      toast.success(`Order ${order.order_number} dispatched — Rider Out for Delivery!`)
      await loadData()
      setSelectedOrder((prev) =>
        prev && prev.id === order.id
          ? {
              ...prev,
              order_status: 'Ready',
              fulfillment_type: 'delivery',
              fulfillment_status: 'out_for_delivery',
              dispatch_vehicle: update.dispatchVehicle || prev.dispatch_vehicle,
              courier_name: update.courierName || prev.courier_name,
              tracking_number: update.trackingNumber || prev.tracking_number,
            }
          : prev
      )
      setTransitOrder(null)
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to dispatch order')
    } finally {
      setIsUpdatingTransit(false)
    }
  }

  const handleMarkOrderDelivered = async (order: SalesOrder) => {
    try {
      setIsUpdatingTransit(true)
      const supabase = createClient()
      const { error } = await supabase
        .from('sales_orders')
        .update({
          order_status: 'Delivered',
          fulfillment_status: 'delivered',
        })
        .eq('id', order.id)

      if (error) throw new Error(error.message)

      const linkedJob = jobByOrderId[order.id] as
        | (LinkedJobSummary & { notes?: string | null })
        | undefined
      if (linkedJob) {
        await supabase
          .from('job_orders')
          .update({
            stage_status: 'Done',
            notes: withTransitMarker(linkedJob.notes, false),
          })
          .eq('id', linkedJob.id)
        recordJobClaimedTimestamp(linkedJob.id)
      }

      toast.success(`Order ${order.order_number} marked as Delivered!`)
      await loadData()
      setSelectedOrder((prev) =>
        prev && prev.id === order.id
          ? { ...prev, order_status: 'Delivered', fulfillment_status: 'delivered' }
          : prev
      )
      setTransitOrder(null)
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to mark delivered')
    } finally {
      setIsUpdatingTransit(false)
    }
  }

  const deliveryOrders = useMemo(
    () =>
      orders.filter(
        (o) =>
          o.order_status !== 'Cancelled' &&
          (o.fulfillment_type === 'delivery' ||
            o.fulfillment_status === 'out_for_delivery' ||
            o.fulfillment_status === 'pending_dispatch' ||
            Boolean(o.dispatch_vehicle))
      ),
    [orders]
  )

  const inTransitCount = useMemo(
    () =>
      deliveryOrders.filter(
        (o) =>
          o.fulfillment_status === 'out_for_delivery' ||
          jobByOrderId[o.id]?.stage_status === 'Out_For_Delivery'
      ).length,
    [deliveryOrders, jobByOrderId]
  )

  // Filtered and searched orders
  const filteredOrders = useMemo(() => {
    return orders.filter((order) => {
      // Tab filter
      if (activeTab === 'quotes') {
        const isQuote =
          order.order_type === 'quotation' ||
          order.order_number.startsWith('QT') ||
          order.order_status === 'Draft'
        if (!isQuote) return false
      }
      if (activeTab === 'orders') {
        const isOrder =
          order.order_type !== 'quotation' &&
          !order.order_number.startsWith('QT') &&
          order.order_status !== 'Draft'
        if (!isOrder) return false
      }
      if (activeTab === 'pos') {
        if (!isPosCounterSale(order)) return false
      }
      if (activeTab === 'transit') {
        const isDelivery =
          order.order_status !== 'Cancelled' &&
          (order.fulfillment_type === 'delivery' ||
            order.fulfillment_status === 'out_for_delivery' ||
            order.fulfillment_status === 'pending_dispatch' ||
            Boolean(order.dispatch_vehicle))
        if (!isDelivery) return false

        const isOrderDelivered =
          order.fulfillment_status === 'delivered' ||
          order.fulfillment_status === 'picked_up' ||
          order.order_status === 'Delivered'
        const isOrderInTransit =
          !isOrderDelivered &&
          (order.fulfillment_status === 'out_for_delivery' ||
            jobByOrderId[order.id]?.stage_status === 'Out_For_Delivery')

        if (transitSubFilter === 'in_transit' && !isOrderInTransit) return false
        if (transitSubFilter === 'delivered' && !isOrderDelivered) return false
        if (transitSubFilter === 'awaiting' && (isOrderDelivered || isOrderInTransit)) return false
      }

      // Text search (matches Order #, Qashier Receipt #, formatted POS #, customer & branch)
      if (!matchesOrderSearch(order, searchQuery)) return false

      // Status filter
      if (statusFilter !== 'all' && order.order_status !== statusFilter) {
        return false
      }

      // Payment filter
      if (paymentFilter !== 'all' && order.payment_status !== paymentFilter) {
        return false
      }

      return true
    })
  }, [orders, searchQuery, statusFilter, paymentFilter, activeTab, transitSubFilter, jobByOrderId])

  useEffect(() => {
    setCurrentPage(1)
  }, [searchQuery, statusFilter, paymentFilter, activeTab, transitSubFilter])

  const pagedOrders = useMemo(() => {
    const start = (currentPage - 1) * 10
    return filteredOrders.slice(start, start + 10)
  }, [filteredOrders, currentPage])

  const formatDate = (dateStr: string) => {
    if (!dateStr) return '—'
    return new Date(dateStr).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    })
  }

  const getOrderStatusBadge = (status: OrderStatus) => {
    switch (status) {
      case 'Draft':
        return 'bg-zinc-100 text-zinc-700 border-zinc-200'
      case 'Pending':
        return 'bg-amber-100 text-amber-800 border-amber-200'
      case 'Approved':
        return 'bg-blue-100 text-blue-800 border-blue-200'
      case 'Invoiced':
        return 'bg-purple-100 text-purple-800 border-purple-200'
      case 'Confirmed':
        return 'bg-teal-100 text-teal-800 border-teal-200'
      case 'In_Production':
        return 'bg-indigo-100 text-indigo-800 border-indigo-200'
      case 'Ready':
        return 'bg-emerald-100 text-emerald-800 border-emerald-200'
      case 'Delivered':
        return 'bg-green-100 text-green-800 border-green-200'
      case 'Cancelled':
        return 'bg-red-100 text-red-800 border-red-200'
      default:
        return 'bg-zinc-100 text-zinc-700 border-zinc-200'
    }
  }

  const getPaymentStatusBadge = (status: PaymentStatus) => {
    switch (status) {
      case 'Paid':
        return 'bg-emerald-50 text-emerald-700 border-emerald-200'
      case 'Partial':
        return 'bg-amber-50 text-amber-700 border-amber-200'
      case 'Pending':
        return 'bg-zinc-50 text-zinc-600 border-zinc-200'
      case 'Overdue':
        return 'bg-red-50 text-red-700 border-red-200'
      default:
        return 'bg-zinc-50 text-zinc-600 border-zinc-200'
    }
  }

  return (
    <DashboardShell>
      <div className="p-4 sm:p-6 lg:p-8 space-y-6">
        {/* Page Header */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-bold tracking-tight text-zinc-900">
                Sales &amp; Quotes
              </h1>
              <span className="rounded-full bg-blue-100 px-2.5 py-0.5 text-xs font-semibold text-blue-800">
                Walk-In &amp; Bulk Orders
              </span>
            </div>
            <p className="mt-1 text-sm text-zinc-500">
              Create price quotes, track customer orders, and check what is paid or still due.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                startTransition(() => {
                  loadData()
                })
              }}
              disabled={isLoading || isPending}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs font-semibold text-zinc-700 shadow-2xs hover:bg-zinc-50 hover:text-zinc-900 transition disabled:opacity-50"
              title="Refresh Sales Orders"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>

            {/* Direct Link to POS Cashier */}
            <Link
              href="/pos"
              onClick={() => requestAppFullscreen()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-700 shadow-2xs hover:bg-rose-100 transition active:scale-95"
            >
              <Receipt className="h-3.5 w-3.5" />
              <span>🛒 Open POS Cashier</span>
            </Link>

            <button
              type="button"
              onClick={() => setIsModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-bold text-white shadow-2xs hover:bg-blue-700 transition active:scale-95"
            >
              <Plus className="h-4 w-4" />
              <span>Draft Order / Quote</span>
            </button>
          </div>
        </div>

        {/* Key Metrics Summary Cards */}
        <SalesSummaryCards orders={orders} isLoading={isLoading} />

        {/* Error notification */}
        {fetchError && (
          <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 text-red-600 shrink-0 mt-0.5" />
            <div className="flex-1">
              <p className="font-semibold">Unable to fetch sales orders from Supabase</p>
              <p className="mt-0.5 text-xs text-red-700">{fetchError}</p>
              <p className="mt-2 text-xs text-red-600">
                Execute the script at &quot;supabase/migrations/03_sales_orders_policies.sql&quot; in your Supabase SQL Editor if testing in dev mode.
              </p>
            </div>
          </div>
        )}

        {/* Main Content Area */}
        <div className="rounded-xl border border-zinc-200 bg-white shadow-sm overflow-hidden">
          {/* Tabs & Controls */}
          <div className="border-b border-zinc-200 bg-zinc-50/50">
            {/* Top row: Tabs */}
            <div className="flex border-b border-zinc-200 px-4 pt-2">
              <button
                type="button"
                onClick={() => setActiveTab('all')}
                className={`border-b-2 px-4 py-2.5 text-xs font-semibold transition ${
                  activeTab === 'all'
                    ? 'border-blue-600 text-blue-600'
                    : 'border-transparent text-zinc-500 hover:text-zinc-800'
                }`}
              >
                All Documents ({orders.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('quotes')}
                className={`border-b-2 px-4 py-2.5 text-xs font-semibold transition ${
                  activeTab === 'quotes'
                    ? 'border-blue-600 text-blue-600'
                    : 'border-transparent text-zinc-500 hover:text-zinc-800'
                }`}
              >
                Quotations (
                {
                  orders.filter(
                    (o) =>
                      o.order_type === 'quotation' ||
                      o.order_number.startsWith('QT') ||
                      o.order_status === 'Draft'
                  ).length
                }
                )
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('orders')}
                className={`border-b-2 px-4 py-2.5 text-xs font-semibold transition ${
                  activeTab === 'orders'
                    ? 'border-blue-600 text-blue-600'
                    : 'border-transparent text-zinc-500 hover:text-zinc-800'
                }`}
              >
                Confirmed / Invoiced Orders (
                {
                  orders.filter(
                    (o) =>
                      o.order_type !== 'quotation' &&
                      !o.order_number.startsWith('QT') &&
                      o.order_status !== 'Draft'
                  ).length
                }
                )
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('pos')}
                className={`border-b-2 px-4 py-2.5 text-xs font-semibold transition flex items-center gap-1.5 whitespace-nowrap ${
                  activeTab === 'pos'
                    ? 'border-rose-600 text-rose-600 font-bold'
                    : 'border-transparent text-zinc-500 hover:text-rose-600'
                }`}
              >
                <Receipt className="h-3 w-3" />
                POS Counter Sales ({orders.filter((o) => isPosCounterSale(o)).length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('transit')}
                className={`border-b-2 px-4 py-2.5 text-xs font-semibold transition flex items-center gap-1.5 whitespace-nowrap ${
                  activeTab === 'transit'
                    ? 'border-[#D70F64] text-[#D70F64] font-bold'
                    : 'border-transparent text-zinc-600 hover:text-[#D70F64]'
                }`}
              >
                <Truck className="h-3.5 w-3.5" />
                <span>Delivery &amp; In Transit ({deliveryOrders.length})</span>
                {inTransitCount > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-pink-100 border border-pink-300 px-1.5 py-0.2 text-[10px] font-black text-[#D70F64]">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#D70F64] animate-pulse" />
                    {inTransitCount} riding
                  </span>
                )}
              </button>
            </div>

            {activeTab === 'transit' && (
              <div className="px-4 py-2.5 bg-gradient-to-r from-pink-50/80 via-white to-orange-50/70 border-b border-pink-100 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] font-black uppercase tracking-wider text-pink-700 mr-1">
                    Shipment Filter:
                  </span>
                  {[
                    { id: 'all', label: `All Shipments (${deliveryOrders.length})` },
                    { id: 'awaiting', label: 'Awaiting Rider' },
                    { id: 'in_transit', label: `🛵 On Transit (${inTransitCount})` },
                    { id: 'delivered', label: 'Delivered' },
                  ].map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setTransitSubFilter(f.id as typeof transitSubFilter)}
                      className={`rounded-full border px-2.5 py-1 text-[11px] font-bold transition ${
                        transitSubFilter === f.id
                          ? 'bg-[#D70F64] text-white border-[#D70F64]'
                          : 'bg-white text-slate-600 border-slate-200 hover:border-pink-300'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
                <span className="text-[11px] font-semibold text-pink-700">
                  Click any order or &ldquo;Track&rdquo; for Foodpanda-style live delivery view
                </span>
              </div>
            )}

            {/* Bottom row: Search & Filters */}
            <div className="p-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              {/* Search input */}
              <div className="relative flex-1 max-w-md">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-zinc-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search by order #, customer, or branch..."
                  className="w-full rounded-lg border border-zinc-300 py-2 pl-9 pr-9 text-sm text-zinc-900 placeholder-zinc-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100 transition"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2.5 top-2.5 text-zinc-400 hover:text-zinc-600"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>

              {/* Filters */}
              <div className="flex flex-wrap items-center gap-2">
                {/* Order Status */}
                <div className="flex items-center gap-1.5">
                  <Filter className="h-3.5 w-3.5 text-zinc-400" />
                  <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    className="rounded-lg border border-zinc-300 bg-white py-1.5 px-2.5 text-xs font-medium text-zinc-700 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
                  >
                    <option value="all">All Order Statuses</option>
                    <option value="Draft">Draft (Quotation)</option>
                    <option value="Pending">Pending</option>
                    <option value="Approved">Approved</option>
                    <option value="Invoiced">Invoiced</option>
                    <option value="Confirmed">Confirmed</option>
                    <option value="In_Production">In Production</option>
                    <option value="Ready">Ready</option>
                    <option value="Delivered">Delivered</option>
                  </select>
                </div>

                {/* Payment Status */}
                <div className="flex items-center gap-1.5">
                  <SlidersHorizontal className="h-3.5 w-3.5 text-zinc-400" />
                  <select
                    value={paymentFilter}
                    onChange={(e) => setPaymentFilter(e.target.value)}
                    className="rounded-lg border border-zinc-300 bg-white py-1.5 px-2.5 text-xs font-medium text-zinc-700 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
                  >
                    <option value="all">All Payment Statuses</option>
                    <option value="Paid">Fully Paid</option>
                    <option value="Partial">Partial</option>
                    <option value="Pending">Pending (Unpaid)</option>
                    <option value="Overdue">Overdue</option>
                  </select>
                </div>

                {/* Reset Filters */}
                {(searchQuery || statusFilter !== 'all' || paymentFilter !== 'all') && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('')
                      setStatusFilter('all')
                      setPaymentFilter('all')
                    }}
                    className="text-xs text-blue-600 hover:text-blue-800 font-medium px-2 py-1"
                  >
                    Reset filters
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm text-zinc-600">
              <thead className="border-b border-zinc-200 bg-zinc-50 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                <tr>
                  <th scope="col" className="px-6 py-3.5">
                    Order / Quotation #
                  </th>
                  <th scope="col" className="px-6 py-3.5">
                    Customer
                  </th>
                  <th scope="col" className="px-6 py-3.5">
                    Status
                  </th>
                  <th scope="col" className="px-6 py-3.5">
                    Payment
                  </th>
                  <th scope="col" className="px-6 py-3.5 text-right">
                    Total Amount
                  </th>
                  <th scope="col" className="px-6 py-3.5">
                    Branch
                  </th>
                  <th scope="col" className="px-6 py-3.5 text-right">
                    Date Created
                  </th>
                  <th scope="col" className="px-6 py-3.5 text-center">
                    Action
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200">
                {isLoading ? (
                  Array.from({ length: 4 }).map((_, i) => (
                    <tr key={i} className="animate-pulse">
                      <td className="px-6 py-4">
                        <div className="h-4 w-28 rounded bg-zinc-200" />
                      </td>
                      <td className="px-6 py-4">
                        <div className="h-4 w-36 rounded bg-zinc-200" />
                      </td>
                      <td className="px-6 py-4">
                        <div className="h-5 w-20 rounded-full bg-zinc-200" />
                      </td>
                      <td className="px-6 py-4">
                        <div className="h-5 w-16 rounded-full bg-zinc-200" />
                      </td>
                      <td className="px-6 py-4 text-right">
                        <div className="h-4 w-20 rounded bg-zinc-200 ml-auto" />
                      </td>
                      <td className="px-6 py-4">
                        <div className="h-4 w-24 rounded bg-zinc-200" />
                      </td>
                      <td className="px-6 py-4 text-right">
                        <div className="h-3 w-20 rounded bg-zinc-200 ml-auto" />
                      </td>
                      <td className="px-6 py-4 text-center">
                        <div className="h-6 w-16 rounded bg-zinc-200 mx-auto" />
                      </td>
                    </tr>
                  ))
                ) : pagedOrders.length > 0 ? (
                  pagedOrders.map((order) => {
                    return (
                      <tr
                        key={order.id}
                        className="hover:bg-zinc-50/70 transition-colors cursor-pointer"
                        onClick={() => setSelectedOrder(order)}
                      >
                        {/* Order / Receipt Number */}
                        <td className="px-6 py-4 font-medium text-zinc-900">
                          {(() => {
                            const ref = getOrderDisplayReference(order)
                            return (
                              <div className="flex items-start gap-2">
                                <FileText className="h-4 w-4 text-zinc-400 mt-0.5 shrink-0" />
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="font-mono text-xs font-semibold text-blue-700">
                                      {ref.primaryRef}
                                    </span>
                                    {ref.badgeLabel && (
                                      <span
                                        className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide ${
                                          ref.isImportedPos
                                            ? 'bg-rose-50 text-rose-700 border border-rose-200/70'
                                            : 'bg-slate-100 text-slate-600'
                                        }`}
                                      >
                                        {ref.badgeLabel}
                                      </span>
                                    )}
                                  </div>
                                  {ref.secondaryRef && (
                                    <p className="font-mono text-[10px] text-zinc-400 mt-0.5 truncate max-w-[190px]">
                                      {ref.secondaryRef}
                                    </p>
                                  )}
                                </div>
                              </div>
                            )
                          })()}
                        </td>

                        {/* Customer */}
                        <td className="px-6 py-4">
                          <div className="font-medium text-zinc-900 truncate max-w-xs">
                            {order.customers?.name || order.recipient_name || 'Walk-in Customer'}
                          </div>
                          {(order.customers?.contact_number || order.recipient_phone) && (
                            <p className="text-xs text-zinc-500">
                              {order.customers?.contact_number || order.recipient_phone}
                            </p>
                          )}
                        </td>

                        {/* Order Status & Fulfillment */}
                        <td className="px-6 py-4">
                          <div className="flex flex-col gap-1 items-start">
                            <span
                              className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${getOrderStatusBadge(
                                order.order_status
                              )}`}
                            >
                              {order.order_status}
                            </span>
                            {(order.fulfillment_status === 'out_for_delivery' ||
                              jobByOrderId[order.id]?.stage_status === 'Out_For_Delivery') &&
                              order.order_status !== 'Delivered' && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-pink-100 border border-pink-300 px-2 py-0.5 text-[10px] font-black text-[#D70F64]">
                                  <span className="h-1.5 w-1.5 rounded-full bg-[#D70F64] animate-pulse" />
                                  Out for Delivery
                                </span>
                              )}
                            {order.fulfillment_status === 'pending_dispatch' &&
                              order.order_status !== 'Delivered' &&
                              jobByOrderId[order.id]?.stage_status !== 'Out_For_Delivery' && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                                  ⏳ Waiting Rider
                                </span>
                              )}
                            {order.fulfillment_type && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-500">
                                {order.fulfillment_type === 'walk_in' ? '🛍️ Cash & Carry' :
                                 order.fulfillment_type === 'pickup' ? '📦 Store Pickup' :
                                 '🚚 Delivery'}
                              </span>
                            )}
                            {order.dispatch_vehicle && (
                              <VehicleBadge
                                vehicleId={order.dispatch_vehicle}
                                courierName={order.courier_name}
                                compact
                              />
                            )}
                            {jobByOrderId[order.id] && (
                              <Link
                                href={`/production?search=${encodeURIComponent(jobByOrderId[order.id].job_number)}`}
                                onClick={(e) => e.stopPropagation()}
                                className="inline-flex items-center gap-1 rounded-full bg-violet-50 border border-violet-200 px-2 py-0.5 text-[10px] font-bold text-violet-700 hover:bg-violet-100"
                              >
                                {jobByOrderId[order.id].job_number} · {jobByOrderId[order.id].stage_status.replace(/_/g, ' ')}
                              </Link>
                            )}
                          </div>
                        </td>

                        {/* Payment Status */}
                        <td className="px-6 py-4">
                          <span
                            className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${getPaymentStatusBadge(
                              order.payment_status
                            )}`}
                          >
                            {order.payment_status}
                          </span>
                        </td>

                        {/* Total Amount */}
                        <td className="px-6 py-4 text-right font-bold text-zinc-900">
                          {formatCurrency(order.total_amount)}
                        </td>

                        {/* Branch */}
                        <td className="px-6 py-4 text-xs text-zinc-600">
                          {order.branch || 'Main Branch'}
                        </td>

                        {/* Created At */}
                        <td className="px-6 py-4 text-right text-xs text-zinc-500">
                          {formatDate(order.created_at)}
                        </td>

                        {/* Action */}
                        <td
                          className="px-6 py-4 text-center"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="flex items-center justify-center gap-1.5">
                            {(order.fulfillment_type === 'delivery' ||
                              order.fulfillment_status === 'out_for_delivery' ||
                              order.fulfillment_status === 'pending_dispatch' ||
                              Boolean(order.dispatch_vehicle)) &&
                              order.order_status !== 'Cancelled' && (
                                <button
                                  type="button"
                                  onClick={() => setTransitOrder(order)}
                                  className="inline-flex items-center gap-1 rounded-md border border-pink-200 bg-pink-50 px-2 py-1 text-[11px] font-bold text-[#D70F64] hover:bg-pink-100 transition"
                                  title="Live Foodpanda-Style Delivery Tracker"
                                >
                                  <Navigation className="h-3 w-3" />
                                  <span>Track</span>
                                </button>
                              )}
                            {order.payment_status !== 'Paid' && order.order_type !== 'quotation' && (
                              <button
                                type="button"
                                onClick={() => setCollectOrder(order)}
                                className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2 py-1 text-[11px] font-bold text-white hover:bg-emerald-700 transition"
                                title="Collect Remaining Balance"
                              >
                                Collect
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setSelectedOrder(order)}
                              className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-white px-2 py-1 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 transition"
                              title="View order details"
                            >
                              <Eye className="h-3.5 w-3.5 text-zinc-400" />
                              <span>View</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleEditOrder(order)}
                              className="rounded-md border border-zinc-200 bg-white p-1 text-zinc-600 hover:text-indigo-600 hover:bg-zinc-50 transition"
                              title="Edit order"
                            >
                              <Edit2 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteOrder(order)}
                              className="rounded-md border border-zinc-200 bg-white p-1 text-zinc-400 hover:text-rose-600 hover:bg-zinc-50 transition"
                              title="Delete order"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    )
                  })
                ) : (
                  // Empty State
                  <tr>
                    <td colSpan={8} className="px-6 py-12 text-center">
                      <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-zinc-100 text-zinc-400">
                        {searchQuery ? (
                          <Search className="h-6 w-6" />
                        ) : (
                          <FileText className="h-6 w-6" />
                        )}
                      </div>
                      <h3 className="mt-3 text-sm font-semibold text-zinc-900">
                        {searchQuery
                          ? 'No matching orders or quotations found'
                          : 'No sales orders or quotations created yet'}
                      </h3>
                      <p className="mt-1 text-xs text-zinc-500 max-w-sm mx-auto">
                        {searchQuery
                          ? `No records match "${searchQuery}". Try searching with a different order number or customer name.`
                          : 'Draft your first quotation or sales order with customer details and line items.'}
                      </p>
                      <div className="mt-4">
                        {searchQuery ? (
                          <button
                            type="button"
                            onClick={() => setSearchQuery('')}
                            className="rounded-lg border border-zinc-300 bg-white px-3.5 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
                          >
                            Clear search
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setIsModalOpen(true)}
                            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 shadow-sm transition"
                          >
                            <Plus className="h-4 w-4" />
                            <span>Draft First Quotation</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination Footer (20 lines max) */}
          <TablePagination
            currentPage={currentPage}
            totalItems={filteredOrders.length}
            pageSize={10}
            onPageChange={setCurrentPage}
            itemLabel="sales & quotes"
          />
        </div>
      </div>

      {/* Draft / Edit Order Modal */}
      <OrderFormModal
        isOpen={isModalOpen}
        onClose={() => {
          setIsModalOpen(false)
          setEditingOrder(null)
        }}
        onSuccess={handleOrderSaved}
        customers={customers}
        orderToEdit={editingOrder}
      />

      {/* Order Detail Modal */}
      <OrderDetailModal
        order={selectedOrder}
        linkedJob={selectedOrder ? jobByOrderId[selectedOrder.id] || null : null}
        onClose={() => setSelectedOrder(null)}
        onEdit={(ord) => handleEditOrder(ord)}
        onDelete={(ord) => handleDeleteOrder(ord)}
        onCancel={(ord) => handleCancelOrder(ord)}
        onCollectBalance={(ord) => setCollectOrder(ord)}
        onConvertToOrder={(ord) => handleConvertQuotation(ord)}
        onSendToProduction={(ord) => handleSendToProduction(ord)}
        onStartTransit={(ord, upd) => handleStartOrderTransit(ord, upd)}
        onMarkDelivered={(ord) => handleMarkOrderDelivered(ord)}
        isUpdatingTransit={isUpdatingTransit}
      />

      {/* Foodpanda-Style Live Delivery Tracker Modal */}
      <DeliveryTransitModal
        isOpen={Boolean(transitOrder)}
        data={
          transitOrder
            ? orderToDeliveryTransitData(transitOrder, jobByOrderId[transitOrder.id] || null)
            : null
        }
        isUpdating={isUpdatingTransit}
        onClose={() => setTransitOrder(null)}
        onStartTransit={async (upd) => {
          if (transitOrder) await handleStartOrderTransit(transitOrder, upd)
        }}
        onMarkDelivered={async () => {
          if (transitOrder) await handleMarkOrderDelivered(transitOrder)
        }}
      />

      {/* Collect AR Balance Modal */}
      <CollectBalanceModal
        isOpen={!!collectOrder}
        order={collectOrder}
        onClose={() => setCollectOrder(null)}
        onSuccess={() => loadData()}
      />

      {/* Manager PIN Authorization Modal for Destructive Order Deletion */}
      <ManagerPinModal
        isOpen={pinModalOpen}
        title={`Authorize Deletion: ${pendingDeleteOrder?.order_number || ''}`}
        description="Permanently delete this order from the system, restore deducted inventory quantities to stock, and reverse any linked POS cash drawer payments."
        itemDetails={[
          { label: 'Order / Invoice #', value: pendingDeleteOrder?.order_number || '—' },
          {
            label: 'Customer',
            value:
              pendingDeleteOrder?.customers?.name ||
              pendingDeleteOrder?.recipient_name ||
              'Walk-in Customer',
          },
          {
            label: 'Total Amount',
            value: formatCurrency(pendingDeleteOrder?.total_amount || 0),
          },
          { label: 'Order Status', value: pendingDeleteOrder?.order_status || 'Draft' },
          { label: 'Payment Status', value: pendingDeleteOrder?.payment_status || 'Unpaid' },
        ]}
        actionLabel="Authorize & Permanently Delete"
        onClose={() => {
          setPinModalOpen(false)
          setPendingDeleteOrder(null)
        }}
        onAuthorized={handleAuthorizedDelete}
      />
    </DashboardShell>
  )
}

