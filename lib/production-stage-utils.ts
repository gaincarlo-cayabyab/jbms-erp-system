import { createClient } from '@/lib/supabase/client'
import type { JobOrder, JobStageStatus } from '@/types/production'
import type { SalesOrder } from '@/types/sales'
import type { Customer, CustomerType, LoyaltyTier } from '@/types/customer'
import type { DeliveryTransitData, TransitDispatchUpdate } from '@/components/ui/delivery-transit-tracker'

export const CLAIMED_AUTO_ARCHIVE_MS = 5 * 60 * 1000
export const TRANSIT_MARKER = '[TRANSIT_ACTIVE]'
const CLAIMED_STORAGE_KEY = 'jbms_job_claimed_at_v1'

export const MIDDLE_WORKFLOW_STAGES: Array<{
  id: JobStageStatus
  label: string
  shortLabel: string
}> = [
  { id: 'Pre_Press', label: 'Pre-Press / Film', shortLabel: 'Pre-Press' },
  { id: 'Printing', label: 'Printing / Press', shortLabel: 'Printing' },
  { id: 'Finishing', label: 'Sewing / Cut', shortLabel: 'Sewing' },
  { id: 'Quality_Check', label: 'QC Check', shortLabel: 'QC' },
]

export interface PrintWorkstationDef {
  id: string
  short: string
  specialty: string
  defaultRoute: JobStageStatus[]
}

export const PRINT_WORKSTATIONS: PrintWorkstationDef[] = [
  {
    id: 'Sublimation & Apparel',
    short: 'Sublimation',
    specialty: 'Jerseys · Polos · Sportswear',
    defaultRoute: ['Pre_Press', 'Printing', 'Finishing', 'Quality_Check'],
  },
  {
    id: 'DTF & Heat Press',
    short: 'DTF & Heat Press',
    specialty: 'Custom Tees · Totes · Hoodies',
    defaultRoute: ['Printing', 'Finishing', 'Quality_Check'],
  },
  {
    id: 'Embroidery & Uniforms',
    short: 'Embroidery',
    specialty: 'Uniform Logos · Caps · Patches',
    defaultRoute: ['Pre_Press', 'Finishing', 'Quality_Check'],
  },
  {
    id: 'Silkscreen Printing',
    short: 'Silkscreen',
    specialty: 'Bulk Event Tees · Mesh Screens',
    defaultRoute: ['Pre_Press', 'Printing', 'Quality_Check'],
  },
  {
    id: 'Large Format Printing',
    short: 'Large Format',
    specialty: 'Tarpaulin · Panaflex · Canvas',
    defaultRoute: ['Pre_Press', 'Printing', 'Quality_Check'],
  },
  {
    id: 'Sticker & Decal Cutting',
    short: 'Sticker & Decal',
    specialty: 'Die-Cut Vinyl · Labels · Sintra',
    defaultRoute: ['Printing', 'Finishing', 'Quality_Check'],
  },
  {
    id: 'Digital Press',
    short: 'Digital Press',
    specialty: 'Cards · Flyers · Brochures',
    defaultRoute: ['Printing', 'Quality_Check'],
  },
  {
    id: 'Document & ID Printing',
    short: 'Docs & PVC IDs',
    specialty: 'Rush Docs · PVC IDs · Passes',
    defaultRoute: ['Printing', 'Quality_Check'],
  },
  {
    id: 'UV Flatbed & Merch',
    short: 'Mugs & Merch',
    specialty: 'Mugs · Tumblers · Giveaways',
    defaultRoute: ['Printing', 'Quality_Check'],
  },
  {
    id: 'Signage Fabrication',
    short: 'Signage Fab',
    specialty: 'LED Acrylic · Lightboxes · Frames',
    defaultRoute: ['Pre_Press', 'Finishing', 'Quality_Check'],
  },
  {
    id: 'Laser & CNC Routing',
    short: 'Laser & CNC',
    specialty: 'Acrylic Awards · Wood · Stamps',
    defaultRoute: ['Finishing', 'Quality_Check'],
  },
  {
    id: 'Finishing & Lamination',
    short: 'Finishing Only',
    specialty: 'Sewing · Binding · Lamination',
    defaultRoute: ['Finishing'],
  },
]

