import type { CashAccount, CashReconciliation, CashTransaction } from '@/types/cash'
import type { Expense } from '@/types/financials'
import type { SalesOrder } from '@/types/sales'
import type { PurchaseOrder } from '@/types/purchasing'
import type { Customer } from '@/types/customer'
import type { ProductItem } from '@/types/inventory'
import type { JobOrder } from '@/types/production'
import {
  dateKeyFromIso,
  formatMonthLabel,
  getBucket,
  hourFromIso,
  monthKeyFromIso,
  normalizeBranch,
} from '@/lib/cashflow/analytics'
import { classifyPosProductBucket } from '@/lib/cashflow/csv-importer'

export type ReportGranularity = 'daily' | 'weekly' | 'monthly' | 'yearly'

export type ComparePreset =
  | 'previous_period'
  | 'same_last_month'
  | 'same_last_year'
  | 'branch_vs_branch'
  | 'custom'

export interface BusinessReportConfig {
  granularity: ReportGranularity
  branchId: string // 'dagupan_main' | 'manila_branch' | 'all'
  anchorDate: string // YYYY-MM-DD (used for daily & weekly)
  anchorMonth: string // YYYY-MM (used for monthly)
  anchorYear: string // YYYY (used for yearly)
  compareEnabled: boolean
  comparePreset: ComparePreset
  compareCustomDate?: string // YYYY-MM-DD
  compareCustomMonth?: string // YYYY-MM
  compareCustomYear?: string // YYYY
}

export interface TimeSlotPoint {
  slotKey: string
  slotLabel: string
  subLabel?: string
  moneyIn: number
  storeCosts: number
  netProfit: number
  bankDeposits: number
  ownerDraws: number
  ordersCount: number
}

export interface RankedItemRow {
  itemName: string
  qty: number
  revenue: number
  orderCount: number
  sharePct: number
}

export interface RankedCustomerRow {
  id: string
  name: string
  phone: string
  branchLabel: string
  orderCount: number
  totalPaid: number
  balanceDue: number
}

export interface SupplierPayoutRow {
  payee: string
  amountPaid: number
  payoutCount: number
  lastDate: string
  poCount: number
  poOpenBalance: number
}

export interface ActivityDetailRow {
  id: string
  date: string
  timeLabel: string
  kind: 'Cash In' | 'Paid Out' | 'Bank Transfer' | 'Owner Draw' | 'Order'
  refNo: string
  title: string
  categoryOrCustomer: string
  paymentMethod: string
  branchLabel: string
  amount: number
  signedAmount: number
}

export interface WaterfallStep {
  name: string
  amount: number
  displayValue: number
  offset: number
  barSize: number
  stepColor: string
  isSummary?: boolean
}

export interface HeatmapHourCell {
  hourLabel: string
  hourNum: number
  amount: number
  count: number
}

export interface HeatmapWeekdayRow {
  day: string
  hours: HeatmapHourCell[]
  totalAmount: number
  totalCount: number
}

export interface ZReadRow {
  date: string
  opening: number
  posIn: number
  otherIn: number
  operatingOut: number
  bankNet: number
  ownerDraw: number
  closing: number
  variance: number
}

export interface PeriodSnapshot {
  label: string
  shortLabel: string
  branchId: string
  branchLabel: string
  startDate: string
  endDate: string
  moneyIn: number
  posSales: number
  arCollections: number
  otherOperatingIn: number
  storeCosts: number
  sewerAndVendorCosts: number
  staffAdvances: number
  shippingAndErrands: number
  utilitiesRentSupplies: number
  netProfit: number
  profitMarginPct: number
  bankDeposits: number
  bankWithdrawals: number
  netBankTransfer: number
  ownerDraws: number
  netDrawerChange: number
  openingCash: number
  closingCash: number
  activeDaysCount: number
  dailyAvgMoneyIn: number
  dailyAvgStoreCosts: number
  dailyAvgNetProfit: number
  ordersCount: number
  quotesCount: number
  quoteConversionPct: number
  avgOrderValue: number
  unpaidArCreatedInPeriod: number
  newCustomersCount: number
  shiftCount: number
  shiftVarianceTotal: number
  poTotalOrdered: number
  poPaidTotal: number
  poOpenPayable: number
  timeSlots: TimeSlotPoint[]
  weeklyRollup?: TimeSlotPoint[]
  waterfallSteps: WaterfallStep[]
  expenseByCategory: Array<{ name: string; amount: number; count: number; pct: number; fill: string }>
  paymentChannels: Array<{ channel: string; amount: number; count: number; pct: number; fill: string }>
  fulfillmentMix: Array<{ type: string; label: string; amount: number; count: number; fill: string }>
  vehicleMix: Array<{ vehicle: string; amount: number; count: number }>
  salesMix: Array<{ category: string; amount: number; count: number; pct: number; fill: string }>
  heatmapMatrix: HeatmapWeekdayRow[]
  topItems: RankedItemRow[]
  topCustomers: RankedCustomerRow[]
  supplierPayouts: SupplierPayoutRow[]
  activityRows: ActivityDetailRow[]
  dailyZReadRows: ZReadRow[]
  shiftVarianceRows: Array<{
    date: string
    label: string
    expected: number
    actual: number
    variance: number
    status: string
  }>
}

export interface ComparisonOverlayPoint {
  slotLabel: string
  subLabel?: string
  compareSubLabel?: string
  primaryMoneyIn: number
  compareMoneyIn: number
  primaryCosts: number
  compareCosts: number
  primaryProfit: number
  compareProfit: number
  primaryOrders: number
  compareOrders: number
  primaryCumIn: number
  compareCumIn: number
  primaryCumProfit: number
  compareCumProfit: number
}

export interface ScorecardRow {
  key: string
  group: 'Revenue & Cash In' | 'Store Costs' | 'Profit & Drawer' | 'Orders & Shop Activity'
  label: string
  primaryVal: number
  compareVal: number
  diff: number
  pctChange: number | null
  format: 'currency' | 'percent' | 'number'
  favorableWhenUp: boolean | null
}

export interface HealthRadarPillar {
  pillar: string
  fullMark: number
  primaryScore: number
  compareScore: number
  rawDetail: string
}

export interface BusinessHealthDiagnosis {
  overallScore: number
  compareOverallScore: number | null
  grade: 'A+' | 'A' | 'B+' | 'B' | 'C' | 'D'
  statusTone: 'excellent' | 'healthy' | 'caution' | 'critical'
  verdictBadge: string
  headline: string
  summaryParagraph: string
  per100: {
    costPesos: number
    profitPesos: number
    deficitPesos: number
  }
  pillars: HealthRadarPillar[]
  strengths: Array<{ title: string; detail: string }>
  warnings: Array<{
    severity: 'high' | 'medium'
    title: string
    detail: string
    actionHref?: string
    actionLabel?: string
  }>
  nextMoves: Array<{
    title: string
    impact: string
    href: string
    ctaLabel: string
  }>
  compareAnalysis?: {
    verdictTitle: string
    isPositiveLead: boolean
    dailyPaceSummary: string
    bullets: Array<{
      label: string
      tone: 'up' | 'down' | 'neutral'
      text: string
    }>
  }
}

export interface CashPositionSummary {
  totalLiquidCash: number
  dagupanCash: number
  manilaCash: number
  dagupanDrawerCash: number
  daysRunway: number | null
  avgDailyStoreCost: number
  openArTotal: number
  openArCount: number
  arAgingBuckets: Array<{ bucket: string; amount: number; count: number; fill: string }>
  openArOrders: SalesOrder[]
}

export interface InventoryHealthSummary {
  totalSkus: number
  totalUnits: number
  inventoryCostValue: number
  inventoryRetailValue: number
  potentialGrossProfit: number
  lowStockCount: number
  outOfStockCount: number
  lowStockItems: ProductItem[]
}

export interface ProductionHealthSummary {
  totalJobs: number
  activeJobs: number
  readyJobs: number
  completedJobs: number
  overdueJobs: number
  totalJobCost: number
}

export interface ReportInsight {
  tone: 'positive' | 'warning' | 'info'
  title: string
  detail: string
}

export interface BusinessReportResult {
  granularity: ReportGranularity
  primary: PeriodSnapshot
  compare: PeriodSnapshot | null
  overlaySeries: ComparisonOverlayPoint[]
  categoryComparison: Array<{
    category: string
    primaryAmount: number
    compareAmount: number
    diff: number
    pctShare: number
    catColor: string
  }>
  paymentComparison: Array<{
    channel: string
    primaryAmount: number
    compareAmount: number
    primaryPct: number
    comparePct: number
    pctDiff: number
    diff: number
    fill: string
  }>
  salesMixComparison: Array<{
    category: string
    primaryAmount: number
    compareAmount: number
    primaryPct: number
    comparePct: number
    pctDiff: number
    diff: number
    fill: string
  }>
  weeklyComparison: Array<{
    slotKey: string
    slotLabel: string
    primaryMoneyIn: number
    compareMoneyIn: number
    primaryCosts: number
    compareCosts: number
    primaryProfit: number
    compareProfit: number
    primaryOrders: number
    compareOrders: number
  }>
  scorecardRows: ScorecardRow[]
  insights: ReportInsight[]
  aiDiagnosis: BusinessHealthDiagnosis
  cashPosition: CashPositionSummary
  inventorySummary: InventoryHealthSummary
  productionSummary: ProductionHealthSummary
  availableYears: string[]
  availableMonths: Array<{ value: string; label: string }>
  latestActiveDate: string | null
  latestActiveMonth: string | null
}

export type CustomerDateSample = Pick<Customer, 'id' | 'branch_id' | 'created_at'>

const CHART_COLORS = [
  '#4F46E5', '#0D9488', '#D97706', '#E11D48', '#2563EB',
  '#7C3AED', '#059669', '#EA580C', '#0284C7', '#9333EA',
]

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const WEEKDAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const JS_DAY_TO_MON_IDX = [6, 0, 1, 2, 3, 4, 5]

const BRANCH_LABELS: Record<string, string> = {
  dagupan_main: 'Dagupan Main',
  manila_branch: 'Manila Hub',
  all: 'All Branches',
}

// ── Calendar Math Helpers ─────────────────────────────────────────────────────

function parseYmd(ymd: string): Date {
  const [y, m, d] = ymd.split('-').map(Number)
  return new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1))
}

