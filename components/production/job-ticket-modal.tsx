'use client'

import { useRef } from 'react'
import Link from 'next/link'
import {
  X,
  Printer,
  Calendar,
  Layers,
  User,
  Building,
  CheckCircle2,
  AlertTriangle,
  ExternalLink,
  ChevronRight,
  ChevronLeft,
  Clock,
  Sparkles,
  MapPin,
  Tag,
  FileText,
  Edit2,
  Ban,
  Trash2,
  RotateCcw,
} from 'lucide-react'
import { JobOrder, JobStageStatus } from '@/types/production'
import { getLoyaltyBadge } from '@/components/pos/pos-customer-selector'
import { cn } from '@/lib/utils'
import { VehicleBadge } from '@/components/ui/shipping-vehicle-picker'
import DeliveryTransitTracker from '@/components/ui/delivery-transit-tracker'
import {
  resolveCanonicalJobStage,
  stripSystemMarkers,
  jobToDeliveryTransitData,
  isJobDeliveryOrder,
  resolveJobCustomer,
  getJobPipelineStages,
  extractJobShipmentMeta,
} from '@/lib/production-stage-utils'

interface Props {
  job: JobOrder | null
  isOpen: boolean
  onClose: () => void
  onUpdateStage: (jobId: string, nextStage: JobStageStatus) => void
  onEdit?: (job: JobOrder) => void
  onVoid?: (job: JobOrder) => void
  onDelete?: (job: JobOrder) => void
  onOpenTransitTracker?: (job: JobOrder) => void
}

const MODAL_STAGES: Array<{ id: JobStageStatus; label: string; step: number }> = [
  { id: 'Queued', label: '1. Queued', step: 1 },
  { id: 'Pre_Press', label: '2. Pre-Press', step: 2 },
  { id: 'Printing', label: '3. Printing', step: 3 },
  { id: 'Finishing', label: '4. Sewing / Cut', step: 4 },
  { id: 'Quality_Check', label: '5. QC Check', step: 5 },
  { id: 'Ready', label: '6. Ready Pickup', step: 6 },
  { id: 'Out_For_Delivery', label: '7. Out for Delivery', step: 7 },
  { id: 'Done', label: '8. Claimed', step: 8 },
]

const PHP = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' })

