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
  Plane,
  Ship,
  Globe,
  Scale,
} from 'lucide-react'
import ShippingVehiclePicker, {
  DISPATCH_VEHICLES,
  VehicleSvgIcon,
  type DispatchVehicleId,
} from './shipping-vehicle-picker'
import { cn } from '@/lib/utils'
import type { JobShipmentMeta, OverseasTransitPhase } from '@/lib/production-stage-utils'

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
  shipment?: JobShipmentMeta | null
}

export interface TransitDispatchUpdate {
  dispatchVehicle?: string
  courierName?: string
  trackingNumber?: string
  shipment?: JobShipmentMeta | null
}

interface DeliveryTransitTrackerProps {
  data: DeliveryTransitData
  variant?: 'card' | 'mini'
  isUpdating?: boolean
  onStartTransit?: (update: TransitDispatchUpdate) => Promise<void> | void
  onMarkDelivered?: () => Promise<void> | void
  onOpenFullTracker?: () => void
}

const LEG1_LOCAL_MODES: Array<{ id: DispatchVehicleId; label: string }> = [
  { id: 'motorcycle', label: 'Moto' },
  { id: 'car', label: 'Sedan' },
  { id: 'van', label: 'Van / L300' },
  { id: 'truck', label: 'Truck' },
]

const OVERSEAS_HUB_PRESETS = [
  'NAIA Cargo T3',
  'DHL Hub Manila',
  'FedEx Clark Hub',
  '2GO Port Pier 4',
]

