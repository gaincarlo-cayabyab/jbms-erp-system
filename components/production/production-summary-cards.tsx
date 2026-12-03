'use client'

import { Layers, AlertTriangle, Zap, Truck, CheckCircle2 } from 'lucide-react'
import { JobOrder } from '@/types/production'
import { resolveCanonicalJobStage } from '@/lib/production-stage-utils'
import { cn } from '@/lib/utils'

interface ProductionSummaryCardsProps {
  jobs: JobOrder[]
  inTransitOrdersCount?: number
  archivedCount?: number
  isLoading?: boolean
}

export default function ProductionSummaryCards({
  jobs,
  inTransitOrdersCount = 0,
  archivedCount = 0,
  isLoading = false,
}: ProductionSummaryCardsProps) {
  const activeJobs = jobs.filter((j) => {
    const stage = resolveCanonicalJobStage(j)
    return stage !== 'Done' && stage !== 'Cancelled'
  })

  const inProductionJobs = activeJobs.filter((j) => {
    const stage = resolveCanonicalJobStage(j)
    return stage === 'Printing' || stage === 'Finishing'
  })

  const rushJobs = activeJobs.filter((j) => j.priority === 'Rush' || j.priority === 'High')

  const todayMidnight = new Date(new Date().setHours(0, 0, 0, 0))
  const overdueJobs = activeJobs.filter((j) => {
    if (!j.deadline) return false
    return new Date(j.deadline) < todayMidnight
  })

  const readyJobs = jobs.filter((j) => resolveCanonicalJobStage(j) === 'Ready')
  const transitJobs = jobs.filter((j) => resolveCanonicalJobStage(j) === 'Out_For_Delivery')
  const totalInTransit = transitJobs.length + inTransitOrdersCount

  const cards = [
    {
      title: 'Active Print Jobs',
      value: activeJobs.length.toString(),
      subtitle: `${inProductionJobs.length} on machines right now`,
      icon: Layers,
      accentTop: 'border-t-4 border-t-indigo-600',
      iconClass: 'bg-indigo-100 text-indigo-700',
      valClass: 'text-indigo-950',
    },
    {
      title: 'Rush & High Priority',
      value: rushJobs.length.toString(),
      subtitle: rushJobs.length > 0 ? `${rushJobs.length} need fast turnaround` : 'No rush backlog right now',
      icon: Zap,
      accentTop: rushJobs.length > 0 ? 'border-t-4 border-t-rose-500' : 'border-t-4 border-t-emerald-500',
      iconClass: rushJobs.length > 0 ? 'bg-rose-100 text-rose-700' : 'bg-emerald-100 text-emerald-700',
      valClass: rushJobs.length > 0 ? 'text-rose-700' : 'text-emerald-700',
    },
    {
      title: 'Due Soon / Late',
      value: overdueJobs.length.toString(),
      subtitle: overdueJobs.length > 0 ? `${overdueJobs.length} past deadline!` : 'All schedules on time',
      icon: AlertTriangle,
      accentTop: overdueJobs.length > 0 ? 'border-t-4 border-t-amber-500' : 'border-t-4 border-t-teal-500',
      iconClass: overdueJobs.length > 0 ? 'bg-amber-100 text-amber-700' : 'bg-teal-100 text-teal-700',
      valClass: overdueJobs.length > 0 ? 'text-amber-700' : 'text-teal-700',
    },
    {
      title: 'Ready & Out for Delivery',
      value: `${readyJobs.length} / ${totalInTransit}`,
      subtitle: `${readyJobs.length} ready pickup · ${totalInTransit} in transit · ${archivedCount} archived`,
      icon: totalInTransit > 0 ? Truck : CheckCircle2,
      accentTop: totalInTransit > 0 ? 'border-t-4 border-t-[#D70F64]' : 'border-t-4 border-t-violet-500',
      iconClass: totalInTransit > 0 ? 'bg-pink-100 text-[#D70F64]' : 'bg-violet-100 text-violet-700',
      valClass: totalInTransit > 0 ? 'text-[#D70F64]' : 'text-violet-900',
    },
  ]

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {cards.map((card) => {
        const Icon = card.icon
        return (
          <div
            key={card.title}
            className={cn(
              'flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs transition hover:shadow-md',
              card.accentTop
            )}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 truncate">
                  {card.title}
                </p>
                {isLoading ? (
                  <div className="mt-2 h-8 w-20 animate-pulse rounded bg-slate-200" />
                ) : (
                  <p className={cn('mt-1.5 text-2xl sm:text-3xl font-black tracking-tight truncate', card.valClass)}>
                    {card.value}
                  </p>
                )}
              </div>
              <div className={cn('flex h-11 w-11 shrink-0 items-center justify-center rounded-xl', card.iconClass)}>
                <Icon className="h-5 w-5" />
              </div>
            </div>
            <div className="mt-3 border-t border-slate-100 pt-2.5">
              <p className="text-xs text-slate-500 truncate">{card.subtitle}</p>
            </div>
          </div>
        )
      })}
    </div>
  )
}
