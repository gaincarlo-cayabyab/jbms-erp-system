'use client'

import { useState, useEffect, useMemo, useRef, useTransition } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { toast } from 'sonner'
import DashboardShell from '@/components/dashboard-shell'
import ProductionSummaryCards from './production-summary-cards'
import JobOrderFormModal from './job-order-form-modal'
import JobTicketModal from './job-ticket-modal'
import TablePagination from '@/components/ui/table-pagination'
import { useConfirm } from '@/components/ui/confirm-dialog'
import ManagerPinModal from '@/components/ui/manager-pin-modal'
import { createClient } from '@/lib/supabase/client'
import { fetchPagedQuery } from '@/lib/supabase/paged-query'
import { JobOrder, JobStageStatus, JobPriority } from '@/types/production'
import { SalesOrder } from '@/types/sales'
import { getLoyaltyBadge } from '@/components/pos/pos-customer-selector'
import { requestAppFullscreen } from '@/components/ui/auto-fullscreen'
import { soundEffects } from '@/lib/sound-effects'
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
  Edit2,
  Ban,
  Trash2,
  GripVertical,
  RotateCcw,
  Eye,
  EyeOff,
} from 'lucide-react'

const KANBAN_STAGES: Array<{
  id: JobStageStatus
  stepNum: number
  title: string
  shortTitle: string
  emoji: string
  color: string
  topBand: string
  badgeBg: string
  pillActive: string
  dotColor: string
  barHex: string
}> = [
  {
    id: 'Queued',
    stepNum: 1,
    title: 'Queued',
    shortTitle: 'Queued',
    emoji: '📋',
    color: 'border-slate-200 bg-slate-50/70',
    topBand: 'border-t-4 border-t-slate-500',
    badgeBg: 'bg-slate-200 text-slate-800',
    pillActive: 'bg-slate-700 text-white border-slate-700',
    dotColor: 'bg-slate-500',
    barHex: '#64748B',
  },
  {
    id: 'Pre_Press',
    stepNum: 2,
    title: 'Pre-Press / Film',
    shortTitle: 'Pre-Press',
    emoji: '🎨',
    color: 'border-amber-200 bg-amber-50/40',
    topBand: 'border-t-4 border-t-amber-500',
    badgeBg: 'bg-amber-100 text-amber-800',
    pillActive: 'bg-amber-500 text-white border-amber-500',
    dotColor: 'bg-amber-500',
    barHex: '#F59E0B',
  },
  {
    id: 'Printing',
    stepNum: 3,
    title: 'Printing',
    shortTitle: 'Printing',
    emoji: '🖨️',
    color: 'border-blue-200 bg-blue-50/40',
    topBand: 'border-t-4 border-t-blue-600',
    badgeBg: 'bg-blue-100 text-blue-800',
    pillActive: 'bg-blue-600 text-white border-blue-600',
    dotColor: 'bg-blue-600',
    barHex: '#2563EB',
  },
  {
    id: 'Finishing',
    stepNum: 4,
    title: 'Sewing / Cut',
    shortTitle: 'Sewing / Cut',
    emoji: '✂️',
    color: 'border-purple-200 bg-purple-50/40',
    topBand: 'border-t-4 border-t-purple-600',
    badgeBg: 'bg-purple-100 text-purple-800',
    pillActive: 'bg-purple-600 text-white border-purple-600',
    dotColor: 'bg-purple-600',
    barHex: '#7C3AED',
  },
  {
    id: 'Quality_Check',
    stepNum: 5,
    title: 'QC Check',
    shortTitle: 'QC Check',
    emoji: '🔍',
    color: 'border-teal-200 bg-teal-50/40',
    topBand: 'border-t-4 border-t-teal-600',
    badgeBg: 'bg-teal-100 text-teal-800',
    pillActive: 'bg-teal-600 text-white border-teal-600',
    dotColor: 'bg-teal-600',
    barHex: '#0D9488',
  },
  {
    id: 'Ready',
    stepNum: 6,
    title: 'Ready Pickup',
    shortTitle: 'Ready',
    emoji: '📦',
    color: 'border-orange-200 bg-orange-50/40',
    topBand: 'border-t-4 border-t-orange-500',
    badgeBg: 'bg-orange-100 text-orange-800',
    pillActive: 'bg-orange-500 text-white border-orange-500',
    dotColor: 'bg-orange-500',
    barHex: '#F97316',
  },
  {
    id: 'Done',
    stepNum: 7,
    title: 'Claimed',
    shortTitle: 'Claimed',
    emoji: '✅',
    color: 'border-emerald-200 bg-emerald-50/40',
    topBand: 'border-t-4 border-t-emerald-600',
    badgeBg: 'bg-emerald-100 text-emerald-800',
    pillActive: 'bg-emerald-600 text-white border-emerald-600',
    dotColor: 'bg-emerald-600',
    barHex: '#059669',
  },
]

function matchesStageColumn(jobStage: JobStageStatus, colId: JobStageStatus): boolean {
  if (colId === 'Queued') return jobStage === 'Queued' || jobStage === 'Pending'
  if (colId === 'Printing') return jobStage === 'Printing' || jobStage === 'In_Production'
  if (colId === 'Ready') return jobStage === 'Ready' || jobStage === 'Ready_For_Pickup'
  if (colId === 'Done') return jobStage === 'Done' || jobStage === 'Completed'
  return jobStage === colId
}

function getStageLabel(stage: JobStageStatus): string {
  const found = KANBAN_STAGES.find((s) => matchesStageColumn(stage, s.id))
  if (found) return found.title
  if (stage === 'Cancelled') return 'Voided'
  return stage.replace(/_/g, ' ')
}

function normalizeStageToCanonical(stage: JobStageStatus): JobStageStatus {
  if (stage === 'Pending') return 'Queued'
  if (stage === 'In_Production') return 'Printing'
  if (stage === 'Ready_For_Pickup') return 'Ready'
  if (stage === 'Completed') return 'Done'
  return stage
}

function getInitials(name?: string | null): string {
  if (!name) return 'OP'
  const parts = name.trim().split(/\s+/)
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase()
}