export const WORKSTATION_DEFAULT_ROUTES: Record<string, JobStageStatus[]> = Object.fromEntries(
  PRINT_WORKSTATIONS.map((w) => [w.id, w.defaultRoute])
)

export function getDefaultMiddleRouteForArea(area?: string | null): JobStageStatus[] {
  if (!area) return WORKSTATION_DEFAULT_ROUTES['Sublimation & Apparel']
  if (WORKSTATION_DEFAULT_ROUTES[area]) return WORKSTATION_DEFAULT_ROUTES[area]

  const lower = area.toLowerCase()
  if (
    lower.includes('mug') ||
    lower.includes('tumbler') ||
    lower.includes('merch') ||
    lower.includes('uv') ||
    lower.includes('pvc') ||
    lower.includes('doc') ||
    lower.includes('digital') ||
    lower.includes('card') ||
    lower.includes('flyer')
  ) {
    return ['Printing', 'Quality_Check']
  }
  if (
    lower.includes('laser') ||
    lower.includes('cnc') ||
    lower.includes('engrav') ||
    lower.includes('lamina') ||
    lower.includes('bind') ||
    lower.includes('sew')
  ) {
    return ['Finishing', 'Quality_Check']
  }
  if (
    lower.includes('embroid') ||
    lower.includes('sign') ||
    lower.includes('acrylic') ||
    lower.includes('led')
  ) {
    return ['Pre_Press', 'Finishing', 'Quality_Check']
  }
  if (
    lower.includes('tarp') ||
    lower.includes('large') ||
    lower.includes('banner') ||
    lower.includes('panaflex') ||
    lower.includes('silk') ||
    lower.includes('screen')
  ) {
    return ['Pre_Press', 'Printing', 'Quality_Check']
  }
  if (lower.includes('dtf') || lower.includes('heat') || lower.includes('sticker') || lower.includes('decal') || lower.includes('vinyl')) {
    return ['Printing', 'Finishing', 'Quality_Check']
  }
  return ['Printing', 'Quality_Check']
}

export function stripSystemMarkers(notes?: string | null): string {
  if (!notes) return ''
  return notes
    .replace(/\[TRANSIT_ACTIVE\]/g, '')
    .replace(/\[ROUTE:[^\]]*\]/g, '')
    .replace(/\[CUST:[^\]]*\]/g, '')
    .replace(/\[SHIP:[^\]]*\]/g, '')
    .replace(/\n{2,}/g, '\n')
    .trim()
}

// Backwards-compatible alias kept for existing callers
export const stripTransitMarker = stripSystemMarkers

export function withTransitMarker(notes: string | null | undefined, active: boolean): string | null {
  const withoutTransit = (notes || '')
    .replace(/\[TRANSIT_ACTIVE\]/g, '')
    .replace(/\n{2,}/g, '\n')
    .trim()
  if (!active) return withoutTransit || null
  return withoutTransit ? `${withoutTransit}\n${TRANSIT_MARKER}` : TRANSIT_MARKER
}

export type OverseasTransitPhase =
  | 'packed'
  | 'to_airport'
  | 'in_flight'
  | 'dest_delivery'
  | 'delivered'

export interface JobShipmentMeta {
  isOverseas: boolean
  leg1Vehicle?: string | null
  airportHub?: string | null
  destinationCountry?: string | null
  overseasPhase?: OverseasTransitPhase
  intlAwb?: string | null
  packageSpecs?: string | null
}

export interface JobCustomerMeta {
  id?: string | null
  name: string
  phone?: string | null
}

