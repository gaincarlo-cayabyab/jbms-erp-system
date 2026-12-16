'use client'

import Link from 'next/link'
import { X, Printer, Building, User, Calendar, FileText, CheckCircle2, Clock, Edit2, Trash2, Ban, Wallet, ArrowRightLeft, Wrench, Layers, ExternalLink } from 'lucide-react'
import { SalesOrder } from '@/types/sales'
import { VehicleBadge } from '@/components/ui/shipping-vehicle-picker'
import DeliveryTransitTracker, { type TransitDispatchUpdate } from '@/components/ui/delivery-transit-tracker'
import { orderToDeliveryTransitData } from '@/lib/production-stage-utils'
import { getOrderDisplayReference } from '@/lib/sales/order-reference'

export interface LinkedJobSummary {
  id: string
  job_number: string
  stage_status: string
}

interface OrderDetailModalProps {
  order: SalesOrder | null
  linkedJob?: LinkedJobSummary | null
  onClose: () => void
  onEdit?: (order: SalesOrder) => void
  onDelete?: (order: SalesOrder) => void
  onCancel?: (order: SalesOrder) => void
  onCollectBalance?: (order: SalesOrder) => void
  onConvertToOrder?: (order: SalesOrder) => void
  onSendToProduction?: (order: SalesOrder) => void
  onStartTransit?: (order: SalesOrder, update: TransitDispatchUpdate) => Promise<void> | void
  onMarkDelivered?: (order: SalesOrder) => Promise<void> | void
  isUpdatingTransit?: boolean
}

