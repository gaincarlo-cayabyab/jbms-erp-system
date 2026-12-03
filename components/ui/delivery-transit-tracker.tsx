'use client'

import { useState, useEffect } from 'react'
import { toast } from 'sonner'
import {
  MapPin,
  Store,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Phone,
  Truck,
  X,
  PackageCheck,
  Navigation,
  Sparkles,
} from 'lucide-react'
import ShippingVehiclePicker, {
  DISPATCH_VEHICLES,
  VehicleSvgIcon,
  type DispatchVehicleId,
} from './shipping-vehicle-picker'
import { cn } from '@/lib/utils'

export type TransitPhase = 'packed' | 'out_for_delivery' | 'delivered'

export interface DeliveryTransitData {
  id: string
  orderNumber?: string | null
  jobNumber?: string | null
  customerName: string
  phone?: string | null
  address?: string | null
  branchLabel: string
  dispatchVehicle?: string | null
  courierName?: string | null
  trackingNumber?: string | null
  shippingFee?: number | null
  dueDate?: string | null
  phase: TransitPhase
}

export interface TransitDispatchUpdate {
  dispatchVehicle?: string
  courierName?: string
  trackingNumber?: string
}

interface DeliveryTransitTrackerProps {
  data: DeliveryTransitData
  variant?: 'card' | 'mini'
  isUpdating?: boolean
  onStartTransit?: (update: TransitDispatchUpdate) => Promise<void> | void
  onMarkDelivered?: () => Promise<void> | void
  onOpenFullTracker?: () => void
}

function getVehicleMeta(vehicleId?: string | null) {
  return DISPATCH_VEHICLES.find((v) => v.id === vehicleId) || DISPATCH_VEHICLES[0]
}