function sanitizeTagField(v?: string | null): string {
  return (v || '').trim().replace(/[|\]]/g, '')
}

export function serializeJobNotesWithMeta(params: {
  cleanNotes?: string | null
  isTransit?: boolean
  middleRoute?: JobStageStatus[] | null
  customer?: JobCustomerMeta | null
  shipment?: JobShipmentMeta | null
}): string | null {
  const parts: string[] = []
  const text = stripSystemMarkers(params.cleanNotes)
  if (text) parts.push(text)

  if (params.customer && params.customer.name.trim()) {
    const safeId = sanitizeTagField(params.customer.id)
    const safeName = sanitizeTagField(params.customer.name)
    const safePhone = sanitizeTagField(params.customer.phone)
    parts.push(`[CUST:${safeId}|${safeName}|${safePhone}]`)
  }

  if (params.middleRoute) {
    const validIds = MIDDLE_WORKFLOW_STAGES.map((s) => s.id).filter((id) =>
      params.middleRoute?.includes(id)
    )
    parts.push(`[ROUTE:${validIds.length > 0 ? validIds.join(',') : 'NONE'}]`)
  }

  if (params.shipment?.isOverseas) {
    const s = params.shipment
    parts.push(
      `[SHIP:${sanitizeTagField(s.leg1Vehicle || 'van')}|${sanitizeTagField(
        s.airportHub || 'NAIA / Cargo Hub'
      )}|${sanitizeTagField(s.destinationCountry || 'Overseas')}|${sanitizeTagField(
        s.overseasPhase || 'packed'
      )}|${sanitizeTagField(s.intlAwb)}|${sanitizeTagField(s.packageSpecs)}]`
    )
  }

  if (params.isTransit) {
    parts.push(TRANSIT_MARKER)
  }

  return parts.length > 0 ? parts.join('\n') : null
}

export function extractJobShipmentMeta(notes?: string | null): JobShipmentMeta | null {
  if (!notes) return null
  const match = notes.match(
    /\[SHIP:([^|\]]*)\|([^|\]]*)\|([^|\]]*)\|([^|\]]*)\|?([^|\]]*)\|?([^\]]*)\]/
  )
  if (!match) return null
  const phaseRaw = (match[4] || 'packed').trim() as OverseasTransitPhase
  const validPhases: OverseasTransitPhase[] = [
    'packed',
    'to_airport',
    'in_flight',
    'dest_delivery',
    'delivered',
  ]
  return {
    isOverseas: true,
    leg1Vehicle: match[1]?.trim() || 'van',
    airportHub: match[2]?.trim() || 'NAIA / Cargo Hub',
    destinationCountry: match[3]?.trim() || 'Overseas',
    overseasPhase: validPhases.includes(phaseRaw) ? phaseRaw : 'packed',
    intlAwb: match[5]?.trim() || null,
    packageSpecs: match[6]?.trim() || null,
  }
}

export function withShipmentMeta(
  notes: string | null | undefined,
  shipment?: JobShipmentMeta | null
): string | null {
  const withoutShip = (notes || '')
    .replace(/\[SHIP:[^\]]*\]/g, '')
    .replace(/\n{2,}/g, '\n')
    .trim()
  if (!shipment?.isOverseas) return withoutShip || null
  const tag = `[SHIP:${sanitizeTagField(shipment.leg1Vehicle || 'van')}|${sanitizeTagField(
    shipment.airportHub || 'NAIA / Cargo Hub'
  )}|${sanitizeTagField(shipment.destinationCountry || 'Overseas')}|${sanitizeTagField(
    shipment.overseasPhase || 'packed'
  )}|${sanitizeTagField(shipment.intlAwb)}|${sanitizeTagField(shipment.packageSpecs)}]`
  return withoutShip ? `${withoutShip}\n${tag}` : tag
}

