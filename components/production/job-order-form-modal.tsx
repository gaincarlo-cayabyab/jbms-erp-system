'use client'

import { useState, useEffect, useMemo } from 'react'
import {
  X,
  Check,
  Loader2,
  Sparkles,
  RefreshCw,
  ChevronRight,
  ChevronLeft,
  Calendar,
  Truck,
  Store,
  FileText,
  UserCheck,
  ShoppingBag,
  Layers,
  RotateCcw,
  Link2,
} from 'lucide-react'
import { toast } from 'sonner'
import { createClient } from '@/lib/supabase/client'
import { cn } from '@/lib/utils'
import { PesoIcon } from '@/components/ui/peso-icon'
import SearchableSelect, { SearchableSelectOption } from '@/components/ui/searchable-select'
import ShippingVehiclePicker from '@/components/ui/shipping-vehicle-picker'
import POSCustomerSelector from '@/components/pos/pos-customer-selector'
import {
  MIDDLE_WORKFLOW_STAGES,
  getDefaultMiddleRouteForArea,
  stripSystemMarkers,
  serializeJobNotesWithMeta,
  extractJobCustomerMeta,
  extractJobMiddleRoute,
  resolveCanonicalJobStage,
  isJobDeliveryOrder,
} from '@/lib/production-stage-utils'
import type { JobOrder, JobStageStatus, JobPriority } from '@/types/production'
import type { SalesOrder } from '@/types/sales'
import type { Customer } from '@/types/customer'

interface JobOrderFormModalProps {
  isOpen: boolean
  onClose: () => void
  onSuccess: (savedJob: JobOrder, isEdit: boolean) => void
  salesOrders: SalesOrder[]
  defaultBranch?: string
  preselectedOrderId?: string | null
  jobToEdit?: JobOrder | null
  linkedOrderIds?: Set<string> | string[]
}

const PRODUCTION_DEPARTMENTS = [
  {
    id: 'Sublimation & Apparel',
    short: 'Sublimation',
    hint: 'Pre-Press · Print · Sewing · QC',
  },
  {
    id: 'Large Format Printing',
    short: 'Large Format',
    hint: 'Pre-Press · Print · QC (No Sewing)',
  },
  {
    id: 'Digital Press',
    short: 'Digital Press',
    hint: 'Print · QC (Skips Film & Sewing)',
  },
  {
    id: 'Signage Fabrication',
    short: 'Signage Fab',
    hint: 'Pre-Press · Cut/Fab · QC',
  },
  {
    id: 'Finishing & Lamination',
    short: 'Finishing Only',
    hint: 'Cut/Finish · QC (Skips Printing)',
  },
] as const

const AREA_SPEC_PRESETS: Record<string, string[]> = {
  'Sublimation & Apparel': [
    'Full Sublimation Jersey Set (Polydex 180gsm, Includes Names/Numbers)',
    'Corporate Polo Shirt w/ DTF Logo Print (Left Chest + Back)',
    'Sublimation Lanyard w/ Side-Release Buckle & Metal Hook',
  ],
  'Large Format Printing': [
    'Tarpaulin 13oz Glossy w/ Eyelets & Edge Hemming',
    'Panaflex Backlit Lightbox Print (High-Res UV)',
    'Perforated Sticker / Glass Frosted Film Application',
  ],
  'Digital Press': [
    'A3+ C2S 250gsm Flyer / Brochure (Full Color Back-to-Back)',
    'Die-Cut Waterproof Vinyl Stickers (Matte Laminated)',
    'Personalized Magic / White Ceramic Mug (11oz Sublimation)',
  ],
  'Signage Fabrication': [
    'Built-Up Acrylic Signage w/ Warm White LED Module',
    'Sintra Board 5mm Mounted Vinyl Standee w/ Easel Back',
    'laser-Cut Brass / Stainless Corporate Wall Logo',
  ],
  'Finishing & Lamination': [
    'Cold Matte Lamination + Contour Die-Cut & Weeding',
    'Apparel Heat-Press Batch + Individual Polybag Packing',
    'Booklet Collating, Scoring & Saddle-Stitch Binding',
  ],
}

const OPERATOR_PRESETS = [
  'JAPA Press Team',
  'Roland / Mimaki Ops',
  'Sewing & Heat Press',
  'Signage & Acrylic',
  'Admin / Front Desk',
]

const STAGE_LABELS: Record<JobStageStatus, string> = {
  Queued: '1. Queued',
  Pending: '1. Queued',
  Pre_Press: '2. Pre-Press / Film',
  Printing: '3. Printing / Press',
  In_Production: '3. Printing / Press',
  Finishing: '4. Sewing / Cut',
  Quality_Check: '5. QC Check',
  Ready: 'Ready Pickup / Pack',
  Ready_For_Pickup: 'Ready Pickup / Pack',
  Out_For_Delivery: 'Out for Delivery',
  Done: 'Claimed / Delivered',
  Completed: 'Claimed / Delivered',
  Cancelled: 'Voided',
}

