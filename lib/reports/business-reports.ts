import type { CashAccount, CashReconciliation, CashTransaction } from '@/types/cash'
import type { Expense } from '@/types/financials'
import type { SalesOrder } from '@/types/sales'
import type { PurchaseOrder } from '@/types/purchasing'
import type { Customer } from '@/types/customer'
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
  ordersCount: number
  quotesCount: number
  quoteConversionPct: number
  avgOrderValue: number
  unpaidArBalance: number
  newCustomersCount: number
  shiftCount: number
  shiftVarianceTotal: number
  poTotalOrdered: number
  poPaidTotal: number
  poOpenPayable: number
  timeSlots: TimeSlotPoint[]
  weeklyRollup?: TimeSlotPoint[]
  expenseByCategory: Array<{ name: string; amount: number; count: number; pct: number; fill: string }>
  paymentChannels: Array<{ channel: string; amount: number; count: number; pct: number; fill: string }>
  fulfillmentMix: Array<{ type: string; label: string; amount: number; count: number; fill: string }>
  vehicleMix: Array<{ vehicle: string; amount: number; count: number }>
  salesMix: Array<{ category: string; amount: number; count: number; pct: number; fill: string }>
  topItems: RankedItemRow[]
  topCustomers: RankedCustomerRow[]
  supplierPayouts: SupplierPayoutRow[]
  activityRows: ActivityDetailRow[]
}

export interface ComparisonOverlayPoint {
  slotLabel: string
  subLabel?: string
  primaryMoneyIn: number
  compareMoneyIn: number
  primaryCosts: number
  compareCosts: number
  primaryProfit: number
  compareProfit: number
  primaryOrders: number
  compareOrders: number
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
    fill: string
  }>
  scorecardRows: ScorecardRow[]
  insights: ReportInsight[]
  availableYears: string[]
  availableMonths: Array<{ value: string; label: string }>
  latestActiveDate: string | null
  latestActiveMonth: string | null
}

const CHART_COLORS = [
  '#4F46E5', '#0D9488', '#D97706', '#E11D48', '#2563EB',
  '#7C3AED', '#059669', '#EA580C', '#0284C7', '#9333EA',
]

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const WEEKDAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

const BRANCH_LABELS: Record<string, string> = {
  dagupan_main: 'Dagupan Main',
  manila_branch: 'Manila Hub',
  all: 'All Branches',
}

// ── Calendar Math Helpers (UTC safe on YYYY-MM-DD) ────────────────────────────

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
  const day = dt.getUTCDay() // 0 = Sun, 1 = Mon...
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

// ── Resolve Primary & Comparison Period Window Specs ──────────────────────────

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
    return {
      ...primary,
      branchId: 'manila_branch',
    }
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

  // Yearly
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

