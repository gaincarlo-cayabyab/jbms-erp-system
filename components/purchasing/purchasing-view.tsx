'use client'

import { useState, useEffect, useCallback, useMemo } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { useBranch } from '@/lib/branch-context'
import { toast } from 'sonner'
import { soundEffects } from '@/lib/sound-effects'
import ShippingVehiclePicker, { VehicleBadge } from '@/components/ui/shipping-vehicle-picker'
import TablePagination from '@/components/ui/table-pagination'
import SearchableSelect from '@/components/ui/searchable-select'
import StockTransfersView from '@/components/transfers/stock-transfers-view'
import type {
  Supplier,
  SupplierType,
  PurchaseOrder,
  PurchaseOrderType,
  PurchaseOrderStatus,
} from '@/types/purchasing'
import {
  ShoppingBag,
  Users,
  Scissors,
  Plus,
  Search,
  RefreshCw,
  CheckCircle2,
  PackageCheck,
  Wallet,
  Banknote,
  Smartphone,
  Landmark,
  Trash2,
  X,
  Loader2,
  Truck,
  Clock,
  Phone,
  Building2,
} from 'lucide-react'
import { cn } from '@/lib/utils'

const PHP = (n: number) =>
  new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency: 'PHP',
    minimumFractionDigits: 2,
  }).format(n)

interface CatalogMini {
  id: string
  sku: string
  item_name: string
  cost_price?: number
}

interface PoDraftItem {
  id: string
  product_id: string
  sku: string
  item_name: string
  quantity_ordered: number
  unit_cost: number
}

const STATUS_BADGE: Record<PurchaseOrderStatus, string> = {
  Draft: 'bg-slate-100 text-slate-700 border-slate-200',
  Ordered: 'bg-blue-50 text-blue-700 border-blue-200',
  Partial_Arrived: 'bg-amber-50 text-amber-800 border-amber-200',
  Arrived: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  Cancelled: 'bg-rose-50 text-rose-700 border-rose-200',
}