function generateJobNumber(): string {
  const now = new Date()
  const yy = String(now.getFullYear()).slice(-2)
  const mm = String(now.getMonth() + 1).padStart(2, '0')
  const rand = Math.floor(1000 + Math.random() * 9000)
  return `JO-${yy}${mm}-${rand}`
}

function addDaysIso(days: number): string {
  const d = new Date()
  d.setDate(d.getDate() + days)
  return d.toISOString().split('T')[0]
}

export default function JobOrderFormModal({
  isOpen,
  onClose,
  onSuccess,
  salesOrders,
  defaultBranch = 'dagupan_main',
  preselectedOrderId = null,
  jobToEdit = null,
  linkedOrderIds,
}: JobOrderFormModalProps) {
  const supabase = createClient()

  const [step, setStep] = useState<1 | 2 | 3>(1)
  const [isSubmitting, setIsSubmitting] = useState(false)

  // Step 1: Client / Source, Department & Core Metadata
  const [clientMode, setClientMode] = useState<'customer' | 'order'>('customer')
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null)
  const [salesOrderId, setSalesOrderId] = useState<string>('')
  const [productionArea, setProductionArea] = useState<string>('Sublimation & Apparel')
  const [branchId, setBranchId] = useState<string>(defaultBranch || 'dagupan_main')
  const [jobNumber, setJobNumber] = useState<string>('')
  const [priority, setPriority] = useState<JobPriority>('Normal')

  // Step 2: Workstation Route, Specs & Team
  const [middleRoute, setMiddleRoute] = useState<JobStageStatus[]>(
    getDefaultMiddleRouteForArea('Sublimation & Apparel')
  )
  const [hasCustomRoute, setHasCustomRoute] = useState(false)
  const [specifications, setSpecifications] = useState('')
  const [assignedOperator, setAssignedOperator] = useState('')
  const [artworkUrl, setArtworkUrl] = useState('')
  const [cleanNotes, setCleanNotes] = useState('')

  // Step 3: Schedule, Handoff & Costing
  const [deadline, setDeadline] = useState('')
  const [stageStatus, setStageStatus] = useState<JobStageStatus>('Queued')
  const [releaseMode, setReleaseMode] = useState<'pickup' | 'delivery'>('pickup')
  const [dispatchVehicle, setDispatchVehicle] = useState<string>('motorcycle')
  const [materialCost, setMaterialCost] = useState<string>('')
  const [sewerCost, setSewerCost] = useState<string>('')
  const [estimatedCost, setEstimatedCost] = useState<string>('')
  const [manualEstCost, setManualEstCost] = useState(false)

  const linkedOrderSet = useMemo(() => {
    if (!linkedOrderIds) return new Set<string>()
    return linkedOrderIds instanceof Set ? linkedOrderIds : new Set(linkedOrderIds)
  }, [linkedOrderIds])

  const linkedOrder = useMemo(
    () => salesOrders.find((so) => so.id === salesOrderId) || null,
    [salesOrders, salesOrderId]
  )

  const salesOrderOptions = useMemo<SearchableSelectOption[]>(() => {
    return salesOrders
      .filter((so) => so.order_status !== 'Cancelled')
      .map((so) => {
        const custName = so.customers?.name || so.recipient_name || 'Walk-in Client'
        const alreadyLinked = linkedOrderSet.has(so.id) && so.id !== jobToEdit?.sales_order_id
        return {
          value: so.id,
          label: `${so.order_number} · ${custName}`,
          sublabel: `₱${Number(so.total_amount || 0).toLocaleString()} · ${so.branch || 'Main'}${
            alreadyLinked ? ' (Has Ticket)' : ''
          }`,
          badge: so.fulfillment_type === 'delivery' ? 'Delivery' : 'Pickup',
          searchText: `${so.order_number} ${custName} ${so.recipient_phone || ''}`,
        }
      })
  }, [salesOrders, linkedOrderSet, jobToEdit?.sales_order_id])

  // Populate initial state whenever modal opens
  useEffect(() => {
    if (!isOpen) return

    setStep(1)

    if (jobToEdit) {
      const area = jobToEdit.production_area || 'Sublimation & Apparel'
      setJobNumber(jobToEdit.job_number)
      setProductionArea(area)
      setBranchId(jobToEdit.branch_id || defaultBranch || 'dagupan_main')
      setPriority((jobToEdit.priority as JobPriority) || 'Normal')
      setMiddleRoute(extractJobMiddleRoute(jobToEdit))
      setHasCustomRoute(Boolean(jobToEdit.notes && /\[ROUTE:[^\]]*\]/.test(jobToEdit.notes)))
      setSpecifications(jobToEdit.specifications || '')
      setAssignedOperator(jobToEdit.assigned_operator || '')
      setArtworkUrl(jobToEdit.artwork_url || '')
      setCleanNotes(stripSystemMarkers(jobToEdit.notes))
      setDeadline(jobToEdit.deadline ? jobToEdit.deadline.split('T')[0] : '')
      setStageStatus(resolveCanonicalJobStage(jobToEdit))

      const isDelivery = isJobDeliveryOrder(jobToEdit)
      setReleaseMode(isDelivery ? 'delivery' : 'pickup')
      setDispatchVehicle(
        jobToEdit.dispatch_vehicle || jobToEdit.sales_orders?.dispatch_vehicle || 'motorcycle'
      )

      const mat = Number(jobToEdit.material_cost) || 0
      const sew = Number(jobToEdit.sewer_cost) || 0
      const est = Number(jobToEdit.estimated_cost) || 0
      setMaterialCost(mat > 0 ? String(mat) : '')
      setSewerCost(sew > 0 ? String(sew) : '')
      setEstimatedCost(est > 0 ? String(est) : '')
      setManualEstCost(est > 0 && est !== mat + sew)

      if (jobToEdit.sales_order_id) {
        setClientMode('order')
        setSalesOrderId(jobToEdit.sales_order_id)
        setSelectedCustomer(jobToEdit.sales_orders?.customers || null)
      } else {
        setClientMode('customer')
        setSalesOrderId('')
        const meta = extractJobCustomerMeta(jobToEdit.notes)
        if (meta) {
          setSelectedCustomer({
            id: meta.id || '',
            name: meta.name,
            contact_number: meta.phone || null,
            email: null,
            address: null,
            credit_limit: 0,
            balance: 0,
            created_at: new Date().toISOString(),
          })
          if (meta.id) {
            supabase
              .from('customers')
              .select('*')
              .eq('id', meta.id)
              .single()
              .then(({ data }) => {
                if (data) setSelectedCustomer(data as Customer)
              })
          }
        } else {
          setSelectedCustomer(null)
        }
      }
      return
    }

    // Create Mode Defaults
    const preOrder = preselectedOrderId
      ? salesOrders.find((so) => so.id === preselectedOrderId) || null
      : null

    setJobNumber(generateJobNumber())
    const defaultArea = 'Sublimation & Apparel'
    setProductionArea(defaultArea)
    setMiddleRoute(getDefaultMiddleRouteForArea(defaultArea))
    setHasCustomRoute(false)
    setPriority('Normal')
    setAssignedOperator('')
    setArtworkUrl('')
    setCleanNotes('')
    setStageStatus('Queued')
    setMaterialCost('')
    setSewerCost('')
    setManualEstCost(false)

    if (preOrder) {
      setClientMode('order')
      setSalesOrderId(preOrder.id)
      setSelectedCustomer(preOrder.customers || null)
      setBranchId(
        preOrder.branch?.toLowerCase().includes('manila')
          ? 'manila_branch'
          : 'dagupan_main'
      )
      const itemsDesc = Array.isArray(preOrder.items)
        ? preOrder.items.map((it) => `${it.quantity}x ${it.item_name}`).join(', ')
        : ''
      setSpecifications(itemsDesc)
      const due = preOrder.due_date || preOrder.pickup_date || ''
      setDeadline(due ? due.split('T')[0] : addDaysIso(3))
      const isDel = preOrder.fulfillment_type === 'delivery' || Boolean(preOrder.dispatch_vehicle)
      setReleaseMode(isDel ? 'delivery' : 'pickup')
      setDispatchVehicle(preOrder.dispatch_vehicle || 'motorcycle')
      setEstimatedCost(
        Number(preOrder.total_amount) > 0 ? String(Number(preOrder.total_amount)) : ''
      )
      setManualEstCost(Number(preOrder.total_amount) > 0)
    } else {
      setClientMode('customer')
      setSalesOrderId('')
      setSelectedCustomer(null)
      setBranchId(defaultBranch || 'dagupan_main')
      setSpecifications('')
      setDeadline(addDaysIso(3))
      setReleaseMode('pickup')
      setDispatchVehicle('motorcycle')
      setEstimatedCost('')
    }
  }, [isOpen, jobToEdit, preselectedOrderId, defaultBranch, salesOrders, supabase])

  // Auto-calculate Estimated Value from Material + Labor unless overridden
  useEffect(() => {
    if (manualEstCost) return
    const mat = parseFloat(materialCost) || 0
    const sew = parseFloat(sewerCost) || 0
    const sum = mat + sew
    setEstimatedCost(sum > 0 ? String(sum) : '')
  }, [materialCost, sewerCost, manualEstCost])

  const handleAreaChange = (nextArea: string) => {
    setProductionArea(nextArea)
    if (!hasCustomRoute) {
      setMiddleRoute(getDefaultMiddleRouteForArea(nextArea))
    }
  }

  const handleOrderSelect = (nextOrderId: string) => {
    setSalesOrderId(nextOrderId)
    const so = salesOrders.find((o) => o.id === nextOrderId)
    if (!so) return

    if (so.customers) {
      setSelectedCustomer(so.customers)
    } else if (so.recipient_name) {
      setSelectedCustomer({
        id: so.customer_id || '',
        name: so.recipient_name,
        contact_number: so.recipient_phone || null,
        email: null,
        address: so.shipping_address || null,
        credit_limit: 0,
        balance: 0,
        created_at: new Date().toISOString(),
      })
    }

    if (so.branch) {
      setBranchId(so.branch.toLowerCase().includes('manila') ? 'manila_branch' : 'dagupan_main')
    }

    if (!specifications.trim() && Array.isArray(so.items) && so.items.length > 0) {
      setSpecifications(so.items.map((it) => `${it.quantity}x ${it.item_name}`).join(', '))
    }

    const due = so.due_date || so.pickup_date
    if (due && !jobToEdit) {
      setDeadline(due.split('T')[0])
    }

    const isDel = so.fulfillment_type === 'delivery' || Boolean(so.dispatch_vehicle)
    setReleaseMode(isDel ? 'delivery' : 'pickup')
    if (so.dispatch_vehicle) setDispatchVehicle(so.dispatch_vehicle)
    if (!estimatedCost && Number(so.total_amount) > 0) {
      setEstimatedCost(String(Number(so.total_amount)))
      setManualEstCost(true)
    }
  }

  const toggleMiddleStage = (stageId: JobStageStatus) => {
    setHasCustomRoute(true)
    setMiddleRoute((prev) => {
      const exists = prev.includes(stageId)
      const next = exists ? prev.filter((id) => id !== stageId) : [...prev, stageId]
      return MIDDLE_WORKFLOW_STAGES.map((m) => m.id).filter((id) => next.includes(id))
    })
  }

  const activePipelineStages = useMemo<JobStageStatus[]>(() => {
    const stages: JobStageStatus[] = ['Queued']
    for (const m of MIDDLE_WORKFLOW_STAGES) {
      if (middleRoute.includes(m.id)) stages.push(m.id)
    }
    stages.push('Ready')
    if (releaseMode === 'delivery') stages.push('Out_For_Delivery')
    stages.push('Done')

    // Keep existing stage visible when editing if ticket sits in an unchecked lane
    if (
      stageStatus &&
      stageStatus !== 'Cancelled' &&
      !stages.includes(stageStatus)
    ) {
      stages.splice(1, 0, stageStatus)
    }
    return stages
  }, [middleRoute, releaseMode, stageStatus])

  const activeSpecPresets = useMemo(
    () => AREA_SPEC_PRESETS[productionArea] || AREA_SPEC_PRESETS['Sublimation & Apparel'],
    [productionArea]
  )

  const handleSave = async () => {
    if (!jobNumber.trim()) {
      setStep(1)
      toast.error('Please enter a Print Job Ticket Number.')
      return
    }

    setIsSubmitting(true)
    try {
      const isTransit = releaseMode === 'delivery' && stageStatus === 'Out_For_Delivery'
      const dbStage: JobStageStatus = isTransit
        ? 'Ready'
        : releaseMode === 'pickup' && stageStatus === 'Out_For_Delivery'
        ? 'Ready'
        : stageStatus

      const effectiveOrderId = clientMode === 'order' && salesOrderId ? salesOrderId : null

      // Store [CUST:...] metadata for standalone jobs so CRM client renders & links cleanly even without sales_orders
      const customerMeta =
        !effectiveOrderId && selectedCustomer && selectedCustomer.name.trim()
          ? {
              id: selectedCustomer.id || null,
              name: selectedCustomer.name.trim(),
              phone: selectedCustomer.contact_number || null,
            }
          : null

      const serializedNotes = serializeJobNotesWithMeta({
        cleanNotes,
        isTransit,
        middleRoute,
        customer: customerMeta,
      })

      const payload = {
        job_number: jobNumber.trim(),
        sales_order_id: effectiveOrderId,
        production_area: productionArea,
        assigned_operator: assignedOperator.trim() || null,
        branch_id: branchId || 'dagupan_main',
        priority,
        specifications: specifications.trim() || null,
        notes: serializedNotes,
        stage_status: dbStage,
        deadline: deadline || null,
        artwork_url: artworkUrl.trim() || null,
        dispatch_vehicle: releaseMode === 'delivery' ? dispatchVehicle || 'motorcycle' : null,
        material_cost: parseFloat(materialCost) || 0,
        sewer_cost: parseFloat(sewerCost) || 0,
        estimated_cost: parseFloat(estimatedCost) || 0,
      }

      if (jobToEdit) {
        const { data, error } = await supabase
          .from('job_orders')
          .update(payload)
          .eq('id', jobToEdit.id)
          .select('*, sales_orders(*, customers(*))')
          .single()

        if (error) throw new Error(error.message)
        onSuccess(data as JobOrder, true)
      } else {
        const { data, error } = await supabase
          .from('job_orders')
          .insert([payload])
          .select('*, sales_orders(*, customers(*))')
          .single()

        if (error) throw new Error(error.message)
        onSuccess(data as JobOrder, false)
      }

      onClose()
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save Print Job Ticket.'
      toast.error(msg)
    } finally {
      setIsSubmitting(false)
    }
  }

  if (!isOpen) return null

  const currentDeptInfo = PRODUCTION_DEPARTMENTS.find((d) => d.id === productionArea)
  const displayClientName =
    linkedOrder?.customers?.name ||
    linkedOrder?.recipient_name ||
    selectedCustomer?.name ||
    'Walk-in Customer'

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-3 sm:p-4 animate-in fade-in duration-150">
      <div className="relative w-full max-w-xl rounded-2xl border border-slate-200 bg-white shadow-2xl flex flex-col max-h-[92vh] overflow-hidden">
        {/* Compact Header */}
        <div className="shrink-0 bg-gradient-to-r from-indigo-600 via-violet-600 to-indigo-700 px-5 py-3.5 text-white">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="h-8 w-8 rounded-xl bg-white/15 border border-white/25 flex items-center justify-center shrink-0">
                <Sparkles className="h-4 w-4 text-white" />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-black tracking-tight truncate">
                  {jobToEdit ? `Edit Ticket · ${jobToEdit.job_number}` : 'New Print Job Ticket'}
                </h2>
                <p className="text-[11px] text-indigo-100 truncate">
                  Step {step} of 3 · {displayClientName}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-white/80 hover:text-white hover:bg-white/15 transition"
              title="Close modal"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* 3-Step Navigation Strip */}
          <div className="mt-3 grid grid-cols-3 gap-1.5">
            {[
              { id: 1 as const, label: '1. Client & Dept' },
              { id: 2 as const, label: '2. Stages & Specs' },
              { id: 3 as const, label: '3. Handoff & Cost' },
            ].map((item) => {
              const active = step === item.id
              const completed = step > item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setStep(item.id)}
                  className={cn(
                    'flex items-center justify-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[11px] font-bold transition border',
                    active
                      ? 'bg-white text-indigo-700 border-white shadow-sm'
                      : completed
                      ? 'bg-emerald-400/20 text-white border-emerald-200/40 hover:bg-emerald-400/30'
                      : 'bg-white/10 text-indigo-100 border-white/15 hover:bg-white/20'
                  )}
                >
                  {completed && <Check className="h-3 w-3 shrink-0" />}
                  <span className="truncate">{item.label}</span>
                </button>
              )
            })}
          </div>
        </div>

        {/* Step Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 bg-slate-50/50">
          {/* ──────────────── STEP 1: CUSTOMER, DEPARTMENT & BASICS ──────────────── */}
          {step === 1 && (
            <div className="space-y-4 animate-in fade-in duration-150">
              {/* Customer or Linked Sales Order Toggle */}
              <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5 shadow-2xs">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-[11px] font-black uppercase tracking-wider text-slate-600">
                    Client / Order Reference
                  </span>
                  <div className="inline-flex rounded-lg bg-slate-100 p-0.5 border border-slate-200">
                    <button
                      type="button"
                      onClick={() => setClientMode('customer')}
                      className={cn(
                        'inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-bold transition',
                        clientMode === 'customer'
                          ? 'bg-white text-indigo-700 shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      )}
                    >
                      <UserCheck className="h-3 w-3" />
                      Customer
                    </button>
                    <button
                      type="button"
                      onClick={() => setClientMode('order')}
                      className={cn(
                        'inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-bold transition',
                        clientMode === 'order'
                          ? 'bg-white text-indigo-700 shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      )}
                    >
                      <ShoppingBag className="h-3 w-3" />
                      Sales Order
                    </button>
                  </div>
                </div>

                {clientMode === 'customer' ? (
                  <div className="space-y-1">
                    <POSCustomerSelector
                      selectedCustomer={selectedCustomer}
                      onSelectCustomer={setSelectedCustomer}
                      compact
                    />
                    <p className="text-[10px] text-slate-500">
                      Search CRM customers or click <strong>+ Quick Add</strong> to register a new client.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <SearchableSelect
                      value={salesOrderId}
                      onChange={handleOrderSelect}
                      options={salesOrderOptions}
                      placeholder="Choose Sales Order to link..."
                      searchPlaceholder="Search SO#, customer name, phone..."
                      emptyOptionLabel="No Sales Order (Use Customer Selector)"
                      emptyOptionValue=""
                      leadingIcon={<ShoppingBag className="h-3.5 w-3.5 text-indigo-600" />}
                      compact
                    />
                    {linkedOrder && (
                      <div className="flex items-center justify-between text-[11px] text-indigo-700 bg-indigo-50/70 border border-indigo-200 rounded-lg px-2.5 py-1">
                        <span className="truncate font-semibold">
                          Linked {linkedOrder.order_number} ·{' '}
                          {linkedOrder.customers?.name || linkedOrder.recipient_name || 'Walk-in'}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setSalesOrderId('')
                            setClientMode('customer')
                          }}
                          className="text-rose-600 font-bold hover:underline ml-2 shrink-0"
                        >
                          Unlink
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Print Department Selection */}
              <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5 shadow-2xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-black uppercase tracking-wider text-slate-600">
                    Print Workstation / Department
                  </span>
                  {currentDeptInfo && (
                    <span className="text-[10px] font-bold text-indigo-600 bg-indigo-50 border border-indigo-200 rounded-full px-2 py-0.5">
                      {currentDeptInfo.hint}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {PRODUCTION_DEPARTMENTS.map((dept) => {
                    const selected = productionArea === dept.id
                    return (
                      <button
                        key={dept.id}
                        type="button"
                        onClick={() => handleAreaChange(dept.id)}
                        className={cn(
                          'rounded-xl border px-3 py-2 text-left transition',
                          selected
                            ? 'border-indigo-600 bg-indigo-50/80 ring-1 ring-indigo-600/20'
                            : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                        )}
                      >
                        <p
                          className={cn(
                            'text-xs font-bold truncate',
                            selected ? 'text-indigo-800' : 'text-slate-800'
                          )}
                        >
                          {dept.short}
                        </p>
                        <p className="text-[10px] text-slate-500 truncate mt-0.5">{dept.id}</p>
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* Branch, Ticket # & Priority */}
              <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3 shadow-2xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] font-bold text-slate-600 block mb-1">
                      Job Ticket #
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={jobNumber}
                        onChange={(e) => setJobNumber(e.target.value)}
                        placeholder="JO-2612-1001"
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs font-bold text-slate-900 focus:bg-white focus:border-indigo-500 focus:outline-none"
                      />
                      {!jobToEdit && (
                        <button
                          type="button"
                          onClick={() => setJobNumber(generateJobNumber())}
                          title="Generate new ticket number"
                          className="rounded-xl border border-slate-200 p-2 text-slate-500 hover:bg-slate-100 hover:text-indigo-600 transition shrink-0"
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div>
                    <label className="text-[11px] font-bold text-slate-600 block mb-1">
                      Shop Branch
                    </label>
                    <div className="grid grid-cols-2 gap-1.5">
                      {[
                        { id: 'dagupan_main', label: '🏢 Dagupan' },
                        { id: 'manila_branch', label: '🏙️ Manila' },
                      ].map((br) => (
                        <button
                          key={br.id}
                          type="button"
                          onClick={() => setBranchId(br.id)}
                          className={cn(
                            'rounded-xl border py-2 px-2.5 text-xs font-bold transition',
                            branchId === br.id
                              ? 'border-indigo-600 bg-indigo-50 text-indigo-800'
                              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                          )}
                        >
                          {br.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div>
                  <label className="text-[11px] font-bold text-slate-600 block mb-1">
                    Turnaround Priority
                  </label>
                  <div className="grid grid-cols-4 gap-1.5">
                    {(['Low', 'Normal', 'High', 'Rush'] as JobPriority[]).map((p) => {
                      const active = priority === p
                      return (
                        <button
                          key={p}
                          type="button"
                          onClick={() => setPriority(p)}
                          className={cn(
                            'rounded-xl border py-1.5 text-xs font-bold transition',
                            active
                              ? p === 'Rush'
                                ? 'border-rose-500 bg-rose-50 text-rose-700'
                                : p === 'High'
                                ? 'border-amber-500 bg-amber-50 text-amber-800'
                                : 'border-indigo-600 bg-indigo-50 text-indigo-700'
                              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                          )}
                        >
                          {p === 'Rush' ? '⚡ Rush' : p === 'High' ? '▲ High' : p}
                        </button>
                      )
                    })}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ──────────────── STEP 2: STAGES ROUTING, SPECS & OPERATOR ──────────────── */}
          {step === 2 && (
            <div className="space-y-4 animate-in fade-in duration-150">
              {/* Custom Floor Stage Toggles */}
              <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5 shadow-2xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <Layers className="h-3.5 w-3.5 text-indigo-600" />
                    <span className="text-[11px] font-black uppercase tracking-wider text-slate-700">
                      Required Floor Stages
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setHasCustomRoute(false)
                      setMiddleRoute(getDefaultMiddleRouteForArea(productionArea))
                    }}
                    className="inline-flex items-center gap-1 text-[10px] font-bold text-indigo-600 hover:underline"
                  >
                    <RotateCcw className="h-2.5 w-2.5" />
                    Reset to Dept Default
                  </button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {MIDDLE_WORKFLOW_STAGES.map((st) => {
                    const enabled = middleRoute.includes(st.id)
                    return (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => toggleMiddleStage(st.id)}
                        className={cn(
                          'flex items-center justify-between gap-1 rounded-xl border px-2.5 py-2 text-xs font-bold transition',
                          enabled
                            ? 'border-indigo-500 bg-indigo-50 text-indigo-800'
                            : 'border-dashed border-slate-200 bg-slate-50 text-slate-400 hover:border-slate-300'
                        )}
                      >
                        <span className="truncate">{st.shortLabel}</span>
                        <span
                          className={cn(
                            'h-4 w-4 rounded-full flex items-center justify-center text-[10px] shrink-0',
                            enabled ? 'bg-indigo-600 text-white' : 'bg-slate-200 text-slate-500'
                          )}
                        >
                          {enabled ? '✓' : '–'}
                        </span>
                      </button>
                    )
                  })}
                </div>

                {/* Live Route Preview */}
                <div className="rounded-lg bg-slate-50 border border-slate-200 px-2.5 py-1.5 text-[10px] text-slate-600 flex flex-wrap items-center gap-1">
                  <span className="font-bold text-slate-700 mr-0.5">Active Flow:</span>
                  {activePipelineStages.map((s, idx) => (
                    <span key={s} className="inline-flex items-center gap-1">
                      <span className="font-semibold text-indigo-700">
                        {STAGE_LABELS[s]?.replace(/^\d+\.\s*/, '') || s}
                      </span>
                      {idx < activePipelineStages.length - 1 && (
                        <span className="text-slate-400">→</span>
                      )}
                    </span>
                  ))}
                </div>
              </div>

              {/* Specifications & Quick Templates */}
              <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2 shadow-2xs">
                <div className="flex items-center gap-1.5">
                  <FileText className="h-3.5 w-3.5 text-indigo-600" />
                  <span className="text-[11px] font-black uppercase tracking-wider text-slate-700">
                    Print Specifications & Sizes
                  </span>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {activeSpecPresets.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() =>
                        setSpecifications((prev) =>
                          prev.trim() ? `${prev.trim()}\n• ${preset}` : preset
                        )
                      }
                      className="text-[10px] font-semibold text-indigo-700 bg-indigo-50/70 hover:bg-indigo-100 border border-indigo-200 rounded-lg px-2 py-1 text-left transition line-clamp-1 max-w-full"
                    >
                      + {preset.split('(')[0].trim()}
                    </button>
                  ))}
                </div>

                <textarea
                  rows={3}
                  value={specifications}
                  onChange={(e) => setSpecifications(e.target.value)}
                  placeholder="Enter print dimensions, fabric/media type, quantities, sizes & names..."
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800 placeholder-slate-400 focus:bg-white focus:border-indigo-500 focus:outline-none"
                />
              </div>

              {/* Operator, Proof Link & Notes */}
              <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3 shadow-2xs">
                <div>
                  <label className="text-[11px] font-bold text-slate-600 block mb-1">
                    Assigned Operator / Machine Team
                  </label>
                  <div className="flex flex-wrap gap-1.5 mb-1.5">
                    {OPERATOR_PRESETS.map((op) => (
                      <button
                        key={op}
                        type="button"
                        onClick={() => setAssignedOperator(op)}
                        className={cn(
                          'text-[10px] font-bold rounded-lg border px-2 py-1 transition',
                          assignedOperator === op
                            ? 'border-indigo-600 bg-indigo-50 text-indigo-700'
                            : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                        )}
                      >
                        {op}
                      </button>
                    ))}
                  </div>
                  <input
                    type="text"
                    value={assignedOperator}
                    onChange={(e) => setAssignedOperator(e.target.value)}
                    placeholder="Type operator or machine name..."
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-800 focus:bg-white focus:border-indigo-500 focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] font-bold text-slate-600 flex items-center gap-1 mb-1">
                      <Link2 className="h-3 w-3 text-slate-400" />
                      Artwork / Drive Link
                    </label>
                    <input
                      type="url"
                      value={artworkUrl}
                      onChange={(e) => setArtworkUrl(e.target.value)}
                      placeholder="https://drive.google.com/..."
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-800 focus:bg-white focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-slate-600 block mb-1">
                      Shop Floor Instructions
                    </label>
                    <input
                      type="text"
                      value={cleanNotes}
                      onChange={(e) => setCleanNotes(e.target.value)}
                      placeholder="Color profile, special packing, call client..."
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-800 focus:bg-white focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ──────────────── STEP 3: SCHEDULE, HANDOFF & COSTING (₱) ──────────────── */}
          {step === 3 && (
            <div className="space-y-4 animate-in fade-in duration-150">
              {/* Target Schedule & Current Stage */}
              <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3 shadow-2xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] font-bold text-slate-600 flex items-center gap-1 mb-1">
                      <Calendar className="h-3.5 w-3.5 text-indigo-600" />
                      Target Deadline
                    </label>
                    <input
                      type="date"
                      value={deadline}
                      onChange={(e) => setDeadline(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-900 focus:bg-white focus:border-indigo-500 focus:outline-none"
                    />
                    <div className="flex flex-wrap gap-1 mt-1.5">
                      {[
                        { label: 'Today', days: 0 },
                        { label: 'Tomorrow', days: 1 },
                        { label: '+3 Days', days: 3 },
                        { label: '+1 Week', days: 7 },
                      ].map((q) => (
                        <button
                          key={q.label}
                          type="button"
                          onClick={() => setDeadline(addDaysIso(q.days))}
                          className="rounded-md bg-slate-100 hover:bg-indigo-50 hover:text-indigo-700 px-2 py-0.5 text-[10px] font-bold text-slate-600 transition"
                        >
                          {q.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="text-[11px] font-bold text-slate-600 block mb-1">
                      Workflow Stage
                    </label>
                    <select
                      value={stageStatus}
                      onChange={(e) => setStageStatus(e.target.value as JobStageStatus)}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-900 focus:bg-white focus:border-indigo-500 focus:outline-none"
                    >
                      {activePipelineStages.map((s) => (
                        <option key={s} value={s}>
                          {STAGE_LABELS[s] || s}
                        </option>
                      ))}
                    </select>
                    <p className="text-[10px] text-slate-500 mt-1">
                      Only showing stages enabled for this ticket&apos;s workflow.
                    </p>
                  </div>
                </div>
              </div>

              {/* Pickup vs Delivery Handoff Mode */}
              <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3 shadow-2xs">
                <span className="text-[11px] font-black uppercase tracking-wider text-slate-700 block">
                  Release & Fulfillment Handoff
                </span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setReleaseMode('pickup')
                      if (stageStatus === 'Out_For_Delivery') setStageStatus('Ready')
                    }}
                    className={cn(
                      'flex items-center gap-2 rounded-xl border p-2.5 text-left transition',
                      releaseMode === 'pickup'
                        ? 'border-orange-500 bg-orange-50/70 text-orange-900'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    )}
                  >
                    <Store className="h-4 w-4 shrink-0 text-orange-600" />
                    <div>
                      <p className="text-xs font-bold">Counter Pickup</p>
                      <p className="text-[10px] text-slate-500">Skips Out for Delivery</p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setReleaseMode('delivery')}
                    className={cn(
                      'flex items-center gap-2 rounded-xl border p-2.5 text-left transition',
                      releaseMode === 'delivery'
                        ? 'border-pink-500 bg-pink-50/70 text-pink-900'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    )}
                  >
                    <Truck className="h-4 w-4 shrink-0 text-[#D70F64]" />
                    <div>
                      <p className="text-xs font-bold">Delivery / Shipping</p>
                      <p className="text-[10px] text-slate-500">Uses rider transit tracker</p>
                    </div>
                  </button>
                </div>

                {releaseMode === 'delivery' && (
                  <div className="pt-1 animate-in fade-in duration-150">
                    <ShippingVehiclePicker
                      compact
                      label="Assign Dispatch Vehicle"
                      value={dispatchVehicle || 'motorcycle'}
                      onChange={(vehicle) => setDispatchVehicle(vehicle)}
                    />
                  </div>
                )}
              </div>

              {/* Costing in Philippine Pesos (₱) */}
              <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5 shadow-2xs">
                <div className="flex items-center gap-1.5">
                  <PesoIcon className="h-3.5 w-3.5 text-emerald-700" />
                  <span className="text-[11px] font-black uppercase tracking-wider text-slate-700">
                    Internal Job Costing (PHP ₱)
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <label className="text-[10px] font-bold text-slate-500 block mb-1">
                      Materials (₱)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={materialCost}
                      onChange={(e) => setMaterialCost(e.target.value)}
                      placeholder="0.00"
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-bold text-slate-900 tabular-nums focus:bg-white focus:border-indigo-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="text-[10px] font-bold text-slate-500 block mb-1">
                      Labor / Sewer (₱)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={sewerCost}
                      onChange={(e) => setSewerCost(e.target.value)}
                      placeholder="0.00"
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-bold text-slate-900 tabular-nums focus:bg-white focus:border-indigo-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="text-[10px] font-bold text-emerald-700 block mb-1">
                      Total Est. Value (₱)
                    </label>
                    <div className="relative">
                      <PesoIcon className="h-3.5 w-3.5 text-emerald-700 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={estimatedCost}
                        onChange={(e) => {
                          setEstimatedCost(e.target.value)
                          setManualEstCost(true)
                        }}
                        placeholder="0.00"
                        className="w-full rounded-xl border border-emerald-200 bg-emerald-50/50 pl-7 pr-2.5 py-2 text-xs font-black text-emerald-800 tabular-nums focus:bg-white focus:border-emerald-500 focus:outline-none"
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Sticky Footer with Step Controls */}
        <div className="shrink-0 bg-white border-t border-slate-200 px-5 py-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {step > 1 ? (
              <button
                type="button"
                onClick={() => setStep((s) => (s === 3 ? 2 : 1))}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 transition"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                Back
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50 transition"
              >
                Cancel
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {step < 3 ? (
              <>
                {jobToEdit && (
                  <button
                    type="button"
                    onClick={handleSave}
                    disabled={isSubmitting}
                    className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-700 hover:bg-emerald-100 transition disabled:opacity-50"
                  >
                    Quick Save
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setStep((s) => (s === 1 ? 2 : 3))}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 px-4 py-2 text-xs font-bold text-white shadow-sm transition"
                >
                  <span>Next Step</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={handleSave}
                disabled={isSubmitting}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-emerald-600 px-5 py-2 text-xs font-bold text-white shadow-md hover:opacity-95 transition disabled:opacity-50"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Saving...</span>
                  </>
                ) : (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    <span>{jobToEdit ? 'Save Ticket Changes' : 'Create Print Job'}</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