export function extractJobCustomerMeta(notes?: string | null): JobCustomerMeta | null {
  if (!notes) return null
  const match = notes.match(/\[CUST:([^|\]]*)\|([^|\]]*)\|([^\]]*)\]/)
  if (!match) return null
  const name = (match[2] || '').trim()
  if (!name) return null
  return {
    id: match[1]?.trim() || null,
    name,
    phone: match[3]?.trim() || null,
  }
}

export function extractJobMiddleRoute(job: JobOrder): JobStageStatus[] {
  const notes = job.notes || ''
  const match = notes.match(/\[ROUTE:([^\]]*)\]/)
  if (match) {
    const raw = (match[1] || '').trim()
    if (raw === 'NONE' || raw === '') return []
    const parsed = raw
      .split(',')
      .map((s) => s.trim() as JobStageStatus)
      .filter((s) => MIDDLE_WORKFLOW_STAGES.some((m) => m.id === s))
    return parsed
  }
  return getDefaultMiddleRouteForArea(job.production_area)
}

export function isJobDeliveryOrder(job: JobOrder): boolean {
  return Boolean(
    job.dispatch_vehicle ||
      job.sales_orders?.dispatch_vehicle ||
      job.sales_orders?.fulfillment_type === 'delivery' ||
      job.sales_orders?.fulfillment_status === 'pending_dispatch' ||
      job.sales_orders?.fulfillment_status === 'out_for_delivery' ||
      (job.notes || '').includes(TRANSIT_MARKER)
  )
}

export function resolveCanonicalJobStage(job: JobOrder): JobStageStatus {
  const s = job.stage_status
  if (s === 'Cancelled') return 'Cancelled'
  if (s === 'Done' || s === 'Completed') return 'Done'
  if (s === 'Out_For_Delivery') return 'Out_For_Delivery'
  if (
    (s === 'Ready' || s === 'Ready_For_Pickup') &&
    (job.sales_orders?.fulfillment_status === 'out_for_delivery' ||
      (job.notes || '').includes(TRANSIT_MARKER))
  ) {
    return 'Out_For_Delivery'
  }
  if (s === 'Ready_For_Pickup') return 'Ready'
  if (s === 'In_Production') return 'Printing'
  if (s === 'Pending') return 'Queued'
  return s
}

export function getJobPipelineStages(job: JobOrder): JobStageStatus[] {
  const activeMiddle = new Set(extractJobMiddleRoute(job))
  const current = resolveCanonicalJobStage(job)
  const delivery = isJobDeliveryOrder(job)

  const list: JobStageStatus[] = ['Queued']
  for (const m of MIDDLE_WORKFLOW_STAGES) {
    if (activeMiddle.has(m.id) || current === m.id) {
      list.push(m.id)
    }
  }
  list.push('Ready')
  if (delivery || current === 'Out_For_Delivery') {
    list.push('Out_For_Delivery')
  }
  list.push('Done')
  return list
}

export function getJobNextStage(job: JobOrder): JobStageStatus | null {
  const current = resolveCanonicalJobStage(job)
  const route = getJobPipelineStages(job)
  const idx = route.indexOf(current)
  if (idx === -1 || idx >= route.length - 1) return null
  return route[idx + 1]
}

export function getJobPrevStage(job: JobOrder): JobStageStatus | null {
  const current = resolveCanonicalJobStage(job)
  const route = getJobPipelineStages(job)
  const idx = route.indexOf(current)
  if (idx <= 0) return null
  return route[idx - 1]
}

export interface ResolvedJobCustomer {
  id?: string | null
  name: string
  phone?: string | null
  loyalty_tier?: LoyaltyTier | string
  customer_type?: CustomerType | string
}

