'use client'

import { useState, useEffect, useMemo } from 'react'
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
  ArrowRight,
  ArrowLeft,
  Check,
  DollarSign,
} from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { SalesOrder } from '@/types/sales'
import { JobOrder, JobStageStatus, JobPriority } from '@/types/production'
import ShippingVehiclePicker from '@/components/ui/shipping-vehicle-picker'
import SearchableSelect from '@/components/ui/searchable-select'
import { cn } from '@/lib/utils'

interface JobOrderFormModalProps {
  isOpen: boolean
  onClose: () => void
  onSuccess: (savedJob: JobOrder, isEdit?: boolean) => void
  salesOrders: SalesOrder[]
  defaultBranch?: string
  preselectedOrderId?: string | null
  jobToEdit?: JobOrder | null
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
    hint: 'Cut & sew, eyelets, heat press',
    icon: Scissors,
    activeClass: 'border-rose-500 bg-rose-50 text-rose-900 ring-2 ring-rose-200',
    iconColor: 'text-rose-600',
  },
]

const SPEC_PRESETS = [
  'Full Sublimation Jersey Set (Polydex 200GSM · Heat Press)',
  'Tarpaulin Print w/ 4 Corner Eyelets & Hem Fold',
  'DTF / Vinyl Transfer Print + Heat Press on Shirts',
  'Cut & Sew Bulk Polo / Uniform Batch (Dagupan Sewers)',
  'Sublimation Mugs Printed Full Wrap Boxed',
]

const STAFF_PRESETS = [
  'JAPA Pearly',
  'JAPA Lanie',
  'Somera (Sewer)',
  'Ate Liza (Sewer)',
  'Daisy (Sewer)',
  'Shop Print Team A',
]

