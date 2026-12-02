'use client'

import { useState, useEffect } from 'react'
import { X, Wallet, CheckCircle2, Loader2, CreditCard, Banknote, Smartphone, Landmark } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { toast } from 'sonner'
import { soundEffects } from '@/lib/sound-effects'
import type { SalesOrder } from '@/types/sales'

interface Props {
  isOpen: boolean
  order: SalesOrder | null
  onClose: () => void
  onSuccess: () => void
}

const PHP = (n: number) =>
  new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency: 'PHP',
    minimumFractionDigits: 2,
  }).format(n)

export default function CollectBalanceModal({ isOpen, order, onClose, onSuccess }: Props) {
  const remaining = order
    ? order.balance_due !== undefined && order.balance_due !== null
      ? Number(order.balance_due)
      : Math.max(0, Number(order.total_amount) - Number(order.amount_paid || 0))
    : 0

  const [amount, setAmount] = useState('')
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'ewallet' | 'bank_transfer' | 'check'>('cash')
  const [notes, setNotes] = useState('')
  const [staffName, setStaffName] = useState('Cashier')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (isOpen && order) {
      setAmount(remaining > 0 ? remaining.toFixed(2) : '')
      setPaymentMethod('cash')
      setNotes(`Balance Settlement for ${order.order_number}`)
    }
  }, [isOpen, order, remaining])

  if (!isOpen || !order) return null

  const numericAmount = parseFloat(amount) || 0
  const branchId = (order.branch || '').toLowerCase().includes('manila') ? 'manila_branch' : 'dagupan_main'

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (numericAmount <= 0) {
      toast.error('Please enter a valid payment amount greater than zero.')
      return
    }

    setSubmitting(true)
    try {
      const supabase = createClient()
      const { data, error } = await supabase.rpc('record_ar_settlement', {
        p_sales_order_id: order.id,
        p_amount: numericAmount,
        p_payment_method: paymentMethod,
        p_branch_id: branchId,
        p_cash_account_id: null,
        p_notes: notes.trim() || `AR Settlement for ${order.order_number}`,
        p_staff_name: staffName.trim() || 'Cashier',
      })

      if (error) throw error
      const res = data as { success?: boolean; error?: string; payment_status?: string; balance_due?: number }
      if (!res?.success) {
        throw new Error(res?.error || 'Failed to record balance payment.')
      }

      soundEffects.success()
      toast.success(
        res.payment_status === 'Paid'
          ? `Order ${order.order_number} fully paid & settled!`
          : `Collected ${PHP(numericAmount)} for ${order.order_number}. Remaining: ${PHP(Number(res.balance_due || 0))}`
      )
      onSuccess()
      onClose()
    } catch (err: unknown) {
      soundEffects.error()
      toast.error(err instanceof Error ? err.message : 'Settlement failed')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-xs">
              <Wallet className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2 className="text-sm font-extrabold text-slate-900">Collect Balance / Downpayment</h2>
              <p className="text-[11px] font-mono text-slate-500">{order.order_number}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {/* Balance Card */}
          <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 space-y-1.5">
            <div className="flex items-center justify-between text-xs text-slate-600">
              <span>Customer</span>
              <span className="font-bold text-slate-900">
                {order.customers?.name || order.recipient_name || 'Walk-in Customer'}
              </span>
            </div>
            <div className="flex items-center justify-between text-xs text-slate-600">
              <span>Order Total / Already Paid</span>
              <span className="font-semibold text-slate-800">
                {PHP(Number(order.total_amount))} / {PHP(Number(order.amount_paid || 0))}
              </span>
            </div>
            <div className="flex items-center justify-between border-t border-amber-200/80 pt-1.5">
              <span className="text-xs font-extrabold uppercase text-amber-900">Balance Due</span>
              <span className="text-lg font-black text-rose-700">{PHP(remaining)}</span>
            </div>
          </div>

          {/* Payment Amount */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-bold text-slate-700">Payment Amount (₱)</label>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setAmount((remaining * 0.5).toFixed(2))}
                  className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700 hover:bg-slate-200"
                >
                  50%
                </button>
                <button
                  type="button"
                  onClick={() => setAmount(remaining.toFixed(2))}
                  className="rounded-md bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800 hover:bg-emerald-200"
                >
                  Full Balance
                </button>
              </div>
            </div>
            <input
              type="number"
              step="0.01"
              min="1"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-lg font-black text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-100"
              required
            />
          </div>

          {/* Payment Channel */}
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">Payment Method & Deposit Destination</label>
            <div className="grid grid-cols-2 gap-2">
              {[
                { id: 'cash', label: 'Cash (POS Drawer)', icon: Banknote },
                { id: 'ewallet', label: 'GCash / E-Wallet', icon: Smartphone },
                { id: 'bank_transfer', label: 'Bank Transfer (BDO)', icon: Landmark },
                { id: 'check', label: 'Check / PDC', icon: CreditCard },
              ].map((m) => {
                const Icon = m.icon
                const active = paymentMethod === m.id
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setPaymentMethod(m.id as typeof paymentMethod)}
                    className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-bold transition ${
                      active
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-800 ring-2 ring-emerald-500/20'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{m.label}</span>
                  </button>
                )
              })}
            </div>
          </div>

          {/* Staff & Notes */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Received By</label>
              <input
                type="text"
                value={staffName}
                onChange={(e) => setStaffName(e.target.value)}
                placeholder="Cashier name"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-800"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Notes / Ref</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Receipt / reference"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-800"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || numericAmount <= 0}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
              <span>Confirm Collection</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
