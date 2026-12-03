'use client'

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
  LabelList,
} from 'recharts'
import {
  TrendingUp,
  TrendingDown,
  Wallet,
  PieChart as PieIcon,
  Clock,
  CalendarDays,
  Scale,
  Landmark,
  AlertCircle,
  CreditCard,
  ShoppingBag,
  Sparkles,
} from 'lucide-react'
import type { MonthlyCashflowAnalytics } from '@/lib/cashflow/analytics'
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

interface CustomTooltipProps {
  active?: boolean
  payload?: Array<{
    name?: string
    value?: number
    color?: string
    dataKey?: string
    payload?: Record<string, unknown>
  }>
  label?: string
}

function PesoTooltip({ active, payload, label }: CustomTooltipProps) {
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
                {PHP_DEC(Number(entry.value) || 0)}
              </span>
            </div>
          ))}
      </div>
    </div>
  )
}

function WaterfallTooltip({ active, payload, label }: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) return null
  const row = payload[0]?.payload as { amount?: number; displayValue?: number; isSummary?: boolean } | undefined
  if (!row) return null
  return (
    <div className="rounded-xl border border-slate-200 bg-white/95 backdrop-blur-md p-3 shadow-xl text-xs">
      <p className="font-bold text-slate-900 mb-1">{label}</p>
      <p className="text-slate-600">
        {row.isSummary ? 'Running Total:' : 'Cash Movement:'}{' '}
        <span
          className={cn(
            'font-extrabold tabular-nums',
            (row.amount || 0) >= 0 ? 'text-emerald-700' : 'text-rose-700'
          )}
        >
          {(row.amount || 0) >= 0 && !row.isSummary ? '+' : ''}
          {PHP_DEC(Number(row.amount) || 0)}
        </span>
      </p>
      {!row.isSummary && (
        <p className="text-[11px] text-slate-500 mt-0.5">
          Balance After: <span className="font-semibold text-slate-800">{PHP_DEC(Number(row.displayValue) || 0)}</span>
        </p>
      )}
    </div>
  )
}

interface ChartCardProps {
  title: string
  subtitle: string
  badge?: string
  icon: React.ComponentType<{ className?: string }>
  children: React.ReactNode
  className?: string
  footer?: React.ReactNode
}

function ChartCard({ title, subtitle, badge, icon: Icon, children, className, footer }: ChartCardProps) {
  return (
    <div className={cn('rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-2xs flex flex-col', className)}>
      <div className="flex items-start justify-between gap-2 mb-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 border border-indigo-100">
            <Icon className="h-4.5 w-4.5" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-extrabold text-slate-900 truncate">{title}</h3>
            <p className="text-[11px] text-slate-500 truncate">{subtitle}</p>
          </div>
        </div>
        {badge && (
          <span className="shrink-0 rounded-full bg-slate-100 border border-slate-200 px-2.5 py-0.5 text-[10px] font-bold text-slate-700">
            {badge}
          </span>
        )}
      </div>
      <div className="flex-1 min-h-[250px] w-full">{children}</div>
      {footer && <div className="mt-3 pt-3 border-t border-slate-100">{footer}</div>}
    </div>
  )
}

