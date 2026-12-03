'use client'

import { Check } from 'lucide-react'
import { cn } from '@/lib/utils'

export type DispatchVehicleId =
  | 'motorcycle'
  | 'car'
  | 'van'
  | 'truck'
  | 'bus'
  | 'courier'
  | 'air_cargo'
  | 'sea_cargo'

export interface DispatchVehicleOption {
  id: DispatchVehicleId
  label: string
  shortLabel: string
  examples: string
  badgeClass: string
  idleCardClass: string
  idleStageClass: string
  activeCardClass: string
  activeStageClass: string
  defaultCourier: string
}

export const DISPATCH_VEHICLES: DispatchVehicleOption[] = [
  {
    id: 'motorcycle',
    label: 'Motorcycle',
    shortLabel: 'Moto / Click',
    examples: 'Honda Click · Lalamove Moto · Foodpanda Box',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-300',
    idleCardClass: 'border-amber-200/90 bg-white text-amber-950 hover:bg-amber-50/50 hover:border-amber-300',
    idleStageClass: 'bg-gradient-to-b from-amber-50 to-orange-50/70 border-amber-200/80',
    activeCardClass: 'bg-amber-50/90 border-amber-500 text-amber-950 ring-2 ring-amber-400/40 shadow-sm',
    activeStageClass: 'bg-gradient-to-b from-amber-100 to-orange-100/80 border-amber-400 shadow-inner',
    defaultCourier: 'Lalamove Motorcycle',
  },
  {
    id: 'car',
    label: 'Car / Sedan',
    shortLabel: 'Car / Sedan',
    examples: 'GrabCar · Lalamove Sedan · Client Pickup',
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-300',
    idleCardClass: 'border-sky-200/90 bg-white text-sky-950 hover:bg-sky-50/50 hover:border-sky-300',
    idleStageClass: 'bg-gradient-to-b from-sky-50 to-cyan-50/70 border-sky-200/80',
    activeCardClass: 'bg-sky-50/90 border-sky-500 text-sky-950 ring-2 ring-sky-400/40 shadow-sm',
    activeStageClass: 'bg-gradient-to-b from-sky-100 to-cyan-100/80 border-sky-400 shadow-inner',
    defaultCourier: 'GrabCar / Sedan',
  },
  {
    id: 'van',
    label: 'Van / L300',
    shortLabel: 'Van / L300',
    examples: 'Mitsubishi L300 · Bulk Jerseys & Boxes',
    badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-300',
    idleCardClass: 'border-indigo-200/90 bg-white text-indigo-950 hover:bg-indigo-50/50 hover:border-indigo-300',
    idleStageClass: 'bg-gradient-to-b from-indigo-50 to-slate-50 border-indigo-200/80',
    activeCardClass: 'bg-indigo-50/90 border-indigo-500 text-indigo-950 ring-2 ring-indigo-400/40 shadow-sm',
    activeStageClass: 'bg-gradient-to-b from-indigo-100 to-blue-100/80 border-indigo-400 shadow-inner',
    defaultCourier: 'Lalamove L300 / Van',
  },
  {
    id: 'truck',
    label: 'Truck / Cargo',
    shortLabel: 'Cargo Truck',
    examples: 'Closed Van · Fabric Rolls & Heavy Freight',
    badgeClass: 'bg-violet-50 text-violet-800 border-violet-300',
    idleCardClass: 'border-violet-200/90 bg-white text-violet-950 hover:bg-violet-50/50 hover:border-violet-300',
    idleStageClass: 'bg-gradient-to-b from-violet-50 to-purple-50/70 border-violet-200/80',
    activeCardClass: 'bg-violet-50/90 border-violet-500 text-violet-950 ring-2 ring-violet-400/40 shadow-sm',
    activeStageClass: 'bg-gradient-to-b from-violet-100 to-purple-100/80 border-violet-400 shadow-inner',
    defaultCourier: 'Cargo Truck / Freight',
  },
  {
    id: 'bus',
    label: 'Bus Cargo',
    shortLabel: 'Bus Cargo',
    examples: 'Victory Liner · Solid North · Terminal Drop',
    badgeClass: 'bg-rose-50 text-rose-800 border-rose-300',
    idleCardClass: 'border-rose-200/90 bg-white text-rose-950 hover:bg-rose-50/50 hover:border-rose-300',
    idleStageClass: 'bg-gradient-to-b from-rose-50 to-pink-50/70 border-rose-200/80',
    activeCardClass: 'bg-rose-50/90 border-rose-500 text-rose-950 ring-2 ring-rose-400/40 shadow-sm',
    activeStageClass: 'bg-gradient-to-b from-rose-100 to-pink-100/80 border-rose-400 shadow-inner',
    defaultCourier: 'Victory Liner Bus Cargo',
  },
  {
    id: 'courier',
    label: 'Courier Shipping',
    shortLabel: 'J&T / LBC',
    examples: 'J&T Express · LBC · Flash · NinjaVan',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-300',
    idleCardClass: 'border-emerald-200/90 bg-white text-emerald-950 hover:bg-emerald-50/50 hover:border-emerald-300',
    idleStageClass: 'bg-gradient-to-b from-emerald-50 to-teal-50/70 border-emerald-200/80',
    activeCardClass: 'bg-emerald-50/90 border-emerald-500 text-emerald-950 ring-2 ring-emerald-400/40 shadow-sm',
    activeStageClass: 'bg-gradient-to-b from-emerald-100 to-teal-100/80 border-emerald-400 shadow-inner',
    defaultCourier: 'J&T Express',
  },
  {
    id: 'air_cargo',
    label: 'Air Freight (Intl)',
    shortLabel: 'Air / Plane',
    examples: 'DHL · FedEx · LBC Air · PAL Cargo',
    badgeClass: 'bg-sky-50 text-indigo-800 border-indigo-300',
    idleCardClass: 'border-indigo-200/90 bg-white text-indigo-950 hover:bg-sky-50/60 hover:border-indigo-300',
    idleStageClass: 'bg-gradient-to-b from-sky-50 to-indigo-50/80 border-indigo-200/80',
    activeCardClass: 'bg-sky-50/90 border-indigo-500 text-indigo-950 ring-2 ring-indigo-400/40 shadow-sm',
    activeStageClass: 'bg-gradient-to-b from-sky-100 to-indigo-100/80 border-indigo-400 shadow-inner',
    defaultCourier: 'DHL Express Air',
  },
  {
    id: 'sea_cargo',
    label: 'Sea Cargo (Intl / Island)',
    shortLabel: 'Sea Cargo',
    examples: 'Balikbayan Box · 2GO Sea · Ocean Freight',
    badgeClass: 'bg-cyan-50 text-cyan-800 border-cyan-300',
    idleCardClass: 'border-cyan-200/90 bg-white text-cyan-950 hover:bg-cyan-50/50 hover:border-cyan-300',
    idleStageClass: 'bg-gradient-to-b from-cyan-50 to-teal-50/70 border-cyan-200/80',
    activeCardClass: 'bg-cyan-50/90 border-cyan-500 text-cyan-950 ring-2 ring-cyan-400/40 shadow-sm',
    activeStageClass: 'bg-gradient-to-b from-cyan-100 to-teal-100/80 border-cyan-400 shadow-inner',
    defaultCourier: '2GO / Balikbayan Sea Cargo',
  },
]

