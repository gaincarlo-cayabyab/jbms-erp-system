'use client'

import { cn } from '@/lib/utils'

export type DispatchVehicleId = 'motorcycle' | 'car' | 'van' | 'truck' | 'bus' | 'courier'

export interface DispatchVehicleOption {
  id: DispatchVehicleId
  label: string
  shortLabel: string
  examples: string
  badgeClass: string
  idleCardClass: string
  idleIconClass: string
  activeCardClass: string
  activeIconClass: string
  defaultCourier: string
}

export const DISPATCH_VEHICLES: DispatchVehicleOption[] = [
  {
    id: 'motorcycle',
    label: 'Motorcycle',
    shortLabel: 'Moto / Click',
    examples: 'Honda Click · Lalamove Moto · GrabExpress',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-300',
    idleCardClass: 'border-amber-200/90 bg-amber-50/45 text-amber-900 hover:bg-amber-50 hover:border-amber-300',
    idleIconClass: 'bg-amber-100 text-amber-600 border-amber-200',
    activeCardClass: 'bg-amber-100/80 border-amber-500 text-amber-950 ring-2 ring-amber-400/35 shadow-sm',
    activeIconClass: 'bg-amber-500 text-white border-amber-600 shadow-xs',
    defaultCourier: 'Lalamove Motorcycle',
  },
  {
    id: 'car',
    label: 'Car / Sedan',
    shortLabel: 'Car / Sedan',
    examples: 'GrabCar · Lalamove Sedan · Client Pickup Car',
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-300',
    idleCardClass: 'border-sky-200/90 bg-sky-50/45 text-sky-900 hover:bg-sky-50 hover:border-sky-300',
    idleIconClass: 'bg-sky-100 text-sky-600 border-sky-200',
    activeCardClass: 'bg-sky-100/80 border-sky-500 text-sky-950 ring-2 ring-sky-400/35 shadow-sm',
    activeIconClass: 'bg-sky-500 text-white border-sky-600 shadow-xs',
    defaultCourier: 'GrabCar / Sedan',
  },
  {
    id: 'van',
    label: 'Van / L300',
    shortLabel: 'Van / L300',
    examples: 'L300 / MPV · Bulk Jerseys & Boxes',
    badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-300',
    idleCardClass: 'border-indigo-200/90 bg-indigo-50/45 text-indigo-900 hover:bg-indigo-50 hover:border-indigo-300',
    idleIconClass: 'bg-indigo-100 text-indigo-600 border-indigo-200',
    activeCardClass: 'bg-indigo-100/80 border-indigo-500 text-indigo-950 ring-2 ring-indigo-400/35 shadow-sm',
    activeIconClass: 'bg-indigo-600 text-white border-indigo-700 shadow-xs',
    defaultCourier: 'Lalamove L300 / Van',
  },
  {
    id: 'truck',
    label: 'Truck / Cargo',
    shortLabel: 'Cargo Truck',
    examples: 'Closed Van · Fabric Rolls & Heavy Freight',
    badgeClass: 'bg-violet-50 text-violet-800 border-violet-300',
    idleCardClass: 'border-violet-200/90 bg-violet-50/45 text-violet-900 hover:bg-violet-50 hover:border-violet-300',
    idleIconClass: 'bg-violet-100 text-violet-600 border-violet-200',
    activeCardClass: 'bg-violet-100/80 border-violet-500 text-violet-950 ring-2 ring-violet-400/35 shadow-sm',
    activeIconClass: 'bg-violet-600 text-white border-violet-700 shadow-xs',
    defaultCourier: 'Cargo Truck / Freight',
  },
  {
    id: 'bus',
    label: 'Bus Cargo',
    shortLabel: 'Bus Cargo',
    examples: 'Victory Liner · Solid North · Provincial Terminal',
    badgeClass: 'bg-rose-50 text-rose-800 border-rose-300',
    idleCardClass: 'border-rose-200/90 bg-rose-50/45 text-rose-900 hover:bg-rose-50 hover:border-rose-300',
    idleIconClass: 'bg-rose-100 text-rose-600 border-rose-200',
    activeCardClass: 'bg-rose-100/80 border-rose-500 text-rose-950 ring-2 ring-rose-400/35 shadow-sm',
    activeIconClass: 'bg-rose-600 text-white border-rose-700 shadow-xs',
    defaultCourier: 'Victory Liner Bus Cargo',
  },
  {
    id: 'courier',
    label: 'Courier Shipping',
    shortLabel: 'J&T / LBC',
    examples: 'J&T Express · LBC · Flash · NinjaVan',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-300',
    idleCardClass: 'border-emerald-200/90 bg-emerald-50/45 text-emerald-900 hover:bg-emerald-50 hover:border-emerald-300',
    idleIconClass: 'bg-emerald-100 text-emerald-600 border-emerald-200',
    activeCardClass: 'bg-emerald-100/80 border-emerald-500 text-emerald-950 ring-2 ring-emerald-400/35 shadow-sm',
    activeIconClass: 'bg-emerald-600 text-white border-emerald-700 shadow-xs',
    defaultCourier: 'J&T Express',
  },
]

