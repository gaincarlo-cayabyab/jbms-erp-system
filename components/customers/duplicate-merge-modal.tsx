'use client'

import { useState, useEffect, useCallback } from 'react'
import { toast } from 'sonner'
import { X, Users, Loader2, GitMerge, CheckCircle2, Phone, Crown } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { fetchPagedQuery } from '@/lib/supabase/paged-query'
import { computeCustomerLoyaltyTier, normalizePhoneNumber, round2 } from '@/lib/cashflow/pos-reconciler'
import { cn } from '@/lib/utils'

interface Props {
  isOpen: boolean
  onClose: () => void
  onSuccess: () => void
}

interface MiniCustomer {
  id: string
  name: string
  contact_number: string | null
  branch_id: string | null
  total_orders: number | null
  total_spent: number | null
  loyalty_points: number | null
  loyalty_tier: string | null
}

interface DupGroup {
  phoneKey: string
  members: MiniCustomer[]
  totalOrders: number
  totalSpent: number
}

const PHP = (n: number) =>
  new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', minimumFractionDigits: 2 }).format(n)

function canonicalPhPhone(raw: string | null | undefined): string {
  const digits = normalizePhoneNumber(raw)
  if (digits.length === 10 && digits.startsWith('9')) return `0${digits}`
  return digits
}

