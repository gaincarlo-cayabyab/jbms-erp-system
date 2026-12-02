'use client'

import { Calendar, Building2, Download, Printer } from 'lucide-react'
import type { AnalyticsFilter, PeriodMode } from '@/lib/cashflow/analytics'
import { cn } from '@/lib/utils'

interface Props {
  filter: AnalyticsFilter
  monthOptions: { value: string; label: string }[]
  onChange: (next: AnalyticsFilter) => void
  onExportCsv?: () => void
  onPrintReport?: () => void
  canSwitchBranch?: boolean
}

const PERIOD_TABS: { id: PeriodMode; label: string }[] = [
  { id: 'month', label: 'Monthly' },
  { id: 'last_3_months', label: '3 Months' },
  { id: 'last_6_months', label: '6 Months' },
  { id: 'all_time', label: 'All Time' },
  { id: 'custom', label: 'Custom' },
]

export default function MonthlyFilterBar({
  filter,
  monthOptions,
  onChange,
  onExportCsv,
  onPrintReport,
  canSwitchBranch = true,
}: Props) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs print:hidden">
      <div className="flex flex-wrap items-center gap-2.5">
        {/* Period Mode Pills */}
        <div className="inline-flex rounded-xl bg-slate-100 p-1">
          {PERIOD_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => onChange({ ...filter, periodMode: t.id })}
              className={cn(
                'rounded-lg px-2.5 py-1 text-xs font-bold transition-all',
                filter.periodMode === t.id
                  ? 'bg-white text-indigo-700 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              )}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Month Selector when periodMode is month/3m/6m */}
        {(filter.periodMode === 'month' ||
          filter.periodMode === 'last_3_months' ||
          filter.periodMode === 'last_6_months') && (
          <div className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5">
            <Calendar className="h-3.5 w-3.5 text-indigo-600" />
            <select
              value={filter.selectedMonth}
              onChange={(e) => onChange({ ...filter, selectedMonth: e.target.value })}
              className="bg-transparent text-xs font-bold text-slate-800 focus:outline-none"
            >
              {monthOptions.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Custom Range */}
        {filter.periodMode === 'custom' && (
          <div className="flex items-center gap-1.5">
            <input
              type="date"
              value={filter.customStart || ''}
              onChange={(e) => onChange({ ...filter, customStart: e.target.value })}
              className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-800"
            />
            <span className="text-xs text-slate-400">to</span>
            <input
              type="date"
              value={filter.customEnd || ''}
              onChange={(e) => onChange({ ...filter, customEnd: e.target.value })}
              className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-800"
            />
          </div>
        )}

        {/* Branch Selector */}
        {canSwitchBranch && (
          <div className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5">
            <Building2 className="h-3.5 w-3.5 text-emerald-600" />
            <select
              value={filter.branchId}
              onChange={(e) => onChange({ ...filter, branchId: e.target.value })}
              className="bg-transparent text-xs font-bold text-slate-800 focus:outline-none"
            >
              <option value="dagupan_main">JAPA Dagupan (Main Branch)</option>
              <option value="manila_branch">JAPA Manila Hub</option>
              <option value="all">All Branches (Consolidated)</option>
            </select>
          </div>
        )}
      </div>

      {/* Report Export Actions */}
      <div className="flex items-center gap-2">
        {onExportCsv && (
          <button
            type="button"
            onClick={onExportCsv}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 transition"
          >
            <Download className="h-3.5 w-3.5 text-emerald-600" />
            <span>Export CSV</span>
          </button>
        )}
        {onPrintReport && (
          <button
            type="button"
            onClick={onPrintReport}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-700 transition shadow-2xs"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>Print Statement</span>
          </button>
        )}
      </div>
    </div>
  )
}