export default function PurchasingView() {
  const { activeBranchId } = useBranch()
  const searchParams = useSearchParams()
  const defaultBranch = activeBranchId === 'manila_branch' ? 'manila_branch' : 'dagupan_main'

  const [activeTab, setActiveTab] = useState<'pos' | 'sewers' | 'suppliers' | 'transfers'>('pos')
  const [loading, setLoading] = useState(true)
  const [suppliers, setSuppliers] = useState<Supplier[]>([])
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>([])
  const [catalog, setCatalog] = useState<CatalogMini[]>([])
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<string>('all')
  const [poPage, setPoPage] = useState(1)

  // Create PO Modal
  const [createPoOpen, setCreatePoOpen] = useState(false)
  const [poType, setPoType] = useState<PurchaseOrderType>('inventory_restock')
  const [poSupplierId, setPoSupplierId] = useState('')
  const [poSupplierName, setPoSupplierName] = useState('')
  const [poBranch, setPoBranch] = useState(defaultBranch)
  const [poVehicle, setPoVehicle] = useState('van')
  const [poCourier, setPoCourier] = useState('')
  const [poShippingFee, setPoShippingFee] = useState('0')
  const [poExpectedDate, setPoExpectedDate] = useState('')
  const [poNotes, setPoNotes] = useState('')
  const [poItems, setPoItems] = useState<PoDraftItem[]>([
    { id: '1', product_id: '', sku: '', item_name: '', quantity_ordered: 10, unit_cost: 0 },
  ])
  const [savingPo, setSavingPo] = useState(false)

  // Add Supplier Modal
  const [supplierModalOpen, setSupplierModalOpen] = useState(false)
  const [supName, setSupName] = useState('')
  const [supType, setSupType] = useState<SupplierType>('material_supplier')
  const [supContact, setSupContact] = useState('')
  const [supPhone, setSupPhone] = useState('')
  const [supCategory, setSupCategory] = useState('')
  const [supTerms, setSupTerms] = useState('COD / Cash')
  const [supNotes, setSupNotes] = useState('')
  const [savingSup, setSavingSup] = useState(false)

  // Receive & Settle PO Modal
  const [receivePo, setReceivePo] = useState<PurchaseOrder | null>(null)
  const [payNowInput, setPayNowInput] = useState('')
  const [payMethod, setPayMethod] = useState<'cash' | 'gcash' | 'bank_transfer'>('cash')
  const [receiverName, setReceiverName] = useState('Inventory / Cashier')
  const [receiving, setReceiving] = useState(false)

  const loadData = useCallback(async () => {
    setLoading(true)
    try {
      const supabase = createClient()
      const [supRes, poRes, p1Res, p2Res, p3Res] = await Promise.all([
        supabase.from('suppliers').select('*').eq('is_active', true).order('name', { ascending: true }),
        supabase
          .from('purchase_orders')
          .select('*, items:purchase_order_items(*), suppliers(*)')
          .order('created_at', { ascending: false })
          .limit(300),
        supabase
          .from('products_and_inventory')
          .select('id, sku, item_name, cost_price')
          .order('item_name', { ascending: true })
          .range(0, 999),
        supabase
          .from('products_and_inventory')
          .select('id, sku, item_name, cost_price')
          .order('item_name', { ascending: true })
          .range(1000, 1999),
        supabase
          .from('products_and_inventory')
          .select('id, sku, item_name, cost_price')
          .order('item_name', { ascending: true })
          .range(2000, 2999),
      ])

      if (supRes.data) setSuppliers(supRes.data as Supplier[])
      if (poRes.data) setPurchaseOrders(poRes.data as PurchaseOrder[])
      setCatalog([
        ...((p1Res.data as CatalogMini[]) || []),
        ...((p2Res.data as CatalogMini[]) || []),
        ...((p3Res.data as CatalogMini[]) || []),
      ])
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed loading purchasing data')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadData()
  }, [loadData])

  useEffect(() => {
    setPoBranch(defaultBranch)
  }, [defaultBranch])

  // Handle cross-module deep links: ?restockSku=..., ?type=subcon, ?search=...
  useEffect(() => {
    const qParam = searchParams.get('search')
    if (qParam) setSearchQuery(qParam)
    const typeParam = searchParams.get('type')
    if (typeParam === 'subcon') {
      setActiveTab('sewers')
    }
    const restockSku = searchParams.get('restockSku')
    if (restockSku && catalog.length > 0) {
      const match = catalog.find((c) => c.sku.toLowerCase() === restockSku.toLowerCase())
      if (match) {
        setPoType('inventory_restock')
        setPoSupplierId('')
        setPoSupplierName('')
        setPoBranch(defaultBranch)
        setPoExpectedDate(new Date().toISOString().split('T')[0])
        setPoItems([
          {
            id: String(Date.now()),
            product_id: match.id,
            sku: match.sku,
            item_name: match.item_name,
            quantity_ordered: 20,
            unit_cost: Number(match.cost_price) || 0,
          },
        ])
        setCreatePoOpen(true)
      }
    }
  }, [searchParams, catalog, defaultBranch])

  const filteredPOs = useMemo(() => {
    return purchaseOrders.filter((po) => {
      if (activeBranchId && activeBranchId !== 'all' && po.branch_id !== activeBranchId) {
        return false
      }
      if (activeTab === 'sewers' && po.po_type !== 'subcontractor_job') {
        return false
      }
      if (statusFilter !== 'all' && po.status !== statusFilter) {
        return false
      }
      const q = searchQuery.toLowerCase().trim()
      if (!q) return true
      return (
        po.po_number.toLowerCase().includes(q) ||
        po.supplier_name.toLowerCase().includes(q) ||
        (po.notes || '').toLowerCase().includes(q)
      )
    })
  }, [purchaseOrders, activeBranchId, activeTab, statusFilter, searchQuery])

  useEffect(() => {
    setPoPage(1)
  }, [activeBranchId, activeTab, statusFilter, searchQuery])

  const pagedPOs = useMemo(() => {
    const start = (poPage - 1) * 10
    return filteredPOs.slice(start, start + 10)
  }, [filteredPOs, poPage])

  const filteredSuppliers = useMemo(() => {
    const q = searchQuery.toLowerCase().trim()
    return suppliers.filter((s) => {
      if (!q) return true
      return (
        s.name.toLowerCase().includes(q) ||
        (s.category || '').toLowerCase().includes(q) ||
        (s.contact_person || '').toLowerCase().includes(q)
      )
    })
  }, [suppliers, searchQuery])

  const summary = useMemo(() => {
    const branchPOs = purchaseOrders.filter(
      (p) => !activeBranchId || activeBranchId === 'all' || p.branch_id === activeBranchId
    )
    const activeCount = branchPOs.filter((p) => ['Draft', 'Ordered', 'Partial_Arrived'].includes(p.status)).length
    const openPayables = branchPOs
      .filter((p) => p.status !== 'Cancelled' && p.payment_status !== 'Paid')
      .reduce((s, p) => s + Math.max(0, Number(p.total_amount) - Number(p.amount_paid || 0)), 0)
    const sewerPayables = branchPOs
      .filter((p) => p.po_type === 'subcontractor_job' && p.status !== 'Cancelled' && p.payment_status !== 'Paid')
      .reduce((s, p) => s + Math.max(0, Number(p.total_amount) - Number(p.amount_paid || 0)), 0)
    const arrivedTotal = branchPOs
      .filter((p) => p.status === 'Arrived')
      .reduce((s, p) => s + Number(p.total_amount || 0), 0)

    return {
      activeCount,
      openPayables,
      sewerPayables,
      arrivedTotal,
      subcontractorCount: suppliers.filter((s) => s.supplier_type === 'subcontractor' || s.supplier_type === 'both').length,
    }
  }, [purchaseOrders, suppliers, activeBranchId])

  const openCreateModal = (presetType: PurchaseOrderType = 'inventory_restock', presetSupplier?: Supplier) => {
    setPoType(presetType)
    if (presetSupplier) {
      setPoSupplierId(presetSupplier.id)
      setPoSupplierName(presetSupplier.name)
    } else {
      setPoSupplierId('')
      setPoSupplierName('')
    }
    setPoBranch(defaultBranch)
    setPoVehicle(presetType === 'subcontractor_job' ? 'motorcycle' : 'van')
    setPoCourier('')
    setPoShippingFee('0')
    setPoExpectedDate(new Date().toISOString().split('T')[0])
    setPoNotes('')
    setPoItems([
      {
        id: '1',
        product_id: '',
        sku: '',
        item_name: presetType === 'subcontractor_job' ? 'Jersey Sewing / Subcon Batch' : '',
        quantity_ordered: presetType === 'subcontractor_job' ? 20 : 10,
        unit_cost: presetType === 'subcontractor_job' ? 65 : 0,
      },
    ])
    setCreatePoOpen(true)
  }

  const handleSelectSupplier = (sid: string) => {
    setPoSupplierId(sid)
    const found = suppliers.find((s) => s.id === sid)
    if (found) {
      setPoSupplierName(found.name)
      if (found.supplier_type === 'subcontractor') {
        setPoType('subcontractor_job')
        setPoVehicle('motorcycle')
      }
    }
  }

  const poSubtotal = poItems.reduce((sum, it) => sum + (Number(it.quantity_ordered) || 0) * (Number(it.unit_cost) || 0), 0)
  const poTotal = poSubtotal + (parseFloat(poShippingFee) || 0)

  const handleSavePO = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!poSupplierName.trim()) {
      toast.error('Please select or type a supplier / sewer name.')
      return
    }
    const validItems = poItems.filter((i) => i.item_name.trim() && i.quantity_ordered > 0)
    if (validItems.length === 0) {
      toast.error('Please add at least one PO line item.')
      return
    }

    setSavingPo(true)
    try {
      const supabase = createClient()
      const now = new Date()
      const prefix = poType === 'subcontractor_job' ? 'SUB' : 'PO'
      const poNo = `${prefix}-${now.getFullYear().toString().slice(-2)}${String(now.getMonth() + 1).padStart(2, '0')}-${Math.floor(1000 + Math.random() * 9000)}`

      const { data: insertedPo, error } = await supabase
        .from('purchase_orders')
        .insert({
          po_number: poNo,
          supplier_id: poSupplierId || null,
          supplier_name: poSupplierName.trim(),
          branch_id: poBranch,
          po_type: poType,
          status: 'Ordered',
          payment_status: 'Unpaid',
          subtotal: poSubtotal,
          shipping_fee: parseFloat(poShippingFee) || 0,
          total_amount: poTotal,
          amount_paid: 0,
          dispatch_vehicle: poVehicle || null,
          courier_name: poCourier.trim() || null,
          expected_date: poExpectedDate || null,
          notes: poNotes.trim() || null,
        })
        .select('id')
        .single()

      if (error) throw error

      const itemRows = validItems.map((it) => ({
        purchase_order_id: insertedPo.id,
        product_id: it.product_id || null,
        sku: it.sku || null,
        item_name: it.item_name.trim(),
        quantity_ordered: Math.max(1, Number(it.quantity_ordered) || 1),
        quantity_received: 0,
        unit_cost: Number(it.unit_cost) || 0,
        subtotal: Math.max(1, Number(it.quantity_ordered) || 1) * (Number(it.unit_cost) || 0),
      }))

      const { error: itemsErr } = await supabase.from('purchase_order_items').insert(itemRows)
      if (itemsErr) throw itemsErr

      soundEffects.success()
      toast.success(`${poNo} created for ${poSupplierName.trim()} (${PHP(poTotal)})`)
      setCreatePoOpen(false)
      loadData()
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed creating PO')
    } finally {
      setSavingPo(false)
    }
  }

  const handleSaveSupplier = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!supName.trim()) {
      toast.error('Supplier or Sewer name is required.')
      return
    }
    setSavingSup(true)
    try {
      const supabase = createClient()
      const { error } = await supabase.from('suppliers').insert({
        name: supName.trim(),
        supplier_type: supType,
        contact_person: supContact.trim() || null,
        phone: supPhone.trim() || null,
        category: supCategory.trim() || null,
        payment_terms: supTerms.trim() || 'COD / Cash',
        branch_id: defaultBranch,
        notes: supNotes.trim() || null,
      })
      if (error) throw error
      soundEffects.success()
      toast.success(`Added ${supName.trim()} to directory!`)
      setSupplierModalOpen(false)
      setSupName('')
      setSupContact('')
      setSupPhone('')
      setSupCategory('')
      setSupNotes('')
      loadData()
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed adding supplier')
    } finally {
      setSavingSup(false)
    }
  }

  const openReceiveModal = (po: PurchaseOrder) => {
    const remaining = Math.max(0, Number(po.total_amount) - Number(po.amount_paid || 0))
    setReceivePo(po)
    setPayNowInput(remaining > 0 ? remaining.toFixed(2) : '0')
    setPayMethod(po.po_type === 'subcontractor_job' ? 'cash' : 'bank_transfer')
  }

  const handleConfirmReceive = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!receivePo) return
    setReceiving(true)
    try {
      const supabase = createClient()
      const payAmt = parseFloat(payNowInput) || 0
      const { data, error } = await supabase.rpc('receive_purchase_order', {
        p_po_id: receivePo.id,
        p_pay_now: payAmt,
        p_payment_method: payMethod,
        p_cash_account_id: null,
        p_staff_name: receiverName.trim() || 'Inventory / Manager',
      })
      if (error) throw error
      const res = data as { success?: boolean; error?: string; payment_status?: string }
      if (!res?.success) throw new Error(res?.error || 'Failed receiving PO')

      soundEffects.success()
      toast.success(
        `PO ${receivePo.po_number} received into inventory${payAmt > 0 ? ` & paid ${PHP(payAmt)}` : ''}!`
      )
      setReceivePo(null)
      loadData()
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to receive PO')
    } finally {
      setReceiving(false)
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-2xl font-black tracking-tight text-slate-900">
              Suppliers &amp; Transfers
            </h1>
            <span className="rounded-full bg-cyan-100 px-2.5 py-0.5 text-xs font-bold text-cyan-800">
              Restock, Sewers &amp; Branch Transfers
            </span>
          </div>
          <p className="mt-1 text-xs sm:text-sm text-slate-500">
            Restock shirts and inks from suppliers, record Dagupan sewer payouts, and move stock between branches.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} />
            <span>Refresh</span>
          </button>

          <Link
            href="/inventory"
            className="inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-800 hover:bg-amber-100"
          >
            <span>Stock Catalog →</span>
          </Link>

          <button
            type="button"
            onClick={() => setSupplierModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50"
          >
            <Users className="h-3.5 w-3.5 text-indigo-600" />
            <span>+ Supplier / Sewer</span>
          </button>

          <button
            type="button"
            onClick={() => openCreateModal('subcontractor_job')}
            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-amber-700 shadow-xs"
          >
            <Scissors className="h-3.5 w-3.5" />
            <span>+ Sewer Job Payout</span>
          </button>

          <button
            type="button"
            onClick={() => openCreateModal('inventory_restock')}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700 shadow-xs"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Create Purchase Order</span>
          </button>
        </div>
      </div>

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Active Open POs</p>
          <p className="mt-1.5 text-2xl font-black text-slate-900">{summary.activeCount}</p>
          <p className="mt-1 text-xs text-slate-500">Awaiting delivery &amp; stock-in</p>
        </div>

        <div className="rounded-2xl border border-rose-200 bg-rose-50/40 p-4 shadow-2xs">
          <p className="text-[11px] font-bold uppercase tracking-wider text-rose-700">Open Payables (AP)</p>
          <p className="mt-1.5 text-2xl font-black text-rose-700">{PHP(summary.openPayables)}</p>
          <p className="mt-1 text-xs text-rose-600">Unpaid supplier &amp; sewer balances</p>
        </div>

        <div className="rounded-2xl border border-amber-200 bg-amber-50/40 p-4 shadow-2xs">
          <p className="text-[11px] font-bold uppercase tracking-wider text-amber-800">Pending Sewer Payouts</p>
          <p className="mt-1.5 text-2xl font-black text-amber-800">{PHP(summary.sewerPayables)}</p>
          <p className="mt-1 text-xs text-amber-700">{summary.subcontractorCount} Dagupan sewers registered</p>
        </div>

        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/40 p-4 shadow-2xs">
          <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">Total Stocked-In POs</p>
          <p className="mt-1.5 text-2xl font-black text-emerald-700">{PHP(summary.arrivedTotal)}</p>
          <p className="mt-1 text-xs text-emerald-700">Completed inventory &amp; supplies</p>
        </div>
      </div>

      {/* Main Card */}
      <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs overflow-hidden">
        {/* Tabs & Search */}
        <div className="border-b border-slate-200 bg-slate-50/60 px-4 pt-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-1">
            {[
              { id: 'pos', label: `Purchase Orders (${purchaseOrders.length})`, icon: ShoppingBag },
              { id: 'sewers', label: 'Sewer Payouts', icon: Scissors },
              { id: 'suppliers', label: `Suppliers & Sewers (${suppliers.length})`, icon: Users },
              { id: 'transfers', label: 'Branch Stock Transfers', icon: Truck },
            ].map((t) => {
              const Icon = t.icon
              const active = activeTab === t.id
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id as typeof activeTab)}
                  className={cn(
                    'inline-flex items-center gap-1.5 border-b-2 px-4 py-2.5 text-xs font-bold transition',
                    active
                      ? 'border-indigo-600 text-indigo-700'
                      : 'border-transparent text-slate-500 hover:text-slate-800'
                  )}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{t.label}</span>
                </button>
              )
            })}
          </div>

          <div className="flex items-center gap-2 pb-2 sm:pb-0">
            <div className="relative">
              <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search PO #, supplier, sewer..."
                className="rounded-xl border border-slate-200 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-800 focus:border-indigo-500 focus:outline-none"
              />
            </div>
            {activeTab !== 'suppliers' && (
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700"
              >
                <option value="all">All Statuses</option>
                <option value="Ordered">Ordered</option>
                <option value="Arrived">Arrived</option>
                <option value="Draft">Draft</option>
              </select>
            )}
          </div>
        </div>

        {/* Purchase Orders & Sewer Payables Table */}
        {(activeTab === 'pos' || activeTab === 'sewers') && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-3">PO # / Date</th>
                  <th className="px-5 py-3">Supplier / Sewer</th>
                  <th className="px-5 py-3">Type &amp; Transport</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Total</th>
                  <th className="px-5 py-3 text-right">Balance Due</th>
                  <th className="px-5 py-3 text-center">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pagedPOs.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-6 py-12 text-center text-slate-400">
                      No purchase orders or sewer payouts found for this filter.
                    </td>
                  </tr>
                ) : (
                  pagedPOs.map((po) => {
                    const due = Math.max(0, Number(po.total_amount) - Number(po.amount_paid || 0))
                    return (
                      <tr key={po.id} className="hover:bg-slate-50/70">
                        <td className="px-5 py-3.5">
                          <span className="font-mono font-bold text-indigo-700">{po.po_number}</span>
                          <p className="text-[10px] text-slate-400">
                            {new Date(po.created_at).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' })}
                          </p>
                        </td>
                        <td className="px-5 py-3.5">
                          <p className="font-bold text-slate-900">{po.supplier_name}</p>
                          <p className="text-[10px] text-slate-500">
                            {po.items?.length || 0} item(s) · {po.branch_id === 'manila_branch' ? 'Manila' : 'Dagupan Main'}
                          </p>
                        </td>
                        <td className="px-5 py-3.5">
                          <span className="inline-block rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700 mr-1.5">
                            {po.po_type === 'subcontractor_job' ? 'Sewer Job' : po.po_type === 'supplies_expense' ? 'Supplies' : 'Restock'}
                          </span>
                          {po.dispatch_vehicle && <VehicleBadge vehicleId={po.dispatch_vehicle} compact />}
                        </td>
                        <td className="px-5 py-3.5">
                          <span className={cn('inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold', STATUS_BADGE[po.status])}>
                            {po.status.replace('_', ' ')}
                          </span>
                          <span
                            className={cn(
                              'ml-1.5 inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold',
                              po.payment_status === 'Paid'
                                ? 'bg-emerald-100 text-emerald-800'
                                : po.payment_status === 'Partial'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-rose-100 text-rose-700'
                            )}
                          >
                            {po.payment_status}
                          </span>
                        </td>
                        <td className="px-5 py-3.5 text-right font-bold text-slate-900 tabular-nums">
                          {PHP(Number(po.total_amount))}
                        </td>
                        <td className="px-5 py-3.5 text-right font-bold tabular-nums">
                          <span className={due > 0 ? 'text-rose-700' : 'text-emerald-700'}>{PHP(due)}</span>
                        </td>
                        <td className="px-5 py-3.5 text-center">
                          {(po.status !== 'Arrived' || due > 0) && po.status !== 'Cancelled' ? (
                            <button
                              type="button"
                              onClick={() => openReceiveModal(po)}
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-700 transition"
                            >
                              <PackageCheck className="h-3 w-3" />
                              <span>{po.status === 'Arrived' ? 'Pay Balance' : 'Receive & Pay'}</span>
                            </button>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Done
                            </span>
                          )}
                        </td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
            <TablePagination
              currentPage={poPage}
              totalItems={filteredPOs.length}
              pageSize={10}
              onPageChange={setPoPage}
              itemLabel="orders"
            />
          </div>
        )}

        {/* Branch Stock Transfers Embedded View */}
        {activeTab === 'transfers' && (
          <div className="p-4 sm:p-6">
            <StockTransfersView />
          </div>
        )}

        {/* Suppliers & Sewers Directory */}
        {activeTab === 'suppliers' && (
          <div className="p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredSuppliers.map((sup) => (
              <div key={sup.id} className="rounded-2xl border border-slate-200 p-4 space-y-3 hover:border-indigo-300 transition bg-white">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-900">{sup.name}</h3>
                    <p className="text-[11px] text-slate-500">{sup.category || 'General Vendor'}</p>
                  </div>
                  <span
                    className={cn(
                      'rounded-full px-2 py-0.5 text-[10px] font-bold',
                      sup.supplier_type === 'subcontractor'
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-blue-100 text-blue-800'
                    )}
                  >
                    {sup.supplier_type === 'subcontractor' ? 'Sewer' : sup.supplier_type.replace('_', ' ')}
                  </span>
                </div>
                {sup.notes && <p className="text-xs text-slate-600 line-clamp-2">{sup.notes}</p>}
                <div className="flex items-center justify-between border-t border-slate-100 pt-2.5 text-[11px] text-slate-500">
                  <span>Terms: <strong className="text-slate-700">{sup.payment_terms || 'COD'}</strong></span>
                  <button
                    type="button"
                    onClick={() =>
                      openCreateModal(
                        sup.supplier_type === 'subcontractor' ? 'subcontractor_job' : 'inventory_restock',
                        sup
                      )
                    }
                    className="rounded-lg bg-indigo-50 px-2.5 py-1 font-bold text-indigo-700 hover:bg-indigo-100"
                  >
                    + New {sup.supplier_type === 'subcontractor' ? 'Job PO' : 'PO'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Create PO Modal */}
      {createPoOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 overflow-y-auto" onClick={() => setCreatePoOpen(false)}>
          <div className="my-6 w-full max-w-2xl rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-5 py-4">
              <h2 className="text-base font-extrabold text-slate-900">
                {poType === 'subcontractor_job' ? 'Create Subcontractor / Sewer Payout PO' : 'Create Purchase Order'}
              </h2>
              <button type="button" onClick={() => setCreatePoOpen(false)} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200">
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSavePO} className="p-5 space-y-4 max-h-[82vh] overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">PO Type</label>
                  <select
                    value={poType}
                    onChange={(e) => setPoType(e.target.value as PurchaseOrderType)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 bg-white"
                  >
                    <option value="inventory_restock">Inventory Restock</option>
                    <option value="subcontractor_job">Sewer / Subcon Work</option>
                    <option value="supplies_expense">Shop Supplies &amp; Inks</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Directory Vendor / Sewer</label>
                  <SearchableSelect
                    value={poSupplierId}
                    onChange={handleSelectSupplier}
                    emptyOptionValue=""
                    emptyOptionLabel="-- Custom / Manual --"
                    placeholder="-- Custom / Manual --"
                    searchPlaceholder="Search supplier or sewer…"
                    compact
                    buttonClassName="rounded-xl border-slate-300 py-2"
                    options={suppliers.map((s) => ({
                      value: s.id,
                      label: s.name,
                      badge: s.supplier_type === 'subcontractor' ? 'Sewer' : 'Supplier',
                      searchText: `${s.name} ${s.supplier_type}`,
                    }))}
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Receiving Branch</label>
                  <select
                    value={poBranch}
                    onChange={(e) => setPoBranch(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 bg-white"
                  >
                    <option value="dagupan_main">JAPA Dagupan (Main Branch)</option>
                    <option value="manila_branch">JAPA Manila Hub</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 mb-1">Supplier / Sewer Payee Name *</label>
                  <input
                    type="text"
                    required
                    value={poSupplierName}
                    onChange={(e) => setPoSupplierName(e.target.value)}
                    placeholder="e.g. Sewer Somera or Quaff PH"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Expected Arrival</label>
                  <input
                    type="date"
                    value={poExpectedDate}
                    onChange={(e) => setPoExpectedDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900"
                  />
                </div>
              </div>

              <ShippingVehiclePicker
                compact
                label="Inbound Delivery / Dispatch Vehicle"
                value={poVehicle}
                onChange={setPoVehicle}
              />

              {/* Line Items */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-slate-700">Items / Piece-Rate Work</span>
                  <button
                    type="button"
                    onClick={() =>
                      setPoItems((prev) => [
                        ...prev,
                        { id: String(Date.now()), product_id: '', sku: '', item_name: '', quantity_ordered: 10, unit_cost: 0 },
                      ])
                    }
                    className="rounded-lg bg-white border border-slate-200 px-2.5 py-1 text-[11px] font-bold text-indigo-700 hover:bg-slate-50"
                  >
                    + Add Line
                  </button>
                </div>
                {poItems.map((it, idx) => (
                  <div key={it.id} className="grid grid-cols-12 gap-2 items-center bg-white p-2 rounded-lg border border-slate-200">
                    <SearchableSelect
                      value={it.product_id}
                      onChange={(selectedId) => {
                        const prod = catalog.find((p) => p.id === selectedId)
                        setPoItems((prev) =>
                          prev.map((row, i) =>
                            i === idx
                              ? {
                                  ...row,
                                  product_id: prod?.id || '',
                                  sku: prod?.sku || '',
                                  item_name: prod?.item_name || row.item_name,
                                  unit_cost: prod?.cost_price ? Number(prod.cost_price) : row.unit_cost,
                                }
                              : row
                          )
                        )
                      }}
                      emptyOptionValue=""
                      emptyOptionLabel="(Custom item / piece rate)"
                      placeholder="(Custom item / piece rate)"
                      searchPlaceholder="Search SKU or supply item…"
                      compact
                      className="col-span-5"
                      buttonClassName="rounded-md border-slate-200 px-2 py-1 text-[11px]"
                      options={catalog.map((p) => ({
                        value: p.id,
                        label: p.item_name,
                        sublabel: p.sku || undefined,
                        badge: p.cost_price ? `₱${Number(p.cost_price).toLocaleString()}` : undefined,
                        searchText: `${p.sku || ''} ${p.item_name}`,
                      }))}
                    />
                    <input
                      type="text"
                      placeholder="Item or service description..."
                      value={it.item_name}
                      onChange={(e) =>
                        setPoItems((prev) => prev.map((r, i) => (i === idx ? { ...r, item_name: e.target.value } : r)))
                      }
                      className="col-span-3 rounded-md border border-slate-200 px-2 py-1 text-[11px]"
                    />
                    <input
                      type="number"
                      min="1"
                      placeholder="Qty"
                      value={it.quantity_ordered}
                      onChange={(e) =>
                        setPoItems((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, quantity_ordered: Math.max(1, parseInt(e.target.value) || 1) } : r))
                        )
                      }
                      className="col-span-1 rounded-md border border-slate-200 px-1.5 py-1 text-[11px] text-center"
                    />
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      placeholder="Cost ₱"
                      value={it.unit_cost}
                      onChange={(e) =>
                        setPoItems((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, unit_cost: parseFloat(e.target.value) || 0 } : r))
                        )
                      }
                      className="col-span-2 rounded-md border border-slate-200 px-2 py-1 text-[11px] text-right"
                    />
                    <button
                      type="button"
                      disabled={poItems.length === 1}
                      onClick={() => setPoItems((prev) => prev.filter((_, i) => i !== idx))}
                      className="col-span-1 text-slate-400 hover:text-rose-600 disabled:opacity-30 flex justify-center"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Courier / Freight Fee (₱)</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={poShippingFee}
                    onChange={(e) => setPoShippingFee(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Waybill / Notes</label>
                  <input
                    type="text"
                    value={poNotes}
                    onChange={(e) => setPoNotes(e.target.value)}
                    placeholder="e.g. Victory Liner Dagupan or IPSJ batch"
                    className="w-full rounded-xl border border-slate-300 px-3 py-1.5 text-xs"
                  />
                </div>
                <div className="rounded-xl bg-indigo-50 border border-indigo-200 px-3 py-2 text-right">
                  <span className="text-[10px] font-bold uppercase text-indigo-700">PO Total Payable</span>
                  <p className="text-base font-black text-indigo-900">{PHP(poTotal)}</p>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button type="button" onClick={() => setCreatePoOpen(false)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600">
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingPo}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  {savingPo && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>Save Purchase Order</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Receive & Settle PO Modal */}
      {receivePo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4" onClick={() => setReceivePo(null)}>
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-5 py-4">
              <div>
                <h2 className="text-sm font-extrabold text-slate-900">Receive Goods &amp; Settle Payment</h2>
                <p className="text-[11px] font-mono text-slate-500">{receivePo.po_number} · {receivePo.supplier_name}</p>
              </div>
              <button type="button" onClick={() => setReceivePo(null)} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200">
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleConfirmReceive} className="p-5 space-y-4">
              <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs space-y-1">
                <div className="flex justify-between">
                  <span className="text-slate-600">Total PO Amount</span>
                  <span className="font-bold text-slate-900">{PHP(Number(receivePo.total_amount))}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Already Paid</span>
                  <span className="font-bold text-emerald-700">{PHP(Number(receivePo.amount_paid || 0))}</span>
                </div>
                <div className="flex justify-between border-t border-amber-200 pt-1">
                  <span className="font-extrabold text-amber-900">Remaining Balance</span>
                  <span className="font-black text-rose-700">
                    {PHP(Math.max(0, Number(receivePo.total_amount) - Number(receivePo.amount_paid || 0)))}
                  </span>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-bold text-slate-700">Pay Now Amount (₱)</label>
                  <button
                    type="button"
                    onClick={() => setPayNowInput('0')}
                    className="text-[10px] font-bold text-slate-500 hover:underline"
                  >
                    Receive Unpaid (Credit)
                  </button>
                </div>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={payNowInput}
                  onChange={(e) => setPayNowInput(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-lg font-black text-slate-900"
                />
              </div>

              <div className="grid grid-cols-3 gap-2">
                {[
                  { id: 'cash', label: 'Cash Drawer', icon: Banknote },
                  { id: 'gcash', label: 'GCash', icon: Smartphone },
                  { id: 'bank_transfer', label: 'Bank (BDO)', icon: Landmark },
                ].map((m) => {
                  const Icon = m.icon
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setPayMethod(m.id as typeof payMethod)}
                      className={cn(
                        'flex flex-col items-center gap-1 rounded-xl border p-2 text-[11px] font-bold transition',
                        payMethod === m.id
                          ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      )}
                    >
                      <Icon className="h-4 w-4" />
                      <span>{m.label}</span>
                    </button>
                  )
                })}
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Received / Paid By</label>
                <input
                  type="text"
                  value={receiverName}
                  onChange={(e) => setReceiverName(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button type="button" onClick={() => setReceivePo(null)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600">
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={receiving}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  {receiving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <PackageCheck className="h-3.5 w-3.5" />}
                  <span>Confirm Stock-In &amp; Settlement</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Supplier / Sewer Modal */}
      {supplierModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4" onClick={() => setSupplierModalOpen(false)}>
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-5 py-4">
              <h2 className="text-sm font-extrabold text-slate-900">Add Supplier or Subcontractor Sewer</h2>
              <button type="button" onClick={() => setSupplierModalOpen(false)} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200">
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSaveSupplier} className="p-5 space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Vendor / Sewer Name *</label>
                <input
                  type="text"
                  required
                  value={supName}
                  onChange={(e) => setSupName(e.target.value)}
                  placeholder="e.g. Sewer Ate Liza or Cuyapo Ink Supply"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Type</label>
                  <select
                    value={supType}
                    onChange={(e) => setSupType(e.target.value as SupplierType)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white"
                  >
                    <option value="material_supplier">Material Supplier</option>
                    <option value="subcontractor">Sewer / Subcontractor</option>
                    <option value="courier">Courier / Logistics</option>
                    <option value="both">Both</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Payment Terms</label>
                  <input
                    type="text"
                    value={supTerms}
                    onChange={(e) => setSupTerms(e.target.value)}
                    placeholder="COD / Piece-Rate / Net 15"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Category</label>
                  <input
                    type="text"
                    value={supCategory}
                    onChange={(e) => setSupCategory(e.target.value)}
                    placeholder="Sewing, Sublimation, Vinyl"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Phone #</label>
                  <input
                    type="text"
                    value={supPhone}
                    onChange={(e) => setSupPhone(e.target.value)}
                    placeholder="0917..."
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Notes</label>
                <textarea
                  rows={2}
                  value={supNotes}
                  onChange={(e) => setSupNotes(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button type="button" onClick={() => setSupplierModalOpen(false)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600">
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingSup}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700"
                >
                  {savingSup && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>Save Vendor</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
