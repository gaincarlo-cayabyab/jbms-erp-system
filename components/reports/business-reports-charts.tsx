'use client'

import { useState } from 'react'
import {
  ResponsiveContainer,
  ComposedChart,
  BarChart,
  Bar,
  AreaChart,
  Area,
  Line,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ReferenceLine,
} from 'recharts'
import {
  TrendingUp,
  ArrowLeftRight,
  PieChart as PieIcon,
  CreditCard,
  ShoppingBag,
  CalendarRange,
  Flame,
  Scale,
  Clock,
  Truck,
  Award,
  AlertCircle,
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
    payload?: Record<string, unknown>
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
        {payload
          .filter((entry) => entry.dataKey !== 'offset')
          .map((entry, idx) => (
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

function WaterfallTooltip({ active, payload, label }: TooltipProps) {
  if (!active || !payload || payload.length === 0) return null
  const row = payload[0]?.payload as { amount?: number; displayValue?: number; isSummary?: boolean } | undefined
  if (!row) return null
  return (
    <div className="rounded-xl border border-slate-200 bg-white/95 backdrop-blur-md p-3 shadow-xl text-xs">
      <p className="font-bold text-slate-900 mb-1">{label}</p>
      <p className="text-slate-600">
        {row.isSummary ? 'Running Balance:' : 'Cash Movement:'}{' '}
        <span
          className={cn(
            'font-black tabular-nums',
            (row.amount || 0) >= 0 ? 'text-emerald-700' : 'text-rose-700'
          )}
        >
          {(row.amount || 0) >= 0 && !row.isSummary ? '+' : ''}
          {PHP_DEC(Number(row.amount) || 0)}
        </span>
      </p>
      {!row.isSummary && (
        <p className="text-[11px] text-slate-500 mt-0.5">
          After step: <strong>{PHP_DEC(Number(row.displayValue) || 0)}</strong>
        </p>
      )}
    </div>
  )
}

type ChartCategoryGroup = 'all' | 'cash_profit' | 'trends_peak' | 'sales_mix' | 'costs_risk'

export default function BusinessReportsCharts({ report }: { report: BusinessReportResult }) {
  const [trendMetric, setTrendMetric] = useState<'cashflow' | 'profit' | 'orders'>('cashflow')
  const [groupFilter, setGroupFilter] = useState<ChartCategoryGroup>('all')
  const { primary, compare, overlaySeries, categoryComparison, cashPosition } = report

  const sideBySideBars = [
    { metric: 'Money In', primary: primary.moneyIn, compare: compare?.moneyIn || 0 },
    { metric: 'POS Sales', primary: primary.posSales, compare: compare?.posSales || 0 },
    { metric: 'Collections', primary: primary.arCollections, compare: compare?.arCollections || 0 },
    { metric: 'Store Costs', primary: primary.storeCosts, compare: compare?.storeCosts || 0 },
    { metric: 'Net Profit', primary: Math.max(0, primary.netProfit), compare: Math.max(0, compare?.netProfit || 0) },
    { metric: 'BDO Deposits', primary: primary.bankDeposits, compare: compare?.bankDeposits || 0 },
    { metric: 'Owner Draws', primary: primary.ownerDraws, compare: compare?.ownerDraws || 0 },
  ]

  const topCategories = categoryComparison.slice(0, 8)
  const top8Items = primary.topItems.slice(0, 8).map((it) => ({
    name: it.itemName.length > 26 ? `${it.itemName.slice(0, 26)}…` : it.itemName,
    revenue: it.revenue,
    qty: it.qty,
  }))
  const hasMonthlyWeeks = Boolean(primary.weeklyRollup && primary.weeklyRollup.length > 0)

  // Max cell value for heatmap intensity scaling
  const maxHeatAmount = Math.max(
    1,
    ...primary.heatmapMatrix.flatMap((r) => r.hours.map((h) => h.amount))
  )

  const showSection = (s: Exclude<ChartCategoryGroup, 'all'>) => groupFilter === 'all' || groupFilter === s

  return (
    <div className="space-y-6">
      {/* Chart Group Filter Pills */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50/80 px-4 py-2.5 print:hidden">
        <span className="text-xs font-bold text-slate-600">Focus Charts:</span>
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'all', label: 'All 12 Graphs' },
            { id: 'cash_profit', label: 'Cash Waterfall & Comparison' },
            { id: 'trends_peak', label: 'Trends, Pace & Rush Hours' },
            { id: 'sales_mix', label: 'Payments, Products & Vehicles' },
            { id: 'costs_risk', label: 'Expenses, AR Aging & Shift Z-Read' },
          ].map((g) => (
            <button
              key={g.id}
              type="button"
              onClick={() => setGroupFilter(g.id as ChartCategoryGroup)}
              className={cn(
                'rounded-xl px-3 py-1.5 text-xs font-bold transition',
                groupFilter === g.id
                  ? 'bg-indigo-600 text-white shadow-2xs'
                  : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
              )}
            >
              {g.label}
            </button>
          ))}
        </div>
      </div>

      {/* ════════════════════════════════════════════════════════════════════ */}
      {/* SECTION A: CASHFLOW WATERFALL + CUMULATIVE REVENUE PACE RACE        */}
      {/* ════════════════════════════════════════════════════════════════════ */}
      {showSection('cash_profit') && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
          {/* Graph 1: Cashflow Waterfall Bridge */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
            <div className="flex items-start justify-between gap-3 mb-3">
              <div>
                <div className="flex items-center gap-2">
                  <Scale className="h-4 w-4 text-indigo-600" />
                  <h3 className="text-sm font-black text-slate-900">Cashflow Waterfall Bridge</h3>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  Where money came from, true store costs, BDO transfers &amp; owner draws
                </p>
              </div>
              <span className="rounded-full bg-indigo-50 border border-indigo-200 px-2.5 py-0.5 text-[11px] font-bold text-indigo-700">
                Profit Margin {primary.profitMarginPct}%
              </span>
            </div>

            <div className="h-80">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={primary.waterfallSteps} margin={{ top: 12, right: 10, left: 0, bottom: 20 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis
                    dataKey="name"
                    tick={{ fontSize: 10, fill: '#475569' }}
                    interval={0}
                    angle={-18}
                    textAnchor="end"
                    height={52}
                  />
                  <YAxis tickFormatter={shortPeso} tick={{ fontSize: 11, fill: '#64748B' }} width={58} />
                  <Tooltip content={<WaterfallTooltip />} />
                  <Bar dataKey="offset" stackId="wf" fill="transparent" />
                  <Bar dataKey="barSize" stackId="wf" radius={[6, 6, 0, 0]}>
                    {primary.waterfallSteps.map((entry, idx) => (
                      <Cell key={idx} fill={entry.fill} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Graph 2: Cumulative Revenue Race (Period A vs Period B) */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
            <div className="flex items-start justify-between gap-3 mb-3">
              <div>
                <div className="flex items-center gap-2">
                  <Flame className="h-4 w-4 text-emerald-600" />
                  <h3 className="text-sm font-black text-slate-900">
                    Cumulative Sales Pace ({compare ? `${primary.shortLabel} vs ${compare.shortLabel}` : primary.shortLabel})
                  </h3>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  Running total revenue from start to finish — see if this period leads
                </p>
              </div>
              <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 tabular-nums">
                Total: {PHP(primary.moneyIn)}
              </span>
            </div>

            <div className="h-80">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={overlaySeries} margin={{ top: 12, right: 12, left: 0, bottom: 10 }}>
                  <defs>
                    <linearGradient id="cumPrimaryGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#4F46E5" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#4F46E5" stopOpacity={0.02} />
                    </linearGradient>
                    <linearGradient id="cumCompareGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#14B8A6" stopOpacity={0.22} />
                      <stop offset="95%" stopColor="#14B8A6" stopOpacity={0.01} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="slotLabel" tick={{ fontSize: 10, fill: '#64748B' }} />
                  <YAxis tickFormatter={shortPeso} tick={{ fontSize: 11, fill: '#64748B' }} width={60} />
                  <Tooltip content={<ReportTooltip />} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Area
                    type="monotone"
                    dataKey="primaryCumIn"
                    name={`${primary.shortLabel} Cumulative`}
                    stroke="#4F46E5"
                    strokeWidth={3}
                    fill="url(#cumPrimaryGrad)"
                  />
                  {compare && (
                    <Area
                      type="monotone"
                      dataKey="compareCumIn"
                      name={`${compare.shortLabel} Cumulative`}
                      stroke="#0D9488"
                      strokeWidth={2.2}
                      strokeDasharray="5 4"
                      fill="url(#cumCompareGrad)"
                    />
                  )}
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════════ */}
      {/* SECTION B: TIMELINE BAR/LINE + SIDE-BY-SIDE COMPARISON              */}
      {/* ════════════════════════════════════════════════════════════════════ */}
      {showSection('trends_peak') && (
        <>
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
                    <ReferenceLine y={0} stroke="#94A3B8" strokeDasharray="3 3" />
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
                    <Bar dataKey="primaryOrders" name={`${primary.shortLabel} Orders`} fill="#2563EB" radius={[6, 6, 0, 0]} />
                    {compare && (
                      <Bar dataKey="compareOrders" name={`${compare.shortLabel} Orders`} fill="#94A3B8" radius={[6, 6, 0, 0]} />
                    )}
                  </BarChart>
                )}
              </ResponsiveContainer>
            </div>
          </div>

          {/* Graph 4: Busy Hours & Days Intensity Heatmap + Side-by-Side Comparison */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
            {/* Heatmap (7 cols) */}
            <div className="xl:col-span-7 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
              <div className="flex items-start justify-between gap-2 mb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <Clock className="h-4 w-4 text-amber-600" />
                    <h3 className="text-sm font-black text-slate-900">Busy Days &amp; Rush Hours Heatmap</h3>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Darker green cells show when the most sales &amp; collections come in
                  </p>
                </div>
                <div className="flex items-center gap-1 text-[10px] text-slate-400">
                  <span>Quiet</span>
                  <span className="h-2.5 w-3 rounded bg-slate-100" />
                  <span className="h-2.5 w-3 rounded bg-emerald-200" />
                  <span className="h-2.5 w-3 rounded bg-emerald-400" />
                  <span className="h-2.5 w-3 rounded bg-emerald-600" />
                  <span>Peak</span>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full border-separate border-spacing-1 text-[10px]">
                  <thead>
                    <tr>
                      <th className="text-left font-bold text-slate-500 pr-2">Day</th>
                      {primary.heatmapMatrix[0]?.hours.map((h) => (
                        <th key={h.hourNum} className="text-center font-bold text-slate-500 pb-1">
                          {h.hourLabel}
                        </th>
                      ))}
                      <th className="text-right font-bold text-slate-600 pl-2">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {primary.heatmapMatrix.map((row) => (
                      <tr key={row.day}>
                        <td className="font-bold text-slate-700 pr-2 py-0.5">{row.day}</td>
                        {row.hours.map((cell) => {
                          const ratio = cell.amount / maxHeatAmount
                          const bgClass =
                            cell.amount === 0
                              ? 'bg-slate-100 text-slate-300'
                              : ratio >= 0.7
                              ? 'bg-emerald-600 text-white'
                              : ratio >= 0.4
                              ? 'bg-emerald-400 text-emerald-950'
                              : ratio >= 0.15
                              ? 'bg-emerald-200 text-emerald-900'
                              : 'bg-emerald-100 text-emerald-800'
                          return (
                            <td key={cell.hourNum} className="text-center">
                              <div
                                title={`${row.day} ${cell.hourLabel}: ${PHP_DEC(cell.amount)} (${cell.count} payments)`}
                                className={cn(
                                  'h-7 min-w-[26px] rounded-md flex items-center justify-center font-bold tabular-nums cursor-default transition hover:ring-2 hover:ring-indigo-400',
                                  bgClass
                                )}
                              >
                                {cell.count > 0 ? cell.count : '·'}
                              </div>
                            </td>
                          )
                        })}
                        <td className="text-right font-bold text-slate-800 pl-2 tabular-nums whitespace-nowrap">
                          {row.totalAmount > 0 ? shortPeso(row.totalAmount) : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Graph 5: Side-by-Side Comparison (5 cols) */}
            <div className="xl:col-span-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
              <div className="flex items-center gap-2 mb-1">
                <ArrowLeftRight className="h-4 w-4 text-emerald-600" />
                <h3 className="text-sm font-black text-slate-900">
                  {compare ? 'Period A vs Period B Totals' : 'Key Cashflow Totals'}
                </h3>
              </div>
              <p className="text-xs text-slate-500 mb-3">
                {compare
                  ? `${primary.branchLabel} (${primary.shortLabel}) vs ${compare.branchLabel} (${compare.shortLabel})`
                  : 'Revenue, Costs, Net Profit, BDO Deposits & Owner Draws'}
              </p>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={sideBySideBars} margin={{ top: 8, right: 8, left: 0, bottom: 16 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis
                      dataKey="metric"
                      tick={{ fontSize: 10, fill: '#475569' }}
                      interval={0}
                      angle={-15}
                      textAnchor="end"
                      height={44}
                    />
                    <YAxis tickFormatter={shortPeso} tick={{ fontSize: 10, fill: '#64748B' }} width={56} />
                    <Tooltip content={<ReportTooltip />} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="primary" name={primary.shortLabel} fill="#4F46E5" radius={[5, 5, 0, 0]} />
                    {compare && (
                      <Bar
                        dataKey="compare"
                        name={compare.branchId !== primary.branchId ? compare.branchLabel : compare.shortLabel}
                        fill="#14B8A6"
                        radius={[5, 5, 0, 0]}
                      />
                    )}
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        </>
      )}

      {/* ════════════════════════════════════════════════════════════════════ */}
      {/* SECTION C: SALES MIX · PAYMENTS · TOP ITEMS · VEHICLES              */}
      {/* ════════════════════════════════════════════════════════════════════ */}
      {showSection('sales_mix') && (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Graph 6: Payment Methods */}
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
                          innerRadius={44}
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
                  <div className="space-y-2">
                    {primary.paymentChannels.map((c) => (
                      <div key={c.channel} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="flex items-center gap-2 font-semibold text-slate-700">
                            <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: c.fill }} />
                            {c.channel} ({c.count})
                          </span>
                          <span className="font-bold text-slate-900 tabular-nums">
                            {PHP(c.amount)} <span className="text-slate-400 font-normal">({c.pct}%)</span>
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                          <div className="h-full rounded-full" style={{ width: `${c.pct}%`, backgroundColor: c.fill }} />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Graph 7: Product Category Mix */}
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
                          innerRadius={44}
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
                  <div className="space-y-2">
                    {primary.salesMix.slice(0, 5).map((m) => (
                      <div key={m.category} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="flex items-center gap-2 font-semibold text-slate-700 truncate pr-2">
                            <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: m.fill }} />
                            <span className="truncate">{m.category}</span>
                          </span>
                          <span className="font-bold text-slate-900 tabular-nums shrink-0">
                            {PHP(m.amount)} ({m.pct}%)
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                          <div className="h-full rounded-full" style={{ width: `${m.pct}%`, backgroundColor: m.fill }} />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Graph 8: Monthly Week-by-Week Pace OR Delivery Vehicles & Fulfillment */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
              <div className="flex items-center gap-2 mb-1">
                {hasMonthlyWeeks ? (
                  <CalendarRange className="h-4 w-4 text-violet-600" />
                ) : (
                  <Truck className="h-4 w-4 text-violet-600" />
                )}
                <h3 className="text-sm font-black text-slate-900">
                  {hasMonthlyWeeks ? 'Week-by-Week Monthly Pace' : 'Walk-In vs Pickup vs Delivery'}
                </h3>
              </div>
              <p className="text-xs text-slate-500 mb-3">
                {hasMonthlyWeeks
                  ? 'Weekly contribution toward monthly profit target'
                  : 'Order channels and 6-vehicle delivery dispatch stats'}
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
                  <div className="space-y-1.5">
                    {primary.weeklyRollup.map((w) => (
                      <div key={w.slotKey} className="flex items-center justify-between text-xs py-0.5">
                        <span className="font-semibold text-slate-700">{w.slotKey} ({w.ordersCount} orders)</span>
                        <span className="font-bold text-slate-900 tabular-nums">
                          {PHP(w.moneyIn)} ·{' '}
                          <span className={w.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'}>
                            Net {PHP(w.netProfit)}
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

          {/* Graph 9: Top 8 Best-Selling Print Items Bar Chart */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
            <div className="flex items-start justify-between gap-2 mb-3">
              <div>
                <div className="flex items-center gap-2">
                  <Award className="h-4 w-4 text-indigo-600" />
                  <h3 className="text-sm font-black text-slate-900">Top 8 Best-Selling Print Jobs &amp; Items</h3>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  Highest-earning apparel, sublimation jobs, and supplies in {primary.label}
                </p>
              </div>
            </div>
            {top8Items.length === 0 ? (
              <div className="h-52 flex items-center justify-center text-xs text-slate-400">
                No itemized print jobs in this period.
              </div>
            ) : (
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={top8Items} layout="vertical" margin={{ top: 4, right: 20, left: 10, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                    <XAxis type="number" tickFormatter={shortPeso} tick={{ fontSize: 11, fill: '#64748B' }} />
                    <YAxis type="category" dataKey="name" width={175} tick={{ fontSize: 11, fill: '#334155' }} />
                    <Tooltip content={<ReportTooltip />} />
                    <Bar dataKey="revenue" name="Revenue" fill="#4F46E5" radius={[0, 6, 6, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </>
      )}

      {/* ════════════════════════════════════════════════════════════════════ */}
      {/* SECTION D: EXPENSE BREAKDOWN · AR AGING · SHIFT Z-READ VARIANCE     */}
      {/* ════════════════════════════════════════════════════════════════════ */}
      {showSection('costs_risk') && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          {/* Graph 10: Expense Categories Comparison (6 cols) */}
          <div className="xl:col-span-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
            <div className="flex items-center gap-2 mb-1">
              <PieIcon className="h-4 w-4 text-rose-600" />
              <h3 className="text-sm font-black text-slate-900">Where the Store Money Went (Costs Breakdown)</h3>
            </div>
            <p className="text-xs text-slate-500 mb-3">
              {compare
                ? `Top expense categories in ${primary.shortLabel} vs ${compare.shortLabel}`
                : 'True store expenses (excludes BDO bank deposits & owner draws)'}
            </p>

            {topCategories.length === 0 ? (
              <div className="h-72 flex items-center justify-center text-xs text-slate-400">
                No store expenses recorded in this period.
              </div>
            ) : (
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={topCategories} layout="vertical" margin={{ top: 4, right: 16, left: 10, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                    <XAxis type="number" tickFormatter={shortPeso} tick={{ fontSize: 11, fill: '#64748B' }} />
                    <YAxis type="category" dataKey="category" width={155} tick={{ fontSize: 10, fill: '#334155' }} />
                    <Tooltip content={<ReportTooltip />} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="primaryAmount" name={primary.shortLabel} fill="#F43F5E" radius={[0, 6, 6, 0]} />
                    {compare && (
                      <Bar dataKey="compareAmount" name={compare.shortLabel} fill="#94A3B8" radius={[0, 6, 6, 0]} />
                    )}
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {/* Graph 11: Unpaid Customer Balances (AR Aging) (3 cols) */}
          <div className="xl:col-span-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
            <div className="flex items-center gap-2 mb-1">
              <AlertCircle className="h-4 w-4 text-amber-600" />
              <h3 className="text-sm font-black text-slate-900">Unpaid Balances Age</h3>
            </div>
            <p className="text-xs text-slate-500 mb-3">
              Open collectibles: <strong>{PHP(cashPosition.openArTotal)}</strong>
            </p>
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={cashPosition.arAgingBuckets} margin={{ top: 8, right: 8, left: 0, bottom: 16 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="bucket" tick={{ fontSize: 9.5, fill: '#475569' }} interval={0} angle={-15} textAnchor="end" height={42} />
                  <YAxis tickFormatter={shortPeso} tick={{ fontSize: 10, fill: '#64748B' }} width={50} />
                  <Tooltip content={<ReportTooltip />} />
                  <Bar dataKey="amount" name="Unpaid AR" radius={[6, 6, 0, 0]}>
                    {cashPosition.arAgingBuckets.map((entry, idx) => (
                      <Cell key={idx} fill={entry.fill} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Graph 12: Shift Drawer Closing Accuracy (Variance) (3 cols) */}
          <div className="xl:col-span-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
            <div className="flex items-center gap-2 mb-1">
              <Scale className="h-4 w-4 text-teal-600" />
              <h3 className="text-sm font-black text-slate-900">Shift Drawer Over / Short</h3>
            </div>
            <p className="text-xs text-slate-500 mb-3">
              {primary.shiftCount} drawer counts (Net {PHP_DEC(primary.shiftVarianceTotal)})
            </p>
            {primary.shiftVarianceRows.length === 0 ? (
              <div className="h-72 flex items-center justify-center text-xs text-slate-400 text-center px-3">
                No shift Z-Read closings recorded inside this period.
              </div>
            ) : (
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={primary.shiftVarianceRows.slice(-15)} margin={{ top: 8, right: 8, left: 0, bottom: 16 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#475569' }} />
                    <YAxis tickFormatter={shortPeso} tick={{ fontSize: 10, fill: '#64748B' }} width={46} />
                    <ReferenceLine y={0} stroke="#64748B" />
                    <Tooltip content={<ReportTooltip />} />
                    <Bar dataKey="variance" name="Variance" radius={[4, 4, 0, 0]}>
                      {primary.shiftVarianceRows.slice(-15).map((entry, idx) => (
                        <Cell key={idx} fill={entry.variance >= 0 ? '#10B981' : '#E11D48'} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