function formatYmd(dt: Date): string {
  const y = dt.getUTCFullYear()
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0')
  const d = String(dt.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function addDaysYmd(ymd: string, days: number): string {
  const dt = parseYmd(ymd)
  dt.setUTCDate(dt.getUTCDate() + days)
  return formatYmd(dt)
}

export function getWeekBounds(ymd: string): { start: string; end: string; label: string } {
  const dt = parseYmd(ymd)
  const day = dt.getUTCDay()
  const diffToMon = day === 0 ? -6 : 1 - day
  const startDt = new Date(dt.getTime())
  startDt.setUTCDate(dt.getUTCDate() + diffToMon)
  const endDt = new Date(startDt.getTime())
  endDt.setUTCDate(startDt.getUTCDate() + 6)
  const fmt = (d: Date) =>
    d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
  return {
    start: formatYmd(startDt),
    end: formatYmd(endDt),
    label: `${fmt(startDt)} – ${fmt(endDt)}, ${endDt.getUTCFullYear()}`,
  }
}

export function getMonthBounds(ym: string): { start: string; end: string; daysInMonth: number; label: string } {
  const [y, m] = ym.split('-').map(Number)
  const year = y || 2026
  const month = m || 1
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return {
    start: `${year}-${String(month).padStart(2, '0')}-01`,
    end: `${year}-${String(month).padStart(2, '0')}-${String(daysInMonth).padStart(2, '0')}`,
    daysInMonth,
    label: formatMonthLabel(ym),
  }
}

function shiftMonthYm(ym: string, deltaMonths: number): string {
  const [y, m] = ym.split('-').map(Number)
  const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1 + deltaMonths, 1))
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`
}

function shiftYearInYmd(ymd: string, deltaYears: number): string {
  const [y, m, d] = ymd.split('-').map(Number)
  const dt = new Date(Date.UTC((y || 2026) + deltaYears, (m || 1) - 1, d || 1))
  return formatYmd(dt)
}

function formatDayNice(ymd: string): string {
  const dt = parseYmd(ymd)
  return dt.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

function formatTimeManila(iso?: string | null): string {
  if (!iso) return '—'
  const dt = new Date(iso)
  if (isNaN(dt.getTime())) return '—'
  return dt.toLocaleTimeString('en-PH', {
    timeZone: 'Asia/Manila',
    hour: 'numeric',
    minute: '2-digit',
  })
}

// ── Window Resolution ─────────────────────────────────────────────────────────

interface WindowSpec {
  startDate: string
  endDate: string
  label: string
  shortLabel: string
  branchId: string
  anchorMonth?: string
  anchorYear?: string
}

function resolvePrimaryWindow(config: BusinessReportConfig): WindowSpec {
  const branchId =
    config.compareEnabled && config.comparePreset === 'branch_vs_branch'
      ? 'dagupan_main'
      : config.branchId

  if (config.granularity === 'daily') {
    return {
      startDate: config.anchorDate,
      endDate: config.anchorDate,
      label: formatDayNice(config.anchorDate),
      shortLabel: config.anchorDate,
      branchId,
    }
  }
  if (config.granularity === 'weekly') {
    const wk = getWeekBounds(config.anchorDate)
    return {
      startDate: wk.start,
      endDate: wk.end,
      label: wk.label,
      shortLabel: `Wk ${wk.start.slice(5)}`,
      branchId,
    }
  }
  if (config.granularity === 'monthly') {
    const mb = getMonthBounds(config.anchorMonth)
    return {
      startDate: mb.start,
      endDate: mb.end,
      label: mb.label,
      shortLabel: mb.label,
      branchId,
      anchorMonth: config.anchorMonth,
    }
  }
  const yr = config.anchorYear || '2026'
  return {
    startDate: `${yr}-01-01`,
    endDate: `${yr}-12-31`,
    label: `Full Year ${yr}`,
    shortLabel: yr,
    branchId,
    anchorYear: yr,
  }
}

function resolveCompareWindow(config: BusinessReportConfig, primary: WindowSpec): WindowSpec | null {
  if (!config.compareEnabled) return null

  if (config.comparePreset === 'branch_vs_branch') {
    return { ...primary, branchId: 'manila_branch' }
  }

  const branchId = config.branchId

  if (config.granularity === 'daily') {
    let targetDate = addDaysYmd(primary.startDate, -1)
    if (config.comparePreset === 'same_last_month') targetDate = addDaysYmd(primary.startDate, -28)
    else if (config.comparePreset === 'same_last_year') targetDate = shiftYearInYmd(primary.startDate, -1)
    else if (config.comparePreset === 'custom' && config.compareCustomDate) targetDate = config.compareCustomDate
    return {
      startDate: targetDate,
      endDate: targetDate,
      label: formatDayNice(targetDate),
      shortLabel: targetDate,
      branchId,
    }
  }

  if (config.granularity === 'weekly') {
    let anchor = addDaysYmd(primary.startDate, -7)
    if (config.comparePreset === 'same_last_month') anchor = addDaysYmd(primary.startDate, -28)
    else if (config.comparePreset === 'same_last_year') anchor = shiftYearInYmd(primary.startDate, -1)
    else if (config.comparePreset === 'custom' && config.compareCustomDate) anchor = config.compareCustomDate
    const wk = getWeekBounds(anchor)
    return {
      startDate: wk.start,
      endDate: wk.end,
      label: wk.label,
      shortLabel: `Wk ${wk.start.slice(5)}`,
      branchId,
    }
  }

  if (config.granularity === 'monthly') {
    let ym = shiftMonthYm(config.anchorMonth, -1)
    if (config.comparePreset === 'same_last_year') ym = shiftMonthYm(config.anchorMonth, -12)
    else if (config.comparePreset === 'custom' && config.compareCustomMonth) ym = config.compareCustomMonth
    const mb = getMonthBounds(ym)
    return {
      startDate: mb.start,
      endDate: mb.end,
      label: mb.label,
      shortLabel: mb.label,
      branchId,
      anchorMonth: ym,
    }
  }

  const pYear = Number(config.anchorYear) || 2026
  const cmpYear =
    config.comparePreset === 'custom' && config.compareCustomYear
      ? config.compareCustomYear
      : String(pYear - 1)
  return {
    startDate: `${cmpYear}-01-01`,
    endDate: `${cmpYear}-12-31`,
    label: `Full Year ${cmpYear}`,
    shortLabel: cmpYear,
    branchId,
    anchorYear: cmpYear,
  }
}

// ── Snapshot Computation for One Window ───────────────────────────────────────

function computeWindowSnapshot(params: {
  granularity: ReportGranularity
  spec: WindowSpec
  transactions: CashTransaction[]
  reconciliations: CashReconciliation[]
  salesOrders: SalesOrder[]
  expenses: Expense[]
  purchaseOrders: PurchaseOrder[]
  customers: CustomerDateSample[]
}): PeriodSnapshot {
  const { granularity, spec, transactions, reconciliations, salesOrders, expenses, purchaseOrders, customers } = params

  const matchesBranch = (b?: string | null) =>
    spec.branchId === 'all' || normalizeBranch(b) === spec.branchId

  const inWindow = (iso?: string | null) => {
    const dk = dateKeyFromIso(iso)
    return Boolean(dk && dk >= spec.startDate && dk <= spec.endDate)
  }

  const periodTxs = transactions.filter(
    (t) => t.status === 'completed' && matchesBranch(t.branch_id) && inWindow(t.created_at)
  )
  const periodOrdersAll = salesOrders.filter(
    (o) => matchesBranch(o.branch) && o.order_status !== 'Cancelled' && inWindow(o.created_at)
  )
  const periodOrders = periodOrdersAll.filter((o) => o.order_type !== 'quotation')
  const periodQuotes = periodOrdersAll.filter((o) => o.order_type === 'quotation')
  const periodRecs = reconciliations.filter(
    (r) => matchesBranch(r.branch_id) && inWindow(r.shift_opened_at)
  )
  const periodPOs = purchaseOrders.filter(
    (p) => matchesBranch(p.branch_id) && p.status !== 'Cancelled' && inWindow(p.received_at || p.created_at)
  )

  const slotMap = new Map<string, TimeSlotPoint>()
  const orderedKeys: string[] = []

  if (granularity === 'daily') {
    for (let h = 7; h <= 21; h++) {
      const key = String(h).padStart(2, '0')
      const lbl = `${h > 12 ? h - 12 : h}${h >= 12 ? 'PM' : 'AM'}`
      orderedKeys.push(key)
      slotMap.set(key, { slotKey: key, slotLabel: lbl, moneyIn: 0, storeCosts: 0, netProfit: 0, bankDeposits: 0, ownerDraws: 0, ordersCount: 0 })
    }
  } else if (granularity === 'weekly') {
    for (let i = 0; i < 7; i++) {
      const dk = addDaysYmd(spec.startDate, i)
      const key = WEEKDAY_SHORT[i]
      orderedKeys.push(key)
      slotMap.set(key, { slotKey: dk, slotLabel: key, subLabel: dk.slice(5), moneyIn: 0, storeCosts: 0, netProfit: 0, bankDeposits: 0, ownerDraws: 0, ordersCount: 0 })
    }
  } else if (granularity === 'monthly') {
    const days = getMonthBounds(spec.anchorMonth || spec.startDate.slice(0, 7)).daysInMonth
    for (let d = 1; d <= days; d++) {
      const key = String(d).padStart(2, '0')
      orderedKeys.push(key)
      slotMap.set(key, { slotKey: `${spec.startDate.slice(0, 7)}-${key}`, slotLabel: `Day ${d}`, subLabel: `${Number(spec.startDate.slice(5, 7))}/${d}`, moneyIn: 0, storeCosts: 0, netProfit: 0, bankDeposits: 0, ownerDraws: 0, ordersCount: 0 })
    }
  } else {
    const yr = spec.anchorYear || spec.startDate.slice(0, 4)
    for (let m = 1; m <= 12; m++) {
      const key = String(m).padStart(2, '0')
      orderedKeys.push(key)
      slotMap.set(key, { slotKey: `${yr}-${key}`, slotLabel: MONTH_SHORT[m - 1], subLabel: yr, moneyIn: 0, storeCosts: 0, netProfit: 0, bankDeposits: 0, ownerDraws: 0, ordersCount: 0 })
    }
  }

  const slotKeyForIso = (iso?: string | null): string => {
    if (granularity === 'daily') {
      const h = Math.min(21, Math.max(7, hourFromIso(iso)))
      return String(h).padStart(2, '0')
    }
    const dk = dateKeyFromIso(iso)
    if (granularity === 'weekly') {
      const day = parseYmd(dk).getUTCDay()
      return WEEKDAY_SHORT[JS_DAY_TO_MON_IDX[day]]
    }
    if (granularity === 'monthly') return dk.slice(8, 10)
    return dk.slice(5, 7)
  }

  let posSales = 0
  let arCollections = 0
  let otherOperatingIn = 0
  let storeCosts = 0
  let sewerAndVendorCosts = 0
  let staffAdvances = 0
  let shippingAndErrands = 0
  let utilitiesRentSupplies = 0
  let bankDeposits = 0
  let bankWithdrawals = 0
  let ownerDraws = 0
  let transfersNetTotal = 0

  const expenseCatMap = new Map<string, { amount: number; count: number }>()
  const paymentMap: Record<string, { channel: string; amount: number; count: number; fill: string }> = {
    cash: { channel: 'Cash', amount: 0, count: 0, fill: '#10B981' },
    ewallet: { channel: 'GCash / E-Wallet', amount: 0, count: 0, fill: '#2563EB' },
    bank_transfer: { channel: 'Bank Transfer', amount: 0, count: 0, fill: '#4F46E5' },
    check: { channel: 'Check', amount: 0, count: 0, fill: '#F59E0B' },
  }
  const subMap = new Map<string, { amountPaid: number; payoutCount: number; lastDate: string; poCount: number; poOpenBalance: number }>()
  const txRefs = new Set<string>()
  const txOrderIds = new Set<string>()
  const activityRows: ActivityDetailRow[] = []

  // Daily breakdown map for Z-Read ledger
  const zDayMap = new Map<string, { in: number; otherIn: number; out: number; bankNet: number; draw: number; transfersNet: number }>()

  // Heatmap matrix: Mon..Sun x 8AM..8PM (13 hour columns)
  const HEAT_HOURS = [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20]
  const heatmapGrid: HeatmapWeekdayRow[] = WEEKDAY_SHORT.map((day) => ({
    day,
    hours: HEAT_HOURS.map((hr) => ({
      hourLabel: `${hr > 12 ? hr - 12 : hr}${hr >= 12 ? 'P' : 'A'}`,
      hourNum: hr,
      amount: 0,
      count: 0,
    })),
    totalAmount: 0,
    totalCount: 0,
  }))

  const touchHeatmap = (iso: string | null | undefined, amt: number) => {
    if (!iso || amt <= 0) return
    const dk = dateKeyFromIso(iso)
    if (!dk) return
    const wIdx = JS_DAY_TO_MON_IDX[parseYmd(dk).getUTCDay()]
    const hr = Math.min(20, Math.max(8, hourFromIso(iso)))
    const hIdx = hr - 8
    const cell = heatmapGrid[wIdx]?.hours[hIdx]
    if (cell) {
      cell.amount += amt
      cell.count += 1
      heatmapGrid[wIdx].totalAmount += amt
      heatmapGrid[wIdx].totalCount += 1
    }
  }

  for (const tx of periodTxs) {
    if (tx.reference_no) txRefs.add(tx.reference_no)
    if (tx.sales_order_id) txOrderIds.add(tx.sales_order_id)
    const amt = Number(tx.amount) || 0
    const bucket = getBucket(tx)
    const catName = tx.cash_categories?.category_name || 'Other'
    const sk = slotKeyForIso(tx.created_at)
    const slot = slotMap.get(sk)
    const dk = dateKeyFromIso(tx.created_at)
    const zRow = zDayMap.get(dk) || { in: 0, otherIn: 0, out: 0, bankNet: 0, draw: 0, transfersNet: 0 }

    let rowKind: ActivityDetailRow['kind'] = 'Cash In'
    let signedAmount = amt

    if (bucket === 'operating_inflow') {
      if (tx.source_module === 'pos' || catName === 'POS Retail Sales') posSales += amt
      else if (tx.source_module === 'sales' || catName.includes('Receivable')) arCollections += amt
      else otherOperatingIn += amt

      zRow.in += amt
      if (slot) slot.moneyIn += amt
      const ch = paymentMap[tx.payment_method] || paymentMap.cash
      ch.amount += amt
      ch.count += 1
      touchHeatmap(tx.created_at, amt)
      rowKind = 'Cash In'
      signedAmount = amt
    } else if (bucket === 'operating_outflow') {
      storeCosts += amt
      zRow.out += amt
      if (slot) slot.storeCosts += amt

      const lowCat = catName.toLowerCase()
      if (lowCat.includes('subcontractor') || lowCat.includes('sewer') || lowCat.includes('vendor') || lowCat.includes('supplier') || lowCat.includes('cod')) {
        sewerAndVendorCosts += amt
      } else if (lowCat.includes('payroll') || lowCat.includes('cash advance') || lowCat.includes('incentive')) {
        staffAdvances += amt
      } else if (lowCat.includes('courier') || lowCat.includes('shipping') || lowCat.includes('transport')) {
        shippingAndErrands += amt
      } else {
        utilitiesRentSupplies += amt
      }

      const curr = expenseCatMap.get(catName) || { amount: 0, count: 0 }
      curr.amount += amt
      curr.count += 1
      expenseCatMap.set(catName, curr)

      if (lowCat.includes('subcontractor') || lowCat.includes('sewer') || lowCat.includes('supplier') || lowCat.includes('vendor')) {
        const payee = tx.staff_name || tx.payee_or_payer || 'Supplier / Sewer'
        const prev = subMap.get(payee) || { amountPaid: 0, payoutCount: 0, lastDate: dk, poCount: 0, poOpenBalance: 0 }
        prev.amountPaid += amt
        prev.payoutCount += 1
        if (dk > prev.lastDate) prev.lastDate = dk
        subMap.set(payee, prev)
      }
      rowKind = 'Paid Out'
      signedAmount = -amt
    } else if (bucket === 'owner_draw') {
      ownerDraws += amt
      zRow.draw += amt
      if (slot) slot.ownerDraws += amt
      rowKind = 'Owner Draw'
      signedAmount = -amt
    } else {
      rowKind = 'Bank Transfer'
      const signedTr = tx.flow_type === 'inflow' ? amt : -amt
      transfersNetTotal += signedTr
      zRow.transfersNet += signedTr
      if (catName.includes('Deposit') || (tx.flow_type === 'outflow' && catName.includes('Transfer Out'))) {
        bankDeposits += amt
        zRow.bankNet += amt
        if (slot) slot.bankDeposits += amt
        signedAmount = -amt
      } else if (catName.includes('Withdrawal') || catName.includes('Injection') || (tx.flow_type === 'inflow' && catName.includes('Float'))) {
        bankWithdrawals += amt
        zRow.otherIn += amt
        zRow.bankNet -= amt
        signedAmount = amt
      } else {
        signedAmount = signedTr
      }
    }

    zDayMap.set(dk, zRow)
    activityRows.push({
      id: `tx-${tx.id}`,
      date: dk,
      timeLabel: formatTimeManila(tx.created_at),
      kind: rowKind,
      refNo: tx.transaction_no || tx.reference_no || '—',
      title: tx.notes || catName,
      categoryOrCustomer: `${catName}${tx.payee_or_payer ? ` · ${tx.payee_or_payer}` : ''}`,
      paymentMethod: tx.payment_method.replace('_', ' ').toUpperCase(),
      branchLabel: normalizeBranch(tx.branch_id) === 'manila_branch' ? 'Manila' : 'Dagupan',
      amount: amt,
      signedAmount,
    })
  }

  for (const exp of expenses) {
    if (!matchesBranch(exp.branch) || !inWindow(exp.date || exp.created_at)) continue
    if (exp.reference_no && txRefs.has(exp.reference_no)) continue
    const amt = Number(exp.amount) || 0
    if (amt <= 0) continue
    storeCosts += amt
    utilitiesRentSupplies += amt
    const dk = dateKeyFromIso(exp.date || exp.created_at)
    const sk = slotKeyForIso(exp.date || exp.created_at)
    const slot = slotMap.get(sk)
    if (slot) slot.storeCosts += amt
    const zRow = zDayMap.get(dk) || { in: 0, otherIn: 0, out: 0, bankNet: 0, draw: 0, transfersNet: 0 }
    zRow.out += amt
    zDayMap.set(dk, zRow)

    const cat = exp.category || 'Utilities & OpEx'
    const curr = expenseCatMap.get(cat) || { amount: 0, count: 0 }
    curr.amount += amt
    curr.count += 1
    expenseCatMap.set(cat, curr)

    activityRows.push({
      id: `exp-${exp.id}`,
      date: dk,
      timeLabel: 'Expense',
      kind: 'Paid Out',
      refNo: exp.reference_no || 'EXP',
      title: exp.description || cat,
      categoryOrCustomer: cat,
      paymentMethod: (exp.payment_method || 'Cash').toUpperCase(),
      branchLabel: normalizeBranch(exp.branch) === 'manila_branch' ? 'Manila' : 'Dagupan',
      amount: amt,
      signedAmount: -amt,
    })
  }

  let extraOrderRev = 0
  let unpaidArCreatedInPeriod = 0
  const fulfillmentMap: Record<string, { type: string; label: string; amount: number; count: number; fill: string }> = {
    walk_in: { type: 'walk_in', label: 'Walk-In Counter', amount: 0, count: 0, fill: '#4F46E5' },
    pickup: { type: 'pickup', label: 'Store Pickup', amount: 0, count: 0, fill: '#0D9488' },
    delivery: { type: 'delivery', label: 'Delivery / Shipping', amount: 0, count: 0, fill: '#F59E0B' },
  }
  const vehicleMap = new Map<string, { amount: number; count: number }>()
  const mixBuckets: Record<string, { label: string; amount: number; count: number; fill: string }> = {
    polydex_fabrics: { label: 'Polydex & Fabrics', amount: 0, count: 0, fill: '#4F46E5' },
    apparel: { label: 'Apparel & Jerseys', amount: 0, count: 0, fill: '#10B981' },
    kyo_vinyl_tarps: { label: 'KYO / PPF / Vinyl', amount: 0, count: 0, fill: '#F59E0B' },
    sublimation_supplies: { label: 'Sublimation Supplies', amount: 0, count: 0, fill: '#06B6D4' },
    downpayment_balance: { label: 'Downpayments / DP', amount: 0, count: 0, fill: '#8B5CF6' },
    other: { label: 'Other Sales', amount: 0, count: 0, fill: '#64748B' },
  }
  const itemMap = new Map<string, { qty: number; revenue: number; orderCount: number }>()
  const custMap = new Map<string, RankedCustomerRow>()

  for (const ord of periodOrders) {
    const sk = slotKeyForIso(ord.created_at)
    const slot = slotMap.get(sk)
    if (slot) slot.ordersCount += 1

    const paid = ord.payment_status === 'Paid'
      ? Number(ord.total_amount) || 0
      : Number(ord.amount_paid) || 0
    const due = ord.balance_due !== undefined && ord.balance_due !== null
      ? Number(ord.balance_due)
      : Math.max(0, (Number(ord.total_amount) || 0) - paid)
    unpaidArCreatedInPeriod += due

    const hasLinkedTx = txOrderIds.has(ord.id) || Boolean(ord.order_number && txRefs.has(ord.order_number))
    if (!hasLinkedTx && paid > 0) {
      extraOrderRev += paid
      if (slot) slot.moneyIn += paid
      const dk = dateKeyFromIso(ord.created_at)
      const zRow = zDayMap.get(dk) || { in: 0, otherIn: 0, out: 0, bankNet: 0, draw: 0, transfersNet: 0 }
      zRow.in += paid
      zDayMap.set(dk, zRow)
      touchHeatmap(ord.created_at, paid)
      activityRows.push({
        id: `ord-${ord.id}`,
        date: dk,
        timeLabel: formatTimeManila(ord.created_at),
        kind: 'Order',
        refNo: ord.order_number,
        title: ord.customer_notes || ord.items?.[0]?.item_name || 'Sales Order',
        categoryOrCustomer: ord.customers?.name || ord.recipient_name || 'Walk-in Customer',
        paymentMethod: (ord.payment_status || 'Paid').toUpperCase(),
        branchLabel: normalizeBranch(ord.branch) === 'manila_branch' ? 'Manila' : 'Dagupan',
        amount: paid,
        signedAmount: paid,
      })
    }

    const ft = ord.fulfillment_type || 'walk_in'
    const fm = fulfillmentMap[ft] || fulfillmentMap.walk_in
    fm.amount += paid || Number(ord.total_amount) || 0
    fm.count += 1

    if (ft === 'delivery' || ord.dispatch_vehicle) {
      const vName = ord.dispatch_vehicle || 'Express Courier'
      const prevV = vehicleMap.get(vName) || { amount: 0, count: 0 }
      prevV.amount += Number(ord.total_amount) || 0
      prevV.count += 1
      vehicleMap.set(vName, prevV)
    }

    const labelText = ord.customer_notes || ord.recipient_name || ord.items?.[0]?.item_name || ''
    const cls = classifyPosProductBucket(labelText)
    const mKey = ord.payment_status === 'Partial' ? 'downpayment_balance' : cls.productBucket
    mixBuckets[mKey].amount += paid || Number(ord.total_amount) || 0
    mixBuckets[mKey].count += 1

    if (ord.items && ord.items.length > 0) {
      for (const li of ord.items) {
        const name = (li.item_name || 'Print Item').trim()
        const prev = itemMap.get(name) || { qty: 0, revenue: 0, orderCount: 0 }
        prev.qty += Number(li.quantity) || 1
        prev.revenue += Number(li.subtotal) || (Number(li.unit_price) || 0) * (Number(li.quantity) || 1)
        prev.orderCount += 1
        itemMap.set(name, prev)
      }
    } else {
      const fallbackName = (ord.customer_notes || 'Counter / Custom Job').slice(0, 50)
      const prev = itemMap.get(fallbackName) || { qty: 0, revenue: 0, orderCount: 0 }
      prev.qty += 1
      prev.revenue += Number(ord.total_amount) || 0
      prev.orderCount += 1
      itemMap.set(fallbackName, prev)
    }

    const cId = ord.customer_id || ord.customers?.name || ord.recipient_name || 'walkin'
    const cName = ord.customers?.name || ord.recipient_name || 'Walk-in Customer'
    const cPhone = ord.customers?.contact_number || ord.recipient_phone || '—'
    const prevC = custMap.get(cId) || {
      id: cId,
      name: cName,
      phone: cPhone,
      branchLabel: normalizeBranch(ord.branch) === 'manila_branch' ? 'Manila' : 'Dagupan',
      orderCount: 0,
      totalPaid: 0,
      balanceDue: 0,
    }
    prevC.orderCount += 1
    prevC.totalPaid += paid
    prevC.balanceDue += due
    custMap.set(cId, prevC)
  }

  let poTotalOrdered = 0
  let poPaidTotal = 0
  let poOpenPayable = 0
  for (const po of periodPOs) {
    const total = Number(po.total_amount) || 0
    const paid = Number(po.amount_paid) || 0
    const open = Math.max(0, total - paid)
    poTotalOrdered += total
    poPaidTotal += paid
    poOpenPayable += open

    const payee = po.supplier_name || 'Supplier'
    const dk = dateKeyFromIso(po.received_at || po.created_at)
    const prev = subMap.get(payee) || { amountPaid: 0, payoutCount: 0, lastDate: dk, poCount: 0, poOpenBalance: 0 }
    prev.poCount += 1
    prev.poOpenBalance += open
    if (dk > prev.lastDate) prev.lastDate = dk
    subMap.set(payee, prev)
  }

  const newCustomersCount = customers.filter(
    (c) => matchesBranch(c.branch_id) && inWindow(c.created_at)
  ).length

  // Reconciliations & Z-Read rows
  const sortedRecs = [...periodRecs].sort((a, b) => a.shift_opened_at.localeCompare(b.shift_opened_at))
  const openingCash = sortedRecs.length > 0 ? Number(sortedRecs[0].opening_balance) || 0 : 0
  const recByDate = new Map(sortedRecs.map((r) => [dateKeyFromIso(r.shift_opened_at), r]))
  const zDates = [...new Set([...zDayMap.keys(), ...recByDate.keys()])].sort()
  let runningZCash = openingCash
  const dailyZReadRows: ZReadRow[] = []

  for (const dk of zDates) {
    const r = zDayMap.get(dk) || { in: 0, otherIn: 0, out: 0, bankNet: 0, draw: 0, transfersNet: 0 }
    const rec = recByDate.get(dk)
    runningZCash += r.in - r.out - r.draw + r.transfersNet
    dailyZReadRows.push({
      date: dk,
      opening: rec ? Number(rec.opening_balance) : 0,
      posIn: Number(r.in.toFixed(2)),
      otherIn: Number(r.otherIn.toFixed(2)),
      operatingOut: Number(r.out.toFixed(2)),
      bankNet: Number(r.bankNet.toFixed(2)),
      ownerDraw: Number(r.draw.toFixed(2)),
      closing: Number((rec ? Number(rec.actual_amount) : runningZCash).toFixed(2)),
      variance: rec ? Number(rec.variance ?? Number(rec.actual_amount) - Number(rec.expected_amount)) : 0,
    })
  }
  const closingCash = dailyZReadRows.length > 0 ? dailyZReadRows[dailyZReadRows.length - 1].closing : openingCash
  const activeDaysCount = dailyZReadRows.filter((z) => z.posIn > 0 || z.operatingOut > 0 || z.ownerDraw > 0).length

  const shiftVarianceRows = sortedRecs.map((r) => {
    const dk = dateKeyFromIso(r.shift_opened_at)
    const [, m, d] = dk.split('-')
    const expected = Number(r.expected_amount) || 0
    const actual = Number(r.actual_amount) || 0
    return {
      date: dk,
      label: `${Number(m)}/${Number(d)}`,
      expected: Number(expected.toFixed(2)),
      actual: Number(actual.toFixed(2)),
      variance: Number((actual - expected).toFixed(2)),
      status: r.status || 'approved',
    }
  })
  const shiftVarianceTotal = shiftVarianceRows.reduce((s, r) => s + r.variance, 0)

  const moneyIn = posSales + arCollections + otherOperatingIn + extraOrderRev
  const netProfit = moneyIn - storeCosts
  const profitMarginPct = moneyIn > 0 ? (netProfit / moneyIn) * 100 : 0
  const netBankTransfer = bankDeposits - bankWithdrawals
  const netDrawerChange = netProfit - netBankTransfer - ownerDraws + transfersNetTotal - (bankWithdrawals - bankDeposits)
  const ordersCount = periodOrders.length || periodTxs.filter((t) => getBucket(t) === 'operating_inflow').length
  const totalQuotesPlusOrders = ordersCount + periodQuotes.length
  const quoteConversionPct = totalQuotesPlusOrders > 0 ? (ordersCount / totalQuotesPlusOrders) * 100 : 0

  // Waterfall Bridge Steps (note: `stepColor` avoids Recharts `entry.fill` hijack on the transparent offset bar)
  const suppliesOps = Math.max(0, storeCosts - sewerAndVendorCosts - staffAdvances - shippingAndErrands)
  const otherSales = arCollections + otherOperatingIn + extraOrderRev
  const waterfallRaw: Array<{ name: string; delta: number; isSummary?: boolean; stepColor: string }> = [
    { name: '+ POS Sales', delta: posSales, stepColor: '#10B981' },
    ...(otherSales >= 1 ? [{ name: '+ Other In', delta: otherSales, stepColor: '#14B8A6' }] : []),
    ...(sewerAndVendorCosts >= 1 ? [{ name: '- Sewers / PO', delta: -sewerAndVendorCosts, stepColor: '#F97316' }] : []),
    ...(staffAdvances >= 1 ? [{ name: '- Payroll / Adv', delta: -staffAdvances, stepColor: '#E11D48' }] : []),
    ...(shippingAndErrands >= 1 ? [{ name: '- Shipping', delta: -shippingAndErrands, stepColor: '#F59E0B' }] : []),
    ...(suppliesOps >= 1 ? [{ name: '- Bills / Supp', delta: -suppliesOps, stepColor: '#EC4899' }] : []),
    { name: '= Store Profit', delta: 0, isSummary: true, stepColor: '#4F46E5' },
    ...(Math.abs(netBankTransfer) >= 100
      ? [{ name: netBankTransfer > 0 ? '- Net to BDO' : '+ From BDO', delta: -netBankTransfer, stepColor: '#2563EB' }]
      : []),
    ...(ownerDraws >= 1 ? [{ name: '- Owner Draw', delta: -ownerDraws, stepColor: '#8B5CF6' }] : []),
    { name: '= Retained Net', delta: 0, isSummary: true, stepColor: '#0F172A' },
  ]
  let wfCursor = 0
  const waterfallSteps: WaterfallStep[] = waterfallRaw.map((step) => {
    if (step.isSummary) {
      return {
        name: step.name,
        amount: Number(wfCursor.toFixed(2)),
        displayValue: Number(wfCursor.toFixed(2)),
        offset: 0,
        barSize: Math.max(0, Number(wfCursor.toFixed(2))),
        stepColor: step.stepColor,
        isSummary: true,
      }
    }
    const prev = wfCursor
    const next = prev + step.delta
    wfCursor = next
    return {
      name: step.name,
      amount: Number(step.delta.toFixed(2)),
      displayValue: Number(next.toFixed(2)),
      offset: Number(Math.max(0, Math.min(prev, next)).toFixed(2)),
      barSize: Number(Math.abs(step.delta).toFixed(2)),
      stepColor: step.stepColor,
      isSummary: false,
    }
  })

  const timeSlots = orderedKeys.map((k) => {
    const s = slotMap.get(k)!
    return {
      ...s,
      moneyIn: Number(s.moneyIn.toFixed(2)),
      storeCosts: Number(s.storeCosts.toFixed(2)),
      netProfit: Number((s.moneyIn - s.storeCosts).toFixed(2)),
      bankDeposits: Number(s.bankDeposits.toFixed(2)),
      ownerDraws: Number(s.ownerDraws.toFixed(2)),
    }
  })

  let weeklyRollup: TimeSlotPoint[] | undefined
  if (granularity === 'monthly') {
    const weeks = Array.from({ length: 5 }, (_, idx) => ({
      slotKey: `W${idx + 1}`,
      slotLabel: idx < 4 ? `Week ${idx + 1} (Days ${idx * 7 + 1}–${(idx + 1) * 7})` : `Week 5 (Days 29–End)`,
      moneyIn: 0,
      storeCosts: 0,
      netProfit: 0,
      bankDeposits: 0,
      ownerDraws: 0,
      ordersCount: 0,
    }))
    timeSlots.forEach((slot, i) => {
      const wIdx = Math.min(4, Math.floor(i / 7))
      weeks[wIdx].moneyIn += slot.moneyIn
      weeks[wIdx].storeCosts += slot.storeCosts
      weeks[wIdx].netProfit += slot.netProfit
      weeks[wIdx].bankDeposits += slot.bankDeposits
      weeks[wIdx].ownerDraws += slot.ownerDraws
      weeks[wIdx].ordersCount += slot.ordersCount
    })
    weeklyRollup = weeks.filter((_, idx) => idx < 4 || timeSlots.length > 28)
  }

  const expenseByCategory = [...expenseCatMap.entries()]
    .sort((a, b) => b[1].amount - a[1].amount)
    .map(([name, info], i) => ({
      name,
      amount: Number(info.amount.toFixed(2)),
      count: info.count,
      pct: storeCosts > 0 ? Number(((info.amount / storeCosts) * 100).toFixed(1)) : 0,
      fill: CHART_COLORS[i % CHART_COLORS.length],
    }))

  const chTotal = Object.values(paymentMap).reduce((s, c) => s + c.amount, 0)
  const paymentChannels = Object.values(paymentMap)
    .filter((c) => c.amount > 0)
    .sort((a, b) => b.amount - a.amount)
    .map((c) => ({
      ...c,
      amount: Number(c.amount.toFixed(2)),
      pct: chTotal > 0 ? Number(((c.amount / chTotal) * 100).toFixed(1)) : 0,
    }))

  const mixTotal = Object.values(mixBuckets).reduce((s, b) => s + b.amount, 0)
  const salesMix = Object.values(mixBuckets)
    .filter((b) => b.amount > 0)
    .sort((a, b) => b.amount - a.amount)
    .map((b) => ({
      category: b.label,
      amount: Number(b.amount.toFixed(2)),
      count: b.count,
      pct: mixTotal > 0 ? Number(((b.amount / mixTotal) * 100).toFixed(1)) : 0,
      fill: b.fill,
    }))

  const totalItemRev = [...itemMap.values()].reduce((s, x) => s + x.revenue, 0)
  const topItems = [...itemMap.entries()]
    .sort((a, b) => b[1].revenue - a[1].revenue)
    .map(([itemName, info]) => ({
      itemName,
      qty: info.qty,
      revenue: Number(info.revenue.toFixed(2)),
      orderCount: info.orderCount,
      sharePct: totalItemRev > 0 ? Number(((info.revenue / totalItemRev) * 100).toFixed(1)) : 0,
    }))

  const topCustomers = [...custMap.values()].sort((a, b) => b.totalPaid - a.totalPaid)

  const supplierPayouts = [...subMap.entries()]
    .sort((a, b) => b[1].amountPaid + b[1].poOpenBalance - (a[1].amountPaid + a[1].poOpenBalance))
    .map(([payee, info]) => ({ payee, ...info }))

  activityRows.sort((a, b) => b.date.localeCompare(a.date))

  return {
    label: spec.label,
    shortLabel: spec.shortLabel,
    branchId: spec.branchId,
    branchLabel: BRANCH_LABELS[spec.branchId] || 'Dagupan Main',
    startDate: spec.startDate,
    endDate: spec.endDate,
    moneyIn: Number(moneyIn.toFixed(2)),
    posSales: Number(posSales.toFixed(2)),
    arCollections: Number(arCollections.toFixed(2)),
    otherOperatingIn: Number((otherOperatingIn + extraOrderRev).toFixed(2)),
    storeCosts: Number(storeCosts.toFixed(2)),
    sewerAndVendorCosts: Number(sewerAndVendorCosts.toFixed(2)),
    staffAdvances: Number(staffAdvances.toFixed(2)),
    shippingAndErrands: Number(shippingAndErrands.toFixed(2)),
    utilitiesRentSupplies: Number(utilitiesRentSupplies.toFixed(2)),
    netProfit: Number(netProfit.toFixed(2)),
    profitMarginPct: Number(profitMarginPct.toFixed(1)),
    bankDeposits: Number(bankDeposits.toFixed(2)),
    bankWithdrawals: Number(bankWithdrawals.toFixed(2)),
    netBankTransfer: Number(netBankTransfer.toFixed(2)),
    ownerDraws: Number(ownerDraws.toFixed(2)),
    netDrawerChange: Number((netProfit - netBankTransfer - ownerDraws).toFixed(2)),
    openingCash: Number(openingCash.toFixed(2)),
    closingCash: Number(closingCash.toFixed(2)),
    activeDaysCount,
    dailyAvgMoneyIn: activeDaysCount > 0 ? Number((moneyIn / activeDaysCount).toFixed(2)) : 0,
    dailyAvgStoreCosts: activeDaysCount > 0 ? Number((storeCosts / activeDaysCount).toFixed(2)) : 0,
    dailyAvgNetProfit: activeDaysCount > 0 ? Number((netProfit / activeDaysCount).toFixed(2)) : 0,
    ordersCount,
    quotesCount: periodQuotes.length,
    quoteConversionPct: Number(quoteConversionPct.toFixed(1)),
    avgOrderValue: ordersCount > 0 ? Number((moneyIn / ordersCount).toFixed(2)) : 0,
    unpaidArCreatedInPeriod: Number(unpaidArCreatedInPeriod.toFixed(2)),
    newCustomersCount,
    shiftCount: periodRecs.length,
    shiftVarianceTotal: Number(shiftVarianceTotal.toFixed(2)),
    poTotalOrdered: Number(poTotalOrdered.toFixed(2)),
    poPaidTotal: Number(poPaidTotal.toFixed(2)),
    poOpenPayable: Number(poOpenPayable.toFixed(2)),
    timeSlots,
    weeklyRollup,
    waterfallSteps,
    expenseByCategory,
    paymentChannels,
    fulfillmentMix: Object.values(fulfillmentMap).filter((f) => f.count > 0),
    vehicleMix: [...vehicleMap.entries()].sort((a, b) => b[1].count - a[1].count).map(([vehicle, v]) => ({ vehicle, ...v })),
    salesMix,
    heatmapMatrix: heatmapGrid,
    topItems,
    topCustomers,
    supplierPayouts,
    activityRows,
    dailyZReadRows,
    shiftVarianceRows,
  }
}

// ── AI Business Teller & Store Health Doctor ──────────────────────────────────

function calcDeltaPct(a: number, b: number): number | null {
  if (Math.abs(b) < 0.01) return null
  return Number((((a - b) / Math.abs(b)) * 100).toFixed(1))
}

function scoreSnapshotPillars(
  snap: PeriodSnapshot,
  compareSnap: PeriodSnapshot | null,
  cashPos: CashPositionSummary,
  inv: InventoryHealthSummary
) {
  // Each pillar is 0..100 for Radar Chart + Weighted Composite Overall Score
  const profitScore =
    snap.moneyIn === 0 && snap.storeCosts === 0
      ? 60
      : snap.profitMarginPct >= 35
      ? 96
      : snap.profitMarginPct >= 25
      ? 86
      : snap.profitMarginPct >= 15
      ? 72
      : snap.profitMarginPct > 0
      ? 55
      : 22

  const growthPct = compareSnap && compareSnap.moneyIn > 0
    ? ((snap.moneyIn - compareSnap.moneyIn) / compareSnap.moneyIn) * 100
    : null
  const growthScore =
    growthPct === null
      ? snap.moneyIn > 0
        ? 75
        : 55
      : growthPct >= 20
      ? 96
      : growthPct >= 5
      ? 85
      : growthPct >= -5
      ? 70
      : growthPct >= -20
      ? 50
      : 30

  const costRatio = snap.moneyIn > 0 ? (snap.storeCosts / snap.moneyIn) * 100 : 100
  const drawOvershoot = snap.ownerDraws > Math.max(0, snap.netProfit) && snap.ownerDraws > 0
  let costScore =
    snap.moneyIn === 0 && snap.storeCosts === 0
      ? 65
      : costRatio <= 55
      ? 94
      : costRatio <= 70
      ? 80
      : costRatio <= 85
      ? 64
      : costRatio <= 100
      ? 45
      : 25
  if (drawOvershoot) costScore = Math.max(20, costScore - 15)

  const cashScore =
    cashPos.daysRunway === null
      ? cashPos.totalLiquidCash > 0
        ? 85
        : 50
      : cashPos.daysRunway >= 30
      ? 95
      : cashPos.daysRunway >= 14
      ? 80
      : cashPos.daysRunway >= 7
      ? 62
      : 35

  const arPctOfSales = snap.moneyIn > 0 ? (cashPos.openArTotal / Math.max(snap.moneyIn, cashPos.openArTotal)) * 100 : 0
  const arScore =
    cashPos.openArTotal === 0
      ? 98
      : arPctOfSales <= 8
      ? 90
      : arPctOfSales <= 20
      ? 74
      : arPctOfSales <= 35
      ? 55
      : 32

  let opsScore = 88
  if (snap.shiftCount > 0 && Math.abs(snap.shiftVarianceTotal) > 500) opsScore -= 18
  if (inv.lowStockCount > 25) opsScore -= 12
  if (inv.outOfStockCount > 15) opsScore -= 10
  opsScore = Math.max(25, Math.min(98, opsScore))

  const overall = Math.round(
    profitScore * 0.25 +
      growthScore * 0.2 +
      costScore * 0.15 +
      cashScore * 0.15 +
      arScore * 0.15 +
      opsScore * 0.1
  )

  return { profitScore, growthScore, costScore, cashScore, arScore, opsScore, overall }
}

function buildAiDiagnosis(params: {
  primary: PeriodSnapshot
  compare: PeriodSnapshot | null
  cashPosition: CashPositionSummary
  inventorySummary: InventoryHealthSummary
  productionSummary: ProductionHealthSummary
  categoryComparison: BusinessReportResult['categoryComparison']
  paymentComparison: BusinessReportResult['paymentComparison']
  salesMixComparison: BusinessReportResult['salesMixComparison']
}): BusinessHealthDiagnosis {
  const {
    primary,
    compare,
    cashPosition,
    inventorySummary,
    productionSummary,
    categoryComparison,
    paymentComparison,
    salesMixComparison,
  } = params
  const fmtP = (n: number) => `₱${Math.round(Math.abs(n)).toLocaleString('en-PH')}`

  const pScores = scoreSnapshotPillars(primary, compare, cashPosition, inventorySummary)
  const cScores = compare ? scoreSnapshotPillars(compare, primary, cashPosition, inventorySummary) : null

  const overallScore = pScores.overall
  const grade: BusinessHealthDiagnosis['grade'] =
    overallScore >= 90
      ? 'A+'
      : overallScore >= 82
      ? 'A'
      : overallScore >= 74
      ? 'B+'
      : overallScore >= 65
      ? 'B'
      : overallScore >= 52
      ? 'C'
      : 'D'

  const statusTone: BusinessHealthDiagnosis['statusTone'] =
    overallScore >= 80
      ? 'excellent'
      : overallScore >= 66
      ? 'healthy'
      : overallScore >= 50
      ? 'caution'
      : 'critical'

  const verdictBadge =
    statusTone === 'excellent'
      ? 'Thriving & Profitable'
      : statusTone === 'healthy'
      ? 'Solid & Steady'
      : statusTone === 'caution'
      ? 'Needs Cost / AR Watch'
      : 'Urgent Attention Needed'

  let headline = `Your ${primary.branchLabel} store is ${verdictBadge.toLowerCase()} in ${primary.label}`
  if (primary.moneyIn === 0 && primary.storeCosts === 0) {
    headline = `No transactions logged yet for ${primary.label} — click Latest Data above to inspect active records`
  } else if (primary.netProfit >= 0 && primary.profitMarginPct >= 25) {
    headline = `Strong Profitable Period: Keeping ₱${Math.round(primary.profitMarginPct)} of every ₱100 earned in ${primary.label}`
  } else if (primary.netProfit < 0) {
    headline = `Cash Alert: Store costs exceeded sales by ${fmtP(primary.netProfit)} in ${primary.label}`
  }

  // Rich Inline Tagged AI Executive Teller Story ({{a:..}}, {{b:..}}, {{up:..}}, {{down:..}}, {{hi:..}}, {{ul:..}})
  const growthDiff = compare ? primary.moneyIn - compare.moneyIn : 0
  const growthPct = compare ? calcDeltaPct(primary.moneyIn, compare.moneyIn) : null
  const paceDiff = compare ? primary.dailyAvgMoneyIn - compare.dailyAvgMoneyIn : 0
  const pacePct = compare ? calcDeltaPct(primary.dailyAvgMoneyIn, compare.dailyAvgMoneyIn) : null
  const marginDiffPts = compare ? Number((primary.profitMarginPct - compare.profitMarginPct).toFixed(1)) : 0
  const profitDiff = compare ? primary.netProfit - compare.netProfit : 0
  const profitPct = compare ? calcDeltaPct(primary.netProfit, compare.netProfit) : null
  const costDiff = compare ? primary.storeCosts - compare.storeCosts : 0
  const costPct = compare ? calcDeltaPct(primary.storeCosts, compare.storeCosts) : null

  let summaryParagraph = ''
  if (primary.moneyIn === 0 && primary.storeCosts === 0) {
    summaryParagraph = `There are {{down:zero sales or store expenses}} recorded inside {{a:${primary.label}}} for ${primary.branchLabel}. Use the {{ul:Latest Data}} button above or switch dates to review active MultiPrint records.`
  } else {
    const compareSentence = compare
      ? growthPct !== null
        ? growthDiff >= 0
          ? ` Compared against {{b:${compare.branchLabel} (${compare.shortLabel})}}, sales jumped {{up:+${growthPct}% (+${fmtP(growthDiff)})}} (${pacePct !== null && paceDiff >= 0 ? `{{up:+${pacePct}% daily pace}}` : `running at {{hi:${fmtP(primary.dailyAvgMoneyIn)}/day}} vs {{b:${fmtP(compare.dailyAvgMoneyIn)}/day}}`}).`
          : ` Against {{b:${compare.branchLabel} (${compare.shortLabel})}}, total revenue is {{down:${growthPct}% (-${fmtP(growthDiff)})}}${paceDiff > 0 ? ` — though {{up:daily pace is actually +${pacePct}% faster (${fmtP(primary.dailyAvgMoneyIn)}/day vs ${fmtP(compare.dailyAvgMoneyIn)}/day)}} across {{a:${primary.activeDaysCount} active days}}` : ''}.`
        : ''
      : ''

    const profitSentence =
      primary.netProfit >= 0
        ? `{{a:${primary.branchLabel} (${primary.shortLabel})}} brought in {{up:${fmtP(primary.moneyIn)}}} across {{hi:${primary.ordersCount} orders}} and spent {{down:${fmtP(primary.storeCosts)}}} on true store costs (sewers, suppliers, shipping, bills & payroll), keeping {{up:+${fmtP(primary.netProfit)} net profit (${primary.profitMarginPct}% margin)}}.`
        : `{{a:${primary.branchLabel} (${primary.shortLabel})}} collected {{hi:${fmtP(primary.moneyIn)}}} across {{hi:${primary.ordersCount} orders}}, while store costs reached {{down:${fmtP(primary.storeCosts)}}} — creating a {{down:-${fmtP(primary.netProfit)} net shortfall}}.`

    const cashSentence =
      cashPosition.daysRunway !== null
        ? ` With {{hi:${fmtP(cashPosition.totalLiquidCash)}}} live liquid cash across drawers, GCash & BDO, you hold roughly {{ul:${cashPosition.daysRunway} days of operating runway}}.`
        : ` Live liquid cash across store drawers, GCash, and BDO sits at {{hi:${fmtP(cashPosition.totalLiquidCash)}}}.`

    summaryParagraph = `${profitSentence}${compareSentence}${cashSentence}`
  }

  // Deep Side-by-Side Comparison Narrative Bullets (Period A vs Period B)
  let compareAnalysis: BusinessHealthDiagnosis['compareAnalysis'] | undefined
  if (compare) {
    const isPartialPaceAhead =
      primary.activeDaysCount > 0 &&
      compare.activeDaysCount > 0 &&
      primary.activeDaysCount < compare.activeDaysCount * 0.6 &&
      paceDiff > 0

    const verdictTitle =
      growthDiff >= 0
        ? `Period [A] leads Period [B] by +${fmtP(growthDiff)} (${growthPct !== null ? `+${growthPct}%` : 'Ahead'})`
        : isPartialPaceAhead
        ? `Period [A] (${primary.activeDaysCount}d) is outpacing [B] daily by +${fmtP(paceDiff)}/day`
        : `Period [A] trails Period [B] by -${fmtP(growthDiff)} (${growthPct !== null ? `${growthPct}%` : 'Behind'})`

    const dailyPaceSummary =
      primary.activeDaysCount > 0 && compare.activeDaysCount > 0
        ? `{{a:${primary.shortLabel}: ${fmtP(primary.dailyAvgMoneyIn)}/day}} (${primary.activeDaysCount}d) vs {{b:${compare.shortLabel}: ${fmtP(compare.dailyAvgMoneyIn)}/day}} (${compare.activeDaysCount}d) — ${
            paceDiff >= 0
              ? `{{up:+${fmtP(paceDiff)}/day faster${pacePct !== null ? ` (+${pacePct}%)` : ''}}}`
              : `{{down:-${fmtP(paceDiff)}/day slower${pacePct !== null ? ` (${pacePct}%)` : ''}}}`
          }`
        : `Comparing {{a:${primary.shortLabel}}} vs {{b:${compare.shortLabel}}}`

    const bullets: Array<{ label: string; tone: 'up' | 'down' | 'neutral'; text: string }> = []

    // 1. Order Volume & Average Ticket Driver
    const ordDiff = primary.ordersCount - compare.ordersCount
    const avgDiff = primary.avgOrderValue - compare.avgOrderValue
    bullets.push({
      label: 'Orders & Ticket',
      tone: ordDiff >= 0 && avgDiff >= 0 ? 'up' : ordDiff < 0 && avgDiff < 0 ? 'down' : 'neutral',
      text: `{{a:${primary.ordersCount} orders}} vs {{b:${compare.ordersCount} orders}} (${ordDiff >= 0 ? `{{up:+${ordDiff} orders}}` : `{{down:${ordDiff} orders}}`}), with average basket at {{a:${fmtP(primary.avgOrderValue)}}} vs {{b:${fmtP(compare.avgOrderValue)}}} (${avgDiff >= 0 ? `{{up:+${fmtP(avgDiff)}/order}}` : `{{down:-${fmtP(avgDiff)}/order}}`}).`,
    })

    // 2. Profit & Margin Shift
    bullets.push({
      label: 'Profit & Margin',
      tone: profitDiff >= 0 ? 'up' : 'down',
      text: `Net profit shifted from {{b:${fmtP(compare.netProfit)} (${compare.profitMarginPct}%)}} to {{a:${fmtP(primary.netProfit)} (${primary.profitMarginPct}%)}} — a ${
        profitDiff >= 0
          ? `{{up:+${fmtP(profitDiff)}${profitPct !== null ? ` (+${profitPct}%)` : ''} gain}}`
          : `{{down:-${fmtP(profitDiff)}${profitPct !== null ? ` (${profitPct}%)` : ''} drop}}`
      } with margin ${marginDiffPts >= 0 ? `{{up:up +${marginDiffPts} pts}}` : `{{down:down ${marginDiffPts} pts}}`}.`,
    })

    // 3. Biggest Expense Driver Shift
    const topCostMover = [...categoryComparison].sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff))[0]
    if (topCostMover) {
      bullets.push({
        label: 'Biggest Cost Shift',
        tone: topCostMover.diff <= 0 ? 'up' : 'down',
        text: `Total store costs ${costDiff >= 0 ? `{{down:rose +${fmtP(costDiff)}${costPct !== null ? ` (+${costPct}%)` : ''}}}` : `{{up:dropped -${fmtP(costDiff)}${costPct !== null ? ` (${costPct}%)` : ''}}}`}. Biggest driver: {{ul:${topCostMover.category}}} moved from {{b:${fmtP(topCostMover.compareAmount)}}} to {{a:${fmtP(topCostMover.primaryAmount)}}} (${topCostMover.diff >= 0 ? `{{down:+${fmtP(topCostMover.diff)} higher}}` : `{{up:-${fmtP(topCostMover.diff)} saved}}`}).`,
      })
    }

    // 4. Payment Channel & Product Category Shift
    const topPayMover = [...paymentComparison].sort((a, b) => Math.abs(b.pctDiff) - Math.abs(a.pctDiff))[0]
    const topProdMover = [...salesMixComparison].sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff))[0]
    if (topPayMover || topProdMover) {
      const payText = topPayMover
        ? `{{ul:${topPayMover.channel}}} share moved from {{b:${topPayMover.comparePct}%}} to {{a:${topPayMover.primaryPct}%}} (${topPayMover.pctDiff >= 0 ? `{{up:+${topPayMover.pctDiff} pts}}` : `{{down:${topPayMover.pctDiff} pts}}`})`
        : ''
      const prodText = topProdMover
        ? `; top product shift in {{hi:${topProdMover.category}}} (${topProdMover.diff >= 0 ? `{{up:+${fmtP(topProdMover.diff)}}}` : `{{down:-${fmtP(topProdMover.diff)}}}`})`
        : ''
      bullets.push({
        label: 'Mix & Channel Shift',
        tone: (topProdMover?.diff ?? 0) >= 0 ? 'up' : 'neutral',
        text: `${payText}${prodText}.`,
      })
    }

    compareAnalysis = {
      verdictTitle,
      isPositiveLead: growthDiff >= 0 || isPartialPaceAhead,
      dailyPaceSummary,
      bullets,
    }
  }

  // Per-₱100 Visual Ratio
  const costRatio = primary.moneyIn > 0 ? Math.min(100, Math.round((primary.storeCosts / primary.moneyIn) * 100)) : 0
  const profitPesos = primary.moneyIn > 0 && primary.netProfit > 0 ? Math.max(0, 100 - costRatio) : 0
  const deficitPesos = primary.moneyIn > 0 && primary.netProfit < 0 ? Math.round((Math.abs(primary.netProfit) / primary.moneyIn) * 100) : 0

  // Strengths & Warnings (with rich inline highlights)
  const strengths: BusinessHealthDiagnosis['strengths'] = []
  const warnings: BusinessHealthDiagnosis['warnings'] = []
  const nextMoves: BusinessHealthDiagnosis['nextMoves'] = []

  if (primary.profitMarginPct >= 20 && primary.netProfit > 0) {
    strengths.push({
      title: `Healthy ${primary.profitMarginPct}% Profit Margin`,
      detail: `After sewers, materials, bills, and staff cash advances, you kept {{up:+${fmtP(primary.netProfit)}}} ({{ul:${primary.profitMarginPct}% margin}}).`,
    })
  }
  if (compare && growthPct !== null && growthPct > 0) {
    strengths.push({
      title: `Sales Up +${growthPct}% vs ${compare.shortLabel}`,
      detail: `Extra {{up:+${fmtP(growthDiff)}}} over {{b:${compare.shortLabel}}} across counter sales & digital payments.`,
    })
  } else if (compare && paceDiff > 0 && primary.activeDaysCount > 0) {
    strengths.push({
      title: `Faster Daily Pace: ${fmtP(primary.dailyAvgMoneyIn)}/day`,
      detail: `Running {{up:+${fmtP(paceDiff)}/day ahead}} of {{b:${compare.shortLabel}}} (${fmtP(compare.dailyAvgMoneyIn)}/day).`,
    })
  }
  if (cashPosition.totalLiquidCash >= 20000) {
    strengths.push({
      title: `${fmtP(cashPosition.totalLiquidCash)} Cash Cushion Ready`,
      detail: `Combined {{hi:Drawers, GCash & BDO}} reserves comfortably cover day-to-day restocks and payroll.`,
    })
  }
  if (primary.bankDeposits > 0) {
    strengths.push({
      title: `${fmtP(primary.bankDeposits)} Safely Deposited to BDO`,
      detail: `{{hi:${fmtP(primary.bankDeposits)}}} in bank sweeps isolated cleanly from expenses so store profit stays accurate.`,
    })
  }
  if (strengths.length === 0 && primary.moneyIn > 0) {
    strengths.push({
      title: `${primary.ordersCount} Orders Processed`,
      detail: `Average ticket sits at {{hi:${fmtP(primary.avgOrderValue)}}} with {{ul:${primary.paymentChannels[0]?.channel || 'Cash'}}} leading collections.`,
    })
  }

  if (primary.netProfit < 0) {
    warnings.push({
      severity: 'high',
      title: `Costs Exceeded Sales by ${fmtP(primary.netProfit)}`,
      detail: primary.expenseByCategory[0]
        ? `Largest cost was {{down:${primary.expenseByCategory[0].name} (${fmtP(primary.expenseByCategory[0].amount)})}}. Check if bulk fabrics or one-off payouts hit this period.`
        : 'Review recent Paid Out vouchers in Cash & Bank.',
      actionHref: '/cash-management',
      actionLabel: 'Inspect Paid Outs',
    })
  }
  if (compare && marginDiffPts <= -4 && primary.moneyIn > 0) {
    warnings.push({
      severity: 'medium',
      title: `Margin Compressed ${marginDiffPts} pts vs ${compare.shortLabel}`,
      detail: `Profit margin slipped from {{b:${compare.profitMarginPct}%}} down to {{down:${primary.profitMarginPct}%}} as store costs grew faster than sales.`,
      actionHref: '/financials',
      actionLabel: 'Review P&L',
    })
  }
  if (primary.ownerDraws > Math.max(0, primary.netProfit) && primary.ownerDraws > 0) {
    warnings.push({
      severity: 'medium',
      title: `Owner Draws (${fmtP(primary.ownerDraws)}) Exceeded Net Profit`,
      detail: `{{down:${fmtP(primary.ownerDraws)}}} withdrawn by owner exceeded period profit, thinning drawer buffer.`,
      actionHref: '/cash-management',
      actionLabel: 'View Cash Drawer',
    })
  }
  if (cashPosition.openArTotal > 5000) {
    warnings.push({
      severity: cashPosition.openArTotal > 30000 ? 'high' : 'medium',
      title: `${fmtP(cashPosition.openArTotal)} Unpaid Customer Balances`,
      detail: `{{hi:${cashPosition.openArCount} open orders}} hold unpaid balances. Collecting half unlocks {{up:+${fmtP(cashPosition.openArTotal / 2)}}} immediately.`,
      actionHref: '/sales',
      actionLabel: 'Collect Balances',
    })
  }
  if (inventorySummary.outOfStockCount > 0 || inventorySummary.lowStockCount > 0) {
    warnings.push({
      severity: 'medium',
      title: `${inventorySummary.lowStockCount} Low Stock & ${inventorySummary.outOfStockCount} Out-of-Stock SKUs`,
      detail: `{{hi:${inventorySummary.lowStockCount + inventorySummary.outOfStockCount} items}} need restock checks before rush sublimation orders arrive.`,
      actionHref: '/inventory',
      actionLabel: 'Check Stock',
    })
  }
  if (Math.abs(primary.shiftVarianceTotal) >= 100 && primary.shiftCount > 0) {
    warnings.push({
      severity: 'medium',
      title: `Shift Drawer Variance: ${primary.shiftVarianceTotal >= 0 ? '+' : '-'}${fmtP(primary.shiftVarianceTotal)}`,
      detail: `Net drawer difference of {{down:${fmtP(primary.shiftVarianceTotal)}}} across {{hi:${primary.shiftCount} Z-Reads}} — verify physical counts.`,
      actionHref: '/cash-management',
      actionLabel: 'Check Z-Reads',
    })
  }

  // Actionable Next Moves
  if (cashPosition.openArTotal > 0) {
    nextMoves.push({
      title: `Follow Up ${cashPosition.openArCount} Unpaid Orders`,
      impact: `Unlock up to {{up:+${fmtP(cashPosition.openArTotal)}}} cash directly into till/GCash`,
      href: '/sales',
      ctaLabel: 'Open Orders & Quotes',
    })
  }
  if (primary.expenseByCategory[0]) {
    nextMoves.push({
      title: `Review Top Cost: ${primary.expenseByCategory[0].name}`,
      impact: `Takes {{hi:${primary.expenseByCategory[0].pct}% (${fmtP(primary.expenseByCategory[0].amount)})}} of total store costs`,
      href: '/purchasing',
      ctaLabel: 'Check Suppliers & Sewers',
    })
  }
  if (productionSummary.activeJobs > 0 || inventorySummary.lowStockCount > 0) {
    nextMoves.push({
      title:
        productionSummary.activeJobs > 0
          ? `Clear ${productionSummary.activeJobs} Active Print Jobs`
          : `Restock ${inventorySummary.lowStockCount} Low Items`,
      impact:
        productionSummary.overdueJobs > 0
          ? `{{down:${productionSummary.overdueJobs} print jobs}} past target deadline need priority pressing`
          : 'Keeps turnaround fast and {{ul:repeat buyer loyalty high}}',
      href: productionSummary.activeJobs > 0 ? '/production' : '/inventory',
      ctaLabel: productionSummary.activeJobs > 0 ? 'Open Print Jobs' : 'Open Products & Stock',
    })
  }

  const pillars: HealthRadarPillar[] = [
    { pillar: 'Profitability', fullMark: 100, primaryScore: pScores.profitScore, compareScore: cScores?.profitScore ?? 75, rawDetail: `${primary.profitMarginPct}% margin` },
    { pillar: 'Sales Growth', fullMark: 100, primaryScore: pScores.growthScore, compareScore: cScores?.growthScore ?? 75, rawDetail: growthPct !== null ? `${growthPct >= 0 ? '+' : ''}${growthPct}%` : 'Baseline' },
    { pillar: 'Cost Control', fullMark: 100, primaryScore: pScores.costScore, compareScore: cScores?.costScore ?? 75, rawDetail: `${costRatio}% cost ratio` },
    { pillar: 'Cash Reserve', fullMark: 100, primaryScore: pScores.cashScore, compareScore: cScores?.cashScore ?? 75, rawDetail: cashPosition.daysRunway !== null ? `${cashPosition.daysRunway}d runway` : fmtP(cashPosition.totalLiquidCash) },
    { pillar: 'Collections (AR)', fullMark: 100, primaryScore: pScores.arScore, compareScore: cScores?.arScore ?? 75, rawDetail: `${cashPosition.openArCount} unpaid` },
    { pillar: 'Shop & Drawer', fullMark: 100, primaryScore: pScores.opsScore, compareScore: cScores?.opsScore ?? 75, rawDetail: `${primary.shiftCount} shifts` },
  ]

  return {
    overallScore,
    compareOverallScore: cScores?.overall ?? null,
    grade,
    statusTone,
    verdictBadge,
    headline,
    summaryParagraph,
    per100: {
      costPesos: costRatio,
      profitPesos,
      deficitPesos,
    },
    pillars,
    strengths: strengths.slice(0, 4),
    warnings: warnings.slice(0, 4),
    nextMoves: nextMoves.slice(0, 3),
    compareAnalysis,
  }
}

function buildInsights(primary: PeriodSnapshot, compare: PeriodSnapshot | null): ReportInsight[] {
  const insights: ReportInsight[] = []
  const fmtPeso = (n: number) => `₱${Math.abs(n).toLocaleString('en-PH', { maximumFractionDigits: 0 })}`

  if (compare) {
    const revDiff = primary.moneyIn - compare.moneyIn
    const revPct = calcDeltaPct(primary.moneyIn, compare.moneyIn)
    if (primary.moneyIn === 0 && compare.moneyIn === 0) {
      insights.push({
        tone: 'info',
        title: 'No Sales Recorded in Selected Window',
        detail: 'Pick an active date/month or click Latest Data to inspect live transactions.',
      })
    } else if (revDiff >= 0) {
      insights.push({
        tone: 'positive',
        title: `Money In Up ${revPct !== null ? `+${revPct}%` : ''} vs ${compare.shortLabel}`,
        detail: `${primary.branchLabel} earned ${fmtPeso(revDiff)} more (${fmtPeso(primary.moneyIn)} vs ${fmtPeso(compare.moneyIn)}).`,
      })
    } else {
      insights.push({
        tone: 'warning',
        title: `Money In Down ${revPct !== null ? `${revPct}%` : ''} vs ${compare.shortLabel}`,
        detail: `${primary.branchLabel} was ${fmtPeso(revDiff)} lower than ${compare.shortLabel}.`,
      })
    }

    const profitDiff = primary.netProfit - compare.netProfit
    insights.push({
      tone: profitDiff >= 0 ? 'positive' : 'warning',
      title: `Net Profit ${profitDiff >= 0 ? 'Up' : 'Down'} by ${fmtPeso(profitDiff)}`,
      detail: `Margin is ${primary.profitMarginPct}% compared to ${compare.profitMarginPct}% in ${compare.shortLabel}.`,
    })
  } else {
    insights.push({
      tone: primary.netProfit >= 0 ? 'positive' : 'warning',
      title: `Net Store Profit: ${primary.netProfit >= 0 ? '+' : '-'}${fmtPeso(primary.netProfit)}`,
      detail: `${primary.ordersCount} orders with ${primary.profitMarginPct}% margin.`,
    })
  }

  if (primary.expenseByCategory.length > 0) {
    const topCost = primary.expenseByCategory[0]
    insights.push({
      tone: 'info',
      title: `Top Cost: ${topCost.name}`,
      detail: `${fmtPeso(topCost.amount)} (${topCost.pct}% of store costs).`,
    })
  }

  const bestSlot = [...primary.timeSlots].sort((a, b) => b.moneyIn - a.moneyIn)[0]
  if (bestSlot && bestSlot.moneyIn > 0) {
    insights.push({
      tone: 'positive',
      title: `Peak Slot: ${bestSlot.slotLabel}`,
      detail: `${fmtPeso(bestSlot.moneyIn)} earned across ${bestSlot.ordersCount} orders.`,
    })
  }

  return insights.slice(0, 4)
}

// ── Public Main Builder ───────────────────────────────────────────────────────

export function buildBusinessReport(params: {
  config: BusinessReportConfig
  transactions: CashTransaction[]
  accounts: CashAccount[]
  reconciliations: CashReconciliation[]
  salesOrders: SalesOrder[]
  expenses: Expense[]
  purchaseOrders: PurchaseOrder[]
  customers: CustomerDateSample[]
  products?: ProductItem[]
  jobOrders?: JobOrder[]
}): BusinessReportResult {
  const {
    config,
    transactions,
    accounts,
    reconciliations,
    salesOrders,
    expenses,
    purchaseOrders,
    customers,
    products = [],
    jobOrders = [],
  } = params

  const monthSet = new Set<string>([monthKeyFromIso(new Date().toISOString())])
  const yearSet = new Set<string>([new Date().getFullYear().toString()])
  let latestActiveDate: string | null = null

  const touchIso = (iso?: string | null) => {
    const dk = dateKeyFromIso(iso)
    if (!dk) return
    if (!latestActiveDate || dk > latestActiveDate) latestActiveDate = dk
    const mk = dk.slice(0, 7)
    if (mk.length === 7) monthSet.add(mk)
    const yk = dk.slice(0, 4)
    if (yk.length === 4) yearSet.add(yk)
  }
  transactions.forEach((t) => touchIso(t.created_at))
  salesOrders.forEach((o) => touchIso(o.created_at))

  const availableMonths = [...monthSet].sort().reverse().map((m) => ({ value: m, label: formatMonthLabel(m) }))
  const availableYears = [...yearSet].sort().reverse()
  const latestActiveMonth = latestActiveDate ? (latestActiveDate as string).slice(0, 7) : null

  const primarySpec = resolvePrimaryWindow(config)
  const compareSpec = resolveCompareWindow(config, primarySpec)

  const primary = computeWindowSnapshot({
    granularity: config.granularity,
    spec: primarySpec,
    transactions,
    reconciliations,
    salesOrders,
    expenses,
    purchaseOrders,
    customers,
  })

  const compare = compareSpec
    ? computeWindowSnapshot({
        granularity: config.granularity,
        spec: compareSpec,
        transactions,
        reconciliations,
        salesOrders,
        expenses,
        purchaseOrders,
        customers,
      })
    : null

  // Overlay + Cumulative Race Series (aligned up to max length so e.g. 31-day Oct isn't truncated vs 30-day Nov)
  let pCumIn = 0
  let cCumIn = 0
  let pCumProfit = 0
  let cCumProfit = 0
  const maxSlots = Math.max(primary.timeSlots.length, compare?.timeSlots.length || 0)
  const overlaySeries: ComparisonOverlayPoint[] = Array.from({ length: maxSlots }, (_, idx) => {
    const slot = primary.timeSlots[idx]
    const cSlot = compare?.timeSlots[idx]
    const pIn = slot ? slot.moneyIn : 0
    const cIn = cSlot ? cSlot.moneyIn : 0
    const pProf = slot ? slot.netProfit : 0
    const cProf = cSlot ? cSlot.netProfit : 0
    pCumIn += pIn
    cCumIn += cIn
    pCumProfit += pProf
    cCumProfit += cProf
    return {
      slotLabel: slot?.slotLabel || cSlot?.slotLabel || `Slot ${idx + 1}`,
      subLabel: slot?.subLabel,
      compareSubLabel: cSlot?.subLabel,
      primaryMoneyIn: pIn,
      compareMoneyIn: cIn,
      primaryCosts: slot ? slot.storeCosts : 0,
      compareCosts: cSlot ? cSlot.storeCosts : 0,
      primaryProfit: pProf,
      compareProfit: cProf,
      primaryOrders: slot ? slot.ordersCount : 0,
      compareOrders: cSlot ? cSlot.ordersCount : 0,
      primaryCumIn: Number(pCumIn.toFixed(2)),
      compareCumIn: Number(cCumIn.toFixed(2)),
      primaryCumProfit: Number(pCumProfit.toFixed(2)),
      compareCumProfit: Number(cCumProfit.toFixed(2)),
    }
  })

  // Category comparison
  const catNames = new Set<string>([
    ...primary.expenseByCategory.map((e) => e.name),
    ...(compare ? compare.expenseByCategory.map((e) => e.name) : []),
  ])
  const pCatMap = new Map(primary.expenseByCategory.map((e) => [e.name, e]))
  const cCatMap = new Map((compare?.expenseByCategory || []).map((e) => [e.name, e]))
  const categoryComparison = [...catNames]
    .map((cat, idx) => {
      const p = pCatMap.get(cat)
      const c = cCatMap.get(cat)
      const primaryAmount = p?.amount || 0
      const compareAmount = c?.amount || 0
      return {
        category: cat,
        primaryAmount,
        compareAmount,
        diff: Number((primaryAmount - compareAmount).toFixed(2)),
        pctShare: p?.pct || 0,
        catColor: p?.fill || CHART_COLORS[idx % CHART_COLORS.length],
      }
    })
    .sort((a, b) => b.primaryAmount + b.compareAmount - (a.primaryAmount + a.compareAmount))

  // Payment channel comparison (Period A vs Period B)
  const payChannels = new Set<string>([
    ...primary.paymentChannels.map((p) => p.channel),
    ...(compare ? compare.paymentChannels.map((p) => p.channel) : []),
  ])
  const pPayMap = new Map(primary.paymentChannels.map((p) => [p.channel, p]))
  const cPayMap = new Map((compare?.paymentChannels || []).map((p) => [p.channel, p]))
  const paymentComparison = [...payChannels]
    .map((channel, idx) => {
      const p = pPayMap.get(channel)
      const c = cPayMap.get(channel)
      const primaryAmount = p?.amount || 0
      const compareAmount = c?.amount || 0
      const primaryPct = p?.pct || 0
      const comparePct = c?.pct || 0
      return {
        channel,
        primaryAmount,
        compareAmount,
        primaryPct,
        comparePct,
        pctDiff: Number((primaryPct - comparePct).toFixed(1)),
        diff: Number((primaryAmount - compareAmount).toFixed(2)),
        fill: p?.fill || c?.fill || CHART_COLORS[idx % CHART_COLORS.length],
      }
    })
    .sort((a, b) => b.primaryAmount - a.primaryAmount)

  // Sales mix comparison (Period A vs Period B)
  const mixNames = new Set<string>([
    ...primary.salesMix.map((m) => m.category),
    ...(compare ? compare.salesMix.map((m) => m.category) : []),
  ])
  const pMixMap = new Map(primary.salesMix.map((m) => [m.category, m]))
  const cMixMap = new Map((compare?.salesMix || []).map((m) => [m.category, m]))
  const salesMixComparison = [...mixNames]
    .map((category, idx) => {
      const p = pMixMap.get(category)
      const c = cMixMap.get(category)
      const primaryAmount = p?.amount || 0
      const compareAmount = c?.amount || 0
      const primaryPct = p?.pct || 0
      const comparePct = c?.pct || 0
      return {
        category,
        primaryAmount,
        compareAmount,
        primaryPct,
        comparePct,
        pctDiff: Number((primaryPct - comparePct).toFixed(1)),
        diff: Number((primaryAmount - compareAmount).toFixed(2)),
        fill: p?.fill || c?.fill || CHART_COLORS[idx % CHART_COLORS.length],
      }
    })
    .sort((a, b) => b.primaryAmount - a.primaryAmount)

  // Weekly comparison for Monthly reports
  const maxWeeks = Math.max(primary.weeklyRollup?.length || 0, compare?.weeklyRollup?.length || 0)
  const weeklyComparison = Array.from({ length: maxWeeks }, (_, idx) => {
    const pw = primary.weeklyRollup?.[idx]
    const cw = compare?.weeklyRollup?.[idx]
    return {
      slotKey: pw?.slotKey || cw?.slotKey || `W${idx + 1}`,
      slotLabel: pw?.slotLabel || cw?.slotLabel || `Week ${idx + 1}`,
      primaryMoneyIn: pw?.moneyIn || 0,
      compareMoneyIn: cw?.moneyIn || 0,
      primaryCosts: pw?.storeCosts || 0,
      compareCosts: cw?.storeCosts || 0,
      primaryProfit: pw?.netProfit || 0,
      compareProfit: cw?.netProfit || 0,
      primaryOrders: pw?.ordersCount || 0,
      compareOrders: cw?.ordersCount || 0,
    }
  })

  // Cash Position, Runway & Global Open AR Aging for the selected branch
  const matchActiveBranch = (b?: string | null) =>
    primarySpec.branchId === 'all' || normalizeBranch(b) === primarySpec.branchId
  const activeAccounts = accounts.filter((a) => !a.is_archived)
  const dagupanCash = activeAccounts
    .filter((a) => normalizeBranch(a.branch_id) === 'dagupan_main')
    .reduce((s, a) => s + (Number(a.current_balance) || 0), 0)
  const manilaCash = activeAccounts
    .filter((a) => normalizeBranch(a.branch_id) === 'manila_branch')
    .reduce((s, a) => s + (Number(a.current_balance) || 0), 0)
  const totalLiquidCash =
    primarySpec.branchId === 'dagupan_main'
      ? dagupanCash
      : primarySpec.branchId === 'manila_branch'
      ? manilaCash
      : dagupanCash + manilaCash
  const dagupanDrawerCash = activeAccounts
    .filter((a) => normalizeBranch(a.branch_id) === 'dagupan_main' && a.account_type === 'cash_drawer')
    .reduce((s, a) => s + (Number(a.current_balance) || 0), 0)

  const daysInWindow = Math.max(
    1,
    Math.round((parseYmd(primarySpec.endDate).getTime() - parseYmd(primarySpec.startDate).getTime()) / 86400000) + 1
  )
  const avgDailyStoreCost = primary.storeCosts / daysInWindow
  const daysRunway = avgDailyStoreCost > 50 ? Math.min(365, Math.round(totalLiquidCash / avgDailyStoreCost)) : null

  const openArOrders = salesOrders.filter(
    (o) =>
      matchActiveBranch(o.branch) &&
      o.order_type !== 'quotation' &&
      o.order_status !== 'Cancelled' &&
      o.payment_status !== 'Paid' &&
      (Number(o.balance_due) > 0 || Number(o.total_amount) > Number(o.amount_paid || 0))
  )
  const arBuckets = [
    { bucket: '0–7 Days', amount: 0, count: 0, fill: '#10B981' },
    { bucket: '8–14 Days', amount: 0, count: 0, fill: '#F59E0B' },
    { bucket: '15–30 Days', amount: 0, count: 0, fill: '#F97316' },
    { bucket: '30+ Days Overdue', amount: 0, count: 0, fill: '#E11D48' },
  ]
  const nowMs = Date.now()
  let openArTotal = 0
  for (const ord of openArOrders) {
    const due = ord.balance_due !== undefined && ord.balance_due !== null
      ? Number(ord.balance_due)
      : Math.max(0, Number(ord.total_amount) - Number(ord.amount_paid || 0))
    openArTotal += due
    const ageDays = Math.floor((nowMs - new Date(ord.created_at).getTime()) / 86400000)
    const idx = ageDays <= 7 ? 0 : ageDays <= 14 ? 1 : ageDays <= 30 ? 2 : 3
    arBuckets[idx].amount += due
    arBuckets[idx].count += 1
  }

  const cashPosition: CashPositionSummary = {
    totalLiquidCash: Number(totalLiquidCash.toFixed(2)),
    dagupanCash: Number(dagupanCash.toFixed(2)),
    manilaCash: Number(manilaCash.toFixed(2)),
    dagupanDrawerCash: Number(dagupanDrawerCash.toFixed(2)),
    daysRunway,
    avgDailyStoreCost: Number(avgDailyStoreCost.toFixed(2)),
    openArTotal: Number(openArTotal.toFixed(2)),
    openArCount: openArOrders.length,
    arAgingBuckets: arBuckets.map((b) => ({ ...b, amount: Number(b.amount.toFixed(2)) })),
    openArOrders,
  }

  // Inventory Summary
  let totalUnits = 0
  let inventoryCostValue = 0
  let inventoryRetailValue = 0
  const lowStockItems: ProductItem[] = []
  let outOfStockCount = 0
  let lowStockCount = 0
  for (const p of products) {
    const qty = Math.max(0, Number(p.stock_quantity) || 0)
    const cost = Math.max(0, Number(p.cost_price) || 0)
    const unit = Math.max(0, Number(p.unit_price) || 0)
    const reorder = Number(p.reorder_level ?? 10)
    totalUnits += qty
    inventoryCostValue += qty * cost
    inventoryRetailValue += qty * unit
    if (qty === 0) outOfStockCount += 1
    else if (qty <= reorder) {
      lowStockCount += 1
      lowStockItems.push(p)
    }
  }
  lowStockItems.sort((a, b) => (Number(a.stock_quantity) || 0) - (Number(b.stock_quantity) || 0))

  const inventorySummary: InventoryHealthSummary = {
    totalSkus: products.length,
    totalUnits,
    inventoryCostValue: Number(inventoryCostValue.toFixed(2)),
    inventoryRetailValue: Number(inventoryRetailValue.toFixed(2)),
    potentialGrossProfit: Number((inventoryRetailValue - inventoryCostValue).toFixed(2)),
    lowStockCount,
    outOfStockCount,
    lowStockItems,
  }

  // Production Jobs Summary
  const todayIso = dateKeyFromIso(new Date().toISOString())
  const filteredJobs = jobOrders.filter((j) => matchActiveBranch(j.branch_id) && j.stage_status !== 'Cancelled')
  const completedSet = new Set(['Done', 'Completed'])
  const readySet = new Set(['Ready', 'Ready_For_Pickup'])
  const productionSummary: ProductionHealthSummary = {
    totalJobs: filteredJobs.length,
    activeJobs: filteredJobs.filter((j) => !completedSet.has(j.stage_status) && !readySet.has(j.stage_status)).length,
    readyJobs: filteredJobs.filter((j) => readySet.has(j.stage_status)).length,
    completedJobs: filteredJobs.filter((j) => completedSet.has(j.stage_status)).length,
    overdueJobs: filteredJobs.filter(
      (j) => !completedSet.has(j.stage_status) && Boolean(j.deadline && j.deadline.slice(0, 10) < todayIso)
    ).length,
    totalJobCost: Number(
      filteredJobs
        .reduce((s, j) => s + (Number(j.material_cost) || 0) + (Number(j.sewer_cost) || 0), 0)
        .toFixed(2)
    ),
  }

  // Scorecard
  const bVal = (fn: (s: PeriodSnapshot) => number) => (compare ? fn(compare) : 0)
  const makeRow = (
    key: string,
    group: ScorecardRow['group'],
    label: string,
    getter: (s: PeriodSnapshot) => number,
    format: ScorecardRow['format'] = 'currency',
    favorableWhenUp: boolean | null = true
  ): ScorecardRow => {
    const p = getter(primary)
    const c = bVal(getter)
    return {
      key,
      group,
      label,
      primaryVal: p,
      compareVal: c,
      diff: Number((p - c).toFixed(2)),
      pctChange: compare ? calcDeltaPct(p, c) : null,
      format,
      favorableWhenUp,
    }
  }

  const scorecardRows: ScorecardRow[] = [
    makeRow('moneyIn', 'Revenue & Cash In', 'Total Money In (Operating)', (s) => s.moneyIn, 'currency', true),
    makeRow('posSales', 'Revenue & Cash In', 'POS Counter Sales', (s) => s.posSales, 'currency', true),
    makeRow('arCollections', 'Revenue & Cash In', 'Customer Balance Collections', (s) => s.arCollections, 'currency', true),
    makeRow('otherIn', 'Revenue & Cash In', 'Other Orders & Inflows', (s) => s.otherOperatingIn, 'currency', true),
    makeRow('storeCosts', 'Store Costs', 'Total Store Operating Costs', (s) => s.storeCosts, 'currency', false),
    makeRow('sewers', 'Store Costs', 'Sewers & Supplier Payouts', (s) => s.sewerAndVendorCosts, 'currency', false),
    makeRow('shipping', 'Store Costs', 'Courier, Shipping & Transport', (s) => s.shippingAndErrands, 'currency', false),
    makeRow('staffCa', 'Store Costs', 'Staff Cash Advances & Pay', (s) => s.staffAdvances, 'currency', false),
    makeRow('utilities', 'Store Costs', 'Rent, Utilities, Food & Supplies', (s) => s.utilitiesRentSupplies, 'currency', false),
    makeRow('netProfit', 'Profit & Drawer', 'Net Store Profit', (s) => s.netProfit, 'currency', true),
    makeRow('margin', 'Profit & Drawer', 'Profit Margin (%)', (s) => s.profitMarginPct, 'percent', true),
    makeRow('bankDeposits', 'Profit & Drawer', 'Bank Deposits (BDO / Transfers)', (s) => s.bankDeposits, 'currency', null),
    makeRow('ownerDraws', 'Profit & Drawer', 'Owner / Executive Draws', (s) => s.ownerDraws, 'currency', null),
    makeRow('netDrawer', 'Profit & Drawer', 'Net Cash Remaining After Transfers', (s) => s.netDrawerChange, 'currency', true),
    makeRow('ordersCount', 'Orders & Shop Activity', 'Orders Completed', (s) => s.ordersCount, 'number', true),
    makeRow('avgTicket', 'Orders & Shop Activity', 'Average Order Sale', (s) => s.avgOrderValue, 'currency', true),
    makeRow('unpaidAr', 'Orders & Shop Activity', 'Unpaid Collectibles Added', (s) => s.unpaidArCreatedInPeriod, 'currency', false),
    makeRow('newCust', 'Orders & Shop Activity', 'New Customers Registered', (s) => s.newCustomersCount, 'number', true),
  ]

  const aiDiagnosis = buildAiDiagnosis({
    primary,
    compare,
    cashPosition,
    inventorySummary,
    productionSummary,
    categoryComparison,
    paymentComparison,
    salesMixComparison,
  })

  return {
    granularity: config.granularity,
    primary,
    compare,
    overlaySeries,
    categoryComparison,
    paymentComparison,
    salesMixComparison,
    weeklyComparison,
    scorecardRows,
    insights: buildInsights(primary, compare),
    aiDiagnosis,
    cashPosition,
    inventorySummary,
    productionSummary,
    availableYears,
    availableMonths,
    latestActiveDate,
    latestActiveMonth,
  }
}

export function exportBusinessReportCsv(report: BusinessReportResult) {
  const lines: string[] = []
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`

  lines.push(esc(`JAPA Global Business Report (${report.granularity.toUpperCase()})`))
  lines.push([esc('AI Health Score'), esc(`${report.aiDiagnosis.overallScore}/100 (Grade ${report.aiDiagnosis.grade})`), esc(report.aiDiagnosis.headline)].join(','))
  lines.push([esc('Primary Period'), esc(report.primary.label), esc('Branch'), esc(report.primary.branchLabel)].join(','))
  if (report.compare) {
    lines.push([esc('Compare Period'), esc(report.compare.label), esc('Compare Branch'), esc(report.compare.branchLabel)].join(','))
  }
  lines.push('')

  lines.push(esc('SECTION 1: PROFIT & PERFORMANCE SCORECARD'))
  lines.push(
    report.compare
      ? ['Group', 'Metric', report.primary.label, report.compare.label, 'Difference', '% Change'].map(esc).join(',')
      : ['Group', 'Metric', report.primary.label].map(esc).join(',')
  )
  for (const r of report.scorecardRows) {
    const vals = report.compare
      ? [r.group, r.label, r.primaryVal.toFixed(2), r.compareVal.toFixed(2), r.diff.toFixed(2), r.pctChange !== null ? `${r.pctChange}%` : '—']
      : [r.group, r.label, r.primaryVal.toFixed(2)]
    lines.push(vals.map(esc).join(','))
  }

  lines.push('')
  lines.push(esc('SECTION 2: TIME BREAKDOWN'))
  lines.push(
    report.compare
      ? ['Time Slot', 'Primary Money In', 'Compare Money In', 'Primary Costs', 'Primary Net Profit', 'Primary Orders', 'Compare Orders'].map(esc).join(',')
      : ['Time Slot', 'Money In', 'Store Costs', 'Net Profit', 'Bank Deposits', 'Owner Draws', 'Orders'].map(esc).join(',')
  )
  report.overlaySeries.forEach((row, idx) => {
    const pSlot = report.primary.timeSlots[idx]
    const cols = report.compare
      ? [row.slotLabel, row.primaryMoneyIn.toFixed(2), row.compareMoneyIn.toFixed(2), row.primaryCosts.toFixed(2), row.primaryProfit.toFixed(2), row.primaryOrders, row.compareOrders]
      : [row.slotLabel, (pSlot?.moneyIn || 0).toFixed(2), (pSlot?.storeCosts || 0).toFixed(2), (pSlot?.netProfit || 0).toFixed(2), (pSlot?.bankDeposits || 0).toFixed(2), (pSlot?.ownerDraws || 0).toFixed(2), pSlot?.ordersCount || 0]
    lines.push(cols.map(esc).join(','))
  })

  lines.push('')
  lines.push(esc('SECTION 3: EXPENSE CATEGORY BREAKDOWN'))
  lines.push(['Category', 'Primary Amount', 'Compare Amount', 'Difference', '% of Store Costs'].map(esc).join(','))
  for (const cat of report.categoryComparison) {
    lines.push([cat.category, cat.primaryAmount.toFixed(2), cat.compareAmount.toFixed(2), cat.diff.toFixed(2), `${cat.pctShare}%`].map(esc).join(','))
  }

  const csvContent = '\uFEFF' + lines.join('\n')
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `japa_business_report_${report.granularity}_${report.primary.startDate}.csv`
  link.click()
  URL.revokeObjectURL(url)
}
