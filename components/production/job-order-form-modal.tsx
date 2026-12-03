'use client'

import { useState, useEffect, useMemo, memo } from 'react'
import {
  X,
  Check,
  Loader2,
  Printer,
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
  Shirt,
  Flame,
  Award,
  Maximize2,
  Scissors,
  BookOpen,
  FileBadge,
  Coffee,
  Lightbulb,
  Cpu,
  CheckSquare,
  Sparkles,
  Palette,
  Users,
  Receipt,
  Globe,
  Plane,
  Ship,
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
  extractJobShipmentMeta,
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

const DEPARTMENT_THEMES: Record<
  string,
  {
    icon: typeof Sparkles
    iconBg: string
    iconText: string
    activeBorder: string
    activeBg: string
    badgeClass: string
  }
> = {
  'Sublimation & Apparel': {
    icon: Shirt,
    iconBg: 'bg-indigo-100',
    iconText: 'text-indigo-600',
    activeBorder: 'border-indigo-500 ring-2 ring-indigo-500/15',
    activeBg: 'bg-indigo-50/80',
    badgeClass: 'bg-indigo-100 text-indigo-700',
  },
  'DTF & Heat Press': {
    icon: Flame,
    iconBg: 'bg-orange-100',
    iconText: 'text-orange-600',
    activeBorder: 'border-orange-500 ring-2 ring-orange-500/15',
    activeBg: 'bg-orange-50/80',
    badgeClass: 'bg-orange-100 text-orange-700',
  },
  'Embroidery & Uniforms': {
    icon: Award,
    iconBg: 'bg-amber-100',
    iconText: 'text-amber-600',
    activeBorder: 'border-amber-500 ring-2 ring-amber-500/15',
    activeBg: 'bg-amber-50/80',
    badgeClass: 'bg-amber-100 text-amber-700',
  },
  'Silkscreen Printing': {
    icon: Layers,
    iconBg: 'bg-violet-100',
    iconText: 'text-violet-600',
    activeBorder: 'border-violet-500 ring-2 ring-violet-500/15',
    activeBg: 'bg-violet-50/80',
    badgeClass: 'bg-violet-100 text-violet-700',
  },
  'Large Format Printing': {
    icon: Maximize2,
    iconBg: 'bg-sky-100',
    iconText: 'text-sky-600',
    activeBorder: 'border-sky-500 ring-2 ring-sky-500/15',
    activeBg: 'bg-sky-50/80',
    badgeClass: 'bg-sky-100 text-sky-700',
  },
  'Sticker & Decal Cutting': {
    icon: Scissors,
    iconBg: 'bg-pink-100',
    iconText: 'text-pink-600',
    activeBorder: 'border-pink-500 ring-2 ring-pink-500/15',
    activeBg: 'bg-pink-50/80',
    badgeClass: 'bg-pink-100 text-pink-700',
  },
  'Digital Press': {
    icon: BookOpen,
    iconBg: 'bg-blue-100',
    iconText: 'text-blue-600',
    activeBorder: 'border-blue-500 ring-2 ring-blue-500/15',
    activeBg: 'bg-blue-50/80',
    badgeClass: 'bg-blue-100 text-blue-700',
  },
  'Document & ID Printing': {
    icon: FileBadge,
    iconBg: 'bg-teal-100',
    iconText: 'text-teal-600',
    activeBorder: 'border-teal-500 ring-2 ring-teal-500/15',
    activeBg: 'bg-teal-50/80',
    badgeClass: 'bg-teal-100 text-teal-700',
  },
  'UV Flatbed & Merch': {
    icon: Coffee,
    iconBg: 'bg-fuchsia-100',
    iconText: 'text-fuchsia-600',
    activeBorder: 'border-fuchsia-500 ring-2 ring-fuchsia-500/15',
    activeBg: 'bg-fuchsia-50/80',
    badgeClass: 'bg-fuchsia-100 text-fuchsia-700',
  },
  'Signage Fabrication': {
    icon: Lightbulb,
    iconBg: 'bg-yellow-100',
    iconText: 'text-amber-600',
    activeBorder: 'border-yellow-500 ring-2 ring-yellow-500/20',
    activeBg: 'bg-yellow-50/80',
    badgeClass: 'bg-yellow-100 text-amber-800',
  },
  'Laser & CNC Routing': {
    icon: Cpu,
    iconBg: 'bg-emerald-100',
    iconText: 'text-emerald-600',
    activeBorder: 'border-emerald-500 ring-2 ring-emerald-500/15',
    activeBg: 'bg-emerald-50/80',
    badgeClass: 'bg-emerald-100 text-emerald-700',
  },
  'Finishing & Lamination': {
    icon: CheckSquare,
    iconBg: 'bg-rose-100',
    iconText: 'text-rose-600',
    activeBorder: 'border-rose-500 ring-2 ring-rose-500/15',
    activeBg: 'bg-rose-50/80',
    badgeClass: 'bg-rose-100 text-rose-700',
  },
}

const STAGE_STYLE_MAP: Record<
  JobStageStatus,
  { pill: string; cardActive: string; checkBg: string }
> = {
  Queued: {
    pill: 'bg-slate-100 text-slate-700 border-slate-200',
    cardActive: 'border-slate-400 bg-slate-50 text-slate-800',
    checkBg: 'bg-slate-600 text-white',
  },
  Pending: {
    pill: 'bg-slate-100 text-slate-700 border-slate-200',
    cardActive: 'border-slate-400 bg-slate-50 text-slate-800',
    checkBg: 'bg-slate-600 text-white',
  },
  Pre_Press: {
    pill: 'bg-amber-50 text-amber-800 border-amber-200',
    cardActive: 'border-amber-400 bg-amber-50/80 text-amber-950 ring-1 ring-amber-400/20',
    checkBg: 'bg-amber-500 text-white',
  },
  Printing: {
    pill: 'bg-blue-50 text-blue-800 border-blue-200',
    cardActive: 'border-blue-400 bg-blue-50/80 text-blue-950 ring-1 ring-blue-400/20',
    checkBg: 'bg-blue-600 text-white',
  },
  In_Production: {
    pill: 'bg-blue-50 text-blue-800 border-blue-200',
    cardActive: 'border-blue-400 bg-blue-50/80 text-blue-950 ring-1 ring-blue-400/20',
    checkBg: 'bg-blue-600 text-white',
  },
  Finishing: {
    pill: 'bg-purple-50 text-purple-800 border-purple-200',
    cardActive: 'border-purple-400 bg-purple-50/80 text-purple-950 ring-1 ring-purple-400/20',
    checkBg: 'bg-purple-600 text-white',
  },
  Quality_Check: {
    pill: 'bg-teal-50 text-teal-800 border-teal-200',
    cardActive: 'border-teal-400 bg-teal-50/80 text-teal-950 ring-1 ring-teal-400/20',
    checkBg: 'bg-teal-600 text-white',
  },
  Ready: {
    pill: 'bg-orange-50 text-orange-800 border-orange-200',
    cardActive: 'border-orange-400 bg-orange-50 text-orange-950',
    checkBg: 'bg-orange-500 text-white',
  },
  Ready_For_Pickup: {
    pill: 'bg-orange-50 text-orange-800 border-orange-200',
    cardActive: 'border-orange-400 bg-orange-50 text-orange-950',
    checkBg: 'bg-orange-500 text-white',
  },
  Out_For_Delivery: {
    pill: 'bg-pink-50 text-[#D70F64] border-pink-200',
    cardActive: 'border-pink-400 bg-pink-50 text-pink-950',
    checkBg: 'bg-[#D70F64] text-white',
  },
  Done: {
    pill: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    cardActive: 'border-emerald-400 bg-emerald-50 text-emerald-950',
    checkBg: 'bg-emerald-600 text-white',
  },
  Completed: {
    pill: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    cardActive: 'border-emerald-400 bg-emerald-50 text-emerald-950',
    checkBg: 'bg-emerald-600 text-white',
  },
  Cancelled: {
    pill: 'bg-rose-50 text-rose-700 border-rose-200',
    cardActive: 'border-rose-400 bg-rose-50 text-rose-900',
    checkBg: 'bg-rose-600 text-white',
  },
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
  'Front Desk / Admin',
]

const STAGE_LABELS: Record<JobStageStatus, string> = {
  Queued: 'Queued',
  Pending: 'Queued',
  Pre_Press: 'Pre-Press',
  Printing: 'Printing',
  In_Production: 'Printing',
  Finishing: 'Sewing / Cut',
  Quality_Check: 'QC Check',
  Ready: 'Ready Pickup',
  Ready_For_Pickup: 'Ready Pickup',
  Out_For_Delivery: 'Delivery',
  Done: 'Claimed',
  Completed: 'Claimed',
  Cancelled: 'Voided',
}

const STEPS = [
  { id: 1 as const, label: 'Client & Department' },
  { id: 2 as const, label: 'Workflow & Specs' },
  { id: 3 as const, label: 'Schedule & Cost' },
]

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

const DepartmentTile = memo(function DepartmentTile({
  id,
  short,
  specialty,
  stageCount,
  selected,
  onSelect,
}: {
  id: string
  short: string
  specialty: string
  stageCount: number
  selected: boolean
  onSelect: (id: string) => void
}) {
  const theme = DEPARTMENT_THEMES[id] || {
    icon: Sparkles,
    iconBg: 'bg-indigo-100',
    iconText: 'text-indigo-600',
    activeBorder: 'border-indigo-500 ring-2 ring-indigo-500/15',
    activeBg: 'bg-indigo-50/80',
    badgeClass: 'bg-indigo-100 text-indigo-700',
  }
  const Icon = theme.icon

  return (
    <button
      type="button"
      onClick={() => onSelect(id)}
      className={cn(
        'group relative flex items-start gap-2.5 rounded-xl border p-2.5 text-left transition-colors duration-100',
        selected
          ? `${theme.activeBorder} ${theme.activeBg}`
          : 'border-slate-200/90 bg-white hover:border-indigo-200 hover:bg-indigo-50/25'
      )}
    >
      <div
        className={cn(
          'mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-colors duration-100',
          selected ? `${theme.iconBg} ${theme.iconText}` : `${theme.iconBg} ${theme.iconText} opacity-85 group-hover:opacity-100`
        )}
      >
        <Icon className="h-3.5 w-3.5" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-1">
          <span
            className={cn(
              'text-xs font-semibold truncate',
              selected ? 'text-slate-900' : 'text-slate-800'
            )}
          >
            {short}
          </span>
          <span
            className={cn(
              'shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-bold tabular-nums',
              selected ? theme.badgeClass : 'bg-slate-100 text-slate-500'
            )}
          >
            {stageCount + 3} bars
          </span>
        </div>
        <p className="mt-0.5 text-[11px] text-slate-500 truncate">{specialty}</p>
      </div>
    </button>
  )
})

function JobOrderModalInner({
  onClose,
  onSuccess,
  salesOrders,
  defaultBranch = 'dagupan_main',
  preselectedOrderId = null,
  jobToEdit = null,
  linkedOrderIds,
}: Omit<JobOrderFormModalProps, 'isOpen'>) {
  const supabase = useMemo(() => createClient(), [])

  const [step, setStep] = useState<1 | 2 | 3>(1)
  const [isSubmitting, setIsSubmitting] = useState(false)

  const [clientMode, setClientMode] = useState<'customer' | 'order'>('customer')
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null)
  const [salesOrderId, setSalesOrderId] = useState<string>('')
  const [productionArea, setProductionArea] = useState<string>('Sublimation & Apparel')
  const [customAreaInput, setCustomAreaInput] = useState<string>('')
  const [branchId, setBranchId] = useState<string>(defaultBranch || 'dagupan_main')
  const [jobNumber, setJobNumber] = useState<string>('')
  const [priority, setPriority] = useState<JobPriority>('Normal')

  const [middleRoute, setMiddleRoute] = useState<JobStageStatus[]>(
    getDefaultMiddleRouteForArea('Sublimation & Apparel')
  )
  const [hasCustomRoute, setHasCustomRoute] = useState(false)
  const [specifications, setSpecifications] = useState('')
  const [assignedOperator, setAssignedOperator] = useState('')
  const [artworkUrl, setArtworkUrl] = useState('')
  const [cleanNotes, setCleanNotes] = useState('')

  const [deadline, setDeadline] = useState('')
  const [stageStatus, setStageStatus] = useState<JobStageStatus>('Queued')
  const [releaseMode, setReleaseMode] = useState<'pickup' | 'delivery' | 'overseas'>('pickup')
  const [dispatchVehicle, setDispatchVehicle] = useState<string>('motorcycle')
  const [leg1Vehicle, setLeg1Vehicle] = useState<string>('van')
  const [airportHub, setAirportHub] = useState<string>('NAIA Cargo T3')
  const [destinationCountry, setDestinationCountry] = useState<string>('')
  const [intlAwb, setIntlAwb] = useState<string>('')
  const [packageSpecs, setPackageSpecs] = useState<string>('')
  const [materialCost, setMaterialCost] = useState<string>('')
  const [sewerCost, setSewerCost] = useState<string>('')
  const [estimatedCost, setEstimatedCost] = useState<string>('')
  const [manualEstCost, setManualEstCost] = useState(false)

  const linkedOrderSet = useMemo(() => {
    if (!linkedOrderIds) return new Set<string>()
    return linkedOrderIds instanceof Set ? linkedOrderIds : new Set(linkedOrderIds)
  }, [linkedOrderIds])

  const linkedOrder = useMemo(
    () => (salesOrderId ? salesOrders.find((so) => so.id === salesOrderId) || null : null),
    [salesOrders, salesOrderId]
  )

  const salesOrderOptions = useMemo<SearchableSelectOption[]>(() => {
    if (clientMode !== 'order') return []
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
  }, [clientMode, salesOrders, linkedOrderSet, jobToEdit?.sales_order_id])

  useEffect(() => {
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

      const shipMeta = extractJobShipmentMeta(jobToEdit.notes)
      const vehicleVal =
        jobToEdit.dispatch_vehicle || jobToEdit.sales_orders?.dispatch_vehicle || 'motorcycle'
      const isOverseasJob =
        Boolean(shipMeta?.isOverseas) || vehicleVal === 'air_cargo' || vehicleVal === 'sea_cargo'
      const isDelivery = isJobDeliveryOrder(jobToEdit)
      setReleaseMode(isOverseasJob ? 'overseas' : isDelivery ? 'delivery' : 'pickup')
      setDispatchVehicle(vehicleVal)
      if (shipMeta) {
        setLeg1Vehicle(shipMeta.leg1Vehicle || 'van')
        setAirportHub(shipMeta.airportHub || 'NAIA Cargo T3')
        setDestinationCountry(shipMeta.destinationCountry || '')
        setIntlAwb(shipMeta.intlAwb || '')
        setPackageSpecs(shipMeta.packageSpecs || '')
      }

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
              .select('id, name, contact_number, customer_type, loyalty_tier, total_orders, total_spent, balance, credit_limit, created_at')
              .eq('id', meta.id)
              .single()
              .then(({ data }) => {
                if (data) setSelectedCustomer(data as Customer)
              })
          }
        }
      }
      return
    }

    const preOrder = preselectedOrderId
      ? salesOrders.find((so) => so.id === preselectedOrderId) || null
      : null

    setJobNumber(generateJobNumber())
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
      const isIntl =
        preOrder.dispatch_vehicle === 'air_cargo' || preOrder.dispatch_vehicle === 'sea_cargo'
      const isDel = preOrder.fulfillment_type === 'delivery' || Boolean(preOrder.dispatch_vehicle)
      setReleaseMode(isIntl ? 'overseas' : isDel ? 'delivery' : 'pickup')
      setDispatchVehicle(preOrder.dispatch_vehicle || 'motorcycle')
      if (isIntl) {
        if (preOrder.shipping_address) setDestinationCountry(preOrder.shipping_address)
        if (preOrder.tracking_number) setIntlAwb(preOrder.tracking_number)
      }
      if (Number(preOrder.total_amount) > 0) {
        setEstimatedCost(String(Number(preOrder.total_amount)))
        setManualEstCost(true)
      }
    } else {
      setDeadline(addDaysIso(3))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const handleMaterialChange = (val: string) => {
    setMaterialCost(val)
    if (!manualEstCost) {
      const sum = (parseFloat(val) || 0) + (parseFloat(sewerCost) || 0)
      setEstimatedCost(sum > 0 ? String(sum) : '')
    }
  }

  const handleSewerChange = (val: string) => {
    setSewerCost(val)
    if (!manualEstCost) {
      const sum = (parseFloat(materialCost) || 0) + (parseFloat(val) || 0)
      setEstimatedCost(sum > 0 ? String(sum) : '')
    }
  }

  const handleAreaSelect = (nextArea: string) => {
    setProductionArea(nextArea)
    setCustomAreaInput('')
    setHasCustomRoute(false)
    setMiddleRoute(getDefaultMiddleRouteForArea(nextArea))
  }

  const handleCustomAreaChange = (val: string) => {
    setCustomAreaInput(val)
    if (!hasCustomRoute) {
      setMiddleRoute(getDefaultMiddleRouteForArea(val.trim() || productionArea))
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

    const isIntl = so.dispatch_vehicle === 'air_cargo' || so.dispatch_vehicle === 'sea_cargo'
    const isDel = so.fulfillment_type === 'delivery' || Boolean(so.dispatch_vehicle)
    setReleaseMode(isIntl ? 'overseas' : isDel ? 'delivery' : 'pickup')
    if (so.dispatch_vehicle) setDispatchVehicle(so.dispatch_vehicle)
    if (isIntl) {
      if (so.shipping_address) setDestinationCountry(so.shipping_address)
      if (so.tracking_number) setIntlAwb(so.tracking_number)
    }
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
    if (releaseMode === 'delivery' || releaseMode === 'overseas') stages.push('Out_For_Delivery')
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
      toast.error('Enter a ticket number before saving.')
      return
    }

    setIsSubmitting(true)
    try {
      const hasTransit = releaseMode === 'delivery' || releaseMode === 'overseas'
      const isTransit = hasTransit && stageStatus === 'Out_For_Delivery'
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

      const existingShip = extractJobShipmentMeta(jobToEdit?.notes)
      const shipmentMeta =
        releaseMode === 'overseas'
          ? {
              isOverseas: true,
              leg1Vehicle: leg1Vehicle || 'van',
              airportHub: airportHub.trim() || (dispatchVehicle === 'sea_cargo' ? '2GO Port Pier 4' : 'NAIA Cargo T3'),
              destinationCountry: destinationCountry.trim() || 'International Destination',
              overseasPhase:
                stageStatus === 'Done'
                  ? ('delivered' as const)
                  : stageStatus === 'Out_For_Delivery'
                  ? existingShip?.overseasPhase && existingShip.overseasPhase !== 'packed'
                    ? existingShip.overseasPhase
                    : ('to_airport' as const)
                  : ('packed' as const),
              intlAwb: intlAwb.trim() || null,
              packageSpecs: packageSpecs.trim() || null,
            }
          : null

      const serializedNotes = serializeJobNotesWithMeta({
        cleanNotes,
        isTransit,
        middleRoute,
        customer: customerMeta,
        shipment: shipmentMeta,
      })

      const finalVehicle =
        releaseMode === 'overseas'
          ? dispatchVehicle === 'sea_cargo'
            ? 'sea_cargo'
            : 'air_cargo'
          : releaseMode === 'delivery'
          ? dispatchVehicle || 'motorcycle'
          : null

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
        dispatch_vehicle: finalVehicle,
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

  const displayClientName =
    linkedOrder?.customers?.name ||
    linkedOrder?.recipient_name ||
    selectedCustomer?.name ||
    'Walk-in Customer'

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-5xl rounded-2xl border border-indigo-200/80 bg-white shadow-[0_24px_60px_-15px_rgba(79,70,229,0.18)] flex flex-col max-h-[92vh] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Signature CMYK Print Accent Bar */}
        <div className="h-1 w-full shrink-0 bg-gradient-to-r from-cyan-500 via-fuchsia-500 via-amber-400 to-indigo-600" />

        {/* Lively Soft-Tinted Studio Header */}
        <div className="shrink-0 bg-gradient-to-r from-indigo-50/80 via-white to-violet-50/80 border-b border-indigo-100 px-5 sm:px-6 py-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="h-10 w-10 rounded-xl bg-gradient-to-br from-indigo-500 via-violet-500 to-fuchsia-500 text-white flex items-center justify-center shrink-0 shadow-sm shadow-indigo-500/25">
                <Printer className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-sm sm:text-base font-bold text-slate-900 tracking-tight truncate">
                    {jobToEdit ? `Edit Print Job · ${jobToEdit.job_number}` : 'New Print Job Ticket'}
                  </h2>
                  <span className="rounded-md bg-indigo-100/90 border border-indigo-200 px-2 py-0.5 font-mono text-[11px] font-bold text-indigo-700">
                    {jobNumber || 'NEW'}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100/90 border border-emerald-200 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                    {activePipelineStages.length} Stages
                  </span>
                </div>
                <p className="text-xs text-slate-600 truncate mt-0.5">
                  <span className="font-semibold text-indigo-700">{displayClientName}</span> · {effectiveAreaName}
                </p>
              </div>
            </div>

            {/* Vibrant Segmented 3-Step Switcher */}
            <div className="flex items-center gap-2.5 ml-auto">
              <div className="hidden md:flex items-center gap-1 rounded-xl bg-indigo-50/90 p-1 border border-indigo-100">
                {STEPS.map((item) => {
                  const active = step === item.id
                  const completed = step > item.id
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setStep(item.id)}
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors duration-100 whitespace-nowrap',
                        active
                          ? 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-xs'
                          : completed
                          ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                          : 'text-slate-600 hover:bg-white hover:text-indigo-700'
                      )}
                    >
                      <span
                        className={cn(
                          'inline-flex h-4 w-4 items-center justify-center rounded-full text-[10px] font-bold',
                          active
                            ? 'bg-white/25 text-white'
                            : completed
                            ? 'bg-emerald-500 text-white'
                            : 'bg-indigo-100 text-indigo-700'
                        )}
                      >
                        {completed ? <Check className="h-2.5 w-2.5" /> : item.id}
                      </span>
                      <span>{item.label}</span>
                    </button>
                  )
                })}
              </div>

              <button
                type="button"
                onClick={onClose}
                className="rounded-xl p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors duration-100"
                aria-label="Close modal"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>

          {/* Mobile Step Switcher */}
          <div className="mt-3 grid grid-cols-3 gap-1.5 md:hidden">
            {STEPS.map((item) => {
              const active = step === item.id
              const completed = step > item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setStep(item.id)}
                  className={cn(
                    'flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-semibold border transition-colors duration-100',
                    active
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : completed
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-white text-slate-600 border-indigo-100'
                  )}
                >
                  {completed && <Check className="h-3 w-3 shrink-0" />}
                  <span className="truncate">{item.id}. {item.label.split(' ')[0]}</span>
                </button>
              )
            })}
          </div>
        </div>

        {/* Landscape Studio Workspace */}
        <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-5 bg-slate-50/40">
          {/* ──────────────── STEP 1: CLIENT, TICKET INFO & PRINT DEPARTMENT ──────────────── */}
          {step === 1 && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Left Panel: Customer / Order + Ticket Metadata */}
              <div className="lg:col-span-5 space-y-4">
                <div className="rounded-2xl border border-indigo-100 bg-gradient-to-br from-indigo-50/50 via-white to-sky-50/40 p-4 space-y-3 shadow-2xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-950">
                      <UserCheck className="h-3.5 w-3.5 text-indigo-600" />
                      Customer or Order
                    </span>
                    <div className="inline-flex rounded-lg bg-indigo-100/70 p-0.5">
                      <button
                        type="button"
                        onClick={() => setClientMode('customer')}
                        className={cn(
                          'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors duration-100',
                          clientMode === 'customer'
                            ? 'bg-white text-indigo-700 shadow-2xs'
                            : 'text-slate-600 hover:text-indigo-700'
                        )}
                      >
                        <UserCheck className="h-3 w-3" />
                        Customer
                      </button>
                      <button
                        type="button"
                        onClick={() => setClientMode('order')}
                        className={cn(
                          'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors duration-100',
                          clientMode === 'order'
                            ? 'bg-white text-indigo-700 shadow-2xs'
                            : 'text-slate-600 hover:text-indigo-700'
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
                      <p className="text-[11px] text-slate-500">
                        Search CRM clients or click <strong className="text-indigo-700">+ Quick Add</strong> to register a new customer.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <SearchableSelect
                        value={salesOrderId}
                        onChange={handleOrderSelect}
                        options={salesOrderOptions}
                        placeholder="Select Sales Order..."
                        searchPlaceholder="Search SO#, customer name, phone..."
                        emptyOptionLabel="No Sales Order (Use Customer)"
                        emptyOptionValue=""
                        leadingIcon={<ShoppingBag className="h-3.5 w-3.5 text-indigo-600" />}
                        compact
                      />
                      {linkedOrder && (
                        <div className="flex items-center justify-between text-xs text-indigo-800 bg-indigo-50 border border-indigo-200 rounded-lg px-3 py-1.5">
                          <span className="truncate font-medium">
                            {linkedOrder.order_number} ·{' '}
                            {linkedOrder.customers?.name || linkedOrder.recipient_name || 'Walk-in'}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setSalesOrderId('')
                              setClientMode('customer')
                            }}
                            className="text-rose-600 text-[11px] font-semibold hover:underline ml-2 shrink-0"
                          >
                            Detach
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Ticket Code, Branch & Priority */}
                <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-4 shadow-2xs">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                        Ticket Code
                      </label>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={jobNumber}
                          onChange={(e) => setJobNumber(e.target.value)}
                          placeholder="JO-2612-1001"
                          className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 font-mono text-xs font-semibold text-indigo-900 focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15 focus:outline-none"
                        />
                        {!jobToEdit && (
                          <button
                            type="button"
                            onClick={() => setJobNumber(generateJobNumber())}
                            title="Generate new code"
                            className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-2 text-indigo-600 hover:bg-indigo-100 transition-colors duration-100 shrink-0"
                          >
                            <RefreshCw className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div>
                      <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                        Branch
                      </label>
                      <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100 p-1">
                        {[
                          { id: 'dagupan_main', label: 'Dagupan', activeClass: 'bg-indigo-600 text-white shadow-xs' },
                          { id: 'manila_branch', label: 'Manila', activeClass: 'bg-sky-600 text-white shadow-xs' },
                        ].map((br) => (
                          <button
                            key={br.id}
                            type="button"
                            onClick={() => setBranchId(br.id)}
                            className={cn(
                              'rounded-lg py-1.5 text-xs font-semibold transition-colors duration-100',
                              branchId === br.id
                                ? br.activeClass
                                : 'text-slate-600 hover:text-indigo-700'
                            )}
                          >
                            {br.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                      Priority Level
                    </label>
                    <div className="grid grid-cols-4 gap-1.5">
                      {(['Low', 'Normal', 'High', 'Rush'] as JobPriority[]).map((p) => {
                        const active = priority === p
                        const activeStyle =
                          p === 'Rush'
                            ? 'border-rose-500 bg-rose-600 text-white shadow-xs'
                            : p === 'High'
                            ? 'border-amber-500 bg-amber-500 text-white shadow-xs'
                            : p === 'Normal'
                            ? 'border-indigo-600 bg-indigo-600 text-white shadow-xs'
                            : 'border-sky-500 bg-sky-600 text-white shadow-xs'
                        const dotColor =
                          p === 'Rush'
                            ? 'bg-rose-500'
                            : p === 'High'
                            ? 'bg-amber-500'
                            : p === 'Normal'
                            ? 'bg-indigo-500'
                            : 'bg-sky-500'
                        return (
                          <button
                            key={p}
                            type="button"
                            onClick={() => setPriority(p)}
                            className={cn(
                              'inline-flex items-center justify-center gap-1.5 rounded-xl border py-2 text-xs font-semibold transition-colors duration-100',
                              active
                                ? activeStyle
                                : 'border-slate-200 bg-white text-slate-600 hover:bg-indigo-50/50 hover:text-indigo-700'
                            )}
                          >
                            <span
                              className={cn(
                                'h-1.5 w-1.5 rounded-full',
                                active ? 'bg-white' : dotColor
                              )}
                            />
                            <span>{p}</span>
                          </button>
                        )
                      })}
                    </div>
                  </div>
                </div>
              </div>

              {/* Right Panel: Colorful 12 Print Departments Grid */}
              <div className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white p-4 space-y-3 shadow-2xs">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-violet-100 text-violet-600">
                      <Palette className="h-4 w-4" />
                    </span>
                    <div>
                      <h3 className="text-xs font-bold text-slate-900">
                        Print Department ({PRINT_WORKSTATIONS.length} Workstations)
                      </h3>
                      <p className="text-[11px] text-slate-500">
                        Workflow stages automatically adapt to the station you choose.
                      </p>
                    </div>
                  </div>
                  <span className="rounded-full bg-gradient-to-r from-cyan-50 to-indigo-50 border border-indigo-200 px-2.5 py-0.5 text-[10px] font-bold text-indigo-700">
                    Smart Stage Routing
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {PRINT_WORKSTATIONS.map((dept) => (
                    <DepartmentTile
                      key={dept.id}
                      id={dept.id}
                      short={dept.short}
                      specialty={dept.specialty}
                      stageCount={dept.defaultRoute.length}
                      selected={!customAreaInput.trim() && productionArea === dept.id}
                      onSelect={handleAreaSelect}
                    />
                  ))}
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-1.5 border-t border-slate-100">
                  <label className="text-xs font-semibold text-indigo-700 shrink-0">
                    Custom station:
                  </label>
                  <input
                    type="text"
                    value={customAreaInput}
                    onChange={(e) => handleCustomAreaChange(e.target.value)}
                    placeholder="Optional override (e.g. UV DTF, Tarpaulin Welding, Offset Forms)"
                    className="flex-1 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-1.5 text-xs text-slate-800 placeholder-slate-400 focus:bg-white focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </div>
            </div>
          )}

          {/* ──────────────── STEP 2: WORKFLOW STAGES, SPECS & TEAM ──────────────── */}
          {step === 2 && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Left Panel: Color-Coded Floor Stages + Team */}
              <div className="lg:col-span-5 space-y-4">
                <div className="rounded-2xl border border-violet-100 bg-gradient-to-br from-violet-50/50 via-white to-indigo-50/40 p-4 space-y-3 shadow-2xs">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <Layers className="h-4 w-4 text-violet-600" />
                      <span className="text-xs font-bold text-slate-900">
                        Active Floor Stages
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setHasCustomRoute(false)
                        setMiddleRoute(getDefaultMiddleRouteForArea(productionArea))
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-white border border-indigo-200 px-2 py-1 text-[11px] font-semibold text-indigo-600 hover:bg-indigo-50 transition-colors duration-100"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Reset default
                    </button>
                  </div>

                  <p className="text-[11px] text-slate-600">
                    Toggle stations needed by <strong className="text-indigo-700">{effectiveAreaName}</strong>. Unchecked steps are automatically skipped.
                  </p>

                  <div className="grid grid-cols-2 gap-2">
                    {MIDDLE_WORKFLOW_STAGES.map((st) => {
                      const enabled = middleRoute.includes(st.id)
                      const style = STAGE_STYLE_MAP[st.id]
                      return (
                        <button
                          key={st.id}
                          type="button"
                          onClick={() => toggleMiddleStage(st.id)}
                          className={cn(
                            'flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-xs font-semibold transition-colors duration-100',
                            enabled
                              ? style.cardActive
                              : 'border-dashed border-slate-200 bg-white/70 text-slate-400 hover:border-slate-300 hover:text-slate-600'
                          )}
                        >
                          <span className="truncate">{st.label}</span>
                          <span
                            className={cn(
                              'h-4 w-4 rounded-full flex items-center justify-center text-[10px] shrink-0',
                              enabled ? style.checkBg : 'bg-slate-200 text-slate-500'
                            )}
                          >
                            {enabled ? <Check className="h-2.5 w-2.5" /> : '–'}
                          </span>
                        </button>
                      )
                    })}
                  </div>

                  {/* Color-Coded Pipeline Chips */}
                  <div className="rounded-xl bg-white border border-indigo-100 p-2.5 space-y-1.5">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                      Live Flow Preview
                    </span>
                    <div className="flex flex-wrap items-center gap-1">
                      {activePipelineStages.map((s, idx) => (
                        <span key={s} className="inline-flex items-center gap-1">
                          <span
                            className={cn(
                              'rounded-md border px-2 py-0.5 text-[10px] font-bold',
                              STAGE_STYLE_MAP[s]?.pill || 'bg-indigo-50 text-indigo-700 border-indigo-200'
                            )}
                          >
                            {STAGE_LABELS[s] || s}
                          </span>
                          {idx < activePipelineStages.length - 1 && (
                            <span className="text-slate-300 text-xs">→</span>
                          )}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Operator / Team */}
                <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2.5 shadow-2xs">
                  <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <Users className="h-3.5 w-3.5 text-sky-600" />
                    Assigned Team / Operator
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {OPERATOR_PRESETS.map((op) => (
                      <button
                        key={op}
                        type="button"
                        onClick={() => setAssignedOperator(op)}
                        className={cn(
                          'text-[11px] font-semibold rounded-lg border px-2.5 py-1 transition-colors duration-100',
                          assignedOperator === op
                            ? 'border-indigo-600 bg-indigo-600 text-white shadow-2xs'
                            : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-indigo-50 hover:text-indigo-700 hover:border-indigo-200'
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
                    placeholder="Or enter specific staff / press unit..."
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/60 px-3 py-2 text-xs text-slate-900 placeholder-slate-400 focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15 focus:outline-none"
                  />
                </div>
              </div>

              {/* Right Panel: Specs + Proof Link + Notes */}
              <div className="lg:col-span-7 space-y-4">
                <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3 shadow-2xs">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <FileText className="h-4 w-4 text-blue-600" />
                      <span className="text-xs font-bold text-slate-900">
                        Job Specifications
                      </span>
                    </div>
                    <span className="text-[11px] font-medium text-indigo-600">
                      Click to quick-insert template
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
                        className="text-[11px] font-semibold text-indigo-700 bg-indigo-50/70 hover:bg-indigo-100 border border-indigo-200 rounded-lg px-2.5 py-1 text-left transition-colors duration-100 line-clamp-1 max-w-full"
                      >
                        + {preset.split('(')[0].trim()}
                      </button>
                    ))}
                  </div>

                  <textarea
                    rows={6}
                    value={specifications}
                    onChange={(e) => setSpecifications(e.target.value)}
                    placeholder="Describe print size, substrate/fabric, quantities, player names, layout & finishing..."
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-xs text-slate-900 placeholder-slate-400 focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15 focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-2xl border border-sky-100 bg-gradient-to-r from-sky-50/50 to-indigo-50/40 p-4">
                  <div>
                    <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5 mb-1.5">
                      <Link2 className="h-3.5 w-3.5 text-sky-600" />
                      Artwork / Drive Link
                    </label>
                    <input
                      type="url"
                      value={artworkUrl}
                      onChange={(e) => setArtworkUrl(e.target.value)}
                      placeholder="https://drive.google.com/..."
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                      Floor Instructions
                    </label>
                    <input
                      type="text"
                      value={cleanNotes}
                      onChange={(e) => setCleanNotes(e.target.value)}
                      placeholder="Color match notes, call client before packing..."
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15 focus:outline-none"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ──────────────── STEP 3: SCHEDULE, HANDOFF, COST (₱) & REVIEW ──────────────── */}
          {step === 3 && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Left Panel: Schedule & Fulfillment */}
              <div className="lg:col-span-7 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
                  <div>
                    <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5 mb-1.5">
                      <Calendar className="h-3.5 w-3.5 text-indigo-600" />
                      Due Date
                    </label>
                    <input
                      type="date"
                      value={deadline}
                      onChange={(e) => setDeadline(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50/60 px-3 py-2 text-xs font-semibold text-slate-900 focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15 focus:outline-none"
                    />
                    <div className="flex flex-wrap gap-1.5 mt-2">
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
                          className="rounded-lg border border-indigo-200 bg-indigo-50/60 hover:bg-indigo-100 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 transition-colors duration-100"
                        >
                          {q.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="text-xs font-bold text-slate-700 block mb-1.5">
                      Initial Stage
                    </label>
                    <select
                      value={stageStatus}
                      onChange={(e) => setStageStatus(e.target.value as JobStageStatus)}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50/60 px-3 py-2 text-xs font-semibold text-indigo-900 focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15 focus:outline-none"
                    >
                      {activePipelineStages.map((s) => (
                        <option key={s} value={s}>
                          {STAGE_LABELS[s] || s}
                        </option>
                      ))}
                    </select>
                    <p className="text-[11px] text-slate-500 mt-2">
                      Showing {activePipelineStages.length} active stages configured for this ticket.
                    </p>
                  </div>
                </div>

                {/* Fulfillment Method (Pickup / Local Delivery / 2-Way Overseas Air & Sea) */}
                <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3 shadow-2xs">
                  <span className="text-xs font-bold text-slate-900 block">
                    Fulfillment Method
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setReleaseMode('pickup')
                        if (stageStatus === 'Out_For_Delivery') setStageStatus('Ready')
                      }}
                      className={cn(
                        'flex items-center gap-2.5 rounded-xl border p-2.5 text-left transition-colors duration-100',
                        releaseMode === 'pickup'
                          ? 'border-orange-400 bg-orange-50/70 text-orange-950 ring-2 ring-orange-400/20'
                          : 'border-slate-200 bg-slate-50/50 text-slate-600 hover:bg-white'
                      )}
                    >
                      <div
                        className={cn(
                          'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                          releaseMode === 'pickup'
                            ? 'bg-orange-500 text-white'
                            : 'bg-orange-100 text-orange-600'
                        )}
                      >
                        <Store className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-bold truncate">Counter Pickup</p>
                        <p className="text-[10px] text-slate-500 truncate">Skips transit</p>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setReleaseMode('delivery')
                        if (dispatchVehicle === 'air_cargo' || dispatchVehicle === 'sea_cargo') {
                          setDispatchVehicle('motorcycle')
                        }
                      }}
                      className={cn(
                        'flex items-center gap-2.5 rounded-xl border p-2.5 text-left transition-colors duration-100',
                        releaseMode === 'delivery'
                          ? 'border-[#D70F64] bg-pink-50/70 text-pink-950 ring-2 ring-pink-500/20'
                          : 'border-slate-200 bg-slate-50/50 text-slate-600 hover:bg-white'
                      )}
                    >
                      <div
                        className={cn(
                          'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                          releaseMode === 'delivery'
                            ? 'bg-[#D70F64] text-white'
                            : 'bg-pink-100 text-[#D70F64]'
                        )}
                      >
                        <Truck className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-bold truncate">Local / PH</p>
                        <p className="text-[10px] text-slate-500 truncate">Rider, Bus, J&amp;T</p>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setReleaseMode('overseas')
                        if (dispatchVehicle !== 'sea_cargo') {
                          setDispatchVehicle('air_cargo')
                        }
                      }}
                      className={cn(
                        'flex items-center gap-2.5 rounded-xl border p-2.5 text-left transition-colors duration-100',
                        releaseMode === 'overseas'
                          ? 'border-sky-500 bg-sky-50/80 text-indigo-950 ring-2 ring-sky-500/20'
                          : 'border-slate-200 bg-slate-50/50 text-slate-600 hover:bg-white'
                      )}
                    >
                      <div
                        className={cn(
                          'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                          releaseMode === 'overseas'
                            ? 'bg-gradient-to-br from-sky-500 to-indigo-600 text-white'
                            : 'bg-sky-100 text-sky-600'
                        )}
                      >
                        <Globe className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-bold truncate">Overseas 2-Way</p>
                        <p className="text-[10px] text-slate-500 truncate">To Airport → Plane</p>
                      </div>
                    </button>
                  </div>

                  {releaseMode === 'delivery' && (
                    <div className="pt-1">
                      <ShippingVehiclePicker
                        compact
                        label="Dispatch Vehicle / Carrier"
                        value={dispatchVehicle || 'motorcycle'}
                        onChange={(vehicle) => {
                          setDispatchVehicle(vehicle)
                          if (vehicle === 'air_cargo' || vehicle === 'sea_cargo') {
                            setReleaseMode('overseas')
                          }
                        }}
                      />
                    </div>
                  )}

                  {releaseMode === 'overseas' && (
                    <div className="rounded-xl border border-sky-200 bg-gradient-to-br from-sky-50/70 via-white to-indigo-50/50 p-3 space-y-3 text-xs">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <span className="text-[10px] font-bold uppercase text-indigo-700 block mb-1">
                            Leg 1 · Transport to Airport / Port
                          </span>
                          <div className="grid grid-cols-4 gap-1 mb-1.5">
                            {[
                              { id: 'motorcycle', label: 'Moto' },
                              { id: 'car', label: 'Sedan' },
                              { id: 'van', label: 'Van' },
                              { id: 'truck', label: 'Truck' },
                            ].map((m) => (
                              <button
                                key={m.id}
                                type="button"
                                onClick={() => setLeg1Vehicle(m.id)}
                                className={cn(
                                  'rounded-lg border py-1 text-[10px] font-bold transition-colors',
                                  leg1Vehicle === m.id
                                    ? 'border-indigo-600 bg-indigo-600 text-white'
                                    : 'border-slate-200 bg-white text-slate-600'
                                )}
                              >
                                {m.label}
                              </button>
                            ))}
                          </div>
                          <input
                            type="text"
                            value={airportHub}
                            onChange={(e) => setAirportHub(e.target.value)}
                            placeholder="e.g. NAIA Cargo T3, DHL Hub Manila..."
                            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                          />
                        </div>

                        <div>
                          <span className="text-[10px] font-bold uppercase text-sky-700 block mb-1">
                            Leg 2 · Air / Sea Carrier &amp; Destination
                          </span>
                          <div className="grid grid-cols-2 gap-1.5 mb-1.5">
                            <button
                              type="button"
                              onClick={() => setDispatchVehicle('air_cargo')}
                              className={cn(
                                'inline-flex items-center justify-center gap-1 rounded-lg border py-1 text-[11px] font-bold transition-colors',
                                dispatchVehicle !== 'sea_cargo'
                                  ? 'border-indigo-600 bg-indigo-600 text-white'
                                  : 'border-slate-200 bg-white text-slate-600'
                              )}
                            >
                              <Plane className="h-3 w-3" /> Air / Plane
                            </button>
                            <button
                              type="button"
                              onClick={() => setDispatchVehicle('sea_cargo')}
                              className={cn(
                                'inline-flex items-center justify-center gap-1 rounded-lg border py-1 text-[11px] font-bold transition-colors',
                                dispatchVehicle === 'sea_cargo'
                                  ? 'border-cyan-600 bg-cyan-600 text-white'
                                  : 'border-slate-200 bg-white text-slate-600'
                              )}
                            >
                              <Ship className="h-3 w-3" /> Sea Cargo
                            </button>
                          </div>
                          <input
                            type="text"
                            value={destinationCountry}
                            onChange={(e) => setDestinationCountry(e.target.value)}
                            placeholder="Country / City (e.g. Dubai UAE, USA)"
                            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                          />
                          <div className="flex flex-wrap gap-1 mt-1">
                            {['Dubai, UAE', 'USA', 'Singapore', 'Japan', 'Australia'].map((c) => (
                              <button
                                key={c}
                                type="button"
                                onClick={() => setDestinationCountry(c)}
                                className="rounded bg-sky-100/80 hover:bg-sky-200/80 px-1.5 py-0.5 text-[9px] font-bold text-sky-800"
                              >
                                {c}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 border-t border-sky-100">
                        <input
                          type="text"
                          value={intlAwb}
                          onChange={(e) => setIntlAwb(e.target.value)}
                          placeholder="Intl AWB / Flight # (optional)"
                          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-900"
                        />
                        <input
                          type="text"
                          value={packageSpecs}
                          onChange={(e) => setPackageSpecs(e.target.value)}
                          placeholder="Boxes & Weight (e.g. 2 Boxes · 12kg Apparel)"
                          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] text-slate-900"
                        />
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Right Panel: Costing (₱) + Colorful Ticket Summary */}
              <div className="lg:col-span-5 space-y-4">
                <div className="rounded-2xl border border-emerald-200/80 bg-white p-4 space-y-3 shadow-2xs">
                  <div className="flex items-center gap-2">
                    <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700">
                      <PesoIcon className="h-3.5 w-3.5" />
                    </span>
                    <span className="text-xs font-bold text-slate-900">
                      Job Valuation &amp; Costs (PHP)
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                        Materials (₱)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={materialCost}
                        onChange={(e) => handleMaterialChange(e.target.value)}
                        placeholder="0.00"
                        className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs font-semibold text-slate-900 tabular-nums focus:bg-white focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/15 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                        Labor / Sewing (₱)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={sewerCost}
                        onChange={(e) => handleSewerChange(e.target.value)}
                        placeholder="0.00"
                        className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs font-semibold text-slate-900 tabular-nums focus:bg-white focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/15 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-[11px] font-bold text-emerald-700 block mb-1">
                      Total Est. Job Value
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
                        className="w-full rounded-xl border border-emerald-300 bg-emerald-50/50 pl-8 pr-3 py-2.5 text-sm font-bold text-emerald-800 tabular-nums focus:bg-white focus:border-emerald-500 focus:outline-none"
                      />
                    </div>
                  </div>
                </div>

                {/* Lively Gradient Summary Card */}
                <div className="rounded-2xl border border-indigo-200 bg-gradient-to-br from-indigo-50/80 via-white to-emerald-50/70 p-4 space-y-2.5 text-xs shadow-2xs">
                  <div className="flex items-center justify-between pb-2 border-b border-indigo-100">
                    <span className="inline-flex items-center gap-1.5 font-bold text-indigo-950">
                      <Receipt className="h-3.5 w-3.5 text-indigo-600" />
                      Ticket Summary
                    </span>
                    <span className="rounded-md bg-indigo-100 px-2 py-0.5 font-mono text-[11px] font-bold text-indigo-700">
                      {jobNumber || 'NEW'}
                    </span>
                  </div>
                  <div className="space-y-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500">Customer</span>
                      <span className="font-semibold text-slate-900 truncate">{displayClientName}</span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500">Department</span>
                      <span className="font-semibold text-indigo-700 truncate">{effectiveAreaName}</span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500">Workflow Route</span>
                      <span className="rounded-full bg-violet-100 px-2 py-0.5 text-[11px] font-bold text-violet-700">
                        {activePipelineStages.length} Stages
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500">Fulfillment</span>
                      <span
                        className={cn(
                          'rounded-full px-2 py-0.5 text-[11px] font-bold truncate',
                          releaseMode === 'overseas'
                            ? 'bg-sky-100 text-indigo-800'
                            : releaseMode === 'delivery'
                            ? 'bg-pink-100 text-[#D70F64]'
                            : 'bg-orange-100 text-orange-800'
                        )}
                      >
                        {releaseMode === 'overseas'
                          ? `Overseas → ${destinationCountry || 'Abroad'}`
                          : releaseMode === 'delivery'
                          ? 'Local / PH Delivery'
                          : 'Counter Pickup'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500">Due Date</span>
                      <span className="font-semibold text-slate-900">{deadline || 'Not set'}</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Lively Colored Footer (Zero Black) */}
        <div className="shrink-0 bg-gradient-to-r from-indigo-50/50 via-white to-violet-50/50 border-t border-indigo-100 px-5 sm:px-6 py-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            {step > 1 ? (
              <button
                type="button"
                onClick={() => setStep((s) => (s === 3 ? 2 : 1))}
                className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-white px-4 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 transition-colors duration-100"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                Back
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 transition-colors duration-100"
              >
                Cancel
              </button>
            )}
            <span className="hidden sm:inline rounded-full bg-indigo-100/70 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700">
              Step {step} of 3
            </span>
          </div>

          <div className="flex items-center gap-2">
            {step < 3 ? (
              <>
                {jobToEdit && (
                  <button
                    type="button"
                    onClick={handleSave}
                    disabled={isSubmitting}
                    className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 transition-colors duration-100 disabled:opacity-50"
                  >
                    Save Changes
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setStep((s) => (s === 1 ? 2 : 3))}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 px-5 py-2 text-xs font-semibold text-white shadow-sm shadow-indigo-500/20 transition-colors duration-100"
                >
                  <span>Continue</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={handleSave}
                disabled={isSubmitting}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 via-violet-600 to-emerald-600 hover:opacity-95 px-5 py-2 text-xs font-semibold text-white shadow-md shadow-indigo-500/25 transition-opacity duration-100 disabled:opacity-50"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Saving...</span>
                  </>
                ) : (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    <span>{jobToEdit ? 'Save Changes' : 'Create Job Ticket'}</span>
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

export default function JobOrderFormModal(props: JobOrderFormModalProps) {
  if (!props.isOpen) return null
  return <JobOrderModalInner {...props} />
}