export function resolveJobCustomer(
  job: JobOrder,
  customersById?: Record<string, Customer>
): ResolvedJobCustomer {
  const soCust = job.sales_orders?.customers
  if (soCust) {
    return {
      id: soCust.id,
      name: soCust.name,
      phone: soCust.contact_number,
      loyalty_tier: soCust.loyalty_tier,
      customer_type: soCust.customer_type,
    }
  }
  if (job.sales_orders?.recipient_name) {
    return {
      id: job.sales_orders.customer_id,
      name: job.sales_orders.recipient_name,
      phone: job.sales_orders.recipient_phone,
    }
  }
  const meta = extractJobCustomerMeta(job.notes)
  if (meta) {
    const matched = meta.id && customersById ? customersById[meta.id] : undefined
    return {
      id: matched?.id || meta.id || null,
      name: matched?.name || meta.name,
      phone: matched?.contact_number || meta.phone || null,
      loyalty_tier: matched?.loyalty_tier,
      customer_type: matched?.customer_type,
    }
  }
  return { name: 'Walk-in Customer' }
}

export function getClaimedTimestampMap(): Record<string, number> {
  if (typeof window === 'undefined') return {}
  try {
    const raw = window.localStorage.getItem(CLAIMED_STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    return typeof parsed === 'object' && parsed !== null ? parsed : {}
  } catch {
    return {}
  }
}

function saveClaimedTimestampMap(map: Record<string, number>) {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(CLAIMED_STORAGE_KEY, JSON.stringify(map))
  } catch {
    // ignore quota errors
  }
}

export function recordJobClaimedTimestamp(jobId: string, timestamp = Date.now()): Record<string, number> {
  const map = getClaimedTimestampMap()
  map[jobId] = timestamp
  saveClaimedTimestampMap(map)
  return map
}

export function clearJobClaimedTimestamp(jobId: string): Record<string, number> {
  const map = getClaimedTimestampMap()
  delete map[jobId]
  saveClaimedTimestampMap(map)
  return map
}

export function archiveJobImmediately(jobId: string): Record<string, number> {
  return recordJobClaimedTimestamp(jobId, Date.now() - CLAIMED_AUTO_ARCHIVE_MS - 1000)
}

export function getJobClaimedMs(job: JobOrder, claimedMap: Record<string, number>): number | null {
  const canonical = resolveCanonicalJobStage(job)
  if (canonical !== 'Done') return null

  const recorded = claimedMap[job.id]
  if (typeof recorded === 'number' && !Number.isNaN(recorded)) {
    return recorded
  }

  const extra = job as JobOrder & { completed_at?: string; updated_at?: string }
  const fallbackIso = extra.completed_at || extra.updated_at || job.created_at
  const parsed = Date.parse(fallbackIso)
  return Number.isNaN(parsed) ? 0 : parsed
}

export function isJobArchived(
  job: JobOrder,
  nowMs: number,
  claimedMap: Record<string, number>
): boolean {
  const canonical = resolveCanonicalJobStage(job)
  if (canonical !== 'Done') return false
  const claimedAt = getJobClaimedMs(job, claimedMap)
  if (claimedAt === null) return false
  return nowMs - claimedAt >= CLAIMED_AUTO_ARCHIVE_MS
}

export function formatArchiveCountdown(
  job: JobOrder,
  nowMs: number,
  claimedMap: Record<string, number>
): string {
  const claimedAt = getJobClaimedMs(job, claimedMap)
  if (claimedAt === null) return '5m 00s'
  const remaining = Math.max(0, CLAIMED_AUTO_ARCHIVE_MS - (nowMs - claimedAt))
  if (remaining <= 0) return 'Archiving…'
  const mins = Math.floor(remaining / 60000)
  const secs = Math.floor((remaining % 60000) / 1000)
  return `${mins}m ${String(secs).padStart(2, '0')}s`
}

