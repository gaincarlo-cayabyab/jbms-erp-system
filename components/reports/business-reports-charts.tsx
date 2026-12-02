'use client'

import { useState } from 'react'
import {
  ResponsiveContainer,
  ComposedChart,
  BarChart,
  Bar,
  Line,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts'
import {
  TrendingUp,
  ArrowLeftRight,
  PieChart as PieIcon,
  CreditCard,
  ShoppingBag,
  CalendarRange,
} from 'lucide-react'
import type { BusinessReportResult } from '@/lib/reports/business-reports'
import { cn } from '@/lib/utils'

const PHP = (n: number) =>
  new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency: 'PHP',
    maximumFractionDigits: 0,
  }).format(n)

const PHP_DEC = (n: number) =>
  new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency: 'PHP',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(n)

function shortPeso(v: number): string {
  const abs = Math.abs(v)
  const sign = v < 0 ? '-' : ''
  if (abs >= 1_000_000) return `${sign}₱${(abs / 1_000_000).toFixed(1)}M`
  if (abs >= 1_000) return `${sign}₱${(abs / 1_000).toFixed(0)}k`
  return `${sign}₱${abs}`
}

interface TooltipProps {
  active?: boolean
  payload?: Array<{
    name?: string
    value?: number
    color?: string
    dataKey?: string
  }>
  label?: string
  isCount?: boolean
}