const OVERSEAS_DEST_PRESETS = [
  'Dubai, UAE',
  'Riyadh, KSA',
  'Los Angeles, USA',
  'Singapore',
  'Tokyo, Japan',
  'Sydney, AU',
]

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

  // Overseas 2-Leg Logistics state
  const [isOverseas, setIsOverseas] = useState<boolean>(
    Boolean(
      data.shipment?.isOverseas ||
        data.dispatchVehicle === 'air_cargo' ||
        data.dispatchVehicle === 'sea_cargo'
    )
  )
  const [leg1Vehicle, setLeg1Vehicle] = useState<string>(data.shipment?.leg1Vehicle || 'van')
  const [airportHub, setAirportHub] = useState<string>(
    data.shipment?.airportHub || 'NAIA Cargo T3'
  )
  const [destinationCountry, setDestinationCountry] = useState<string>(
    data.shipment?.destinationCountry || ''
  )
  const [overseasPhase, setOverseasPhase] = useState<OverseasTransitPhase>(
    data.shipment?.overseasPhase ||
      (data.phase === 'delivered'
        ? 'delivered'
        : data.phase === 'out_for_delivery'
        ? 'to_airport'
        : 'packed')
  )
  const [intlAwb, setIntlAwb] = useState<string>(
    data.shipment?.intlAwb || data.trackingNumber || ''
  )
  const [packageSpecs, setPackageSpecs] = useState<string>(data.shipment?.packageSpecs || '')

  useEffect(() => {
    setVehicle(data.dispatchVehicle || 'motorcycle')
    setCourierName(data.courierName || getVehicleMeta(data.dispatchVehicle).defaultCourier)
    setTrackingNumber(data.trackingNumber || '')
    const overseasFlag = Boolean(
      data.shipment?.isOverseas ||
        data.dispatchVehicle === 'air_cargo' ||
        data.dispatchVehicle === 'sea_cargo'
    )
    setIsOverseas(overseasFlag)
    setLeg1Vehicle(data.shipment?.leg1Vehicle || 'van')
    setAirportHub(
      data.shipment?.airportHub ||
        (data.dispatchVehicle === 'sea_cargo' ? '2GO Port Pier 4' : 'NAIA Cargo T3')
    )
    setDestinationCountry(data.shipment?.destinationCountry || '')
    setOverseasPhase(
      data.shipment?.overseasPhase ||
        (data.phase === 'delivered'
          ? 'delivered'
          : data.phase === 'out_for_delivery'
          ? 'to_airport'
          : 'packed')
    )
    setIntlAwb(data.shipment?.intlAwb || data.trackingNumber || '')
    setPackageSpecs(data.shipment?.packageSpecs || '')
  }, [data])

  const activeVehicleMeta = getVehicleMeta(vehicle)
  const isInTransit = data.phase === 'out_for_delivery'
  const isDelivered = data.phase === 'delivered'
  const isSeaFreight = vehicle === 'sea_cargo'
  const isRiderBased = vehicle === 'motorcycle' || vehicle === 'car' || vehicle === 'van'

  const copyTracking = (e: React.MouseEvent) => {
    e.stopPropagation()
    const code = intlAwb || data.trackingNumber
    if (!code) return
    navigator.clipboard.writeText(code)
    toast.success(`Copied tracking # ${code}`)
  }

  const buildShipmentPayload = (overridePhase?: OverseasTransitPhase): JobShipmentMeta | null => {
    if (!isOverseas) return null
    return {
      isOverseas: true,
      leg1Vehicle: leg1Vehicle || 'van',
      airportHub: airportHub.trim() || (isSeaFreight ? '2GO Port Pier 4' : 'NAIA Cargo T3'),
      destinationCountry:
        destinationCountry.trim() || data.address || 'International Destination',
      overseasPhase: overridePhase || overseasPhase,
      intlAwb: intlAwb.trim() || trackingNumber.trim() || null,
      packageSpecs: packageSpecs.trim() || null,
    }
  }

  const getOverseasStatusLabel = () => {
    if (isDelivered || overseasPhase === 'delivered') return 'Delivered Overseas'
    if (overseasPhase === 'dest_delivery') {
      return `Arrived · ${destinationCountry || 'Dest Hub'}`
    }
    if (overseasPhase === 'in_flight') {
      return isSeaFreight
        ? `At Sea → ${destinationCountry || 'Port'}`
        : `On Plane → ${destinationCountry || 'Dest'}`
    }
    if (isInTransit || overseasPhase === 'to_airport') {
      return `To Hub: ${airportHub || 'Airport'}`
    }
    return 'Packed · Ready Leg 1'
  }

  // ──────────────── MINI CARD STRIP ────────────────
  if (variant === 'mini') {
    const activePhase = isDelivered
      ? 'delivered'
      : isOverseas
      ? overseasPhase === 'packed' && isInTransit
        ? 'to_airport'
        : overseasPhase
      : isInTransit
      ? 'out_for_delivery'
      : 'packed'

    const progressPct =
      isDelivered || activePhase === 'delivered'
        ? 92
        : activePhase === 'dest_delivery'
        ? 82
        : activePhase === 'in_flight'
        ? 64
        : activePhase === 'to_airport'
        ? 34
        : isInTransit
        ? 62
        : 20

    const miniMovingVehicle =
      isOverseas && (activePhase === 'to_airport' || activePhase === 'packed')
        ? leg1Vehicle || 'van'
        : isOverseas && (activePhase === 'in_flight' || activePhase === 'dest_delivery')
        ? isSeaFreight
          ? 'sea_cargo'
          : 'air_cargo'
        : vehicle

    return (
      <div
        className={cn(
          'rounded-xl border p-2 space-y-1.5 transition-colors duration-100',
          isDelivered
            ? 'border-emerald-200 bg-emerald-50/70'
            : isOverseas
            ? 'border-indigo-300 bg-gradient-to-br from-sky-50/90 via-white to-indigo-50/80 shadow-2xs'
            : isInTransit
            ? 'border-pink-300 bg-gradient-to-br from-pink-50/90 via-white to-orange-50/70 shadow-2xs'
            : 'border-amber-200 bg-amber-50/60'
        )}
      >
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="relative flex h-2 w-2 shrink-0">
              {isInTransit && (
                <span
                  className={cn(
                    'animate-ping absolute inline-flex h-full w-full rounded-full opacity-75',
                    isOverseas ? 'bg-sky-500' : 'bg-pink-500'
                  )}
                />
              )}
              <span
                className={cn(
                  'relative inline-flex rounded-full h-2 w-2',
                  isDelivered
                    ? 'bg-emerald-500'
                    : isOverseas
                    ? 'bg-indigo-600'
                    : isInTransit
                    ? 'bg-pink-600'
                    : 'bg-amber-500'
                )}
              />
            </span>
            <span
              className={cn(
                'text-[10px] font-black uppercase tracking-wider truncate',
                isDelivered
                  ? 'text-emerald-800'
                  : isOverseas
                  ? 'text-indigo-800'
                  : isInTransit
                  ? 'text-pink-700'
                  : 'text-amber-800'
              )}
            >
              {isOverseas
                ? getOverseasStatusLabel()
                : isDelivered
                ? 'Delivered'
                : isInTransit
                ? isRiderBased
                  ? 'Rider En Route'
                  : 'In Transit'
                : 'Awaiting Rider'}
            </span>
          </div>

          {onOpenFullTracker && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                onOpenFullTracker()
              }}
              className={cn(
                'shrink-0 inline-flex items-center gap-1 rounded-full bg-white border px-2 py-0.5 text-[10px] font-bold transition-colors',
                isOverseas
                  ? 'border-indigo-200 text-indigo-700 hover:bg-indigo-50'
                  : 'border-pink-200 text-pink-700 hover:bg-pink-50'
              )}
            >
              {isOverseas ? <Globe className="h-2.5 w-2.5" /> : <Navigation className="h-2.5 w-2.5" />}
              <span>{isOverseas ? 'Legs' : 'Track'}</span>
            </button>
          )}
        </div>

        {/* Sleek Animated Road / Flight Track */}
        <div
          className={cn(
            'relative rounded-lg border border-slate-200/80 px-2 pt-1.5 pb-1 overflow-hidden',
            isOverseas && activePhase === 'in_flight'
              ? 'bg-gradient-to-b from-sky-100 to-indigo-50'
              : 'bg-gradient-to-b from-sky-50 to-slate-100'
          )}
        >
          <div className="flex items-center justify-between text-[9px] font-bold text-slate-500 mb-1.5 gap-1">
            <span className="inline-flex items-center gap-0.5 truncate max-w-[85px]">
              <Store className="h-2.5 w-2.5 text-indigo-600 shrink-0" />
              <span className="truncate">{data.branchLabel}</span>
            </span>
            {isOverseas && (
              <span className="text-[8px] font-extrabold text-indigo-600 bg-white/80 px-1 rounded truncate max-w-[75px]">
                {airportHub}
              </span>
            )}
            <span className="inline-flex items-center gap-0.5 truncate max-w-[95px] text-slate-700">
              <span className="truncate">
                {isOverseas ? destinationCountry || data.address || 'Abroad' : data.address || data.customerName}
              </span>
              <MapPin className="h-2.5 w-2.5 text-pink-600 shrink-0" />
            </span>
          </div>

          <div className="relative h-5 flex items-center">
            <div
              className={cn(
                'w-full h-2 rounded-full overflow-hidden relative shadow-inner',
                isOverseas && activePhase === 'in_flight' ? 'bg-sky-200' : 'bg-slate-700'
              )}
            >
              <div
                className={cn(
                  'h-full rounded-full transition-all duration-700',
                  isDelivered
                    ? 'bg-emerald-500'
                    : isOverseas
                    ? 'bg-gradient-to-r from-amber-500 via-sky-500 to-indigo-600'
                    : 'bg-gradient-to-r from-indigo-500 via-pink-500 to-rose-500'
                )}
                style={{ width: `${progressPct}%` }}
              />
              {isInTransit && activePhase !== 'in_flight' && (
                <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 h-[2px] animate-road-dash opacity-80" />
              )}
            </div>

            <div
              className="absolute -top-2 -translate-x-1/2 transition-all duration-700"
              style={{ left: `${progressPct}%` }}
            >
              <div className={cn(isInTransit && 'animate-transit-glide')}>
                <VehicleSvgIcon vehicle={miniMovingVehicle} className="w-9 h-5 drop-shadow-xs" />
              </div>
            </div>
          </div>
        </div>

        {(data.courierName || data.trackingNumber || intlAwb) && (
          <div className="flex items-center justify-between gap-1.5 text-[10px]">
            <span className="font-semibold text-slate-700 truncate">
              {data.courierName || activeVehicleMeta.defaultCourier}
            </span>
            {(intlAwb || data.trackingNumber) && (
              <button
                type="button"
                onClick={copyTracking}
                className="inline-flex items-center gap-1 rounded bg-white border border-slate-200 px-1.5 py-0.5 font-mono font-bold text-indigo-700 hover:bg-indigo-50 shrink-0"
                title="Copy tracking / AWB number"
              >
                <span>{intlAwb || data.trackingNumber}</span>
                <Copy className="h-2.5 w-2.5" />
              </button>
            )}
          </div>
        )}
      </div>
    )
  }

  // ──────────────── FULL TRACKER CARD / MODAL ────────────────
  const effectiveOverseasPhase: OverseasTransitPhase = isDelivered
    ? 'delivered'
    : isOverseas && isInTransit && overseasPhase === 'packed'
    ? 'to_airport'
    : overseasPhase

  const fullMovingVehicle = isOverseas
    ? effectiveOverseasPhase === 'to_airport' || effectiveOverseasPhase === 'packed'
      ? leg1Vehicle || 'van'
      : isSeaFreight
      ? 'sea_cargo'
      : 'air_cargo'
    : vehicle

  const vehiclePositionPct = isOverseas
    ? effectiveOverseasPhase === 'delivered'
      ? 90
      : effectiveOverseasPhase === 'dest_delivery'
      ? 78
      : effectiveOverseasPhase === 'in_flight'
      ? 56
      : effectiveOverseasPhase === 'to_airport'
      ? 28
      : 12
    : isDelivered
    ? 88
    : isInTransit
    ? 62
    : 18

  const steps = isOverseas
    ? [
        { label: 'Packed at Shop', done: true, active: effectiveOverseasPhase === 'packed' },
        {
          label: `Leg 1 → ${airportHub || 'Airport'}`,
          done: ['in_flight', 'dest_delivery', 'delivered'].includes(effectiveOverseasPhase),
          active: effectiveOverseasPhase === 'to_airport',
        },
        {
          label: isSeaFreight ? 'Leg 2 · Sea Vessel' : 'Leg 2 · On Plane',
          done: ['dest_delivery', 'delivered'].includes(effectiveOverseasPhase),
          active: effectiveOverseasPhase === 'in_flight',
        },
        {
          label: `Customs → ${destinationCountry || 'Dest'}`,
          done: effectiveOverseasPhase === 'delivered',
          active: effectiveOverseasPhase === 'dest_delivery',
        },
      ]
    : [
        { label: 'Printed & QC', done: true, active: false },
        { label: 'Packed', done: true, active: false },
        {
          label: isInTransit ? 'In Transit' : 'Out for Delivery',
          done: isDelivered,
          active: isInTransit,
        },
        { label: 'Delivered', done: isDelivered, active: false },
      ]

  const handleQuickOverseasStep = (phaseTarget: OverseasTransitPhase) => {
    setIsOverseas(true)
    setOverseasPhase(phaseTarget)
    if (vehicle !== 'air_cargo' && vehicle !== 'sea_cargo') {
      setVehicle('air_cargo')
      if (!courierName) setCourierName('DHL Express Air')
    }
    if (phaseTarget === 'delivered' && onMarkDelivered) {
      onMarkDelivered()
      return
    }
    if (onStartTransit) {
      onStartTransit({
        dispatchVehicle: vehicle === 'air_cargo' || vehicle === 'sea_cargo' ? vehicle : 'air_cargo',
        courierName: courierName.trim(),
        trackingNumber: (intlAwb || trackingNumber).trim(),
        shipment: buildShipmentPayload(phaseTarget),
      })
    }
  }

  return (
    <div className="rounded-3xl border border-indigo-200/80 bg-white shadow-sm overflow-hidden">
      {/* Banner */}
      <div
        className={cn(
          'px-5 py-4 text-white flex flex-wrap items-center justify-between gap-3',
          isDelivered
            ? 'bg-gradient-to-r from-emerald-600 via-teal-600 to-emerald-500'
            : isOverseas
            ? 'bg-gradient-to-r from-indigo-600 via-sky-600 to-cyan-600'
            : isInTransit
            ? 'bg-gradient-to-r from-[#D70F64] via-rose-600 to-orange-500'
            : 'bg-gradient-to-r from-indigo-600 via-violet-600 to-blue-600'
        )}
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-white/20 shadow-inner">
            {isDelivered ? (
              <PackageCheck className="h-5 w-5 text-white" />
            ) : isOverseas ? (
              effectiveOverseasPhase === 'in_flight' ? (
                isSeaFreight ? <Ship className="h-5 w-5 text-white" /> : <Plane className="h-5 w-5 text-white" />
              ) : (
                <Globe className="h-5 w-5 text-white" />
              )
            ) : isInTransit ? (
              <Truck className="h-5 w-5 text-white animate-pulse" />
            ) : (
              <Clock className="h-5 w-5 text-white" />
            )}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[10px] font-black uppercase tracking-widest bg-white/20 px-2 py-0.5 rounded-full">
                {isDelivered
                  ? 'Completed Delivery'
                  : isOverseas
                  ? '2-Way Overseas Logistics'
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
              {isOverseas
                ? getOverseasStatusLabel()
                : isDelivered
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

      {/* Scenic Animated Multi-Leg Track */}
      <div
        className={cn(
          'relative px-5 pt-5 pb-4 border-b border-slate-200 overflow-hidden',
          isOverseas
            ? 'bg-gradient-to-b from-sky-100/90 via-indigo-50/60 to-cyan-50/70'
            : 'bg-gradient-to-b from-sky-100/80 via-indigo-50/40 to-emerald-50/50'
        )}
      >
        {/* Waypoint Cards */}
        <div className="relative z-10 flex items-center justify-between gap-2 mb-5">
          <div className="flex items-center gap-2 rounded-2xl bg-white/95 border border-slate-200 px-3 py-1.5 shadow-2xs max-w-[36%]">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-indigo-100 text-indigo-700">
              <Store className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Origin</p>
              <p className="text-xs font-black text-slate-900 truncate">{data.branchLabel}</p>
            </div>
          </div>

          {isOverseas && (
            <div className="hidden sm:flex items-center gap-1.5 rounded-2xl bg-white/95 border border-sky-200 px-3 py-1.5 shadow-2xs max-w-[30%]">
              <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-sky-100 text-sky-700">
                {isSeaFreight ? <Ship className="h-3.5 w-3.5" /> : <Plane className="h-3.5 w-3.5" />}
              </div>
              <div className="min-w-0">
                <p className="text-[9px] font-bold uppercase tracking-wider text-sky-600">
                  {isSeaFreight ? 'Port Hub' : 'Airport Hub'}
                </p>
                <p className="text-[11px] font-bold text-slate-800 truncate">{airportHub}</p>
              </div>
            </div>
          )}

          <div className="flex items-center gap-2 rounded-2xl bg-white/95 border border-pink-200 px-3 py-1.5 shadow-2xs max-w-[40%] text-right">
            <div className="min-w-0">
              <p className="text-[9px] font-bold uppercase tracking-wider text-pink-600">
                {isOverseas ? 'Intl Destination' : 'Drop-off'}
              </p>
              <p className="text-xs font-black text-slate-900 truncate">
                {isOverseas ? destinationCountry || data.customerName : data.customerName}
              </p>
            </div>
            <div className="relative flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-pink-100 text-[#D70F64]">
              {isInTransit && (
                <span className="animate-pulse-radar absolute inset-0 rounded-xl border-2 border-pink-500" />
              )}
              <MapPin className="h-4 w-4 relative z-10" />
            </div>
          </div>
        </div>

        {/* Roadbed / Skyway Track */}
        <div className="relative h-14 flex items-center mt-2">
          <div
            className={cn(
              'w-full h-4 rounded-full shadow-inner relative overflow-hidden border',
              isOverseas && (effectiveOverseasPhase === 'in_flight' || effectiveOverseasPhase === 'dest_delivery')
                ? isSeaFreight
                  ? 'bg-cyan-700 border-cyan-500/30'
                  : 'bg-sky-200 border-sky-300'
                : 'bg-slate-800 border-slate-900/20'
            )}
          >
            <div
              className={cn(
                'h-full rounded-full transition-all duration-700',
                isDelivered
                  ? 'bg-emerald-500/50'
                  : isOverseas
                  ? 'bg-gradient-to-r from-amber-500/60 via-sky-500/70 to-indigo-600/70'
                  : isInTransit
                  ? 'bg-gradient-to-r from-indigo-500/40 via-pink-500/50 to-rose-500/50'
                  : 'bg-slate-600/40'
              )}
              style={{ width: `${vehiclePositionPct}%` }}
            />
            {(!isOverseas || effectiveOverseasPhase === 'to_airport') && (
              <div
                className={cn(
                  'absolute inset-x-0 top-1/2 -translate-y-1/2 h-[2px]',
                  isInTransit ? 'animate-road-dash' : 'border-t-2 border-dashed border-white/40'
                )}
              />
            )}
          </div>

          <div
            className="absolute -top-2 -translate-x-1/2 transition-all duration-700 ease-out"
            style={{ left: `${vehiclePositionPct}%` }}
          >
            <div className={cn('relative', isInTransit && 'animate-transit-glide')}>
              {isInTransit && (
                <span
                  className={cn(
                    'absolute -top-5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full px-2 py-0.5 text-[9px] font-black text-white shadow-sm',
                    isOverseas ? 'bg-indigo-600' : 'bg-[#D70F64]'
                  )}
                >
                  {isOverseas
                    ? effectiveOverseasPhase === 'to_airport'
                      ? 'LEG 1 → AIRPORT'
                      : effectiveOverseasPhase === 'in_flight'
                      ? isSeaFreight
                        ? 'LEG 2 · AT SEA'
                        : 'LEG 2 · ON PLANE'
                      : 'CUSTOMS / DEST'
                    : 'ON THE WAY'}
                </span>
              )}
              <VehicleSvgIcon vehicle={fullMovingVehicle} className="w-20 h-12 drop-shadow-md" />
            </div>
          </div>
        </div>

        {/* 4-Step Progress Bar */}
        <div className="mt-4 grid grid-cols-4 gap-2">
          {steps.map((step, idx) => (
            <div key={step.label} className="flex flex-col items-center text-center gap-1">
              <div className="flex items-center w-full justify-center relative">
                {idx > 0 && (
                  <div
                    className={cn(
                      'hidden sm:block absolute right-1/2 top-1/2 -translate-y-1/2 w-full h-0.5 -z-0',
                      step.done || step.active ? 'bg-indigo-500' : 'bg-slate-200'
                    )}
                  />
                )}
                <span
                  className={cn(
                    'relative z-10 flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-black border-2 transition',
                    step.done
                      ? 'bg-emerald-500 border-emerald-500 text-white'
                      : step.active
                      ? isOverseas
                        ? 'bg-indigo-600 border-sky-200 text-white ring-4 ring-sky-200/70'
                        : 'bg-[#D70F64] border-pink-200 text-white ring-4 ring-pink-200/70'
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
                    ? isOverseas
                      ? 'text-indigo-700'
                      : 'text-[#D70F64]'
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

        {/* Quick 1-Click Overseas Leg Controls */}
        {isOverseas && !isDelivered && onStartTransit && (
          <div className="mt-4 pt-3 border-t border-sky-200/70 flex flex-wrap items-center justify-between gap-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-800">
              Update Overseas Leg:
            </span>
            <div className="flex flex-wrap gap-1.5">
              {[
                { id: 'to_airport' as const, label: '1. To Airport / Port' },
                {
                  id: 'in_flight' as const,
                  label: isSeaFreight ? '2. On Vessel (Sea)' : '2. On Plane (Air)',
                },
                { id: 'dest_delivery' as const, label: '3. Arrived / Customs' },
              ].map((btn) => (
                <button
                  key={btn.id}
                  type="button"
                  disabled={isUpdating}
                  onClick={() => handleQuickOverseasStep(btn.id)}
                  className={cn(
                    'rounded-lg border px-2.5 py-1 text-[11px] font-bold transition-colors',
                    effectiveOverseasPhase === btn.id
                      ? 'bg-indigo-600 border-indigo-600 text-white shadow-xs'
                      : 'bg-white border-sky-200 text-slate-700 hover:bg-sky-50'
                  )}
                >
                  {btn.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Details & Action Controls */}
      <div className="p-4 sm:p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                {isOverseas ? '2-Way Carrier & Hub Details' : 'Rider / Carrier Details'}
              </span>
              {!isDelivered && onStartTransit && (
                <button
                  type="button"
                  onClick={() => setShowEditDispatch((v) => !v)}
                  className="text-[11px] font-bold text-indigo-600 hover:underline"
                >
                  {showEditDispatch ? 'Hide edit' : 'Edit route'}
                </button>
              )}
            </div>
            <p className="font-bold text-slate-900">
              {courierName || activeVehicleMeta.defaultCourier}
              <span className="ml-1.5 text-[11px] font-semibold text-slate-500">
                ({activeVehicleMeta.label})
              </span>
            </p>
            {isOverseas && (
              <p className="text-[11px] text-indigo-700 font-semibold">
                Leg 1: {getVehicleMeta(leg1Vehicle).shortLabel} → {airportHub}
              </p>
            )}
            {(intlAwb || trackingNumber) ? (
              <div className="flex items-center gap-1.5">
                <span className="text-slate-500">{isOverseas ? 'AWB / Waybill:' : 'Waybill #:'}</span>
                <button
                  type="button"
                  onClick={copyTracking}
                  className="inline-flex items-center gap-1 font-mono font-bold text-indigo-700 bg-white border border-indigo-200 rounded-md px-2 py-0.5 hover:bg-indigo-50"
                >
                  <span>{intlAwb || trackingNumber}</span>
                  <Copy className="h-3 w-3" />
                </button>
              </div>
            ) : (
              <p className="text-[11px] text-slate-400 italic">No waybill / AWB assigned yet</p>
            )}
            {packageSpecs && (
              <p className="text-[11px] text-slate-600 inline-flex items-center gap-1">
                <Scale className="h-3 w-3 text-slate-400" />
                <span>{packageSpecs}</span>
              </p>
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
            {isOverseas && destinationCountry && (
              <p className="text-[11px] font-bold text-sky-700 inline-flex items-center gap-1">
                <Globe className="h-3 w-3 shrink-0" />
                <span>{destinationCountry}</span>
              </p>
            )}
            <p className="text-[11px] text-slate-600 leading-snug">
              {data.address || 'Shipping address not specified'}
            </p>
          </div>
        </div>

        {/* Inline Route & Multi-Modal Editor */}
        {showEditDispatch && !isDelivered && onStartTransit && (
          <div className="rounded-2xl border border-indigo-200 bg-indigo-50/40 p-3.5 space-y-3">
            {/* Local vs Overseas Mode Switch */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-indigo-100">
              <span className="text-[11px] font-bold text-indigo-950">Route Type</span>
              <div className="inline-flex rounded-lg bg-white p-0.5 border border-indigo-200">
                <button
                  type="button"
                  onClick={() => setIsOverseas(false)}
                  className={cn(
                    'rounded-md px-2.5 py-1 text-[11px] font-bold transition-colors',
                    !isOverseas ? 'bg-indigo-600 text-white' : 'text-slate-600'
                  )}
                >
                  Local / PH Delivery
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsOverseas(true)
                    if (vehicle !== 'air_cargo' && vehicle !== 'sea_cargo') {
                      setVehicle('air_cargo')
                      setCourierName('DHL Express Air')
                    }
                  }}
                  className={cn(
                    'rounded-md px-2.5 py-1 text-[11px] font-bold transition-colors',
                    isOverseas ? 'bg-sky-600 text-white' : 'text-slate-600'
                  )}
                >
                  Overseas 2-Way (Airport / Port)
                </button>
              </div>
            </div>

            {isOverseas && (
              <div className="rounded-xl bg-white border border-sky-200 p-3 space-y-2.5 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                      Leg 1 · Local Transport to Hub
                    </label>
                    <div className="grid grid-cols-4 gap-1">
                      {LEG1_LOCAL_MODES.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setLeg1Vehicle(m.id)}
                          className={cn(
                            'rounded-lg border py-1 text-[10px] font-bold transition-colors',
                            leg1Vehicle === m.id
                              ? 'border-indigo-600 bg-indigo-50 text-indigo-800'
                              : 'border-slate-200 text-slate-600'
                          )}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                      Airport / Port Terminal Hub
                    </label>
                    <input
                      type="text"
                      value={airportHub}
                      onChange={(e) => setAirportHub(e.target.value)}
                      placeholder="NAIA Cargo T3, DHL Manila..."
                      className="w-full rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-900"
                    />
                    <div className="flex flex-wrap gap-1 mt-1">
                      {OVERSEAS_HUB_PRESETS.map((h) => (
                        <button
                          key={h}
                          type="button"
                          onClick={() => setAirportHub(h)}
                          className="rounded bg-slate-100 hover:bg-sky-50 px-1.5 py-0.5 text-[9px] font-semibold text-slate-600"
                        >
                          {h}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                      Destination Country / City
                    </label>
                    <input
                      type="text"
                      value={destinationCountry}
                      onChange={(e) => setDestinationCountry(e.target.value)}
                      placeholder="Dubai UAE, Los Angeles USA..."
                      className="w-full rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-900"
                    />
                    <div className="flex flex-wrap gap-1 mt-1">
                      {OVERSEAS_DEST_PRESETS.map((dest) => (
                        <button
                          key={dest}
                          type="button"
                          onClick={() => setDestinationCountry(dest)}
                          className="rounded bg-sky-50 hover:bg-sky-100 px-1.5 py-0.5 text-[9px] font-semibold text-sky-700"
                        >
                          {dest}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                      Weight / Boxes / Customs Note
                    </label>
                    <input
                      type="text"
                      value={packageSpecs}
                      onChange={(e) => setPackageSpecs(e.target.value)}
                      placeholder="e.g. 2 Boxes · 14.5 kg · Apparel Goods"
                      className="w-full rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-900"
                    />
                  </div>
                </div>
              </div>
            )}

            <ShippingVehiclePicker
              compact
              label={isOverseas ? 'Leg 2 International Mode (or Override)' : 'Select Delivery Vehicle'}
              value={vehicle}
              onChange={(v, suggestedCourier) => {
                setVehicle(v)
                setCourierName(suggestedCourier)
                if (v === 'air_cargo' || v === 'sea_cargo') setIsOverseas(true)
              }}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  {isOverseas ? 'Airline / Intl Carrier / Driver' : 'Courier / Driver / Plate'}
                </label>
                <input
                  type="text"
                  value={courierName}
                  onChange={(e) => setCourierName(e.target.value)}
                  placeholder="e.g. DHL Express · Lalamove Van"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-900 focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  {isOverseas ? 'Air Waybill (AWB) / Flight #' : 'Tracking / Waybill #'}
                </label>
                <input
                  type="text"
                  value={isOverseas ? intlAwb : trackingNumber}
                  onChange={(e) => {
                    if (isOverseas) {
                      setIntlAwb(e.target.value)
                    }
                    setTrackingNumber(e.target.value)
                  }}
                  placeholder="e.g. DHL-77428910 / PR-658"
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
                    trackingNumber: (isOverseas ? intlAwb || trackingNumber : trackingNumber).trim(),
                    shipment: buildShipmentPayload(
                      isOverseas && !isInTransit ? 'to_airport' : undefined
                    ),
                  })
                }
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white shadow-sm transition active:scale-95 disabled:opacity-50',
                  isOverseas
                    ? 'bg-gradient-to-r from-indigo-600 to-sky-600 hover:opacity-95'
                    : isInTransit
                    ? 'bg-indigo-600 hover:bg-indigo-700'
                    : 'bg-gradient-to-r from-[#D70F64] to-rose-600 hover:opacity-95'
                )}
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>
                  {isOverseas
                    ? isInTransit
                      ? 'Save 2-Way Transit Info'
                      : 'Start Leg 1 · To Airport / Port'
                    : isInTransit
                    ? 'Save Rider & Transit Info'
                    : 'Dispatch Rider · Out for Delivery'}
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
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isUpdating) onClose()
      }}
    >
      <div
        className="relative w-full max-w-2xl rounded-3xl bg-white shadow-2xl overflow-hidden max-h-[92vh] overflow-y-auto"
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