type CustomerDateSample = Pick<Customer, 'id' | 'branch_id' | 'created_at'>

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
  const {
    granularity,
    spec,
    transactions,
    reconciliations,
    salesOrders,
    expenses,
    purchaseOrders,
    customers,
  } = params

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

  // Time slot initialization aligned across Period A & Period B
  const slotMap = new Map<string, TimeSlotPoint>()
  const orderedKeys: string[] = []

  if (granularity === 'daily') {
    for (let h = 7; h <= 21; h++) {
      const key = String(h).padStart(2, '0')
      const lbl = `${h > 12 ? h - 12 : h}${h >= 12 ? 'PM' : 'AM'}`
      orderedKeys.push(key)
      slotMap.set(key, {
        slotKey: key,
        slotLabel: lbl,
        moneyIn: 0,
        storeCosts: 0,
        netProfit: 0,
        bankDeposits: 0,
        ownerDraws: 0,
        ordersCount: 0,
      })
    }
  } else if (granularity === 'weekly') {
    for (let i = 0; i < 7; i++) {
      const dk = addDaysYmd(spec.startDate, i)
      const key = WEEKDAY_SHORT[i]
      orderedKeys.push(key)
      slotMap.set(key, {
        slotKey: dk,
        slotLabel: key,
        subLabel: dk.slice(5),
        moneyIn: 0,
        storeCosts: 0,
        netProfit: 0,
        bankDeposits: 0,
        ownerDraws: 0,
        ordersCount: 0,
      })
    }
  } else if (granularity === 'monthly') {
    const days = getMonthBounds(spec.anchorMonth || spec.startDate.slice(0, 7)).daysInMonth
    for (let d = 1; d <= days; d++) {
      const key = String(d).padStart(2, '0')
      orderedKeys.push(key)
      slotMap.set(key, {
        slotKey: `${spec.startDate.slice(0, 7)}-${key}`,
        slotLabel: `Day ${d}`,
        subLabel: `${Number(spec.startDate.slice(5, 7))}/${d}`,
        moneyIn: 0,
        storeCosts: 0,
        netProfit: 0,
        bankDeposits: 0,
        ownerDraws: 0,
        ordersCount: 0,
      })
    }
  } else {
    const yr = spec.anchorYear || spec.startDate.slice(0, 4)
    for (let m = 1; m <= 12; m++) {
      const key = String(m).padStart(2, '0')
      orderedKeys.push(key)
      slotMap.set(key, {
        slotKey: `${yr}-${key}`,
        slotLabel: MONTH_SHORT[m - 1],
        subLabel: yr,
        moneyIn: 0,
        storeCosts: 0,
        netProfit: 0,
        bankDeposits: 0,
        ownerDraws: 0,
        ordersCount: 0,
      })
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
      return WEEKDAY_SHORT[day === 0 ? 6 : day - 1]
    }
    if (granularity === 'monthly') {
      return dk.slice(8, 10)
    }
    return dk.slice(5, 7)
  }

  // Buckets & Cost Totals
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

  for (const tx of periodTxs) {
    if (tx.reference_no) txRefs.add(tx.reference_no)
    if (tx.sales_order_id) txOrderIds.add(tx.sales_order_id)
    const amt = Number(tx.amount) || 0
    const bucket = getBucket(tx)
    const catName = tx.cash_categories?.category_name || 'Other'
    const sk = slotKeyForIso(tx.created_at)
    const slot = slotMap.get(sk)
    const dk = dateKeyFromIso(tx.created_at)

    let rowKind: ActivityDetailRow['kind'] = 'Cash In'
    let signedAmount = amt

    if (bucket === 'operating_inflow') {
      if (tx.source_module === 'pos' || catName === 'POS Retail Sales') posSales += amt
      else if (tx.source_module === 'sales' || catName.includes('Receivable')) arCollections += amt
      else otherOperatingIn += amt

      if (slot) slot.moneyIn += amt
      const ch = paymentMap[tx.payment_method] || paymentMap.cash
      ch.amount += amt
      ch.count += 1
      rowKind = 'Cash In'
      signedAmount = amt
    } else if (bucket === 'operating_outflow') {
      storeCosts += amt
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
      if (slot) slot.ownerDraws += amt
      rowKind = 'Owner Draw'
      signedAmount = -amt
    } else {
      rowKind = 'Bank Transfer'
      if (catName.includes('Deposit') || (tx.flow_type === 'outflow' && catName.includes('Transfer Out'))) {
        bankDeposits += amt
        if (slot) slot.bankDeposits += amt
        signedAmount = -amt
      } else if (catName.includes('Withdrawal') || catName.includes('Injection') || (tx.flow_type === 'inflow' && catName.includes('Float'))) {
        bankWithdrawals += amt
        signedAmount = amt
      } else {
        signedAmount = tx.flow_type === 'inflow' ? amt : -amt
      }
    }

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

  // Un-mirrored manual expenses
  for (const exp of expenses) {
    if (!matchesBranch(exp.branch) || !inWindow(exp.date || exp.created_at)) continue
    if (exp.reference_no && txRefs.has(exp.reference_no)) continue
    const amt = Number(exp.amount) || 0
    if (amt <= 0) continue
    storeCosts += amt
    utilitiesRentSupplies += amt
    const sk = slotKeyForIso(exp.date || exp.created_at)
    const slot = slotMap.get(sk)
    if (slot) slot.storeCosts += amt
    const cat = exp.category || 'Utilities & OpEx'
    const curr = expenseCatMap.get(cat) || { amount: 0, count: 0 }
    curr.amount += amt
    curr.count += 1
    expenseCatMap.set(cat, curr)

    activityRows.push({
      id: `exp-${exp.id}`,
      date: dateKeyFromIso(exp.date || exp.created_at),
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

  // Orders: extra un-mirrored revenue, order stats, fulfillment, vehicles, top items, top customers
  let extraOrderRev = 0
  let unpaidArBalance = 0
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
    unpaidArBalance += due

    const hasLinkedTx = txOrderIds.has(ord.id) || Boolean(ord.order_number && txRefs.has(ord.order_number))
    if (!hasLinkedTx && paid > 0) {
      extraOrderRev += paid
      if (slot) slot.moneyIn += paid
      activityRows.push({
        id: `ord-${ord.id}`,
        date: dateKeyFromIso(ord.created_at),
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

  // Purchase orders & Sewer summary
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

  const shiftVarianceTotal = periodRecs.reduce(
    (sum, r) => sum + (Number(r.actual_amount || 0) - Number(r.expected_amount || 0)),
    0
  )

  const moneyIn = posSales + arCollections + otherOperatingIn + extraOrderRev
  const netProfit = moneyIn - storeCosts
  const profitMarginPct = moneyIn > 0 ? (netProfit / moneyIn) * 100 : 0
  const netBankTransfer = bankDeposits - bankWithdrawals
  const netDrawerChange = netProfit - netBankTransfer - ownerDraws
  const ordersCount = periodOrders.length || periodTxs.filter((t) => getBucket(t) === 'operating_inflow').length
  const totalQuotesPlusOrders = ordersCount + periodQuotes.length
  const quoteConversionPct = totalQuotesPlusOrders > 0 ? (ordersCount / totalQuotesPlusOrders) * 100 : 0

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

  // Weekly rollup for Monthly reports (Week 1..5)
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

  const topCustomers = [...custMap.values()]
    .sort((a, b) => b.totalPaid - a.totalPaid)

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
    netDrawerChange: Number(netDrawerChange.toFixed(2)),
    ordersCount,
    quotesCount: periodQuotes.length,
    quoteConversionPct: Number(quoteConversionPct.toFixed(1)),
    avgOrderValue: ordersCount > 0 ? Number((moneyIn / ordersCount).toFixed(2)) : 0,
    unpaidArBalance: Number(unpaidArBalance.toFixed(2)),
    newCustomersCount,
    shiftCount: periodRecs.length,
    shiftVarianceTotal: Number(shiftVarianceTotal.toFixed(2)),
    poTotalOrdered: Number(poTotalOrdered.toFixed(2)),
    poPaidTotal: Number(poPaidTotal.toFixed(2)),
    poOpenPayable: Number(poOpenPayable.toFixed(2)),
    timeSlots,
    weeklyRollup,
    expenseByCategory,
    paymentChannels,
    fulfillmentMix: Object.values(fulfillmentMap).filter((f) => f.count > 0),
    vehicleMix: [...vehicleMap.entries()]
      .sort((a, b) => b[1].count - a[1].count)
      .map(([vehicle, v]) => ({ vehicle, ...v })),
    salesMix,
    topItems,
    topCustomers,
    supplierPayouts,
    activityRows,
  }
}

// ── Public Main Builder ───────────────────────────────────────────────────────

function calcDeltaPct(a: number, b: number): number | null {
  if (Math.abs(b) < 0.01) return null
  return Number((((a - b) / Math.abs(b)) * 100).toFixed(1))
}

function buildInsights(primary: PeriodSnapshot, compare: PeriodSnapshot | null): ReportInsight[] {
  const insights: ReportInsight[] = []
  const fmtPeso = (n: number) =>
    `₱${Math.abs(n).toLocaleString('en-PH', { maximumFractionDigits: 0 })}`

  if (compare) {
    const revDiff = primary.moneyIn - compare.moneyIn
    const revPct = calcDeltaPct(primary.moneyIn, compare.moneyIn)
    if (primary.moneyIn === 0 && compare.moneyIn === 0) {
      insights.push({
        tone: 'info',
        title: 'No Sales Recorded in Selected Window',
        detail: 'Pick an active date/month or use the Latest Active Data jump button to inspect live records.',
      })
    } else if (revDiff >= 0) {
      insights.push({
        tone: 'positive',
        title: `Money In Up ${revPct !== null ? `+${revPct}%` : ''} vs ${compare.shortLabel}`,
        detail: `${primary.branchLabel} brought in ${fmtPeso(revDiff)} more (${fmtPeso(primary.moneyIn)} vs ${fmtPeso(compare.moneyIn)}).`,
      })
    } else {
      insights.push({
        tone: 'warning',
        title: `Money In Down ${revPct !== null ? `${revPct}%` : ''} vs ${compare.shortLabel}`,
        detail: `${primary.branchLabel} was ${fmtPeso(revDiff)} lower than ${compare.shortLabel} (${fmtPeso(primary.moneyIn)} vs ${fmtPeso(compare.moneyIn)}).`,
      })
    }

    const profitDiff = primary.netProfit - compare.netProfit
    if (Math.abs(profitDiff) > 0) {
      insights.push({
        tone: profitDiff >= 0 ? 'positive' : 'warning',
        title: `Net Store Profit ${profitDiff >= 0 ? 'Improved' : 'Dipped'} by ${fmtPeso(profitDiff)}`,
        detail: `Operating margin is ${primary.profitMarginPct}% compared to ${compare.profitMarginPct}% in ${compare.shortLabel}.`,
      })
    }
  } else {
    insights.push({
      tone: primary.netProfit >= 0 ? 'positive' : 'warning',
      title: `Net Store Profit: ${primary.netProfit >= 0 ? '+' : '-'}${fmtPeso(primary.netProfit)}`,
      detail: `${primary.ordersCount} orders completed with a ${primary.profitMarginPct}% margin (excluding BDO deposits & owner draws).`,
    })
  }

  // Top cost category & peak slot
  if (primary.expenseByCategory.length > 0) {
    const topCost = primary.expenseByCategory[0]
    insights.push({
      tone: 'info',
      title: `Biggest Cost: ${topCost.name}`,
      detail: `${fmtPeso(topCost.amount)} across ${topCost.count} payouts (${topCost.pct}% of store costs).`,
    })
  }

  const bestSlot = [...primary.timeSlots].sort((a, b) => b.moneyIn - a.moneyIn)[0]
  if (bestSlot && bestSlot.moneyIn > 0) {
    insights.push({
      tone: 'positive',
      title: `Peak Activity: ${bestSlot.slotLabel}`,
      detail: `Highest sales slot brought in ${fmtPeso(bestSlot.moneyIn)} across ${bestSlot.ordersCount} orders.`,
    })
  }

  return insights.slice(0, 4)
}

export function buildBusinessReport(params: {
  config: BusinessReportConfig
  transactions: CashTransaction[]
  accounts: CashAccount[]
  reconciliations: CashReconciliation[]
  salesOrders: SalesOrder[]
  expenses: Expense[]
  purchaseOrders: PurchaseOrder[]
  customers: CustomerDateSample[]
}): BusinessReportResult {
  const { config, transactions, reconciliations, salesOrders, expenses, purchaseOrders, customers } = params

  // Collect available months/years and latest active date across data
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

  const availableMonths = [...monthSet]
    .sort()
    .reverse()
    .map((m) => ({ value: m, label: formatMonthLabel(m) }))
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

  // Align timeSlots index-for-index for overlay chart
  const overlaySeries: ComparisonOverlayPoint[] = primary.timeSlots.map((slot, idx) => {
    const cSlot = compare?.timeSlots[idx]
    return {
      slotLabel: slot.slotLabel,
      subLabel: slot.subLabel,
      primaryMoneyIn: slot.moneyIn,
      compareMoneyIn: cSlot ? cSlot.moneyIn : 0,
      primaryCosts: slot.storeCosts,
      compareCosts: cSlot ? cSlot.storeCosts : 0,
      primaryProfit: slot.netProfit,
      compareProfit: cSlot ? cSlot.netProfit : 0,
      primaryOrders: slot.ordersCount,
      compareOrders: cSlot ? cSlot.ordersCount : 0,
    }
  })

  // Category comparison union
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
        fill: p?.fill || CHART_COLORS[idx % CHART_COLORS.length],
      }
    })
    .sort((a, b) => b.primaryAmount - a.primaryAmount)

  // Standardized Scorecard Comparison Table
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
    makeRow('unpaidAr', 'Orders & Shop Activity', 'Unpaid Collectibles Added', (s) => s.unpaidArBalance, 'currency', false),
    makeRow('newCust', 'Orders & Shop Activity', 'New Customers Registered', (s) => s.newCustomersCount, 'number', true),
  ]

  return {
    granularity: config.granularity,
    primary,
    compare,
    overlaySeries,
    categoryComparison,
    scorecardRows,
    insights: buildInsights(primary, compare),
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
  lines.push([esc('Primary Period'), esc(report.primary.label), esc('Branch'), esc(report.primary.branchLabel)].join(','))
  if (report.compare) {
    lines.push([esc('Compare Period'), esc(report.compare.label), esc('Compare Branch'), esc(report.compare.branchLabel)].join(','))
  }
  lines.push('')

  // Section 1: Scorecard
  lines.push(esc('SECTION 1: PROFIT & PERFORMANCE SCORECARD'))
  lines.push(
    report.compare
      ? ['Group', 'Metric', report.primary.label, report.compare.label, 'Difference', '% Change'].map(esc).join(',')
      : ['Group', 'Metric', report.primary.label].map(esc).join(',')
  )
  for (const r of report.scorecardRows) {
    const vals = report.compare
      ? [
          r.group,
          r.label,
          r.primaryVal.toFixed(2),
          r.compareVal.toFixed(2),
          r.diff.toFixed(2),
          r.pctChange !== null ? `${r.pctChange}%` : '—',
        ]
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
      ? [
          row.slotLabel,
          row.primaryMoneyIn.toFixed(2),
          row.compareMoneyIn.toFixed(2),
          row.primaryCosts.toFixed(2),
          row.primaryProfit.toFixed(2),
          row.primaryOrders,
          row.compareOrders,
        ]
      : [
          row.slotLabel,
          pSlot.moneyIn.toFixed(2),
          pSlot.storeCosts.toFixed(2),
          pSlot.netProfit.toFixed(2),
          pSlot.bankDeposits.toFixed(2),
          pSlot.ownerDraws.toFixed(2),
          pSlot.ordersCount,
        ]
    lines.push(cols.map(esc).join(','))
  })

  lines.push('')
  lines.push(esc('SECTION 3: EXPENSE CATEGORY BREAKDOWN'))
  lines.push(['Category', 'Primary Amount', 'Compare Amount', 'Difference', '% of Store Costs'].map(esc).join(','))
  for (const cat of report.categoryComparison) {
    lines.push(
      [cat.category, cat.primaryAmount.toFixed(2), cat.compareAmount.toFixed(2), cat.diff.toFixed(2), `${cat.pctShare}%`]
        .map(esc)
        .join(',')
    )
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