function ReportTooltip({ active, payload, label, isCount }: TooltipProps) {
  if (!active || !payload || payload.length === 0) return null
  return (
    <div className="rounded-xl border border-slate-200 bg-white/95 backdrop-blur-md p-3 shadow-xl text-xs">
      {label && <p className="font-bold text-slate-900 mb-1.5 border-b border-slate-100 pb-1">{label}</p>}
      <div className="space-y-1">
        {payload.map((entry, idx) => (
          <div key={idx} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-slate-600 font-medium">
              <span
                className="h-2.5 w-2.5 rounded-full shrink-0"
                style={{ backgroundColor: entry.color || '#4F46E5' }}
              />
              <span>{entry.name}</span>
            </span>
            <span className="font-bold text-slate-900 tabular-nums">
              {isCount && String(entry.dataKey).toLowerCase().includes('order')
                ? Number(entry.value || 0).toLocaleString()
                : PHP_DEC(Number(entry.value) || 0)}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

export default function BusinessReportsCharts({ report }: { report: BusinessReportResult }) {
  const [trendMetric, setTrendMetric] = useState<'cashflow' | 'profit' | 'orders'>('cashflow')
  const { primary, compare, overlaySeries, categoryComparison } = report

  const sideBySideBars = [
    { metric: 'Money In', primary: primary.moneyIn, compare: compare?.moneyIn || 0 },
    { metric: 'POS Sales', primary: primary.posSales, compare: compare?.posSales || 0 },
    { metric: 'Collections', primary: primary.arCollections, compare: compare?.arCollections || 0 },
    { metric: 'Store Costs', primary: primary.storeCosts, compare: compare?.storeCosts || 0 },
    { metric: 'Net Profit', primary: Math.max(0, primary.netProfit), compare: Math.max(0, compare?.netProfit || 0) },
    { metric: 'Bank Deposits', primary: primary.bankDeposits, compare: compare?.bankDeposits || 0 },
  ]

  const topCategories = categoryComparison.slice(0, 7)

  const hasMonthlyWeeks = Boolean(primary.weeklyRollup && primary.weeklyRollup.length > 0)

  return (
    <div className="space-y-6">
      {/* ── Graph 1: Full-Width Timeline Trend + Overlay Comparison ─────────── */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
        <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
          <div>
            <div className="flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-indigo-600" />
              <h3 className="text-sm font-black text-slate-900">
                {report.granularity === 'daily'
                  ? 'Hour-by-Hour Sales & Costs'
                  : report.granularity === 'weekly'
                  ? 'Day-by-Day Weekly Performance (Mon–Sun)'
                  : report.granularity === 'monthly'
                  ? 'Daily Cashflow & Profit Across the Month'
                  : 'Month-by-Month Yearly Performance (Jan–Dec)'}
              </h3>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              {compare
                ? `Comparing ${primary.branchLabel} (${primary.shortLabel}) vs ${compare.branchLabel} (${compare.shortLabel})`
                : `${primary.branchLabel} · ${primary.label}`}
            </p>
          </div>

          <div className="inline-flex rounded-xl bg-slate-100 p-1 print:hidden">
            {[
              { id: 'cashflow', label: 'Money In vs Costs' },
              { id: 'profit', label: 'Net Profit Line' },
              { id: 'orders', label: 'Orders Count' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTrendMetric(t.id as typeof trendMetric)}
                className={cn(
                  'rounded-lg px-2.5 py-1 text-xs font-bold transition-all',
                  trendMetric === t.id
                    ? 'bg-white text-indigo-700 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                )}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="h-80">
          <ResponsiveContainer width="100%" height="100%">
            {trendMetric === 'cashflow' ? (
              <ComposedChart data={overlaySeries} margin={{ top: 10, right: 16, left: 0, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="slotLabel" tick={{ fontSize: 11, fill: '#64748B' }} />
                <YAxis tickFormatter={shortPeso} tick={{ fontSize: 11, fill: '#64748B' }} width={64} />
                <Tooltip content={<ReportTooltip />} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar
                  dataKey="primaryMoneyIn"
                  name={`${primary.shortLabel} Money In`}
                  fill="#4F46E5"
                  radius={[6, 6, 0, 0]}
                  barSize={report.granularity === 'monthly' ? 12 : 24}
                />
                <Bar
                  dataKey="primaryCosts"
                  name={`${primary.shortLabel} Store Costs`}
                  fill="#F43F5E"
                  radius={[6, 6, 0, 0]}
                  barSize={report.granularity === 'monthly' ? 12 : 24}
                />
                {compare && (
                  <Line
                    type="monotone"
                    dataKey="compareMoneyIn"
                    name={`${compare.shortLabel} Money In (Compare)`}
                    stroke="#0D9488"
                    strokeWidth={2.5}
                    strokeDasharray="5 4"
                    dot={{ r: 3 }}
                  />
                )}
              </ComposedChart>
            ) : trendMetric === 'profit' ? (
              <ComposedChart data={overlaySeries} margin={{ top: 10, right: 16, left: 0, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="slotLabel" tick={{ fontSize: 11, fill: '#64748B' }} />
                <YAxis tickFormatter={shortPeso} tick={{ fontSize: 11, fill: '#64748B' }} width={64} />
                <Tooltip content={<ReportTooltip />} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Line
                  type="monotone"
                  dataKey="primaryProfit"
                  name={`${primary.shortLabel} Net Profit`}
                  stroke="#059669"
                  strokeWidth={3}
                  dot={{ r: 3.5 }}
                />
                {compare && (
                  <Line
                    type="monotone"
                    dataKey="compareProfit"
                    name={`${compare.shortLabel} Net Profit`}
                    stroke="#64748B"
                    strokeWidth={2}
                    strokeDasharray="5 4"
                    dot={{ r: 3 }}
                  />
                )}
              </ComposedChart>
            ) : (
              <BarChart data={overlaySeries} margin={{ top: 10, right: 16, left: 0, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="slotLabel" tick={{ fontSize: 11, fill: '#64748B' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748B' }} width={40} allowDecimals={false} />
                <Tooltip content={<ReportTooltip isCount />} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar
                  dataKey="primaryOrders"
                  name={`${primary.shortLabel} Orders`}
                  fill="#2563EB"
                  radius={[6, 6, 0, 0]}
                />
                {compare && (
                  <Bar
                    dataKey="compareOrders"
                    name={`${compare.shortLabel} Orders`}
                    fill="#94A3B8"
                    radius={[6, 6, 0, 0]}
                  />
                )}
              </BarChart>
            )}
          </ResponsiveContainer>
        </div>
      </div>

      {/* ── Graph 2 & Graph 3: Side-by-Side Totals + Expense Categories ──── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Chart 2: Period Comparison Grouped Bar Chart */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="flex items-center gap-2 mb-1">
            <ArrowLeftRight className="h-4 w-4 text-emerald-600" />
            <h3 className="text-sm font-black text-slate-900">
              {compare ? 'Side-by-Side Key Totals Comparison' : 'Key Cashflow Summary'}
            </h3>
          </div>
          <p className="text-xs text-slate-500 mb-4">
            {compare
              ? `${primary.branchLabel} (${primary.shortLabel}) vs ${compare.branchLabel} (${compare.shortLabel})`
              : 'Breakdown of Money In, Costs, Net Profit, and BDO Bank Deposits'}
          </p>

          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={sideBySideBars} margin={{ top: 8, right: 10, left: 0, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="metric" tick={{ fontSize: 10, fill: '#475569' }} />
                <YAxis tickFormatter={shortPeso} tick={{ fontSize: 11, fill: '#64748B' }} width={60} />
                <Tooltip content={<ReportTooltip />} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar
                  dataKey="primary"
                  name={compare ? `${primary.shortLabel}` : 'Amount'}
                  fill="#4F46E5"
                  radius={[6, 6, 0, 0]}
                />
                {compare && (
                  <Bar
                    dataKey="compare"
                    name={compare.branchId !== primary.branchId ? compare.branchLabel : compare.shortLabel}
                    fill="#14B8A6"
                    radius={[6, 6, 0, 0]}
                  />
                )}
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Chart 3: Expense Category Comparison */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="flex items-center gap-2 mb-1">
            <PieIcon className="h-4 w-4 text-rose-600" />
            <h3 className="text-sm font-black text-slate-900">Where the Store Money Went (Costs Breakdown)</h3>
          </div>
          <p className="text-xs text-slate-500 mb-4">
            {compare
              ? `Top expense categories in ${primary.shortLabel} compared to ${compare.shortLabel}`
              : 'True operating expenses (excludes BDO bank deposits & owner draws)'}
          </p>

          {topCategories.length === 0 ? (
            <div className="h-72 flex items-center justify-center text-xs text-slate-400">
              No store expenses recorded in this period.
            </div>
          ) : (
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={topCategories}
                  layout="vertical"
                  margin={{ top: 4, right: 16, left: 10, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                  <XAxis type="number" tickFormatter={shortPeso} tick={{ fontSize: 11, fill: '#64748B' }} />
                  <YAxis
                    type="category"
                    dataKey="category"
                    width={150}
                    tick={{ fontSize: 10, fill: '#334155' }}
                  />
                  <Tooltip content={<ReportTooltip />} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar
                    dataKey="primaryAmount"
                    name={primary.shortLabel}
                    fill="#F43F5E"
                    radius={[0, 6, 6, 0]}
                  />
                  {compare && (
                    <Bar
                      dataKey="compareAmount"
                      name={compare.shortLabel}
                      fill="#94A3B8"
                      radius={[0, 6, 6, 0]}
                    />
                  )}
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* ── Graph 4, 5 & Weekly Rollup (for Monthly) ────────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Chart 4: Payment Channels */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="flex items-center gap-2 mb-1">
            <CreditCard className="h-4 w-4 text-blue-600" />
            <h3 className="text-sm font-black text-slate-900">How Customers Paid</h3>
          </div>
          <p className="text-xs text-slate-500 mb-3">Cash vs GCash vs Bank Transfer</p>

          {primary.paymentChannels.length === 0 ? (
            <div className="h-56 flex items-center justify-center text-xs text-slate-400">
              No payment inflows recorded.
            </div>
          ) : (
            <div className="space-y-3">
              <div className="h-44">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={primary.paymentChannels}
                      dataKey="amount"
                      nameKey="channel"
                      innerRadius={42}
                      outerRadius={68}
                      paddingAngle={3}
                    >
                      {primary.paymentChannels.map((c, idx) => (
                        <Cell key={idx} fill={c.fill} />
                      ))}
                    </Pie>
                    <Tooltip content={<ReportTooltip />} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="space-y-1.5">
                {primary.paymentChannels.map((c) => (
                  <div key={c.channel} className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-2 font-semibold text-slate-700">
                      <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: c.fill }} />
                      {c.channel} ({c.count})
                    </span>
                    <span className="font-bold text-slate-900 tabular-nums">
                      {PHP(c.amount)} <span className="text-slate-400 font-normal">({c.pct}%)</span>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Chart 5: Product Category Mix & Delivery Modes */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="flex items-center gap-2 mb-1">
            <ShoppingBag className="h-4 w-4 text-amber-600" />
            <h3 className="text-sm font-black text-slate-900">What Customers Bought</h3>
          </div>
          <p className="text-xs text-slate-500 mb-3">Sales mix across apparel, printing &amp; supplies</p>

          {primary.salesMix.length === 0 ? (
            <div className="h-56 flex items-center justify-center text-xs text-slate-400">
              No categorized sales orders in this period.
            </div>
          ) : (
            <div className="space-y-3">
              <div className="h-44">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={primary.salesMix}
                      dataKey="amount"
                      nameKey="category"
                      innerRadius={42}
                      outerRadius={68}
                      paddingAngle={3}
                    >
                      {primary.salesMix.map((c, idx) => (
                        <Cell key={idx} fill={c.fill} />
                      ))}
                    </Pie>
                    <Tooltip content={<ReportTooltip />} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="space-y-1.5">
                {primary.salesMix.slice(0, 5).map((m) => (
                  <div key={m.category} className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-2 font-semibold text-slate-700 truncate pr-2">
                      <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: m.fill }} />
                      <span className="truncate">{m.category}</span>
                    </span>
                    <span className="font-bold text-slate-900 tabular-nums shrink-0">
                      {PHP(m.amount)} <span className="text-slate-400 font-normal">({m.pct}%)</span>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Chart 6: Week-by-Week Pace (Monthly) OR Fulfillment & Delivery Breakdown */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="flex items-center gap-2 mb-1">
            <CalendarRange className="h-4 w-4 text-violet-600" />
            <h3 className="text-sm font-black text-slate-900">
              {hasMonthlyWeeks ? 'Week-by-Week Monthly Pace' : 'Order Types & Delivery Vehicles'}
            </h3>
          </div>
          <p className="text-xs text-slate-500 mb-3">
            {hasMonthlyWeeks
              ? 'How each week added to monthly revenue & profit'
              : 'Walk-in vs Store Pickup vs Delivery usage'}
          </p>

          {hasMonthlyWeeks && primary.weeklyRollup ? (
            <div className="space-y-3">
              <div className="h-44">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={primary.weeklyRollup} margin={{ top: 5, right: 5, left: 0, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis dataKey="slotKey" tick={{ fontSize: 11, fill: '#475569' }} />
                    <YAxis tickFormatter={shortPeso} tick={{ fontSize: 10, fill: '#64748B' }} width={52} />
                    <Tooltip content={<ReportTooltip />} />
                    <Bar dataKey="moneyIn" name="Money In" fill="#4F46E5" radius={[5, 5, 0, 0]} />
                    <Bar dataKey="storeCosts" name="Costs" fill="#F43F5E" radius={[5, 5, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div className="space-y-1">
                {primary.weeklyRollup.map((w) => (
                  <div key={w.slotKey} className="flex items-center justify-between text-xs py-0.5">
                    <span className="font-semibold text-slate-700">{w.slotKey} ({w.ordersCount} orders)</span>
                    <span className="font-bold text-slate-900 tabular-nums">
                      In: {PHP(w.moneyIn)} ·{' '}
                      <span className={w.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'}>
                        Net: {PHP(w.netProfit)}
                      </span>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {primary.fulfillmentMix.length === 0 ? (
                <p className="text-xs text-slate-400 py-10 text-center">No order fulfillment details yet.</p>
              ) : (
                primary.fulfillmentMix.map((f) => (
                  <div key={f.type} className="rounded-xl border border-slate-100 bg-slate-50 px-3 py-2.5 flex items-center justify-between">
                    <div>
                      <p className="text-xs font-bold text-slate-800">{f.label}</p>
                      <p className="text-[11px] text-slate-500">{f.count} orders</p>
                    </div>
                    <p className="text-sm font-black text-slate-900 tabular-nums">{PHP(f.amount)}</p>
                  </div>
                ))
              )}

              {primary.vehicleMix.length > 0 && (
                <div className="pt-2 border-t border-slate-100">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                    Delivery Vehicles Used
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {primary.vehicleMix.map((v) => (
                      <span
                        key={v.vehicle}
                        className="rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-bold text-indigo-800"
                      >
                        {v.vehicle} ({v.count})
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