export default function OrderDetailModal({
  order,
  linkedJob,
  onClose,
  onEdit,
  onDelete,
  onCancel,
  onCollectBalance,
  onConvertToOrder,
  onSendToProduction,
  onStartTransit,
  onMarkDelivered,
  isUpdatingTransit = false,
}: OrderDetailModalProps) {
  if (!order) return null

  const formatCurrency = (val: number | string) => {
    return new Intl.NumberFormat('en-PH', {
      style: 'currency',
      currency: 'PHP',
      minimumFractionDigits: 2,
    }).format(Number(val) || 0)
  }

  const formatDate = (dateStr: string) => {
    return new Date(dateStr).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-in fade-in duration-200 overflow-y-auto">
      <div
        className="relative my-8 w-full max-w-2xl rounded-2xl bg-white shadow-2xl border border-zinc-200 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-zinc-100 px-6 py-4 bg-zinc-50/50">
          {(() => {
            const ref = getOrderDisplayReference(order)
            return (
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-lg font-bold text-zinc-900 font-mono">
                    {ref.primaryRef}
                  </h2>
                  {ref.badgeLabel && (
                    <span className="rounded-full bg-rose-50 border border-rose-200 px-2 py-0.5 text-[10px] font-bold text-rose-700 uppercase">
                      {ref.badgeLabel}
                    </span>
                  )}
                  <span className="rounded-full bg-blue-100 px-2.5 py-0.5 text-xs font-semibold text-blue-800">
                    {order.order_status}
                  </span>
                </div>
                <p className="text-xs text-zinc-500 mt-0.5">
                  Created on {formatDate(order.created_at)}
                  {ref.secondaryRef ? ` · ${ref.secondaryRef}` : ''}
                </p>
              </div>
            )
          })()}
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => window.print()}
              className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 transition"
              title="Print document"
            >
              <Printer className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-600 transition"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="p-6 space-y-5 max-h-[75vh] overflow-y-auto">
          {/* Metadata Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="rounded-xl border border-zinc-100 bg-zinc-50 p-3.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                Customer Information
              </span>
              {order.customers?.name || order.recipient_name ? (
                <Link
                  href={`/customers?search=${encodeURIComponent(order.customers?.name || order.recipient_name || '')}`}
                  className="mt-1 inline-flex items-center gap-1 font-semibold text-indigo-700 hover:underline"
                >
                  <span>{order.customers?.name || order.recipient_name}</span>
                  <ExternalLink className="h-3 w-3 shrink-0" />
                </Link>
              ) : (
                <p className="mt-1 font-semibold text-zinc-900">Walk-in Customer</p>
              )}
              {(order.customers?.contact_number || order.recipient_phone) && (
                <p className="text-xs text-zinc-500 mt-0.5">
                  📞 {order.customers?.contact_number || order.recipient_phone}
                </p>
              )}
              {order.customers?.email && (
                <p className="text-xs text-zinc-500">✉️ {order.customers.email}</p>
              )}
            </div>

            <div className="rounded-xl border border-zinc-100 bg-zinc-50 p-3.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                Payment & Fulfillment
              </span>
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                <span
                  className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                    order.payment_status === 'Paid'
                      ? 'bg-emerald-100 text-emerald-800'
                      : order.payment_status === 'Partial'
                      ? 'bg-amber-100 text-amber-800'
                      : 'bg-zinc-100 text-zinc-800'
                  }`}
                >
                  {order.payment_status}
                </span>
                {order.fulfillment_type && (
                  <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                    {order.fulfillment_type === 'walk_in' ? '🛍️ Cash & Carry' :
                     order.fulfillment_type === 'pickup' ? '📦 Store Pickup' :
                     '🚚 Delivery'}
                  </span>
                )}
                {order.dispatch_vehicle && (
                  <VehicleBadge vehicleId={order.dispatch_vehicle} compact />
                )}
              </div>
              <div className="flex items-center justify-between gap-2 mt-1.5 flex-wrap">
                <p className="text-xs text-zinc-500">Branch: {order.branch || 'Main Branch'}</p>
                {linkedJob ? (
                  <Link
                    href={`/production?search=${encodeURIComponent(linkedJob.job_number)}`}
                    className="inline-flex items-center gap-1 rounded-full bg-violet-100 border border-violet-200 px-2 py-0.5 text-[10px] font-bold text-violet-800 hover:bg-violet-200 transition"
                  >
                    <Layers className="h-3 w-3" />
                    <span>{linkedJob.job_number} · {linkedJob.stage_status.replace(/_/g, ' ')}</span>
                  </Link>
                ) : (order.payment_status === 'Paid' || order.payment_status === 'Partial') ? (
                  <Link
                    href="/financials?tab=income"
                    className="text-[11px] font-bold text-emerald-700 hover:underline"
                  >
                    View Income Ledger →
                  </Link>
                ) : null}
              </div>
            </div>
          </div>

          {/* Fulfillment details: Pickup or Delivery */}
          {order.fulfillment_type === 'pickup' && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3.5 text-xs space-y-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-amber-800">
                Store Pickup Details
              </span>
              <div className="grid grid-cols-2 gap-2 pt-1 text-slate-700">
                <div>
                  <span className="text-slate-500">Agreed Pickup: </span>
                  <span className="font-semibold text-slate-900">
                    {order.pickup_date ? formatDate(order.pickup_date) : 'Pending scheduling'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500">Payment Terms: </span>
                  <span className="font-semibold text-slate-900">{order.payment_terms || 'Full payment'}</span>
                </div>
                {order.balance_due !== undefined && Number(order.balance_due) > 0 && (
                  <div className="col-span-2 flex justify-between pt-1 border-t border-amber-200 font-medium">
                    <span className="text-amber-800">Deposit Paid: {formatCurrency(order.amount_paid || 0)}</span>
                    <span className="text-rose-700 font-bold">Balance Due: {formatCurrency(order.balance_due)}</span>
                  </div>
                )}
              </div>
            </div>
          )}

          {(order.fulfillment_type === 'delivery' ||
            order.fulfillment_status === 'out_for_delivery' ||
            order.fulfillment_status === 'pending_dispatch' ||
            Boolean(order.dispatch_vehicle)) && (
            <div className="space-y-2">
              <DeliveryTransitTracker
                data={orderToDeliveryTransitData(order, linkedJob)}
                variant="card"
                isUpdating={isUpdatingTransit}
                onStartTransit={
                  onStartTransit ? (upd) => onStartTransit(order, upd) : undefined
                }
                onMarkDelivered={
                  onMarkDelivered ? () => onMarkDelivered(order) : undefined
                }
              />
              {order.shipping_fee !== undefined && Number(order.shipping_fee) > 0 && (
                <div className="flex items-center justify-between rounded-xl border border-blue-200 bg-blue-50/70 px-3.5 py-2 text-xs">
                  <span className="font-semibold text-blue-900">Recorded Shipping / Courier Fee</span>
                  <span className="font-bold text-blue-800">{formatCurrency(order.shipping_fee)}</span>
                </div>
              )}
            </div>
          )}

          {/* Line items if available */}
          {order.items && order.items.length > 0 && (
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500 mb-2">
                Itemized Breakdown
              </h3>
              <div className="rounded-xl border border-zinc-200 overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead className="bg-zinc-50 border-b border-zinc-200 text-zinc-500 font-medium">
                    <tr>
                      <th className="px-4 py-2.5">Item</th>
                      <th className="px-3 py-2.5 text-center">Qty</th>
                      <th className="px-3 py-2.5 text-right">Unit Price</th>
                      <th className="px-4 py-2.5 text-right">Subtotal</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 text-zinc-700">
                    {order.items.map((it) => (
                      <tr key={it.id}>
                        <td className="px-4 py-2 font-medium text-zinc-900">{it.item_name}</td>
                        <td className="px-3 py-2 text-center">{it.quantity}</td>
                        <td className="px-3 py-2 text-right">{formatCurrency(it.unit_price)}</td>
                        <td className="px-4 py-2 text-right font-semibold">
                          {formatCurrency(it.subtotal)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Total Bar */}
          <div className="flex items-center justify-between rounded-xl bg-blue-50 p-4 border border-blue-100">
            <div>
              <span className="text-xs font-semibold text-blue-900 uppercase tracking-wider">
                Total Payable Amount
              </span>
              <p className="text-[11px] text-blue-700">Inclusive of all applicable items & fees</p>
            </div>
            <div className="text-2xl font-bold text-blue-700">
              {formatCurrency(order.total_amount)}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="border-t border-zinc-100 px-6 py-3.5 bg-zinc-50/50 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {onConvertToOrder && (order.order_type === 'quotation' || order.order_status === 'Draft') && (
              <button
                type="button"
                onClick={() => {
                  onClose()
                  onConvertToOrder(order)
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-700 transition"
              >
                <ArrowRightLeft className="h-3.5 w-3.5" />
                <span>Convert to Order</span>
              </button>
            )}
            {onCollectBalance && order.payment_status !== 'Paid' && order.order_type !== 'quotation' && (
              <button
                type="button"
                onClick={() => {
                  onClose()
                  onCollectBalance(order)
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 transition"
              >
                <Wallet className="h-3.5 w-3.5" />
                <span>Collect Balance</span>
              </button>
            )}
            {onSendToProduction && !linkedJob && order.order_type !== 'quotation' && order.order_status !== 'Cancelled' && (
              <button
                type="button"
                onClick={() => {
                  onClose()
                  onSendToProduction(order)
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-violet-200 bg-violet-50 px-3 py-1.5 text-xs font-bold text-violet-700 hover:bg-violet-100 transition"
              >
                <Wrench className="h-3.5 w-3.5" />
                <span>Send to Print Job</span>
              </button>
            )}
            {onEdit && (
              <button
                type="button"
                onClick={() => {
                  onClose()
                  onEdit(order)
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 transition"
              >
                <Edit2 className="h-3.5 w-3.5" />
                <span>Edit Order</span>
              </button>
            )}
            {onCancel && order.order_status !== 'Cancelled' && (
              <button
                type="button"
                onClick={() => {
                  onClose()
                  onCancel(order)
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-700 hover:bg-amber-100 transition"
              >
                <Ban className="h-3.5 w-3.5" />
                <span>Cancel / Void</span>
              </button>
            )}
            {onDelete && (
              <button
                type="button"
                onClick={() => {
                  onClose()
                  onDelete(order)
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 transition"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Delete</span>
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 bg-slate-100 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-200 transition"
          >
            Close Details
          </button>
        </div>
      </div>
    </div>
  )
}

