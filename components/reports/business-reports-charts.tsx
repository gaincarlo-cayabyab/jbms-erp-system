'use client'

import { useState } from 'react'
import {
  ResponsiveContainer,
  ComposedChart,
  BarChart,
  Bar,
  AreaChart,
  Area,
  LineChart,
  Line,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  LabelList,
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
  BarChart2,
  Activity,
  CheckCircle2,
} from 'lucide-react'
import type { BusinessReportResult, ComparisonOverlayPoint } from '@/lib/reports/business-reports'
import { cn } from '@/lib/utils'

const PERIOD_A_COLOR = '#4F46E5' // Royal Indigo — Period [A]
const PERIOD_B_COLOR = '#F59E0B' // Vibrant Warm Amber — Period [B]
const PERIOD_B_STROKE = '#D97706' // Deep Amber — Period [B] lines & borders
const COST_A_COLOR = '#E11D48' // Crimson Rose — Store Costs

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

function shortPesoWaterfall(v: number): string {
  const abs = Math.abs(v)
  const sign = v < 0 ? '-' : ''
  if (abs >= 1_000_000) return `${sign}₱${(abs / 1_000_000).toFixed(2)}M`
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
  favorableWhenUp?: boolean
}

function ReportTooltip({ active, payload, label, isCount, favorableWhenUp = true }: TooltipProps) {
  if (!active || !payload || payload.length === 0) return null
  const entries = payload.filter((e) => e.dataKey !== 'offset')
  const rowMeta = entries[0]?.payload as Partial<ComparisonOverlayPoint> | undefined
  const dateHint =
    rowMeta?.subLabel && rowMeta?.compareSubLabel && rowMeta.subLabel !== rowMeta.compareSubLabel
      ? `[A] ${rowMeta.subLabel} vs [B] ${rowMeta.compareSubLabel}`
      : rowMeta?.subLabel || ''

  // Compute A - B difference whenever both Period A and Period B series appear in tooltip
  const firstVal = entries.length === 2 ? Number(entries[0]?.value ?? 0) : null
  const secondVal = entries.length === 2 ? Number(entries[1]?.value ?? 0) : null
  const canDiff =
    firstVal !== null &&
    secondVal !== null &&
    (String(entries[0]?.name).includes('[A]') || String(entries[1]?.name).includes('[B]'))

  const diff = canDiff && firstVal !== null && secondVal !== null ? firstVal - secondVal : null
  const pct =
    diff !== null && secondVal !== null && Math.abs(secondVal) > 0.01
      ? Number(((diff / Math.abs(secondVal)) * 100).toFixed(1))
      : null
  const diffGood = diff !== null ? (favorableWhenUp ? diff >= 0 : diff <= 0) : true

  return (
    <div className="rounded-xl border border-slate-200 bg-white/95 backdrop-blur-md p-3 shadow-xl text-xs min-w-[210px]">
      {label && (
        <div className="border-b border-slate-100 pb-1.5 mb-2 flex items-center justify-between gap-3">
          <p className="font-black text-slate-900">{label}</p>
          {dateHint && <span className="text-[10px] font-semibold text-slate-400">{dateHint}</span>}
        </div>
      )}
      <div className="space-y-1.5">
        {entries.map((entry, idx) => (
          <div key={idx} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-slate-700 font-semibold">
              <span
                className="h-2.5 w-2.5 rounded-full shrink-0"
                style={{ backgroundColor: entry.color || PERIOD_A_COLOR }}
              />
              <span className="truncate max-w-[140px]">{entry.name}</span>
            </span>
            <span className="font-black text-slate-900 tabular-nums">
              {isCount && String(entry.dataKey).toLowerCase().includes('order')
                ? Number(entry.value || 0).toLocaleString()
                : PHP_DEC(Number(entry.value) || 0)}
            </span>
          </div>
        ))}
      </div>
      {diff !== null && (
        <div className="mt-2 pt-1.5 border-t border-slate-100 flex items-center justify-between gap-3 text-[11px]">
          <span className="font-bold text-slate-500">Gap (A − B)</span>
          <span className={cn('font-black tabular-nums', diffGood ? 'text-emerald-700' : 'text-rose-700')}>
            {diff >= 0 ? '+' : '-'}
            {isCount ? Math.abs(diff).toLocaleString() : PHP(Math.abs(diff))}
            {pct !== null && ` (${pct >= 0 ? '+' : ''}${pct}%)`}
          </span>
        </div>
      )}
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

/**
 * High-clarity [A] Indigo vs [B] Amber visual legend strip rendered right inside comparison chart cards.
 */
function CompareLegendStrip({
  labelA,
  valA,
  labelB,
  valB,
  colorA = PERIOD_A_COLOR,
  colorB = PERIOD_B_COLOR,
  isCount = false,
  favorableWhenUp = true,
}: {
  labelA: string
  valA: number
  labelB: string
  valB: number
  colorA?: string
  colorB?: string
  isCount?: boolean
  favorableWhenUp?: boolean
}) {
  const diff = valA - valB
  const pct = Math.abs(valB) > 0.01 ? Number(((diff / Math.abs(valB)) * 100).toFixed(1)) : null
  const isGood = favorableWhenUp ? diff >= 0 : diff <= 0
  const fmt = (n: number) => (isCount ? `${n.toLocaleString()} orders` : PHP(n))

  return (
    <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-slate-200/80 bg-slate-50/90 px-3 py-2 text-[11px]">
      <span className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-white px-2 py-0.5 font-bold text-indigo-800 shadow-2xs">
        <span
          className="inline-flex h-4 w-4 items-center justify-center rounded text-[9px] font-black text-white"
          style={{ backgroundColor: colorA }}
        >
          A
        </span>
        <span>{labelA}:</span>
        <span className="font-black text-slate-900 tabular-nums">{fmt(valA)}</span>
      </span>

      <span className="font-black text-slate-400">vs</span>

      <span className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-white px-2 py-0.5 font-bold text-amber-800 shadow-2xs">
        <span
          className="inline-flex h-4 w-4 items-center justify-center rounded text-[9px] font-black text-white"
          style={{ backgroundColor: colorB }}
        >
          B
        </span>
        <span>{labelB}:</span>
        <span className="font-black text-slate-900 tabular-nums">{fmt(valB)}</span>
      </span>

      <span
        className={cn(
          'ml-auto inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-black tabular-nums',
          isGood
            ? 'border-emerald-200 bg-emerald-100/80 text-emerald-800'
            : 'border-rose-200 bg-rose-100/80 text-rose-800'
        )}
      >
        {diff >= 0 ? '▲ +' : '▼ -'}
        {isCount ? Math.abs(diff).toLocaleString() : PHP(Math.abs(diff))}
        {pct !== null && ` (${pct >= 0 ? '+' : ''}${pct}%)`}
      </span>
    </div>
  )
}

type ChartCategoryGroup = 'all' | 'cash_profit' | 'trends_peak' | 'sales_mix' | 'costs_risk'
type TimelineMetric = 'cashflow' | 'costs' | 'profit' | 'orders'
type WaterfallMode = 'compare' | 'a' | 'b'
type ZReadMode = 'closing' | 'variance'

export default function BusinessReportsCharts({ report }: { report: BusinessReportResult }) {
  const [trendMetric, setTrendMetric] = useState<TimelineMetric>('cashflow')
  const [compareTimelineStyle, setCompareTimelineStyle] = useState<'bars' | 'lines'>('bars')
  const [waterfallMode, setWaterfallMode] = useState<WaterfallMode>('compare')
  const [waterfallGrounded, setWaterfallGrounded] = useState(true)
  const [zReadMode, setZReadMode] = useState<ZReadMode>('closing')
  const [groupFilter, setGroupFilter] = useState<ChartCategoryGroup>('all')

  const {
    primary,
    compare,
    overlaySeries,
    categoryComparison,
    paymentComparison,
    salesMixComparison,
    weeklyComparison,
    cashPosition,
  } = report

  const sideBySideBars = [
    { metric: 'Money In', primary: primary.moneyIn, compare: compare?.moneyIn || 0 },
    { metric: 'POS Sales', primary: primary.posSales, compare: compare?.posSales || 0 },
    { metric: 'Collections', primary: primary.arCollections, compare: compare?.arCollections || 0 },
    { metric: 'Store Costs', primary: primary.storeCosts, compare: compare?.storeCosts || 0 },
    { metric: 'Net Profit', primary: Math.max(0, primary.netProfit), compare: Math.max(0, compare?.netProfit || 0) },
    { metric: 'BDO Deposits', primary: primary.bankDeposits, compare: compare?.bankDeposits || 0 },
    { metric: 'Owner Draws', primary: primary.ownerDraws, compare: compare?.ownerDraws || 0 },
  ].filter((row) => row.primary > 0 || row.compare > 0)

  const topCategories = categoryComparison.slice(0, 8)
  const topCostMovers = [...categoryComparison]
    .filter((c) => Math.abs(c.diff) >= 1)
    .sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff))
    .slice(0, 4)

  const effectiveWfMode: WaterfallMode = !compare ? 'a' : waterfallMode
  const activeWaterfallSteps =
    effectiveWfMode === 'b' && compare ? compare.waterfallSteps : primary.waterfallSteps

  const wfCompareSteps = compare
    ? [
        { step: 'Money In', primary: primary.moneyIn, compare: compare.moneyIn },
        { step: 'Sewers / PO', primary: primary.sewerAndVendorCosts, compare: compare.sewerAndVendorCosts },
        { step: 'Payroll / Adv', primary: primary.staffAdvances, compare: compare.staffAdvances },
        {
          step: 'Shipping & Bills',
          primary: primary.shippingAndErrands + primary.utilitiesRentSupplies,
          compare: compare.shippingAndErrands + compare.utilitiesRentSupplies,
        },
        { step: 'Store Profit', primary: Math.max(0, primary.netProfit), compare: Math.max(0, compare.netProfit) },
        { step: 'Owner Draws', primary: primary.ownerDraws, compare: compare.ownerDraws },
      ].filter((r) => r.primary > 0 || r.compare > 0)
    : []

  // Aligned Z-Read series across Period A and Period B
  const primaryNonZeroVars = primary.shiftVarianceRows.filter((r) => Math.abs(r.variance) >= 1).length
  const compareNonZeroVars = compare ? compare.shiftVarianceRows.filter((r) => Math.abs(r.variance) >= 1).length : 0
  const maxZLen = Math.max(primary.dailyZReadRows.length, compare?.dailyZReadRows.length || 0)
  const zReadSeries = Array.from({ length: maxZLen }, (_, idx) => {
    const aRow = primary.dailyZReadRows[idx]
    const bRow = compare?.dailyZReadRows[idx]
    const fmtShort = (d?: string) => (d ? `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}` : '')
    return {
      slotLabel: fmtShort(aRow?.date) || fmtShort(bRow?.date) || `Shift ${idx + 1}`,
      subLabel: aRow?.date,
      compareSubLabel: bRow?.date,
      aClosing: aRow?.closing ?? 0,
      bClosing: bRow?.closing ?? 0,
      aVariance: aRow?.variance ?? 0,
      bVariance: bRow?.variance ?? 0,
    }
  })
  const hasAnyZVariance =
    primaryNonZeroVars > 0 ||
    compareNonZeroVars > 0 ||
    Math.abs(primary.shiftVarianceTotal) >= 1 ||
    (compare ? Math.abs(compare.shiftVarianceTotal) >= 1 : false)
  const top8Items = primary.topItems.slice(0, 8).map((it) => ({
    name: it.itemName.length > 26 ? `${it.itemName.slice(0, 26)}…` : it.itemName,
    revenue: it.revenue,
    qty: it.qty,
  }))
  const hasMonthlyWeeks = Boolean(primary.weeklyRollup && primary.weeklyRollup.length > 0)

  const maxHeatAmount = Math.max(
    1,
    ...primary.heatmapMatrix.flatMap((r) => r.hours.map((h) => h.amount))
  )

  const showSection = (s: Exclude<ChartCategoryGroup, 'all'>) => groupFilter === 'all' || groupFilter === s
  const activeTrendMetric: TimelineMetric = !compare && trendMetric === 'costs' ? 'cashflow' : trendMetric
  const activeTimelineBarSize = report.granularity === 'monthly' ? (compare ? 9 : 12) : compare ? 18 : 24
  const avgPrimaryMoneyIn =
    overlaySeries.length > 0 ? primary.moneyIn / overlaySeries.length : 0

  return (
    <div className="space-y-6">
      {/* Chart Group Filter Pills */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50/80 px-4 py-2.5 print:hidden">
        <span className="text-xs font-bold text-slate-600">Focus Charts:</span>
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'all', label: 'All 12 Graphs' },
            { id: 'cash_profit', label: 'Cash Waterfall & Cumulative Pace' },
            { id: 'trends_peak', label: 'A vs B Timeline, Rush Hours & Totals' },
            { id: 'sales_mix', label: 'Payments, Products & Top Jobs' },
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
            <div className="flex flex-wrap items-start justify-between gap-3 mb-2">
              <div>
                <div className="flex items-center gap-2">
                  <Scale className="h-4 w-4 text-indigo-600" />
                  <h3 className="text-sm font-black text-slate-900">Cashflow Waterfall Bridge</h3>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  {effectiveWfMode === 'compare' && compare
                    ? `Step-by-step cash bridge: [A] ${primary.shortLabel} vs [B] ${compare.shortLabel}`
                    : waterfallGrounded
                    ? 'Grounded bridge from Sales → Store Costs → Profit → Draws & Retained Cash'
                    : 'Floating step-down from Sales → Store Costs → Profit → Draws & Retained Cash'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 print:hidden">
                {compare ? (
                  <div className="inline-flex rounded-xl bg-slate-100 p-0.5 border border-slate-200">
                    {[
                      { id: 'compare', label: 'A vs B Steps' },
                      { id: 'a', label: `[A] ${primary.shortLabel}` },
                      { id: 'b', label: `[B] ${compare.shortLabel}` },
                    ].map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setWaterfallMode(m.id as WaterfallMode)}
                        className={cn(
                          'rounded-lg px-2 py-1 text-[11px] font-bold transition',
                          effectiveWfMode === m.id
                            ? 'bg-white text-indigo-700 shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900'
                        )}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                ) : (
                  <span className="rounded-full bg-indigo-50 border border-indigo-200 px-2.5 py-0.5 text-[11px] font-bold text-indigo-700">
                    Margin {primary.profitMarginPct}%
                  </span>
                )}
              </div>
            </div>

            {effectiveWfMode === 'compare' && compare ? (
              <CompareLegendStrip
                labelA={primary.shortLabel}
                valA={primary.netProfit}
                labelB={compare.shortLabel}
                valB={compare.netProfit}
              />
            ) : (
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[10px] font-bold text-slate-600">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" />
                    Income (+)
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2.5 w-2.5 rounded-sm bg-rose-500" />
                    Store Costs (−)
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2.5 w-2.5 rounded-sm bg-indigo-600" />
                    Store Profit (=)
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2.5 w-2.5 rounded-sm bg-violet-500" />
                    BDO &amp; Draws (−)
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2.5 w-2.5 rounded-sm bg-sky-600" />
                    Retained Net (=)
                  </span>
                  {waterfallGrounded && (
                    <span className="inline-flex items-center gap-1 text-indigo-700">
                      <span className="h-2.5 w-2.5 rounded-sm border border-dashed border-indigo-300 bg-indigo-500/10" />
                      Base Cushion
                    </span>
                  )}
                </div>
                <div className="inline-flex items-center rounded-md border border-slate-200 bg-slate-50 p-0.5 text-[10px] font-bold">
                  <button
                    type="button"
                    onClick={() => setWaterfallGrounded(true)}
                    className={`rounded px-1.5 py-0.5 transition ${
                      waterfallGrounded ? 'bg-white text-indigo-700 shadow-2xs' : 'text-slate-500 hover:text-slate-700'
                    }`}
                  >
                    Grounded
                  </button>
                  <button
                    type="button"
                    onClick={() => setWaterfallGrounded(false)}
                    className={`rounded px-1.5 py-0.5 transition ${
                      !waterfallGrounded ? 'bg-white text-slate-800 shadow-2xs' : 'text-slate-500 hover:text-slate-700'
                    }`}
                  >
                    Classic
                  </button>
                </div>
              </div>
            )}

            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                {effectiveWfMode === 'compare' && compare ? (
                  <BarChart data={wfCompareSteps} margin={{ top: 18, right: 12, left: 0, bottom: 18 }} barGap={4}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis
                      dataKey="step"
                      tick={{ fontSize: 10, fill: '#475569' }}
                      interval={0}
                      angle={-14}
                      textAnchor="end"
                      height={44}
                    />
                    <YAxis tickFormatter={shortPeso} tick={{ fontSize: 11, fill: '#64748B' }} width={58} />
                    <Tooltip content={<ReportTooltip />} />
                    <Bar dataKey="primary" name={`[A] ${primary.shortLabel}`} fill={PERIOD_A_COLOR} radius={[6, 6, 0, 0]} />
                    <Bar dataKey="compare" name={`[B] ${compare.shortLabel}`} fill={PERIOD_B_COLOR} radius={[6, 6, 0, 0]} />
                  </BarChart>
                ) : (
                  <BarChart data={activeWaterfallSteps} margin={{ top: 26, right: 10, left: 0, bottom: 22 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <ReferenceLine y={0} stroke="#CBD5E1" />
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
                    <Bar dataKey="offset" stackId="wf" radius={[4, 4, 0, 0]} isAnimationActive={false}>
                      {activeWaterfallSteps.map((entry, idx) => {
                        const showCushion = waterfallGrounded && !entry.isSummary && entry.offset > 0
                        return (
                          <Cell
                            key={`wf-base-${idx}`}
                            fill={showCushion ? 'rgba(99, 102, 241, 0.09)' : 'rgba(0,0,0,0)'}
                            stroke={showCushion ? '#C7D2FE' : 'none'}
                            strokeDasharray={showCushion ? '3 3' : undefined}
                          />
                        )
                      })}
                    </Bar>
                    <Bar dataKey="barSize" stackId="wf" radius={[6, 6, 6, 6]} minPointSize={5}>
                      {activeWaterfallSteps.map((entry, idx) => (
                        <Cell key={idx} fill={entry.stepColor} />
                      ))}
                      <LabelList
                        dataKey="amount"
                        position="top"
                        formatter={(v: unknown) => {
                          const num = Number(v) || 0
                          if (Math.abs(num) < 100) return ''
                          return shortPesoWaterfall(Math.round(num))
                        }}
                        style={{ fontSize: 10, fontWeight: 700, fill: '#334155' }}
                      />
                    </Bar>
                  </BarChart>
                )}
              </ResponsiveContainer>
            </div>
          </div>

          {/* Graph 2: Cumulative Revenue Race ([A] Indigo vs [B] Amber) */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
            <div className="flex items-start justify-between gap-3 mb-2">
              <div>
                <div className="flex items-center gap-2">
                  <Flame className="h-4 w-4 text-emerald-600" />
                  <h3 className="text-sm font-black text-slate-900">
                    Cumulative Sales Pace ({compare ? `[A] ${primary.shortLabel} vs [B] ${compare.shortLabel}` : primary.shortLabel})
                  </h3>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  Running total revenue from start to end — spot immediately which period pulls ahead
                </p>
              </div>
              {!compare && (
                <span className="rounded-full bg-indigo-50 border border-indigo-200 px-2.5 py-0.5 text-[11px] font-bold text-indigo-700 tabular-nums">
                  Total: {PHP(primary.moneyIn)}
                </span>
              )}
            </div>

            {compare && (
              <CompareLegendStrip
                labelA={primary.shortLabel}
                valA={primary.moneyIn}
                labelB={compare.shortLabel}
                valB={compare.moneyIn}
              />
            )}

            <div className={compare ? 'h-72' : 'h-80'}>
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={overlaySeries} margin={{ top: 10, right: 12, left: 0, bottom: 8 }}>
                  <defs>
                    <linearGradient id="cumPrimaryGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor={PERIOD_A_COLOR} stopOpacity={0.28} />
                      <stop offset="95%" stopColor={PERIOD_A_COLOR} stopOpacity={0.02} />
                    </linearGradient>
                    <linearGradient id="cumCompareGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor={PERIOD_B_COLOR} stopOpacity={0.18} />
                      <stop offset="95%" stopColor={PERIOD_B_COLOR} stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="slotLabel" tick={{ fontSize: 10, fill: '#64748B' }} />
                  <YAxis tickFormatter={shortPeso} tick={{ fontSize: 11, fill: '#64748B' }} width={60} />
                  <Tooltip content={<ReportTooltip />} />
                  <Area
                    type="monotone"
                    dataKey="primaryCumIn"
                    name={`[A] ${primary.shortLabel}`}
                    stroke={PERIOD_A_COLOR}
                    strokeWidth={3}
                    fill="url(#cumPrimaryGrad)"
                    activeDot={{ r: 5, fill: PERIOD_A_COLOR, stroke: '#fff', strokeWidth: 2 }}
                  />
                  {compare && (
                    <Area
                      type="monotone"
                      dataKey="compareCumIn"
                      name={`[B] ${compare.shortLabel}`}
                      stroke={PERIOD_B_STROKE}
                      strokeWidth={2.6}
                      strokeDasharray="6 3"
                      fill="url(#cumCompareGrad)"
                      activeDot={{ r: 5, fill: PERIOD_B_COLOR, stroke: '#fff', strokeWidth: 2 }}
                    />
                  )}
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════════ */}
      {/* SECTION B: TIMELINE COMPARISON + RUSH HOURS + SIDE-BY-SIDE TOTALS   */}
      {/* ════════════════════════════════════════════════════════════════════ */}
      {showSection('trends_peak') && (
        <>
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
            <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
              <div>
                <div className="flex items-center gap-2">
                  <TrendingUp className="h-4 w-4 text-indigo-600" />
                  <h3 className="text-sm font-black text-slate-900">
                    {report.granularity === 'daily'
                      ? 'Hour-by-Hour Sales & Costs'
                      : report.granularity === 'weekly'
                      ? 'Day-by-Day Weekly Performance (Mon–Sun)'
                      : report.granularity === 'monthly'
                      ? compare
                        ? 'Day-by-Day Monthly Comparison ([A] vs [B])'
                        : 'Daily Cashflow & Profit Across the Month'
                      : 'Month-by-Month Yearly Performance (Jan–Dec)'}
                  </h3>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  {compare
                    ? `Side-by-side slot comparison: [A] ${primary.branchLabel} (${primary.shortLabel}) vs [B] ${compare.branchLabel} (${compare.shortLabel})`
                    : `${primary.branchLabel} · ${primary.label}`}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 print:hidden">
                {compare && trendMetric !== 'profit' && (
                  <div className="inline-flex rounded-xl bg-slate-100 p-0.5 border border-slate-200">
                    <button
                      type="button"
                      onClick={() => setCompareTimelineStyle('bars')}
                      className={cn(
                        'inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold transition',
                        compareTimelineStyle === 'bars'
                          ? 'bg-white text-indigo-700 shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      )}
                      title="Side-by-side grouped bars"
                    >
                      <BarChart2 className="h-3 w-3" />
                      <span>Bars</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setCompareTimelineStyle('lines')}
                      className={cn(
                        'inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold transition',
                        compareTimelineStyle === 'lines'
                          ? 'bg-white text-indigo-700 shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      )}
                      title="Dual overlay lines"
                    >
                      <Activity className="h-3 w-3" />
                      <span>Lines</span>
                    </button>
                  </div>
                )}

                <div className="inline-flex rounded-xl bg-slate-100 p-1">
                  {(compare
                    ? [
                        { id: 'cashflow', label: 'Sales (A vs B)' },
                        { id: 'costs', label: 'Costs (A vs B)' },
                        { id: 'profit', label: 'Net Profit (A vs B)' },
                        { id: 'orders', label: 'Orders (A vs B)' },
                      ]
                    : [
                        { id: 'cashflow', label: 'Money In vs Costs' },
                        { id: 'profit', label: 'Net Profit Line' },
                        { id: 'orders', label: 'Orders Count' },
                      ]
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setTrendMetric(t.id as TimelineMetric)}
                      className={cn(
                        'rounded-lg px-2.5 py-1 text-xs font-bold transition-all',
                        activeTrendMetric === t.id
                          ? 'bg-white text-indigo-700 shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      )}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {compare && (
              <CompareLegendStrip
                labelA={primary.shortLabel}
                valA={
                  trendMetric === 'costs'
                    ? primary.storeCosts
                    : trendMetric === 'profit'
                    ? primary.netProfit
                    : trendMetric === 'orders'
                    ? primary.ordersCount
                    : primary.moneyIn
                }
                labelB={compare.shortLabel}
                valB={
                  trendMetric === 'costs'
                    ? compare.storeCosts
                    : trendMetric === 'profit'
                    ? compare.netProfit
                    : trendMetric === 'orders'
                    ? compare.ordersCount
                    : compare.moneyIn
                }
                colorA={trendMetric === 'costs' ? COST_A_COLOR : PERIOD_A_COLOR}
                isCount={trendMetric === 'orders'}
                favorableWhenUp={trendMetric !== 'costs'}
              />
            )}

            <div className="h-80">
              <ResponsiveContainer width="100%" height="100%">
                {!compare ? (
                  activeTrendMetric === 'profit' ? (
                    <AreaChart data={overlaySeries} margin={{ top: 10, right: 16, left: 0, bottom: 5 }}>
                      <defs>
                        <linearGradient id="singleProfitGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#059669" stopOpacity={0.28} />
                          <stop offset="95%" stopColor="#059669" stopOpacity={0.02} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                      <XAxis dataKey="slotLabel" tick={{ fontSize: 11, fill: '#64748B' }} />
                      <YAxis tickFormatter={shortPeso} tick={{ fontSize: 11, fill: '#64748B' }} width={64} />
                      <ReferenceLine y={0} stroke="#94A3B8" strokeDasharray="3 3" />
                      <Tooltip content={<ReportTooltip />} />
                      <Area
                        type="monotone"
                        dataKey="primaryProfit"
                        name={`${primary.shortLabel} Net Profit`}
                        stroke="#059669"
                        fill="url(#singleProfitGrad)"
                        strokeWidth={3}
                        dot={{ r: 3 }}
                      />
                    </AreaChart>
                  ) : activeTrendMetric === 'orders' ? (
                    <BarChart data={overlaySeries} margin={{ top: 10, right: 16, left: 0, bottom: 5 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                      <XAxis dataKey="slotLabel" tick={{ fontSize: 11, fill: '#64748B' }} />
                      <YAxis tick={{ fontSize: 11, fill: '#64748B' }} width={40} allowDecimals={false} />
                      <Tooltip content={<ReportTooltip isCount />} />
                      <Bar dataKey="primaryOrders" name={`${primary.shortLabel} Orders`} fill="#2563EB" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  ) : (
                    <ComposedChart data={overlaySeries} margin={{ top: 10, right: 16, left: 0, bottom: 5 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                      <XAxis dataKey="slotLabel" tick={{ fontSize: 11, fill: '#64748B' }} />
                      <YAxis tickFormatter={shortPeso} tick={{ fontSize: 11, fill: '#64748B' }} width={64} />
                      {avgPrimaryMoneyIn > 0 && (
                        <ReferenceLine
                          y={avgPrimaryMoneyIn}
                          stroke="#6366F1"
                          strokeDasharray="4 4"
                          label={{ value: `Avg ${shortPeso(Math.round(avgPrimaryMoneyIn))}`, position: 'insideTopRight', fill: '#4F46E5', fontSize: 10 }}
                        />
                      )}
                      <Tooltip content={<ReportTooltip />} />
                      <Bar
                        dataKey="primaryMoneyIn"
                        name="Money In"
                        fill={PERIOD_A_COLOR}
                        radius={[6, 6, 0, 0]}
                        barSize={activeTimelineBarSize}
                      />
                      <Bar
                        dataKey="primaryCosts"
                        name="Store Costs"
                        fill={COST_A_COLOR}
                        radius={[6, 6, 0, 0]}
                        barSize={activeTimelineBarSize}
                      />
                    </ComposedChart>
                  )
                ) : trendMetric === 'profit' || compareTimelineStyle === 'lines' ? (
                  <LineChart data={overlaySeries} margin={{ top: 10, right: 16, left: 0, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis dataKey="slotLabel" tick={{ fontSize: 11, fill: '#64748B' }} />
                    <YAxis
                      tickFormatter={trendMetric === 'orders' ? undefined : shortPeso}
                      tick={{ fontSize: 11, fill: '#64748B' }}
                      width={trendMetric === 'orders' ? 40 : 64}
                      allowDecimals={trendMetric !== 'orders'}
                    />
                    {trendMetric === 'profit' && <ReferenceLine y={0} stroke="#94A3B8" strokeDasharray="3 3" />}
                    <Tooltip content={<ReportTooltip isCount={trendMetric === 'orders'} favorableWhenUp={trendMetric !== 'costs'} />} />
                    <Line
                      type="monotone"
                      dataKey={
                        trendMetric === 'costs'
                          ? 'primaryCosts'
                          : trendMetric === 'profit'
                          ? 'primaryProfit'
                          : trendMetric === 'orders'
                          ? 'primaryOrders'
                          : 'primaryMoneyIn'
                      }
                      name={`[A] ${primary.shortLabel}`}
                      stroke={trendMetric === 'costs' ? COST_A_COLOR : PERIOD_A_COLOR}
                      strokeWidth={3}
                      dot={{ r: 3 }}
                      activeDot={{ r: 5.5, stroke: '#fff', strokeWidth: 2 }}
                    />
                    <Line
                      type="monotone"
                      dataKey={
                        trendMetric === 'costs'
                          ? 'compareCosts'
                          : trendMetric === 'profit'
                          ? 'compareProfit'
                          : trendMetric === 'orders'
                          ? 'compareOrders'
                          : 'compareMoneyIn'
                      }
                      name={`[B] ${compare.shortLabel}`}
                      stroke={PERIOD_B_STROKE}
                      strokeWidth={2.5}
                      strokeDasharray="6 3"
                      dot={{ r: 2.5 }}
                      activeDot={{ r: 5.5, stroke: '#fff', strokeWidth: 2 }}
                    />
                  </LineChart>
                ) : (
                  <BarChart data={overlaySeries} margin={{ top: 10, right: 16, left: 0, bottom: 5 }} barGap={2}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis dataKey="slotLabel" tick={{ fontSize: 11, fill: '#64748B' }} />
                    <YAxis
                      tickFormatter={trendMetric === 'orders' ? undefined : shortPeso}
                      tick={{ fontSize: 11, fill: '#64748B' }}
                      width={trendMetric === 'orders' ? 40 : 64}
                      allowDecimals={trendMetric !== 'orders'}
                    />
                    <Tooltip content={<ReportTooltip isCount={trendMetric === 'orders'} favorableWhenUp={trendMetric !== 'costs'} />} />
                    <Bar
                      dataKey={
                        trendMetric === 'costs'
                          ? 'primaryCosts'
                          : trendMetric === 'orders'
                          ? 'primaryOrders'
                          : 'primaryMoneyIn'
                      }
                      name={`[A] ${primary.shortLabel}`}
                      fill={trendMetric === 'costs' ? COST_A_COLOR : PERIOD_A_COLOR}
                      radius={[5, 5, 0, 0]}
                      barSize={activeTimelineBarSize}
                    />
                    <Bar
                      dataKey={
                        trendMetric === 'costs'
                          ? 'compareCosts'
                          : trendMetric === 'orders'
                          ? 'compareOrders'
                          : 'compareMoneyIn'
                      }
                      name={`[B] ${compare.shortLabel}`}
                      fill={PERIOD_B_COLOR}
                      radius={[5, 5, 0, 0]}
                      barSize={activeTimelineBarSize}
                    />
                  </BarChart>
                )}
              </ResponsiveContainer>
            </div>
          </div>

          {/* Graph 4 & 5: Rush Hours Heatmap + Period A vs Period B Totals */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
            {/* Heatmap (6 cols when compare ON, 7 cols when OFF) */}
            <div className={cn(compare ? 'xl:col-span-6' : 'xl:col-span-7', 'rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs')}>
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
                                  'h-7 min-w-[24px] rounded-md flex items-center justify-center font-bold tabular-nums cursor-default transition hover:ring-2 hover:ring-indigo-400',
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

            {/* Graph 5: Side-by-Side Comparison (6 cols when compare ON, 5 cols when OFF) */}
            <div className={cn(compare ? 'xl:col-span-6' : 'xl:col-span-5', 'rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs')}>
              <div className="flex items-start justify-between gap-2 mb-2">
                <div>
                  <div className="flex items-center gap-2">
                    <ArrowLeftRight className="h-4 w-4 text-indigo-600" />
                    <h3 className="text-sm font-black text-slate-900">
                      {compare ? 'Period [A] vs Period [B] Key Totals' : 'Key Cashflow Totals'}
                    </h3>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {compare
                      ? `[A] ${primary.branchLabel} (${primary.shortLabel}) vs [B] ${compare.branchLabel} (${compare.shortLabel})`
                      : 'Revenue, Costs, Net Profit, BDO Deposits & Owner Draws'}
                  </p>
                </div>
              </div>

              {compare && (
                <div className="mb-3 flex flex-wrap items-center gap-2 text-[11px]">
                  <span className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 font-bold text-indigo-800">
                    <span className="h-2.5 w-2.5 rounded-sm bg-indigo-600" />
                    [A] {primary.shortLabel}
                  </span>
                  <span className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 font-bold text-amber-800">
                    <span className="h-2.5 w-2.5 rounded-sm bg-amber-500" />
                    [B] {compare.branchId !== primary.branchId ? compare.branchLabel : compare.shortLabel}
                  </span>
                </div>
              )}

              <div className="h-60">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={sideBySideBars} margin={{ top: 8, right: 8, left: 0, bottom: 16 }} barGap={3}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis
                      dataKey="metric"
                      tick={{ fontSize: 10, fill: '#475569' }}
                      interval={0}
                      angle={-14}
                      textAnchor="end"
                      height={44}
                    />
                    <YAxis tickFormatter={shortPeso} tick={{ fontSize: 10, fill: '#64748B' }} width={56} />
                    <Tooltip content={<ReportTooltip />} />
                    <Bar dataKey="primary" name={`[A] ${primary.shortLabel}`} fill={PERIOD_A_COLOR} radius={[5, 5, 0, 0]} />
                    {compare && (
                      <Bar
                        dataKey="compare"
                        name={`[B] ${compare.branchId !== primary.branchId ? compare.branchLabel : compare.shortLabel}`}
                        fill={PERIOD_B_COLOR}
                        radius={[5, 5, 0, 0]}
                      />
                    )}
                  </BarChart>
                </ResponsiveContainer>
              </div>

              {/* Compact A vs B Metric Delta Pills */}
              {compare && (
                <div className="mt-3 pt-3 border-t border-slate-100 grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {[
                    { label: 'Money In', a: primary.moneyIn, b: compare.moneyIn, goodUp: true },
                    { label: 'Store Costs', a: primary.storeCosts, b: compare.storeCosts, goodUp: false },
                    { label: 'Net Profit', a: primary.netProfit, b: compare.netProfit, goodUp: true },
                    { label: 'BDO Sent', a: primary.bankDeposits, b: compare.bankDeposits, goodUp: true },
                  ].map((m) => {
                    const diff = m.a - m.b
                    const pct = Math.abs(m.b) > 0.01 ? Number(((diff / Math.abs(m.b)) * 100).toFixed(0)) : null
                    const isGood = m.goodUp ? diff >= 0 : diff <= 0
                    return (
                      <div key={m.label} className="rounded-xl border border-slate-200/80 bg-slate-50 px-2.5 py-1.5">
                        <p className="text-[10px] font-bold text-slate-500">{m.label}</p>
                        <p className={cn('text-xs font-black tabular-nums mt-0.5', isGood ? 'text-emerald-700' : 'text-rose-700')}>
                          {diff >= 0 ? '+' : '-'}
                          {shortPeso(Math.abs(Math.round(diff)))}
                          {pct !== null && ` (${pct >= 0 ? '+' : ''}${pct}%)`}
                        </p>
                      </div>
                    )
                  })}
                </div>
              )}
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
            {/* Graph 6: Payment Methods (Single Donut OR [A] vs [B] Share Shift) */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
              <div className="flex items-center justify-between gap-2 mb-1">
                <div className="flex items-center gap-2">
                  <CreditCard className="h-4 w-4 text-blue-600" />
                  <h3 className="text-sm font-black text-slate-900">How Customers Paid</h3>
                </div>
                {compare && (
                  <span className="rounded-full bg-indigo-50 border border-indigo-200 px-2 py-0.5 text-[10px] font-bold text-indigo-700">
                    [A] vs [B]
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mb-3">
                {compare ? `Channel share & volume shift vs ${compare.shortLabel}` : 'Cash vs GCash vs Bank Transfer'}
              </p>

              {primary.paymentChannels.length === 0 && (!compare || paymentComparison.length === 0) ? (
                <div className="h-56 flex items-center justify-center text-xs text-slate-400">
                  No payment inflows recorded.
                </div>
              ) : compare ? (
                <div className="space-y-3">
                  <div className="flex items-center gap-3 text-[10px] font-bold pb-1 border-b border-slate-100">
                    <span className="inline-flex items-center gap-1 text-indigo-700">
                      <span className="h-2 w-2 rounded-sm bg-indigo-600" />
                      [A] {primary.shortLabel}
                    </span>
                    <span className="inline-flex items-center gap-1 text-amber-700">
                      <span className="h-2 w-2 rounded-sm bg-amber-500" />
                      [B] {compare.shortLabel}
                    </span>
                  </div>
                  {paymentComparison.map((pc) => (
                    <div key={pc.channel} className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold text-slate-800">{pc.channel}</span>
                        <span
                          className={cn(
                            'rounded-full px-1.5 py-0.5 text-[10px] font-black tabular-nums',
                            pc.diff >= 0 ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
                          )}
                        >
                          {pc.pctDiff >= 0 ? '+' : ''}
                          {pc.pctDiff} pts share
                        </span>
                      </div>
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] font-black text-indigo-700 w-4">[A]</span>
                          <div className="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden">
                            <div className="h-full rounded-full bg-indigo-600" style={{ width: `${pc.primaryPct}%` }} />
                          </div>
                          <span className="text-[11px] font-bold text-slate-900 tabular-nums w-24 text-right">
                            {PHP(pc.primaryAmount)} ({pc.primaryPct}%)
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] font-black text-amber-700 w-4">[B]</span>
                          <div className="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden">
                            <div className="h-full rounded-full bg-amber-500" style={{ width: `${pc.comparePct}%` }} />
                          </div>
                          <span className="text-[11px] font-semibold text-slate-600 tabular-nums w-24 text-right">
                            {PHP(pc.compareAmount)} ({pc.comparePct}%)
                          </span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="relative h-44">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={primary.paymentChannels}
                          dataKey="amount"
                          nameKey="channel"
                          innerRadius={46}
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
                    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-6">
                      <span className="text-[9.5px] font-bold uppercase tracking-wider text-slate-400">Collected</span>
                      <span className="text-sm font-black text-slate-900 tabular-nums">
                        {shortPeso(Math.round(primary.paymentChannels.reduce((s, c) => s + c.amount, 0)))}
                      </span>
                    </div>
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

            {/* Graph 7: Product Category Mix (Single Donut OR [A] vs [B] Shift) */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
              <div className="flex items-center justify-between gap-2 mb-1">
                <div className="flex items-center gap-2">
                  <ShoppingBag className="h-4 w-4 text-amber-600" />
                  <h3 className="text-sm font-black text-slate-900">What Customers Bought</h3>
                </div>
                {compare && (
                  <span className="rounded-full bg-indigo-50 border border-indigo-200 px-2 py-0.5 text-[10px] font-bold text-indigo-700">
                    [A] vs [B]
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mb-3">
                {compare ? `Product demand comparison vs ${compare.shortLabel}` : 'Sales mix across apparel, printing & supplies'}
              </p>

              {primary.salesMix.length === 0 && (!compare || salesMixComparison.length === 0) ? (
                <div className="h-56 flex items-center justify-center text-xs text-slate-400">
                  No categorized sales orders in this period.
                </div>
              ) : compare ? (
                <div className="space-y-3">
                  <div className="flex items-center gap-3 text-[10px] font-bold pb-1 border-b border-slate-100">
                    <span className="inline-flex items-center gap-1 text-indigo-700">
                      <span className="h-2 w-2 rounded-sm bg-indigo-600" />
                      [A] {primary.shortLabel}
                    </span>
                    <span className="inline-flex items-center gap-1 text-amber-700">
                      <span className="h-2 w-2 rounded-sm bg-amber-500" />
                      [B] {compare.shortLabel}
                    </span>
                  </div>
                  {salesMixComparison.map((m) => (
                    <div key={m.category} className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs gap-2">
                        <span className="font-bold text-slate-800 truncate">{m.category}</span>
                        <span
                          className={cn(
                            'shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-black tabular-nums',
                            m.diff >= 0 ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
                          )}
                        >
                          {m.diff >= 0 ? '+' : '-'}
                          {shortPeso(Math.abs(Math.round(m.diff)))}
                        </span>
                      </div>
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] font-black text-indigo-700 w-4">[A]</span>
                          <div className="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden">
                            <div className="h-full rounded-full bg-indigo-600" style={{ width: `${m.primaryPct}%` }} />
                          </div>
                          <span className="text-[11px] font-bold text-slate-900 tabular-nums w-24 text-right">
                            {shortPeso(Math.round(m.primaryAmount))} ({m.primaryPct}%)
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] font-black text-amber-700 w-4">[B]</span>
                          <div className="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden">
                            <div className="h-full rounded-full bg-amber-500" style={{ width: `${m.comparePct}%` }} />
                          </div>
                          <span className="text-[11px] font-semibold text-slate-600 tabular-nums w-24 text-right">
                            {shortPeso(Math.round(m.compareAmount))} ({m.comparePct}%)
                          </span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="relative h-44">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={primary.salesMix}
                          dataKey="amount"
                          nameKey="category"
                          innerRadius={46}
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
                    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-6">
                      <span className="text-[9.5px] font-bold uppercase tracking-wider text-slate-400">Sales Mix</span>
                      <span className="text-sm font-black text-slate-900 tabular-nums">
                        {shortPeso(Math.round(primary.salesMix.reduce((s, m) => s + m.amount, 0)))}
                      </span>
                    </div>
                  </div>
                  <div className="space-y-2">
                    {primary.salesMix.map((m) => (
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
              <div className="flex items-center justify-between gap-2 mb-1">
                <div className="flex items-center gap-2">
                  {hasMonthlyWeeks ? (
                    <CalendarRange className="h-4 w-4 text-violet-600" />
                  ) : (
                    <Truck className="h-4 w-4 text-violet-600" />
                  )}
                  <h3 className="text-sm font-black text-slate-900">
                    {hasMonthlyWeeks ? 'Week-by-Week Monthly Pace' : 'Walk-In vs Pickup vs Delivery'}
                  </h3>
                </div>
                {compare && hasMonthlyWeeks && (
                  <span className="rounded-full bg-indigo-50 border border-indigo-200 px-2 py-0.5 text-[10px] font-bold text-indigo-700">
                    [A] vs [B]
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mb-3">
                {hasMonthlyWeeks
                  ? compare
                    ? `Weekly Money In comparison (${primary.shortLabel} vs ${compare.shortLabel})`
                    : 'Weekly contribution toward monthly profit target'
                  : 'Order channels and 6-vehicle delivery dispatch stats'}
              </p>

              {hasMonthlyWeeks && primary.weeklyRollup ? (
                <div className="space-y-3">
                  <div className="h-44">
                    <ResponsiveContainer width="100%" height="100%">
                      {compare ? (
                        <BarChart data={weeklyComparison} margin={{ top: 5, right: 5, left: 0, bottom: 5 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                          <XAxis dataKey="slotKey" tick={{ fontSize: 11, fill: '#475569' }} />
                          <YAxis tickFormatter={shortPeso} tick={{ fontSize: 10, fill: '#64748B' }} width={52} />
                          <Tooltip content={<ReportTooltip />} />
                          <Bar dataKey="primaryMoneyIn" name={`[A] ${primary.shortLabel}`} fill={PERIOD_A_COLOR} radius={[5, 5, 0, 0]} />
                          <Bar dataKey="compareMoneyIn" name={`[B] ${compare.shortLabel}`} fill={PERIOD_B_COLOR} radius={[5, 5, 0, 0]} />
                        </BarChart>
                      ) : (
                        <BarChart data={primary.weeklyRollup} margin={{ top: 5, right: 5, left: 0, bottom: 5 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                          <XAxis dataKey="slotKey" tick={{ fontSize: 11, fill: '#475569' }} />
                          <YAxis tickFormatter={shortPeso} tick={{ fontSize: 10, fill: '#64748B' }} width={52} />
                          <Tooltip content={<ReportTooltip />} />
                          <Bar dataKey="moneyIn" name="Money In" fill={PERIOD_A_COLOR} radius={[5, 5, 0, 0]} />
                          <Bar dataKey="storeCosts" name="Costs" fill={COST_A_COLOR} radius={[5, 5, 0, 0]} />
                        </BarChart>
                      )}
                    </ResponsiveContainer>
                  </div>
                  <div className="space-y-1.5">
                    {compare
                      ? weeklyComparison.map((w) => {
                          const wDiff = w.primaryMoneyIn - w.compareMoneyIn
                          return (
                            <div key={w.slotKey} className="flex items-center justify-between text-xs py-0.5">
                              <span className="font-semibold text-slate-700">
                                {w.slotKey} ({w.primaryOrders} vs {w.compareOrders} ord)
                              </span>
                              <span className="font-bold text-slate-900 tabular-nums">
                                {PHP(w.primaryMoneyIn)} ·{' '}
                                <span className={wDiff >= 0 ? 'text-emerald-700' : 'text-rose-700'}>
                                  {wDiff >= 0 ? '+' : '-'}
                                  {shortPeso(Math.abs(Math.round(wDiff)))}
                                </span>
                              </span>
                            </div>
                          )
                        })
                      : primary.weeklyRollup.map((w) => (
                          <div key={w.slotKey} className="flex items-center justify-between text-xs py-0.5">
                            <span className="font-semibold text-slate-700">
                              {w.slotKey} ({w.ordersCount} orders)
                            </span>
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
                  <BarChart data={top8Items} layout="vertical" margin={{ top: 4, right: 76, left: 10, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                    <XAxis type="number" tickFormatter={shortPeso} tick={{ fontSize: 11, fill: '#64748B' }} />
                    <YAxis type="category" dataKey="name" width={175} tick={{ fontSize: 11, fill: '#334155', fontWeight: 600 }} />
                    <Tooltip content={<ReportTooltip />} />
                    <Bar
                      dataKey="revenue"
                      name="Revenue"
                      fill={PERIOD_A_COLOR}
                      barSize={18}
                      radius={[0, 6, 6, 0]}
                      background={{ fill: '#F8FAFC', radius: 6 }}
                    >
                      <LabelList
                        dataKey="revenue"
                        position="right"
                        formatter={(v: unknown) => {
                          const amt = Number(v) || 0
                          return amt > 0 ? shortPeso(Math.round(amt)) : ''
                        }}
                        style={{ fontSize: 10, fontWeight: 700, fill: '#334155' }}
                      />
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </>
      )}

      {/* ════════════════════════════════════════════════════════════════════ */}
      {/* SECTION D: EXPENSE BREAKDOWN · AR AGING · SHIFT Z-READ ACCURACY     */}
      {/* ════════════════════════════════════════════════════════════════════ */}
      {showSection('costs_risk') && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
            {/* Graph 10: Expense Categories Comparison (7 cols) */}
            <div className="xl:col-span-7 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
              <div className="flex flex-wrap items-start justify-between gap-2 mb-1">
                <div>
                  <div className="flex items-center gap-2">
                    <PieIcon className="h-4 w-4 text-rose-600" />
                    <h3 className="text-sm font-black text-slate-900">Where the Store Money Went (Costs Breakdown)</h3>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {compare
                      ? `Strict 2-color comparison: [A] Crimson (${primary.shortLabel}) on top vs [B] Amber (${compare.shortLabel}) below`
                      : 'True store expenses (excludes BDO bank deposits & owner draws)'}
                  </p>
                </div>
                {!compare && topCategories[0] && (
                  <span className="rounded-full bg-rose-50 border border-rose-200 px-2.5 py-0.5 text-[11px] font-bold text-rose-800">
                    Top: {topCategories[0].category} ({topCategories[0].pctShare}%)
                  </span>
                )}
              </div>

              {compare && (
                <CompareLegendStrip
                  labelA={primary.shortLabel}
                  valA={primary.storeCosts}
                  labelB={compare.shortLabel}
                  valB={compare.storeCosts}
                  colorA={COST_A_COLOR}
                  favorableWhenUp={false}
                />
              )}

              {topCategories.length === 0 ? (
                <div className="h-72 flex items-center justify-center text-xs text-slate-400">
                  No store expenses recorded in this period.
                </div>
              ) : (
                <>
                  <div className="h-80">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={topCategories}
                        layout="vertical"
                        margin={{ top: 4, right: compare ? 74 : 104, left: 6, bottom: 4 }}
                        barGap={4}
                        barCategoryGap="24%"
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                        <XAxis type="number" tickFormatter={shortPeso} tick={{ fontSize: 11, fill: '#64748B' }} />
                        <YAxis type="category" dataKey="category" width={160} tick={{ fontSize: 10.5, fill: '#334155', fontWeight: 600 }} />
                        <Tooltip content={<ReportTooltip favorableWhenUp={false} />} />
                        <Bar
                          dataKey="primaryAmount"
                          name={`[A] ${primary.shortLabel}`}
                          fill={COST_A_COLOR}
                          radius={[0, 6, 6, 0]}
                          barSize={compare ? 10 : 18}
                          background={{ fill: '#F8FAFC', radius: 6 }}
                        >
                          {!compare &&
                            topCategories.map((entry, idx) => (
                              <Cell key={idx} fill={entry.catColor} />
                            ))}
                          <LabelList
                            dataKey="primaryAmount"
                            position="right"
                            formatter={(v: unknown) => {
                              const amt = Number(v) || 0
                              if (amt <= 0) return ''
                              if (compare) return shortPeso(Math.round(amt))
                              const pct = primary.storeCosts > 0 ? Math.round((amt / primary.storeCosts) * 100) : 0
                              return `${shortPeso(Math.round(amt))} (${pct}%)`
                            }}
                            style={{ fontSize: compare ? 9.5 : 10, fontWeight: 700, fill: compare ? COST_A_COLOR : '#334155' }}
                          />
                        </Bar>
                        {compare && (
                          <Bar
                            dataKey="compareAmount"
                            name={`[B] ${compare.shortLabel}`}
                            fill={PERIOD_B_COLOR}
                            radius={[0, 6, 6, 0]}
                            barSize={10}
                          >
                            <LabelList
                              dataKey="compareAmount"
                              position="right"
                              formatter={(v: unknown) => {
                                const amt = Number(v) || 0
                                return amt > 0 ? shortPeso(Math.round(amt)) : ''
                              }}
                              style={{ fontSize: 9.5, fontWeight: 700, fill: PERIOD_B_STROKE }}
                            />
                          </Bar>
                        )}
                      </BarChart>
                    </ResponsiveContainer>
                  </div>

                  {/* Top Category Shifts Summary in Compare Mode */}
                  {compare && topCostMovers.length > 0 && (
                    <div className="mt-3 pt-3 border-t border-slate-100 grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {topCostMovers.map((c) => {
                        const saved = c.diff <= 0
                        return (
                          <div key={c.category} className="rounded-xl border border-slate-200/80 bg-slate-50 px-2.5 py-1.5">
                            <p className="text-[10px] font-bold text-slate-500 truncate" title={c.category}>
                              {c.category}
                            </p>
                            <p className={cn('text-xs font-black tabular-nums mt-0.5', saved ? 'text-emerald-700' : 'text-rose-700')}>
                              {c.diff >= 0 ? '▲ +' : '▼ -'}
                              {shortPeso(Math.abs(Math.round(c.diff)))}
                            </p>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Graph 11: Unpaid Customer Balances (AR Aging) (5 cols) */}
            <div className="xl:col-span-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs flex flex-col justify-between">
              <div>
                <div className="flex items-start justify-between gap-2 mb-1">
                  <div className="flex items-center gap-2">
                    <AlertCircle className="h-4 w-4 text-amber-600" />
                    <h3 className="text-sm font-black text-slate-900">Unpaid Balances Age (Open AR)</h3>
                  </div>
                  <span className="rounded-full bg-amber-50 border border-amber-200 px-2.5 py-0.5 text-[11px] font-bold text-amber-800 tabular-nums">
                    {cashPosition.openArCount} open invoices
                  </span>
                </div>
                <p className="text-xs text-slate-500 mb-3">
                  Collectible balances across store accounts: <strong>{PHP(cashPosition.openArTotal)}</strong>
                </p>
              </div>

              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={cashPosition.arAgingBuckets} margin={{ top: 26, right: 8, left: 0, bottom: 16 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis dataKey="bucket" tick={{ fontSize: 10.5, fill: '#475569' }} interval={0} />
                    <YAxis tickFormatter={shortPeso} tick={{ fontSize: 10, fill: '#64748B' }} width={52} />
                    <Tooltip content={<ReportTooltip />} />
                    <Bar
                      dataKey="amount"
                      name="Unpaid AR"
                      radius={[6, 6, 0, 0]}
                      barSize={38}
                      background={{ fill: '#F8FAFC', radius: 6 }}
                    >
                      {cashPosition.arAgingBuckets.map((entry, idx) => (
                        <Cell key={idx} fill={entry.fill} />
                      ))}
                      <LabelList
                        dataKey="amount"
                        position="top"
                        formatter={(v: unknown) => {
                          const amt = Number(v) || 0
                          return amt > 0 ? shortPeso(Math.round(amt)) : ''
                        }}
                        style={{ fontSize: 10, fontWeight: 700, fill: '#334155' }}
                      />
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>

              <div className="mt-3 pt-3 border-t border-slate-100 grid grid-cols-4 gap-1.5 text-center">
                {cashPosition.arAgingBuckets.map((b) => (
                  <div key={b.bucket} className="rounded-lg bg-slate-50 px-2 py-1">
                    <p className="text-[9px] font-bold text-slate-500 truncate">{b.bucket}</p>
                    <p className="text-[11px] font-black text-slate-900 tabular-nums">{b.count} inv</p>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Graph 12: Shift Drawer Closing Cash & Over/Short Accuracy (Full Width) */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
            <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
              <div>
                <div className="flex items-center gap-2">
                  <Scale className="h-4 w-4 text-teal-600" />
                  <h3 className="text-sm font-black text-slate-900">Shift Drawer Closing Cash &amp; Over / Short (Z-Read)</h3>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  {zReadMode === 'closing'
                    ? compare
                      ? `End-of-shift physical till cash compared across all shifts: [A] ${primary.shortLabel} vs [B] ${compare.shortLabel}`
                      : `Daily end-of-shift verified physical cash kept inside register drawer (${primary.shiftCount} shifts)`
                    : 'Daily register count Over / Short variance vs expected Z-Read balance'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 print:hidden">
                <span
                  className={cn(
                    'inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-bold',
                    !hasAnyZVariance
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : 'border-amber-200 bg-amber-50 text-amber-800'
                  )}
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {!hasAnyZVariance
                    ? `100% Balanced · ${primary.shiftCount}/${primary.shiftCount} Shifts Exact (₱0.00)`
                    : `${primary.shiftCount} shifts · Net ${PHP_DEC(primary.shiftVarianceTotal)}`}
                </span>

                <div className="inline-flex rounded-xl bg-slate-100 p-1">
                  {[
                    { id: 'closing', label: 'Daily Closing Cash' },
                    { id: 'variance', label: 'Over / Short Diff' },
                  ].map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setZReadMode(m.id as ZReadMode)}
                      className={cn(
                        'rounded-lg px-2.5 py-1 text-xs font-bold transition',
                        zReadMode === m.id
                          ? 'bg-white text-indigo-700 shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      )}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {compare && (
              <CompareLegendStrip
                labelA={`${primary.shortLabel} ${zReadMode === 'closing' ? 'Period-End Till' : 'Net Diff'}`}
                valA={zReadMode === 'closing' ? primary.closingCash : primary.shiftVarianceTotal}
                labelB={`${compare.shortLabel} ${zReadMode === 'closing' ? 'Period-End Till' : 'Net Diff'}`}
                valB={zReadMode === 'closing' ? compare.closingCash : compare.shiftVarianceTotal}
              />
            )}

            {zReadSeries.length === 0 ? (
              <div className="h-60 flex items-center justify-center text-xs text-slate-400 text-center px-3">
                No shift Z-Read closings recorded inside this period.
              </div>
            ) : (
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  {zReadMode === 'closing' ? (
                    <BarChart data={zReadSeries} margin={{ top: 26, right: 12, left: 0, bottom: 8 }} barGap={3}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                      <XAxis dataKey="slotLabel" tick={{ fontSize: 10, fill: '#475569' }} />
                      <YAxis tickFormatter={shortPeso} tick={{ fontSize: 10, fill: '#64748B' }} width={56} />
                      <Tooltip content={<ReportTooltip />} />
                      <Bar
                        dataKey="aClosing"
                        name={`[A] ${primary.shortLabel} Closing Cash`}
                        fill={PERIOD_A_COLOR}
                        radius={[5, 5, 0, 0]}
                        barSize={compare ? 10 : 18}
                        background={!compare ? { fill: '#F8FAFC', radius: 5 } : undefined}
                      >
                        {!compare && zReadSeries.length <= 14 && (
                          <LabelList
                            dataKey="aClosing"
                            position="top"
                            formatter={(v: unknown) => {
                              const amt = Number(v) || 0
                              return amt > 0 ? shortPeso(Math.round(amt)) : ''
                            }}
                            style={{ fontSize: 9.5, fontWeight: 700, fill: '#334155' }}
                          />
                        )}
                      </Bar>
                      {compare && (
                        <Bar
                          dataKey="bClosing"
                          name={`[B] ${compare.shortLabel} Closing Cash`}
                          fill={PERIOD_B_COLOR}
                          radius={[5, 5, 0, 0]}
                          barSize={10}
                        />
                      )}
                    </BarChart>
                  ) : (
                    <BarChart data={zReadSeries} margin={{ top: 18, right: 12, left: 0, bottom: 8 }} barGap={3}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                      <XAxis dataKey="slotLabel" tick={{ fontSize: 10, fill: '#475569' }} />
                      <YAxis
                        tickFormatter={shortPeso}
                        tick={{ fontSize: 10, fill: '#64748B' }}
                        width={56}
                        domain={hasAnyZVariance ? ['auto', 'auto'] : [-100, 100]}
                      />
                      <ReferenceLine y={0} stroke="#64748B" strokeWidth={1.5} />
                      <Tooltip content={<ReportTooltip />} />
                      <Bar
                        dataKey="aVariance"
                        name={`[A] ${primary.shortLabel} Over/Short`}
                        fill={PERIOD_A_COLOR}
                        radius={[4, 4, 0, 0]}
                        barSize={compare ? 10 : 16}
                      >
                        {!compare &&
                          zReadSeries.map((entry, idx) => (
                            <Cell key={idx} fill={entry.aVariance >= 0 ? '#10B981' : '#E11D48'} />
                          ))}
                      </Bar>
                      {compare && (
                        <Bar
                          dataKey="bVariance"
                          name={`[B] ${compare.shortLabel} Over/Short`}
                          fill={PERIOD_B_COLOR}
                          radius={[4, 4, 0, 0]}
                          barSize={10}
                        />
                      )}
                    </BarChart>
                  )}
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