export function jobToDeliveryTransitData(
  job: JobOrder,
  customersById?: Record<string, Customer>
): DeliveryTransitData {
  const canonical = resolveCanonicalJobStage(job)
  const so = job.sales_orders
  const resolvedCustomer = resolveJobCustomer(job, customersById)
  const vehicle = job.dispatch_vehicle || so?.dispatch_vehicle || 'motorcycle'
  const parsedShip = extractJobShipmentMeta(job.notes)
  const isVehicleIntl = vehicle === 'air_cargo' || vehicle === 'sea_cargo'
  const phase =
    canonical === 'Done'
      ? 'delivered'
      : canonical === 'Out_For_Delivery'
      ? 'out_for_delivery'
      : 'packed'

  const shipment: JobShipmentMeta | null =
    parsedShip ||
    (isVehicleIntl
      ? {
          isOverseas: true,
          leg1Vehicle: 'van',
          airportHub: vehicle === 'sea_cargo' ? 'Manila North Harbor / 2GO' : 'NAIA Cargo Terminal',
          destinationCountry: so?.shipping_address || 'International Destination',
          overseasPhase:
            canonical === 'Done'
              ? 'delivered'
              : canonical === 'Out_For_Delivery'
              ? 'to_airport'
              : 'packed',
          intlAwb: so?.tracking_number || null,
          packageSpecs: null,
        }
      : null)

  return {
    id: job.id,
    orderNumber: so?.order_number || null,
    jobNumber: job.job_number,
    customerName:
      resolvedCustomer.name !== 'Walk-in Customer'
        ? resolvedCustomer.name
        : 'Customer Delivery',
    phone: resolvedCustomer.phone || null,
    address: so?.shipping_address || so?.customers?.address || null,
    branchLabel: job.branch_id === 'manila_branch' ? 'JAPA Manila Hub' : 'JAPA Dagupan',
    dispatchVehicle: vehicle,
    courierName: so?.courier_name || null,
    trackingNumber: so?.tracking_number || shipment?.intlAwb || null,
    shippingFee: so?.shipping_fee ?? null,
    dueDate: job.deadline || so?.due_date || null,
    phase,
    shipment,
  }
}

export function orderToDeliveryTransitData(
  order: SalesOrder,
  linkedJob?: { job_number: string; stage_status?: string } | null
): DeliveryTransitData {
  const status = order.fulfillment_status
  const vehicle = order.dispatch_vehicle || 'motorcycle'
  const isVehicleIntl = vehicle === 'air_cargo' || vehicle === 'sea_cargo'
  const phase =
    status === 'delivered' || status === 'picked_up' || order.order_status === 'Delivered'
      ? 'delivered'
      : status === 'out_for_delivery' || linkedJob?.stage_status === 'Out_For_Delivery'
      ? 'out_for_delivery'
      : 'packed'

  return {
    id: order.id,
    orderNumber: order.order_number,
    jobNumber: linkedJob?.job_number || null,
    customerName: order.customers?.name || order.recipient_name || 'Walk-in / Delivery Client',
    phone: order.customers?.contact_number || order.recipient_phone || null,
    address: order.shipping_address || order.customers?.address || null,
    branchLabel: order.branch?.toLowerCase().includes('manila')
      ? 'JAPA Manila Hub'
      : 'JAPA Dagupan',
    dispatchVehicle: vehicle,
    courierName: order.courier_name || null,
    trackingNumber: order.tracking_number || null,
    shippingFee: order.shipping_fee ?? null,
    dueDate: order.due_date || order.pickup_date || null,
    phase,
    shipment: isVehicleIntl
      ? {
          isOverseas: true,
          leg1Vehicle: 'van',
          airportHub: vehicle === 'sea_cargo' ? 'Manila North Harbor / 2GO' : 'NAIA Cargo Terminal',
          destinationCountry: order.shipping_address || 'International Destination',
          overseasPhase:
            phase === 'delivered'
              ? 'delivered'
              : phase === 'out_for_delivery'
              ? 'to_airport'
              : 'packed',
          intlAwb: order.tracking_number || null,
        }
      : null,
  }
}

