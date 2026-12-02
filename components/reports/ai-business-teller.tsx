'use client'

import Link from 'next/link'
import {
  ResponsiveContainer,
  RadarChart,
  PolarGrid,
  PolarAngleAxis,
  PolarRadiusAxis,
  Radar,
  Tooltip,
  Legend,
} from 'recharts'
import {
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  Zap,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react'
import type { BusinessReportResult } from '@/lib/reports/business-reports'
import { cn } from '@/lib/utils'

function getToneStyles(tone: BusinessReportResult['aiDiagnosis']['statusTone']) {
  switch (tone) {
    case 'excellent':
      return {
        ringColor: '#10B981',
        badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-200',
        gradeBg: 'bg-emerald-600 text-white',
      }
    case 'healthy':
      return {
        ringColor: '#0284C7',
        badgeClass: 'bg-sky-100 text-sky-800 border-sky-200',
        gradeBg: 'bg-sky-600 text-white',
      }
    case 'caution':
      return {
        ringColor: '#D97706',
        badgeClass: 'bg-amber-100 text-amber-800 border-amber-200',
        gradeBg: 'bg-amber-500 text-white',
      }
    default:
      return {
        ringColor: '#E11D48',
        badgeClass: 'bg-rose-100 text-rose-800 border-rose-200',
        gradeBg: 'bg-rose-600 text-white',
      }
  }
}

export default function AiBusinessTeller({ report }: { report: BusinessReportResult }) {
  const { aiDiagnosis, primary, compare, cashPosition } = report
  const tone = getToneStyles(aiDiagnosis.statusTone)

  // Circular SVG score gauge geometry
  const radius = 52
  const circumference = 2 * Math.PI * radius
  const dashOffset = circumference * (1 - aiDiagnosis.overallScore / 100)
  const scoreDiff =
    aiDiagnosis.compareOverallScore !== null
      ? aiDiagnosis.overallScore - aiDiagnosis.compareOverallScore
      : null

  return (
    <div className="space-y-4">
      {/* ── HERO CARD: Crisp Light MultiPrint AI Business Health Doctor ── */}
      <div className="relative overflow-hidden rounded-3xl border border-indigo-200/90 bg-gradient-to-br from-indigo-50/90 via-white to-sky-50/90 p-5 sm:p-7 text-slate-900 shadow-sm">
        {/* Subtle ambient tint */}
        <div className="pointer-events-none absolute -right-20 -top-20 h-64 w-64 rounded-full bg-indigo-200/35 blur-3xl" />
        <div className="pointer-events-none absolute -left-20 -bottom-24 h-64 w-64 rounded-full bg-emerald-200/30 blur-3xl" />

        <div className="relative grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          {/* Col 1: Health Score Gauge & Grade (3 cols) */}
          <div className="lg:col-span-3 flex flex-col items-center justify-center rounded-2xl bg-white/95 border border-indigo-100 p-4 shadow-2xs">
            <div className="relative flex items-center justify-center">
              <svg className="h-32 w-32 -rotate-90" viewBox="0 0 128 128">
                <circle
                  cx="64"
                  cy="64"
                  r={radius}
                  fill="none"
                  stroke="#E2E8F0"
                  strokeWidth="10"
                />
                <circle
                  cx="64"
                  cy="64"
                  r={radius}
                  fill="none"
                  stroke={tone.ringColor}
                  strokeWidth="10"
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={dashOffset}
                  className="transition-all duration-700"
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-3xl font-black tracking-tight tabular-nums text-slate-900">
                  {aiDiagnosis.overallScore}
                </span>
                <span className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
                  / 100 Health
                </span>
              </div>
            </div>

            <div className="mt-2 flex items-center gap-2">
              <span className={cn('rounded-lg px-2.5 py-0.5 text-xs font-black', tone.gradeBg)}>
                Grade {aiDiagnosis.grade}
              </span>
              {scoreDiff !== null && (
                <span
                  className={cn(
                    'rounded-lg border px-2 py-0.5 text-[11px] font-bold',
                    scoreDiff >= 0
                      ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                      : 'bg-rose-100 text-rose-800 border-rose-200'
                  )}
                >
                  {scoreDiff >= 0 ? '+' : ''}
                  {scoreDiff} vs {compare?.shortLabel}
                </span>
              )}
            </div>

            <div className="mt-2.5 text-center text-[11px] text-slate-600 font-medium">
              <ShieldCheck className="inline h-3.5 w-3.5 mr-1 text-emerald-600" />
              {cashPosition.daysRunway !== null
                ? `${cashPosition.daysRunway} days cash runway`
                : 'Live treasury connected'}
            </div>
          </div>

          {/* Col 2: Plain-English AI Teller Summary & ₱100 Split (5 cols) */}
          <div className="lg:col-span-5 space-y-3.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-100 border border-indigo-200 px-3 py-1 text-[11px] font-bold text-indigo-800">
                <Sparkles className="h-3.5 w-3.5 text-amber-500" />
                <span>AI Business Teller</span>
              </span>
              <span className={cn('rounded-full border px-3 py-1 text-[11px] font-bold', tone.badgeClass)}>
                {aiDiagnosis.verdictBadge}
              </span>
            </div>

            <h2 className="text-lg sm:text-xl font-black leading-snug text-slate-900">
              {aiDiagnosis.headline}
            </h2>

            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              {aiDiagnosis.summaryParagraph}
            </p>

            {/* Visual "For Every ₱100 Earned" Split Bar */}
            {primary.moneyIn > 0 && (
              <div className="rounded-2xl bg-white/95 border border-slate-200 p-3.5 space-y-2 shadow-2xs">
                <div className="flex items-center justify-between text-[11px] font-bold">
                  <span className="text-slate-600">For every ₱100 your shop earned:</span>
                  {aiDiagnosis.per100.profitPesos > 0 ? (
                    <span className="text-emerald-700">
                      ₱{aiDiagnosis.per100.profitPesos} kept as Net Profit
                    </span>
                  ) : (
                    <span className="text-rose-700">
                      Spent ₱{100 + aiDiagnosis.per100.deficitPesos} per ₱100 earned
                    </span>
                  )}
                </div>
                <div className="flex h-3 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="bg-rose-500 transition-all duration-500"
                    style={{ width: `${aiDiagnosis.per100.costPesos}%` }}
                    title={`Store Costs: ₱${aiDiagnosis.per100.costPesos} per ₱100`}
                  />
                  {aiDiagnosis.per100.profitPesos > 0 && (
                    <div
                      className="bg-emerald-500 transition-all duration-500"
                      style={{ width: `${aiDiagnosis.per100.profitPesos}%` }}
                      title={`Net Profit: ₱${aiDiagnosis.per100.profitPesos} per ₱100`}
                    />
                  )}
                </div>
                <div className="flex items-center justify-between text-[10px] text-slate-600 font-medium">
                  <span className="flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-rose-500" />
                    Costs: ₱{aiDiagnosis.per100.costPesos}
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-emerald-500" />
                    Net Profit: ₱{aiDiagnosis.per100.profitPesos}
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Col 3: 6-Pillar Business Health Radar Chart (4 cols) */}
          <div className="lg:col-span-4 rounded-2xl bg-white/95 border border-indigo-100 p-3 shadow-2xs">
            <div className="flex items-center justify-between px-2 mb-1">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-700">
                6-Pillar Health Checkup
              </p>
              <span className="text-[10px] font-semibold text-slate-400">0–100 Scale</span>
            </div>
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <RadarChart data={aiDiagnosis.pillars} outerRadius="70%">
                  <PolarGrid stroke="#CBD5E1" />
                  <PolarAngleAxis
                    dataKey="pillar"
                    tick={{ fill: '#334155', fontSize: 10, fontWeight: 600 }}
                  />
                  <PolarRadiusAxis
                    angle={30}
                    domain={[0, 100]}
                    tick={false}
                    axisLine={false}
                  />
                  <Radar
                    name={primary.shortLabel}
                    dataKey="primaryScore"
                    stroke="#4F46E5"
                    fill="#4F46E5"
                    fillOpacity={0.22}
                    strokeWidth={2}
                  />
                  {compare && (
                    <Radar
                      name={compare.shortLabel}
                      dataKey="compareScore"
                      stroke="#0D9488"
                      fill="#0D9488"
                      fillOpacity={0.12}
                      strokeWidth={1.8}
                      strokeDasharray="4 4"
                    />
                  )}
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      borderColor: '#CBD5E1',
                      borderRadius: '12px',
                      fontSize: '11px',
                      color: '#0F172A',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '10px', color: '#334155' }} />
                </RadarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      </div>

      {/* ── DIAGNOSTIC ROW: Strengths · Warnings · Recommended Moves ───── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Card A: What's Working Well */}
        <div className="rounded-2xl border border-emerald-200/80 bg-white p-4 shadow-2xs space-y-3">
          <div className="flex items-center gap-2 border-b border-emerald-100 pb-2.5">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700">
              <CheckCircle2 className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-xs font-black uppercase tracking-wider text-emerald-900">
                What&apos;s Going Well
              </h3>
              <p className="text-[11px] text-slate-500">Healthy shop indicators</p>
            </div>
          </div>
          <div className="space-y-2.5">
            {aiDiagnosis.strengths.length === 0 ? (
              <p className="text-xs text-slate-400">Select an active period to see highlights.</p>
            ) : (
              aiDiagnosis.strengths.map((s, idx) => (
                <div key={idx} className="rounded-xl bg-emerald-50/60 border border-emerald-100 p-2.5">
                  <p className="text-xs font-bold text-emerald-950">{s.title}</p>
                  <p className="text-[11px] text-emerald-800/85 mt-0.5">{s.detail}</p>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Card B: Watch Outs & Risks */}
        <div className="rounded-2xl border border-amber-200/80 bg-white p-4 shadow-2xs space-y-3">
          <div className="flex items-center gap-2 border-b border-amber-100 pb-2.5">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-100 text-amber-700">
              <AlertTriangle className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-xs font-black uppercase tracking-wider text-amber-900">
                Needs Your Eye
              </h3>
              <p className="text-[11px] text-slate-500">Risks &amp; leaks detected</p>
            </div>
          </div>
          <div className="space-y-2.5">
            {aiDiagnosis.warnings.length === 0 ? (
              <div className="rounded-xl bg-emerald-50 border border-emerald-100 p-3 text-xs text-emerald-800 font-semibold">
                All clear! No major cash leaks, deficit, or drawer mismatches spotted right now.
              </div>
            ) : (
              aiDiagnosis.warnings.map((w, idx) => (
                <div
                  key={idx}
                  className={cn(
                    'rounded-xl border p-2.5',
                    w.severity === 'high'
                      ? 'bg-rose-50/70 border-rose-200'
                      : 'bg-amber-50/60 border-amber-200/80'
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p
                      className={cn(
                        'text-xs font-bold',
                        w.severity === 'high' ? 'text-rose-950' : 'text-amber-950'
                      )}
                    >
                      {w.title}
                    </p>
                    {w.actionHref && w.actionLabel && (
                      <Link
                        href={w.actionHref}
                        className="shrink-0 text-[10px] font-bold text-indigo-700 hover:underline print:hidden"
                      >
                        {w.actionLabel} →
                      </Link>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-600 mt-0.5">{w.detail}</p>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Card C: Smart Next Moves */}
        <div className="rounded-2xl border border-indigo-200/80 bg-white p-4 shadow-2xs space-y-3">
          <div className="flex items-center gap-2 border-b border-indigo-100 pb-2.5">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-100 text-indigo-700">
              <Zap className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-xs font-black uppercase tracking-wider text-indigo-900">
                Smart Next Moves
              </h3>
              <p className="text-[11px] text-slate-500">Suggested actions to grow profit</p>
            </div>
          </div>
          <div className="space-y-2.5">
            {aiDiagnosis.nextMoves.length === 0 ? (
              <div className="rounded-xl bg-indigo-50 border border-indigo-100 p-3 text-xs text-indigo-800">
                Keep recording daily POS counts &amp; paid outs to unlock customized suggestions.
              </div>
            ) : (
              aiDiagnosis.nextMoves.map((m, idx) => (
                <Link
                  key={idx}
                  href={m.href}
                  className="group block rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 hover:border-indigo-300 hover:bg-indigo-50/50 transition"
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold text-slate-900 group-hover:text-indigo-700">
                      {m.title}
                    </p>
                    <ArrowRight className="h-3.5 w-3.5 text-slate-400 group-hover:text-indigo-600 shrink-0" />
                  </div>
                  <p className="text-[11px] text-slate-600 mt-0.5 flex items-center gap-1">
                    <TrendingUp className="h-3 w-3 text-emerald-600 shrink-0" />
                    <span>{m.impact}</span>
                  </p>
                </Link>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