export function VehicleSvgIcon({
  vehicle,
  className = 'w-6 h-6',
}: {
  vehicle: DispatchVehicleId | string | null | undefined
  className?: string
}) {
  switch (vehicle) {
    case 'motorcycle':
      return (
        <svg viewBox="0 0 36 24" fill="none" className={className} aria-hidden="true">
          <circle cx="8" cy="17" r="4.5" stroke="currentColor" strokeWidth="2.2" />
          <circle cx="28" cy="17" r="4.5" stroke="currentColor" strokeWidth="2.2" />
          <path d="M8 17L13 10H20L24 6H28M17 10L21 17H28M12 10L9 7H6" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
          <rect x="3" y="6" width="6" height="5" rx="1.2" fill="currentColor" opacity="0.25" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      )
    case 'car':
      return (
        <svg viewBox="0 0 36 24" fill="none" className={className} aria-hidden="true">
          <path d="M5 14L8.5 7.5C9.1 6.5 10.1 6 11.2 6H23.5C24.7 6 25.8 6.6 26.4 7.7L29.5 13H32C33.1 13 34 13.9 34 15V17.5H30.5M5 14H3C2.4 14 2 14.4 2 15V17.5H5.5M5 14H29.5M12 17.5H24" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="9" cy="18" r="3.2" fill="white" stroke="currentColor" strokeWidth="2.2" />
          <circle cx="27" cy="18" r="3.2" fill="white" stroke="currentColor" strokeWidth="2.2" />
        </svg>
      )
    case 'van':
      return (
        <svg viewBox="0 0 36 24" fill="none" className={className} aria-hidden="true">
          <path d="M3 7C3 5.9 3.9 5 5 5H23.5C24.6 5 25.5 5.5 26.2 6.4L30.5 11.5L32.8 12.2C33.5 12.4 34 13 34 13.8V17.5H30.5M3 7V17.5H6M3 7H22V12H30.5M12.5 17.5H24" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          <rect x="6" y="7.5" width="7" height="4" rx="0.8" fill="currentColor" opacity="0.2" />
          <circle cx="9" cy="18" r="3.2" fill="white" stroke="currentColor" strokeWidth="2.2" />
          <circle cx="27.5" cy="18" r="3.2" fill="white" stroke="currentColor" strokeWidth="2.2" />
        </svg>
      )
    case 'truck':
      return (
        <svg viewBox="0 0 36 24" fill="none" className={className} aria-hidden="true">
          <rect x="2" y="4" width="21" height="13" rx="2" fill="currentColor" opacity="0.16" stroke="currentColor" strokeWidth="2" />
          <path d="M23 9H28.8C29.6 9 30.3 9.4 30.7 10.1L33.5 14V17H30.5M2 17H5.5M12.5 17H24" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="9" cy="18" r="3.2" fill="white" stroke="currentColor" strokeWidth="2.2" />
          <circle cx="27.5" cy="18" r="3.2" fill="white" stroke="currentColor" strokeWidth="2.2" />
        </svg>
      )
    case 'bus':
      return (
        <svg viewBox="0 0 36 24" fill="none" className={className} aria-hidden="true">
          <rect x="2.5" y="4.5" width="31" height="13" rx="3" fill="currentColor" opacity="0.18" stroke="currentColor" strokeWidth="2" />
          <path d="M6 8.5H12V12H6V8.5ZM14.5 8.5H21.5V12H14.5V8.5ZM24 8.5H30.5V12.5H24V8.5Z" fill="currentColor" opacity="0.4" />
          <circle cx="9.5" cy="18.2" r="3.1" fill="white" stroke="currentColor" strokeWidth="2.1" />
          <circle cx="26.5" cy="18.2" r="3.1" fill="white" stroke="currentColor" strokeWidth="2.1" />
        </svg>
      )
    default:
      return (
        <svg viewBox="0 0 36 24" fill="none" className={className} aria-hidden="true">
          <path d="M18 3L30 8.5V16.5L18 22L6 16.5V8.5L18 3Z" fill="currentColor" opacity="0.18" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
          <path d="M6 8.5L18 14L30 8.5M18 14V22M12 5.8L24 11.2" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )
  }
}

