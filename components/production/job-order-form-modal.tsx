'use client'

import { useState, useEffect, useMemo, useCallback } from 'react'
import {
  X,
  Layers,
  FileText,
  Calendar,
  User,
  Link as LinkIcon,
  AlertCircle,
  Loader2,
  Zap,
  MapPin,
  Shirt,
  Printer,
  Sparkles,
  Wrench,
  Scissors,
  Check,
  DollarSign,
  RefreshCw,
  ExternalLink,
  Unlink,
  TrendingUp,
  Store,
  Truck,
} from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { SalesOrder } from '@/types/sales'
import { JobOrder, JobStageStatus, JobPriority } from '@/types/production'
import { getLoyaltyBadge } from '@/components/pos/pos-customer-selector'
import ShippingVehiclePicker from '@/components/ui/shipping-vehicle-picker'
import SearchableSelect from '@/components/ui/searchable-select'
import {
  resolveCanonicalJobStage,
  stripTransitMarker,
  withTransitMarker,
  recordJobClaimedTimestamp,
  isJobDeliveryOrder,
} from '@/lib/production-stage-utils'
import { cn } from '@/lib/utils'

interface JobOrderFormModalProps {
  isOpen: boolean
  onClose: () => void
  onSuccess: (savedJob: JobOrder, isEdit?: boolean) => void
  salesOrders: SalesOrder[]
  defaultBranch?: string
  preselectedOrderId?: string | null
  jobToEdit?: JobOrder | null
  linkedOrderIds?: string[]
}

const PRINT_AREAS = [
  {
    id: 'Sublimation & Apparel',
    label: 'Sublimation & Jerseys',
    hint: 'Full subli, uniforms, drifit',
    icon: Shirt,
    activeClass: 'border-emerald-500 bg-emerald-50 text-emerald-900 ring-2 ring-emerald-200',
    iconColor: 'text-emerald-600',
  },
  {
    id: 'Large Format Printing',
    label: 'Tarpaulin & Vinyl',
    hint: 'Banners, stickers, KYC/PPF',
    icon: Printer,
    activeClass: 'border-blue-500 bg-blue-50 text-blue-900 ring-2 ring-blue-200',
    iconColor: 'text-blue-600',
  },
  {
    id: 'Digital Press',
    label: 'Digital Press & Mugs',
    hint: 'Subli mugs, cards, flyers',
    icon: Sparkles,
    activeClass: 'border-indigo-500 bg-indigo-50 text-indigo-900 ring-2 ring-indigo-200',
    iconColor: 'text-indigo-600',
  },
  {
    id: 'Signage Fabrication',
    label: 'Signage & Acrylic',
    hint: 'Panaflex, lightbox, decals',
    icon: Wrench,
    activeClass: 'border-amber-500 bg-amber-50 text-amber-900 ring-2 ring-amber-200',
    iconColor: 'text-amber-600',
  },
  {
    id: 'Finishing & Lamination',
    label: 'Sewing & Finishing',
    hint: 'Cut & sew, eyelets, heat press & packing',
    icon: Scissors,
    activeClass: 'border-rose-500 bg-rose-50 text-rose-900 ring-2 ring-rose-200',
    iconColor: 'text-rose-600',
  },
]

const AREA_SPEC_PRESETS: Record<string, string[]> = {
  'Sublimation & Apparel': [
    'Full Sublimation Jersey Set (Polydex 200GSM · Heat Press)',
    'Upper Jersey Only (Drifit Breathable)',
    'Sublimation T-Shirt / Polo Collar Print',
    'Includes Player Names, Sizes & Numbers List',
  ],
  'Large Format Printing': [
    'Tarpaulin Print w/ 4 Corner Eyelets & Hem Fold',
    'Tarpaulin Clean Cut (No Eyelets)',
    'Vinyl Sticker Print + Cold Lamination Cut',
    'Pull-up Banner / X-Stand Graphic',
  ],
  'Digital Press': [
    'Sublimation Mugs Printed Full Wrap Boxed',
    'PVC ID & Lanyard Full Sublimation Batch',
    'Calling Cards / Flyers Back-to-Back',
    'DTF Transfer Sheet + Heat Press',
  ],
  'Signage Fabrication': [
    'Panaflex Lightbox Print + Aluminum Frame',
    'Sintra Board 3mm/5mm Mounted Print',
    'Acrylic Laser Cut + Sticker Mount',
    'Reflective / Outdoor Decal Signage',
  ],
  'Finishing & Lamination': [
    'Cut & Sew Bulk Polo / Uniform Batch (Dagupan Sewers)',
    'Heat Press Transfer & Polybag Folding',
    'Eyelets, Rope Hemming & QC Packaging Check',
    'Rush Finishing & Counter Pickup Prep',
  ],
}

const STAFF_PRESETS = [
  'JAPA Pearly',
  'JAPA Lanie',
  'Somera (Sewer)',
  'Ate Liza (Sewer)',
  'Daisy (Sewer)',
  'Shop Print Team A',
]