export default function DeliveryTransitTracker({
  data,
  variant = 'card',
  isUpdating = false,
  onStartTransit,
  onMarkDelivered,
  onOpenFullTracker,
}: DeliveryTransitTrackerProps) {
  const [vehicle, setVehicle] = useState<string>(data.dispatchVehicle || 'motorcycle')
  const [courierName, setCourierName] = useState<string>(
    data.courierName || getVehicleMeta(data.dispatchVehicle).defaultCourier
  )
  const [trackingNumber, setTrackingNumber] = useState<string>(data.trackingNumber || '')
  const [showEditDispatch, setShowEditDispatch] = useState(false)

  useEffect(() => {
    setVehicle(data.dispatchVehicle || 'motorcycle')
    setCourierName(data.courierName || getVehicleMeta(data.dispatchVehicle).defaultCourier)
    setTrackingNumber(data.trackingNumber || '')
  }, [data.id, data.dispatchVehicle, data.courierName, data.trackingNumber])

  const activeVehicleMeta = getVehicleMeta(vehicle)
  const isInTransit = data.phase === 'out_for_delivery'
  const isDelivered = data.phase === 'delivered'
  const isRiderBased =
    vehicle === 'motorcycle' || vehicle === 'car' || vehicle === 'van'

  const copyTracking = (e: React.MouseEvent) => {
    e.stopPropagation()
    if (!data.trackingNumber) return
    navigator.clipboard.writeText(data.trackingNumber)
    toast.success(`Copied tracking # ${data.trackingNumber}`)
  }

  // Compact Embedded Card Strip (used inside Stage 7 Kanban cards & compact rows)
  if (variant === 'mini') {
    const progressPct = isDelivered ? 92 : isInTransit ? 62 : 22

    return (
      <div
        className={cn(
          'rounded-2xl border p-2.5 space-y-2 transition-all',
          isDelivered
            ? 'border-emerald-200 bg-emerald-50/70'
            : isInTransit
            ? 'border-pink-300 bg-gradient-to-br from-pink-50/90 via-white to-orange-50/70 shadow-2xs'
            : 'border-amber-200 bg-amber-50/60'
        )}
      >
        {/* Top Live Status Strip */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="relative flex h-2.5 w-2.5 shrink-0">
              {isInTransit && (
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-pink-500 opacity-75" />
              )}
              <span
                className={cn(
                  'relative inline-flex rounded-full h-2.5 w-2.5',
                  isDelivered ? 'bg-emerald-500' : isInTransit ? 'bg-pink-600' : 'bg-amber-500'
                )}
              />
            </span>
            <span
              className={cn(
                'text-[10px] font-black uppercase tracking-wider truncate',
                isDelivered ? 'text-emerald-800' : isInTransit ? 'text-pink-700' : 'text-amber-800'
              )}
            >
              {isDelivered
                ? 'Delivered to Client'
                : isInTransit
                ? isRiderBased
                  ? 'Rider On The Way'
                  : 'Cargo In Transit'
                : 'Packed · Awaiting Rider'}
            </span>
          </div>

          {onOpenFullTracker && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                onOpenFullTracker()
              }}
              className="shrink-0 inline-flex items-center gap-1 rounded-full bg-white border border-pink-200 px-2 py-0.5 text-[10px] font-bold text-pink-700 hover:bg-pink-50 transition shadow-2xs"
            >
              <Navigation className="h-2.5 w-2.5" />
              <span>Live Track</span>
            </button>
          )}
        </div>

        {/* Mini Animated Highway Track */}
        <div className="relative rounded-xl bg-gradient-to-b from-sky-50 to-slate-100 border border-slate-200/80 px-2.5 pt-2 pb-1.5 overflow-hidden">
          <div className="flex items-center justify-between text-[9px] font-bold text-slate-500 mb-2">
            <span className="inline-flex items-center gap-1 truncate max-w-[95px]">
              <Store className="h-2.5 w-2.5 text-indigo-600 shrink-0" />
              <span className="truncate">{data.branchLabel}</span>
            </span>
            <span className="inline-flex items-center gap-1 truncate max-w-[115px] text-slate-700">
              <span className="truncate">{data.address || data.customerName}</span>
              <MapPin className="h-2.5 w-2.5 text-pink-600 shrink-0" />
            </span>
          </div>

          {/* Tarmac Roadbed */}
          <div className="relative h-6 flex items-center">
            <div className="w-full h-2.5 rounded-full bg-slate-700 overflow-hidden relative shadow-inner">
              <div
                className={cn(
                  'h-full rounded-full transition-all duration-700',
                  isDelivered ? 'bg-emerald-500' : 'bg-gradient-to-r from-indigo-500 via-pink-500 to-rose-500'
                )}
                style={{ width: `${progressPct}%` }}
              />
              {isInTransit && (
                <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 h-[2px] animate-road-dash opacity-80" />
              )}
            </div>

            {/* Gliding Vehicle Illustration */}
            <div
              className="absolute -top-2 -translate-x-1/2 transition-all duration-700"
              style={{ left: `${progressPct}%` }}
            >
              <div className={cn(isInTransit && 'animate-transit-glide')}>
                <VehicleSvgIcon vehicle={vehicle} className="w-10 h-6 drop-shadow-xs" />
              </div>
            </div>
          </div>
        </div>

        {/* Courier & Tracking Pill Footer */}
        {(data.courierName || data.trackingNumber) && (
          <div className="flex items-center justify-between gap-2 text-[10px]">
            <span className="font-semibold text-slate-700 truncate">
              {data.courierName || activeVehicleMeta.defaultCourier}
            </span>
            {data.trackingNumber && (
              <button
                type="button"
                onClick={copyTracking}
                className="inline-flex items-center gap-1 rounded bg-white border border-slate-200 px-1.5 py-0.5 font-mono font-bold text-indigo-700 hover:bg-indigo-50"
                title="Copy tracking number"
              >
                <span>{data.trackingNumber}</span>
                <Copy className="h-2.5 w-2.5" />
              </button>
            )}
          </div>
        )}
      </div>
    )
  }

  // Full Foodpanda-Inspired Live Tracker Card
  const steps = [
    { label: 'Printed & QC', done: true },
    { label: 'Packed', done: true },
    {
      label: isInTransit ? 'In Transit' : 'Out for Delivery',
      done: isDelivered,
      active: isInTransit,
    },
    { label: 'Delivered', done: isDelivered, active: false },
  ]

  const vehiclePositionPct = isDelivered ? 88 : isInTransit ? 62 : 18

  return (
    <div className="rounded-3xl border border-pink-200/80 bg-white shadow-sm overflow-hidden">
      {/* Foodpanda-Style Pink / Rose / Emerald Status Banner */}
      <div
        className={cn(
          'px-5 py-4 text-white flex flex-wrap items-center justify-between gap-3',
          isDelivered
            ? 'bg-gradient-to-r from-emerald-600 via-teal-600 to-emerald-500'
            : isInTransit
            ? 'bg-gradient-to-r from-[#D70F64] via-rose-600 to-orange-500'
            : 'bg-gradient-to-r from-indigo-600 via-violet-600 to-blue-600'
        )}
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-white/20 backdrop-blur-xs shadow-inner">
            {isDelivered ? (
              <PackageCheck className="h-5 w-5 text-white" />
            ) : isInTransit ? (
              <Truck className="h-5 w-5 text-white animate-pulse" />
            ) : (
              <Clock className="h-5 w-5 text-white" />
            )}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-black uppercase tracking-widest bg-white/20 px-2 py-0.5 rounded-full">
                {isDelivered
                  ? 'Completed Delivery'
                  : isInTransit
                  ? 'Live Transit Tracking'
                  : 'Dispatch Staging'}
              </span>
              {data.jobNumber && (
                <span className="text-[10px] font-mono font-bold text-white/90">
                  {data.jobNumber}
                </span>
              )}
            </div>
            <h3 className="text-base sm:text-lg font-black tracking-tight mt-0.5 truncate">
              {isDelivered
                ? 'Order delivered to customer!'
                : isInTransit
                ? isRiderBased
                  ? `${courierName || activeVehicleMeta.defaultCourier} is on the way!`
                  : `Shipment in transit via ${courierName || activeVehicleMeta.defaultCourier}`
                : 'Packed & waiting for rider pickup'}
            </h3>
          </div>
        </div>

        <div className="text-right shrink-0">
          <span className="block text-[10px] font-bold uppercase tracking-wider text-white/80">
            {data.orderNumber ? `Order ${data.orderNumber}` : 'Shop Dispatch'}
          </span>
          <span className="text-xs font-black">
            {data.dueDate
              ? `Target: ${new Date(data.dueDate).toLocaleDateString('en-US', {
                  month: 'short',
                  day: 'numeric',
                })}`
              : isInTransit
              ? 'Active Route'
              : 'Ready Now'}
          </span>
        </div>
      </div>

      {/* Foodpanda Animated Scenic Map & Highway Scene */}
      <div className="relative bg-gradient-to-b from-sky-100/80 via-indigo-50/40 to-emerald-50/50 px-5 pt-5 pb-4 border-b border-slate-200 overflow-hidden">
        {/* Stylized Backdrop Buildings & Route Clouds */}
        <div className="pointer-events-none absolute inset-x-0 top-3 flex justify-around opacity-25">
          <div className="h-7 w-14 rounded-full bg-white blur-[1px]" />
          <div className="h-5 w-10 rounded-full bg-white blur-[1px] mt-2" />
          <div className="h-8 w-16 rounded-full bg-white blur-[1px]" />
        </div>

        <div className="relative z-10 flex items-center justify-between gap-2 mb-5">
          {/* Origin Branch Pill */}
          <div className="flex items-center gap-2 rounded-2xl bg-white/95 border border-slate-200 px-3 py-1.5 shadow-2xs max-w-[46%]">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-indigo-100 text-indigo-700">
              <Store className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="text-[9px] font-bold uppercase tracking-wider text-slate-400">From Store</p>
              <p className="text-xs font-black text-slate-900 truncate">{data.branchLabel}</p>
            </div>
          </div>

          {/* Destination Pin Pill */}
          <div className="flex items-center gap-2 rounded-2xl bg-white/95 border border-pink-200 px-3 py-1.5 shadow-2xs max-w-[48%] text-right">
            <div className="min-w-0">
              <p className="text-[9px] font-bold uppercase tracking-wider text-pink-600">Drop-off</p>
              <p className="text-xs font-black text-slate-900 truncate">{data.customerName}</p>
            </div>
            <div className="relative flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-pink-100 text-[#D70F64]">
              {isInTransit && (
                <span className="animate-pulse-radar absolute inset-0 rounded-xl border-2 border-pink-500" />
              )}
              <MapPin className="h-4 w-4 relative z-10" />
            </div>
          </div>
        </div>

        {/* Highway Road & Animated Vehicle Track */}
        <div className="relative h-14 flex items-center mt-2">
          {/* Asphalt Highway */}
          <div className="w-full h-4 rounded-full bg-slate-800 shadow-inner relative overflow-hidden border border-slate-900/20">
            <div
              className={cn(
                'h-full rounded-full transition-all duration-700',
                isDelivered
                  ? 'bg-emerald-500/40'
                  : isInTransit
                  ? 'bg-gradient-to-r from-indigo-500/40 via-pink-500/50 to-rose-500/50'
                  : 'bg-slate-600/40'
              )}
              style={{ width: `${vehiclePositionPct}%` }}
            />
            <div
              className={cn(
                'absolute inset-x-0 top-1/2 -translate-y-1/2 h-[2px]',
                isInTransit ? 'animate-road-dash' : 'border-t-2 border-dashed border-white/40'
              )}
            />
          </div>

          {/* Moving Illustrated Vehicle */}
          <div
            className="absolute -top-2 -translate-x-1/2 transition-all duration-700 ease-out"
            style={{ left: `${vehiclePositionPct}%` }}
          >
            <div className={cn('relative', isInTransit && 'animate-transit-glide')}>
              {isInTransit && (
                <span className="absolute -top-5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-[#D70F64] px-2 py-0.5 text-[9px] font-black text-white shadow-sm">
                  ON THE WAY
                </span>
              )}
              <VehicleSvgIcon vehicle={vehicle} className="w-20 h-12 drop-shadow-md" />
            </div>
          </div>
        </div>

        {/* Foodpanda 4-Step Progress Bar */}
        <div className="mt-4 grid grid-cols-4 gap-2">
          {steps.map((step, idx) => (
            <div key={step.label} className="flex flex-col items-center text-center gap-1">
              <div className="flex items-center w-full justify-center relative">
                {idx > 0 && (
                  <div
                    className={cn(
                      'hidden sm:block absolute right-1/2 top-1/2 -translate-y-1/2 w-full h-0.5 -z-0',
                      step.done || step.active ? 'bg-pink-500' : 'bg-slate-200'
                    )}
                  />
                )}
                <span
                  className={cn(
                    'relative z-10 flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-black border-2 transition',
                    step.done
                      ? 'bg-emerald-500 border-emerald-500 text-white'
                      : step.active
                      ? 'bg-[#D70F64] border-pink-200 text-white ring-4 ring-pink-200/70'
                      : 'bg-white border-slate-300 text-slate-400'
                  )}
                >
                  {step.done ? <Check className="h-3.5 w-3.5" /> : idx + 1}
                </span>
              </div>
              <span
                className={cn(
                  'text-[10px] font-bold leading-tight',
                  step.active
                    ? 'text-[#D70F64]'
                    : step.done
                    ? 'text-emerald-700'
                    : 'text-slate-400'
                )}
              >
                {step.label}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Details & Action Controls */}
      <div className="p-4 sm:p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                Rider / Carrier Details
              </span>
              {!isDelivered && onStartTransit && (
                <button
                  type="button"
                  onClick={() => setShowEditDispatch((v) => !v)}
                  className="text-[11px] font-bold text-indigo-600 hover:underline"
                >
                  {showEditDispatch ? 'Hide edit' : 'Edit rider'}
                </button>
              )}
            </div>
            <p className="font-bold text-slate-900">
              {courierName || activeVehicleMeta.defaultCourier}
              <span className="ml-1.5 text-[11px] font-semibold text-slate-500">
                ({activeVehicleMeta.label})
              </span>
            </p>
            {trackingNumber ? (
              <div className="flex items-center gap-1.5">
                <span className="text-slate-500">Waybill #:</span>
                <button
                  type="button"
                  onClick={copyTracking}
                  className="inline-flex items-center gap-1 font-mono font-bold text-indigo-700 bg-white border border-indigo-200 rounded-md px-2 py-0.5 hover:bg-indigo-50"
                >
                  <span>{trackingNumber}</span>
                  <Copy className="h-3 w-3" />
                </button>
              </div>
            ) : (
              <p className="text-[11px] text-slate-400 italic">No waybill / plate assigned yet</p>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3 space-y-1">
            <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">
              Recipient &amp; Destination
            </span>
            <p className="font-bold text-slate-900">{data.customerName}</p>
            {data.phone && (
              <p className="font-mono text-[11px] text-slate-600 inline-flex items-center gap-1">
                <Phone className="h-3 w-3 text-slate-400" />
                <span>{data.phone}</span>
              </p>
            )}
            <p className="text-[11px] text-slate-600 leading-snug">
              {data.address || 'Shipping address not specified'}
            </p>
          </div>
        </div>

        {/* Inline Courier / Vehicle Editor */}
        {showEditDispatch && !isDelivered && onStartTransit && (
          <div className="rounded-2xl border border-indigo-200 bg-indigo-50/40 p-3.5 space-y-3 animate-in fade-in duration-150">
            <ShippingVehiclePicker
              compact
              label="Select Realistic Vehicle"
              value={vehicle}
              onChange={(v, suggestedCourier) => {
                setVehicle(v)
                setCourierName(suggestedCourier)
              }}
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Courier / Driver / Plate
                </label>
                <input
                  type="text"
                  value={courierName}
                  onChange={(e) => setCourierName(e.target.value)}
                  placeholder="e.g. Lalamove Mark · ABC-1234"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-900 focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Tracking / Waybill #
                </label>
                <input
                  type="text"
                  value={trackingNumber}
                  onChange={(e) => setTrackingNumber(e.target.value)}
                  placeholder="e.g. JNT-9981234 / Victory #42"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-mono font-bold text-slate-900 focus:border-indigo-500 focus:outline-none"
                />
              </div>
            </div>
          </div>
        )}

        {/* Dispatch / Delivered Actions */}
        {(onStartTransit || onMarkDelivered) && !isDelivered && (
          <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100">
            {onStartTransit && (
              <button
                type="button"
                disabled={isUpdating}
                onClick={() =>
                  onStartTransit({
                    dispatchVehicle: vehicle,
                    courierName: courierName.trim(),
                    trackingNumber: trackingNumber.trim(),
                  })
                }
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white shadow-sm transition active:scale-95 disabled:opacity-50',
                  isInTransit
                    ? 'bg-indigo-600 hover:bg-indigo-700'
                    : 'bg-gradient-to-r from-[#D70F64] to-rose-600 hover:opacity-95'
                )}
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>
                  {isInTransit ? 'Save Rider & Transit Info' : 'Dispatch Rider · Out for Delivery'}
                </span>
              </button>
            )}

            {onMarkDelivered && (
              <button
                type="button"
                disabled={isUpdating}
                onClick={() => onMarkDelivered()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-700 transition active:scale-95 disabled:opacity-50"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>Mark Delivered &amp; Claimed</span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

interface DeliveryTransitModalProps {
  isOpen: boolean
  data: DeliveryTransitData | null
  isUpdating?: boolean
  onClose: () => void
  onStartTransit?: (update: TransitDispatchUpdate) => Promise<void> | void
  onMarkDelivered?: () => Promise<void> | void
}

export function DeliveryTransitModal({
  isOpen,
  data,
  isUpdating = false,
  onClose,
  onStartTransit,
  onMarkDelivered,
}: DeliveryTransitModalProps) {
  if (!isOpen || !data) return null

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-xs animate-in fade-in duration-150"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isUpdating) onClose()
      }}
    >
      <div
        className="relative w-full max-w-2xl rounded-3xl bg-white shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          disabled={isUpdating}
          aria-label="Close Live Tracker"
          className="absolute right-3 top-3 z-20 rounded-full bg-black/25 p-1.5 text-white hover:bg-black/40 transition"
        >
          <X className="h-4 w-4" />
        </button>

        <DeliveryTransitTracker
          data={data}
          variant="card"
          isUpdating={isUpdating}
          onStartTransit={onStartTransit}
          onMarkDelivered={onMarkDelivered}
        />
      </div>
    </div>
  )
}
