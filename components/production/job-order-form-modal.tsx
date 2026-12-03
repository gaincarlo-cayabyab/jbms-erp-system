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
  Building2,
} from 'lucide-react'
import { toast } from 'sonner'
import { createClient } from '@/lib/supabase/client'
import { cn } from '@/lib/utils'
import { PesoIcon } from '@/components/ui/peso-icon'
import SearchableSelect, { SearchableSelectOption } from '@/components/ui/searchable-select'
import ShippingVehiclePicker from '@/components/ui/shipping-vehicle-picker'
import POSCustomerSelector from '@/components/pos/pos-customer-selector'
import {
  PRINT_WORKSTATIONS,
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

const AREA_SPEC_PRESETS: Record<string, string[]> = {
  'Sublimation & Apparel': [
    'Full Sublimation Jersey Set (Polydex 180gsm, Includes Names & Numbers)',
    'Corporate Polo Shirt w/ Sublimation Collar & Cuff Trim',
    'Sublimation Lanyard w/ Side-Release Buckle & Metal Hook',
  ],
  'DTF & Heat Press': [
    'Cotton Round-Neck Tee w/ DTF Full Front & Back Logo',
    'Heavy Canvas Tote Bag w/ Full-Color DTF Print',
    'Pullover Hoodie w/ High-Opacity DTF Chest & Sleeve Print',
  ],
  'Embroidery & Uniforms': [
    'Honeycomb Lacoste Polo w/ Direct Computerized Left-Chest Embroidery',
    '6-Panel Bullcap w/ 3D Embroidered Company Patch',
    'Corporate Barong / Work Jacket Monogram Embroidery',
  ],
  'Silkscreen Printing': [
    'Bulk Event Tees w/ 2-Color Plastisol Silkscreen Print',
    'Mesh Back-to-Back Silkscreen Fun Run / Campaign Shirts',
    'Water-Based Soft-Hand Screen Print on Cotton Shirts',
  ],
  'Large Format Printing': [
    'Tarpaulin 13oz Glossy w/ Eyelets & Reinforced Edge Hemming',
    'Panaflex Backlit Lightbox Print (High-Res UV Double-Strike)',
    'Perforated One-Way Vision Window Sticker / Frosted Glass Film',
  ],
  'Sticker & Decal Cutting': [
    'Die-Cut Waterproof Vinyl Stickers w/ Matte Cold Lamination',
    '3mm / 5mm Sintra Board Mounted Signage w/ Contour Trim',
    'Clear / Gold / Holographic Product Packaging Labels',
  ],
  'Digital Press': [
    'A3+ C2S 250gsm Flyer / Brochure (Full Color Back-to-Back)',
    'Matte Laminated Business / Calling Cards (300gsm Box of 100)',
    'Event Invitation Cards w/ Gold Foil or Vellum Envelope',
  ],
  'Document & ID Printing': [
    'PVC ID Card w/ Full-Color Back-to-Back Print + Slot Punch',
    'Carbonized NCR Official Invoice / Delivery Receipt Booklets',
    'Spiral-Bound Colored Presentation Manual / Thesis Printout',
  ],
  'UV Flatbed & Merch': [
    'Personalized Magic / White Ceramic Mug (11oz Individual Boxed)',
    'UV-Printed Insulated Stainless Tumbler w/ Laser Name',
    'Customized Acrylic Keychain, Ballpen & Corporate Giveaway Set',
  ],
  'Signage Fabrication': [
    'Built-Up Acrylic Signage w/ Warm White LED Module Backlight',
    'Panaflex Lightbox Galvanized Frame + Aluminum Cladding',
    'Laser-Cut Brass / Stainless Corporate Reception Wall Logo',
  ],
  'Laser & CNC Routing': [
    'Custom Laser-Cut Clear Acrylic Plaque / Corporate Trophy Award',
    'Engraved Bamboo / Wood Board Signage & Key Tags',
    'Self-Inking Shiny / Trodat Rubber Stamp w/ Custom Layout',
  ],
  'Finishing & Lamination': [
    'Cold Matte / Glossy Lamination + Contour Die-Cut & Weeding',
    'Apparel Sewing Assembly + Heat Press & Individual Polybag Packing',
    'Booklet Collating, Scoring, Fold & Saddle-Stitch Binding',
  ],
}

const OPERATOR_PRESETS = [
  'JAPA Press Team',
  'Roland / Mimaki Ops',
  'DTF & Heat Press Team',
  'Sewing & Embroidery',
  'Signage & Acrylic',
  'Admin / Front Desk',
]

const STAGE_LABELS: Record<JobStageStatus, string> = {
  Queued: '1. Queued',
  Pending: '1. Queued',
  Pre_Press: 'Pre-Press / Film',
  Printing: 'Printing / Press',
  In_Production: 'Printing / Press',
  Finishing: 'Sewing / Cut',
  Quality_Check: 'QC Check',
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
  const [customAreaInput, setCustomAreaInput] = useState<string>('')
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
      const isPresetArea = PRINT_WORKSTATIONS.some((w) => w.id === area)
      setJobNumber(jobToEdit.job_number)
      setProductionArea(area)
      setCustomAreaInput(isPresetArea ? '' : area)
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
    setCustomAreaInput('')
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

  const handleAreaSelect = (nextArea: string) => {
    setProductionArea(nextArea)
    setCustomAreaInput('')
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

    if (stageStatus && stageStatus !== 'Cancelled' && !stages.includes(stageStatus)) {
      stages.splice(1, 0, stageStatus)
    }
    return stages
  }, [middleRoute, releaseMode, stageStatus])

  const effectiveAreaName = customAreaInput.trim() || productionArea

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
        production_area: effectiveAreaName,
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

  const displayClientName =
    linkedOrder?.customers?.name ||
    linkedOrder?.recipient_name ||
    selectedCustomer?.name ||
    'Walk-in Customer'

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-3 sm:p-5">
      {/* Wide Landscape Modal Container */}
      <div className="relative w-full max-w-5xl rounded-2xl border border-slate-200 bg-white shadow-2xl flex flex-col max-h-[92vh] overflow-hidden">
        {/* Compact Landscape Header + Horizontal Stepper */}
        <div className="shrink-0 bg-gradient-to-r from-indigo-600 via-violet-600 to-indigo-700 px-5 sm:px-6 py-3.5 text-white">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="h-9 w-9 rounded-xl bg-white/15 border border-white/25 flex items-center justify-center shrink-0">
                <Sparkles className="h-4 w-4 text-white" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-base sm:text-lg font-black tracking-tight truncate">
                    {jobToEdit ? `Edit Ticket · ${jobToEdit.job_number}` : 'New Print Job Ticket'}
                  </h2>
                  <span className="rounded-full bg-white/20 px-2 py-0.5 font-mono text-[10px] font-bold">
                    {jobNumber || 'JO-NEW'}
                  </span>
                </div>
                <p className="text-[11px] text-indigo-100 truncate">
                  {displayClientName} · {effectiveAreaName} · {activePipelineStages.length} Active Stages
                </p>
              </div>
            </div>

            {/* 3-Step Switcher Right in Header */}
            <div className="flex items-center gap-2 ml-auto">
              <div className="hidden md:flex items-center gap-1.5 bg-white/10 border border-white/20 rounded-xl p-1">
                {[
                  { id: 1 as const, label: '1. Client & Workstation' },
                  { id: 2 as const, label: '2. Stages, Specs & Team' },
                  { id: 3 as const, label: '3. Handoff & Cost (₱)' },
                ].map((item) => {
                  const active = step === item.id
                  const completed = step > item.id
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setStep(item.id)}
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-bold transition whitespace-nowrap',
                        active
                          ? 'bg-white text-indigo-700 shadow-sm'
                          : completed
                          ? 'bg-emerald-400/25 text-white hover:bg-emerald-400/35'
                          : 'text-indigo-100 hover:bg-white/15'
                      )}
                    >
                      {completed && <Check className="h-3 w-3 shrink-0" />}
                      <span>{item.label}</span>
                    </button>
                  )
                })}
              </div>

              <button
                type="button"
                onClick={onClose}
                className="rounded-xl p-1.5 text-white/80 hover:text-white hover:bg-white/15 transition"
                title="Close modal"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>

          {/* Mobile Step Switcher */}
          <div className="mt-2.5 grid grid-cols-3 gap-1.5 md:hidden">
            {[
              { id: 1 as const, label: '1. Client & Dept' },
              { id: 2 as const, label: '2. Stages & Specs' },
              { id: 3 as const, label: '3. Handoff & ₱' },
            ].map((item) => {
              const active = step === item.id
              const completed = step > item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setStep(item.id)}
                  className={cn(
                    'flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-bold transition border',
                    active
                      ? 'bg-white text-indigo-700 border-white'
                      : completed
                      ? 'bg-emerald-400/25 text-white border-emerald-200/40'
                      : 'bg-white/10 text-indigo-100 border-white/15'
                  )}
                >
                  {completed && <Check className="h-3 w-3 shrink-0" />}
                  <span className="truncate">{item.label}</span>
                </button>
              )
            })}
          </div>
        </div>

        {/* Landscape Modal Body (Note: no CSS transform/animate-in classes on parent so fixed popups never clip) */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 bg-slate-50/70">
          {/* ──────────────── STEP 1: CLIENT, BASICS & 12 WORKSTATIONS ──────────────── */}
          {step === 1 && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Left Column: Customer Selection + Ticket Basics */}
              <div className="lg:col-span-5 space-y-4">
                <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3 shadow-2xs">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-[11px] font-black uppercase tracking-wider text-slate-600">
                      Client / Sales Order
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
                    <div className="space-y-1.5">
                      <POSCustomerSelector
                        selectedCustomer={selectedCustomer}
                        onSelectCustomer={setSelectedCustomer}
                      />
                      <p className="text-[10px] text-slate-500">
                        Pick any existing CRM client or click <strong>+ Quick Add</strong> to register a new customer instantly.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2">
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
                        <div className="flex items-center justify-between text-[11px] text-indigo-700 bg-indigo-50/70 border border-indigo-200 rounded-lg px-2.5 py-1.5">
                          <span className="truncate font-semibold">
                            {linkedOrder.order_number} ·{' '}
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

                {/* Ticket #, Branch & Priority */}
                <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3 shadow-2xs">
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
                              'rounded-xl border py-2 px-2 text-xs font-bold transition',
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

              {/* Right Column: Full 12 Print Workstations / Departments Grid + Custom Input */}
              <div className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white p-4 space-y-3 shadow-2xs">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-1.5">
                    <Building2 className="h-4 w-4 text-indigo-600" />
                    <span className="text-[11px] font-black uppercase tracking-wider text-slate-700">
                      Print Workstation / Department ({PRINT_WORKSTATIONS.length} Stations)
                    </span>
                  </div>
                  <span className="text-[10px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-full px-2.5 py-0.5">
                    Auto-sets required stages
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {PRINT_WORKSTATIONS.map((dept) => {
                    const selected = !customAreaInput.trim() && productionArea === dept.id
                    return (
                      <button
                        key={dept.id}
                        type="button"
                        onClick={() => handleAreaSelect(dept.id)}
                        className={cn(
                          'rounded-xl border px-3 py-2 text-left transition flex flex-col justify-between gap-1',
                          selected
                            ? 'border-indigo-600 bg-indigo-50/80 ring-1 ring-indigo-600/20 shadow-2xs'
                            : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                        )}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <p
                            className={cn(
                              'text-xs font-bold truncate',
                              selected ? 'text-indigo-800' : 'text-slate-900'
                            )}
                          >
                            {dept.short}
                          </p>
                          <span
                            className={cn(
                              'text-[9px] font-bold px-1.5 py-0.2 rounded-full shrink-0',
                              selected
                                ? 'bg-indigo-600 text-white'
                                : 'bg-slate-100 text-slate-600'
                            )}
                          >
                            {dept.defaultRoute.length} stg
                          </span>
                        </div>
                        <p className="text-[10px] text-slate-500 truncate">{dept.specialty}</p>
                      </button>
                    )
                  })}
                </div>

                {/* Custom / Specialized Workstation Input */}
                <div className="pt-1 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center gap-2">
                  <label className="text-[11px] font-bold text-slate-500 shrink-0">
                    Or Other Dept:
                  </label>
                  <input
                    type="text"
                    value={customAreaInput}
                    onChange={(e) => setCustomAreaInput(e.target.value)}
                    placeholder="Type custom workstation (e.g. Tarpaulin Welding, Offset Forms, UV DTF)..."
                    className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-800 placeholder-slate-400 focus:bg-white focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </div>
            </div>
          )}

          {/* ──────────────── STEP 2: STAGES ROUTING, SPECS & OPERATOR ──────────────── */}
          {step === 2 && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Left Column: Stage Route Toggles + Operator Assignment */}
              <div className="lg:col-span-5 space-y-4">
                <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3 shadow-2xs">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <Layers className="h-4 w-4 text-indigo-600" />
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
                      <RotateCcw className="h-3 w-3" />
                      Reset Default
                    </button>
                  </div>

                  <p className="text-[11px] text-slate-500">
                    Toggle only what <strong>{effectiveAreaName}</strong> needs. Unchecked steps are automatically skipped on the board.
                  </p>

                  <div className="grid grid-cols-2 gap-2">
                    {MIDDLE_WORKFLOW_STAGES.map((st) => {
                      const enabled = middleRoute.includes(st.id)
                      return (
                        <button
                          key={st.id}
                          type="button"
                          onClick={() => toggleMiddleStage(st.id)}
                          className={cn(
                            'flex items-center justify-between gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-bold transition',
                            enabled
                              ? 'border-indigo-500 bg-indigo-50 text-indigo-800'
                              : 'border-dashed border-slate-200 bg-slate-50 text-slate-400 hover:border-slate-300'
                          )}
                        >
                          <span className="truncate">{st.label}</span>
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

                  <div className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 text-[11px] text-slate-600 flex flex-wrap items-center gap-1">
                    <span className="font-bold text-slate-700 mr-1">Route:</span>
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

                {/* Operator / Machine Team */}
                <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2.5 shadow-2xs">
                  <label className="text-[11px] font-black uppercase tracking-wider text-slate-700 block">
                    Assigned Operator / Machine Team
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {OPERATOR_PRESETS.map((op) => (
                      <button
                        key={op}
                        type="button"
                        onClick={() => setAssignedOperator(op)}
                        className={cn(
                          'text-[10px] font-bold rounded-lg border px-2.5 py-1 transition',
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
                    placeholder="Type operator name or machine unit..."
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800 focus:bg-white focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </div>

              {/* Right Column: Specifications + Artwork Link + Floor Notes */}
              <div className="lg:col-span-7 space-y-4">
                <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2.5 shadow-2xs">
                  <div className="flex items-center gap-1.5">
                    <FileText className="h-4 w-4 text-indigo-600" />
                    <span className="text-[11px] font-black uppercase tracking-wider text-slate-700">
                      Print Specifications &amp; Job Breakdown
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
                        className="text-[10px] font-semibold text-indigo-700 bg-indigo-50/70 hover:bg-indigo-100 border border-indigo-200 rounded-lg px-2.5 py-1 text-left transition line-clamp-1 max-w-full"
                      >
                        + {preset.split('(')[0].trim()}
                      </button>
                    ))}
                  </div>

                  <textarea
                    rows={5}
                    value={specifications}
                    onChange={(e) => setSpecifications(e.target.value)}
                    placeholder="Enter print dimensions, fabric/media type, quantities, sizes, colors & layout details..."
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-800 placeholder-slate-400 focus:bg-white focus:border-indigo-500 focus:outline-none"
                  />
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 shadow-2xs">
                  <div>
                    <label className="text-[11px] font-bold text-slate-600 flex items-center gap-1 mb-1">
                      <Link2 className="h-3.5 w-3.5 text-slate-400" />
                      Artwork / Google Drive Link
                    </label>
                    <input
                      type="url"
                      value={artworkUrl}
                      onChange={(e) => setArtworkUrl(e.target.value)}
                      placeholder="https://drive.google.com/..."
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800 focus:bg-white focus:border-indigo-500 focus:outline-none"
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
                      placeholder="Color profile, call client on pickup..."
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800 focus:bg-white focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ──────────────── STEP 3: SCHEDULE, HANDOFF, COSTING (₱) & SUMMARY ──────────────── */}
          {step === 3 && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Left Column: Schedule, Stage & Fulfillment Handoff */}
              <div className="lg:col-span-7 space-y-4">
                <div className="rounded-2xl border border-slate-200 bg-white p-4 grid grid-cols-1 sm:grid-cols-2 gap-4 shadow-2xs">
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
                    <div className="flex flex-wrap gap-1 mt-2">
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
                          className="rounded-md bg-slate-100 hover:bg-indigo-50 hover:text-indigo-700 px-2.5 py-1 text-[10px] font-bold text-slate-600 transition"
                        >
                          {q.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="text-[11px] font-bold text-slate-600 block mb-1">
                      Starting / Current Workflow Stage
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
                    <p className="text-[10px] text-slate-500 mt-2">
                      Filtered to the {activePipelineStages.length} active stages for this job.
                    </p>
                  </div>
                </div>

                {/* Release Mode + Dispatch Vehicle */}
                <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3 shadow-2xs">
                  <span className="text-[11px] font-black uppercase tracking-wider text-slate-700 block">
                    Release &amp; Fulfillment Handoff
                  </span>
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setReleaseMode('pickup')
                        if (stageStatus === 'Out_For_Delivery') setStageStatus('Ready')
                      }}
                      className={cn(
                        'flex items-center gap-2.5 rounded-xl border p-3 text-left transition',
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
                        'flex items-center gap-2.5 rounded-xl border p-3 text-left transition',
                        releaseMode === 'delivery'
                          ? 'border-pink-500 bg-pink-50/70 text-pink-900'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      )}
                    >
                      <Truck className="h-4 w-4 shrink-0 text-[#D70F64]" />
                      <div>
                        <p className="text-xs font-bold">Delivery / Shipping</p>
                        <p className="text-[10px] text-slate-500">Enables rider transit tracker</p>
                      </div>
                    </button>
                  </div>

                  {releaseMode === 'delivery' && (
                    <div className="pt-1">
                      <ShippingVehiclePicker
                        compact
                        label="Assign Dispatch Vehicle"
                        value={dispatchVehicle || 'motorcycle'}
                        onChange={(vehicle) => setDispatchVehicle(vehicle)}
                      />
                    </div>
                  )}
                </div>
              </div>

              {/* Right Column: PHP Costing + Live Summary Card */}
              <div className="lg:col-span-5 space-y-4">
                <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3 shadow-2xs">
                  <div className="flex items-center gap-1.5">
                    <PesoIcon className="h-3.5 w-3.5 text-emerald-700" />
                    <span className="text-[11px] font-black uppercase tracking-wider text-slate-700">
                      Internal Job Costing (PHP ₱)
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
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
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-900 tabular-nums focus:bg-white focus:border-indigo-500 focus:outline-none"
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
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-900 tabular-nums focus:bg-white focus:border-indigo-500 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-[10px] font-bold text-emerald-700 block mb-1">
                      Total Est. Job Value (₱)
                    </label>
                    <div className="relative">
                      <PesoIcon className="h-3.5 w-3.5 text-emerald-700 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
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
                        className="w-full rounded-xl border border-emerald-200 bg-emerald-50/50 pl-8 pr-3 py-2.5 text-sm font-black text-emerald-800 tabular-nums focus:bg-white focus:border-emerald-500 focus:outline-none"
                      />
                    </div>
                  </div>
                </div>

                {/* Live Summary Box */}
                <div className="rounded-2xl border border-indigo-200 bg-indigo-50/50 p-4 space-y-2 text-xs">
                  <p className="text-[10px] font-black uppercase tracking-wider text-indigo-700">
                    Ticket Ready Check
                  </p>
                  <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px]">
                    <span className="text-slate-500">Customer:</span>
                    <span className="font-bold text-slate-900 truncate text-right">{displayClientName}</span>
                    <span className="text-slate-500">Department:</span>
                    <span className="font-bold text-slate-900 truncate text-right">{effectiveAreaName}</span>
                    <span className="text-slate-500">Pipeline:</span>
                    <span className="font-bold text-indigo-700 text-right">{activePipelineStages.length} Stages</span>
                    <span className="text-slate-500">Handoff:</span>
                    <span className="font-bold text-slate-900 text-right">
                      {releaseMode === 'delivery' ? 'Delivery / Transit' : 'Counter Pickup'}
                    </span>
                    <span className="text-slate-500">Due Date:</span>
                    <span className="font-bold text-slate-900 text-right">{deadline || 'Not Set'}</span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Sticky Footer */}
        <div className="shrink-0 bg-white border-t border-slate-200 px-5 sm:px-6 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            {step > 1 ? (
              <button
                type="button"
                onClick={() => setStep((s) => (s === 3 ? 2 : 1))}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 transition"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                Back
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50 transition"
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
                    className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs font-bold text-emerald-700 hover:bg-emerald-100 transition disabled:opacity-50"
                  >
                    Quick Save
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setStep((s) => (s === 1 ? 2 : 3))}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 px-5 py-2 text-xs font-bold text-white shadow-sm transition"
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
