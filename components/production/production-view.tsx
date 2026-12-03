'use client'

import { useState, useEffect, useMemo, useTransition } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { toast } from 'sonner'
import DashboardShell from '@/components/dashboard-shell'
import ProductionSummaryCards from './production-summary-cards'
import JobOrderFormModal from './job-order-form-modal'
import JobTicketModal from './job-ticket-modal'
import TablePagination from '@/components/ui/table-pagination'
import { createClient } from '@/lib/supabase/client'
import { JobOrder, JobStageStatus, JobPriority } from '@/types/production'
import { SalesOrder } from '@/types/sales'
import { getLoyaltyBadge } from '@/components/pos/pos-customer-selector'
import { requestAppFullscreen } from '@/components/ui/auto-fullscreen'
import { cn } from '@/lib/utils'
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  Cell,
} from 'recharts'
import {
  Layers,
  Plus,
  Search,
  RefreshCw,
  Calendar,
  AlertTriangle,
  X,
  LayoutGrid,
  Table as TableIcon,
  ChevronRight,
  ChevronLeft,
  ExternalLink,
  Building,
  Check,
  Receipt,
  Zap,
  User2,
  FileText,
  BarChart3,
  Sparkles,
  Truck,
  ArrowRight,
  DollarSign,
} from 'lucide-react'

const KANBAN_STAGES: Array<{
  id: JobStageStatus
  stepNum: number
  title: string
  shortTitle: string
  color: string
  topBand: string
  badgeBg: string
  dotColor: string
  barHex: string
}> = [
  { id: 'Queued', stepNum: 1, title: '📋 Queued', shortTitle: 'Queued', color: 'border-slate-300 bg-slate-50/70', topBand: 'border-t-4 border-t-slate-500', badgeBg: 'bg-slate-200 text-slate-800', dotColor: 'bg-slate-500', barHex: '#64748B' },
  { id: 'Pre_Press', stepNum: 2, title: '🎨 Artwork / Film', shortTitle: 'Pre-Press', color: 'border-amber-300 bg-amber-50/40', topBand: 'border-t-4 border-t-amber-500', badgeBg: 'bg-amber-100 text-amber-800', dotColor: 'bg-amber-500', barHex: '#F59E0B' },
  { id: 'Printing', stepNum: 3, title: '🖨️ Printing', shortTitle: 'Printing', color: 'border-blue-300 bg-blue-50/40', topBand: 'border-t-4 border-t-blue-600', badgeBg: 'bg-blue-100 text-blue-800', dotColor: 'bg-blue-600', barHex: '#2563EB' },
  { id: 'Finishing', stepNum: 4, title: '✂️ Sewing / Cut', shortTitle: 'Finishing', color: 'border-purple-300 bg-purple-50/40', topBand: 'border-t-4 border-t-purple-600', badgeBg: 'bg-purple-100 text-purple-800', dotColor: 'bg-purple-600', barHex: '#7C3AED' },
  { id: 'Quality_Check', stepNum: 5, title: '🔍 QC Check', shortTitle: 'QC Check', color: 'border-teal-300 bg-teal-50/40', topBand: 'border-t-4 border-t-teal-600', badgeBg: 'bg-teal-100 text-teal-800', dotColor: 'bg-teal-600', barHex: '#0D9488' },
  { id: 'Ready', stepNum: 6, title: '📦 Ready Pickup', shortTitle: 'Ready', color: 'border-orange-300 bg-orange-50/40', topBand: 'border-t-4 border-t-orange-500', badgeBg: 'bg-orange-100 text-orange-800', dotColor: 'bg-orange-500', barHex: '#F97316' },
  { id: 'Done', stepNum: 7, title: '✅ Claimed', shortTitle: 'Claimed', color: 'border-emerald-300 bg-emerald-50/40', topBand: 'border-t-4 border-t-emerald-600', badgeBg: 'bg-emerald-100 text-emerald-800', dotColor: 'bg-emerald-600', barHex: '#059669' },
]