export default function JobTicketModal({
  job,
  isOpen,
  onClose,
  onUpdateStage,
  onEdit,
  onVoid,
  onDelete,
  onOpenTransitTracker,
}: Props) {
  const printRef = useRef<HTMLDivElement>(null)

  if (!isOpen || !job) return null

  const resolvedCustomer = resolveJobCustomer(job)
  const customer = job.sales_orders?.customers
  const salesOrder = job.sales_orders
  const overdue = job.deadline ? new Date(job.deadline) < new Date(new Date().setHours(0, 0, 0, 0)) : false
  const loyaltyInfo =
    resolvedCustomer.loyalty_tier || resolvedCustomer.customer_type
      ? getLoyaltyBadge(
          resolvedCustomer.loyalty_tier as any,
          resolvedCustomer.customer_type as any
        )
      : null
  const canonicalStage = resolveCanonicalJobStage(job)
  const cleanNotes = stripSystemMarkers(job.notes)
  const isDelivery = isJobDeliveryOrder(job)
  const pipelineStages = getJobPipelineStages(job)
  const shipmentMeta = extractJobShipmentMeta(job.notes)
  const showTransitBanner = canonicalStage === 'Out_For_Delivery' || isDelivery

  const handlePrint = () => {
    window.print()
  }

  const branchLabel = job.branch_id === 'manila_branch' ? 'JAPA Manila Hub' : 'JAPA Dagupan (Main Branch)'

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs overflow-y-auto animate-in fade-in duration-200">
      <div
        className="relative my-6 w-full max-w-2xl bg-white rounded-3xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Header Bar */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50/80">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-indigo-600 text-white shadow-2xs">
              <Layers className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-black text-slate-900 font-mono tracking-tight">
                  {job.job_number}
                </h2>
                {job.priority === 'Rush' && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-100 text-rose-700 border border-rose-300 animate-pulse">
                    ⚡ RUSH PRIORITY
                  </span>
                )}
                {job.priority === 'High' && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-300">
                    High Priority
                  </span>
                )}
                {isDelivery && (job.dispatch_vehicle || salesOrder?.dispatch_vehicle) ? (
                  <VehicleBadge vehicleId={job.dispatch_vehicle || salesOrder?.dispatch_vehicle} compact />
                ) : isDelivery ? (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-pink-100 text-[#D70F64] border border-pink-300">
                    🚚 Delivery
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-teal-100 text-teal-800 border border-teal-300">
                    🏪 Counter Pickup
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500">
                Production Routing Slip &amp; Machine Ticket
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50 transition shadow-2xs active:scale-95"
            >
              <Printer className="h-4 w-4 text-slate-600" />
              <span>Print Slip</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 transition"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Interactive Stage Progress Switcher (screen-only) */}
        <div className="px-6 py-3 border-b border-slate-200 bg-white print:hidden">
          {job.stage_status === 'Cancelled' ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 flex items-center justify-between gap-2 text-xs text-rose-800">
              <span className="font-bold">⚠️ This print ticket is VOIDED / CANCELLED</span>
              <button
                type="button"
                onClick={() => onUpdateStage(job.id, 'Queued')}
                className="inline-flex items-center gap-1 rounded-lg bg-white border border-rose-300 px-2.5 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-100 transition"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Restore to Queue</span>
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 mr-1">
                Move Stage:
              </span>
              {MODAL_STAGES.map((st) => {
                const isActive = canonicalStage === st.id
                const isTransitSkippedForPickup = st.id === 'Out_For_Delivery' && !isDelivery
                const isSkippedStage = !pipelineStages.includes(st.id)
                return (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => onUpdateStage(job.id, st.id)}
                    title={
                      isTransitSkippedForPickup
                        ? 'Pickup orders skip Stage 7 straight to Claimed (click to switch to Delivery)'
                        : isSkippedStage
                        ? `Skipped by default for ${job.production_area || 'this workstation'} (click to force stage)`
                        : undefined
                    }
                    className={cn(
                      'rounded-lg px-2.5 py-1 text-[11px] font-bold transition border',
                      isActive
                        ? st.id === 'Out_For_Delivery'
                          ? 'bg-[#D70F64] text-white border-[#D70F64] shadow-2xs'
                          : 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
                        : isSkippedStage
                        ? 'bg-slate-50/70 text-slate-400 border-dashed border-slate-200 line-through hover:border-indigo-300 hover:text-indigo-600 hover:no-underline'
                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:border-indigo-300 hover:text-indigo-700'
                    )}
                  >
                    {st.label}
                  </button>
                )
              })}
            </div>
          )}
        </div>

        {/* Printable Ticket Area */}
        <div ref={printRef} className="p-6 overflow-y-auto max-h-[75vh] space-y-5 text-slate-800">
          {/* Header Banner for Printed Sheet */}
          <div className="text-center pb-4 border-b-2 border-dashed border-slate-200">
            <p className="text-lg font-black tracking-widest text-slate-900">JAPA GLOBAL DIGITAL</p>
            <p className="text-xs font-semibold text-slate-600">{branchLabel}</p>
            <p className="text-[10px] text-slate-400 mt-0.5 font-mono">
              WORK ORDER & PRODUCTION ROUTING SLIP
            </p>
          </div>

          {/* Core Info Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            {/* Left: Job & Customer Details */}
            <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/50 p-4">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                Client & Order Identity
              </span>

              <div>
                <span className="text-slate-500 text-[11px] block">Customer / Account:</span>
                <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                  {resolvedCustomer.name !== 'Walk-in Customer' ? (
                    <Link
                      href={`/customers?search=${encodeURIComponent(resolvedCustomer.name)}`}
                      className="font-bold text-indigo-700 hover:underline text-sm inline-flex items-center gap-1"
                    >
                      <span>{resolvedCustomer.name}</span>
                      <ExternalLink className="h-3 w-3 shrink-0" />
                    </Link>
                  ) : (
                    <span className="font-bold text-slate-900 text-sm">Walk-in Customer</span>
                  )}
                  {loyaltyInfo && (
                    <span
                      className={cn(
                        'text-[10px] font-bold px-1.5 py-0.2 rounded-full border',
                        loyaltyInfo.badgeClass
                      )}
                    >
                      {loyaltyInfo.label}
                    </span>
                  )}
                </div>
                {resolvedCustomer.phone && (
                  <p className="font-mono text-slate-600 mt-0.5">
                    📞 {resolvedCustomer.phone}
                  </p>
                )}
              </div>

              {salesOrder && (
                <div className="pt-2 border-t border-slate-200">
                  <span className="text-slate-500 text-[11px] block">Linked Sales Order:</span>
                  <div className="flex items-center justify-between mt-0.5">
                    <Link
                      href={`/sales?search=${encodeURIComponent(salesOrder.order_number)}`}
                      className="font-mono font-bold text-indigo-700 hover:underline inline-flex items-center gap-1"
                    >
                      <span>{salesOrder.order_number}</span>
                      <ExternalLink className="h-3 w-3" />
                    </Link>
                    <span
                      className={cn(
                        'text-[10px] font-bold px-2 py-0.5 rounded-full',
                        salesOrder.payment_status === 'Paid'
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-amber-100 text-amber-800'
                      )}
                    >
                      {salesOrder.payment_status}
                    </span>
                  </div>
                  {salesOrder.balance_due && Number(salesOrder.balance_due) > 0 ? (
                    <p className="text-[11px] text-amber-700 font-bold mt-0.5">
                      Pending Balance on Pickup: {PHP.format(Number(salesOrder.balance_due))}
                    </p>
                  ) : null}
                </div>
              )}
            </div>

            {/* Right: Production Area & Schedule */}
            <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/50 p-4">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                Shop Floor Assignment
              </span>

              <div>
                <span className="text-slate-500 text-[11px] block">Production Area:</span>
                <p className="font-bold text-slate-900 mt-0.5">
                  {job.production_area || 'Large Format Printing'}
                </p>
              </div>

              <div>
                <span className="text-slate-500 text-[11px] block">Assigned Operator / Machine:</span>
                <p className="font-semibold text-slate-800 mt-0.5">
                  {job.assigned_operator || 'Team Operator (Floor Queue)'}
                </p>
              </div>

              <div className="pt-2 border-t border-slate-200 flex items-center justify-between">
                <div>
                  <span className="text-slate-500 text-[11px] block">Target Deadline:</span>
                  <p
                    className={cn(
                      'font-bold mt-0.5',
                      overdue && job.stage_status !== 'Done' && job.stage_status !== 'Completed'
                        ? 'text-rose-600'
                        : 'text-slate-900'
                    )}
                  >
                    {job.deadline
                      ? new Date(job.deadline).toLocaleDateString('en-US', {
                          weekday: 'short',
                          month: 'short',
                          day: 'numeric',
                          year: 'numeric',
                        })
                      : 'No fixed deadline'}
                  </p>
                </div>
                {overdue && job.stage_status !== 'Done' && job.stage_status !== 'Completed' && (
                  <span className="text-[10px] font-bold text-rose-700 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded-full">
                    ⚠️ Overdue
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Foodpanda-Style Live Delivery / Dispatch Tracker */}
          {showTransitBanner && (
            <div className="print:hidden">
              <DeliveryTransitTracker
                data={jobToDeliveryTransitData(job)}
                variant="mini"
                onOpenFullTracker={
                  onOpenTransitTracker
                    ? () => {
                        onClose()
                        onOpenTransitTracker(job)
                      }
                    : undefined
                }
              />
            </div>
          )}

          {/* Printed Overseas 2-Way Route Details (visible on printed slip & modal) */}
          {shipmentMeta?.isOverseas && (
            <div className="rounded-2xl border border-sky-200 bg-sky-50/50 p-3.5 text-xs space-y-1">
              <span className="text-[10px] font-black uppercase tracking-wider text-sky-700 block">
                Overseas 2-Way Shipping Route
              </span>
              <p className="font-semibold text-slate-800">
                Leg 1: {shipmentMeta.leg1Vehicle?.toUpperCase() || 'VAN'} → {shipmentMeta.airportHub || 'Airport / Port'} · Leg 2: {job.dispatch_vehicle === 'sea_cargo' ? 'Sea Vessel' : 'Air Freight'} → {shipmentMeta.destinationCountry || 'Destination'}
              </p>
              {(shipmentMeta.intlAwb || shipmentMeta.packageSpecs) && (
                <p className="text-[11px] text-slate-600 font-mono">
                  {shipmentMeta.intlAwb ? `AWB: ${shipmentMeta.intlAwb}` : ''}{shipmentMeta.intlAwb && shipmentMeta.packageSpecs ? ' · ' : ''}{shipmentMeta.packageSpecs || ''}
                </p>
              )}
            </div>
          )}

          {/* Specifications Box */}
          <div className="rounded-2xl border border-indigo-100 bg-indigo-50/40 p-4 space-y-1.5">
            <span className="text-[10px] font-black uppercase tracking-wider text-indigo-700 flex items-center gap-1.5">
              <FileText className="h-3.5 w-3.5" />
              Technical Specifications & Finishing
            </span>
            <p className="text-xs font-medium text-slate-800 whitespace-pre-wrap leading-relaxed">
              {job.specifications ||
                'No special specifications entered. Check linked sales order line items.'}
            </p>
          </div>

          {/* Job Costing Summary (if recorded) */}
          {((Number(job.material_cost) || 0) > 0 || (Number(job.sewer_cost) || 0) > 0 || (Number(job.estimated_cost) || 0) > 0) && (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/40 p-3.5 grid grid-cols-3 gap-3 text-xs">
              <div>
                <span className="text-[10px] font-bold uppercase text-slate-500">Material Cost</span>
                <p className="font-bold text-slate-900">{PHP.format(Number(job.material_cost) || 0)}</p>
              </div>
              <div>
                <span className="text-[10px] font-bold uppercase text-slate-500">Sewer / Subcon Cost</span>
                <p className="font-bold text-slate-900">{PHP.format(Number(job.sewer_cost) || 0)}</p>
              </div>
              <div>
                <span className="text-[10px] font-bold uppercase text-slate-500">Est. Total Cost</span>
                <div className="flex items-center justify-between gap-2">
                  <p className="font-extrabold text-emerald-700">{PHP.format(Number(job.estimated_cost) || 0)}</p>
                  {Number(job.sewer_cost) > 0 && (
                    <Link
                      href="/purchasing?type=subcon"
                      className="text-[10px] font-bold text-amber-800 bg-amber-100 border border-amber-200 px-2 py-0.5 rounded-lg hover:bg-amber-200 transition"
                    >
                      Pay Sewer PO →
                    </Link>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Artwork Proof & Notes */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div className="rounded-2xl border border-slate-200 p-3.5 space-y-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Artwork / Cloud Asset Proof
              </span>
              {job.artwork_url ? (
                <a
                  href={job.artwork_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs font-semibold text-indigo-600 hover:text-indigo-800 flex items-center gap-1 truncate"
                >
                  <span className="truncate">{job.artwork_url}</span>
                  <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                </a>
              ) : (
                <p className="text-slate-400 text-xs">No artwork link attached</p>
              )}
            </div>

            <div className="rounded-2xl border border-slate-200 p-3.5 space-y-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Operator / Shop Notes
              </span>
              <p className="text-xs text-slate-700 font-medium">
                {cleanNotes || 'None'}
              </p>
            </div>
          </div>

          {/* Quality & Sign-Off Lines for Physical Printouts */}
          <div className="pt-4 border-t-2 border-dashed border-slate-200 grid grid-cols-3 gap-4 text-[10px] text-slate-500">
            <div className="space-y-6">
              <p className="font-bold text-slate-600">Pre-Press Proof Approved:</p>
              <div className="border-b border-slate-300 w-full" />
              <p className="text-[9px]">Client / Supervisor Signature</p>
            </div>
            <div className="space-y-6">
              <p className="font-bold text-slate-600">Machine Print Quality Pass:</p>
              <div className="border-b border-slate-300 w-full" />
              <p className="text-[9px]">Lead Machine Operator</p>
            </div>
            <div className="space-y-6">
              <p className="font-bold text-slate-600">Release & Pickup Acceptance:</p>
              <div className="border-b border-slate-300 w-full" />
              <p className="text-[9px]">Cashier / Releasing Staff</p>
            </div>
          </div>
        </div>

        {/* Modal Action Footer */}
        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2 print:hidden">
          <div className="flex flex-wrap items-center gap-2">
            {onEdit && (
              <button
                type="button"
                onClick={() => {
                  onClose()
                  onEdit(job)
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-700 hover:bg-indigo-100 transition"
              >
                <Edit2 className="h-3.5 w-3.5" />
                <span>Edit Job</span>
              </button>
            )}
            {onVoid && job.stage_status !== 'Cancelled' && (
              <button
                type="button"
                onClick={() => onVoid(job)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-800 hover:bg-amber-100 transition"
              >
                <Ban className="h-3.5 w-3.5" />
                <span>Void Ticket</span>
              </button>
            )}
            {onDelete && (
              <button
                type="button"
                onClick={() => onDelete(job)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100 transition"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Delete</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-200/70 rounded-xl transition"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

