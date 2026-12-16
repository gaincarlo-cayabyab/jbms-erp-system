import type { SalesOrder } from '@/types/sales'

type OrderRefLike = Pick<SalesOrder, 'order_number' | 'order_type' | 'branch' | 'created_at'> & {
  tracking_number?: string | null
  customers?: { name?: string | null } | null
  recipient_name?: string | null
}

const IMPORT_ORDER_PREFIX_RE = /^(?:CSV|XLSX)-(?:OCT|NOV|DEC)26-|^CSV-\d+-RCPT-|^POS-/i
const HISTORICAL_PRE_DEC_PREFIX_RE = /^(?:CSV|XLSX)-(?:OCT|NOV)26-/i
const QASHIER_RECEIPT_RE = /^\d{15,18}$/

/** Identify sales orders originally imported from Qashier POS CSV/XLSX exports. */
export function isQashierPosImport(order: OrderRefLike): boolean {
  const ordNo = (order.order_number || '').trim()
  const tracking = (order.tracking_number || '').trim()
  return (
    IMPORT_ORDER_PREFIX_RE.test(ordNo) ||
    (order.order_type !== 'quotation' && QASHIER_RECEIPT_RE.test(tracking))
  )
}

/** Identify any POS counter sale (native ERP INV-* invoices or Qashier POS receipts). */
export function isPosCounterSale(order: OrderRefLike): boolean {
  const ordNo = (order.order_number || '').toUpperCase()
  return (
    ordNo.startsWith('INV-') ||
    Boolean(order.branch?.includes('POS')) ||
    isQashierPosImport(order)
  )
}

/** Safeguard Print Shop & Dispatch queues against re-surfacing archived pre-December Qashier imports. */
export function isHistoricalPreDecImport(order: OrderRefLike): boolean {
  const ordNo = (order.order_number || '').toUpperCase()
  if (HISTORICAL_PRE_DEC_PREFIX_RE.test(ordNo)) return true
  if (isQashierPosImport(order) && order.created_at) {
    const createdMs = Date.parse(order.created_at)
    if (!Number.isNaN(createdMs) && createdMs < Date.parse('2026-12-01T00:00:00+08:00')) {
      return true
    }
  }
  return false
}

export interface OrderDisplayReference {
  primaryRef: string
  secondaryRef: string | null
  badgeLabel: string | null
  isImportedPos: boolean
}

/** Resolve the cleanest human-facing document reference (prioritizing Qashier POS Receipt # over internal import batch IDs). */
export function getOrderDisplayReference(order: OrderRefLike): OrderDisplayReference {
  const ordNo = (order.order_number || '').trim()
  const tracking = (order.tracking_number || '').trim()
  const isImported = isQashierPosImport(order)

  if (isImported && tracking) {
    const cleanPosRef = tracking.toUpperCase().startsWith('POS-') ? tracking : `POS-${tracking}`
    return {
      primaryRef: cleanPosRef,
      secondaryRef: ordNo && ordNo !== cleanPosRef ? `Ref: ${ordNo}` : null,
      badgeLabel: 'Qashier POS',
      isImportedPos: true,
    }
  }

  if (ordNo.toUpperCase().startsWith('INV-')) {
    return { primaryRef: ordNo, secondaryRef: tracking ? `Receipt: ${tracking}` : null, badgeLabel: 'POS Invoice', isImportedPos: false }
  }

  if (ordNo.toUpperCase().startsWith('QT-') || order.order_type === 'quotation') {
    return { primaryRef: ordNo, secondaryRef: null, badgeLabel: 'Quotation', isImportedPos: false }
  }

  return {
    primaryRef: ordNo,
    secondaryRef: tracking ? `Ref: ${tracking}` : null,
    badgeLabel: null,
    isImportedPos: false,
  }
}

/** Case-insensitive search across order_number, Qashier receipt tracking_number, formatted POS ref, customer, and branch. */
export function matchesOrderSearch(order: OrderRefLike, rawQuery: string): boolean {
  const q = rawQuery.toLowerCase().trim()
  if (!q) return true
  const { primaryRef } = getOrderDisplayReference(order)
  const fields = [
    order.order_number,
    order.tracking_number,
    primaryRef,
    order.customers?.name,
    order.recipient_name,
    order.branch,
  ]
  return fields.some((f) => (f || '').toLowerCase().includes(q))
}