export async function persistJobAndOrderStage(params: {
  job: JobOrder
  nextStage: JobStageStatus
  dispatchUpdate?: TransitDispatchUpdate
}): Promise<{ nextDbStage: JobStageStatus; nextNotes: string | null }> {
  const { job, nextStage, dispatchUpdate } = params
  const supabase = createClient()

  // Persist 'Out_For_Delivery' via 'Ready' + [TRANSIT_ACTIVE] marker while preserving [CUST:...] [ROUTE:...] [SHIP:...]
  const isTransit = nextStage === 'Out_For_Delivery'
  const dbStage: JobStageStatus = isTransit ? 'Ready' : nextStage
  let nextNotes = withTransitMarker(job.notes, isTransit)
  const existingShip = extractJobShipmentMeta(nextNotes)
  const updatedShip = dispatchUpdate?.shipment ?? (
    existingShip
      ? {
          ...existingShip,
          overseasPhase:
            nextStage === 'Done' || nextStage === 'Completed'
              ? 'delivered'
              : nextStage === 'Out_For_Delivery' && existingShip.overseasPhase === 'packed'
              ? 'to_airport'
              : existingShip.overseasPhase,
        }
      : null
  )
  if (dispatchUpdate?.shipment !== undefined || existingShip) {
    nextNotes = withShipmentMeta(nextNotes, updatedShip)
  }

  const nextVehicle = dispatchUpdate?.dispatchVehicle || job.dispatch_vehicle || null

  const jobPatch: Record<string, unknown> = {
    stage_status: dbStage,
    notes: nextNotes,
  }
  if (dispatchUpdate?.dispatchVehicle) {
    jobPatch.dispatch_vehicle = dispatchUpdate.dispatchVehicle
  }

  const { error } = await supabase.from('job_orders').update(jobPatch).eq('id', job.id)
  if (error) throw new Error(error.message)

  if (job.sales_order_id) {
    const isDelivery =
      isJobDeliveryOrder(job) || Boolean(dispatchUpdate?.dispatchVehicle) || isTransit

    if (nextStage === 'Out_For_Delivery') {
      const orderPatch: Record<string, unknown> = {
        order_status: 'Ready',
        fulfillment_status: 'out_for_delivery',
        fulfillment_type: 'delivery',
      }
      if (nextVehicle) orderPatch.dispatch_vehicle = nextVehicle
      if (dispatchUpdate?.courierName !== undefined) {
        orderPatch.courier_name = dispatchUpdate.courierName || null
      }
      if (dispatchUpdate?.trackingNumber !== undefined) {
        orderPatch.tracking_number = dispatchUpdate.trackingNumber || null
      }
      await supabase.from('sales_orders').update(orderPatch).eq('id', job.sales_order_id)
    } else if (nextStage === 'Ready' || nextStage === 'Ready_For_Pickup') {
      await supabase
        .from('sales_orders')
        .update({
          order_status: 'Ready',
          fulfillment_status: isDelivery ? 'pending_dispatch' : 'ready_for_pickup',
        })
        .eq('id', job.sales_order_id)
    } else if (nextStage === 'Done' || nextStage === 'Completed') {
      await supabase
        .from('sales_orders')
        .update({
          order_status: 'Delivered',
          fulfillment_status: isDelivery ? 'delivered' : 'handed_over',
        })
        .eq('id', job.sales_order_id)
    } else if (nextStage === 'Cancelled') {
      await supabase
        .from('sales_orders')
        .update({
          order_status: 'Pending',
          fulfillment_status: isDelivery ? 'pending_dispatch' : 'pending_staging',
        })
        .eq('id', job.sales_order_id)
    } else if (['Pre_Press', 'Printing', 'Finishing', 'Quality_Check', 'Queued'].includes(nextStage)) {
      await supabase
        .from('sales_orders')
        .update({
          order_status: 'In_Production',
          fulfillment_status: isDelivery ? 'pending_dispatch' : 'pending_staging',
        })
        .eq('id', job.sales_order_id)
    }
  }

  return { nextDbStage: dbStage, nextNotes }
}
