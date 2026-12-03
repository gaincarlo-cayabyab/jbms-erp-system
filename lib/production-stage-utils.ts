import { createClient } from '@/lib/supabase/client'
import type { JobOrder, JobStageStatus } from '@/types/production'
import type { SalesOrder } from '@/types/sales'
import type { DeliveryTransitData, TransitDispatchUpdate } from '@/components/ui/delivery-transit-tracker'

export const CLAIMED_AUTO_ARCHIVE_MS = 5 * 60 * 1000
export const TRANSIT_MARKER = '[TRANSIT_ACTIVE]'
const CLAIMED_STORAGE_KEY = 'jbms_job_claimed_at_v1'

export function stripTransitMarker(notes?: string | null): string {
  if (!notes) return ''
  return notes
    .replace(/\[TRANSIT_ACTIVE\]/g, '')
    .replace(/\n{2,}/g, '\n')
    .trim()
}

export function withTransitMarker(notes: string | null | undefined, active: boolean): string | null {
  const cleaned = stripTransitMarker(notes)
  if (!active) return cleaned || null
  return cleaned ? `${cleaned}\n${TRANSIT_MARKER}` : TRANSIT_MARKER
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

export function jobToDeliveryTransitData(job: JobOrder): DeliveryTransitData {
  const canonical = resolveCanonicalJobStage(job)
  const so = job.sales_orders
  const phase =
    canonical === 'Done'
      ? 'delivered'
      : canonical === 'Out_For_Delivery'
      ? 'out_for_delivery'
      : 'packed'

  return {
    id: job.id,
    orderNumber: so?.order_number || null,
    jobNumber: job.job_number,
    customerName: so?.customers?.name || so?.recipient_name || 'Customer Delivery',
    phone: so?.customers?.contact_number || so?.recipient_phone || null,
    address: so?.shipping_address || so?.customers?.address || null,
    branchLabel: job.branch_id === 'manila_branch' ? 'JAPA Manila Hub' : 'JAPA Dagupan',
    dispatchVehicle: job.dispatch_vehicle || so?.dispatch_vehicle || 'motorcycle',
    courierName: so?.courier_name || null,
    trackingNumber: so?.tracking_number || null,
    shippingFee: so?.shipping_fee ?? null,
    dueDate: job.deadline || so?.due_date || null,
    phase,
  }
}

export function orderToDeliveryTransitData(
  order: SalesOrder,
  linkedJob?: { job_number: string; stage_status?: string } | null
): DeliveryTransitData {
  const status = order.fulfillment_status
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
    dispatchVehicle: order.dispatch_vehicle || 'motorcycle',
    courierName: order.courier_name || null,
    trackingNumber: order.tracking_number || null,
    shippingFee: order.shipping_fee ?? null,
    dueDate: order.due_date || order.pickup_date || null,
    phase,
  }
}

export async function persistJobAndOrderStage(params: {
  job: JobOrder
  nextStage: JobStageStatus
  dispatchUpdate?: TransitDispatchUpdate
}): Promise<{ nextDbStage: JobStageStatus; nextNotes: string | null }> {
  const { job, nextStage, dispatchUpdate } = params
  const supabase = createClient()

  // Persist 'Out_For_Delivery' via 'Ready' + [TRANSIT_ACTIVE] marker so existing Migration 22/23 DB constraints stay 100% safe
  const isTransit = nextStage === 'Out_For_Delivery'
  const dbStage: JobStageStatus = isTransit ? 'Ready' : nextStage
  const nextNotes = withTransitMarker(job.notes, isTransit)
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