export default function ProductionView() {
  const searchParams = useSearchParams()
  const [jobs, setJobs] = useState<JobOrder[]>([])
  const [salesOrders, setSalesOrders] = useState<SalesOrder[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [fetchError, setFetchError] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [areaFilter, setAreaFilter] = useState('all')
  const [branchFilter, setBranchFilter] = useState<'all' | 'dagupan_main' | 'manila_branch'>('all')
  const [priorityFilter, setPriorityFilter] = useState<string>('all')
  const [viewMode, setViewMode] = useState<'kanban' | 'table'>('kanban')
  const [tablePage, setTablePage] = useState(1)
  const [activeTabStage, setActiveTabStage] = useState<string>('all')
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [preselectedOrderId, setPreselectedOrderId] = useState<string | null>(null)
  const [showFloorStats, setShowFloorStats] = useState(false)
  const [showOrderQueueBar, setShowOrderQueueBar] = useState(true)
  const [selectedJob, setSelectedJob] = useState<JobOrder | null>(null)
  const [showTicketModal, setShowTicketModal] = useState(false)
  const [isPending, startTransition] = useTransition()

  // URL query params: /production?new=true&orderId=..., ?search=...
  useEffect(() => {
    const ordId = searchParams.get('orderId')
    if (ordId) {
      setPreselectedOrderId(ordId)
      setIsModalOpen(true)
    } else if (searchParams.get('new') === 'true') {
      setIsModalOpen(true)
    }
    const qParam = searchParams.get('search')
    if (qParam) {
      setSearchQuery(qParam)
    }
  }, [searchParams])

  // Load Job Orders & Sales Orders from Supabase
  const loadData = async () => {
    setIsLoading(true)
    setFetchError(null)
    try {
      const supabase = createClient()

      // Fetch job_orders joined with sales_orders & customers
      const { data: jobData, error: jobError } = await supabase
        .from('job_orders')
        .select('*, sales_orders(*, customers(*))')
        .order('created_at', { ascending: false })

      if (jobError) throw new Error(jobError.message)

      // Fetch confirmed / active sales orders with items for smart Print Ticket auto-fill
      const { data: soData, error: soError } = await supabase
        .from('sales_orders')
        .select('*, customers(*), items:sales_order_items(*)')
        .order('created_at', { ascending: false })
        .limit(500)

      if (soError) console.warn('Sales orders load warning:', soError.message)

      setJobs((jobData as JobOrder[]) || [])
      setSalesOrders((soData as SalesOrder[]) || [])
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to fetch production data.'
      setFetchError(msg)
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => {
    loadData()
  }, [])

  // Supabase Realtime Subscription for automatic multi-device sync
  useEffect(() => {
    const supabase = createClient()
    const channel = supabase
      .channel('production_realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'job_orders' }, () => {
        loadData()
      })
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [])

  const handleJobCreated = (newJob: JobOrder) => {
    setJobs((prev) => [newJob, ...prev])
    toast.success(`Job Order "${newJob.job_number}" scheduled successfully.`)
  }

  // Update job order stage directly
  const handleUpdateStage = async (jobId: string, nextStage: JobStageStatus) => {
    try {
      // Optimistic update
      setJobs((prev) =>
        prev.map((j) => (j.id === jobId ? { ...j, stage_status: nextStage } : j))
      )
      if (selectedJob && selectedJob.id === jobId) {
        setSelectedJob((prev) => (prev ? { ...prev, stage_status: nextStage } : null))
      }

      const supabase = createClient()
      const { error } = await supabase
        .from('job_orders')
        .update({ stage_status: nextStage })
        .eq('id', jobId)

      if (error) {
        throw new Error(error.message)
      }

      // MultiPrint two-way sync: propagate Ready / Done back to linked Sales Order
      const targetJob = jobs.find((j) => j.id === jobId)
      if (targetJob?.sales_order_id) {
        if (nextStage === 'Ready' || nextStage === 'Ready_For_Pickup') {
          await supabase
            .from('sales_orders')
            .update({ order_status: 'Ready', fulfillment_status: 'ready_for_pickup' })
            .eq('id', targetJob.sales_order_id)
        } else if (nextStage === 'Done' || nextStage === 'Completed') {
          await supabase
            .from('sales_orders')
            .update({ order_status: 'Delivered', fulfillment_status: 'handed_over' })
            .eq('id', targetJob.sales_order_id)
        } else if (nextStage === 'Printing' || nextStage === 'Finishing' || nextStage === 'Pre_Press') {
          await supabase
            .from('sales_orders')
            .update({ order_status: 'In_Production', fulfillment_status: 'in_production' })
            .eq('id', targetJob.sales_order_id)
        }
      }

      toast.success(`Job stage moved to ${nextStage.replace(/_/g, ' ')}.`)
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to update stage'
      toast.error(`Error updating stage: ${msg}`)
      loadData()
    }
  }

  // Filtered jobs
  const filteredJobs = useMemo(() => {
    return jobs.filter((job) => {
      // Tab stage filter for table view
      if (viewMode === 'table' && activeTabStage !== 'all') {
        if (activeTabStage === 'Queued') {
          if (job.stage_status !== 'Queued' && job.stage_status !== 'Pending') return false
        } else if (activeTabStage === 'Printing') {
          if (job.stage_status !== 'Printing' && job.stage_status !== 'In_Production') return false
        } else if (activeTabStage === 'Ready') {
          if (job.stage_status !== 'Ready' && job.stage_status !== 'Ready_For_Pickup') return false
        } else if (activeTabStage === 'Done') {
          if (job.stage_status !== 'Done' && job.stage_status !== 'Completed') return false
        } else if (job.stage_status !== activeTabStage) {
          return false
        }
      }

      // Branch Filter
      if (branchFilter !== 'all') {
        const jBranch = job.branch_id || 'dagupan_main'
        if (jBranch !== branchFilter) return false
      }

      // Priority Filter
      if (priorityFilter !== 'all') {
        const jPriority = job.priority || 'Normal'
        if (jPriority !== priorityFilter) return false
      }

      // Production Area filter
      if (areaFilter !== 'all' && job.production_area !== areaFilter) {
        return false
      }

      // Search query
      const q = searchQuery.toLowerCase().trim()
      if (!q) return true

      const jobNum = job.job_number.toLowerCase()
      const orderNum = job.sales_orders?.order_number?.toLowerCase() || ''
      const custName = job.sales_orders?.customers?.name?.toLowerCase() || ''
      const area = job.production_area?.toLowerCase() || ''
      const operator = job.assigned_operator?.toLowerCase() || ''
      const specs = job.specifications?.toLowerCase() || ''

      return (
        jobNum.includes(q) ||
        orderNum.includes(q) ||
        custName.includes(q) ||
        area.includes(q) ||
        operator.includes(q) ||
        specs.includes(q)
      )
    })
  }, [jobs, searchQuery, areaFilter, branchFilter, priorityFilter, viewMode, activeTabStage])

  useEffect(() => {
    setTablePage(1)
  }, [searchQuery, areaFilter, branchFilter, priorityFilter, activeTabStage])

  const pagedJobs = useMemo(() => {
    const start = (tablePage - 1) * 10
    return filteredJobs.slice(start, start + 10)
  }, [filteredJobs, tablePage])

  // Genuine live customer print orders still open (excludes handed-over/delivered & Nov archive imports)
  const pendingPrintOrders = useMemo(() => {
    const linkedIds = new Set(jobs.map((j) => j.sales_order_id).filter(Boolean))
    return salesOrders.filter((so) => {
      if (linkedIds.has(so.id)) return false
      const ordNo = (so.order_number || '').toUpperCase()
      if (ordNo.startsWith('CSV-OCT26-') || ordNo.startsWith('XLSX-OCT26-') || ordNo.startsWith('CSV-NOV26-') || ordNo.startsWith('XLSX-NOV26-')) return false
      if (
        so.order_type === 'quotation' ||
        so.order_status === 'Cancelled' ||
        so.order_status === 'Delivered' ||
        so.order_status === 'Ready'
      ) {
        return false
      }
      if (
        so.fulfillment_status === 'handed_over' ||
        so.fulfillment_status === 'delivered' ||
        so.fulfillment_status === 'picked_up' ||
        so.fulfillment_status === 'cancelled'
      ) {
        return false
      }
      const text = `${so.customer_notes || ''} ${(so.items || []).map((i) => i.item_name).join(' ')}`.toUpperCase()
      if (/QUAFF|SUPPLY|MUG\b|PAPER|INK|TAPE/.test(text) && !/PRINT|JERSEY|TARP|POLO|UNIFORM/.test(text)) {
        return false
      }
      return /SUBLI|JERSEY|DOWNPAYMENT|\bDP\b|TARP|POLO|UPPER|UNIFORM|PRINT ONLY|PAHABOL|KYO|PPF/.test(text)
    })
  }, [jobs, salesOrders])

  const stageWorkloadData = useMemo(() => {
    return KANBAN_STAGES.map((col) => {
      const count = filteredJobs.filter((j) => {
        if (col.id === 'Queued') return j.stage_status === 'Queued' || j.stage_status === 'Pending'
        if (col.id === 'Printing') return j.stage_status === 'Printing' || j.stage_status === 'In_Production'
        if (col.id === 'Ready') return j.stage_status === 'Ready' || j.stage_status === 'Ready_For_Pickup'
        if (col.id === 'Done') return j.stage_status === 'Done' || j.stage_status === 'Completed'
        return j.stage_status === col.id
      }).length
      return {
        stage: col.shortTitle,
        count,
        fill: col.barHex,
      }
    })
  }, [filteredJobs])

  const formatDate = (dateStr: string | null) => {
    if (!dateStr) return 'No deadline'
    return new Date(dateStr).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
    })
  }

  const isOverdue = (deadline: string | null) => {
    if (!deadline) return false
    return new Date(deadline) < new Date(new Date().setHours(0, 0, 0, 0))
  }

  const getStageNext = (current: JobStageStatus): JobStageStatus | null => {
    switch (current) {
      case 'Queued':
      case 'Pending':
        return 'Pre_Press'
      case 'Pre_Press':
        return 'Printing'
      case 'Printing':
      case 'In_Production':
        return 'Finishing'
      case 'Finishing':
        return 'Quality_Check'
      case 'Quality_Check':
        return 'Ready'
      case 'Ready':
      case 'Ready_For_Pickup':
        return 'Done'
      default:
        return null
    }
  }

  const getStagePrev = (current: JobStageStatus): JobStageStatus | null => {
    switch (current) {
      case 'Pre_Press':
        return 'Queued'
      case 'Printing':
      case 'In_Production':
        return 'Pre_Press'
      case 'Finishing':
        return 'Printing'
      case 'Quality_Check':
        return 'Finishing'
      case 'Ready':
      case 'Ready_For_Pickup':
        return 'Quality_Check'
      case 'Done':
      case 'Completed':
        return 'Ready'
      default:
        return null
    }
  }

  const getPriorityBadge = (priority?: JobPriority | string) => {
    switch (priority) {
      case 'Rush':
        return {
          label: '⚡ Rush',
          className: 'bg-red-100 text-red-700 border-red-300 font-bold animate-pulse',
        }
      case 'High':
        return {
          label: '🔺 High',
          className: 'bg-amber-100 text-amber-800 border-amber-300 font-semibold',
        }
      case 'Low':
        return {
          label: 'Low',
          className: 'bg-zinc-100 text-zinc-600 border-zinc-200',
        }
      default:
        return null
    }
  }

  const getStageBadgeColor = (stage: string) => {
    switch (stage) {
      case 'Queued':
      case 'Pending':
        return 'bg-zinc-100 text-zinc-700 border-zinc-300'
      case 'Pre_Press':
        return 'bg-amber-100 text-amber-800 border-amber-300'
      case 'Printing':
      case 'In_Production':
        return 'bg-blue-100 text-blue-800 border-blue-300'
      case 'Finishing':
        return 'bg-purple-100 text-purple-800 border-purple-300'
      case 'Quality_Check':
        return 'bg-teal-100 text-teal-800 border-teal-300'
      case 'Ready':
      case 'Ready_For_Pickup':
        return 'bg-orange-100 text-orange-800 border-orange-300'
      case 'Done':
      case 'Completed':
        return 'bg-emerald-100 text-emerald-800 border-emerald-300'
      case 'Cancelled':
        return 'bg-red-100 text-red-700 border-red-300'
      default:
        return 'bg-zinc-100 text-zinc-700 border-zinc-300'
    }
  }

  return (
    <DashboardShell>
      <div className="p-4 sm:p-6 lg:p-8 space-y-6">
        {/* Light Corporate Print Shop Hero Header */}
        <div className="rounded-3xl border border-indigo-200/90 bg-gradient-to-r from-indigo-50/90 via-white to-sky-50/90 p-5 sm:p-6 text-slate-900 shadow-xs flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-2xl font-black tracking-tight text-slate-900">
                Print Jobs &amp; Shop Floor
              </h1>
              <span className="rounded-full bg-indigo-100 border border-indigo-200 px-2.5 py-0.5 text-xs font-bold text-indigo-800">
                7-Stage Color Board
              </span>
            </div>
            <p className="mt-1 text-xs sm:text-sm text-slate-600">
              Follow every shirt, jersey, tarpaulin, and signage job from artwork to printing, sewing, and customer pickup.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowFloorStats((v) => !v)}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition shadow-2xs',
                showFloorStats
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              )}
            >
              <BarChart3 className="h-3.5 w-3.5 text-indigo-600" />
              <span>Floor Graph</span>
            </button>

            <button
              type="button"
              onClick={() => {
                startTransition(() => {
                  loadData()
                })
              }}
              disabled={isLoading || isPending}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 shadow-2xs hover:bg-slate-50 transition disabled:opacity-50"
              title="Refresh Queue"
            >
              <RefreshCw className={`h-3.5 w-3.5 text-slate-500 ${isLoading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>

            <Link
              href="/pos"
              onClick={() => requestAppFullscreen()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100 transition shadow-2xs"
            >
              <Receipt className="h-3.5 w-3.5" />
              <span>POS Counter</span>
            </Link>

            <button
              type="button"
              onClick={() => {
                setPreselectedOrderId(null)
                setIsModalOpen(true)
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:opacity-95 transition active:scale-95"
            >
              <Plus className="h-4 w-4" />
              <span>+ New Print Job</span>
            </button>
          </div>
        </div>

        {/* Metric Cards */}
        <ProductionSummaryCards jobs={jobs} isLoading={isLoading} />

        {/* Collapsible Shop Workload Stage Chart */}
        {showFloorStats && (
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h3 className="text-sm font-black text-slate-900">Jobs Across the 7 Print Shop Stages</h3>
                <p className="text-xs text-slate-500">Spot bottlenecks instantly across Intake, Printing, Sewing &amp; Ready Pickup</p>
              </div>
              <button type="button" onClick={() => setShowFloorStats(false)} className="text-xs font-bold text-slate-400 hover:text-slate-700">
                Hide
              </button>
            </div>
            <div className="h-52">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={stageWorkloadData} margin={{ top: 5, right: 12, left: 0, bottom: 5 }}>
                  <XAxis dataKey="stage" tick={{ fontSize: 11, fill: '#475569' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748B' }} width={32} />
                  <Tooltip contentStyle={{ borderRadius: '12px', fontSize: '12px' }} />
                  <Bar dataKey="count" name="Print Jobs" radius={[6, 6, 0, 0]}>
                    {stageWorkloadData.map((entry, idx) => (
                      <Cell key={idx} fill={entry.fill} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}

        {/* Quick-Queue From Real Customer Print Orders */}
        {pendingPrintOrders.length > 0 && showOrderQueueBar && (
          <div className="rounded-2xl border border-indigo-200 bg-gradient-to-r from-indigo-50/80 via-white to-violet-50/70 p-4 shadow-2xs space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-600 text-white">
                  <Sparkles className="h-3.5 w-3.5" />
                </div>
                <div>
                  <h3 className="text-xs font-black uppercase tracking-wider text-indigo-900">
                    Live Customer Print Orders Waiting for Tickets ({pendingPrintOrders.length} open)
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Click &ldquo;Create Ticket →&rdquo; on any customer print order to launch the 3-Step Ticket Wizard pre-filled!
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowOrderQueueBar(false)}
                className="text-xs font-semibold text-slate-400 hover:text-slate-700"
              >
                Hide
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2.5">
              {pendingPrintOrders.map((ord) => {
                const itemsText = ord.items && ord.items.length > 0
                  ? ord.items.map((i) => `${i.quantity}× ${i.item_name}`).join(', ')
                  : ord.customer_notes || 'Custom Print Job'
                return (
                  <div
                    key={ord.id}
                    className="rounded-xl border border-indigo-200/80 bg-white p-3 flex items-center justify-between gap-3 hover:border-indigo-400 transition shadow-2xs"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-[10px] font-bold text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded">
                          {ord.tracking_number || ord.order_number}
                        </span>
                        <span className="text-xs font-bold text-slate-900 truncate">
                          {ord.customers?.name || ord.recipient_name || 'Walk-in'}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 truncate mt-1">{itemsText}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setPreselectedOrderId(ord.id)
                        setIsModalOpen(true)
                      }}
                      className="shrink-0 inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-indigo-700 transition"
                    >
                      <span>Ticket</span>
                      <ArrowRight className="h-3 w-3" />
                    </button>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {/* Supabase policy notice if error */}
        {fetchError && (
          <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 text-red-600 shrink-0 mt-0.5" />
            <div className="flex-1">
              <p className="font-semibold">Unable to fetch job orders from Supabase</p>
              <p className="mt-0.5 text-xs text-red-700">{fetchError}</p>
              <p className="mt-2 text-xs text-red-600">
                Run the script at &quot;supabase/migrations/22_production_queue_enhancements.sql&quot; in your Supabase SQL Editor if testing in dev mode.
              </p>
            </div>
          </div>
        )}

        {/* Controls Bar: Search, Filters, View Switcher */}
        <div className="rounded-xl border border-zinc-200 bg-white p-4 shadow-sm flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          {/* Search */}
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-zinc-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by JO#, SO#, client, specs, operator..."
              className="w-full rounded-lg border border-zinc-300 py-2 pl-9 pr-9 text-sm text-zinc-900 placeholder-zinc-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100 transition"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-2.5 text-zinc-400 hover:text-zinc-600"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Branch Filter Segment */}
            <div className="flex rounded-lg border border-zinc-200 p-0.5 bg-zinc-50 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setBranchFilter('all')}
                className={cn(
                  'px-3 py-1.5 rounded-md transition',
                  branchFilter === 'all'
                    ? 'bg-white text-blue-700 shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-900'
                )}
              >
                All Branches
              </button>
              <button
                type="button"
                onClick={() => setBranchFilter('dagupan_main')}
                className={cn(
                  'px-3 py-1.5 rounded-md transition',
                  branchFilter === 'dagupan_main'
                    ? 'bg-white text-blue-700 shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-900'
                )}
              >
                🏢 Dagupan
              </button>
              <button
                type="button"
                onClick={() => setBranchFilter('manila_branch')}
                className={cn(
                  'px-3 py-1.5 rounded-md transition',
                  branchFilter === 'manila_branch'
                    ? 'bg-white text-blue-700 shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-900'
                )}
              >
                🏙️ Manila
              </button>
            </div>

            {/* Priority Filter */}
            <div className="flex items-center gap-1.5">
              <Zap className="h-3.5 w-3.5 text-zinc-400" />
              <select
                value={priorityFilter}
                onChange={(e) => setPriorityFilter(e.target.value)}
                className="rounded-lg border border-zinc-300 bg-white py-1.5 px-2.5 text-xs font-medium text-zinc-700 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
              >
                <option value="all">All Priorities</option>
                <option value="Rush">⚡ Rush Only</option>
                <option value="High">🔺 High</option>
                <option value="Normal">Normal</option>
                <option value="Low">Low</option>
              </select>
            </div>

            {/* Area Filter */}
            <div className="flex items-center gap-1.5">
              <Building className="h-3.5 w-3.5 text-zinc-400" />
              <select
                value={areaFilter}
                onChange={(e) => setAreaFilter(e.target.value)}
                className="rounded-lg border border-zinc-300 bg-white py-1.5 px-2.5 text-xs font-medium text-zinc-700 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
              >
                <option value="all">All Production Areas</option>
                <option value="Large Format Printing">Large Format Printing</option>
                <option value="Digital Press">Digital Press</option>
                <option value="Sublimation & Apparel">Sublimation & Apparel</option>
                <option value="Signage Fabrication">Signage Fabrication</option>
                <option value="Finishing & Lamination">Finishing & Lamination</option>
              </select>
            </div>

            {/* View Mode Toggle: Kanban vs Table */}
            <div className="flex rounded-lg border border-zinc-200 p-0.5 bg-zinc-50">
              <button
                type="button"
                onClick={() => setViewMode('kanban')}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition',
                  viewMode === 'kanban'
                    ? 'bg-white text-blue-700 shadow-sm'
                    : 'text-zinc-600 hover:text-zinc-900'
                )}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
                <span>Kanban Board</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('table')}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition',
                  viewMode === 'table'
                    ? 'bg-white text-blue-700 shadow-sm'
                    : 'text-zinc-600 hover:text-zinc-900'
                )}
              >
                <TableIcon className="h-3.5 w-3.5" />
                <span>Tabbed Table</span>
              </button>
            </div>
          </div>
        </div>

        {/* View Mode 1: 7-STAGE KANBAN BOARD */}
        {viewMode === 'kanban' ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-3.5 items-start">
            {KANBAN_STAGES.map((col) => {
              // Group jobs for this column
              const colJobs = filteredJobs.filter((j) => {
                if (col.id === 'Queued') return j.stage_status === 'Queued' || j.stage_status === 'Pending'
                if (col.id === 'Printing') return j.stage_status === 'Printing' || j.stage_status === 'In_Production'
                if (col.id === 'Ready') return j.stage_status === 'Ready' || j.stage_status === 'Ready_For_Pickup'
                if (col.id === 'Done') return j.stage_status === 'Done' || j.stage_status === 'Completed'
                return j.stage_status === col.id
              })

              return (
                <div
                  key={col.id}
                  className={cn(
                    'flex flex-col rounded-2xl border p-2.5 min-h-[500px] shadow-2xs',
                    col.color,
                    col.topBand
                  )}
                >
                  {/* Column Header */}
                  <div className="flex items-center justify-between pb-2.5 border-b border-zinc-200/80 mb-2.5">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className={cn('h-2 w-2 rounded-full shrink-0', col.dotColor)} />
                      <span className="text-xs font-bold text-zinc-800 tracking-tight truncate">
                        {col.title}
                      </span>
                    </div>
                    <span
                      className={cn(
                        'inline-flex items-center justify-center rounded-full px-2 py-0.5 text-[11px] font-bold shrink-0',
                        col.badgeBg
                      )}
                    >
                      {colJobs.length}
                    </span>
                  </div>

                  {/* Cards Container */}
                  <div className="space-y-2.5 flex-1 overflow-y-auto max-h-[720px] pr-0.5">
                    {colJobs.length > 0 ? (
                      colJobs.map((job) => {
                        const next = getStageNext(job.stage_status)
                        const prev = getStagePrev(job.stage_status)
                        const overdue = isOverdue(job.deadline)
                        const priorityBadge = getPriorityBadge(job.priority)
                        const customer = job.sales_orders?.customers
                        const loyaltyInfo = customer
                          ? getLoyaltyBadge(customer.loyalty_tier, customer.customer_type)
                          : null

                        const isCompletedStage = job.stage_status === 'Done' || job.stage_status === 'Completed'

                        return (
                          <div
                            key={job.id}
                            className={cn(
                              'rounded-xl border bg-white p-3 shadow-xs hover:shadow-md transition-all flex flex-col gap-2',
                              overdue && !isCompletedStage
                                ? 'ring-2 ring-red-400 ring-offset-1 border-red-300'
                                : job.priority === 'Rush'
                                ? 'ring-1 ring-red-300 border-red-200'
                                : 'border-zinc-200'
                            )}
                          >
                            {/* Card Header: Job Number & Priority/Overdue Badges */}
                            <div className="flex items-start justify-between gap-1">
                              <span className="font-mono text-xs font-bold text-blue-700">
                                {job.job_number}
                              </span>
                              <div className="flex flex-wrap items-center gap-1 justify-end">
                                {priorityBadge && (
                                  <span
                                    className={cn(
                                      'text-[10px] px-1.5 py-0.5 rounded border',
                                      priorityBadge.className
                                    )}
                                  >
                                    {priorityBadge.label}
                                  </span>
                                )}
                                {overdue && !isCompletedStage && (
                                  <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-red-600 bg-red-50 border border-red-200 px-1 py-0.5 rounded">
                                    <AlertTriangle className="h-2.5 w-2.5" />
                                    OVERDUE
                                  </span>
                                )}
                              </div>
                            </div>

                            {/* Customer & Loyalty Badge */}
                            <div>
                              <p className="text-xs font-semibold text-zinc-900 truncate flex items-center gap-1">
                                <span className="truncate">
                                  {customer?.name || 'Walk-in Customer'}
                                </span>
                              </p>
                              {loyaltyInfo && (
                                <div className="mt-0.5">
                                  <span
                                    className={cn(
                                      'inline-flex items-center gap-0.5 text-[10px] font-semibold px-1.5 py-0.2 rounded border',
                                      loyaltyInfo.badgeClass
                                    )}
                                  >
                                    {loyaltyInfo.label}
                                  </span>
                                </div>
                              )}
                              {job.sales_orders && (
                                <p className="text-[10px] text-zinc-400 font-mono mt-0.5">
                                  SO: {job.sales_orders.order_number}
                                </p>
                              )}
                            </div>

                            {/* Production Area & Progress Dots */}
                            <div className="space-y-1.5">
                              <div className="text-[10px] text-zinc-700 bg-indigo-50/70 rounded-md px-2 py-1 border border-indigo-100 flex items-center justify-between gap-1 font-semibold">
                                <span className="truncate flex items-center gap-1">
                                  <Layers className="h-2.5 w-2.5 text-indigo-600 shrink-0" />
                                  {job.production_area || 'General Printing'}
                                </span>
                                <span className="text-[9px] text-indigo-700 font-bold shrink-0">
                                  Step {col.stepNum}/7
                                </span>
                              </div>
                              <div className="grid grid-cols-7 gap-0.5">
                                {[1, 2, 3, 4, 5, 6, 7].map((sIdx) => (
                                  <span
                                    key={sIdx}
                                    className={cn(
                                      'h-1 rounded-full',
                                      sIdx <= col.stepNum ? col.dotColor : 'bg-zinc-200'
                                    )}
                                  />
                                ))}
                              </div>
                            </div>

                            {/* Vehicle / Cost Badges if set */}
                            {(job.dispatch_vehicle || (Number(job.estimated_cost) || 0) > 0) && (
                              <div className="flex flex-wrap items-center gap-1 text-[10px]">
                                {job.dispatch_vehicle && (
                                  <span className="inline-flex items-center gap-0.5 rounded bg-blue-50 border border-blue-200 px-1.5 py-0.5 font-semibold text-blue-700">
                                    <Truck className="h-2.5 w-2.5" /> {job.dispatch_vehicle}
                                  </span>
                                )}
                                {(Number(job.estimated_cost) || 0) > 0 && (
                                  <span className="inline-flex items-center gap-0.5 rounded bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 font-semibold text-emerald-700">
                                    <DollarSign className="h-2.5 w-2.5" /> ₱{Number(job.estimated_cost).toLocaleString()}
                                  </span>
                                )}
                              </div>
                            )}

                            {/* Specifications snippet */}
                            {job.specifications && (
                              <p className="text-[10px] text-zinc-500 italic line-clamp-2 bg-amber-50/40 p-1 rounded border border-amber-100">
                                📐 {job.specifications}
                              </p>
                            )}

                            {/* Operator + Branch */}
                            <div className="flex items-center justify-between text-[10px] text-zinc-500">
                              {job.assigned_operator ? (
                                <span className="flex items-center gap-0.5 truncate max-w-[110px]" title={job.assigned_operator}>
                                  <User2 className="h-2.5 w-2.5 shrink-0 text-zinc-400" />
                                  <span className="truncate">{job.assigned_operator}</span>
                                </span>
                              ) : (
                                <span className="text-zinc-400 italic">Unassigned</span>
                              )}
                              <span className="font-medium shrink-0">
                                {job.branch_id === 'manila_branch' ? '🏙️ Manila' : '🏢 Dagupan'}
                              </span>
                            </div>

                            {/* Deadline & Artwork */}
                            <div className="flex items-center justify-between text-[10px] text-zinc-500 pt-1 border-t border-zinc-100">
                              <span
                                className={cn(
                                  'flex items-center gap-1',
                                  overdue && !isCompletedStage ? 'text-red-600 font-bold' : ''
                                )}
                              >
                                <Calendar className="h-2.5 w-2.5 text-zinc-400" />
                                {formatDate(job.deadline)}
                              </span>

                              {job.artwork_url ? (
                                <a
                                  href={job.artwork_url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-blue-600 hover:text-blue-800 flex items-center gap-0.5 font-medium"
                                  title="View Artwork Asset"
                                >
                                  Proof <ExternalLink className="h-2 w-2" />
                                </a>
                              ) : (
                                <span className="text-[9px] text-zinc-300">No proof</span>
                              )}
                            </div>

                            {/* Footer Actions: Ticket Modal & Progression */}
                            <div className="flex items-center justify-between pt-2 border-t border-zinc-100 gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedJob(job)
                                  setShowTicketModal(true)
                                }}
                                className="inline-flex items-center gap-0.5 rounded px-2 py-1 text-[10px] font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 transition border border-indigo-200"
                                title="Open Printable Job Ticket"
                              >
                                <FileText className="h-2.5 w-2.5" /> Ticket
                              </button>

                              <div className="flex items-center gap-1">
                                {prev && (
                                  <button
                                    type="button"
                                    onClick={() => handleUpdateStage(job.id, prev)}
                                    className="inline-flex items-center gap-0.5 rounded px-1.5 py-1 text-[10px] font-semibold text-zinc-600 hover:bg-zinc-100 border border-zinc-200 transition"
                                    title={`Move back to ${prev.replace(/_/g, ' ')}`}
                                  >
                                    <ChevronLeft className="h-3 w-3" />
                                  </button>
                                )}

                                {next ? (
                                  <button
                                    type="button"
                                    onClick={() => handleUpdateStage(job.id, next)}
                                    className="inline-flex items-center gap-0.5 rounded bg-blue-600 px-2 py-1 text-[10px] font-bold text-white hover:bg-blue-700 transition"
                                    title={`Advance to ${next.replace(/_/g, ' ')}`}
                                  >
                                    <span>Next</span>
                                    <ChevronRight className="h-3 w-3" />
                                  </button>
                                ) : (
                                  <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                                    <Check className="h-3 w-3" /> Done
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        )
                      })
                    ) : (
                      <div className="h-28 flex flex-col items-center justify-center rounded-lg border border-dashed border-zinc-200 text-center p-3">
                        <span className="text-[11px] text-zinc-400">Queue is empty</span>
                      </div>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        ) : (
          /* View Mode 2: TABBED TABLE VIEW */
          <div className="rounded-xl border border-zinc-200 bg-white shadow-sm overflow-hidden">
            {/* Tabs */}
            <div className="flex border-b border-zinc-200 overflow-x-auto bg-zinc-50/50 px-4 pt-2">
              <button
                type="button"
                onClick={() => setActiveTabStage('all')}
                className={cn(
                  'border-b-2 px-4 py-2.5 text-xs font-semibold whitespace-nowrap transition',
                  activeTabStage === 'all'
                    ? 'border-blue-600 text-blue-600'
                    : 'border-transparent text-zinc-500 hover:text-zinc-800'
                )}
              >
                All Jobs ({jobs.length})
              </button>
              {KANBAN_STAGES.map((s) => {
                const count = jobs.filter((j) => {
                  if (s.id === 'Queued') return j.stage_status === 'Queued' || j.stage_status === 'Pending'
                  if (s.id === 'Printing') return j.stage_status === 'Printing' || j.stage_status === 'In_Production'
                  if (s.id === 'Ready') return j.stage_status === 'Ready' || j.stage_status === 'Ready_For_Pickup'
                  if (s.id === 'Done') return j.stage_status === 'Done' || j.stage_status === 'Completed'
                  return j.stage_status === s.id
                }).length

                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setActiveTabStage(s.id)}
                    className={cn(
                      'border-b-2 px-4 py-2.5 text-xs font-semibold whitespace-nowrap transition',
                      activeTabStage === s.id
                        ? 'border-blue-600 text-blue-600'
                        : 'border-transparent text-zinc-500 hover:text-zinc-800'
                    )}
                  >
                    {s.title} ({count})
                  </button>
                )
              })}
            </div>

            {/* Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm text-zinc-600">
                <thead className="border-b border-zinc-200 bg-zinc-50 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                  <tr>
                    <th scope="col" className="px-5 py-3.5">Job Order #</th>
                    <th scope="col" className="px-4 py-3.5">Priority</th>
                    <th scope="col" className="px-5 py-3.5">Customer & Loyalty</th>
                    <th scope="col" className="px-4 py-3.5">Sales Order</th>
                    <th scope="col" className="px-4 py-3.5">Production Area & Branch</th>
                    <th scope="col" className="px-4 py-3.5">Operator</th>
                    <th scope="col" className="px-4 py-3.5">Current Stage</th>
                    <th scope="col" className="px-4 py-3.5">Deadline</th>
                    <th scope="col" className="px-4 py-3.5">Artwork</th>
                    <th scope="col" className="px-5 py-3.5 text-center">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200">
                  {isLoading ? (
                    Array.from({ length: 4 }).map((_, i) => (
                      <tr key={i} className="animate-pulse">
                        <td className="px-5 py-4"><div className="h-4 w-24 rounded bg-zinc-200" /></td>
                        <td className="px-4 py-4"><div className="h-4 w-12 rounded bg-zinc-200" /></td>
                        <td className="px-5 py-4"><div className="h-4 w-36 rounded bg-zinc-200" /></td>
                        <td className="px-4 py-4"><div className="h-4 w-20 rounded bg-zinc-200" /></td>
                        <td className="px-4 py-4"><div className="h-4 w-28 rounded bg-zinc-200" /></td>
                        <td className="px-4 py-4"><div className="h-4 w-20 rounded bg-zinc-200" /></td>
                        <td className="px-4 py-4"><div className="h-5 w-20 rounded-full bg-zinc-200" /></td>
                        <td className="px-4 py-4"><div className="h-4 w-20 rounded bg-zinc-200" /></td>
                        <td className="px-4 py-4"><div className="h-4 w-12 rounded bg-zinc-200" /></td>
                        <td className="px-5 py-4"><div className="h-6 w-24 rounded bg-zinc-200 mx-auto" /></td>
                      </tr>
                    ))
                  ) : pagedJobs.length > 0 ? (
                    pagedJobs.map((job) => {
                      const next = getStageNext(job.stage_status)
                      const prev = getStagePrev(job.stage_status)
                      const overdue = isOverdue(job.deadline)
                      const priorityBadge = getPriorityBadge(job.priority)
                      const customer = job.sales_orders?.customers
                      const loyaltyInfo = customer
                        ? getLoyaltyBadge(customer.loyalty_tier, customer.customer_type)
                        : null
                      const isCompletedStage = job.stage_status === 'Done' || job.stage_status === 'Completed'

                      return (
                        <tr key={job.id} className="hover:bg-zinc-50/70 transition-colors">
                          <td className="px-5 py-4">
                            <span className="font-mono text-xs font-bold text-blue-700">
                              {job.job_number}
                            </span>
                          </td>
                          <td className="px-4 py-4">
                            {priorityBadge ? (
                              <span className={cn('text-xs px-2 py-0.5 rounded border font-semibold', priorityBadge.className)}>
                                {priorityBadge.label}
                              </span>
                            ) : (
                              <span className="text-xs text-zinc-500">Normal</span>
                            )}
                          </td>
                          <td className="px-5 py-4">
                            <p className="font-semibold text-zinc-900 truncate">
                              {customer?.name || 'Walk-in Customer'}
                            </p>
                            {loyaltyInfo && (
                              <span className={cn('inline-block text-[10px] font-semibold px-1.5 py-0.2 rounded border mt-0.5', loyaltyInfo.badgeClass)}>
                                {loyaltyInfo.label}
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-4">
                            {job.sales_orders ? (
                              <span className="text-xs text-zinc-600 font-mono">
                                {job.sales_orders.order_number}
                              </span>
                            ) : (
                              <span className="text-xs text-zinc-400 italic">None</span>
                            )}
                          </td>
                          <td className="px-4 py-4 text-xs">
                            <p className="text-zinc-800 font-medium">{job.production_area || 'General Printing'}</p>
                            <p className="text-zinc-500 text-[11px]">
                              {job.branch_id === 'manila_branch' ? '🏙️ Manila' : '🏢 Dagupan'}
                            </p>
                          </td>
                          <td className="px-4 py-4 text-xs text-zinc-600">
                            {job.assigned_operator || <span className="text-zinc-400 italic">Unassigned</span>}
                          </td>
                          <td className="px-4 py-4">
                            <span className={cn('inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold', getStageBadgeColor(job.stage_status))}>
                              {job.stage_status.replace(/_/g, ' ')}
                            </span>
                          </td>
                          <td className="px-4 py-4 text-xs">
                            <span className={cn(overdue && !isCompletedStage ? 'text-red-600 font-bold' : 'text-zinc-600')}>
                              {formatDate(job.deadline)}
                            </span>
                          </td>
                          <td className="px-4 py-4 text-xs">
                            {job.artwork_url ? (
                              <a
                                href={job.artwork_url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-blue-600 hover:underline flex items-center gap-1 font-medium"
                              >
                                Proof <ExternalLink className="h-3 w-3" />
                              </a>
                            ) : (
                              <span className="text-zinc-400 text-xs">None</span>
                            )}
                          </td>
                          <td className="px-5 py-4 text-center">
                            <div className="flex items-center justify-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedJob(job)
                                  setShowTicketModal(true)
                                }}
                                className="rounded border border-indigo-200 bg-indigo-50 px-2 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-100 transition flex items-center gap-1"
                                title="Open Job Ticket"
                              >
                                <FileText className="h-3 w-3" /> Ticket
                              </button>

                              {prev && (
                                <button
                                  type="button"
                                  onClick={() => handleUpdateStage(job.id, prev)}
                                  className="rounded border border-zinc-200 bg-white px-2 py-1 text-xs font-medium text-zinc-600 hover:bg-zinc-50"
                                  title={`Back to ${prev.replace(/_/g, ' ')}`}
                                >
                                  Back
                                </button>
                              )}
                              {next ? (
                                <button
                                  type="button"
                                  onClick={() => handleUpdateStage(job.id, next)}
                                  className="rounded bg-blue-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-blue-700 transition"
                                >
                                  Advance to {next.replace(/_/g, ' ')}
                                </button>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                                  <Check className="h-3.5 w-3.5" /> Completed
                                </span>
                              )}
                            </div>
                          </td>
                        </tr>
                      )
                    })
                  ) : (
                    <tr>
                      <td colSpan={10} className="px-6 py-12 text-center text-zinc-500 text-xs">
                        No job orders in this view. Create a new job order above.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination Footer (20 lines max) */}
            <TablePagination
              currentPage={tablePage}
              totalItems={filteredJobs.length}
              pageSize={10}
              onPageChange={setTablePage}
              itemLabel="print jobs"
            />
          </div>
        )}
      </div>

      {/* Create Job Order Modal */}
      <JobOrderFormModal
        isOpen={isModalOpen}
        onClose={() => {
          setIsModalOpen(false)
          setPreselectedOrderId(null)
        }}
        onSuccess={handleJobCreated}
        salesOrders={salesOrders}
        defaultBranch={branchFilter !== 'all' ? branchFilter : 'dagupan_main'}
        preselectedOrderId={preselectedOrderId}
      />

      {/* Printable Job Ticket Modal */}
      <JobTicketModal
        job={selectedJob}
        isOpen={showTicketModal}
        onClose={() => {
          setShowTicketModal(false)
          setSelectedJob(null)
        }}
        onUpdateStage={handleUpdateStage}
      />
    </DashboardShell>
  )
}