export default function DuplicateMergeModal({ isOpen, onClose, onSuccess }: Props) {
  const [loading, setLoading] = useState(false)
  const [groups, setGroups] = useState<DupGroup[]>([])
  const [primaryByPhone, setPrimaryByPhone] = useState<Record<string, string>>({})
  const [mergingKey, setMergingKey] = useState<string | null>(null)

  const loadDuplicates = useCallback(async () => {
    setLoading(true)
    try {
      const supabase = createClient()
      const all = await fetchPagedQuery<MiniCustomer>((from, to) =>
        supabase
          .from('customers')
          .select('id, name, contact_number, branch_id, total_orders, total_spent, loyalty_points, loyalty_tier', {
            count: 'exact',
          })
          .order('id', { ascending: true })
          .range(from, to),
        12000
      )

      const byPhone = new Map<string, MiniCustomer[]>()
      for (const c of all) {
        const key = canonicalPhPhone(c.contact_number)
        if (key.length < 10) continue
        const arr = byPhone.get(key) || []
        arr.push(c)
        byPhone.set(key, arr)
      }

      const dupGroups: DupGroup[] = []
      const defaultPrimaries: Record<string, string> = {}
      for (const [phoneKey, members] of byPhone.entries()) {
        if (members.length < 2) continue
        const sorted = [...members].sort((a, b) => {
          const ordDiff = Number(b.total_orders || 0) - Number(a.total_orders || 0)
          if (ordDiff !== 0) return ordDiff
          return a.name.length - b.name.length
        })
        dupGroups.push({
          phoneKey,
          members: sorted,
          totalOrders: sorted.reduce((s, m) => s + Number(m.total_orders || 0), 0),
          totalSpent: round2(sorted.reduce((s, m) => s + Number(m.total_spent || 0), 0)),
        })
        defaultPrimaries[phoneKey] = sorted[0].id
      }
      dupGroups.sort((a, b) => b.members.length - a.members.length)
      setGroups(dupGroups)
      setPrimaryByPhone(defaultPrimaries)
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Could not scan duplicate customers')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!isOpen) return
    let active = true
    const timer = window.setTimeout(() => {
      if (active) void loadDuplicates()
    }, 0)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [isOpen, loadDuplicates])

  if (!isOpen) return null

  const handleMergeGroup = async (group: DupGroup) => {
    const primaryId = primaryByPhone[group.phoneKey] || group.members[0].id
    const primary = group.members.find((m) => m.id === primaryId)
    const dupes = group.members.filter((m) => m.id !== primaryId)
    if (!primary || dupes.length === 0) return

    setMergingKey(group.phoneKey)
    try {
      const supabase = createClient()
      const dupeIds = dupes.map((d) => d.id)

      // 1. Reassign sales_orders from duplicates -> primary, keeping old team/job name in notes
      for (const d of dupes) {
        const { data: orders } = await supabase
          .from('sales_orders')
          .select('id, customer_notes')
          .eq('customer_id', d.id)
        for (const o of orders || []) {
          const note = String(o.customer_notes || '')
          const nextNote = note.includes(d.name) ? note : `${note}${note ? ' | ' : ''}[Merged buyer: ${d.name}]`
          await supabase
            .from('sales_orders')
            .update({ customer_id: primary.id, customer_notes: nextNote })
            .eq('id', o.id)
        }
      }

      // 2. Sum loyalty points & recompute exact spend/orders from sales_orders
      const mergedPoints = round2(group.members.reduce((s, m) => s + Number(m.loyalty_points || 0), 0))
      const { data: primaryOrders } = await supabase
        .from('sales_orders')
        .select('total_amount, created_at')
        .eq('customer_id', primary.id)

      const count = (primaryOrders || []).length
      const spent = round2((primaryOrders || []).reduce((s, o) => s + Number(o.total_amount || 0), 0))
      const latestAt = (primaryOrders || []).reduce(
        (max, o) => (!max || Date.parse(o.created_at) > Date.parse(max) ? o.created_at : max),
        ''
      )

      const { error: updErr } = await supabase
        .from('customers')
        .update({
          loyalty_points: mergedPoints,
          total_orders: count,
          total_spent: spent,
          ...(latestAt ? { last_order_date: latestAt } : {}),
          loyalty_tier: computeCustomerLoyaltyTier(spent, count, primary.loyalty_tier),
        })
        .eq('id', primary.id)
      if (updErr) throw new Error(updErr.message)

      // 3. Delete duplicate customer rows
      const { error: delErr } = await supabase.from('customers').delete().in('id', dupeIds)
      if (delErr) throw new Error(delErr.message)

      toast.success(`Merged ${dupes.length} duplicate profile(s) into "${primary.name}"!`)
      await loadDuplicates()
      onSuccess()
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to merge duplicate group')
    } finally {
      setMergingKey(null)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs">
      <div className="w-full max-w-3xl max-h-[88vh] flex flex-col rounded-3xl bg-white border border-slate-200 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50 shrink-0">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-100 text-indigo-700">
              <GitMerge className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-black text-slate-900">Deduplicate &amp; Merge Customers</h3>
              <p className="text-xs text-slate-500">
                Consolidate profiles sharing the same phone # — old team/job names are preserved in order notes
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200/70">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-3">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-14 gap-2 text-xs text-slate-500">
              <Loader2 className="h-6 w-6 animate-spin text-indigo-600" />
              <span>Scanning customers for duplicate phone numbers…</span>
            </div>
          ) : groups.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-14 gap-2 text-center">
              <CheckCircle2 className="h-9 w-9 text-emerald-500" />
              <p className="text-sm font-black text-slate-900">No duplicate phone numbers found!</p>
              <p className="text-xs text-slate-500">Every customer phone number (10+ digits) is unique.</p>
            </div>
          ) : (
            groups.map((g) => (
              <div key={g.phoneKey} className="rounded-2xl border border-slate-200 bg-slate-50/60 p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-black text-slate-900">
                    <Phone className="h-3.5 w-3.5 text-indigo-600" />
                    <span>{g.phoneKey}</span>
                    <span className="rounded-full bg-amber-100 text-amber-800 px-2 py-0.5 text-[10px] font-bold">
                      {g.members.length} profiles
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={mergingKey !== null}
                    onClick={() => void handleMergeGroup(g)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-indigo-700 disabled:bg-slate-300 transition shadow-2xs"
                  >
                    {mergingKey === g.phoneKey ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <GitMerge className="h-3.5 w-3.5" />}
                    <span>Merge into selected primary</span>
                  </button>
                </div>

                <div className="space-y-1.5">
                  {g.members.map((m) => {
                    const isPrimary = (primaryByPhone[g.phoneKey] || g.members[0].id) === m.id
                    return (
                      <label
                        key={m.id}
                        className={cn(
                          'flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs cursor-pointer transition',
                          isPrimary ? 'bg-white border-indigo-400 shadow-2xs' : 'bg-white/70 border-slate-200 hover:bg-white'
                        )}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <input
                            type="radio"
                            name={`primary-${g.phoneKey}`}
                            checked={isPrimary}
                            onChange={() => setPrimaryByPhone((prev) => ({ ...prev, [g.phoneKey]: m.id }))}
                            className="text-indigo-600 focus:ring-indigo-500"
                          />
                          <div className="min-w-0">
                            <p className="font-bold text-slate-900 truncate flex items-center gap-1">
                              <span>{m.name}</span>
                              {isPrimary && <Crown className="h-3 w-3 text-amber-500 shrink-0" />}
                            </p>
                            <p className="text-[10px] text-slate-500">
                              {m.branch_id === 'manila_branch' ? 'Manila' : 'Dagupan'} • {m.loyalty_tier || 'New Customer'}
                            </p>
                          </div>
                        </div>
                        <div className="text-right shrink-0 tabular-nums">
                          <p className="font-bold text-slate-800">{PHP(Number(m.total_spent || 0))}</p>
                          <p className="text-[10px] text-slate-500">{Number(m.total_orders || 0)} orders • {Number(m.loyalty_points || 0)} pts</p>
                        </div>
                      </label>
                    )
                  })}
                </div>
              </div>
            ))
          )}
        </div>

        <div className="flex items-center justify-between px-6 py-3.5 border-t border-slate-200 bg-slate-50 shrink-0 text-xs text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <Users className="h-3.5 w-3.5 text-indigo-600" />
            <span>{groups.length} duplicate phone group(s) found</span>
          </span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 bg-white px-4 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  )
}
