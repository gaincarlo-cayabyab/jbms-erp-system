'use client'

import { useEffect, useState } from 'react'
import { Loader2, Sparkles } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'

interface PageLoadingBannerProps {
  isLoading: boolean
  title: string
  subtitle?: string
  toastId?: string
  accent?: 'indigo' | 'teal' | 'emerald'
}

export default function PageLoadingBanner({
  isLoading,
  title,
  subtitle = 'Fetching live MultiPrint records from Supabase…',
  toastId,
  accent = 'indigo',
}: PageLoadingBannerProps) {
  const [elapsedSec, setElapsedSec] = useState(0)

  useEffect(() => {
    if (!isLoading) {
      setElapsedSec(0)
      if (toastId) toast.dismiss(toastId)
      return
    }

    const start = Date.now()
    const timer = window.setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - start) / 1000))
    }, 500)

    const toastTimer = toastId
      ? window.setTimeout(() => {
          toast.loading(title, {
            id: toastId,
            description: subtitle,
          })
        }, 250)
      : null

    return () => {
      window.clearInterval(timer)
      if (toastTimer) window.clearTimeout(toastTimer)
      if (toastId) toast.dismiss(toastId)
    }
  }, [isLoading, title, subtitle, toastId])

  if (!isLoading) return null

  const palette =
    accent === 'teal'
      ? {
          wrap: 'border-teal-200 bg-gradient-to-r from-teal-50 via-white to-indigo-50',
          iconBg: 'bg-teal-100 text-teal-700',
          title: 'text-teal-950',
          barTrack: 'bg-teal-100',
          barFill: 'bg-teal-600',
          pill: 'bg-teal-100 text-teal-800 border-teal-200',
        }
      : accent === 'emerald'
      ? {
          wrap: 'border-emerald-200 bg-gradient-to-r from-emerald-50 via-white to-teal-50',
          iconBg: 'bg-emerald-100 text-emerald-700',
          title: 'text-emerald-950',
          barTrack: 'bg-emerald-100',
          barFill: 'bg-emerald-600',
          pill: 'bg-emerald-100 text-emerald-800 border-emerald-200',
        }
      : {
          wrap: 'border-indigo-200 bg-gradient-to-r from-indigo-50 via-white to-sky-50',
          iconBg: 'bg-indigo-100 text-indigo-700',
          title: 'text-indigo-950',
          barTrack: 'bg-indigo-100',
          barFill: 'bg-indigo-600',
          pill: 'bg-indigo-100 text-indigo-800 border-indigo-200',
        }

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        'rounded-2xl border p-4 shadow-xs space-y-2.5 animate-in fade-in duration-150 print:hidden',
        palette.wrap
      )}
    >
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-3 min-w-0">
          <div className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-xl', palette.iconBg)}>
            <Loader2 className="h-4.5 w-4.5 animate-spin" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <p className={cn('text-xs sm:text-sm font-extrabold', palette.title)}>
                {title}
              </p>
              <span className={cn('inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold', palette.pill)}>
                <Sparkles className="h-2.5 w-2.5" />
                <span>Live Sync</span>
              </span>
            </div>
            <p className="text-[11px] text-slate-600 truncate mt-0.5">{subtitle}</p>
          </div>
        </div>

        <span className="text-[11px] font-mono font-bold text-slate-500 shrink-0 tabular-nums">
          {elapsedSec > 0 ? `Loading (${elapsedSec}s)…` : 'Loading…'}
        </span>
      </div>

      <div className={cn('h-1.5 w-full overflow-hidden rounded-full', palette.barTrack)}>
        <div className={cn('h-full w-2/3 rounded-full animate-pulse', palette.barFill)} />
      </div>
    </div>
  )
}