const STAGE_LABELS: Record<JobStageStatus, string> = {
  Queued: '1. Queued',
  Pending: '1. Queued',
  Pre_Press: '2. Pre-Press / Film',
  Printing: '3. Printing',
  In_Production: '3. Printing',
  Finishing: '4. Sewing / Cut',
  Quality_Check: '5. QC Check',
  Ready: '6. Ready Pickup',
  Ready_For_Pickup: '6. Ready Pickup',
  Out_For_Delivery: '7. Out for Delivery',
  Done: '8. Claimed / Delivered',
  Completed: '8. Claimed / Delivered',
  Cancelled: 'Voided',
}

function generateTicketCode(): string {
  const datePart = new Date().toISOString().slice(2, 7).replace('-', '')
  const randPart = Math.floor(1000 + Math.random() * 9000)
  return `JO-${datePart}-${randPart}`
}

export default function JobOrderFormModal({
  isOpen,
  onClose,
  onSuccess,
  salesOrders,
  defaultBranch = 'dagupan_main',
  preselectedOrderId = null,
  jobToEdit = null,
  linkedOrderIds = [],
}: JobOrderFormModalProps) {
  const [jobNumber, setJobNumber] = useState('')
  const [salesOrderId, setSalesOrderId] = useState('')
  const [branchId, setBranchId] = useState(defaultBranch)
  const [priority, setPriority] = useState<JobPriority>('Normal')
  const [productionArea, setProductionArea] = useState('Sublimation & Apparel')
  const [assignedOperator, setAssignedOperator] = useState('JAPA Pearly')
  const [specifications, setSpecifications] = useState('')
  const [notes, setNotes] = useState('')
  const [stageStatus, setStageStatus] = useState<JobStageStatus>('Queued')
  const [deadline, setDeadline] = useState('')
  const [artworkUrl, setArtworkUrl] = useState('')
  const [materialCost, setMaterialCost] = useState('')
  const [sewerCost, setSewerCost] = useState('')
  const [dispatchVehicle, setDispatchVehicle] = useState('')
  const [releaseMode, setReleaseMode] = useState<'pickup' | 'delivery'>('pickup')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const linkedOrderSet = useMemo(() => new Set(linkedOrderIds), [linkedOrderIds])

  const salesOrderOptions = useMemo(() => {
    const activeOrders = salesOrders.filter((so) => {
      const ordNo = (so.order_number || '').toUpperCase()
      return (
        !ordNo.startsWith('CSV-OCT26-') &&
        !ordNo.startsWith('XLSX-OCT26-') &&
        !ordNo.startsWith('CSV-NOV26-') &&
        !ordNo.startsWith('XLSX-NOV26-')
      )
    })

    const sorted = [...activeOrders].sort((a, b) => {
      const aLinked = linkedOrderSet.has(a.id) ? 1 : 0
      const bLinked = linkedOrderSet.has(b.id) ? 1 : 0
      return aLinked - bLinked
    })

    return sorted.map((so) => {
      const isAlreadyLinked = linkedOrderSet.has(so.id) && so.id !== jobToEdit?.sales_order_id
      const customerName = so.customers?.name || so.recipient_name || 'Walk-in'
      const itemSummary =
        so.items && so.items.length > 0
          ? so.items.map((i) => `${i.quantity}x ${i.item_name}`).join(', ')
          : so.customer_notes || undefined
      return {
        value: so.id,
        label: `${so.order_number} · ${customerName}`,
        sublabel: itemSummary,
        badge: isAlreadyLinked
          ? `Linked · ₱${Number(so.total_amount || 0).toLocaleString()}`
          : `₱${Number(so.total_amount || 0).toLocaleString()}`,
        searchText: `${so.order_number} ${so.tracking_number || ''} ${customerName} ${so.customer_notes || ''} ${itemSummary || ''}`,
      }
    })
  }, [salesOrders, linkedOrderSet, jobToEdit?.sales_order_id])

  const applyOrderSelection = useCallback(
    (soId: string) => {
      setSalesOrderId(soId)
      if (!soId) return
      const selectedSO = salesOrders.find((so) => so.id === soId)
      if (!selectedSO) return

      setBranchId(
        selectedSO.branch?.toLowerCase().includes('manila') ? 'manila_branch' : 'dagupan_main'
      )
      if (selectedSO.pickup_date) setDeadline(selectedSO.pickup_date.split('T')[0])
      const isOrderDelivery = Boolean(
        selectedSO.dispatch_vehicle ||
          selectedSO.fulfillment_type === 'delivery' ||
          selectedSO.fulfillment_status === 'out_for_delivery' ||
          selectedSO.fulfillment_status === 'pending_dispatch'
      )
      setReleaseMode(isOrderDelivery ? 'delivery' : 'pickup')
      setDispatchVehicle(isOrderDelivery ? selectedSO.dispatch_vehicle || 'motorcycle' : '')

      if (selectedSO.items && selectedSO.items.length > 0) {
        const itemsText = selectedSO.items
          .map((it) => `${it.quantity}× ${it.item_name}`)
          .join(' · ')
        setSpecifications(itemsText)
        const upper = itemsText.toUpperCase()
        if (
          upper.includes('SUBLI') ||
          upper.includes('DRIFIT') ||
          upper.includes('POLYDEX') ||
          upper.includes('JERSEY') ||
          upper.includes('UNIFORM')
        ) {
          setProductionArea('Sublimation & Apparel')
        } else if (
          upper.includes('TARP') ||
          upper.includes('VINYL') ||
          upper.includes('KYO') ||
          upper.includes('PPF')
        ) {
          setProductionArea('Large Format Printing')
        } else if (upper.includes('MUG') || upper.includes('PVC') || upper.includes('LANYARD')) {
          setProductionArea('Digital Press')
        } else if (upper.includes('SIGN') || upper.includes('ACRYLIC') || upper.includes('SINTRA')) {
          setProductionArea('Signage Fabrication')
        }
      } else if (selectedSO.customer_notes) {
        setSpecifications(selectedSO.customer_notes)
      }

      if (selectedSO.customer_notes) {
        setNotes(selectedSO.customer_notes)
      }
    },
    [salesOrders]
  )

  useEffect(() => {
    if (!isOpen) return
    setErrorMessage(null)

    if (jobToEdit) {
      setJobNumber(jobToEdit.job_number)
      setSalesOrderId(jobToEdit.sales_order_id || '')
      setBranchId(jobToEdit.branch_id || defaultBranch)
      setPriority((jobToEdit.priority as JobPriority) || 'Normal')
      setProductionArea(jobToEdit.production_area || 'Sublimation & Apparel')
      setAssignedOperator(jobToEdit.assigned_operator || 'JAPA Pearly')
      setSpecifications(jobToEdit.specifications || '')
      setNotes(stripTransitMarker(jobToEdit.notes))
      setStageStatus(resolveCanonicalJobStage(jobToEdit))

      setDeadline(jobToEdit.deadline ? jobToEdit.deadline.split('T')[0] : '')
      setArtworkUrl(jobToEdit.artwork_url || '')
      setMaterialCost(jobToEdit.material_cost ? String(jobToEdit.material_cost) : '')
      setSewerCost(jobToEdit.sewer_cost ? String(jobToEdit.sewer_cost) : '')
      const editDelivery = isJobDeliveryOrder(jobToEdit)
      setReleaseMode(editDelivery ? 'delivery' : 'pickup')
      setDispatchVehicle(
        jobToEdit.dispatch_vehicle ||
          (editDelivery ? jobToEdit.sales_orders?.dispatch_vehicle || 'motorcycle' : '')
      )
      return
    }

    setJobNumber(generateTicketCode())
    const defaultDate = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000)
    setDeadline(defaultDate.toISOString().split('T')[0])
    setBranchId(defaultBranch)
    setPriority('Normal')
    setProductionArea('Sublimation & Apparel')
    setAssignedOperator('JAPA Pearly')
    setStageStatus('Queued')
    setMaterialCost('')
    setSewerCost('')
    setDispatchVehicle('')
    setReleaseMode('pickup')
    setArtworkUrl('')
    setSpecifications('')
    setNotes('')

    if (preselectedOrderId) {
      applyOrderSelection(preselectedOrderId)
    } else {
      setSalesOrderId('')
    }
  }, [isOpen, defaultBranch, preselectedOrderId, jobToEdit, applyOrderSelection])

  useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting) {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, isSubmitting, onClose])

  if (!isOpen) return null

  const setDeadlineDaysFromNow = (days: number) => {
    const dt = new Date(Date.now() + days * 24 * 60 * 60 * 1000)
    setDeadline(dt.toISOString().split('T')[0])
  }

  const handleAppendSpec = (preset: string) => {
    setSpecifications((prev) => {
      if (!prev.trim()) return preset
      if (prev.includes(preset)) return prev
      return `${prev}\n${preset}`
    })
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMessage(null)

    if (!jobNumber.trim()) {
      setErrorMessage('Job ticket number is required.')
      return
    }

    setIsSubmitting(true)
    try {
      const supabase = createClient()
      const matCost = parseFloat(materialCost) || 0
      const sewCost = parseFloat(sewerCost) || 0

      const isTransit = releaseMode === 'delivery' && stageStatus === 'Out_For_Delivery'
      const dbStage: JobStageStatus = isTransit
        ? 'Ready'
        : releaseMode === 'pickup' && stageStatus === 'Out_For_Delivery'
        ? 'Ready'
        : stageStatus
      const linkedSO = salesOrders.find((so) => so.id === salesOrderId) || null
      const isDelivery = releaseMode === 'delivery' || isTransit

      const payload = {
        job_number: jobNumber.trim(),
        sales_order_id: salesOrderId || null,
        branch_id: branchId,
        priority,
        production_area: productionArea || 'Sublimation & Apparel',
        assigned_operator: assignedOperator.trim() || null,
        specifications: specifications.trim() || null,
        notes: withTransitMarker(notes, isTransit),
        stage_status: dbStage,
        deadline: deadline || null,
        artwork_url: artworkUrl.trim() || null,
        material_cost: matCost,
        sewer_cost: sewCost,
        estimated_cost: matCost + sewCost,
        dispatch_vehicle: releaseMode === 'delivery' ? dispatchVehicle || 'motorcycle' : null,
      }

      const res = jobToEdit
        ? await supabase
            .from('job_orders')
            .update(payload)
            .eq('id', jobToEdit.id)
            .select('*, sales_orders(*, customers(*))')
            .single()
        : await supabase
            .from('job_orders')
            .insert([payload])
            .select('*, sales_orders(*, customers(*))')
            .single()

      if (res.error) {
        if (res.error.code === '23505') {
          throw new Error(`A job ticket with number "${jobNumber}" already exists.`)
        }
        throw new Error(
          res.error.message || `Failed to ${jobToEdit ? 'update' : 'create'} job ticket.`
        )
      }

      const savedJob = res.data as JobOrder
      if (dbStage === 'Done' || dbStage === 'Completed') {
        recordJobClaimedTimestamp(savedJob.id)
      }

      if (payload.sales_order_id) {
        if (isTransit) {
          await supabase
            .from('sales_orders')
            .update({
              order_status: 'Ready',
              fulfillment_status: 'out_for_delivery',
              fulfillment_type: 'delivery',
              dispatch_vehicle: payload.dispatch_vehicle || linkedSO?.dispatch_vehicle || null,
            })
            .eq('id', payload.sales_order_id)
        } else if (dbStage === 'Ready') {
          await supabase
            .from('sales_orders')
            .update({
              order_status: 'Ready',
              fulfillment_type: isDelivery ? 'delivery' : 'pickup',
              fulfillment_status: isDelivery ? 'pending_dispatch' : 'ready_for_pickup',
              dispatch_vehicle: payload.dispatch_vehicle,
            })
            .eq('id', payload.sales_order_id)
        } else if (dbStage === 'Done') {
          await supabase
            .from('sales_orders')
            .update({
              order_status: 'Delivered',
              fulfillment_type: isDelivery ? 'delivery' : 'pickup',
              fulfillment_status: isDelivery ? 'delivered' : 'handed_over',
            })
            .eq('id', payload.sales_order_id)
        } else if (dbStage === 'Cancelled') {
          await supabase
            .from('sales_orders')
            .update({
              order_status: 'Pending',
              fulfillment_status: isDelivery ? 'pending_dispatch' : 'pending_staging',
            })
            .eq('id', payload.sales_order_id)
        } else if (['Pre_Press', 'Printing', 'Finishing', 'Quality_Check', 'Queued'].includes(dbStage)) {
          await supabase
            .from('sales_orders')
            .update({
              order_status: dbStage === 'Queued' ? 'Confirmed' : 'In_Production',
              fulfillment_type: isDelivery ? 'delivery' : 'pickup',
              fulfillment_status: isDelivery ? 'pending_dispatch' : 'pending_staging',
              dispatch_vehicle: payload.dispatch_vehicle,
            })
            .eq('id', payload.sales_order_id)
        }
      }

      onSuccess(savedJob, Boolean(jobToEdit))
      onClose()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'An unexpected error occurred.'
      setErrorMessage(msg)
    } finally {
      setIsSubmitting(false)
    }
  }

  const totalCost = (parseFloat(materialCost) || 0) + (parseFloat(sewerCost) || 0)
  const linkedOrder = salesOrders.find((so) => so.id === salesOrderId) || null
  const linkedCustomer = linkedOrder?.customers || null
  const linkedLoyalty = linkedCustomer
    ? getLoyaltyBadge(linkedCustomer.loyalty_tier, linkedCustomer.customer_type)
    : null
  const orderTotal = Number(linkedOrder?.total_amount || 0)
  const estimatedMargin = linkedOrder && orderTotal > 0 ? orderTotal - totalCost : null
  const estimatedMarginPct =
    estimatedMargin !== null && orderTotal > 0 ? Math.round((estimatedMargin / orderTotal) * 100) : null

  const activeSpecPresets =
    AREA_SPEC_PRESETS[productionArea] || AREA_SPEC_PRESETS['Sublimation & Apparel']
  const isArtworkValidUrl = /^https?:\/\//i.test(artworkUrl.trim())
  const todayIso = new Date().toISOString().split('T')[0]
  const isPastDeadline = Boolean(deadline && deadline < todayIso)

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-950/60 backdrop-blur-xs animate-in fade-in duration-150"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSubmitting) onClose()
      }}
    >
      <div
        className="relative w-full max-w-4xl max-h-[92vh] flex flex-col rounded-3xl bg-white shadow-2xl border border-slate-200 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Sticky Indigo Header + Live Ticket Badge Preview */}
        <div className="bg-gradient-to-r from-indigo-600 via-violet-600 to-blue-600 px-5 sm:px-6 py-4 text-white shrink-0">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-lg font-black tracking-tight">
                  {jobToEdit ? `Edit Job Ticket · ${jobToEdit.job_number}` : 'New Print Job Ticket'}
                </h2>
                <span className="rounded-full bg-white/20 px-2.5 py-0.5 text-[11px] font-bold backdrop-blur-xs">
                  {jobToEdit ? 'Editing Mode' : 'Fast Single-Screen Builder'}
                </span>
              </div>
              <p className="text-xs text-indigo-100 mt-0.5">
                {jobToEdit
                  ? 'Update workstation, specs, floor stage, deadline, or job costing at a glance.'
                  : 'Link a customer order, pick the workstation, verify specs, and dispatch straight to the print floor.'}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="rounded-xl p-1.5 text-indigo-100 hover:bg-white/15 hover:text-white transition"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Live Preview Pill Strip */}
          <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
            <span className="rounded-lg bg-white/15 border border-white/20 px-2 py-0.5 font-mono">
              {jobNumber || 'JO-PENDING'}
            </span>
            <span className="rounded-lg bg-white/15 border border-white/20 px-2 py-0.5">
              {branchId === 'manila_branch' ? 'Manila Hub' : 'Dagupan Main'}
            </span>
            <span className="rounded-lg bg-white/15 border border-white/20 px-2 py-0.5">
              {productionArea}
            </span>
            <span
              className={cn(
                'rounded-lg px-2 py-0.5 border',
                priority === 'Rush'
                  ? 'bg-rose-500 text-white border-rose-300'
                  : priority === 'High'
                  ? 'bg-amber-400 text-slate-900 border-amber-200'
                  : 'bg-white/15 text-white border-white/20'
              )}
            >
              {priority === 'Rush' ? '⚡ Rush' : `${priority} Priority`}
            </span>
            <span className="rounded-lg bg-emerald-400/20 border border-emerald-300/40 px-2 py-0.5 text-emerald-50">
              {STAGE_LABELS[stageStatus] || stageStatus}
            </span>
            <span
              className={cn(
                'rounded-lg px-2 py-0.5 border',
                releaseMode === 'delivery'
                  ? 'bg-pink-500/30 border-pink-200/50 text-white'
                  : 'bg-teal-400/25 border-teal-200/50 text-teal-50'
              )}
            >
              {releaseMode === 'delivery' ? '🚚 Delivery / Transit' : '🏪 Counter Pickup (Skips Transit)'}
            </span>
          </div>
        </div>

        {/* Scrollable Form */}
        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
          <div className="flex-1 overflow-y-auto p-5 sm:p-6 bg-slate-50/40 space-y-4">
            {errorMessage && (
              <div className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-800">
                <AlertCircle className="h-4 w-4 shrink-0 text-red-600 mt-0.5" />
                <div className="flex-1">
                  <p className="font-semibold">
                    {jobToEdit ? 'Unable to update ticket' : 'Unable to create ticket'}
                  </p>
                  <p className="mt-0.5">{errorMessage}</p>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* LEFT COLUMN: Customer Order Link, Workstation, Identity & Priority */}
              <div className="lg:col-span-6 space-y-4">
                {/* 1. Link Customer Sales Order */}
                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-black uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                      <FileText className="h-3.5 w-3.5 text-indigo-600" />
                      <span>Customer Order Link</span>
                    </label>
                    {linkedOrder && (
                      <button
                        type="button"
                        onClick={() => applyOrderSelection('')}
                        className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-500 hover:text-rose-600 transition"
                      >
                        <Unlink className="h-3 w-3" />
                        <span>Unlink</span>
                      </button>
                    )}
                  </div>

                  <SearchableSelect
                    value={salesOrderId}
                    onChange={applyOrderSelection}
                    emptyOptionValue=""
                    emptyOptionLabel="Standalone Print Ticket (No sales order linked)"
                    placeholder="Select order to auto-fill items & deadline…"
                    searchPlaceholder="Search SO#, tracking#, client, or print item…"
                    leadingIcon={<FileText className="h-4 w-4 text-slate-400" />}
                    options={salesOrderOptions}
                  />

                  {linkedOrder && (
                    <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-3 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs font-black text-slate-900 truncate">
                              {linkedCustomer?.name || linkedOrder.recipient_name || 'Walk-in Customer'}
                            </span>
                            {linkedLoyalty && (
                              <span
                                className={cn(
                                  'text-[10px] font-bold px-1.5 py-0.2 rounded-md border',
                                  linkedLoyalty.badgeClass
                                )}
                              >
                                {linkedLoyalty.label}
                              </span>
                            )}
                          </div>
                          {(linkedCustomer?.contact_number || linkedOrder.recipient_phone) && (
                            <p className="text-[11px] font-mono text-slate-600 mt-0.5">
                              {linkedCustomer?.contact_number || linkedOrder.recipient_phone}
                            </p>
                          )}
                        </div>

                        <div className="text-right shrink-0">
                          <span className="block text-xs font-black text-indigo-900 tabular-nums">
                            ₱{Number(linkedOrder.total_amount || 0).toLocaleString()}
                          </span>
                          <span
                            className={cn(
                              'inline-block text-[10px] font-bold px-1.5 py-0.2 rounded-full mt-0.5',
                              linkedOrder.payment_status === 'Paid'
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-amber-100 text-amber-800'
                            )}
                          >
                            {linkedOrder.payment_status}
                            {Number(linkedOrder.balance_due || 0) > 0
                              ? ` · Bal ₱${Number(linkedOrder.balance_due).toLocaleString()}`
                              : ''}
                          </span>
                        </div>
                      </div>

                      {linkedOrder.items && linkedOrder.items.length > 0 && (
                        <div className="flex flex-wrap gap-1 pt-1.5 border-t border-indigo-200/70">
                          {linkedOrder.items.slice(0, 4).map((it) => (
                            <span
                              key={it.id}
                              className="rounded-md bg-white border border-indigo-200 px-2 py-0.5 text-[10px] font-semibold text-indigo-900"
                            >
                              {it.quantity}× {it.item_name}
                            </span>
                          ))}
                          {linkedOrder.items.length > 4 && (
                            <span className="text-[10px] font-semibold text-indigo-700 px-1 py-0.5">
                              +{linkedOrder.items.length - 4} more
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* 2. Print Workstation */}
                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs space-y-2.5">
                  <label className="text-xs font-black uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                    <Layers className="h-3.5 w-3.5 text-indigo-600" />
                    <span>Print Workstation / Department</span>
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {PRINT_AREAS.map((area, idx) => {
                      const Icon = area.icon
                      const isSelected = productionArea === area.id
                      return (
                        <button
                          key={area.id}
                          type="button"
                          onClick={() => setProductionArea(area.id)}
                          className={cn(
                            'flex items-start gap-2.5 rounded-xl border p-2.5 text-left transition',
                            idx === PRINT_AREAS.length - 1 && 'sm:col-span-2',
                            isSelected
                              ? area.activeClass
                              : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                          )}
                        >
                          <Icon
                            className={cn(
                              'h-4 w-4 shrink-0 mt-0.5',
                              isSelected ? area.iconColor : 'text-slate-400'
                            )}
                          />
                          <div className="min-w-0">
                            <p className="text-xs font-bold leading-tight">{area.label}</p>
                            <p className="text-[10px] opacity-75 mt-0.5">{area.hint}</p>
                          </div>
                        </button>
                      )
                    })}
                  </div>
                </div>

                {/* 3. Ticket Number, Facility & Priority */}
                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs space-y-3.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1.5">
                        Job Ticket # <span className="text-rose-500">*</span>
                      </label>
                      <div className="flex items-center gap-1.5">
                        <div className="relative flex-1">
                          <Layers className="absolute left-3 top-2.5 h-4 w-4 text-indigo-500" />
                          <input
                            type="text"
                            required
                            value={jobNumber}
                            onChange={(e) => setJobNumber(e.target.value)}
                            className="w-full rounded-xl border border-slate-300 py-2 pl-9 pr-3 text-xs font-mono font-bold text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
                          />
                        </div>
                        {!jobToEdit && (
                          <button
                            type="button"
                            onClick={() => setJobNumber(generateTicketCode())}
                            title="Generate a fresh ticket number"
                            className="rounded-xl border border-slate-200 bg-slate-50 p-2 text-slate-600 hover:bg-indigo-50 hover:text-indigo-700 transition"
                          >
                            <RefreshCw className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1.5">
                        Store Facility
                      </label>
                      <div className="grid grid-cols-2 gap-1.5">
                        {[
                          { id: 'dagupan_main', label: 'Dagupan' },
                          { id: 'manila_branch', label: 'Manila Hub' },
                        ].map((b) => (
                          <button
                            key={b.id}
                            type="button"
                            onClick={() => setBranchId(b.id)}
                            className={cn(
                              'flex items-center justify-center gap-1 rounded-xl border py-2 px-2 text-xs font-bold transition',
                              branchId === b.id
                                ? 'border-emerald-500 bg-emerald-50 text-emerald-800 shadow-2xs'
                                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                            )}
                          >
                            <MapPin className="h-3.5 w-3.5 shrink-0" />
                            <span>{b.label}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">
                      Priority Level
                    </label>
                    <div className="grid grid-cols-4 gap-2">
                      {(['Low', 'Normal', 'High', 'Rush'] as JobPriority[]).map((p) => {
                        const isSelected = priority === p
                        const activeClass =
                          p === 'Rush'
                            ? 'bg-rose-600 text-white border-rose-700 shadow-xs'
                            : p === 'High'
                            ? 'bg-amber-500 text-white border-amber-600 shadow-xs'
                            : p === 'Low'
                            ? 'bg-slate-700 text-white border-slate-800 shadow-xs'
                            : 'bg-indigo-600 text-white border-indigo-700 shadow-xs'

                        return (
                          <button
                            key={p}
                            type="button"
                            onClick={() => setPriority(p)}
                            className={cn(
                              'flex items-center justify-center gap-1 py-2 px-2.5 text-xs font-bold rounded-xl border transition',
                              isSelected
                                ? activeClass
                                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                            )}
                          >
                            {p === 'Rush' && <Zap className="h-3.5 w-3.5" />}
                            <span>{p}</span>
                          </button>
                        )
                      })}
                    </div>
                  </div>
                </div>
              </div>

              {/* RIGHT COLUMN: Print Specs, Operator, Artwork, Schedule & Costing */}
              <div className="lg:col-span-6 space-y-4">
                {/* 4. Print Specs & Operator */}
                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs space-y-3.5">
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="text-xs font-black uppercase tracking-wider text-slate-700">
                        Print Specifications &amp; Finishing
                      </label>
                      {specifications.trim() && (
                        <button
                          type="button"
                          onClick={() => setSpecifications('')}
                          className="text-[11px] font-bold text-slate-400 hover:text-rose-600 transition"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1.5 mb-2">
                      {activeSpecPresets.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => handleAppendSpec(preset)}
                          className="rounded-lg border border-indigo-200 bg-indigo-50/70 px-2 py-1 text-[10px] font-semibold text-indigo-800 hover:bg-indigo-100 transition"
                        >
                          + {preset.split('(')[0].trim()}
                        </button>
                      ))}
                    </div>
                    <textarea
                      rows={3}
                      value={specifications}
                      onChange={(e) => setSpecifications(e.target.value)}
                      placeholder="Size, GSM/material, quantities, eyelets, colors, or sewing notes…"
                      className="w-full rounded-xl border border-slate-300 p-3 text-xs text-slate-900 placeholder-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100 resize-y leading-relaxed"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">
                      Assign Operator / Sewer
                    </label>
                    <div className="flex flex-wrap gap-1.5 mb-2">
                      {STAFF_PRESETS.map((st) => (
                        <button
                          key={st}
                          type="button"
                          onClick={() => setAssignedOperator(st)}
                          className={cn(
                            'rounded-lg border px-2 py-1 text-[11px] font-bold transition',
                            assignedOperator === st
                              ? 'bg-emerald-600 text-white border-emerald-700 shadow-2xs'
                              : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                          )}
                        >
                          {st}
                        </button>
                      ))}
                    </div>
                    <div className="relative">
                      <User className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                      <input
                        type="text"
                        value={assignedOperator}
                        onChange={(e) => setAssignedOperator(e.target.value)}
                        placeholder="Or type custom operator / sewer name…"
                        className="w-full rounded-xl border border-slate-300 py-2 pl-9 pr-3 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-xs font-bold text-slate-700">
                          Artwork Proof Link
                        </label>
                        {isArtworkValidUrl && (
                          <a
                            href={artworkUrl.trim()}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-0.5 text-[11px] font-bold text-indigo-600 hover:underline"
                          >
                            Open <ExternalLink className="h-2.5 w-2.5" />
                          </a>
                        )}
                      </div>
                      <div className="relative">
                        <LinkIcon className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                        <input
                          type="url"
                          value={artworkUrl}
                          onChange={(e) => setArtworkUrl(e.target.value)}
                          placeholder="https://drive.google.com/..."
                          className="w-full rounded-xl border border-slate-300 py-2 pl-9 pr-3 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Special Shop Notes
                      </label>
                      <input
                        type="text"
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        placeholder="e.g. Rush pickup 4PM, extra dark print"
                        className="w-full rounded-xl border border-slate-300 py-2 px-3 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
                      />
                    </div>
                  </div>
                </div>

                {/* 5. Schedule, Stage, Costing & Delivery Vehicle */}
                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs space-y-3.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-xs font-bold text-slate-700">
                          Target Due Date
                        </label>
                        {isPastDeadline && (
                          <span className="text-[10px] font-bold text-rose-600">Past date</span>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-1 mb-1.5">
                        {[
                          { label: 'Today', days: 0 },
                          { label: 'Tomorrow', days: 1 },
                          { label: '+2d', days: 2 },
                          { label: '+5d', days: 5 },
                        ].map((d) => (
                          <button
                            key={d.label}
                            type="button"
                            onClick={() => setDeadlineDaysFromNow(d.days)}
                            className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-bold text-slate-700 hover:bg-indigo-50 hover:text-indigo-700 transition"
                          >
                            {d.label}
                          </button>
                        ))}
                      </div>
                      <div className="relative">
                        <Calendar className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                        <input
                          type="date"
                          value={deadline}
                          onChange={(e) => setDeadline(e.target.value)}
                          className="w-full rounded-xl border border-slate-300 py-2 pl-9 pr-3 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="flex flex-col justify-end">
                      <label className="block text-xs font-bold text-slate-700 mb-1.5">
                        Shop Floor Stage
                      </label>
                      <select
                        value={stageStatus}
                        onChange={(e) => {
                          const val = e.target.value as JobStageStatus
                          setStageStatus(val)
                          if (val === 'Out_For_Delivery') {
                            setReleaseMode('delivery')
                            setDispatchVehicle((v) => v || 'motorcycle')
                          }
                        }}
                        className="w-full rounded-xl border border-slate-300 py-2 px-3 text-xs font-bold text-slate-900 bg-white focus:border-indigo-500 focus:outline-none"
                      >
                        <option value="Queued">1. Queued (Intake)</option>
                        <option value="Pre_Press">2. Pre-Press / Film</option>
                        <option value="Printing">3. Printing / Heat Press</option>
                        <option value="Finishing">4. Sewing &amp; Cut</option>
                        <option value="Quality_Check">5. QC Check</option>
                        <option value="Ready">6. Ready for Pickup / Pack</option>
                        <option value="Out_For_Delivery">
                          7. Out for Delivery {releaseMode === 'pickup' ? '(Switches to Delivery)' : '/ Transit'}
                        </option>
                        {jobToEdit && <option value="Done">8. Claimed / Delivered</option>}
                        {jobToEdit && <option value="Cancelled">Voided / Cancelled</option>}
                      </select>
                    </div>
                  </div>

                  {/* Costing & Margin Preview */}
                  <div className="rounded-2xl border border-indigo-200 bg-indigo-50/50 p-3 space-y-2.5">
                    <div className="grid grid-cols-3 gap-2.5">
                      <div>
                        <label className="block text-[10px] font-bold text-slate-700 mb-1">
                          Material Cost (₱)
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={materialCost}
                          onChange={(e) => setMaterialCost(e.target.value)}
                          placeholder="0.00"
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-700 mb-1">
                          Sewer Cost (₱)
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={sewerCost}
                          onChange={(e) => setSewerCost(e.target.value)}
                          placeholder="0.00"
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-700 mb-1">
                          Total Est. Cost
                        </label>
                        <div className="flex items-center gap-1 rounded-lg border border-indigo-300 bg-white px-2.5 py-1.5 text-xs font-black text-indigo-800 tabular-nums">
                          <DollarSign className="h-3.5 w-3.5 text-indigo-600 shrink-0" />
                          <span>₱{totalCost.toLocaleString('en-PH', { minimumFractionDigits: 2 })}</span>
                        </div>
                      </div>
                    </div>

                    {estimatedMargin !== null && (
                      <div
                        className={cn(
                          'flex items-center justify-between rounded-xl px-3 py-1.5 text-[11px] font-bold border',
                          estimatedMargin >= 0
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                            : 'bg-rose-50 border-rose-200 text-rose-800'
                        )}
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <TrendingUp className="h-3.5 w-3.5" />
                          Est. Job Margin vs Order (₱{orderTotal.toLocaleString()})
                        </span>
                        <span className="tabular-nums font-black">
                          {estimatedMargin >= 0 ? '+' : ''}₱{estimatedMargin.toLocaleString('en-PH', { minimumFractionDigits: 2 })}{' '}
                          ({estimatedMarginPct}%)
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Smart Release Flow Toggle: Store Pickup vs Delivery / Transit */}
                  <div className="space-y-3">
                    <div>
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                        Handoff Method (Stage 6 → 7 / 8)
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setReleaseMode('pickup')
                            setDispatchVehicle('')
                            if (stageStatus === 'Out_For_Delivery') setStageStatus('Ready')
                          }}
                          className={cn(
                            'flex items-center gap-2 rounded-xl border p-2.5 text-left transition',
                            releaseMode === 'pickup'
                              ? 'border-teal-500 bg-teal-50 text-teal-900 ring-2 ring-teal-200 shadow-2xs'
                              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                          )}
                        >
                          <Store className={cn('h-4 w-4 shrink-0', releaseMode === 'pickup' ? 'text-teal-600' : 'text-slate-400')} />
                          <div className="min-w-0">
                            <p className="text-xs font-black leading-tight">Store Pickup</p>
                            <p className="text-[10px] opacity-75 truncate">Skips Stage 7 Transit</p>
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setReleaseMode('delivery')
                            setDispatchVehicle((prev) => prev || 'motorcycle')
                          }}
                          className={cn(
                            'flex items-center gap-2 rounded-xl border p-2.5 text-left transition',
                            releaseMode === 'delivery'
                              ? 'border-[#D70F64] bg-pink-50 text-pink-950 ring-2 ring-pink-200 shadow-2xs'
                              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                          )}
                        >
                          <Truck className={cn('h-4 w-4 shrink-0', releaseMode === 'delivery' ? 'text-[#D70F64]' : 'text-slate-400')} />
                          <div className="min-w-0">
                            <p className="text-xs font-black leading-tight">Delivery / Shipping</p>
                            <p className="text-[10px] opacity-75 truncate">Uses Stage 7 Rider Track</p>
                          </div>
                        </button>
                      </div>
                    </div>

                    {releaseMode === 'pickup' ? (
                      <div className="rounded-xl border border-teal-200 bg-teal-50/70 px-3 py-2 text-[11px] font-medium text-teal-800 flex items-center justify-between gap-2">
                        <span>
                          Counter Pickup mode: Once Stage 6 (Ready Pickup) finishes, click <strong>Claimed</strong> to finish directly — Stage 7 (Out for Delivery) is bypassed automatically.
                        </span>
                      </div>
                    ) : (
                      <div className="relative animate-in fade-in duration-150">
                        <ShippingVehiclePicker
                          compact
                          label="Select Realistic Delivery Vehicle"
                          value={dispatchVehicle || 'motorcycle'}
                          onChange={(vehicle) => setDispatchVehicle(vehicle)}
                        />
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Sticky Summary & Submit Footer */}
          <div className="shrink-0 bg-white border-t border-slate-200 px-5 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-slate-600 flex flex-wrap items-center gap-x-2 gap-y-1">
              <strong className="font-mono text-slate-900">{jobNumber || 'JO-NEW'}</strong>
              <span>·</span>
              <span className="font-semibold text-indigo-700">
                {assignedOperator || 'Unassigned'}
              </span>
              <span>·</span>
              <span className="text-slate-500">
                {linkedOrder ? `SO ${linkedOrder.order_number}` : 'Standalone'} · Due {deadline || 'TBD'}
              </span>
            </div>

            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={onClose}
                disabled={isSubmitting}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50 transition"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-emerald-600 px-5 py-2.5 text-xs font-bold text-white shadow-md hover:opacity-95 transition disabled:opacity-50"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Saving Ticket...</span>
                  </>
                ) : (
                  <>
                    <Check className="h-4 w-4" />
                    <span>{jobToEdit ? 'Save Ticket Changes' : 'Create & Send to Floor'}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  )
}