export function VehicleBadge({
  vehicle,
  vehicleId,
  courierName,
  compact = false,
}: {
  vehicle?: string | null
  vehicleId?: string | null
  courierName?: string | null
  compact?: boolean
}) {
  const activeVehicle = vehicle ?? vehicleId
  if (!activeVehicle && !courierName) return null
  const opt = DISPATCH_VEHICLES.find((v) => v.id === activeVehicle) || DISPATCH_VEHICLES[5]
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 font-bold',
        compact ? 'text-[10px]' : 'text-xs',
        opt.badgeClass
      )}
    >
      <VehicleSvgIcon vehicle={opt.id} className={compact ? 'w-3.5 h-3.5' : 'w-4 h-4'} />
      <span>{courierName || opt.label}</span>
    </span>
  )
}

interface ShippingVehiclePickerProps {
  value: DispatchVehicleId | string | null | undefined
  onChange: (vehicle: DispatchVehicleId, suggestedCourier: string) => void
  compact?: boolean
  label?: string
}

export default function ShippingVehiclePicker({
  value,
  onChange,
  compact = false,
  label = 'Dispatch Vehicle / Shipping Mode',
}: ShippingVehiclePickerProps) {
  return (
    <div className="space-y-1.5">
      {label && (
        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
          {label}
        </p>
      )}
      <div className={cn('grid gap-2', compact ? 'grid-cols-3' : 'grid-cols-2 sm:grid-cols-3')}>
        {DISPATCH_VEHICLES.map((opt) => {
          const isSelected = value === opt.id
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => onChange(opt.id, opt.defaultCourier)}
              title={opt.examples}
              className={cn(
                'flex flex-col items-center justify-center rounded-xl border p-2 text-center transition-all active:scale-[0.98]',
                compact ? 'min-h-[60px]' : 'min-h-[76px]',
                isSelected ? opt.activeCardClass : opt.idleCardClass
              )}
            >
              <span
                className={cn(
                  'inline-flex items-center justify-center rounded-lg border transition-colors mb-1',
                  compact ? 'px-2 py-0.5' : 'px-2.5 py-1',
                  isSelected ? opt.activeIconClass : opt.idleIconClass
                )}
              >
                <VehicleSvgIcon vehicle={opt.id} className={compact ? 'w-5 h-3.5' : 'w-6 h-4'} />
              </span>
              <span className={cn('font-extrabold leading-tight', compact ? 'text-[10px]' : 'text-xs')}>
                {compact ? opt.shortLabel : opt.label}
              </span>
              {!compact && (
                <span className="text-[9px] opacity-75 mt-0.5 line-clamp-1">{opt.examples.split(' · ')[0]}</span>
              )}
            </button>
          )
        })}
      </div>
    </div>
  )
}
