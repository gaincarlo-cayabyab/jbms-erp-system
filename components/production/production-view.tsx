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
import { VehicleBadge } from '@/components/ui/shipping-vehicle-picker'
import {
  DeliveryTransitModal,
  default as DeliveryTransitTracker,
  type TransitDispatchUpdate,
} from '@/components/ui/delivery-transit-tracker'
import { PesoIcon } from '@/components/ui/peso-icon'
import {
  PRINT_WORKSTATIONS,
  resolveCanonicalJobStage,
  withTransitMarker,
  getClaimedTimestampMap,
  recordJobClaimedTimestamp,
  clearJobClaimedTimestamp,
  archiveJobImmediately,
  isJobArchived,
  formatArchiveCountdown,
  jobToDeliveryTransitData,
  orderToDeliveryTransitData,
  isJobDeliveryOrder,
  persistJobAndOrderStage,
  getJobPipelineStages,
  getJobNextStage,
  getJobPrevStage,
  resolveJobCustomer,
  extractJobShipmentMeta,
  withShipmentMeta,
} from '@/lib/production-stage-utils'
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
  Edit2,
  Ban,
  Trash2,
  GripVertical,
  RotateCcw,
  Eye,
  EyeOff,
  Archive,
  Clock,
  Navigation,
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
      title: 'Ready Pickup / Pack',
      shortTitle: 'Ready Pack',
      emoji: '📦',
      color: 'border-orange-200 bg-orange-50/40',
      topBand: 'border-t-4 border-t-orange-500',
      badgeBg: 'bg-orange-100 text-orange-800',
      pillActive: 'bg-orange-500 text-white border-orange-500',
      dotColor: 'bg-orange-500',
      barHex: '#F97316',
    },
    {
      id: 'Out_For_Delivery',
      stepNum: 7,
      title: 'Out for Delivery',
      shortTitle: 'On Transit',
      emoji: '🛵',
      color: 'border-pink-200 bg-pink-50/35',
      topBand: 'border-t-4 border-t-[#D70F64]',
      badgeBg: 'bg-pink-100 text-[#D70F64]',
      pillActive: 'bg-[#D70F64] text-white border-[#D70F64]',
      dotColor: 'bg-[#D70F64]',
      barHex: '#D70F64',
    },
    {
      id: 'Done',
      stepNum: 8,
      title: 'Claimed / Delivered',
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

function matchesStageColumn(job: JobOrder, colId: JobStageStatus): boolean {
  return resolveCanonicalJobStage(job) === colId
}

function getStageLabel(stage: JobStageStatus): string {
  if (stage === 'Pending') return 'Queued'
  if (stage === 'In_Production') return 'Printing'
  if (stage === 'Ready_For_Pickup') return 'Ready Pickup / Pack'
  if (stage === 'Completed') return 'Claimed / Delivered'
  const found = KANBAN_STAGES.find((s) => s.id === stage)
  if (found) return found.title
  if (stage === 'Cancelled') return 'Voided'
  return stage.replace(/_/g, ' ')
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
  const laneRefs = useRef<Record<string, HTMLDivElement | null>>({})
  const [highlightedStage, setHighlightedStage] = useState<JobStageStatus | null>(null)

  const [jobs, setJobs] = useState<JobOrder[]>([])
  const [salesOrders, setSalesOrders] = useState<SalesOrder[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [fetchError, setFetchError] = useState<string | null>(null)

  const [searchQuery, setSearchQuery] = useState('')
  const [areaFilter, setAreaFilter] = useState('all')
  const [branchFilter, setBranchFilter] = useState<'all' | 'dagupan_main' | 'manila_branch'>('all')
  const [priorityFilter, setPriorityFilter] = useState<string>('all')
  const [hideEmptyCols, setHideEmptyCols] = useState(false)
  const [boardLens, setBoardLens] = useState<'all' | 'floor' | 'delivery'>('all')
  const [compactCards, setCompactCards] = useState(true)
  const [colPages, setColPages] = useState<Record<string, number>>({})
  const [expandedCols, setExpandedCols] = useState<Record<string, boolean>>({})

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

  // Live Foodpanda Delivery Transit Tracker state
  const [transitTarget, setTransitTarget] = useState<
    { kind: 'job'; job: JobOrder } | { kind: 'order'; order: SalesOrder } | null
  >(null)
  const [isUpdatingTransit, setIsUpdatingTransit] = useState(false)

  // Claimed 5-Minute Auto-Archive Clock state
  const [claimedMap, setClaimedMap] = useState<Record<string, number>>({})
  const [nowMs, setNowMs] = useState<number>(() => Date.now())

  useEffect(() => {
    setClaimedMap(getClaimedTimestampMap())
    const timerId = window.setInterval(() => {
      setNowMs(Date.now())
    }, 10000)
    return () => window.clearInterval(timerId)
  }, [])

  // Delete PIN Authorization state
  const [pinModalOpen, setPinModalOpen] = useState(false)
  const [pendingDeleteJob, setPendingDeleteJob] = useState<JobOrder | null>(null)

  const [isPending, startTransition] = useTransition()
  const jobsRef = useRef<JobOrder[]>(jobs)
  jobsRef.current = jobs
  const jobSaveQueueRef = useRef<Map<string, Promise<void>>>(new Map())
  const lastLocalMutationRef = useRef<number>(0)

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
  const loadData = async (silent = false) => {
    if (!silent) setIsLoading(true)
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
      if (!silent) setIsLoading(false)
    }
  }

  // Fast silent refresh of only job_orders (never flashes skeletons or re-downloads all sales orders)
  const refreshJobsSilently = async () => {
    try {
      const supabase = createClient()
      const { data, error } = await supabase
        .from('job_orders')
        .select('*, sales_orders(*, customers(*))')
        .order('created_at', { ascending: false })
      if (!error && data) {
        setJobs(data as JobOrder[])
      }
    } catch {
      // Ignore transient background refresh errors
    }
  }

  useEffect(() => {
    loadData()
  }, [])

  // Supabase Realtime Subscription for multi-device sync (skips self-echoes & avoids skeleton flash)
  useEffect(() => {
    const supabase = createClient()
    let debounceTimer: number | null = null
    const channel = supabase
      .channel('production_realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'job_orders' }, () => {
        if (Date.now() - lastLocalMutationRef.current < 2000) return
        if (debounceTimer) window.clearTimeout(debounceTimer)
        debounceTimer = window.setTimeout(() => {
          refreshJobsSilently()
        }, 350)
      })
      .subscribe()

    return () => {
      if (debounceTimer) window.clearTimeout(debounceTimer)
      supabase.removeChannel(channel)
    }
  }, [])

  const handleJobSaved = (savedJob: JobOrder, isEdit?: boolean) => {
    lastLocalMutationRef.current = Date.now()
    const savedCanonical = resolveCanonicalJobStage(savedJob)
    if (savedCanonical === 'Done') {
      setClaimedMap(recordJobClaimedTimestamp(savedJob.id))
    } else {
      setClaimedMap(clearJobClaimedTimestamp(savedJob.id))
    }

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

  // Archive a completed ticket early (or wait 5 min auto-archive)
  const handleArchiveNow = (job: JobOrder) => {
    setClaimedMap(archiveJobImmediately(job.id))
    soundEffects.success()
    toast.success(`${job.job_number} moved to Completed Archive.`)
  }

  // Update job order stage directly (instant optimistic move + serialized per-ticket queue to stop glitches/races)
  const handleUpdateStage = async (
    jobId: string,
    nextStage: JobStageStatus,
    dispatchUpdate?: TransitDispatchUpdate
  ) => {
    const targetJob = jobsRef.current.find((j) => j.id === jobId)
    if (!targetJob) return
    const currentCanonical = resolveCanonicalJobStage(targetJob)
    if (currentCanonical === nextStage && !dispatchUpdate) return

    lastLocalMutationRef.current = Date.now()
    if (dispatchUpdate) setIsUpdatingTransit(true)

    const isTransit = nextStage === 'Out_For_Delivery'
    let nextNotes = withTransitMarker(targetJob.notes, isTransit)
    const existingShip = extractJobShipmentMeta(nextNotes)
    const updatedShip =
      dispatchUpdate?.shipment !== undefined
        ? dispatchUpdate.shipment
        : existingShip
        ? {
            ...existingShip,
            overseasPhase:
              nextStage === 'Done' || nextStage === 'Completed'
                ? ('delivered' as const)
                : nextStage === 'Out_For_Delivery' && existingShip.overseasPhase === 'packed'
                ? ('to_airport' as const)
                : existingShip.overseasPhase,
          }
        : null
    if (dispatchUpdate?.shipment !== undefined || existingShip) {
      nextNotes = withShipmentMeta(nextNotes, updatedShip)
    }
    const nextDbStage: JobStageStatus = isTransit ? 'Ready' : nextStage

    if (nextStage === 'Done' || nextStage === 'Completed') {
      setClaimedMap(recordJobClaimedTimestamp(jobId))
    } else {
      setClaimedMap(clearJobClaimedTimestamp(jobId))
    }

    const updatedJobSnapshot: JobOrder = {
      ...targetJob,
      stage_status: nextDbStage,
      notes: nextNotes,
      dispatch_vehicle: dispatchUpdate?.dispatchVehicle || targetJob.dispatch_vehicle,
      sales_orders: targetJob.sales_orders
        ? {
          ...targetJob.sales_orders,
          dispatch_vehicle: dispatchUpdate?.dispatchVehicle || targetJob.sales_orders.dispatch_vehicle,
          courier_name:
            dispatchUpdate?.courierName !== undefined
              ? dispatchUpdate.courierName
              : targetJob.sales_orders.courier_name,
          tracking_number:
            dispatchUpdate?.trackingNumber !== undefined
              ? dispatchUpdate.trackingNumber
              : targetJob.sales_orders.tracking_number,
          fulfillment_status:
            nextStage === 'Out_For_Delivery'
              ? ('out_for_delivery' as const)
              : nextStage === 'Done'
                ? isJobDeliveryOrder(targetJob)
                  ? ('delivered' as const)
                  : ('handed_over' as const)
                : targetJob.sales_orders.fulfillment_status,
        }
        : targetJob.sales_orders,
    }

    jobsRef.current = jobsRef.current.map((j) => (j.id === jobId ? updatedJobSnapshot : j))
    setJobs((prev) => prev.map((j) => (j.id === jobId ? updatedJobSnapshot : j)))

    if (selectedJob && selectedJob.id === jobId) {
      setSelectedJob((prev) =>
        prev ? { ...prev, stage_status: nextDbStage, notes: nextNotes } : null
      )
    }

    soundEffects.success()
    if (nextStage === 'Done') {
      toast.success(
        `${targetJob.job_number} marked Claimed · Auto-archives in 5 minutes.`
      )
    } else {
      toast.success(`Moved ${targetJob.job_number} to ${getStageLabel(nextStage)}.`)
    }

    const prevTask = jobSaveQueueRef.current.get(jobId) || Promise.resolve()
    const nextTask = prevTask
      .catch(() => { })
      .then(async () => {
        lastLocalMutationRef.current = Date.now()
        await persistJobAndOrderStage({ job: targetJob, nextStage, dispatchUpdate })
      })
      .catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : 'Failed to update stage'
        toast.error(`Error updating stage: ${msg}`)
        refreshJobsSilently()
      })
      .finally(() => {
        if (jobSaveQueueRef.current.get(jobId) === nextTask) {
          jobSaveQueueRef.current.delete(jobId)
        }
        if (dispatchUpdate) setIsUpdatingTransit(false)
      })

    jobSaveQueueRef.current.set(jobId, nextTask)
    await nextTask
  }

  // Update direct POS/Sales delivery order transit status (even without a JO ticket)
  const handleStartDirectOrderTransit = async (
    order: SalesOrder,
    update: TransitDispatchUpdate
  ) => {
    try {
      setIsUpdatingTransit(true)
      const supabase = createClient()
      const { error } = await supabase
        .from('sales_orders')
        .update({
          order_status: 'Ready',
          fulfillment_type: 'delivery',
          fulfillment_status: 'out_for_delivery',
          dispatch_vehicle: update.dispatchVehicle || order.dispatch_vehicle || 'motorcycle',
          courier_name: update.courierName || null,
          tracking_number: update.trackingNumber || null,
        })
        .eq('id', order.id)

      if (error) throw new Error(error.message)

      soundEffects.success()
      toast.success(`Order ${order.order_number} dispatched — Out for Delivery!`)
      setTransitTarget(null)
      await loadData(true)
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to update transit status')
    } finally {
      setIsUpdatingTransit(false)
    }
  }

  const handleMarkDirectOrderDelivered = async (order: SalesOrder) => {
    try {
      setIsUpdatingTransit(true)
      const supabase = createClient()
      const { error } = await supabase
        .from('sales_orders')
        .update({
          order_status: 'Delivered',
          fulfillment_status: 'delivered',
        })
        .eq('id', order.id)

      if (error) throw new Error(error.message)

      soundEffects.success()
      toast.success(`Order ${order.order_number} marked as Delivered!`)
      setTransitTarget(null)
      await loadData(true)
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to complete delivery')
    } finally {
      setIsUpdatingTransit(false)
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
      lastLocalMutationRef.current = Date.now()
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
      refreshJobsSilently()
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
      lastLocalMutationRef.current = Date.now()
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

  // Archived completed jobs (claimed more than 5 minutes ago or manually archived)
  const archivedJobs = useMemo(
    () =>
      jobs.filter(
        (job) =>
          resolveCanonicalJobStage(job) === 'Done' &&
          isJobArchived(job, nowMs, claimedMap)
      ),
    [jobs, nowMs, claimedMap]
  )

  // Filtered jobs
  const filteredJobs = useMemo(() => {
    return jobs.filter((job) => {
      const canonical = resolveCanonicalJobStage(job)
      const archived = canonical === 'Done' && isJobArchived(job, nowMs, claimedMap)

      if (viewMode === 'table') {
        if (activeTabStage === 'Cancelled') {
          if (canonical !== 'Cancelled') return false
        } else if (activeTabStage === 'archived') {
          if (!archived) return false
        } else if (activeTabStage === 'all') {
          if (canonical === 'Cancelled' || archived) return false
        } else if (canonical !== (activeTabStage as JobStageStatus)) {
          return false
        }
      } else {
        // Active Kanban hides Voided/Cancelled AND auto-archived Claimed tickets (accessible in Table → Completed Archive)
        if (canonical === 'Cancelled' || archived) return false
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

      const resolvedCust = resolveJobCustomer(job)
      const jobNum = job.job_number.toLowerCase()
      const orderNum = job.sales_orders?.order_number?.toLowerCase() || ''
      const custName = resolvedCust.name.toLowerCase()
      const custPhone = (resolvedCust.phone || '').toLowerCase()
      const area = job.production_area?.toLowerCase() || ''
      const operator = job.assigned_operator?.toLowerCase() || ''
      const specs = job.specifications?.toLowerCase() || ''

      return (
        jobNum.includes(q) ||
        orderNum.includes(q) ||
        custName.includes(q) ||
        custPhone.includes(q) ||
        area.includes(q) ||
        operator.includes(q) ||
        specs.includes(q)
      )
    })
  }, [
    jobs,
    searchQuery,
    areaFilter,
    branchFilter,
    priorityFilter,
    viewMode,
    activeTabStage,
    nowMs,
    claimedMap,
  ])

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
        so.fulfillment_status === 'cancelled' ||
        so.fulfillment_status === 'out_for_delivery'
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

  // Direct POS / Sales shipments (not attached to an active Print Job) so user sees ALL awaiting-rider & on-transit orders
  const directShipmentOrders = useMemo(() => {
    const activeJobSalesOrderIds = new Set(
      jobs.filter((j) => j.stage_status !== 'Cancelled').map((j) => j.sales_order_id).filter(Boolean)
    )
    const q = searchQuery.toLowerCase().trim()

    return salesOrders.filter((so) => {
      if (activeJobSalesOrderIds.has(so.id)) return false
      const ordNo = (so.order_number || '').toUpperCase()
      if (
        ordNo.startsWith('CSV-OCT26-') ||
        ordNo.startsWith('XLSX-OCT26-') ||
        ordNo.startsWith('CSV-NOV26-') ||
        ordNo.startsWith('XLSX-NOV26-')
      ) {
        return false
      }
      if (
        so.order_type === 'quotation' ||
        so.order_status === 'Cancelled' ||
        so.order_status === 'Delivered'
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

      const isShipmentOrder =
        so.fulfillment_status === 'out_for_delivery' ||
        (so.fulfillment_type === 'delivery' &&
          (so.fulfillment_status === 'pending_dispatch' ||
            so.fulfillment_status === 'ready_for_pickup'))

      if (!isShipmentOrder) return false

      if (branchFilter !== 'all') {
        const soBranch = so.branch?.toLowerCase().includes('manila')
          ? 'manila_branch'
          : 'dagupan_main'
        if (soBranch !== branchFilter) return false
      }

      if (!q) return true
      const cust = (so.customers?.name || so.recipient_name || '').toLowerCase()
      const courier = (so.courier_name || '').toLowerCase()
      const track = (so.tracking_number || '').toLowerCase()
      return (
        ordNo.toLowerCase().includes(q) ||
        cust.includes(q) ||
        courier.includes(q) ||
        track.includes(q)
      )
    })
  }, [jobs, salesOrders, branchFilter, searchQuery])

  const pendingDirectShipments = useMemo(
    () => directShipmentOrders.filter((so) => so.fulfillment_status !== 'out_for_delivery'),
    [directShipmentOrders]
  )

  const inTransitDirectShipments = useMemo(
    () => directShipmentOrders.filter((so) => so.fulfillment_status === 'out_for_delivery'),
    [directShipmentOrders]
  )

  const stageWorkloadData = useMemo(() => {
    return KANBAN_STAGES.map((col) => {
      let count = jobs.filter((j) => {
        const canonical = resolveCanonicalJobStage(j)
        if (canonical === 'Cancelled') return false
        if (canonical === 'Done' && isJobArchived(j, nowMs, claimedMap)) return false
        return canonical === col.id
      }).length
      if (col.id === 'Ready') count += pendingDirectShipments.length
      if (col.id === 'Out_For_Delivery') count += inTransitDirectShipments.length
      return {
        id: col.id,
        stage: col.shortTitle,
        count,
        fill: col.barHex,
      }
    })
  }, [jobs, nowMs, claimedMap, pendingDirectShipments.length, inTransitDirectShipments.length])

  const linkedSalesOrderIds = useMemo(
    () =>
      jobs
        .filter((j) => j.stage_status !== 'Cancelled' && j.sales_order_id)
        .map((j) => j.sales_order_id as string),
    [jobs]
  )

  const visibleKanbanStages = useMemo(() => {
    if (!hideEmptyCols) return KANBAN_STAGES
    const nonEmpty = KANBAN_STAGES.filter((col) => {
      if (col.id === 'Ready' && pendingDirectShipments.length > 0) return true
      if (col.id === 'Out_For_Delivery' && inTransitDirectShipments.length > 0) return true
      return filteredJobs.some((j) => matchesStageColumn(j, col.id))
    })
    return nonEmpty.length > 0 ? nonEmpty : KANBAN_STAGES.slice(0, 4)
  }, [hideEmptyCols, filteredJobs, pendingDirectShipments.length, inTransitDirectShipments.length])

  const jumpToStage = (stageId: JobStageStatus) => {
    if (viewMode === 'table') {
      setActiveTabStage(stageId)
      return
    }
    if (hideEmptyCols) {
      setHideEmptyCols(false)
    }
    const isDeliveryStage = stageId === 'Ready' || stageId === 'Out_For_Delivery' || stageId === 'Done'
    if (boardLens === 'floor' && isDeliveryStage) {
      setBoardLens('delivery')
    } else if (boardLens === 'delivery' && !isDeliveryStage) {
      setBoardLens('floor')
    }
    setHighlightedStage(stageId)
    window.setTimeout(() => {
      const el = laneRefs.current[stageId]
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' })
      }
    }, 40)
    window.setTimeout(() => {
      setHighlightedStage((prev) => (prev === stageId ? null : prev))
    }, 1500)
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

  const getStageNext = (job: JobOrder): JobStageStatus | null => getJobNextStage(job)

  const getStagePrev = (job: JobOrder): JobStageStatus | null => getJobPrevStage(job)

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
      case 'Out_For_Delivery':
        return 'bg-pink-100 text-[#D70F64] border-pink-300'
      case 'Done':
      case 'Completed':
        return 'bg-emerald-100 text-emerald-800 border-emerald-300'
      case 'Cancelled':
        return 'bg-rose-100 text-rose-700 border-rose-300'
      default:
        return 'bg-slate-100 text-slate-700 border-slate-300'
    }
  }

  const renderKanbanColumn = (col: (typeof KANBAN_STAGES)[number]) => {
    const colJobs = filteredJobs.filter((j) => matchesStageColumn(j, col.id))
    const extraDirectOrders =
      col.id === 'Ready'
        ? pendingDirectShipments
        : col.id === 'Out_For_Delivery'
          ? inTransitDirectShipments
          : []
    const totalCount = colJobs.length + extraDirectOrders.length
    const isDropTarget = dragOverStage === col.id
    const isHighlighted = highlightedStage === col.id

    const useSlimCards = compactCards && totalCount >= 2
    const pageSize = boardLens === 'all' ? 3 : 6
    const isColExpanded = Boolean(expandedCols[col.id]) || !compactCards
    const totalPages = Math.max(1, Math.ceil(totalCount / pageSize))
    const currentPage = Math.min(colPages[col.id] || 0, totalPages - 1)
    const startIdx = isColExpanded ? 0 : currentPage * pageSize
    const endIdx = isColExpanded ? totalCount : startIdx + pageSize

    const visibleColJobs = colJobs.slice(startIdx, Math.min(colJobs.length, endIdx))
    const ordersStart = Math.max(0, startIdx - colJobs.length)
    const ordersEnd = Math.max(0, endIdx - colJobs.length)
    const visibleDirectOrders = extraDirectOrders.slice(ordersStart, ordersEnd)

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
            const draggedJob = jobs.find((j) => j.id === draggedJobId)
            if (
              col.id === 'Out_For_Delivery' &&
              draggedJob &&
              !isJobDeliveryOrder(draggedJob)
            ) {
              toast.info(
                `Pick delivery vehicle & rider to move ${draggedJob.job_number} into Out for Delivery.`
              )
              setTransitTarget({ kind: 'job', job: draggedJob })
            } else {
              handleUpdateStage(draggedJobId, col.id)
            }
            setDraggedJobId(null)
          }
        }}
        className={cn(
          'flex flex-col rounded-2xl border transition-shadow duration-150 shadow-2xs',
          compactCards ? 'p-2.5 min-h-[105px]' : 'p-3.5 min-h-[220px]',
          col.color,
          col.topBand,
          isDropTarget && 'ring-2 ring-indigo-500 bg-indigo-50/70 border-indigo-400',
          isHighlighted && 'ring-2 ring-indigo-500 ring-offset-2 border-indigo-400 shadow-md'
        )}
      >
        {/* Column Header */}
        <div
          className={cn(
            'flex items-center justify-between border-b border-slate-200/80',
            compactCards ? 'pb-1.5 mb-2' : 'pb-3 mb-3'
          )}
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-sm">{col.emoji}</span>
            <div className="min-w-0">
              <span className="block text-xs font-black text-slate-900 tracking-tight truncate">
                {col.title}
              </span>
              {!compactCards && (
                <span className="block text-[10px] font-semibold text-slate-400">
                  {col.id === 'Out_For_Delivery'
                    ? 'Stage 7 · Delivery Only'
                    : col.id === 'Ready'
                      ? 'Stage 6 · Pickup / Pack'
                      : `Stage ${col.stepNum} of 8`}
                </span>
              )}
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {col.id === 'Out_For_Delivery' && boardLens !== 'delivery' && (
              <button
                type="button"
                onClick={() => setBoardLens('delivery')}
                className="rounded-md bg-pink-100 px-1.5 py-0.5 text-[10px] font-bold text-[#D70F64] hover:bg-pink-200 transition-colors"
                title="Expand Fulfillment & Delivery Hub"
              >
                Expand
              </button>
            )}
            <span
              className={cn(
                'inline-flex items-center justify-center rounded-full px-2 py-0.5 text-xs font-black tabular-nums',
                col.badgeBg
              )}
            >
              {totalCount}
            </span>
          </div>
        </div>

        {/* Cards Stack (Zero inner scrollbars: auto-slims at 2+ items and cleanly paginates above pageSize) */}
        <div className={cn('flex-1', useSlimCards ? 'space-y-1.5' : compactCards ? 'space-y-2' : 'space-y-3')}>
          {visibleColJobs.map((job) => {
            const next = getStageNext(job)
            const prev = getStagePrev(job)
            const overdue = isOverdue(job.deadline)
            const priorityBadge = getPriorityBadge(job.priority)
            const resolvedCustomer = resolveJobCustomer(job)
            const loyaltyInfo =
              resolvedCustomer.loyalty_tier || resolvedCustomer.customer_type
                ? getLoyaltyBadge(
                  resolvedCustomer.loyalty_tier as any,
                  resolvedCustomer.customer_type as any
                )
                : null
            const canonicalStage = resolveCanonicalJobStage(job)
            const isCompletedStage = canonicalStage === 'Done'
            const isTransitStage = canonicalStage === 'Out_For_Delivery'
            const isDragging = draggedJobId === job.id
            const deliveryMode = isJobDeliveryOrder(job)
            const vehicleId = job.dispatch_vehicle || job.sales_orders?.dispatch_vehicle
            const shipmentMeta = extractJobShipmentMeta(job.notes)

            const progressSteps = getJobPipelineStages(job)
            const currentStageIdx = progressSteps.indexOf(canonicalStage)
            const currentProgressCount = currentStageIdx >= 0 ? currentStageIdx + 1 : 1

            const leftAccent = isTransitStage
              ? 'border-l-4 border-l-[#D70F64]'
              : overdue && !isCompletedStage
                ? 'border-l-4 border-l-rose-500'
                : job.priority === 'Rush'
                  ? 'border-l-4 border-l-rose-500'
                  : job.priority === 'High'
                    ? 'border-l-4 border-l-amber-500'
                    : 'border-l-4 border-l-indigo-500'

            if (useSlimCards) {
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
                    'rounded-xl border border-slate-200 bg-white p-2 shadow-2xs hover:shadow-md transition-shadow duration-150 flex flex-col gap-1 cursor-grab active:cursor-grabbing',
                    leftAccent,
                    isDragging && 'opacity-50 scale-98 ring-2 ring-indigo-300'
                  )}
                >
                  {/* Slim Row 1: JO# + Priority + Customer + Mini Actions */}
                  <div className="flex items-center justify-between gap-1">
                    <div className="flex items-center gap-1 min-w-0 flex-1">
                      <GripVertical className="h-3 w-3 text-slate-300 shrink-0" />
                      <span className="font-mono text-[11px] font-black text-indigo-700 shrink-0">
                        {job.job_number}
                      </span>
                      {priorityBadge && (
                        <span
                          className={cn(
                            'text-[9px] px-1 py-0 rounded border shrink-0 leading-tight',
                            priorityBadge.className
                          )}
                        >
                          {priorityBadge.label}
                        </span>
                      )}
                      <span className="text-xs font-bold text-slate-900 truncate">
                        · {resolvedCustomer.name}
                      </span>
                    </div>

                    <div className="inline-flex items-center gap-0.5 rounded-md border border-slate-200 bg-slate-50 p-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleOpenEdit(job)}
                        title="Edit"
                        className="rounded p-0.5 text-slate-500 hover:bg-white hover:text-indigo-700"
                      >
                        <Edit2 className="h-2.5 w-2.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleVoidJob(job)}
                        title="Void"
                        className="rounded p-0.5 text-slate-500 hover:bg-white hover:text-amber-700"
                      >
                        <Ban className="h-2.5 w-2.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRequestDelete(job)}
                        title="Delete"
                        className="rounded p-0.5 text-slate-500 hover:bg-white hover:text-rose-700"
                      >
                        <Trash2 className="h-2.5 w-2.5" />
                      </button>
                    </div>
                  </div>

                  {/* Slim Row 2: Transit Strip OR Workstation + Step Count + Progress Bar */}
                  {isTransitStage ? (
                    <div className="flex items-center justify-between gap-1.5 rounded-lg border border-pink-200 bg-pink-50/70 px-2 py-1 text-[10px]">
                      <span className="inline-flex items-center gap-1 font-bold text-[#D70F64] truncate">
                        <span className="h-1.5 w-1.5 rounded-full bg-[#D70F64] shrink-0" />
                        <span>
                          {shipmentMeta?.isOverseas
                            ? shipmentMeta.overseasPhase === 'in_flight'
                              ? `${vehicleId === 'sea_cargo' ? '🚢 Sea' : '✈️ Plane'} → ${shipmentMeta.destinationCountry || 'Dest'}`
                              : `🚐 → ${shipmentMeta.airportHub || 'Airport'}`
                            : 'En Route'}
                        </span>
                        {!shipmentMeta?.isOverseas && job.sales_orders?.shipping_address && (
                          <span className="font-normal text-slate-600 truncate">
                            · {job.sales_orders.shipping_address}
                          </span>
                        )}
                      </span>
                      <button
                        type="button"
                        onClick={() => setTransitTarget({ kind: 'job', job })}
                        className="shrink-0 rounded bg-white border border-pink-200 px-1.5 py-0.5 text-[9px] font-bold text-[#D70F64] hover:bg-pink-100"
                      >
                        {shipmentMeta?.isOverseas ? 'Legs' : 'Track'}
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2">
                      <div className="flex-1 min-w-0 space-y-1">
                        <div className="flex items-center justify-between gap-1 text-[10px] font-semibold text-slate-700">
                          <span className="truncate">{job.production_area || 'General Printing'}</span>
                          <span className="font-black text-indigo-700 shrink-0 tabular-nums">
                            {currentProgressCount}/{progressSteps.length}
                          </span>
                        </div>
                        <div className="flex items-center gap-0.5">
                          {progressSteps.map((sVal, idx) => (
                            <span
                              key={sVal}
                              title={getStageLabel(sVal)}
                              className={cn(
                                'h-1 flex-1 rounded-full',
                                idx <= (currentStageIdx >= 0 ? currentStageIdx : 0)
                                  ? col.dotColor
                                  : 'bg-slate-200'
                              )}
                            />
                          ))}
                        </div>
                      </div>
                      {(Number(job.estimated_cost) || 0) > 0 && (
                        <span className="inline-flex items-center gap-0.5 rounded bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 shrink-0 tabular-nums">
                          <PesoIcon className="h-2.5 w-2.5 shrink-0" />
                          {Number(job.estimated_cost).toLocaleString()}
                        </span>
                      )}
                    </div>
                  )}

                  {/* Slim Row 3: Operator/Due + Ticket/Move Buttons */}
                  <div className="flex items-center justify-between gap-1.5 pt-1 border-t border-slate-100">
                    <div className="flex items-center gap-1.5 min-w-0 text-[10px] text-slate-500">
                      <span className="truncate font-medium">
                        {job.assigned_operator || 'Unassigned'}
                      </span>
                      <span>·</span>
                      <span className={cn('shrink-0 font-semibold', overdue && !isCompletedStage && 'text-rose-600')}>
                        {formatDate(job.deadline)}
                      </span>
                      {!isCompletedStage && !deliveryMode && (
                        <span className="rounded bg-teal-50 px-1 text-[9px] font-bold text-teal-700 shrink-0">
                          Pickup
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedJob(job)
                          setShowTicketModal(true)
                        }}
                        className="rounded-md border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700 hover:bg-indigo-100"
                      >
                        Ticket
                      </button>
                      {prev && (
                        <button
                          type="button"
                          onClick={() => handleUpdateStage(job.id, prev)}
                          className="rounded-md border border-slate-200 p-0.5 text-slate-600 hover:bg-slate-100"
                          title={`Move back to ${getStageLabel(prev)}`}
                        >
                          <ChevronLeft className="h-3 w-3" />
                        </button>
                      )}
                      {canonicalStage === 'Ready' ? (
                        deliveryMode ? (
                          <button
                            type="button"
                            onClick={() => setTransitTarget({ kind: 'job', job })}
                            className="inline-flex items-center gap-0.5 rounded-md bg-[#D70F64] px-2 py-0.5 text-[10px] font-bold text-white hover:opacity-95"
                          >
                            Dispatch
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleUpdateStage(job.id, 'Done')}
                            className="inline-flex items-center gap-0.5 rounded-md bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-emerald-700"
                          >
                            Claimed
                          </button>
                        )
                      ) : canonicalStage === 'Out_For_Delivery' ? (
                        <button
                          type="button"
                          onClick={() => handleUpdateStage(job.id, 'Done')}
                          className="inline-flex items-center gap-0.5 rounded-md bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-emerald-700"
                        >
                          Delivered
                        </button>
                      ) : next ? (
                        <button
                          type="button"
                          onClick={() => handleUpdateStage(job.id, next)}
                          className="inline-flex items-center gap-0.5 rounded-md bg-indigo-600 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-indigo-700"
                          title={`Move to ${getStageLabel(next)}`}
                        >
                          <span>{KANBAN_STAGES.find((s) => s.id === next)?.shortTitle || 'Next'}</span>
                          <ChevronRight className="h-3 w-3" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleArchiveNow(job)}
                          className="inline-flex items-center gap-0.5 rounded-md bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700"
                        >
                          Archive
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )
            }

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
                  'rounded-xl border border-slate-200 bg-white shadow-2xs hover:shadow-md transition-shadow duration-150 flex flex-col cursor-grab active:cursor-grabbing',
                  compactCards ? 'p-2.5 gap-1.5' : 'p-3.5 gap-2.5',
                  leftAccent,
                  isDragging && 'opacity-50 scale-98 ring-2 ring-indigo-300'
                )}
              >
                {/* Header Row 1: Clean Drag Grip + JO# + Inline Priority + Separated Action Pill Strip */}
                <div className="flex items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1 min-w-0 flex-wrap">
                    <GripVertical className="h-3.5 w-3.5 text-slate-300 shrink-0" />
                    <span className="font-mono text-xs font-black text-indigo-700 whitespace-nowrap">
                      {job.job_number}
                    </span>
                    {compactCards && priorityBadge && (
                      <span
                        className={cn(
                          'text-[9px] px-1.5 py-0.2 rounded border whitespace-nowrap leading-tight',
                          priorityBadge.className
                        )}
                      >
                        {priorityBadge.label}
                      </span>
                    )}
                    {compactCards && overdue && !isCompletedStage && !isTransitStage && (
                      <span className="text-[9px] px-1.5 py-0.2 rounded bg-rose-50 border border-rose-200 font-bold text-rose-700">
                        Late
                      </span>
                    )}
                  </div>

                  {/* Clean Segmented Edit / Void / Delete Strip */}
                  <div className="inline-flex items-center gap-0.5 rounded-lg border border-slate-200 bg-slate-50/90 p-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleOpenEdit(job)}
                      title="Edit Print Ticket"
                      className="rounded-md p-1 text-slate-500 hover:bg-white hover:text-indigo-700 hover:shadow-2xs transition-colors"
                    >
                      <Edit2 className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleVoidJob(job)}
                      title="Void / Cancel Ticket"
                      className="rounded-md p-1 text-slate-500 hover:bg-white hover:text-amber-700 hover:shadow-2xs transition-colors"
                    >
                      <Ban className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRequestDelete(job)}
                      title="Delete Ticket (PIN Required)"
                      className="rounded-md p-1 text-slate-500 hover:bg-white hover:text-rose-700 hover:shadow-2xs transition-colors"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>

                {/* Row 2 (Expanded in Detailed Mode only — kept inline in Compact mode to save vertical space) */}
                {!compactCards && (priorityBadge || !isCompletedStage || overdue) && (
                  <div className="flex flex-wrap items-center gap-1.5">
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

                    {!isCompletedStage && !deliveryMode && (
                      <span
                        className="inline-flex items-center gap-1 rounded-md border border-teal-200 bg-teal-50 px-1.5 py-0.5 text-[10px] font-bold text-teal-800 whitespace-nowrap"
                        title="Pickup order: Stage 6 goes directly to Claimed, skipping Stage 7 transit"
                      >
                        🏪 Counter Pickup
                      </span>
                    )}

                    {overdue && !isCompletedStage && !isTransitStage && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-rose-50 border border-rose-200 px-1.5 py-0.5 text-[10px] font-bold text-rose-700">
                        <AlertTriangle className="h-2.5 w-2.5" />
                        <span>Late</span>
                      </span>
                    )}
                  </div>
                )}

                {/* Auto-Archive Live Countdown Banner for Stage 8 Claimed Jobs */}
                {isCompletedStage && (
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-[10px] font-bold text-emerald-800">
                    <span className="inline-flex items-center gap-1 truncate">
                      <Clock className="h-3 w-3 text-emerald-600 shrink-0" />
                      {formatArchiveCountdown(job, nowMs, claimedMap)}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleArchiveNow(job)}
                      className="rounded bg-white border border-emerald-300 px-1.5 py-0.5 text-[10px] font-black text-emerald-700 hover:bg-emerald-100 transition-colors shrink-0"
                    >
                      Archive
                    </button>
                  </div>
                )}

                {/* Client Name + Compact Inline Badges */}
                <div>
                  <div className="flex items-center justify-between gap-1.5">
                    <p className={cn('font-bold text-slate-900 truncate', compactCards ? 'text-[13px]' : 'text-sm')}>
                      {resolvedCustomer.name}
                    </p>
                    {compactCards && !isCompletedStage && !deliveryMode && (
                      <span
                        className="shrink-0 rounded bg-teal-50 border border-teal-200 px-1.5 py-0.2 text-[9px] font-bold text-teal-800"
                        title="Counter Pickup"
                      >
                        Pickup
                      </span>
                    )}
                  </div>
                  {(loyaltyInfo || job.sales_orders || (compactCards && (deliveryMode || (Number(job.estimated_cost) || 0) > 0))) && (
                    <div className="mt-1 flex flex-wrap items-center gap-1">
                      {loyaltyInfo && (
                        <span
                          className={cn(
                            'inline-flex items-center text-[9px] font-bold px-1.5 py-0.2 rounded border',
                            loyaltyInfo.badgeClass
                          )}
                        >
                          {loyaltyInfo.label}
                        </span>
                      )}
                      {job.sales_orders && (
                        <Link
                          href={`/sales?search=${encodeURIComponent(job.sales_orders.order_number)}`}
                          className="font-mono text-[9px] font-bold text-indigo-600 bg-indigo-50 border border-indigo-100 rounded px-1.5 py-0.2 hover:underline"
                        >
                          {job.sales_orders.order_number}
                        </Link>
                      )}
                      {compactCards && deliveryMode && vehicleId && (
                        <VehicleBadge
                          vehicleId={vehicleId}
                          courierName={job.sales_orders?.courier_name}
                          compact
                        />
                      )}
                      {compactCards && (Number(job.estimated_cost) || 0) > 0 && (
                        <span className="inline-flex items-center gap-0.5 rounded bg-emerald-50 border border-emerald-200 px-1.5 py-0.2 text-[10px] font-bold text-emerald-700 tabular-nums">
                          <PesoIcon className="h-2.5 w-2.5 shrink-0" />
                          {Number(job.estimated_cost).toLocaleString()}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* Foodpanda-Style Live Transit Animation inside Stage 7 Out for Delivery cards */}
                {isTransitStage && (
                  <DeliveryTransitTracker
                    data={jobToDeliveryTransitData(job)}
                    variant="mini"
                    onOpenFullTracker={() => setTransitTarget({ kind: 'job', job })}
                  />
                )}

                {/* Workstation & Dynamic Progress Bar */}
                {!isTransitStage && (
                  <div className="space-y-1">
                    <div
                      className={cn(
                        'text-slate-700 bg-indigo-50/60 rounded-lg border border-indigo-100 flex items-center justify-between gap-2 font-semibold',
                        compactCards ? 'px-2 py-1 text-[10px]' : 'px-2.5 py-1.5 text-[11px]'
                      )}
                    >
                      <span className="truncate flex items-center gap-1">
                        <Layers className="h-3 w-3 text-indigo-600 shrink-0" />
                        <span className="truncate">{job.production_area || 'General Printing'}</span>
                      </span>
                      <span className="text-[10px] text-indigo-700 font-black shrink-0 tabular-nums">
                        {currentProgressCount}/{progressSteps.length}
                      </span>
                    </div>
                    <div className="flex items-center gap-1">
                      {progressSteps.map((sVal, idx) => (
                        <span
                          key={sVal}
                          title={getStageLabel(sVal)}
                          className={cn(
                            'h-1.5 flex-1 rounded-full transition-colors duration-100',
                            idx <= (currentStageIdx >= 0 ? currentStageIdx : 0)
                              ? col.dotColor
                              : 'bg-slate-200'
                          )}
                        />
                      ))}
                    </div>
                  </div>
                )}

                {/* Detailed Mode Only: Full Vehicle + Est Cost Chips */}
                {!compactCards && (vehicleId || (Number(job.estimated_cost) || 0) > 0) && (
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    {deliveryMode && vehicleId && (
                      <VehicleBadge
                        vehicleId={vehicleId}
                        courierName={job.sales_orders?.courier_name}
                        compact
                      />
                    )}
                    {(Number(job.estimated_cost) || 0) > 0 && (
                      <span className="inline-flex items-center gap-0.5 rounded-md bg-emerald-50 border border-emerald-200 px-2 py-0.5 font-bold text-emerald-700 tabular-nums">
                        <PesoIcon className="h-3 w-3 shrink-0" /> Est {Number(job.estimated_cost).toLocaleString()}
                      </span>
                    )}
                  </div>
                )}

                {/* Technical Specs (single clean truncated line in compact, 2 lines in detailed) */}
                {job.specifications && !isTransitStage && (
                  <p
                    className={cn(
                      'text-[10px] text-slate-600 bg-amber-50/50 rounded-lg border border-amber-100 overflow-hidden',
                      compactCards ? 'truncate px-2 py-1 leading-normal' : 'line-clamp-2 px-2.5 py-1.5 leading-relaxed text-[11px]'
                    )}
                    title={job.specifications}
                  >
                    📐 {job.specifications}
                  </p>
                )}

                {/* Operator Avatar + Deadline + Artwork */}
                <div className="flex items-center justify-between text-[10px] text-slate-600 pt-1 border-t border-slate-100 gap-2">
                  <div className="flex items-center gap-1 min-w-0">
                    <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-[8px] font-black text-indigo-700">
                      {getInitials(job.assigned_operator)}
                    </span>
                    <span className="truncate font-semibold">
                      {job.assigned_operator || 'Unassigned'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span
                      className={cn(
                        'flex items-center gap-0.5 font-semibold',
                        overdue && !isCompletedStage ? 'text-rose-600 font-bold' : 'text-slate-500'
                      )}
                    >
                      <Calendar className="h-2.5 w-2.5" />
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

                {/* Clean Non-Duplicated Action Footer */}
                <div className="flex items-center justify-between pt-2 border-t border-slate-100 gap-1.5">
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

                    {/* Optional subtle switch button on Stage 6 only (no duplicate button!) */}
                    {canonicalStage === 'Ready' && !deliveryMode && (
                      <button
                        type="button"
                        onClick={() => setTransitTarget({ kind: 'job', job })}
                        title="Client requested delivery? Switch to Out for Delivery"
                        className="inline-flex items-center justify-center rounded-lg p-1.5 text-slate-500 bg-slate-50 hover:bg-pink-50 hover:text-[#D70F64] transition border border-slate-200"
                      >
                        <Truck className="h-3.5 w-3.5" />
                      </button>
                    )}

                    {canonicalStage === 'Ready' && deliveryMode && (
                      <button
                        type="button"
                        onClick={() => handleUpdateStage(job.id, 'Done')}
                        title="Client picked up at counter (Skip Transit)"
                        className="inline-flex items-center justify-center rounded-lg p-1.5 text-emerald-700 bg-emerald-50 hover:bg-emerald-100 transition border border-emerald-200"
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                    )}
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

                    {canonicalStage === 'Ready' ? (
                      deliveryMode ? (
                        <button
                          type="button"
                          onClick={() => setTransitTarget({ kind: 'job', job })}
                          className="inline-flex items-center gap-1 rounded-lg bg-gradient-to-r from-[#D70F64] to-rose-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:opacity-95 transition shadow-2xs whitespace-nowrap"
                          title="Assign rider & dispatch Out for Delivery"
                        >
                          <span>Dispatch</span>
                          <ChevronRight className="h-3.5 w-3.5" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleUpdateStage(job.id, 'Done')}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700 transition shadow-2xs whitespace-nowrap"
                          title="Mark Counter Pickup Complete (Skips Stage 7 Transit)"
                        >
                          <Check className="h-3.5 w-3.5" />
                          <span>Claimed</span>
                        </button>
                      )
                    ) : canonicalStage === 'Out_For_Delivery' ? (
                      <button
                        type="button"
                        onClick={() => handleUpdateStage(job.id, 'Done')}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700 transition shadow-2xs whitespace-nowrap"
                        title="Confirm Delivered to Customer"
                      >
                        <Check className="h-3.5 w-3.5" />
                        <span>Delivered</span>
                      </button>
                    ) : next ? (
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
                      <button
                        type="button"
                        onClick={() => handleArchiveNow(job)}
                        className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 px-2.5 py-1 rounded-lg border border-emerald-200 transition"
                        title="Move to Completed Archive immediately"
                      >
                        <Archive className="h-3 w-3" /> Archive
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )
          })}

          {/* Direct Sales / POS Shipment Cards inside Lane 6 (Pending Dispatch) & Lane 7 (Out for Delivery) */}
          {visibleDirectOrders.map((order) => {
            const isDirectTransit = order.fulfillment_status === 'out_for_delivery'
            const customerName = order.customers?.name || order.recipient_name || 'Customer Delivery'
            return (
              <div
                key={`so-${order.id}`}
                className={cn(
                  'rounded-2xl border bg-white p-3.5 shadow-2xs hover:shadow-md transition-all flex flex-col gap-2.5',
                  isDirectTransit
                    ? 'border-pink-200 border-l-4 border-l-[#D70F64]'
                    : 'border-amber-200 border-l-4 border-l-orange-500'
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="rounded bg-indigo-50 border border-indigo-200 px-1.5 py-0.5 text-[10px] font-black text-indigo-700 font-mono">
                      {order.order_number}
                    </span>
                    <span className="text-[10px] font-bold text-slate-500 truncate">
                      POS / Sales Delivery
                    </span>
                  </div>
                  <Link
                    href={`/sales?search=${encodeURIComponent(order.order_number)}`}
                    className="text-[10px] font-bold text-indigo-600 hover:underline shrink-0"
                  >
                    Order ↗
                  </Link>
                </div>

                <div>
                  <p className="text-sm font-bold text-slate-900 truncate">{customerName}</p>
                  {order.shipping_address && (
                    <p className="text-[11px] text-slate-500 truncate mt-0.5">
                      📍 {order.shipping_address}
                    </p>
                  )}
                </div>

                {isDirectTransit ? (
                  <DeliveryTransitTracker
                    data={orderToDeliveryTransitData(order)}
                    variant="mini"
                    onOpenFullTracker={() => setTransitTarget({ kind: 'order', order })}
                  />
                ) : (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <VehicleBadge
                      vehicleId={order.dispatch_vehicle || 'motorcycle'}
                      courierName={order.courier_name}
                      compact
                    />
                    <span className="rounded-md bg-amber-50 border border-amber-200 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                      Awaiting Rider Pickup
                    </span>
                  </div>
                )}

                <div className="flex items-center justify-between pt-2 border-t border-slate-100 gap-2">
                  <button
                    type="button"
                    onClick={() => setTransitTarget({ kind: 'order', order })}
                    className="inline-flex items-center gap-1 rounded-lg bg-pink-50 border border-pink-200 px-2.5 py-1.5 text-[11px] font-bold text-[#D70F64] hover:bg-pink-100 transition"
                  >
                    <Navigation className="h-3 w-3" />
                    <span>{isDirectTransit ? 'Live Track' : 'Dispatch Rider'}</span>
                  </button>

                  {isDirectTransit && (
                    <button
                      type="button"
                      onClick={() => handleMarkDirectOrderDelivered(order)}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700 transition"
                    >
                      <Check className="h-3.5 w-3.5" />
                      <span>Delivered</span>
                    </button>
                  )}
                </div>
              </div>
            )
          })}

          {totalCount === 0 && (
            <div
              className={cn(
                'flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300/80 bg-white/50 text-center gap-1',
                compactCards ? 'h-14 p-2' : 'h-24 p-3'
              )}
            >
              <span className="text-[11px] font-semibold text-slate-400">
                {isDropTarget
                  ? 'Drop ticket here'
                  : col.id === 'Done'
                    ? 'Archives 5m after claim'
                    : col.id === 'Out_For_Delivery'
                      ? 'No active transit'
                      : 'Empty — drag ticket'}
              </span>
              {col.id === 'Done' && archivedJobs.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setViewMode('table')
                    setActiveTabStage('archived')
                  }}
                  className="inline-flex items-center gap-1 rounded bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 hover:bg-emerald-100 transition-colors"
                >
                  <Archive className="h-2.5 w-2.5" />
                  <span>{archivedJobs.length} archived</span>
                </button>
              )}
            </div>
          )}

          {/* Clean In-Column Pager & Expand Toggle when > pageSize (never chops cards or adds scrollbars) */}
          {compactCards && totalCount > pageSize && (
            <div className="flex items-center justify-between gap-1.5 pt-1.5 mt-1 border-t border-slate-200/70 text-[10px] font-semibold text-slate-600">
              {!isColExpanded ? (
                <>
                  <span className="tabular-nums text-slate-500">
                    {startIdx + 1}–{Math.min(endIdx, totalCount)} of {totalCount}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={currentPage === 0}
                      onClick={() =>
                        setColPages((p) => ({ ...p, [col.id]: Math.max(0, currentPage - 1) }))
                      }
                      className="rounded border border-slate-200 bg-white p-0.5 text-slate-600 hover:bg-slate-50 disabled:opacity-40"
                      title="Previous cards"
                    >
                      <ChevronLeft className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      disabled={currentPage >= totalPages - 1}
                      onClick={() =>
                        setColPages((p) => ({
                          ...p,
                          [col.id]: Math.min(totalPages - 1, currentPage + 1),
                        }))
                      }
                      className="rounded border border-slate-200 bg-white p-0.5 text-slate-600 hover:bg-slate-50 disabled:opacity-40"
                      title="Next cards"
                    >
                      <ChevronRight className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setExpandedCols((e) => ({ ...e, [col.id]: true }))}
                      className="rounded border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 font-bold text-indigo-700 hover:bg-indigo-100"
                    >
                      All
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <span className="text-slate-500">Showing all {totalCount}</span>
                  <button
                    type="button"
                    onClick={() => setExpandedCols((e) => ({ ...e, [col.id]: false }))}
                    className="rounded border border-slate-200 bg-white px-2 py-0.5 font-bold text-slate-700 hover:bg-slate-50"
                  >
                    Collapse
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    )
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
                8-Stage Shop-to-Doorstep Pipeline
              </span>
            </div>
            <p className="mt-1 text-xs sm:text-sm text-slate-600">
              Drag cards across lanes, track Out for Delivery shipments live (Foodpanda-style), auto-archive claimed orders after 5 mins, or edit/void tickets.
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
        <ProductionSummaryCards
          jobs={jobs}
          inTransitOrdersCount={inTransitDirectShipments.length}
          archivedCount={archivedJobs.length}
          isLoading={isLoading}
        />

        {/* Collapsible Shop Workload Stage Chart */}
        {showFloorStats && (
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h3 className="text-sm font-black text-slate-900">Jobs Across the 8 Shop &amp; Delivery Stages</h3>
                <p className="text-xs text-slate-500">Spot bottlenecks instantly across Intake, Production, Ready Pickup, Out for Delivery &amp; Recent Claims</p>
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
                    Click &ldquo;Create Ticket →&rdquo; to open a pre-filled Print Job Ticket with the client&apos;s order details.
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

            <div className="flex gap-2.5 overflow-x-auto pb-1">
              {pendingPrintOrders.map((ord) => {
                const itemsText = ord.items && ord.items.length > 0
                  ? ord.items.map((i) => `${i.quantity}× ${i.item_name}`).join(', ')
                  : ord.customer_notes || 'Custom Print Job'
                return (
                  <div
                    key={ord.id}
                    className="min-w-[270px] max-w-[320px] shrink-0 rounded-xl border border-indigo-200/80 bg-white p-2.5 flex items-center justify-between gap-2.5 hover:border-indigo-400 transition-colors shadow-2xs"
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
                  {PRINT_WORKSTATIONS.map((ws) => (
                    <option key={ws.id} value={ws.id}>
                      {ws.id}
                    </option>
                  ))}
                  {Array.from(
                    new Set(
                      jobs
                        .map((j) => j.production_area)
                        .filter(
                          (area): area is string =>
                            Boolean(area) && !PRINT_WORKSTATIONS.some((w) => w.id === area)
                        )
                    )
                  ).map((customArea) => (
                    <option key={customArea} value={customArea}>
                      {customArea}
                    </option>
                  ))}
                </select>
              </div>

              {viewMode === 'kanban' && (
                <>
                  {/* Workspace Lens Switcher: eliminates scrolling by letting staff view Floor (1-5), Delivery (6-8), or All 8 */}
                  <div className="flex rounded-xl border border-indigo-200 p-0.5 bg-indigo-50/50 text-xs font-bold">
                    {[
                      { id: 'all' as const, label: 'All 8' },
                      { id: 'floor' as const, label: 'Floor (1–5)' },
                      { id: 'delivery' as const, label: 'Delivery (6–8)' },
                    ].map((lens) => {
                      const active = boardLens === lens.id
                      const transitCount = stageWorkloadData[6]?.count || 0
                      return (
                        <button
                          key={lens.id}
                          type="button"
                          onClick={() => setBoardLens(lens.id)}
                          className={cn(
                            'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg transition-colors',
                            active
                              ? lens.id === 'delivery'
                                ? 'bg-[#D70F64] text-white shadow-2xs'
                                : 'bg-indigo-600 text-white shadow-2xs'
                              : 'text-slate-600 hover:text-indigo-700'
                          )}
                        >
                          <span>{lens.label}</span>
                          {lens.id === 'delivery' && transitCount > 0 && (
                            <span
                              className={cn(
                                'rounded-full px-1.5 py-0.2 text-[10px] font-black tabular-nums',
                                active ? 'bg-white/25 text-white' : 'bg-pink-100 text-[#D70F64]'
                              )}
                            >
                              {transitCount}
                            </span>
                          )}
                        </button>
                      )
                    })}
                  </div>

                  <button
                    type="button"
                    onClick={() => setCompactCards((v) => !v)}
                    className={cn(
                      'inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-bold transition-colors',
                      compactCards
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    )}
                    title="Switch between Compact anti-scroll cards and Detailed cards"
                  >
                    <span>{compactCards ? 'Compact' : 'Detailed'}</span>
                  </button>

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
                    <span>{hideEmptyCols ? 'Active Only' : 'All Lanes'}</span>
                  </button>
                </>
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
                  <span>Table &amp; Archive</span>
                </button>
              </div>
            </div>
          </div>

          {/* 8-Stage Pipeline Stepper Strip (Quick Jump + Bottleneck Count + Archive/Voided Shortcuts) */}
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
                          ? meta.id === 'Out_For_Delivery'
                            ? 'border-pink-200 bg-pink-50 text-[#D70F64] hover:border-pink-400'
                            : 'border-indigo-200 bg-indigo-50/70 text-slate-800 hover:border-indigo-400'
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

              {archivedJobs.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setViewMode('table')
                    setActiveTabStage('archived')
                  }}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-bold transition',
                    viewMode === 'table' && activeTabStage === 'archived'
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                  )}
                >
                  <Archive className="h-3 w-3" />
                  <span>Archive ({archivedJobs.length})</span>
                </button>
              )}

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

            {viewMode === 'kanban' && (
              <span className="text-[11px] font-medium text-slate-400 hidden sm:inline">
                4+4 Shop-to-Doorstep · Claimed jobs archive after 5m
              </span>
            )}
          </div>
        </div>

        {/* View Mode 1: ADAPTIVE KANBAN BOARD (All 8 / Floor 1-5 / Delivery Hub 6-8) */}
        {viewMode === 'kanban' ? (
          hideEmptyCols ? (
            <div
              className={cn(
                'grid grid-cols-1 md:grid-cols-2 gap-3.5 items-start',
                visibleKanbanStages.length <= 2
                  ? 'xl:grid-cols-2'
                  : visibleKanbanStages.length === 3
                    ? 'xl:grid-cols-3'
                    : 'xl:grid-cols-4'
              )}
            >
              {visibleKanbanStages.map((col) => renderKanbanColumn(col))}
            </div>
          ) : boardLens === 'floor' ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2 px-1">
                <div className="flex items-center gap-2">
                  <span className="inline-flex h-5 w-5 items-center justify-center rounded-md bg-indigo-600 text-[10px] font-black text-white">
                    1–5
                  </span>
                  <h2 className="text-xs font-black uppercase tracking-wider text-slate-700">
                    Shop Floor Focus · Queued to QC Check
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setBoardLens('delivery')}
                  className="inline-flex items-center gap-1 rounded-full border border-pink-200 bg-pink-50 px-3 py-1 text-[11px] font-bold text-[#D70F64] hover:bg-pink-100 transition-colors"
                >
                  <span>Go to Delivery &amp; Pickup (6–8)</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3.5 items-start">
                {KANBAN_STAGES.slice(0, 5).map((col) => renderKanbanColumn(col))}
              </div>
            </div>
          ) : boardLens === 'delivery' ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2 px-1">
                <div className="flex items-center gap-2">
                  <span className="inline-flex h-5 w-5 items-center justify-center rounded-md bg-[#D70F64] text-[10px] font-black text-white">
                    6–8
                  </span>
                  <h2 className="text-xs font-black uppercase tracking-wider text-slate-700">
                    Dispatch &amp; Out-for-Delivery Command Hub
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setBoardLens('floor')}
                  className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-[11px] font-bold text-indigo-700 hover:bg-indigo-100 transition-colors"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  <span>Back to Print Floor (1–5)</span>
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-start">
                {KANBAN_STAGES.slice(5, 8).map((col) => renderKanbanColumn(col))}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Row 1: Stages 1–4 */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 px-1">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex h-5 w-5 items-center justify-center rounded-md bg-indigo-600 text-[10px] font-black text-white">
                      1
                    </span>
                    <h2 className="text-xs font-black uppercase tracking-wider text-slate-700">
                      Intake &amp; Print Floor · Stages 1–4
                    </h2>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setBoardLens('floor')}
                      className="text-[11px] font-bold text-indigo-600 hover:underline"
                    >
                      Focus Floor →
                    </button>
                    <span className="rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[11px] font-bold text-indigo-700 tabular-nums">
                      {filteredJobs.filter((j) =>
                        KANBAN_STAGES.slice(0, 4).some((col) => matchesStageColumn(j, col.id))
                      ).length}{' '}
                      active
                    </span>
                  </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5 items-start">
                  {KANBAN_STAGES.slice(0, 4).map((col) => renderKanbanColumn(col))}
                </div>
              </div>

              {/* Row 2: Stages 5–8 */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 px-1">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex h-5 w-5 items-center justify-center rounded-md bg-[#D70F64] text-[10px] font-black text-white">
                      2
                    </span>
                    <h2 className="text-xs font-black uppercase tracking-wider text-slate-700">
                      QC Check, Ready Pickup, Out for Delivery &amp; Claimed · Stages 5–8
                    </h2>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setBoardLens('delivery')}
                      className="text-[11px] font-bold text-[#D70F64] hover:underline"
                    >
                      Open Delivery Hub →
                    </button>
                    <span className="rounded-full border border-pink-200 bg-pink-50 px-2.5 py-0.5 text-[11px] font-bold text-[#D70F64] tabular-nums">
                      {filteredJobs.filter((j) =>
                        KANBAN_STAGES.slice(4, 8).some((col) => matchesStageColumn(j, col.id))
                      ).length + directShipmentOrders.length}{' '}
                      in fulfillment &amp; transit
                    </span>
                  </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5 items-start">
                  {KANBAN_STAGES.slice(4, 8).map((col) => renderKanbanColumn(col))}
                </div>
              </div>
            </div>
          )
        ) : (
          /* View Mode 2: TABBED TABLE & ARCHIVE VIEW */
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
                Active Floor (
                {
                  jobs.filter((j) => {
                    const c = resolveCanonicalJobStage(j)
                    return c !== 'Cancelled' && !(c === 'Done' && isJobArchived(j, nowMs, claimedMap))
                  }).length
                }
                )
              </button>
              {KANBAN_STAGES.map((s) => {
                const count = jobs.filter((j) => {
                  const c = resolveCanonicalJobStage(j)
                  if (s.id === 'Done' && isJobArchived(j, nowMs, claimedMap)) return false
                  return c === s.id
                }).length
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setActiveTabStage(s.id)}
                    className={cn(
                      'border-b-2 px-4 py-2.5 text-xs font-bold whitespace-nowrap transition',
                      activeTabStage === s.id
                        ? s.id === 'Out_For_Delivery'
                          ? 'border-[#D70F64] text-[#D70F64]'
                          : 'border-indigo-600 text-indigo-700'
                        : 'border-transparent text-slate-500 hover:text-slate-800'
                    )}
                  >
                    {s.emoji} {s.shortTitle} ({count})
                  </button>
                )
              })}
              <button
                type="button"
                onClick={() => setActiveTabStage('archived')}
                className={cn(
                  'border-b-2 px-4 py-2.5 text-xs font-bold whitespace-nowrap transition inline-flex items-center gap-1',
                  activeTabStage === 'archived'
                    ? 'border-emerald-600 text-emerald-700'
                    : 'border-transparent text-emerald-600 hover:text-emerald-800'
                )}
              >
                <Archive className="h-3 w-3" />
                <span>Completed Archive ({archivedJobs.length})</span>
              </button>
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
                      const resolvedCustomer = resolveJobCustomer(job)
                      const loyaltyInfo =
                        resolvedCustomer.loyalty_tier || resolvedCustomer.customer_type
                          ? getLoyaltyBadge(
                            resolvedCustomer.loyalty_tier as any,
                            resolvedCustomer.customer_type as any
                          )
                          : null
                      const canonical = resolveCanonicalJobStage(job)
                      const isCompletedStage = canonical === 'Done'
                      const isVoided = canonical === 'Cancelled'
                      const archived = isCompletedStage && isJobArchived(job, nowMs, claimedMap)

                      return (
                        <tr key={job.id} className={cn('hover:bg-slate-50/80 transition-colors', isVoided && 'bg-rose-50/30', archived && 'bg-emerald-50/20')}>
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
                              {resolvedCustomer.name}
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
                              <span className={cn('inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-bold', getStageBadgeColor(canonical))}>
                                Voided
                              </span>
                            ) : (
                              <div className="flex flex-col items-start gap-1">
                                <select
                                  value={canonical}
                                  onChange={(e) => handleUpdateStage(job.id, e.target.value as JobStageStatus)}
                                  className={cn('rounded-lg border px-2 py-1 text-xs font-bold focus:outline-none', getStageBadgeColor(canonical))}
                                >
                                  {KANBAN_STAGES.map((st) => (
                                    <option key={st.id} value={st.id}>
                                      {st.stepNum}. {st.title}
                                    </option>
                                  ))}
                                </select>
                                {archived && (
                                  <span className="text-[10px] font-bold text-emerald-700">Archived</span>
                                )}
                              </div>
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
                              {(canonical === 'Out_For_Delivery' || isJobDeliveryOrder(job)) && !isVoided && (
                                <button
                                  type="button"
                                  onClick={() => setTransitTarget({ kind: 'job', job })}
                                  title="Live Transit Tracker"
                                  className="rounded-lg border border-pink-200 bg-pink-50 p-1.5 text-[#D70F64] hover:bg-pink-100 transition"
                                >
                                  <Navigation className="h-3.5 w-3.5" />
                                </button>
                              )}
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
        linkedOrderIds={linkedSalesOrderIds}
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
        onOpenTransitTracker={(job) => setTransitTarget({ kind: 'job', job })}
      />

      {/* Foodpanda-Style Live Delivery & Rider Transit Modal */}
      <DeliveryTransitModal
        isOpen={Boolean(transitTarget)}
        data={
          transitTarget?.kind === 'job'
            ? jobToDeliveryTransitData(transitTarget.job)
            : transitTarget?.kind === 'order'
              ? orderToDeliveryTransitData(transitTarget.order)
              : null
        }
        isUpdating={isUpdatingTransit}
        onClose={() => setTransitTarget(null)}
        onStartTransit={async (update) => {
          if (!transitTarget) return
          if (transitTarget.kind === 'job') {
            await handleUpdateStage(transitTarget.job.id, 'Out_For_Delivery', update)
            setTransitTarget(null)
          } else {
            await handleStartDirectOrderTransit(transitTarget.order, update)
          }
        }}
        onMarkDelivered={async () => {
          if (!transitTarget) return
          if (transitTarget.kind === 'job') {
            await handleUpdateStage(transitTarget.job.id, 'Done')
            setTransitTarget(null)
          } else {
            await handleMarkDirectOrderDelivered(transitTarget.order)
          }
        }}
      />

      {/* Manager/Admin PIN Authorization Modal for Permanent Ticket Deletion */}
      <ManagerPinModal
        isOpen={pinModalOpen}
        title={`Delete Print Ticket: ${pendingDeleteJob?.job_number || ''}`}
        description="Permanently delete this job ticket from the Shop Floor queue. Linked sales orders will automatically return to pending pickup staging."
        itemDetails={[
          { label: 'Ticket #', value: pendingDeleteJob?.job_number || '—' },
          { label: 'Customer', value: pendingDeleteJob ? resolveJobCustomer(pendingDeleteJob).name : 'Walk-in Customer' },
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