export default function JobOrderFormModal({
  isOpen,
  onClose,
  onSuccess,
  salesOrders,
  defaultBranch = 'dagupan_main',
  preselectedOrderId = null,
  jobToEdit = null,
}: JobOrderFormModalProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1)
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
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const salesOrderOptions = useMemo(
    () =>
      salesOrders.map((so) => ({
        value: so.id,
        label: `${so.order_number} · ${so.customers?.name || so.recipient_name || 'Walk-in'}`,
        sublabel: so.customer_notes || so.items?.map((i) => i.item_name).join(', ') || undefined,
        badge: `₱${Number(so.total_amount || 0).toLocaleString()}`,
        searchText: `${so.order_number} ${so.customers?.name || ''} ${so.recipient_name || ''} ${so.customer_notes || ''}`,
      })),
    [salesOrders]
  )

  const applyOrderSelection = (soId: string) => {
    setSalesOrderId(soId)
    if (!soId) return
    const selectedSO = salesOrders.find((so) => so.id === soId)
    if (!selectedSO) return

    setBranchId(selectedSO.branch?.toLowerCase().includes('manila') ? 'manila_branch' : 'dagupan_main')
    if (selectedSO.pickup_date) setDeadline(selectedSO.pickup_date.split('T')[0])
    if (selectedSO.dispatch_vehicle) setDispatchVehicle(selectedSO.dispatch_vehicle)

    // Auto-fill specifications cleanly from itemized order rows!
    if (selectedSO.items && selectedSO.items.length > 0) {
      const itemsText = selectedSO.items
        .map((it) => `${it.quantity}× ${it.item_name}`)
        .join(' · ')
      setSpecifications(itemsText)
      const upper = itemsText.toUpperCase()
      if (upper.includes('SUBLI') || upper.includes('DRIFIT') || upper.includes('POLYDEX') || upper.includes('JERSEY')) {
        setProductionArea('Sublimation & Apparel')
      } else if (upper.includes('TARP') || upper.includes('VINYL') || upper.includes('KYO') || upper.includes('PPF')) {
        setProductionArea('Large Format Printing')
      } else if (upper.includes('MUG')) {
        setProductionArea('Digital Press')
      }
    } else if (selectedSO.customer_notes) {
      setSpecifications(selectedSO.customer_notes)
    }

    if (selectedSO.customer_notes) {
      setNotes(selectedSO.customer_notes)
    }
  }

  useEffect(() => {
    if (!isOpen) return
    setStep(1)
    setErrorMessage(null)

    if (jobToEdit) {
      setJobNumber(jobToEdit.job_number)
      setSalesOrderId(jobToEdit.sales_order_id || '')
      setBranchId(jobToEdit.branch_id || defaultBranch)
      setPriority((jobToEdit.priority as JobPriority) || 'Normal')
      setProductionArea(jobToEdit.production_area || 'Sublimation & Apparel')
      setAssignedOperator(jobToEdit.assigned_operator || 'JAPA Pearly')
      setSpecifications(jobToEdit.specifications || '')
      setNotes(jobToEdit.notes || '')

      const rawStage = jobToEdit.stage_status
      const normalizedStage: JobStageStatus =
        rawStage === 'Pending'
          ? 'Queued'
          : rawStage === 'In_Production'
          ? 'Printing'
          : rawStage === 'Ready_For_Pickup'
          ? 'Ready'
          : rawStage === 'Completed'
          ? 'Done'
          : rawStage
      setStageStatus(normalizedStage)

      setDeadline(jobToEdit.deadline ? jobToEdit.deadline.split('T')[0] : '')
      setArtworkUrl(jobToEdit.artwork_url || '')
      setMaterialCost(jobToEdit.material_cost ? String(jobToEdit.material_cost) : '')
      setSewerCost(jobToEdit.sewer_cost ? String(jobToEdit.sewer_cost) : '')
      setDispatchVehicle(jobToEdit.dispatch_vehicle || '')
      return
    }

    const datePart = new Date().toISOString().slice(2, 7).replace('-', '')
    const randPart = Math.floor(1000 + Math.random() * 9000)
    setJobNumber(`JO-${datePart}-${randPart}`)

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
    setArtworkUrl('')
    setSpecifications('')
    setNotes('')

    if (preselectedOrderId) {
      applyOrderSelection(preselectedOrderId)
    } else {
      setSalesOrderId('')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, defaultBranch, preselectedOrderId, jobToEdit])

  if (!isOpen) return null

  const setDeadlineDaysFromNow = (days: number) => {
    const dt = new Date(Date.now() + days * 24 * 60 * 60 * 1000)
    setDeadline(dt.toISOString().split('T')[0])
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (step < 3) {
      setStep((s) => (s === 1 ? 2 : 3))
      return
    }

    setErrorMessage(null)
    if (!jobNumber.trim()) {
      setErrorMessage('Job order number is required.')
      setStep(1)
      return
    }

    setIsSubmitting(true)
    try {
      const supabase = createClient()
      const matCost = parseFloat(materialCost) || 0
      const sewCost = parseFloat(sewerCost) || 0

      const payload = {
        job_number: jobNumber.trim(),
        sales_order_id: salesOrderId || null,
        branch_id: branchId,
        priority,
        production_area: productionArea || 'Sublimation & Apparel',
        assigned_operator: assignedOperator.trim() || null,
        specifications: specifications.trim() || null,
        notes: notes.trim() || null,
        stage_status: stageStatus,
        deadline: deadline || null,
        artwork_url: artworkUrl.trim() || null,
        material_cost: matCost,
        sewer_cost: sewCost,
        estimated_cost: matCost + sewCost,
        dispatch_vehicle: dispatchVehicle || null,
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
          throw new Error(`A job order with number "${jobNumber}" already exists.`)
        }
        throw new Error(res.error.message || `Failed to ${jobToEdit ? 'update' : 'create'} job order.`)
      }

      // Sync linked sales order stage if stage was updated on edit
      if (payload.sales_order_id) {
        if (stageStatus === 'Ready') {
          await supabase.from('sales_orders').update({ order_status: 'Ready', fulfillment_status: 'ready_for_pickup' }).eq('id', payload.sales_order_id)
        } else if (stageStatus === 'Done') {
          await supabase.from('sales_orders').update({ order_status: 'Delivered', fulfillment_status: 'handed_over' }).eq('id', payload.sales_order_id)
        } else if (stageStatus === 'Cancelled') {
          await supabase.from('sales_orders').update({ order_status: 'Pending', fulfillment_status: 'pending_staging' }).eq('id', payload.sales_order_id)
        } else if (['Pre_Press', 'Printing', 'Finishing', 'Quality_Check'].includes(stageStatus)) {
          await supabase.from('sales_orders').update({ order_status: 'In_Production', fulfillment_status: 'in_production' }).eq('id', payload.sales_order_id)
        }
      }

      onSuccess(res.data as JobOrder, Boolean(jobToEdit))
      onClose()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'An unexpected error occurred.'
      setErrorMessage(msg)
    } finally {
      setIsSubmitting(false)
    }
  }

  const totalCost = (parseFloat(materialCost) || 0) + (parseFloat(sewerCost) || 0)
  const linkedOrder = salesOrders.find((so) => so.id === salesOrderId)

  const STEP_META = [
    { num: 1 as const, label: '1. Job & Order' },
    { num: 2 as const, label: '2. Specs & Team' },
    { num: 3 as const, label: '3. Cost & Date' },
  ]

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-2xl rounded-3xl bg-white shadow-2xl border border-slate-200 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Colorful Gradient Stepper Header */}
        <div className="bg-gradient-to-r from-indigo-600 via-violet-600 to-blue-600 px-6 py-5 text-white">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-black tracking-tight">
                  {jobToEdit ? `Edit Job Ticket · ${jobToEdit.job_number}` : 'New Print Job Ticket'}
                </h2>
                <span className="rounded-full bg-white/20 px-2.5 py-0.5 text-[11px] font-bold backdrop-blur-xs">
                  Step {step} of 3
                </span>
              </div>
              <p className="text-xs text-indigo-100 mt-0.5">
                {jobToEdit
                  ? 'Update workstation, priority, specs, deadlines, or job costing cleanly.'
                  : 'Create a shop floor ticket in 3 quick steps — clean & easy to read.'}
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

          {/* Clickable 3-Step Visual Bar */}
          <div className="mt-4 grid grid-cols-3 gap-2">
            {STEP_META.map((s) => {
              const isCurrent = step === s.num
              const isDone = step > s.num
              return (
                <button
                  key={s.num}
                  type="button"
                  onClick={() => setStep(s.num)}
                  className={cn(
                    'flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition',
                    isCurrent
                      ? 'bg-white text-indigo-700 shadow-md'
                      : isDone
                      ? 'bg-emerald-400/25 text-white border border-emerald-300/40'
                      : 'bg-white/10 text-indigo-100 hover:bg-white/20'
                  )}
                >
                  {isDone && <Check className="h-3.5 w-3.5 text-emerald-300" />}
                  <span>{s.label}</span>
                </button>
              )
            })}
          </div>
        </div>

        {/* Error Alert */}
        {errorMessage && (
          <div className="mx-6 mt-4 flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-800">
            <AlertCircle className="h-4 w-4 shrink-0 text-red-600 mt-0.5" />
            <div className="flex-1">
              <p className="font-semibold">Unable to create ticket</p>
              <p className="mt-0.5">{errorMessage}</p>
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {/* ── STEP 1: WHAT PRINT JOB & WHICH ORDER ────────────────────── */}
          {step === 1 && (
            <div className="space-y-4 animate-in fade-in duration-150">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-2">
                  1. Pick Print Workstation / Type
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {PRINT_AREAS.map((area) => {
                    const Icon = area.icon
                    const isSelected = productionArea === area.id
                    return (
                      <button
                        key={area.id}
                        type="button"
                        onClick={() => setProductionArea(area.id)}
                        className={cn(
                          'flex items-start gap-2.5 rounded-2xl border p-3 text-left transition',
                          isSelected
                            ? area.activeClass
                            : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                        )}
                      >
                        <Icon className={cn('h-4 w-4 shrink-0 mt-0.5', isSelected ? area.iconColor : 'text-slate-400')} />
                        <div className="min-w-0">
                          <p className="text-xs font-bold leading-tight">{area.label}</p>
                          <p className="text-[10px] opacity-75 mt-0.5">{area.hint}</p>
                        </div>
                      </button>
                    )
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Job Ticket # <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <Layers className="absolute left-3 top-2.5 h-4 w-4 text-indigo-500" />
                    <input
                      type="text"
                      required
                      value={jobNumber}
                      onChange={(e) => setJobNumber(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 py-2 pl-9 pr-3 text-xs font-mono font-bold text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Store Facility
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {[
                      { id: 'dagupan_main', label: 'Dagupan Main' },
                      { id: 'manila_branch', label: 'Manila Hub' },
                    ].map((b) => (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => setBranchId(b.id)}
                        className={cn(
                          'flex items-center justify-center gap-1.5 rounded-xl border py-2 text-xs font-bold transition',
                          branchId === b.id
                            ? 'border-emerald-500 bg-emerald-50 text-emerald-800'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                        )}
                      >
                        <MapPin className="h-3.5 w-3.5" />
                        <span>{b.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Link Existing Customer Order (Optional — auto-fills items!)
                </label>
                <SearchableSelect
                  value={salesOrderId}
                  onChange={applyOrderSelection}
                  emptyOptionValue=""
                  emptyOptionLabel="Standalone Print Ticket (No order linked)"
                  placeholder="Standalone Print Ticket (No order linked)"
                  searchPlaceholder="Search order number, customer, or item…"
                  leadingIcon={<FileText className="h-4 w-4 text-slate-400" />}
                  options={salesOrderOptions}
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Priority Level
                </label>
                <div className="grid grid-cols-4 gap-2">
                  {(['Low', 'Normal', 'High', 'Rush'] as JobPriority[]).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setPriority(p)}
                      className={cn(
                        'flex items-center justify-center gap-1 py-2 px-3 text-xs font-bold rounded-xl border transition',
                        priority === p
                          ? p === 'Rush'
                            ? 'bg-rose-600 text-white border-rose-700 shadow-xs'
                            : p === 'High'
                            ? 'bg-amber-500 text-white border-amber-600 shadow-xs'
                            : 'bg-indigo-600 text-white border-indigo-700 shadow-xs'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      )}
                    >
                      {p === 'Rush' && <Zap className="h-3.5 w-3.5" />}
                      <span>{p}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* ── STEP 2: PRINT SPECS, OPERATOR & ARTWORK ─────────────────── */}
          {step === 2 && (
            <div className="space-y-4 animate-in fade-in duration-150">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-bold text-slate-700">
                    Print Size, Fabric &amp; Finishing Details
                  </label>
                  <span className="text-[11px] text-slate-400">1-click presets below</span>
                </div>
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {SPEC_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setSpecifications((prev) => (prev ? `${prev}\n${preset}` : preset))}
                      className="rounded-lg border border-indigo-200 bg-indigo-50/70 px-2.5 py-1 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-100 transition"
                    >
                      + {preset.split('(')[0].trim()}
                    </button>
                  ))}
                </div>
                <textarea
                  rows={3}
                  value={specifications}
                  onChange={(e) => setSpecifications(e.target.value)}
                  placeholder="Describe size, shirt counts, colors, grommets, or sewing instructions..."
                  className="w-full rounded-xl border border-slate-300 p-3 text-xs text-slate-900 placeholder-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100 resize-none leading-relaxed"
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
                        'rounded-lg border px-2.5 py-1 text-[11px] font-bold transition',
                        assignedOperator === st
                          ? 'bg-emerald-600 text-white border-emerald-700'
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
                    placeholder="Or type operator / sewer name..."
                    className="w-full rounded-xl border border-slate-300 py-2 pl-9 pr-3 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Artwork Link (Google Drive / Canva)
                  </label>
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
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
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
          )}

          {/* ── STEP 3: SCHEDULE, COSTING & DELIVERY VEHICLE ────────────── */}
          {step === 3 && (
            <div className="space-y-4 animate-in fade-in duration-150">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Target Due Date
                  </label>
                  <div className="flex gap-1.5 mb-2">
                    {[
                      { label: 'Today', days: 0 },
                      { label: 'Tomorrow', days: 1 },
                      { label: '+2 Days', days: 2 },
                      { label: '+5 Days', days: 5 },
                    ].map((d) => (
                      <button
                        key={d.label}
                        type="button"
                        onClick={() => setDeadlineDaysFromNow(d.days)}
                        className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-indigo-50 hover:text-indigo-700 transition"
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

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Starting Print Stage
                  </label>
                  <select
                    value={stageStatus}
                    onChange={(e) => setStageStatus(e.target.value as JobStageStatus)}
                    className="w-full rounded-xl border border-slate-300 py-2.5 px-3 text-xs font-bold text-slate-900 bg-white focus:border-indigo-500 focus:outline-none mt-7"
                  >
                    <option value="Queued">1. Queued (Intake)</option>
                    <option value="Pre_Press">2. Pre-Press / Artwork</option>
                    <option value="Printing">3. Printing / Heat Press</option>
                    <option value="Finishing">4. Sewing &amp; Finishing</option>
                    <option value="Quality_Check">5. QC Check</option>
                    <option value="Ready">6. Ready for Pickup</option>
                    {jobToEdit && <option value="Done">7. Completed / Claimed</option>}
                    {jobToEdit && <option value="Cancelled">Voided / Cancelled</option>}
                  </select>
                </div>
              </div>

              {/* Costing Strip */}
              <div className="rounded-2xl border border-indigo-200 bg-indigo-50/50 p-3.5 grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">Material Cost (₱)</label>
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
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">Sewer Cost (₱)</label>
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
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">Total Est. Cost</label>
                  <div className="flex items-center gap-1 rounded-lg border border-indigo-300 bg-white px-2.5 py-1.5 text-xs font-black text-indigo-800">
                    <DollarSign className="h-3.5 w-3.5 text-indigo-600" />
                    <span>₱{totalCost.toLocaleString('en-PH', { minimumFractionDigits: 2 })}</span>
                  </div>
                </div>
              </div>

              <ShippingVehiclePicker
                compact
                label="Delivery Vehicle (if shipping)"
                value={dispatchVehicle}
                onChange={setDispatchVehicle}
              />

              {/* Compact Review Summary */}
              <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-700 flex flex-wrap items-center justify-between gap-2">
                <span>
                  <strong className="text-slate-900">{jobNumber}</strong> · {productionArea} ·{' '}
                  <strong className="text-indigo-700">{assignedOperator}</strong>
                </span>
                <span className="font-semibold text-slate-500">
                  {linkedOrder ? `Order ${linkedOrder.order_number}` : 'Standalone'} · Due {deadline || 'TBD'}
                </span>
              </div>
            </div>
          )}

          {/* ── Navigation Footer ──────────────────────────────────────── */}
          <div className="flex items-center justify-between gap-3 pt-4 border-t border-slate-100">
            <div>
              {step > 1 ? (
                <button
                  type="button"
                  onClick={() => setStep((s) => (s === 3 ? 2 : 1))}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 transition"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>Back</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-500 hover:bg-slate-100 transition"
                >
                  Cancel
                </button>
              )}
            </div>

            {step < 3 ? (
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-5 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-indigo-700 transition"
              >
                <span>Next Step</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            ) : (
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
            )}
          </div>
        </form>
      </div>
    </div>
  )
}
