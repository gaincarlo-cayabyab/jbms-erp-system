'use client'

import { useState, useEffect, useCallback } from 'react'
import { toast } from 'sonner'
import { X, Calculator, Loader2, CheckCircle2, Link2, Sparkles, Search, TrendingUp } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { fetchPagedQuery } from '@/lib/supabase/paged-query'
import type { ProductItem } from '@/types/inventory'
import { cn } from '@/lib/utils'

interface Props {
  isOpen: boolean
  products: ProductItem[]
  onClose: () => void
  onSuccess: () => void
}

interface ItemGroup {
  key: string
  itemName: string
  lineCount: number
  totalQty: number
  totalRevenue: number
  avgUnitPrice: number
  linkedCount: number
  sampleOrderIds: string[]
  itemIds: string[]
}

const PHP = (n: number) =>
  new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', minimumFractionDigits: 2 }).format(n)

export default function CostingMapperModal({ isOpen, products, onClose, onSuccess }: Props) {
  const [loading, setLoading] = useState(false)
  const [groups, setGroups] = useState<ItemGroup[]>([])
  const [search, setSearch] = useState('')
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const [chosenProductId, setChosenProductId] = useState('')
  const [productQuery, setProductQuery] = useState('')
  const [unitPriceInput, setUnitPriceInput] = useState('')
  const [costPriceInput, setCostPriceInput] = useState('')
  const [saving, setSaving] = useState(false)

  const loadTopItems = useCallback(async () => {
    setLoading(true)
    try {
      const supabase = createClient()
      const rows = await fetchPagedQuery<{
        id: string
        sales_order_id: string
        product_id: string | null
        item_name: string | null
        quantity: number | null
        subtotal: number | null
      }>((from, to) =>
        supabase
          .from('sales_order_items')
          .select('id, sales_order_id, product_id, item_name, quantity, subtotal', { count: 'exact' })
          .order('id', { ascending: true })
          .range(from, to),
        10000
      )

      const map = new Map<string, ItemGroup>()
      for (const r of rows) {
        const cleanName = String(r.item_name || '').trim()
        if (!cleanName) continue
        const key = cleanName.toUpperCase()
        const cur = map.get(key) || {
          key,
          itemName: cleanName,
          lineCount: 0,
          totalQty: 0,
          totalRevenue: 0,
          avgUnitPrice: 0,
          linkedCount: 0,
          sampleOrderIds: [],
          itemIds: [],
        }
        cur.lineCount += 1
        cur.totalQty += Number(r.quantity || 0)
        cur.totalRevenue += Number(r.subtotal || 0)
        if (r.product_id) cur.linkedCount += 1
        cur.itemIds.push(r.id)
        if (!cur.sampleOrderIds.includes(r.sales_order_id)) cur.sampleOrderIds.push(r.sales_order_id)
        map.set(key, cur)
      }

      const sorted = Array.from(map.values())
        .map((g) => ({
          ...g,
          avgUnitPrice: g.totalQty > 0 ? g.totalRevenue / g.totalQty : 0,
        }))
        .sort((a, b) => b.totalRevenue - a.totalRevenue)
        .slice(0, 60)

      setGroups(sorted)
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to analyze sold items')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!isOpen) return
    let active = true
    const timer = window.setTimeout(() => {
      if (active) void loadTopItems()
    }, 0)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [isOpen, loadTopItems])

  if (!isOpen) return null

  const filteredGroups = groups.filter((g) =>
    !search.trim() ? true : g.itemName.toLowerCase().includes(search.trim().toLowerCase())
  )
  const selectedGroup = groups.find((g) => g.key === selectedKey) || null

  const matchingProducts = products
    .filter((p) => {
      const q = productQuery.trim().toLowerCase()
      if (!q) return true
      return p.item_name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q)
    })
    .slice(0, 25)

  const handleSelectGroup = (g: ItemGroup) => {
    setSelectedKey(g.key)
    setUnitPriceInput(g.avgUnitPrice > 0 ? g.avgUnitPrice.toFixed(2) : '')
    const guessProd = products.find(
      (p) =>
        p.item_name.toUpperCase() === g.key ||
        p.sku.toUpperCase() === g.key ||
        g.key.includes(p.sku.toUpperCase())
    )
    if (guessProd) {
      setChosenProductId(guessProd.id)
      setProductQuery(guessProd.sku)
      setCostPriceInput(Number(guessProd.cost_price) > 0 ? Number(guessProd.cost_price).toFixed(2) : '')
    } else {
      setChosenProductId('')
      setProductQuery(g.itemName.slice(0, 18))
      setCostPriceInput('')
    }
  }

  const handleApplyMapping = async () => {
    if (!selectedGroup) return
    const costNum = Number(costPriceInput)
    const priceNum = Number(unitPriceInput)
    if (!Number.isFinite(costNum) || costNum <= 0) {
      toast.error('Enter a valid unit cost (> ₱0) to unlock Gross Profit tracking.')
      return
    }

    setSaving(true)
    try {
      const supabase = createClient()
      const chosenProd = products.find((p) => p.id === chosenProductId) || null

      // 1. Update catalog product unit_price & cost_price if linked
      if (chosenProd) {
        const { error: prodErr } = await supabase
          .from('products_and_inventory')
          .update({
            cost_price: costNum,
            ...(Number.isFinite(priceNum) && priceNum > 0 ? { unit_price: priceNum } : {}),
          })
          .eq('id', chosenProd.id)
        if (prodErr) throw new Error(prodErr.message)
      }

      // 2. Backfill product_id + sku on matching sales_order_items
      if (chosenProd) {
        for (let i = 0; i < selectedGroup.itemIds.length; i += 100) {
          const slice = selectedGroup.itemIds.slice(i, i + 100)
          const { error: itemErr } = await supabase
            .from('sales_order_items')
            .update({ product_id: chosenProd.id, sku: chosenProd.sku })
            .in('id', slice)
          if (itemErr) throw new Error(itemErr.message)
        }
      }

      // 3. Recompute estimated_cost on affected sales_orders from all their line items + product costs
      const costByProdId = new Map(products.map((p) => [p.id, Number(p.cost_price || 0)]))
      if (chosenProd) costByProdId.set(chosenProd.id, costNum)

      const affectedOrderIds = selectedGroup.sampleOrderIds
      for (let i = 0; i < affectedOrderIds.length; i += 50) {
        const slice = affectedOrderIds.slice(i, i + 50)
        const { data: orderItems } = await supabase
          .from('sales_order_items')
          .select('sales_order_id, product_id, item_name, quantity')
          .in('sales_order_id', slice)

        const costByOrder = new Map<string, number>()
        for (const it of orderItems || []) {
          let unitCost = 0
          if (it.product_id && costByProdId.has(it.product_id)) {
            unitCost = costByProdId.get(it.product_id) || 0
          } else if (String(it.item_name || '').trim().toUpperCase() === selectedGroup.key) {
            unitCost = costNum
          }
          if (unitCost > 0) {
            costByOrder.set(
              it.sales_order_id,
              (costByOrder.get(it.sales_order_id) || 0) + unitCost * Number(it.quantity || 0)
            )
          }
        }

        await Promise.all(
          Array.from(costByOrder.entries()).map(([oid, cogs]) =>
            supabase
              .from('sales_orders')
              .update({ estimated_cost: Math.round(cogs * 100) / 100 })
              .eq('id', oid)
          )
        )
      }

      toast.success(
        `Mapped "${selectedGroup.itemName}" @ ₱${costNum.toFixed(2)} cost — updated ${affectedOrderIds.length} historical order(s)!`
      )
      setSelectedKey(null)
      await loadTopItems()
      onSuccess()
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to apply costing update')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs">
      <div className="w-full max-w-5xl max-h-[90vh] flex flex-col rounded-3xl bg-white border border-slate-200 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50 shrink-0">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
              <Calculator className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-black text-slate-900">Product Costing &amp; Alias Mapper</h3>
              <p className="text-xs text-slate-500">
                Link top-selling POS items to catalog SKUs &amp; enter unit costs to unlock true Gross Profit across Reports
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200/70">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-hidden grid grid-cols-1 lg:grid-cols-5">
          {/* Left: Top Sold Items */}
          <div className="lg:col-span-3 border-r border-slate-200 flex flex-col overflow-hidden">
            <div className="p-3 border-b border-slate-100 flex items-center gap-2 bg-white shrink-0">
              <div className="relative flex-1">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter top sold POS items…"
                  className="w-full rounded-xl border border-slate-200 pl-8 pr-3 py-1.5 text-xs outline-none focus:border-indigo-400"
                />
              </div>
              <span className="text-[11px] font-bold text-slate-500 shrink-0">Top {filteredGroups.length} by Revenue</span>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
              {loading ? (
                <div className="flex flex-col items-center justify-center py-16 gap-2 text-xs text-slate-500">
                  <Loader2 className="h-6 w-6 animate-spin text-indigo-600" />
                  <span>Analyzing sales_order_items revenue rankings…</span>
                </div>
              ) : (
                filteredGroups.map((g) => {
                  const isLinkedAll = g.linkedCount >= g.lineCount && g.lineCount > 0
                  return (
                    <button
                      key={g.key}
                      type="button"
                      onClick={() => handleSelectGroup(g)}
                      className={cn(
                        'w-full px-4 py-2.5 text-left flex items-center justify-between gap-3 hover:bg-indigo-50/40 transition',
                        selectedKey === g.key && 'bg-indigo-50 border-l-4 border-indigo-600'
                      )}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-bold text-slate-900 truncate">{g.itemName}</span>
                          {isLinkedAll && (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-100 text-emerald-800 px-1.5 py-0.5 text-[9px] font-bold shrink-0">
                              <CheckCircle2 className="h-2.5 w-2.5" /> Linked
                            </span>
                          )}
                        </div>
                        <p className="text-[10px] text-slate-500 mt-0.5 tabular-nums">
                          {g.lineCount} lines • {g.totalQty.toLocaleString()} units • avg {PHP(g.avgUnitPrice)}/unit
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-xs font-black text-slate-900 tabular-nums">{PHP(g.totalRevenue)}</p>
                        <p className="text-[10px] text-slate-400">{g.sampleOrderIds.length} orders</p>
                      </div>
                    </button>
                  )
                })
              )}
            </div>
          </div>

          {/* Right: Mapping & Cost Editor */}
          <div className="lg:col-span-2 p-5 bg-slate-50/70 overflow-y-auto space-y-4">
            {!selectedGroup ? (
              <div className="h-full flex flex-col items-center justify-center text-center p-6 text-slate-500 space-y-2">
                <TrendingUp className="h-8 w-8 text-amber-500" />
                <p className="text-xs font-bold text-slate-800">Select a top-selling item on the left</p>
                <p className="text-[11px]">
                  Setting costs for just the top 10 items covers over ₱1.4M of historical revenue and unlocks real margin analytics.
                </p>
              </div>
            ) : (
              <>
                <div className="rounded-2xl bg-white border border-slate-200 p-3.5 space-y-1">
                  <p className="text-[10px] font-bold text-indigo-700 uppercase">Selected POS Item</p>
                  <p className="text-sm font-black text-slate-900">{selectedGroup.itemName}</p>
                  <p className="text-[11px] text-slate-500 tabular-nums">
                    {PHP(selectedGroup.totalRevenue)} revenue across {selectedGroup.sampleOrderIds.length} order(s)
                  </p>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[11px] font-bold text-slate-700 flex items-center gap-1">
                    <Link2 className="h-3.5 w-3.5 text-indigo-600" />
                    Link to Catalog SKU (optional)
                  </label>
                  <input
                    type="text"
                    value={productQuery}
                    onChange={(e) => setProductQuery(e.target.value)}
                    placeholder="Search SKU or product name…"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs outline-none focus:border-indigo-500"
                  />
                  <select
                    value={chosenProductId}
                    onChange={(e) => {
                      const id = e.target.value
                      setChosenProductId(id)
                      const p = products.find((x) => x.id === id)
                      if (p) {
                        if (Number(p.cost_price) > 0) setCostPriceInput(Number(p.cost_price).toFixed(2))
                        if (Number(p.unit_price) > 0) setUnitPriceInput(Number(p.unit_price).toFixed(2))
                      }
                    }}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium"
                  >
                    <option value="">— Cost-only backfill (no SKU link) —</option>
                    {matchingProducts.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.sku} — {p.item_name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] font-bold text-slate-700 block mb-1">Unit Cost (₱) *</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={costPriceInput}
                      onChange={(e) => setCostPriceInput(e.target.value)}
                      placeholder="e.g. 145.00"
                      className="w-full rounded-xl border border-amber-300 bg-white px-3 py-2 text-xs font-bold tabular-nums outline-none focus:ring-2 focus:ring-amber-200"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-slate-700 block mb-1">Default Price (₱)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={unitPriceInput}
                      onChange={(e) => setUnitPriceInput(e.target.value)}
                      placeholder="e.g. 220.00"
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold tabular-nums outline-none focus:ring-2 focus:ring-indigo-200"
                    />
                  </div>
                </div>

                {Number(costPriceInput) > 0 && Number(unitPriceInput) > 0 && (
                  <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-[11px] text-emerald-900 flex items-center gap-2">
                    <Sparkles className="h-4 w-4 text-emerald-600 shrink-0" />
                    <span className="tabular-nums">
                      Est. Margin:{' '}
                      <strong>
                        {(((Number(unitPriceInput) - Number(costPriceInput)) / Number(unitPriceInput)) * 100).toFixed(1)}%
                      </strong>{' '}
                      ({PHP(Number(unitPriceInput) - Number(costPriceInput))}/unit)
                    </span>
                  </div>
                )}

                <button
                  type="button"
                  disabled={saving || !costPriceInput}
                  onClick={() => void handleApplyMapping()}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-amber-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-amber-700 disabled:bg-slate-300 transition shadow-sm"
                >
                  {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                  <span>{saving ? 'Backfilling orders…' : 'Apply Cost & Backfill Orders'}</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