export function VehicleSvgIcon({
  vehicle,
  className = 'w-12 h-8',
}: {
  vehicle: DispatchVehicleId | string | null | undefined
  className?: string
}) {
  switch (vehicle) {
    case 'motorcycle':
      return (
        <svg viewBox="0 0 80 48" preserveAspectRatio="xMidYMid meet" fill="none" className={className} aria-hidden="true">
          {/* Ground Shadow */}
          <ellipse cx="41" cy="43" rx="28" ry="2.8" fill="#0F172A" opacity="0.12" />
          {/* Speed motion lines */}
          <line x1="4" y1="22" x2="12" y2="22" stroke="#F59E0B" strokeWidth="1.8" strokeLinecap="round" opacity="0.7" />
          <line x1="6" y1="27" x2="13" y2="27" stroke="#FB923C" strokeWidth="1.5" strokeLinecap="round" opacity="0.55" />
          {/* Rear Delivery Top Box (Foodpanda / JAPA Express Style) */}
          <rect x="13" y="13" width="16" height="13" rx="2.5" fill="#E11D48" stroke="#9F1239" strokeWidth="1.4" />
          <rect x="13" y="13" width="16" height="4" rx="1.5" fill="#FB7185" />
          <rect x="16.5" y="19" width="9" height="4" rx="1" fill="#FFFFFF" opacity="0.92" />
          {/* Tail light */}
          <rect x="11.5" y="27" width="3" height="2.8" rx="1" fill="#EF4444" />
          {/* Muffler / Exhaust */}
          <path d="M23 36L14 34L15 31.5L26 33.5Z" fill="#64748B" stroke="#334155" strokeWidth="1" />
          {/* Contoured Scooter Seat */}
          <path d="M28 24.5C29 21.5 36 21.5 41 23.5L43 26.5H27.5Z" fill="#1E293B" />
          {/* Scooter Fairing & Floorboard */}
          <path d="M18 28.5C21 26.5 28 26.5 34 28H45L51 19H57L62 32.5H49L44 36.5H29L25 32.5H18V28.5Z" fill="#F97316" stroke="#C2410C" strokeWidth="1.3" strokeLinejoin="round" />
          {/* Inner dark floorwell */}
          <path d="M36 27.5H45L47 33.5H36V27.5Z" fill="#334155" />
          {/* Windshield & Handlebar */}
          <path d="M51 14C53 10.5 56 10 58 12.5L56 19H52L51 14Z" fill="#BAE6FD" stroke="#0284C7" strokeWidth="1.2" opacity="0.9" />
          <rect x="49" y="16" width="6" height="2.5" rx="1.2" fill="#1E293B" />
          {/* Side mirror */}
          <path d="M51 16L48 11.5" stroke="#334155" strokeWidth="1.5" strokeLinecap="round" />
          <ellipse cx="47.5" cy="11" rx="2.3" ry="1.4" fill="#334155" />
          {/* Glowing Headlight */}
          <path d="M58 21.5L63.5 22.5C64.5 22.7 64.5 25.5 63.3 25.8L58.5 25.5Z" fill="#FEF08A" stroke="#EAB308" strokeWidth="1" />
          {/* Front fork */}
          <path d="M55 24L61.5 36.5" stroke="#94A3B8" strokeWidth="3" strokeLinecap="round" />
          <path d="M55 24L61.5 36.5" stroke="#475569" strokeWidth="1.2" strokeLinecap="round" />
          {/* Front Fender */}
          <path d="M54 31C57 27.5 64.5 27.5 67 31.5" stroke="#EA580C" strokeWidth="2.5" strokeLinecap="round" />
          {/* Rear Tire & Alloy Wheel */}
          <circle cx="23" cy="36" r="7" fill="#1E293B" />
          <circle cx="23" cy="36" r="4.3" fill="#E2E8F0" />
          <circle cx="23" cy="36" r="2" fill="#475569" />
          {/* Front Tire & Alloy Wheel */}
          <circle cx="61" cy="36" r="7" fill="#1E293B" />
          <circle cx="61" cy="36" r="4.3" fill="#E2E8F0" />
          <circle cx="61" cy="36" r="2" fill="#475569" />
        </svg>
      )

    case 'car':
      return (
        <svg viewBox="0 0 80 48" preserveAspectRatio="xMidYMid meet" fill="none" className={className} aria-hidden="true">
          <ellipse cx="40" cy="42.5" rx="33" ry="2.8" fill="#0F172A" opacity="0.12" />
          {/* Fastback Roof & Tinted Cabin Windows */}
          <path d="M19 24.5L27 14C28.5 12.2 31 11.5 33.8 11.5H49.5C52.5 11.5 55 12.8 57 15.2L63.5 24.5Z" fill="#0284C7" stroke="#0369A1" strokeWidth="1.3" strokeLinejoin="round" />
          {/* Window cutouts */}
          <path d="M23 23.5L28.5 15.5C29.3 14.4 30.5 14 32 14H40V23.5H23Z" fill="#E0F2FE" />
          <path d="M42 14H49C51 14 53 15 54.4 16.8L59 23.5H42V14Z" fill="#BAE6FD" />
          {/* Glass highlight glare */}
          <path d="M31 14.5L27.5 23M48 14.5L45 23" stroke="#FFFFFF" strokeWidth="1.4" strokeLinecap="round" opacity="0.7" />
          {/* B-Pillar */}
          <rect x="39.5" y="13.5" width="2.5" height="10.5" fill="#1E293B" />
          {/* Side Mirror */}
          <rect x="52" y="21" width="4.5" height="2.6" rx="1.2" fill="#0369A1" />
          {/* Lower Sedan Body */}
          <path d="M9 28.5C9 25.8 11.5 24 14.5 24H65.5C69.5 24 72 26.5 72 30.2V34.5C72 35.8 71 36.8 69.5 36.8H11.5C10 36.8 9 35.5 9 34V28.5Z" fill="#38BDF8" stroke="#0284C7" strokeWidth="1.4" />
          {/* Character crease line & Door handles */}
          <line x1="16" y1="29.5" x2="64" y2="29.5" stroke="#0284C7" strokeWidth="1" opacity="0.55" />
          <rect x="34" y="26.2" width="4.2" height="1.4" rx="0.7" fill="#0369A1" />
          <rect x="46" y="26.2" width="4.2" height="1.4" rx="0.7" fill="#0369A1" />
          {/* Tail light & LED Headlight */}
          <path d="M9.5 26.5H13.5C14.2 26.5 14.5 28.8 13.5 29.2H9.5V26.5Z" fill="#EF4444" />
          <path d="M65.5 27H71.2V30.2H65C64.2 30.2 64.2 27 65.5 27Z" fill="#FEF08A" />
          {/* Front Bumper Vent */}
          <rect x="66" y="32" width="5.5" height="2.2" rx="1" fill="#1E293B" />
          {/* Rear Tire & Multi-spoke Alloy Rim */}
          <circle cx="22.5" cy="36.5" r="7" fill="#1E293B" />
          <circle cx="22.5" cy="36.5" r="4.4" fill="#F1F5F9" />
          <circle cx="22.5" cy="36.5" r="2" fill="#475569" />
          {/* Front Tire & Multi-spoke Alloy Rim */}
          <circle cx="58.5" cy="36.5" r="7" fill="#1E293B" />
          <circle cx="58.5" cy="36.5" r="4.4" fill="#F1F5F9" />
          <circle cx="58.5" cy="36.5" r="2" fill="#475569" />
        </svg>
      )

    case 'van':
      return (
        <svg viewBox="0 0 80 48" preserveAspectRatio="xMidYMid meet" fill="none" className={className} aria-hidden="true">
          <ellipse cx="40" cy="42.5" rx="33" ry="2.8" fill="#0F172A" opacity="0.12" />
          {/* Signature L300 Enclosed Van Body */}
          <path d="M9 13C9 11.3 10.3 10 12 10H56.5C59 10 61.2 11.2 62.6 13.4L69.5 24.5C70.5 26.2 71 28.2 71 30.5V35.5C71 36.6 70.1 37.5 69 37.5H11C9.9 37.5 9 36.6 9 35.5V13Z" fill="#F8FAFC" stroke="#4F46E5" strokeWidth="1.5" strokeLinejoin="round" />
          {/* Blue/Indigo JAPA Fleet Livery Stripe */}
          <path d="M9.5 27H70.5V30.5H9.5V27Z" fill="#4F46E5" />
          <path d="M9.5 24.5H50V26.2H9.5V24.5Z" fill="#818CF8" opacity="0.6" />
          {/* Roof Rack Rail */}
          <path d="M16 10V8.2H47V10" stroke="#64748B" strokeWidth="1.3" strokeLinecap="round" />
          {/* Cargo Box Rib Seams & Sliding Door */}
          <line x1="30" y1="11" x2="30" y2="36.5" stroke="#CBD5E1" strokeWidth="1.1" />
          <line x1="49.5" y1="11" x2="49.5" y2="36.5" stroke="#94A3B8" strokeWidth="1.2" />
          {/* Cab Door Glass & Sloped Windshield */}
          <path d="M52 13H58.5C59.8 13 61 13.7 61.8 15L66 22.5H52V13Z" fill="#BAE6FD" stroke="#38BDF8" strokeWidth="1.1" />
          <line x1="59" y1="13.5" x2="56.5" y2="22" stroke="#FFFFFF" strokeWidth="1.2" opacity="0.8" />
          {/* Cab Door Handle & Side Mirror */}
          <rect x="52.5" y="24.5" width="3.5" height="1.3" rx="0.6" fill="#334155" />
          <rect x="65" y="19.5" width="3.5" height="4.2" rx="1" fill="#1E293B" />
          {/* Headlight & Amber Blinker + Chrome Bumper */}
          <rect x="66.5" y="25.5" width="4" height="3.2" rx="0.8" fill="#FEF08A" stroke="#EAB308" strokeWidth="0.8" />
          <rect x="67.5" y="29" width="3" height="1.8" rx="0.5" fill="#F97316" />
          <rect x="65" y="33.5" width="6.5" height="3.2" rx="1" fill="#1E293B" />
          {/* Tail light */}
          <rect x="9" y="27.5" width="2.8" height="5" rx="0.7" fill="#EF4444" />
          {/* Heavy Van Wheels */}
          <circle cx="22.5" cy="37" r="6.8" fill="#1E293B" />
          <circle cx="22.5" cy="37" r="4" fill="#E2E8F0" />
          <circle cx="22.5" cy="37" r="1.8" fill="#475569" />
          <circle cx="59.5" cy="37" r="6.8" fill="#1E293B" />
          <circle cx="59.5" cy="37" r="4" fill="#E2E8F0" />
          <circle cx="59.5" cy="37" r="1.8" fill="#475569" />
        </svg>
      )

    case 'truck':
      return (
        <svg viewBox="0 0 80 48" preserveAspectRatio="xMidYMid meet" fill="none" className={className} aria-hidden="true">
          <ellipse cx="40" cy="42.5" rx="34" ry="2.8" fill="#0F172A" opacity="0.12" />
          {/* Closed Aluminum Ribbed Cargo Container */}
          <rect x="7" y="8" width="44" height="26" rx="2.5" fill="#F1F5F9" stroke="#7C3AED" strokeWidth="1.5" />
          {/* Corrugated Aluminum Container Ribs */}
          {[14, 21, 28, 35, 42].map((xPos) => (
            <line key={xPos} x1={xPos} y1="10" x2={xPos} y2="32" stroke="#CBD5E1" strokeWidth="1.3" />
          ))}
          {/* Container Purple Branding Band */}
          <rect x="7.5" y="26.5" width="43" height="3.5" fill="#7C3AED" opacity="0.85" />
          {/* Chassis Frame & Diesel Fuel Tank */}
          <rect x="11" y="34" width="58" height="3.5" rx="1" fill="#334155" />
          <rect x="34" y="34" width="9" height="4.5" rx="1.2" fill="#64748B" stroke="#1E293B" strokeWidth="1" />
          {/* Cab-over Front Engine Unit */}
          <path d="M51 15H63.5C65.5 15 67 16 68 18L72 25.5V35.5C72 36.6 71 37.5 69.8 37.5H51V15Z" fill="#8B5CF6" stroke="#6D28D9" strokeWidth="1.5" strokeLinejoin="round" />
          {/* Truck Cab Windshield */}
          <path d="M54 17.5H63.2C64.2 17.5 65.1 18 65.7 19L68.5 24.5H54V17.5Z" fill="#BAE6FD" stroke="#38BDF8" strokeWidth="1" />
          {/* Mirror Arm & Mirror */}
          <line x1="66" y1="19" x2="68.5" y2="18.5" stroke="#1E293B" strokeWidth="1.4" />
          <rect x="67.8" y="18.5" width="2.4" height="5" rx="0.8" fill="#1E293B" />
          {/* Front Grille & Headlight */}
          <rect x="65" y="27" width="6.5" height="3.5" rx="0.8" fill="#1E293B" />
          <rect x="67" y="31.5" width="4.5" height="2.4" rx="0.7" fill="#FEF08A" />
          {/* Heavy Truck Dual-Axle Tires */}
          <circle cx="20" cy="37.2" r="6.8" fill="#1E293B" />
          <circle cx="20" cy="37.2" r="3.8" fill="#E2E8F0" />
          <circle cx="20" cy="37.2" r="1.6" fill="#475569" />
          <circle cx="60.5" cy="37.2" r="6.8" fill="#1E293B" />
          <circle cx="60.5" cy="37.2" r="3.8" fill="#E2E8F0" />
          <circle cx="60.5" cy="37.2" r="1.6" fill="#475569" />
        </svg>
      )

    case 'bus':
      return (
        <svg viewBox="0 0 80 48" preserveAspectRatio="xMidYMid meet" fill="none" className={className} aria-hidden="true">
          <ellipse cx="40" cy="42.5" rx="35" ry="2.8" fill="#0F172A" opacity="0.12" />
          {/* Roof AC Condenser Units */}
          <rect x="19" y="6.5" width="16" height="3" rx="1.2" fill="#CBD5E1" stroke="#64748B" strokeWidth="1" />
          <rect x="44" y="6.5" width="12" height="3" rx="1.2" fill="#CBD5E1" stroke="#64748B" strokeWidth="1" />
          {/* Provincial Highway Coach Body */}
          <path d="M7 12.5C7 10.6 8.6 9 10.5 9H64.5C67.5 9 70 10.8 71 13.8L73.5 23.5V35.5C73.5 36.8 72.5 37.8 71.2 37.8H9.2C8 37.8 7 36.8 7 35.5V12.5Z" fill="#FFF1F2" stroke="#E11D48" strokeWidth="1.5" strokeLinejoin="round" />
          {/* Victory Liner / Crimson Coach Livery */}
          <path d="M7.5 24.5H73V28H7.5V24.5Z" fill="#E11D48" />
          {/* Tinted Panoramic Windows Row */}
          <rect x="10.5" y="12.5" width="10" height="9.5" rx="1.5" fill="#BAE6FD" stroke="#64748B" strokeWidth="0.9" />
          <rect x="22" y="12.5" width="10" height="9.5" rx="1.5" fill="#BAE6FD" stroke="#64748B" strokeWidth="0.9" />
          <rect x="33.5" y="12.5" width="10" height="9.5" rx="1.5" fill="#BAE6FD" stroke="#64748B" strokeWidth="0.9" />
          <rect x="45" y="12.5" width="10" height="9.5" rx="1.5" fill="#BAE6FD" stroke="#64748B" strokeWidth="0.9" />
          <path d="M56.5 12.5H67C68 12.5 69 13.2 69.4 14.3L71.2 22H56.5V12.5Z" fill="#7DD3FC" stroke="#0284C7" strokeWidth="1" />
          {/* Lower Luggage & Cargo Compartment Doors */}
          <rect x="29" y="29.5" width="10" height="6.2" rx="1" fill="#FECDD3" stroke="#FB7185" strokeWidth="1" />
          <rect x="40.5" y="29.5" width="10" height="6.2" rx="1" fill="#FECDD3" stroke="#FB7185" strokeWidth="1" />
          {/* Front LED Destination & Headlamps */}
          <rect x="69.5" y="29.5" width="3.5" height="2.6" rx="0.7" fill="#FEF08A" />
          <rect x="7" y="29" width="2.5" height="4" rx="0.6" fill="#EF4444" />
          {/* Coach Wheels */}
          <circle cx="19" cy="37.2" r="6.5" fill="#1E293B" />
          <circle cx="19" cy="37.2" r="3.8" fill="#E2E8F0" />
          <circle cx="19" cy="37.2" r="1.6" fill="#475569" />
          <circle cx="60" cy="37.2" r="6.5" fill="#1E293B" />
          <circle cx="60" cy="37.2" r="3.8" fill="#E2E8F0" />
          <circle cx="60" cy="37.2" r="1.6" fill="#475569" />
        </svg>
      )

    case 'air_cargo':
      return (
        <svg viewBox="0 0 80 48" preserveAspectRatio="xMidYMid meet" fill="none" className={className} aria-hidden="true">
          {/* Sky contrails */}
          <line x1="4" y1="22" x2="18" y2="22" stroke="#38BDF8" strokeWidth="1.6" strokeLinecap="round" opacity="0.65" />
          <line x1="8" y1="27" x2="21" y2="27" stroke="#818CF8" strokeWidth="1.4" strokeLinecap="round" opacity="0.55" />
          {/* Rear Wing */}
          <path d="M23 18L14 9H21L33 18H23Z" fill="#6366F1" stroke="#4338CA" strokeWidth="1.1" strokeLinejoin="round" />
          {/* Vertical Tail Fin */}
          <path d="M16 19L10 9H17L24 19H16Z" fill="#4F46E5" stroke="#3730A3" strokeWidth="1.2" strokeLinejoin="round" />
          {/* Fuselage */}
          <path d="M14 23C14 20.5 17 18.5 22 18.5H56C63 18.5 70 21.5 73 24.5C70 27.5 63 29 56 29H23C17 29 14 26.5 14 23Z" fill="#F8FAFC" stroke="#4F46E5" strokeWidth="1.4" strokeLinejoin="round" />
          {/* Blue Express Livery Stripe */}
          <path d="M16 24.5H68.5C67 26.3 63 27.2 57 27.2H22C18.5 27.2 16.5 26 16 24.5Z" fill="#0EA5E9" />
          {/* Cockpit Glass */}
          <path d="M58 20C62 20 65.5 21 67.5 22.8H59.5C58.5 22.8 58 22 58 21V20Z" fill="#BAE6FD" stroke="#0284C7" strokeWidth="1" />
          {/* Cabin Portholes */}
          {[29, 34, 39, 44, 49, 54].map((x) => (
            <circle key={x} cx={x} cy="22.3" r="1.2" fill="#38BDF8" />
          ))}
          {/* Main Foreground Swept Wing & Jet Turbine */}
          <path d="M36 25.5L26 39H33.5L47 26.5H36Z" fill="#38BDF8" stroke="#0284C7" strokeWidth="1.2" strokeLinejoin="round" />
          <rect x="33" y="30" width="9" height="4.2" rx="2" fill="#334155" stroke="#1E293B" strokeWidth="1" />
          <circle cx="42" cy="32.1" r="1.8" fill="#94A3B8" />
        </svg>
      )

    case 'sea_cargo':
      return (
        <svg viewBox="0 0 80 48" preserveAspectRatio="xMidYMid meet" fill="none" className={className} aria-hidden="true">
          {/* Ocean Waves */}
          <path d="M6 40C10 38 14 38 18 40C22 42 26 42 30 40C34 38 38 38 42 40C46 42 50 42 54 40C58 38 62 38 66 40C70 42 74 41 76 39" stroke="#06B6D4" strokeWidth="2.2" strokeLinecap="round" opacity="0.7" />
          {/* Stacked Shipping Containers */}
          <rect x="18" y="18" width="12" height="7" rx="1" fill="#F97316" stroke="#C2410C" strokeWidth="1" />
          <rect x="31" y="18" width="12" height="7" rx="1" fill="#3B82F6" stroke="#1D4ED8" strokeWidth="1" />
          <rect x="44" y="18" width="12" height="7" rx="1" fill="#10B981" stroke="#047857" strokeWidth="1" />
          <rect x="24" y="11" width="12" height="7" rx="1" fill="#EC4899" stroke="#BE185D" strokeWidth="1" />
          <rect x="37" y="11" width="12" height="7" rx="1" fill="#8B5CF6" stroke="#6D28D9" strokeWidth="1" />
          {/* Bridge Superstructure */}
          <path d="M11 10H18V25H11V10Z" fill="#F8FAFC" stroke="#475569" strokeWidth="1.2" />
          <rect x="13" y="12.5" width="4" height="2.2" rx="0.5" fill="#38BDF8" />
          <rect x="12.5" y="6" width="3" height="4" rx="0.7" fill="#EF4444" />
          {/* Steel Vessel Hull */}
          <path d="M7 25H71L64 37.5H13L7 25Z" fill="#0F172A" stroke="#334155" strokeWidth="1.3" strokeLinejoin="round" />
          <path d="M10.5 32.5H66.5L64 37.5H13L10.5 32.5Z" fill="#E11D48" />
          {/* Bow Crest & Portholes */}
          <circle cx="59" cy="28.5" r="1.3" fill="#BAE6FD" />
          <circle cx="54" cy="28.5" r="1.3" fill="#BAE6FD" />
        </svg>
      )

    default:
      // Realistic 3D Isometric Express Shipping Parcel (J&T / LBC)
      return (
        <svg viewBox="0 0 80 48" preserveAspectRatio="xMidYMid meet" fill="none" className={className} aria-hidden="true">
          <ellipse cx="40" cy="43" rx="22" ry="3" fill="#0F172A" opacity="0.12" />
          {/* Speed streaks */}
          <line x1="8" y1="21" x2="17" y2="21" stroke="#10B981" strokeWidth="1.8" strokeLinecap="round" opacity="0.7" />
          <line x1="11" y1="26" x2="17" y2="26" stroke="#34D399" strokeWidth="1.5" strokeLinecap="round" opacity="0.6" />
          {/* Top Face */}
          <path d="M40 6L61 15.5L40 25L19 15.5L40 6Z" fill="#FDE68A" stroke="#D97706" strokeWidth="1.3" strokeLinejoin="round" />
          {/* Left Front Face */}
          <path d="M19 15.5L40 25V42L19 32.5V15.5Z" fill="#F59E0B" stroke="#B45309" strokeWidth="1.3" strokeLinejoin="round" />
          {/* Right Side Face */}
          <path d="M61 15.5L40 25V42L61 32.5V15.5Z" fill="#D97706" stroke="#92400E" strokeWidth="1.3" strokeLinejoin="round" />
          {/* Glossy Packing Tape Strip */}
          <path d="M30 10.5L51 20L48 21.3L27 11.8L30 10.5Z" fill="#FEF9C3" opacity="0.9" />
          <path d="M48 21.3L51 20V28.5L48 29.8V21.3Z" fill="#FEF08A" opacity="0.85" />
          {/* J&T / LBC Express Shipping Waybill Sticker */}
          <path d="M23 21.5L35 27V34L23 28.5V21.5Z" fill="#FFFFFF" stroke="#E2E8F0" strokeWidth="0.8" />
          <line x1="25" y1="24.5" x2="33" y2="28.2" stroke="#10B981" strokeWidth="1.6" strokeLinecap="round" />
          <line x1="25" y1="27" x2="31" y2="29.8" stroke="#64748B" strokeWidth="1.2" strokeLinecap="round" />
          {/* Express Verified Pill Badge */}
          <circle cx="57" cy="14" r="6.5" fill="#10B981" stroke="#FFFFFF" strokeWidth="1.5" />
          <path d="M54.2 14L56.2 16L59.8 12" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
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
      <VehicleSvgIcon vehicle={opt.id} className={compact ? 'w-5 h-3.5' : 'w-6 h-4'} />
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
      <div className={cn('grid gap-2', compact ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-2 sm:grid-cols-4')}>
        {DISPATCH_VEHICLES.map((opt) => {
          const isSelected = value === opt.id
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => onChange(opt.id, opt.defaultCourier)}
              title={opt.examples}
              className={cn(
                'relative flex flex-col items-center justify-center rounded-2xl border p-2.5 text-center transition-all active:scale-[0.98]',
                compact ? 'min-h-[78px]' : 'min-h-[96px]',
                isSelected ? opt.activeCardClass : opt.idleCardClass
              )}
            >
              {isSelected && (
                <span className="absolute right-2 top-2 flex h-4 w-4 items-center justify-center rounded-full bg-indigo-600 text-white shadow-2xs">
                  <Check className="h-2.5 w-2.5" />
                </span>
              )}
              <span
                className={cn(
                  'inline-flex items-center justify-center rounded-xl border transition-colors mb-1.5 w-full',
                  compact ? 'py-1 px-2' : 'py-1.5 px-3',
                  isSelected ? opt.activeStageClass : opt.idleStageClass
                )}
              >
                <VehicleSvgIcon vehicle={opt.id} className={compact ? 'w-11 h-7' : 'w-14 h-9'} />
              </span>
              <span className={cn('font-extrabold leading-tight', compact ? 'text-[11px]' : 'text-xs')}>
                {compact ? opt.shortLabel : opt.label}
              </span>
              {!compact && (
                <span className="text-[10px] opacity-75 mt-0.5 line-clamp-1">
                  {opt.examples.split(' · ')[0]}
                </span>
              )}
            </button>
          )
        })}
      </div>
    </div>
  )
}