export default function CashflowChartsSuite({
  analytics,
  mode = 'full',
}: {
  analytics: MonthlyCashflowAnalytics
  mode?: 'full' | 'dashboard' | 'cash' | 'financials'
}) {
  const {
    kpis,
    waterfallData,
    dailySeries,
    monthlyTrendSeries,
    expenseBreakdown,
    salesMixData,
    hourlyData,
    weekdayData,
    containerLiquidityData,
    arAgingData,
    shiftVarianceData,
    paymentChannelData,
    periodLabel,
  } = analytics

  const showAll = mode === 'full'
  const showWaterfall = showAll || mode === 'financials' || mode === 'cash'
  const showDailyCombo = showAll || mode === 'cash' || mode === 'dashboard'
  const showMonthlyTrend = showAll || mode === 'financials' || mode === 'dashboard'
  const showExpenseDonut = showAll || mode === 'financials'
  const showSalesMix = showAll || mode === 'dashboard' || mode === 'financials'
  const showPeakHours = showAll || mode === 'dashboard'
  const showContainers = showAll || mode === 'cash'
  const showArAging = showAll || mode === 'financials' || mode === 'dashboard'
  const showShiftVariance = showAll || mode === 'cash'
  const showChannels = showAll || mode === 'financials' || mode === 'cash'

  return (
    <div className="space-y-5">
      {/* Row 1: Plain-English Cashflow Clarity Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-800">
              Store Cash Inflows
            </span>
            <TrendingUp className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="text-xl sm:text-2xl font-black text-slate-900 mt-1.5 tabular-nums">
            {PHP_DEC(kpis.storeRevenue)}
          </p>
          <p className="text-[11px] text-emerald-700 mt-1 font-medium">
            {kpis.validOrderCount} receipts · Avg {PHP(kpis.avgTicket)}
            {kpis.momRevenueDeltaPct !== null && (
              <span className="ml-1 font-bold">
                ({kpis.momRevenueDeltaPct >= 0 ? '+' : ''}{kpis.momRevenueDeltaPct.toFixed(1)}% MoM)
              </span>
            )}
          </p>
        </div>

        <div className="rounded-2xl border border-rose-200 bg-rose-50/50 p-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-rose-800">
              True Operating Costs
            </span>
            <TrendingDown className="h-4 w-4 text-rose-600" />
          </div>
          <p className="text-xl sm:text-2xl font-black text-slate-900 mt-1.5 tabular-nums">
            {PHP_DEC(kpis.trueOperatingOutflows)}
          </p>
          <p className="text-[11px] text-rose-700 mt-1 font-medium">
            Excludes BDO deposits &amp; owner draws
          </p>
        </div>

        <div className="rounded-2xl border border-indigo-200 bg-indigo-50/60 p-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-800">
              Net Operating Surplus
            </span>
            <Sparkles className="h-4 w-4 text-indigo-600" />
          </div>
          <p
            className={cn(
              'text-xl sm:text-2xl font-black mt-1.5 tabular-nums',
              kpis.netOperatingProfit >= 0 ? 'text-indigo-900' : 'text-rose-700'
            )}
          >
            {kpis.netOperatingProfit >= 0 ? '+' : ''}
            {PHP_DEC(kpis.netOperatingProfit)}
          </p>
          <p className="text-[11px] text-indigo-700 mt-1 font-semibold">
            {kpis.operatingMarginPct}% real store cash margin
          </p>
        </div>

        <div className="rounded-2xl border border-violet-200 bg-violet-50/50 p-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-violet-800">
              Banked &amp; Owner Draws
            </span>
            <Landmark className="h-4 w-4 text-violet-600" />
          </div>
          <p className="text-xl sm:text-2xl font-black text-slate-900 mt-1.5 tabular-nums">
            {PHP_DEC(kpis.bankNetOut + kpis.ownerDraws)}
          </p>
          <p className="text-[11px] text-violet-700 mt-1 font-medium truncate">
            BDO Net {PHP(kpis.bankNetOut)} · Draws {PHP(kpis.ownerDraws)}
          </p>
        </div>
      </div>

      {/* Main Chart Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        {/* 1. Monthly Cashflow Waterfall */}
        {showWaterfall && (
          <ChartCard
            title="1. Monthly Cashflow Waterfall"
            subtitle={`Where cash started, how much the store earned, where costs went, and closing cash (${periodLabel})`}
            badge="Waterfall"
            icon={Wallet}
            className="xl:col-span-2"
            footer={
              <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
                <span className="inline-flex items-center gap-1.5 font-semibold text-indigo-700 bg-indigo-50 px-2.5 py-1 rounded-full">
                  Store Surplus = Revenue - Operating Costs (not distorted by Bank Deposits or Owner Draws)
                </span>
                <span className="inline-flex items-center gap-1.5 font-semibold text-indigo-700">
                  <span className="h-2.5 w-2.5 rounded-sm border border-dashed border-indigo-300 bg-indigo-500/10" />
                  Base Cushion = Remaining Cash Floor
                </span>
                <span>
                  BDO Deposited: <strong>{PHP_DEC(kpis.bankDepositsOut)}</strong> · Bank Withdrawn:{' '}
                  <strong>{PHP_DEC(kpis.bankWithdrawalsIn)}</strong> · Owner Draws:{' '}
                  <strong>{PHP_DEC(kpis.ownerDraws)}</strong>
                </span>
              </div>
            }
          >
            <div className="h-[290px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={waterfallData} margin={{ top: 26, right: 16, left: 6, bottom: 12 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <ReferenceLine y={0} stroke="#CBD5E1" />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569', fontWeight: 600 }} interval={0} angle={-12} textAnchor="end" height={48} />
                  <YAxis tickFormatter={shortPeso} tick={{ fontSize: 11, fill: '#64748B' }} />
                  <Tooltip content={<WaterfallTooltip />} />
                  <Bar dataKey="offset" stackId="wf" radius={[4, 4, 0, 0]} isAnimationActive={false}>
                    {waterfallData.map((entry, idx) => (
                      <Cell
                        key={`wf-base-${idx}`}
                        fill={!entry.isSummary && entry.offset > 0 ? 'rgba(99, 102, 241, 0.08)' : 'transparent'}
                        stroke={!entry.isSummary && entry.offset > 0 ? '#C7D2FE' : 'none'}
                        strokeDasharray={!entry.isSummary && entry.offset > 0 ? '3 3' : undefined}
                      />
                    ))}
                  </Bar>
                  <Bar dataKey="barSize" stackId="wf" radius={[6, 6, 6, 6]} minPointSize={5}>
                    {waterfallData.map((entry, idx) => (
                      <Cell key={`wf-step-${idx}`} fill={entry.stepColor} />
                    ))}
                    <LabelList
                      dataKey="amount"
                      position="top"
                      formatter={(v: unknown) => {
                        const num = Number(v) || 0
                        if (Math.abs(num) < 100) return ''
                        return shortPeso(Math.round(num))
                      }}
                      style={{ fontSize: 10, fontWeight: 700, fill: '#334155' }}
                    />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </ChartCard>
        )}

        {/* 2. Daily Cash Inflows vs Operating Outflows + Running Balance */}
        {showDailyCombo && (
          <ChartCard
            title="2. Daily Cash In vs. Out & Register Balance"
            subtitle={`Day-by-day inflows, operating payouts, and ending drawer balance (${periodLabel})`}
            badge={`${dailySeries.length} Days`}
            icon={TrendingUp}
          >
            <div className="h-[280px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={dailySeries} margin={{ top: 10, right: 12, left: 0, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="dayLabel" tick={{ fontSize: 11, fill: '#64748B' }} />
                  <YAxis yAxisId="left" tickFormatter={shortPeso} tick={{ fontSize: 11, fill: '#64748B' }} />
                  <YAxis yAxisId="right" orientation="right" tickFormatter={shortPeso} tick={{ fontSize: 11, fill: '#4F46E5' }} />
                  <Tooltip content={<PesoTooltip />} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar yAxisId="left" dataKey="inflows" name="POS & Cash In" fill="#10B981" radius={[4, 4, 0, 0]} />
                  <Bar yAxisId="left" dataKey="operatingOutflows" name="Operating Payouts" fill="#F43F5E" radius={[4, 4, 0, 0]} />
                  <Line yAxisId="right" type="monotone" dataKey="runningCash" name="Register Balance" stroke="#4F46E5" strokeWidth={2.5} dot={{ r: 2.5 }} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </ChartCard>
        )}

        {/* 3. Multi-Month Cashflow Comparison */}
        {showMonthlyTrend && (
          <ChartCard
            title="3. Monthly Performance Trend (Up to 12 Months)"
            subtitle="Compare Revenue, Store Expenses, Net Profit, and Owner Draws month over month"
            badge="Monthly Trend"
            icon={CalendarDays}
          >
            <div className="h-[280px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={monthlyTrendSeries} margin={{ top: 10, right: 12, left: 0, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#475569', fontWeight: 600 }} />
                  <YAxis tickFormatter={shortPeso} tick={{ fontSize: 11, fill: '#64748B' }} />
                  <Tooltip content={<PesoTooltip />} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <ReferenceLine y={0} stroke="#CBD5E1" />
                  <Bar dataKey="revenue" name="Store Revenue" fill="#10B981" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="operatingExpenses" name="Operating Costs" fill="#F43F5E" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="netOperatingProfit" name="Net Store Profit" fill="#4F46E5" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="ownerDraws" name="Owner Draws" fill="#8B5CF6" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </ChartCard>
        )}

        {/* 4. Complete Expense Category Breakdown */}
        {showExpenseDonut && (
          <ChartCard
            title="4. Store Operating Costs by Category"
            subtitle="All expense categories (Payroll, Incentives, Sewers, Courier SF, Supplies)"
            badge={`${expenseBreakdown.length} Categories`}
            icon={PieIcon}
          >
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 h-full items-center">
              <div className="relative h-[230px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={expenseBreakdown}
                      dataKey="amount"
                      nameKey="category"
                      innerRadius={52}
                      outerRadius={86}
                      paddingAngle={2}
                    >
                      {expenseBreakdown.map((entry, idx) => (
                        <Cell key={idx} fill={entry.fill} />
                      ))}
                    </Pie>
                    <Tooltip content={<PesoTooltip />} />
                  </PieChart>
                </ResponsiveContainer>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-6">
                  <span className="text-[9.5px] font-bold uppercase tracking-wider text-slate-400">Expenses</span>
                  <span className="text-sm font-black text-slate-900 tabular-nums">
                    {shortPeso(Math.round(expenseBreakdown.reduce((s, e) => s + e.amount, 0)))}
                  </span>
                </div>
              </div>
              <div className="space-y-2 max-h-[245px] overflow-y-auto pr-1">
                {expenseBreakdown.length === 0 ? (
                  <p className="text-xs text-slate-400 text-center py-8">No operating outflows in this period.</p>
                ) : (
                  expenseBreakdown.map((item) => (
                    <div key={item.category} className="space-y-0.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="flex items-center gap-1.5 font-semibold text-slate-700 truncate pr-2">
                          <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: item.fill }} />
                          <span className="truncate">{item.category}</span>
                        </span>
                        <span className="font-bold text-slate-900 tabular-nums shrink-0">
                          {PHP(item.amount)} ({item.pct.toFixed(1)}%)
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all"
                          style={{ width: `${Math.max(2, item.pct)}%`, backgroundColor: item.fill }}
                        />
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </ChartCard>
        )}

        {/* 5. POS Sales Mix by Category */}
        {showSalesMix && (
          <ChartCard
            title="5. Sales Mix by Product Line & Downpayments"
            subtitle="Which items drive your store cash (Polydex, Apparel, KYO Vinyl, Sublimation, DP)"
            badge={PHP(kpis.storeRevenue)}
            icon={ShoppingBag}
          >
            <div className="h-[260px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={salesMixData} layout="vertical" margin={{ top: 6, right: 88, left: 10, bottom: 6 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                  <XAxis type="number" tickFormatter={shortPeso} tick={{ fontSize: 11, fill: '#64748B' }} />
                  <YAxis type="category" dataKey="name" width={132} tick={{ fontSize: 11, fill: '#334155', fontWeight: 600 }} />
                  <Tooltip content={<PesoTooltip />} />
                  <Bar
                    dataKey="amount"
                    name="Sales Volume"
                    barSize={18}
                    radius={[0, 6, 6, 0]}
                    background={{ fill: '#F8FAFC', radius: 6 }}
                  >
                    {salesMixData.map((entry, idx) => (
                      <Cell key={idx} fill={entry.fill} />
                    ))}
                    <LabelList
                      dataKey="amount"
                      position="right"
                      formatter={(v: unknown) => shortPeso(Math.round(Number(v) || 0))}
                      style={{ fontSize: 10, fontWeight: 700, fill: '#334155' }}
                    />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </ChartCard>
        )}

        {/* 6. Hourly & Day-of-Week Activity */}
        {showPeakHours && (
          <ChartCard
            title="6. Peak Sales Hours & Busiest Days"
            subtitle="Spot afternoon surges to time Safe Drops & cashier shift handoffs"
            badge="Traffic Insights"
            icon={Clock}
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 h-[260px]">
              <div className="h-full w-full">
                <p className="text-[10px] font-bold uppercase text-slate-400 mb-1">By Hour of Day</p>
                <div className="h-[230px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={hourlyData} margin={{ top: 5, right: 8, left: -12, bottom: 0 }}>
                      <defs>
                        <linearGradient id="hourlyGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#4F46E5" stopOpacity={0.35} />
                          <stop offset="95%" stopColor="#4F46E5" stopOpacity={0.03} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                      <XAxis dataKey="hour" tick={{ fontSize: 10, fill: '#64748B' }} interval={1} />
                      <YAxis tickFormatter={shortPeso} tick={{ fontSize: 10, fill: '#64748B' }} />
                      <Tooltip content={<PesoTooltip />} />
                      <Area type="monotone" dataKey="amount" name="Hourly Sales" stroke="#4F46E5" strokeWidth={2} fill="url(#hourlyGrad)" />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>
              <div className="h-full w-full">
                <p className="text-[10px] font-bold uppercase text-slate-400 mb-1">By Day of Week</p>
                <div className="h-[230px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={weekdayData} margin={{ top: 18, right: 8, left: -12, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                      <XAxis dataKey="day" tick={{ fontSize: 10, fill: '#475569', fontWeight: 600 }} />
                      <YAxis tickFormatter={shortPeso} tick={{ fontSize: 10, fill: '#64748B' }} />
                      <Tooltip content={<PesoTooltip />} />
                      <Bar
                        dataKey="amount"
                        name="Weekday Sales"
                        fill="#0D9488"
                        radius={[5, 5, 0, 0]}
                        background={{ fill: '#F8FAFC', radius: 5 }}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          </ChartCard>
        )}

        {/* 7. Container Liquidity by Branch */}
        {showContainers && (
          <ChartCard
            title="7. Where Your Money Sits (Containers & Branches)"
            subtitle="Live cash balances split across POS Drawers, Safes, Vaults, Banks & GCash"
            badge={PHP_DEC(kpis.totalLiquidCash)}
            icon={Landmark}
          >
            <div className="h-[260px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={containerLiquidityData} margin={{ top: 10, right: 12, left: 0, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="typeLabel" tick={{ fontSize: 10, fill: '#475569', fontWeight: 600 }} />
                  <YAxis tickFormatter={shortPeso} tick={{ fontSize: 11, fill: '#64748B' }} />
                  <Tooltip content={<PesoTooltip />} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="dagupan" name="Dagupan Main" stackId="br" fill="#4F46E5" radius={[0, 0, 0, 0]} />
                  <Bar dataKey="manila" name="Manila Hub" stackId="br" fill="#06B6D4" radius={[5, 5, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </ChartCard>
        )}

        {/* 8. AR & Downpayment Aging */}
        {showArAging && (
          <ChartCard
            title="8. Unpaid Client Balances & Overdue Aging"
            subtitle="Open downpayment & pickup/delivery balances waiting to be collected"
            badge={`${kpis.unpaidOrderCount} Open · ${PHP(kpis.accountsReceivable)}`}
            icon={AlertCircle}
          >
            <div className="h-[260px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={arAgingData} margin={{ top: 24, right: 16, left: 0, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="bucket" tick={{ fontSize: 11, fill: '#475569', fontWeight: 600 }} />
                  <YAxis tickFormatter={shortPeso} tick={{ fontSize: 11, fill: '#64748B' }} />
                  <Tooltip content={<PesoTooltip />} />
                  <Bar
                    dataKey="amount"
                    name="Balance Due"
                    barSize={38}
                    radius={[6, 6, 0, 0]}
                    background={{ fill: '#F8FAFC', radius: 6 }}
                  >
                    {arAgingData.map((entry, idx) => (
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
          </ChartCard>
        )}

        {/* 9. Cashier Shift Variance */}
        {showShiftVariance && (
          <ChartCard
            title="9. Daily Drawer Shift Variance (Actual vs. Expected)"
            subtitle="Monitors cashier Over/Short discrepancies across register closings"
            badge={`${shiftVarianceData.length} Shifts`}
            icon={Scale}
          >
            <div className="h-[260px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={shiftVarianceData} margin={{ top: 10, right: 12, left: 0, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#64748B' }} />
                  <YAxis yAxisId="bal" tickFormatter={shortPeso} tick={{ fontSize: 10, fill: '#64748B' }} />
                  <YAxis yAxisId="var" orientation="right" tickFormatter={shortPeso} tick={{ fontSize: 10, fill: '#E11D48' }} />
                  <Tooltip content={<PesoTooltip />} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar yAxisId="bal" dataKey="expected" name="Expected Closing" fill="#94A3B8" radius={[3, 3, 0, 0]} />
                  <Bar yAxisId="bal" dataKey="actual" name="Actual Counted" fill="#10B981" radius={[3, 3, 0, 0]} />
                  <Line yAxisId="var" type="monotone" dataKey="variance" name="Variance (Over/Short)" stroke="#E11D48" strokeWidth={2} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </ChartCard>
        )}

        {/* 10. Payment Channels */}
        {showChannels && (
          <ChartCard
            title="10. Payment Channel Split (Cash / GCash / Bank)"
            subtitle="Where customers pay you — cash register vs e-wallet vs corporate bank"
            badge={`${paymentChannelData.reduce((s, c) => s + c.count, 0)} Payments`}
            icon={CreditCard}
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 h-[260px] items-center">
              <div className="relative h-[220px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={paymentChannelData}
                      dataKey="amount"
                      nameKey="channel"
                      innerRadius={48}
                      outerRadius={80}
                      paddingAngle={3}
                    >
                      {paymentChannelData.map((c, idx) => (
                        <Cell key={idx} fill={c.fill} />
                      ))}
                    </Pie>
                    <Tooltip content={<PesoTooltip />} />
                  </PieChart>
                </ResponsiveContainer>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-6">
                  <span className="text-[9.5px] font-bold uppercase tracking-wider text-slate-400">Collected</span>
                  <span className="text-sm font-black text-slate-900 tabular-nums">
                    {shortPeso(Math.round(paymentChannelData.reduce((s, c) => s + c.amount, 0)))}
                  </span>
                </div>
              </div>
              <div className="space-y-2.5 pr-2">
                {paymentChannelData.length === 0 ? (
                  <p className="text-xs text-slate-400">No incoming customer payments in selected range.</p>
                ) : (
                  paymentChannelData.map((ch) => (
                    <div key={ch.channel} className="rounded-xl border border-slate-100 bg-slate-50/70 p-2.5">
                      <div className="flex items-center justify-between text-xs font-bold text-slate-800">
                        <span className="flex items-center gap-1.5">
                          <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: ch.fill }} />
                          {ch.channel}
                        </span>
                        <span className="tabular-nums">{PHP_DEC(ch.amount)}</span>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5">{ch.count} transactions</p>
                    </div>
                  ))
                )}
              </div>
            </div>
          </ChartCard>
        )}
      </div>
    </div>
  )
}