export default function ProductionView() {
  const searchParams = useSearchParams()
  const confirm = useConfirm()
  const boardScrollRef = useRef<HTMLDivElement>(null)
  const laneRefs = useRef<Record<string, HTMLDivElement | null>>({})

  const [jobs, setJobs] = useState<JobOrder[]>([])
  const [salesOrders, setSalesOrders] = useState<SalesOrder[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [fetchError, setFetchError] = useState<string | null>(null)

  const [searchQuery, setSearchQuery] = useState('')
  const [areaFilter, setAreaFilter] = useState('all')
  const [branchFilter, setBranchFilter] = useState<'all' | 'dagupan_main' | 'manila_branch'>('all')
  const [priorityFilter, setPriorityFilter] = useState<string>('all')
  const [hideEmptyCols, setHideEmptyCols] = useState(false)

  const [viewMode, setViewMode] = useState<'kanban' | 'table'>('kanban')
  const [tablePage, setTablePage] = useState(1)
  const [activeTabStage, setActiveTabStage] = useState<string>('all')

  const [isModalOpen, setIsModalOpen] = useState(false)
  const [jobToEdit, setJobToEdit] = useState<JobOrder | null>(null)
  const [preselectedOrderId, setPreselectedOrderId] = useState<string | null>(null)
  const [showFloorStats, setShowFloorStats] = useState(false)
  const [showOrderQueueBar, setShowOrderQueueBar] = useState(true)
  const [selectedJob, setSelectedJob] = useState<JobOrder | null>(null)
  const [showTicketModal, setShowTicketModal] = useState(false)

  // Drag & Drop state
  const [draggedJobId, setDraggedJobId] = useState<string | null>(null)
  const [dragOverStage, setDragOverStage] = useState<JobStageStatus | null>(null)

  // Delete PIN Authorization state
  const [pinModalOpen, setPinModalOpen] = useState(false)
  const [pendingDeleteJob, setPendingDeleteJob] = useState<JobOrder | null>(null)

  const [isPending, startTransition] = useTransition()

  // URL query params: /production?new=true&orderId=..., ?search=...
  useEffect(() => {
    const ordId = searchParams.get('orderId')
    if (ordId) {
      setJobToEdit(null)
      setPreselectedOrderId(ordId)
      setIsModalOpen(true)
    } else if (searchParams.get('new') === 'true') {
      setJobToEdit(null)
      setIsModalOpen(true)
    }
    const qParam = searchParams.get('search')
    if (qParam) {
      setSearchQuery(qParam)
    }
  }, [searchParams])

  // Load Job Orders & Paginated Sales Orders from Supabase
  const loadData = async () => {
    setIsLoading(true)
    setFetchError(null)
    try {
      const supabase = createClient()

      const [jobRes, soList] = await Promise.all([
        supabase
          .from('job_orders')
          .select('*, sales_orders(*, customers(*))')
          .order('created_at', { ascending: false }),
        fetchPagedQuery<SalesOrder>((from, to) =>
          supabase
            .from('sales_orders')
            .select('*, customers(*), items:sales_order_items(*)', { count: 'exact' })
            .order('created_at', { ascending: false })
            .range(from, to)
        ),
      ])

      if (jobRes.error) throw new Error(jobRes.error.message)

      setJobs((jobRes.data as JobOrder[]) || [])
      setSalesOrders(soList || [])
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

  const handleJobSaved = (savedJob: JobOrder, isEdit?: boolean) => {
    if (isEdit) {
      setJobs((prev) => prev.map((j) => (j.id === savedJob.id ? savedJob : j)))
      if (selectedJob && selectedJob.id === savedJob.id) {
        setSelectedJob(savedJob)
      }
      soundEffects.success()
      toast.success(`Job Ticket "${savedJob.job_number}" updated cleanly.`)
    } else {
      setJobs((prev) => [savedJob, ...prev])
      soundEffects.success()
      toast.success(`Job Ticket "${savedJob.job_number}" created and queued.`)
    }
  }

  // Update job order stage directly (buttons, dropdown, modal, or drag-and-drop)
  const handleUpdateStage = async (jobId: string, nextStage: JobStageStatus) => {
    const targetJob = jobs.find((j) => j.id === jobId)
    if (!targetJob) return
    const currentCanonical = normalizeStageToCanonical(targetJob.stage_status)
    if (currentCanonical === nextStage) return

    try {
      setJobs((prev) => prev.map((j) => (j.id === jobId ? { ...j, stage_status: nextStage } : j)))
      if (selectedJob && selectedJob.id === jobId) {
        setSelectedJob((prev) => (prev ? { ...prev, stage_status: nextStage } : null))
      }

      const supabase = createClient()
      const { error } = await supabase
        .from('job_orders')
        .update({ stage_status: nextStage })
        .eq('id', jobId)

      if (error) throw new Error(error.message)

      if (targetJob.sales_order_id) {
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
        } else if (nextStage === 'Cancelled') {
          await supabase
            .from('sales_orders')
            .update({ order_status: 'Pending', fulfillment_status: 'pending_staging' })
            .eq('id', targetJob.sales_order_id)
        } else if (['Pre_Press', 'Printing', 'Finishing', 'Quality_Check', 'Queued'].includes(nextStage)) {
          await supabase
            .from('sales_orders')
            .update({ order_status: 'In_Production', fulfillment_status: 'in_production' })
            .eq('id', targetJob.sales_order_id)
        }
      }

      toast.success(`Moved ${targetJob.job_number} to ${getStageLabel(nextStage)}.`)
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to update stage'
      toast.error(`Error updating stage: ${msg}`)
      loadData()
    }
  }

  // Open Edit Modal
  const handleOpenEdit = (job: JobOrder) => {
    setPreselectedOrderId(null)
    setJobToEdit(job)
    setIsModalOpen(true)
  }

  // Void / Cancel Job (preserves record in Voided history & releases linked order back to pending queue)
  const handleVoidJob = async (job: JobOrder) => {
    const confirmed = await confirm({
      title: `Void Job Ticket ${job.job_number}?`,
      message: `This marks ${job.job_number} as Voided/Cancelled without deleting audit history${job.sales_orders ? ` and returns linked order ${job.sales_orders.order_number} back to pending pickup queue` : ''}. You can restore it anytime from Table → Voided.`,
      confirmText: 'Void Ticket',
      cancelText: 'Keep Active',
      variant: 'warning',
    })
    if (!confirmed) return

    try {
      const stamp = new Date().toLocaleDateString('en-PH')
      const voidNote = `${job.notes ? `${job.notes}\n` : ''}[VOIDED ${stamp}] Cancelled from shop floor`
      setJobs((prev) =>
        prev.map((j) => (j.id === job.id ? { ...j, stage_status: 'Cancelled', notes: voidNote } : j))
      )
      if (selectedJob?.id === job.id) {
        setShowTicketModal(false)
        setSelectedJob(null)
      }

      const supabase = createClient()
      const { error } = await supabase
        .from('job_orders')
        .update({ stage_status: 'Cancelled', notes: voidNote })
        .eq('id', job.id)

      if (error) throw new Error(error.message)

      if (job.sales_order_id) {
        await supabase
          .from('sales_orders')
          .update({ order_status: 'Pending', fulfillment_status: 'pending_staging' })
          .eq('id', job.sales_order_id)
      }

      soundEffects.success()
      toast.success(`Ticket ${job.job_number} marked as Voided.`)
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to void ticket'
      toast.error(`Unable to void ticket: ${msg}`)
      loadData()
    }
  }

  // Permanent Delete (protected by Manager/Admin PIN)
  const handleRequestDelete = (job: JobOrder) => {
    setPendingDeleteJob(job)
    setPinModalOpen(true)
  }

  const handleAuthorizedDelete = async ({ authorizedBy, role }: { authorizedBy: string; role: string; reason: string }) => {
    if (!pendingDeleteJob) return
    try {
      const supabase = createClient()
      const { error } = await supabase
        .from('job_orders')
        .delete()
        .eq('id', pendingDeleteJob.id)

      if (error) throw new Error(error.message)

      if (pendingDeleteJob.sales_order_id) {
        await supabase
          .from('sales_orders')
          .update({ order_status: 'Pending', fulfillment_status: 'pending_staging' })
          .eq('id', pendingDeleteJob.sales_order_id)
      }

      setJobs((prev) => prev.filter((j) => j.id !== pendingDeleteJob.id))
      if (selectedJob?.id === pendingDeleteJob.id) {
        setShowTicketModal(false)
        setSelectedJob(null)
      }

      soundEffects.success()
      toast.success(`Job Ticket ${pendingDeleteJob.job_number} permanently deleted by ${authorizedBy} (${role}).`)
      setPinModalOpen(false)
      setPendingDeleteJob(null)
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to delete job ticket'
      toast.error(msg)
      throw err
    }
  }

  // Filtered jobs
  const filteredJobs = useMemo(() => {
    return jobs.filter((job) => {
      if (viewMode === 'table') {
        if (activeTabStage === 'Cancelled') {
          if (job.stage_status !== 'Cancelled') return false
        } else if (activeTabStage === 'all') {
          if (job.stage_status === 'Cancelled') return false
        } else if (!matchesStageColumn(job.stage_status, activeTabStage as JobStageStatus)) {
          return false
        }
      } else {
        // Active Kanban hides Voided/Cancelled tickets (accessible in Table → Voided)
        if (job.stage_status === 'Cancelled') return false
      }

      if (branchFilter !== 'all') {
        const jBranch = job.branch_id || 'dagupan_main'
        if (jBranch !== branchFilter) return false
      }

      if (priorityFilter !== 'all') {
        const jPriority = job.priority || 'Normal'
        if (jPriority !== priorityFilter) return false
      }

      if (areaFilter !== 'all' && job.production_area !== areaFilter) {
        return false
      }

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

  const cancelledCount = useMemo(
    () => jobs.filter((j) => j.stage_status === 'Cancelled').length,
    [jobs]
  )

  const pendingPrintOrders = useMemo(() => {
    const linkedIds = new Set(
      jobs.filter((j) => j.stage_status !== 'Cancelled').map((j) => j.sales_order_id).filter(Boolean)
    )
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
      const count = jobs.filter((j) => j.stage_status !== 'Cancelled' && matchesStageColumn(j.stage_status, col.id)).length
      return {
        id: col.id,
        stage: col.shortTitle,
        count,
        fill: col.barHex,
      }
    })
  }, [jobs])

  const visibleKanbanStages = useMemo(() => {
    if (!hideEmptyCols) return KANBAN_STAGES
    const nonEmpty = KANBAN_STAGES.filter((col) =>
      filteredJobs.some((j) => matchesStageColumn(j.stage_status, col.id))
    )
    return nonEmpty.length > 0 ? nonEmpty : KANBAN_STAGES.slice(0, 3)
  }, [hideEmptyCols, filteredJobs])

  const scrollBoard = (dir: 'left' | 'right') => {
    if (!boardScrollRef.current) return
    boardScrollRef.current.scrollBy({
      left: dir === 'left' ? -330 : 330,
      behavior: 'smooth',
    })
  }

  const jumpToStage = (stageId: JobStageStatus) => {
    if (viewMode === 'table') {
      setActiveTabStage(stageId)
      return
    }
    const el = laneRefs.current[stageId]
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' })
    }
  }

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
    switch (normalizeStageToCanonical(current)) {
      case 'Queued':
        return 'Pre_Press'
      case 'Pre_Press':
        return 'Printing'
      case 'Printing':
        return 'Finishing'
      case 'Finishing':
        return 'Quality_Check'
      case 'Quality_Check':
        return 'Ready'
      case 'Ready':
        return 'Done'
      default:
        return null
    }
  }

  const getStagePrev = (current: JobStageStatus): JobStageStatus | null => {
    switch (normalizeStageToCanonical(current)) {
      case 'Pre_Press':
        return 'Queued'
      case 'Printing':
        return 'Pre_Press'
      case 'Finishing':
        return 'Printing'
      case 'Quality_Check':
        return 'Finishing'
      case 'Ready':
        return 'Quality_Check'
      case 'Done':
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
          className: 'bg-rose-100 text-rose-700 border-rose-300 font-bold animate-pulse',
        }
      case 'High':
        return {
          label: '▲ High',
          className: 'bg-amber-100 text-amber-800 border-amber-300 font-bold',
        }
      case 'Low':
        return {
          label: 'Low',
          className: 'bg-slate-100 text-slate-600 border-slate-200',
        }
      default:
        return null
    }
  }

  const getStageBadgeColor = (stage: string) => {
    switch (stage) {
      case 'Queued':
      case 'Pending':
        return 'bg-slate-100 text-slate-700 border-slate-300'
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
        return 'bg-rose-100 text-rose-700 border-rose-300'
      default:
        return 'bg-slate-100 text-slate-700 border-slate-300'
    }
  }

  return (
    <DashboardShell>
      <div className="p-4 sm:p-6 lg:p-8 space-y-5">
        {/* Light Corporate Print Shop Hero Header */}
        <div className="rounded-3xl border border-indigo-200/90 bg-gradient-to-r from-indigo-50/90 via-white to-sky-50/90 p-5 sm:p-6 text-slate-900 shadow-xs flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-2xl font-black tracking-tight text-slate-900">
                Print Jobs &amp; Shop Floor
              </h1>
              <span className="rounded-full bg-indigo-100 border border-indigo-200 px-2.5 py-0.5 text-xs font-bold text-indigo-800">
                7-Stage Production Pipeline
              </span>
            </div>
            <p className="mt-1 text-xs sm:text-sm text-slate-600">
              Drag cards across lanes, jump straight to any stage, edit specs, print routing slips, void, or remove tickets.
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
                setJobToEdit(null)
                setPreselectedOrderId(null)
                setIsModalOpen(true)
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:opacity-95 transition active:scale-95"
            >
              <Plus className="h-4 w-4" />
              <span>New Print Job</span>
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
                <p className="text-xs text-slate-500">Spot bottlenecks instantly across Intake, Pre-Press, Printing, Sewing &amp; Ready Pickup</p>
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

        {/* Quick-Queue From Live Customer Print Orders */}
        {pendingPrintOrders.length > 0 && showOrderQueueBar && (
          <div className="rounded-2xl border border-indigo-200 bg-gradient-to-r from-indigo-50/80 via-white to-violet-50/70 p-4 shadow-2xs space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-600 text-white">
                  <Sparkles className="h-3.5 w-3.5" />
                </div>
                <div>
                  <h3 className="text-xs font-black uppercase tracking-wider text-indigo-900">
                    Customer Print Orders Waiting for Tickets ({pendingPrintOrders.length} open)
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Click &ldquo;Create Ticket →&rdquo; to launch the 3-Step Ticket Wizard pre-filled with the client&apos;s order items.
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
                        setJobToEdit(null)
                        setPreselectedOrderId(ord.id)
                        setIsModalOpen(true)
                      }}
                      className="shrink-0 inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-indigo-700 transition"
                    >
                      <span>Create Ticket</span>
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
            </div>
          </div>
        )}

        {/* Controls Bar: Search, Filters, View Switcher */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs space-y-3">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            {/* Search */}
            <div className="relative flex-1 max-w-md">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by JO#, SO#, client, specs, operator..."
                className="w-full rounded-xl border border-slate-300 py-2 pl-9 pr-9 text-sm text-slate-900 placeholder-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {/* Branch Filter */}
              <div className="flex rounded-xl border border-slate-200 p-0.5 bg-slate-50 text-xs font-bold">
                {[
                  { id: 'all', label: 'All Branches' },
                  { id: 'dagupan_main', label: '🏢 Dagupan' },
                  { id: 'manila_branch', label: '🏙️ Manila' },
                ].map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => setBranchFilter(b.id as typeof branchFilter)}
                    className={cn(
                      'px-3 py-1.5 rounded-lg transition',
                      branchFilter === b.id
                        ? 'bg-white text-indigo-700 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    )}
                  >
                    {b.label}
                  </button>
                ))}
              </div>

              {/* Priority Filter */}
              <div className="flex items-center gap-1.5">
                <Zap className="h-3.5 w-3.5 text-amber-500" />
                <select
                  value={priorityFilter}
                  onChange={(e) => setPriorityFilter(e.target.value)}
                  className="rounded-xl border border-slate-300 bg-white py-1.5 px-2.5 text-xs font-bold text-slate-700 focus:border-indigo-500 focus:outline-none"
                >
                  <option value="all">All Priorities</option>
                  <option value="Rush">⚡ Rush Only</option>
                  <option value="High">▲ High</option>
                  <option value="Normal">Normal</option>
                  <option value="Low">Low</option>
                </select>
              </div>

              {/* Area Filter */}
              <div className="flex items-center gap-1.5">
                <Building className="h-3.5 w-3.5 text-indigo-500" />
                <select
                  value={areaFilter}
                  onChange={(e) => setAreaFilter(e.target.value)}
                  className="rounded-xl border border-slate-300 bg-white py-1.5 px-2.5 text-xs font-bold text-slate-700 focus:border-indigo-500 focus:outline-none"
                >
                  <option value="all">All Workstations</option>
                  <option value="Sublimation & Apparel">Sublimation &amp; Apparel</option>
                  <option value="Large Format Printing">Large Format Printing</option>
                  <option value="Digital Press">Digital Press</option>
                  <option value="Signage Fabrication">Signage Fabrication</option>
                  <option value="Finishing & Lamination">Finishing &amp; Lamination</option>
                </select>
              </div>

              {viewMode === 'kanban' && (
                <button
                  type="button"
                  onClick={() => setHideEmptyCols((v) => !v)}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-bold transition',
                    hideEmptyCols
                      ? 'border-indigo-300 bg-indigo-50 text-indigo-800'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  )}
                  title="Collapse empty stages to focus strictly on active queues"
                >
                  {hideEmptyCols ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                  <span>{hideEmptyCols ? 'Active Lanes' : 'All 7 Lanes'}</span>
                </button>
              )}

              {/* View Mode Toggle: Kanban vs Table */}
              <div className="flex rounded-xl border border-slate-200 p-0.5 bg-slate-50">
                <button
                  type="button"
                  onClick={() => setViewMode('kanban')}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition',
                    viewMode === 'kanban'
                      ? 'bg-white text-indigo-700 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  )}
                >
                  <LayoutGrid className="h-3.5 w-3.5" />
                  <span>Kanban Board</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('table')}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition',
                    viewMode === 'table'
                      ? 'bg-white text-indigo-700 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  )}
                >
                  <TableIcon className="h-3.5 w-3.5" />
                  <span>Table &amp; Voided</span>
                </button>
              </div>
            </div>
          </div>

          {/* 7-Stage Pipeline Stepper Strip (Quick Jump + Bottleneck Count + Voided Shortcut) */}
          <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-100 flex-wrap">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 mr-1">
                Pipeline:
              </span>
              {stageWorkloadData.map((st, idx) => {
                const meta = KANBAN_STAGES[idx]
                const isSelected = viewMode === 'table' && activeTabStage === meta.id
                return (
                  <button
                    key={meta.id}
                    type="button"
                    onClick={() => jumpToStage(meta.id)}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold transition',
                      isSelected
                        ? meta.pillActive
                        : st.count > 0
                        ? 'border-indigo-200 bg-indigo-50/70 text-slate-800 hover:border-indigo-400'
                        : 'border-slate-200 bg-slate-50 text-slate-500 hover:bg-slate-100'
                    )}
                  >
                    <span className={cn('h-2 w-2 rounded-full', isSelected ? 'bg-white' : meta.dotColor)} />
                    <span>{meta.stepNum}. {meta.shortTitle}</span>
                    <span className={cn('rounded-full px-1.5 py-0.2 text-[10px] font-black tabular-nums', isSelected ? 'bg-white/25 text-white' : 'bg-white text-slate-700')}>
                      {st.count}
                    </span>
                  </button>
                )
              })}

              {cancelledCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setViewMode('table')
                    setActiveTabStage('Cancelled')
                  }}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-bold transition',
                    viewMode === 'table' && activeTabStage === 'Cancelled'
                      ? 'bg-rose-600 text-white border-rose-600'
                      : 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
                  )}
                >
                  <Ban className="h-3 w-3" />
                  <span>Voided ({cancelledCount})</span>
                </button>
              )}
            </div>

            {viewMode === 'kanban' && !hideEmptyCols && (
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => scrollBoard('left')}
                  className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100 transition"
                  title="Scroll Board Left"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => scrollBoard('right')}
                  className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100 transition"
                  title="Scroll Board Right"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>
        </div>

        {/* View Mode 1: SPACIOUS HORIZONTAL-SCROLL 7-STAGE KANBAN BOARD */}
        {viewMode === 'kanban' ? (
          <div
            ref={boardScrollRef}
            className="flex items-start gap-4 overflow-x-auto pb-4 snap-x snap-mandatory"
          >
            {visibleKanbanStages.map((col) => {
              const colJobs = filteredJobs.filter((j) => matchesStageColumn(j.stage_status, col.id))
              const isDropTarget = dragOverStage === col.id

              return (
                <div
                  key={col.id}
                  ref={(el) => {
                    laneRefs.current[col.id] = el
                  }}
                  onDragOver={(e) => {
                    e.preventDefault()
                    if (dragOverStage !== col.id) setDragOverStage(col.id)
                  }}
                  onDragLeave={() => {
                    if (dragOverStage === col.id) setDragOverStage(null)
                  }}
                  onDrop={(e) => {
                    e.preventDefault()
                    setDragOverStage(null)
                    if (draggedJobId) {
                      handleUpdateStage(draggedJobId, col.id)
                      setDraggedJobId(null)
                    }
                  }}
                  className={cn(
                    'flex flex-col rounded-2xl border p-3.5 min-h-[520px] shadow-2xs transition-all snap-start',
                    hideEmptyCols ? 'w-[330px] min-w-[330px] flex-1 max-w-[420px]' : 'w-[305px] min-w-[305px] shrink-0',
                    col.color,
                    col.topBand,
                    isDropTarget && 'ring-2 ring-indigo-500 bg-indigo-50/60 border-indigo-400'
                  )}
                >
                  {/* Sticky Column Header */}
                  <div className="flex items-center justify-between pb-3 border-b border-slate-200/80 mb-3">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-sm">{col.emoji}</span>
                      <div className="min-w-0">
                        <span className="block text-xs font-black text-slate-900 tracking-tight truncate">
                          {col.title}
                        </span>
                        <span className="block text-[10px] font-semibold text-slate-400">
                          Stage {col.stepNum} of 7
                        </span>
                      </div>
                    </div>
                    <span
                      className={cn(
                        'inline-flex items-center justify-center rounded-full px-2.5 py-0.5 text-xs font-black shrink-0 tabular-nums',
                        col.badgeBg
                      )}
                    >
                      {colJobs.length}
                    </span>
                  </div>

                  {/* Cards Stack */}
                  <div className="space-y-3 flex-1 overflow-y-auto max-h-[720px] pr-0.5">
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
                        const isDragging = draggedJobId === job.id

                        const leftAccent =
                          overdue && !isCompletedStage
                            ? 'border-l-4 border-l-rose-500'
                            : job.priority === 'Rush'
                            ? 'border-l-4 border-l-rose-500'
                            : job.priority === 'High'
                            ? 'border-l-4 border-l-amber-500'
                            : 'border-l-4 border-l-indigo-500'

                        return (
                          <div
                            key={job.id}
                            draggable
                            onDragStart={() => setDraggedJobId(job.id)}
                            onDragEnd={() => {
                              setDraggedJobId(null)
                              setDragOverStage(null)
                            }}
                            className={cn(
                              'rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs hover:shadow-md transition-all flex flex-col gap-2.5 cursor-grab active:cursor-grabbing',
                              leftAccent,
                              isDragging && 'opacity-50 scale-98 ring-2 ring-indigo-300'
                            )}
                          >
                            {/* Header: Drag Grip + JO# + Priority + Quick Edit/Void/Delete */}
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <GripVertical className="h-3.5 w-3.5 text-slate-300 shrink-0" />
                                <span className="font-mono text-xs font-black text-indigo-700 whitespace-nowrap">
                                  {job.job_number}
                                </span>
                                {priorityBadge && (
                                  <span
                                    className={cn(
                                      'text-[10px] px-1.5 py-0.5 rounded-md border whitespace-nowrap',
                                      priorityBadge.className
                                    )}
                                  >
                                    {priorityBadge.label}
                                  </span>
                                )}
                              </div>

                              {/* Direct Edit / Void / Delete Icon Strip */}
                              <div className="flex items-center gap-0.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => handleOpenEdit(job)}
                                  title="Edit Print Ticket"
                                  className="rounded-lg p-1.5 text-slate-400 hover:bg-indigo-50 hover:text-indigo-700 transition"
                                >
                                  <Edit2 className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleVoidJob(job)}
                                  title="Void / Cancel Ticket"
                                  className="rounded-lg p-1.5 text-slate-400 hover:bg-amber-50 hover:text-amber-700 transition"
                                >
                                  <Ban className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleRequestDelete(job)}
                                  title="Delete Ticket (PIN Required)"
                                  className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-700 transition"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>

                            {overdue && !isCompletedStage && (
                              <div className="inline-flex items-center gap-1 self-start rounded-md bg-rose-50 border border-rose-200 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                                <AlertTriangle className="h-3 w-3" />
                                <span>PAST DEADLINE</span>
                              </div>
                            )}

                            {/* Client Name + Linked Sales Order */}
                            <div>
                              <p className="text-sm font-bold text-slate-900 truncate">
                                {customer?.name || job.sales_orders?.recipient_name || 'Walk-in Customer'}
                              </p>
                              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                {loyaltyInfo && (
                                  <span
                                    className={cn(
                                      'inline-flex items-center text-[10px] font-bold px-1.5 py-0.2 rounded-md border',
                                      loyaltyInfo.badgeClass
                                    )}
                                  >
                                    {loyaltyInfo.label}
                                  </span>
                                )}
                                {job.sales_orders && (
                                  <Link
                                    href={`/sales?search=${encodeURIComponent(job.sales_orders.order_number)}`}
                                    className="font-mono text-[10px] font-bold text-indigo-600 bg-indigo-50 border border-indigo-100 rounded px-1.5 py-0.5 hover:underline"
                                  >
                                    SO: {job.sales_orders.order_number}
                                  </Link>
                                )}
                              </div>
                            </div>

                            {/* Workstation & 7-Segment Progress Bar */}
                            <div className="space-y-1.5">
                              <div className="text-[11px] text-slate-700 bg-indigo-50/70 rounded-xl px-2.5 py-1.5 border border-indigo-100 flex items-center justify-between gap-2 font-semibold">
                                <span className="truncate flex items-center gap-1.5">
                                  <Layers className="h-3 w-3 text-indigo-600 shrink-0" />
                                  <span className="truncate">{job.production_area || 'General Printing'}</span>
                                </span>
                                <span className="text-[10px] text-indigo-700 font-black shrink-0">
                                  {col.stepNum}/7
                                </span>
                              </div>
                              <div className="grid grid-cols-7 gap-1">
                                {[1, 2, 3, 4, 5, 6, 7].map((sIdx) => (
                                  <span
                                    key={sIdx}
                                    className={cn(
                                      'h-1.5 rounded-full transition-colors',
                                      sIdx <= col.stepNum ? col.dotColor : 'bg-slate-200'
                                    )}
                                  />
                                ))}
                              </div>
                            </div>

                            {/* Vehicle & Estimated Cost Chips */}
                            {(job.dispatch_vehicle || (Number(job.estimated_cost) || 0) > 0) && (
                              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                {job.dispatch_vehicle && (
                                  <span className="inline-flex items-center gap-1 rounded-md bg-blue-50 border border-blue-200 px-2 py-0.5 font-semibold text-blue-700 capitalize">
                                    <Truck className="h-3 w-3" /> {job.dispatch_vehicle}
                                  </span>
                                )}
                                {(Number(job.estimated_cost) || 0) > 0 && (
                                  <span className="inline-flex items-center gap-0.5 rounded-md bg-emerald-50 border border-emerald-200 px-2 py-0.5 font-bold text-emerald-700 tabular-nums">
                                    <DollarSign className="h-3 w-3" /> Est ₱{Number(job.estimated_cost).toLocaleString()}
                                  </span>
                                )}
                              </div>
                            )}

                            {/* Technical Specs */}
                            {job.specifications && (
                              <p className="text-[11px] text-slate-600 line-clamp-2 bg-amber-50/50 px-2.5 py-1.5 rounded-xl border border-amber-100 leading-relaxed">
                                📐 {job.specifications}
                              </p>
                            )}

                            {/* Operator Avatar + Branch + Deadline + Artwork */}
                            <div className="flex items-center justify-between text-[11px] text-slate-600 pt-1.5 border-t border-slate-100 gap-2">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-[9px] font-black text-indigo-700">
                                  {getInitials(job.assigned_operator)}
                                </span>
                                <span className="truncate font-semibold">
                                  {job.assigned_operator || 'Unassigned'}
                                </span>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <span
                                  className={cn(
                                    'flex items-center gap-1 font-semibold',
                                    overdue && !isCompletedStage ? 'text-rose-600 font-bold' : 'text-slate-500'
                                  )}
                                >
                                  <Calendar className="h-3 w-3" />
                                  {formatDate(job.deadline)}
                                </span>
                                {job.artwork_url && (
                                  <a
                                    href={job.artwork_url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-indigo-600 hover:text-indigo-800 inline-flex items-center gap-0.5 font-bold"
                                    title="Open Artwork Proof"
                                  >
                                    Proof <ExternalLink className="h-2.5 w-2.5" />
                                  </a>
                                )}
                              </div>
                            </div>

                            {/* Clean Non-Clipping Action Footer */}
                            <div className="flex items-center justify-between pt-2 border-t border-slate-100 gap-2">
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedJob(job)
                                    setShowTicketModal(true)
                                  }}
                                  className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 transition border border-indigo-200"
                                >
                                  <FileText className="h-3 w-3" />
                                  <span>Ticket</span>
                                </button>
                              </div>

                              <div className="flex items-center gap-1.5">
                                {prev && (
                                  <button
                                    type="button"
                                    onClick={() => handleUpdateStage(job.id, prev)}
                                    className="inline-flex items-center justify-center rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 border border-slate-200 transition"
                                    title={`Move back to ${getStageLabel(prev)}`}
                                  >
                                    <ChevronLeft className="h-3.5 w-3.5" />
                                  </button>
                                )}

                                {next ? (
                                  <button
                                    type="button"
                                    onClick={() => handleUpdateStage(job.id, next)}
                                    className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-indigo-700 transition shadow-2xs whitespace-nowrap"
                                    title={`Move to ${getStageLabel(next)}`}
                                  >
                                    <span>{KANBAN_STAGES.find((s) => s.id === next)?.shortTitle || 'Next'}</span>
                                    <ChevronRight className="h-3.5 w-3.5" />
                                  </button>
                                ) : (
                                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-lg border border-emerald-200">
                                    <Check className="h-3.5 w-3.5" /> Claimed
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        )
                      })
                    ) : (
                      <div className="h-32 flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300/80 bg-white/50 text-center p-4">
                        <span className="text-xs font-semibold text-slate-400">
                          {isDropTarget ? 'Drop ticket here' : 'Queue empty — drag ticket here'}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        ) : (
          /* View Mode 2: TABBED TABLE VIEW (Includes Active + Voided Tickets & Full Actions) */
          <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs overflow-hidden">
            {/* Tabs */}
            <div className="flex border-b border-slate-200 overflow-x-auto bg-slate-50/70 px-4 pt-2">
              <button
                type="button"
                onClick={() => setActiveTabStage('all')}
                className={cn(
                  'border-b-2 px-4 py-2.5 text-xs font-bold whitespace-nowrap transition',
                  activeTabStage === 'all'
                    ? 'border-indigo-600 text-indigo-700'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                )}
              >
                Active Jobs ({jobs.filter((j) => j.stage_status !== 'Cancelled').length})
              </button>
              {KANBAN_STAGES.map((s) => {
                const count = jobs.filter((j) => matchesStageColumn(j.stage_status, s.id)).length
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setActiveTabStage(s.id)}
                    className={cn(
                      'border-b-2 px-4 py-2.5 text-xs font-bold whitespace-nowrap transition',
                      activeTabStage === s.id
                        ? 'border-indigo-600 text-indigo-700'
                        : 'border-transparent text-slate-500 hover:text-slate-800'
                    )}
                  >
                    {s.emoji} {s.shortTitle} ({count})
                  </button>
                )
              })}
              <button
                type="button"
                onClick={() => setActiveTabStage('Cancelled')}
                className={cn(
                  'border-b-2 px-4 py-2.5 text-xs font-bold whitespace-nowrap transition',
                  activeTabStage === 'Cancelled'
                    ? 'border-rose-600 text-rose-700'
                    : 'border-transparent text-rose-500 hover:text-rose-700'
                )}
              >
                Voided ({cancelledCount})
              </button>
            </div>

            {/* Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm text-slate-600">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th scope="col" className="px-5 py-3.5">Job Ticket #</th>
                    <th scope="col" className="px-4 py-3.5">Priority</th>
                    <th scope="col" className="px-5 py-3.5">Customer &amp; Order</th>
                    <th scope="col" className="px-4 py-3.5">Workstation &amp; Branch</th>
                    <th scope="col" className="px-4 py-3.5">Operator</th>
                    <th scope="col" className="px-4 py-3.5">Stage</th>
                    <th scope="col" className="px-4 py-3.5">Deadline</th>
                    <th scope="col" className="px-5 py-3.5 text-center">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {isLoading ? (
                    Array.from({ length: 4 }).map((_, i) => (
                      <tr key={i} className="animate-pulse">
                        <td className="px-5 py-4"><div className="h-4 w-24 rounded bg-slate-200" /></td>
                        <td className="px-4 py-4"><div className="h-4 w-12 rounded bg-slate-200" /></td>
                        <td className="px-5 py-4"><div className="h-4 w-36 rounded bg-slate-200" /></td>
                        <td className="px-4 py-4"><div className="h-4 w-28 rounded bg-slate-200" /></td>
                        <td className="px-4 py-4"><div className="h-4 w-20 rounded bg-slate-200" /></td>
                        <td className="px-4 py-4"><div className="h-5 w-24 rounded-full bg-slate-200" /></td>
                        <td className="px-4 py-4"><div className="h-4 w-20 rounded bg-slate-200" /></td>
                        <td className="px-5 py-4"><div className="h-6 w-32 rounded bg-slate-200 mx-auto" /></td>
                      </tr>
                    ))
                  ) : pagedJobs.length > 0 ? (
                    pagedJobs.map((job) => {
                      const overdue = isOverdue(job.deadline)
                      const priorityBadge = getPriorityBadge(job.priority)
                      const customer = job.sales_orders?.customers
                      const loyaltyInfo = customer
                        ? getLoyaltyBadge(customer.loyalty_tier, customer.customer_type)
                        : null
                      const isCompletedStage = job.stage_status === 'Done' || job.stage_status === 'Completed'
                      const isVoided = job.stage_status === 'Cancelled'

                      return (
                        <tr key={job.id} className={cn('hover:bg-slate-50/80 transition-colors', isVoided && 'bg-rose-50/30')}>
                          <td className="px-5 py-4">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedJob(job)
                                setShowTicketModal(true)
                              }}
                              className="font-mono text-xs font-black text-indigo-700 hover:underline"
                            >
                              {job.job_number}
                            </button>
                          </td>
                          <td className="px-4 py-4">
                            {priorityBadge ? (
                              <span className={cn('text-xs px-2 py-0.5 rounded border font-bold', priorityBadge.className)}>
                                {priorityBadge.label}
                              </span>
                            ) : (
                              <span className="text-xs text-slate-500">Normal</span>
                            )}
                          </td>
                          <td className="px-5 py-4">
                            <p className="font-bold text-slate-900 truncate max-w-[200px]">
                              {customer?.name || job.sales_orders?.recipient_name || 'Walk-in Customer'}
                            </p>
                            <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                              {loyaltyInfo && (
                                <span className={cn('inline-block text-[10px] font-semibold px-1.5 py-0.2 rounded border', loyaltyInfo.badgeClass)}>
                                  {loyaltyInfo.label}
                                </span>
                              )}
                              {job.sales_orders && (
                                <span className="text-[11px] text-slate-500 font-mono">
                                  {job.sales_orders.order_number}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-4 text-xs">
                            <p className="text-slate-800 font-semibold">{job.production_area || 'General Printing'}</p>
                            <p className="text-slate-500 text-[11px]">
                              {job.branch_id === 'manila_branch' ? '🏙️ Manila' : '🏢 Dagupan'}
                            </p>
                          </td>
                          <td className="px-4 py-4 text-xs text-slate-700 font-medium">
                            {job.assigned_operator || <span className="text-slate-400 italic">Unassigned</span>}
                          </td>
                          <td className="px-4 py-4">
                            {isVoided ? (
                              <span className={cn('inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-bold', getStageBadgeColor(job.stage_status))}>
                                Voided
                              </span>
                            ) : (
                              <select
                                value={normalizeStageToCanonical(job.stage_status)}
                                onChange={(e) => handleUpdateStage(job.id, e.target.value as JobStageStatus)}
                                className={cn('rounded-lg border px-2 py-1 text-xs font-bold focus:outline-none', getStageBadgeColor(job.stage_status))}
                              >
                                {KANBAN_STAGES.map((st) => (
                                  <option key={st.id} value={st.id}>
                                    {st.stepNum}. {st.title}
                                  </option>
                                ))}
                              </select>
                            )}
                          </td>
                          <td className="px-4 py-4 text-xs">
                            <span className={cn(overdue && !isCompletedStage && !isVoided ? 'text-rose-600 font-bold' : 'text-slate-600')}>
                              {formatDate(job.deadline)}
                            </span>
                          </td>
                          <td className="px-5 py-4 text-center">
                            <div className="flex items-center justify-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedJob(job)
                                  setShowTicketModal(true)
                                }}
                                className="rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-bold text-indigo-700 hover:bg-indigo-100 transition inline-flex items-center gap-1"
                              >
                                <FileText className="h-3 w-3" /> Ticket
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOpenEdit(job)}
                                title="Edit Ticket"
                                className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-indigo-50 hover:text-indigo-700 transition"
                              >
                                <Edit2 className="h-3.5 w-3.5" />
                              </button>
                              {isVoided ? (
                                <button
                                  type="button"
                                  onClick={() => handleUpdateStage(job.id, 'Queued')}
                                  title="Restore to Queued"
                                  className="rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-xs font-bold text-emerald-700 hover:bg-emerald-100 transition inline-flex items-center gap-1"
                                >
                                  <RotateCcw className="h-3 w-3" /> Restore
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => handleVoidJob(job)}
                                  title="Void Ticket"
                                  className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-amber-50 hover:text-amber-700 transition"
                                >
                                  <Ban className="h-3.5 w-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleRequestDelete(job)}
                                title="Delete Ticket (PIN Required)"
                                className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-rose-50 hover:text-rose-700 transition"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      )
                    })
                  ) : (
                    <tr>
                      <td colSpan={8} className="px-6 py-12 text-center text-slate-500 text-xs">
                        No job orders match this view. Create a ticket or switch filter tabs above.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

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

      {/* Create / Edit Job Order Modal */}
      <JobOrderFormModal
        isOpen={isModalOpen}
        onClose={() => {
          setIsModalOpen(false)
          setJobToEdit(null)
          setPreselectedOrderId(null)
        }}
        onSuccess={handleJobSaved}
        salesOrders={salesOrders}
        defaultBranch={branchFilter !== 'all' ? branchFilter : 'dagupan_main'}
        preselectedOrderId={preselectedOrderId}
        jobToEdit={jobToEdit}
      />

      {/* Interactive Printable Job Ticket Modal */}
      <JobTicketModal
        job={selectedJob}
        isOpen={showTicketModal}
        onClose={() => {
          setShowTicketModal(false)
          setSelectedJob(null)
        }}
        onUpdateStage={handleUpdateStage}
        onEdit={handleOpenEdit}
        onVoid={handleVoidJob}
        onDelete={handleRequestDelete}
      />

      {/* Manager/Admin PIN Authorization Modal for Permanent Ticket Deletion */}
      <ManagerPinModal
        isOpen={pinModalOpen}
        title={`Delete Print Ticket: ${pendingDeleteJob?.job_number || ''}`}
        description="Permanently delete this job ticket from the Shop Floor queue. Linked sales orders will automatically return to pending pickup staging."
        itemDetails={[
          { label: 'Ticket #', value: pendingDeleteJob?.job_number || '—' },
          { label: 'Customer', value: pendingDeleteJob?.sales_orders?.customers?.name || pendingDeleteJob?.sales_orders?.recipient_name || 'Walk-in Customer' },
          { label: 'Workstation', value: pendingDeleteJob?.production_area || 'General Printing' },
          { label: 'Stage', value: pendingDeleteJob ? getStageLabel(pendingDeleteJob.stage_status) : '—' },
        ]}
        actionLabel="Authorize & Delete Ticket"
        onClose={() => {
          setPinModalOpen(false)
          setPendingDeleteJob(null)
        }}
        onAuthorized={handleAuthorizedDelete}
      />
    </DashboardShell>
  )
}
