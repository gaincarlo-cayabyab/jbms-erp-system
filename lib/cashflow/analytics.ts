import type { CashAccount, CashReconciliation, CashTransaction, AccountingBucket } from '@/types/cash'
import type { Expense } from '@/types/financials'
import type { PayrollRecord } from '@/types/payroll'
import type { SalesOrder, OrderLineItem } from '@/types/sales'
import { classifyPosProductBucket } from './csv-importer'

export type PeriodMode = 'month' | 'last_3_months' | 'last_6_months' | 'all_time' | 'custom'

export interface AnalyticsFilter {
  branchId: string // 'all' | 'dagupan_main' | 'manila_branch'
  periodMode: PeriodMode
  selectedMonth: string // 'YYYY-MM'
  customStart?: string  // 'YYYY-MM-DD'
  customEnd?: string    // 'YYYY-MM-DD'
}

export interface MonthlyCashflowAnalytics {
  periodLabel: string
  monthOptions: { value: string; label: string }[]
  kpis: {
    storeRevenue: number
    posCashRevenue: number
    arCollections: number
    trueOperatingOutflows: number
    netOperatingProfit: number
    operatingMarginPct: number
    bankDepositsOut: number
    bankWithdrawalsIn: number
    bankNetOut: number
    ownerDraws: number
    accountsReceivable: number
    unpaidOrderCount: number
    totalLiquidCash: number
    dagupanDrawerBalance: number
    validOrderCount: number
    avgTicket: number
    momRevenueDeltaPct: number | null
    momProfitDeltaPct: number | null
  }
  waterfallData: Array<{
    name: string
    amount: number
    displayValue: number
    offset: number
    barSize: number
    fill: string
    isSummary?: boolean
  }>
  dailySeries: Array<{
    date: string
    dayLabel: string
    inflows: number
    operatingOutflows: number
    bankDepositsOut: number
    ownerDraws: number
    netOperating: number
    runningCash: number
  }>
  monthlyTrendSeries: Array<{
    month: string
    label: string
    revenue: number
    operatingExpenses: number
    netOperatingProfit: number
    ownerDraws: number
    bankNetOut: number
  }>
  expenseBreakdown: Array<{
    category: string
    amount: number
    count: number
    pct: number
    fill: string
  }>
  salesMixData: Array<{
    name: string
    amount: number
    count: number
    pct: number
    fill: string
  }>
  hourlyData: Array<{
    hour: string
    amount: number
    count: number
  }>
  weekdayData: Array<{
    day: string
    amount: number
    count: number
  }>
  containerLiquidityData: Array<{
    typeLabel: string
    dagupan: number
    manila: number
    total: number
  }>
  arAgingData: Array<{
    bucket: string
    amount: number
    count: number
    fill: string
  }>
  unpaidOrders: SalesOrder[]
  shiftVarianceData: Array<{
    date: string
    label: string
    expected: number
    actual: number
    variance: number
    status: string
  }>
  paymentChannelData: Array<{
    channel: string
    amount: number
    count: number
    fill: string
  }>
  subcontractorLedger: Array<{
    payee: string
    amount: number
    count: number
    lastDate: string
  }>
  filteredTransactions: CashTransaction[]
  dailyZReadRows: Array<{
    date: string
    opening: number
    posIn: number
    otherIn: number
    operatingOut: number
    bankNet: number
    ownerDraw: number
    closing: number
    variance: number
  }>
}

const PALETTE = [
  '#4F46E5', '#0D9488', '#D97706', '#E11D48', '#2563EB',
  '#7C3AED', '#059669', '#EA580C', '#0284C7', '#9333EA',
]

function normalizeBranch(branch?: string | null): 'dagupan_main' | 'manila_branch' {
  if (!branch) return 'dagupan_main'
  return branch.toLowerCase().includes('manila') ? 'manila_branch' : 'dagupan_main'
}

function getBucket(tx: CashTransaction): AccountingBucket {
  if (tx.accounting_bucket) return tx.accounting_bucket
  if (tx.cash_categories?.accounting_bucket) return tx.cash_categories.accounting_bucket
  const cat = (tx.cash_categories?.category_name || '').toLowerCase()
  if (cat.includes('owner') || cat.includes('executive draw')) return 'owner_draw'
  if (
    tx.source_module === 'transfer' ||
    cat.includes('bdo bank deposit') ||
    cat.includes('vault') ||
    cat.includes('safe drop') ||
    cat.includes('float') ||
    cat.includes('overage') ||
    cat.includes('shortage') ||
    cat.includes('withdrawal')
  ) {
    return 'treasury_transfer'
  }
  return tx.flow_type === 'inflow' ? 'operating_inflow' : 'operating_outflow'
}

function monthKeyFromIso(iso?: string | null): string {
  if (!iso) return ''
  // Convert to Asia/Manila YYYY-MM cleanly
  const d = new Date(iso)
  if (isNaN(d.getTime())) return iso.slice(0, 7)
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(d)
  const y = parts.find((p) => p.type === 'year')?.value
  const m = parts.find((p) => p.type === 'month')?.value
  return y && m ? `${y}-${m}` : iso.slice(0, 7)
}

function dateKeyFromIso(iso?: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (isNaN(d.getTime())) return iso.slice(0, 10)
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d)
}

function hourFromIso(iso?: string | null): number {
  if (!iso) return 12
  const d = new Date(iso)
  if (isNaN(d.getTime())) return 12
  const h = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Manila',
    hour: '2-digit',
    hour12: false,
  }).format(d)
  return Number(h) % 24
}

function formatMonthLabel(ym: string): string {
  const [y, m] = ym.split('-').map(Number)
  if (!y || !m) return ym
  return new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'short', year: 'numeric' })
}

export function buildMonthlyCashflowAnalytics(params: {
  transactions: CashTransaction[]
  accounts: CashAccount[]
  reconciliations: CashReconciliation[]
  salesOrders: SalesOrder[]
  salesOrderItems?: OrderLineItem[]
  expenses?: Expense[]
  payrollRecords?: PayrollRecord[]
  filter: AnalyticsFilter
}): MonthlyCashflowAnalytics {
  const {
    transactions,
    accounts,
    reconciliations,
    salesOrders,
    expenses = [],
    payrollRecords = [],
    filter,
  } = params

  const branchMatch = (b?: string | null) =>
    filter.branchId === 'all' || normalizeBranch(b) === filter.branchId

  // Available months sorted desc
  const monthSet = new Set<string>()
  const nowMonth = monthKeyFromIso(new Date().toISOString())
  monthSet.add(nowMonth)
  transactions.forEach((t) => {
    const mk = monthKeyFromIso(t.created_at)
    if (mk) monthSet.add(mk)
  })
  salesOrders.forEach((o) => {
    const mk = monthKeyFromIso(o.created_at)
    if (mk) monthSet.add(mk)
  })
  const monthOptions = [...monthSet]
    .sort()
    .reverse()
    .map((m) => ({ value: m, label: formatMonthLabel(m) }))

  const inSelectedRange = (iso?: string | null): boolean => {
    const dk = dateKeyFromIso(iso)
    const mk = monthKeyFromIso(iso)
    if (!dk) return false
    if (filter.periodMode === 'all_time') return true
    if (filter.periodMode === 'month') return mk === filter.selectedMonth
    if (filter.periodMode === 'custom') {
      if (filter.customStart && dk < filter.customStart) return false
      if (filter.customEnd && dk > filter.customEnd) return false
      return true
    }
    const [sy, sm] = filter.selectedMonth.split('-').map(Number)
    const anchor = sy && sm ? new Date(sy, sm - 1, 1) : new Date()
    const monthsBack = filter.periodMode === 'last_3_months' ? 2 : 5
    const start = new Date(anchor.getFullYear(), anchor.getMonth() - monthsBack, 1)
    const startYm = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}`
    return mk >= startYm && mk <= filter.selectedMonth
  }

  const branchTxs = transactions.filter((t) => t.status === 'completed' && branchMatch(t.branch_id))
  const branchOrders = salesOrders.filter(
    (o) => branchMatch(o.branch) && o.order_type !== 'quotation' && o.order_status !== 'Cancelled'
  )
  const branchRecs = reconciliations.filter((r) => branchMatch(r.branch_id))
  const branchAccounts = accounts.filter((a) => !a.is_archived && branchMatch(a.branch_id))

  const periodTxs = branchTxs.filter((t) => inSelectedRange(t.created_at))
  const periodOrders = branchOrders.filter((o) => inSelectedRange(o.created_at))
  const periodRecs = branchRecs.filter((r) => inSelectedRange(r.shift_opened_at))

  // Compute Core Cashflow Buckets from Cash Transactions + Non-Mirrored Expenses/Payroll
  let posCashRevenue = 0
  let arCollections = 0
  let otherOperatingIn = 0
  let trueOperatingOutflows = 0
  let bankDepositsOut = 0
  let bankWithdrawalsIn = 0
  let ownerDraws = 0
  let reversalsVarianceNet = 0

  const expenseCatMap = new Map<string, { amount: number; count: number }>()
  const subMap = new Map<string, { amount: number; count: number; lastDate: string }>()
  const txRefs = new Set<string>()
  const txOrderIds = new Set<string>()

  for (const tx of periodTxs) {
    if (tx.reference_no) txRefs.add(tx.reference_no)
    if (tx.sales_order_id) txOrderIds.add(tx.sales_order_id)
    const amt = Number(tx.amount) || 0
    const bucket = getBucket(tx)
    const catName = tx.cash_categories?.category_name || 'Other'

    if (bucket === 'operating_inflow') {
      if (tx.source_module === 'pos' || catName === 'POS Retail Sales') {
        posCashRevenue += amt
      } else if (tx.source_module === 'sales' || catName.includes('Receivable')) {
        arCollections += amt
      } else {
        otherOperatingIn += amt
      }
    } else if (bucket === 'operating_outflow') {
      trueOperatingOutflows += amt
      const curr = expenseCatMap.get(catName) || { amount: 0, count: 0 }
      curr.amount += amt
      curr.count += 1
      expenseCatMap.set(catName, curr)

      if (catName.includes('Subcontractor') || catName.includes('Sewer')) {
        const payee = tx.staff_name || tx.payee_or_payer || 'Sewer'
        const prev = subMap.get(payee) || { amount: 0, count: 0, lastDate: dateKeyFromIso(tx.created_at) }
        prev.amount += amt
        prev.count += 1
        const dk = dateKeyFromIso(tx.created_at)
        if (dk > prev.lastDate) prev.lastDate = dk
        subMap.set(payee, prev)
      }
    } else if (bucket === 'owner_draw') {
      ownerDraws += amt
    } else if (bucket === 'treasury_transfer') {
      if (catName.includes('Deposit') || (tx.flow_type === 'outflow' && catName.includes('Transfer Out'))) {
        bankDepositsOut += amt
      } else if (catName.includes('Withdrawal') || catName.includes('Injection') || (tx.flow_type === 'inflow' && catName.includes('Float'))) {
        bankWithdrawalsIn += amt
      } else {
        reversalsVarianceNet += tx.flow_type === 'inflow' ? amt : -amt
      }
    }
  }

  // Merge un-mirrored expenses (where reference_no wasn't already mirrored into cash_transactions)
  for (const exp of expenses) {
    if (!branchMatch(exp.branch)) continue
    if (!inSelectedRange(exp.date || exp.created_at)) continue
    if (exp.reference_no && txRefs.has(exp.reference_no)) continue
    const amt = Number(exp.amount) || 0
    if (amt <= 0) continue
    trueOperatingOutflows += amt
    const cat = exp.category || 'Utilities & OpEx'
    const curr = expenseCatMap.get(cat) || { amount: 0, count: 0 }
    curr.amount += amt
    curr.count += 1
    expenseCatMap.set(cat, curr)
  }

  // Merge paid payroll records not already mirrored in cash_transactions
  for (const pr of payrollRecords) {
    if (pr.status !== 'Paid') continue
    if (!branchMatch(pr.branch)) continue
    const dStr = pr.payment_date || pr.created_at
    if (!inSelectedRange(dStr)) continue
    const hasMirror = periodTxs.some(
      (t) => t.source_module === 'payroll' && Math.abs(Number(t.amount) - Number(pr.total_net_pay)) < 0.5 && dateKeyFromIso(t.created_at) === dateKeyFromIso(dStr)
    )
    if (hasMirror) continue
    const amt = Number(pr.total_net_pay) || 0
    if (amt <= 0) continue
    trueOperatingOutflows += amt
    const curr = expenseCatMap.get('Payroll Payout') || { amount: 0, count: 0 }
    curr.amount += amt
    curr.count += 1
    expenseCatMap.set('Payroll Payout', curr)
  }

  // Also include paid sales_orders that didn't emit a cash_transaction
  let extraOrderRev = 0
  for (const ord of periodOrders) {
    if (txOrderIds.has(ord.id) || (ord.order_number && txRefs.has(ord.order_number))) continue
    if (ord.payment_status === 'Paid') extraOrderRev += Number(ord.total_amount) || 0
    else if (ord.payment_status === 'Partial') extraOrderRev += Number(ord.amount_paid) || 0
  }

  const storeRevenue = posCashRevenue + arCollections + otherOperatingIn + extraOrderRev
  const netOperatingProfit = storeRevenue - trueOperatingOutflows
  const operatingMarginPct = storeRevenue > 0 ? (netOperatingProfit / storeRevenue) * 100 : 0
  const bankNetOut = bankDepositsOut - bankWithdrawalsIn

  // Unpaid AR across ALL active branch orders
  const unpaidOrders = branchOrders.filter(
    (o) => o.payment_status !== 'Paid' && (Number(o.balance_due) > 0 || Number(o.total_amount) > Number(o.amount_paid || 0))
  )
  const accountsReceivable = unpaidOrders.reduce((s, o) => {
    const due = o.balance_due !== undefined && o.balance_due !== null
      ? Number(o.balance_due)
      : Math.max(0, Number(o.total_amount) - Number(o.amount_paid || 0))
    return s + due
  }, 0)

  const totalLiquidCash = branchAccounts.reduce((s, a) => s + (Number(a.current_balance) || 0), 0)
  const dagupanDrawerBalance = accounts
    .filter((a) => !a.is_archived && a.branch_id === 'dagupan_main' && a.account_type === 'cash_drawer')
    .reduce((s, a) => s + (Number(a.current_balance) || 0), 0)

  // Daily Series & Running Balance
  const dailyMap = new Map<string, {
    inflows: number
    operatingOutflows: number
    bankDepositsOut: number
    bankWithdrawalsIn: number
    ownerDraws: number
    transfersNet: number
  }>()

  for (const tx of periodTxs) {
    const dk = dateKeyFromIso(tx.created_at)
    if (!dk) continue
    const row = dailyMap.get(dk) || {
      inflows: 0, operatingOutflows: 0, bankDepositsOut: 0, bankWithdrawalsIn: 0, ownerDraws: 0, transfersNet: 0,
    }
    const amt = Number(tx.amount) || 0
    const bucket = getBucket(tx)
    const cat = tx.cash_categories?.category_name || ''

    if (bucket === 'operating_inflow') {
      row.inflows += amt
    } else if (bucket === 'operating_outflow') {
      row.operatingOutflows += amt
    } else if (bucket === 'owner_draw') {
      row.ownerDraws += amt
    } else {
      row.transfersNet += tx.flow_type === 'inflow' ? amt : -amt
      if (cat.includes('Deposit')) row.bankDepositsOut += amt
      else if (cat.includes('Withdrawal')) row.bankWithdrawalsIn += amt
    }
    dailyMap.set(dk, row)
  }

  // Opening balance from first reconciliation in period or 0
  const sortedRecs = [...periodRecs].sort((a, b) => a.shift_opened_at.localeCompare(b.shift_opened_at))
  const openingCash = sortedRecs.length > 0 ? Number(sortedRecs[0].opening_balance) || 0 : 0

  let runningCash = openingCash
  const sortedDates = [...dailyMap.keys()].sort()
  const dailySeries: MonthlyCashflowAnalytics['dailySeries'] = []
  const dailyZReadRows: MonthlyCashflowAnalytics['dailyZReadRows'] = []
  const recByDate = new Map(sortedRecs.map((r) => [dateKeyFromIso(r.shift_opened_at), r]))

  for (const dk of sortedDates) {
    const row = dailyMap.get(dk)!
    const rec = recByDate.get(dk)
    const netOp = row.inflows - row.operatingOutflows
    runningCash += row.inflows - row.operatingOutflows - row.ownerDraws + row.transfersNet

    const [, m, d] = dk.split('-')
    dailySeries.push({
      date: dk,
      dayLabel: `${Number(m)}/${Number(d)}`,
      inflows: Number(row.inflows.toFixed(2)),
      operatingOutflows: Number(row.operatingOutflows.toFixed(2)),
      bankDepositsOut: Number(row.bankDepositsOut.toFixed(2)),
      ownerDraws: Number(row.ownerDraws.toFixed(2)),
      netOperating: Number(netOp.toFixed(2)),
      runningCash: Number((rec ? Number(rec.actual_amount) : runningCash).toFixed(2)),
    })

    dailyZReadRows.push({
      date: dk,
      opening: rec ? Number(rec.opening_balance) : 0,
      posIn: Number(row.inflows.toFixed(2)),
      otherIn: Number(row.bankWithdrawalsIn.toFixed(2)),
      operatingOut: Number(row.operatingOutflows.toFixed(2)),
      bankNet: Number((row.bankDepositsOut - row.bankWithdrawalsIn).toFixed(2)),
      ownerDraw: Number(row.ownerDraws.toFixed(2)),
      closing: Number((rec ? Number(rec.actual_amount) : runningCash).toFixed(2)),
      variance: rec ? Number(rec.variance || (Number(rec.actual_amount) - Number(rec.expected_amount))) : 0,
    })
  }

  // Monthly Trend Series (All months across branchTxs)
  const monthlyMap = new Map<string, { revenue: number; opex: number; ownerDraws: number; bankNet: number }>()
  for (const tx of branchTxs) {
    const mk = monthKeyFromIso(tx.created_at)
    if (!mk) continue
    const row = monthlyMap.get(mk) || { revenue: 0, opex: 0, ownerDraws: 0, bankNet: 0 }
    const amt = Number(tx.amount) || 0
    const b = getBucket(tx)
    const cat = tx.cash_categories?.category_name || ''
    if (b === 'operating_inflow') row.revenue += amt
    else if (b === 'operating_outflow') row.opex += amt
    else if (b === 'owner_draw') row.ownerDraws += amt
    else if (cat.includes('Deposit')) row.bankNet += amt
    else if (cat.includes('Withdrawal')) row.bankNet -= amt
    monthlyMap.set(mk, row)
  }

  const monthlyTrendSeries = [...monthlyMap.keys()]
    .sort()
    .slice(-12)
    .map((m) => {
      const r = monthlyMap.get(m)!
      return {
        month: m,
        label: formatMonthLabel(m),
        revenue: Number(r.revenue.toFixed(2)),
        operatingExpenses: Number(r.opex.toFixed(2)),
        netOperatingProfit: Number((r.revenue - r.opex).toFixed(2)),
        ownerDraws: Number(r.ownerDraws.toFixed(2)),
        bankNetOut: Number(r.bankNet.toFixed(2)),
      }
    })

  // MoM comparison for selected month
  let momRevenueDeltaPct: number | null = null
  let momProfitDeltaPct: number | null = null
  if (filter.periodMode === 'month') {
    const idx = monthlyTrendSeries.findIndex((m) => m.month === filter.selectedMonth)
    if (idx > 0) {
      const prev = monthlyTrendSeries[idx - 1]
      const curr = monthlyTrendSeries[idx]
      if (prev.revenue > 0) momRevenueDeltaPct = ((curr.revenue - prev.revenue) / prev.revenue) * 100
      if (Math.abs(prev.netOperatingProfit) > 0) {
        momProfitDeltaPct = ((curr.netOperatingProfit - prev.netOperatingProfit) / Math.abs(prev.netOperatingProfit)) * 100
      }
    }
  }

  // Waterfall Bridge Chart (Floating stacked bar offset + barSize)
  const payrollGroup =
    (expenseCatMap.get('Staff Cash Advance / Payroll')?.amount || 0) +
    (expenseCatMap.get('Payroll Payout')?.amount || 0) +
    (expenseCatMap.get('Staff Performance Incentive')?.amount || 0)
  const sewerVendorGroup =
    (expenseCatMap.get('Subcontractor / Sewer Payout')?.amount || 0) +
    (expenseCatMap.get('Vendor/Supplier Settlement')?.amount || 0) +
    (expenseCatMap.get('Parcel COD Supplier Delivery')?.amount || 0)
  const shippingTransportGroup =
    (expenseCatMap.get('Courier & Shipping Dispatch')?.amount || 0) +
    (expenseCatMap.get('Transportation & Store Errands')?.amount || 0)
  const suppliesOpsGroup = Math.max(
    0,
    trueOperatingOutflows - payrollGroup - sewerVendorGroup - shippingTransportGroup
  )

  const waterfallRaw: Array<{ name: string; delta: number; isSummary?: boolean; fill: string }> = [
    { name: 'Opening', delta: openingCash, isSummary: true, fill: '#64748B' },
    { name: '+ POS Sales', delta: posCashRevenue + extraOrderRev, fill: '#10B981' },
    ...(arCollections + otherOperatingIn > 0
      ? [{ name: '+ AR / Other In', delta: arCollections + otherOperatingIn, fill: '#14B8A6' }]
      : []),
    { name: '- Payroll & Inc.', delta: -payrollGroup, fill: '#F43F5E' },
    ...(sewerVendorGroup > 0 ? [{ name: '- Sewers / PO', delta: -sewerVendorGroup, fill: '#F97316' }] : []),
    ...(shippingTransportGroup > 0 ? [{ name: '- Shipping / SF', delta: -shippingTransportGroup, fill: '#F59E0B' }] : []),
    ...(suppliesOpsGroup > 0 ? [{ name: '- Supplies / Ops', delta: -suppliesOpsGroup, fill: '#EC4899' }] : []),
    { name: '= Store Surplus', delta: 0, isSummary: true, fill: '#4F46E5' },
    ...(bankNetOut !== 0 ? [{ name: bankNetOut > 0 ? '- Net to BDO' : '+ From BDO', delta: -bankNetOut, fill: '#3B82F6' }] : []),
    ...(ownerDraws > 0 ? [{ name: '- Owner Draws', delta: -ownerDraws, fill: '#8B5CF6' }] : []),
    ...(reversalsVarianceNet !== 0 ? [{ name: 'Sync / Var', delta: reversalsVarianceNet, fill: '#94A3B8' }] : []),
    { name: 'Closing Cash', delta: 0, isSummary: true, fill: '#0F172A' },
  ]

  let wfCursor = 0
  const waterfallData = waterfallRaw.map((step, i) => {
    if (step.isSummary) {
      if (i === 0) {
        wfCursor = step.delta
        return { name: step.name, amount: step.delta, displayValue: step.delta, offset: 0, barSize: Math.max(0, step.delta), fill: step.fill, isSummary: true }
      }
      return {
        name: step.name,
        amount: wfCursor,
        displayValue: wfCursor,
        offset: 0,
        barSize: Math.max(0, wfCursor),
        fill: step.fill,
        isSummary: true,
      }
    }
    const prev = wfCursor
    const next = prev + step.delta
    wfCursor = next
    const offset = Math.max(0, Math.min(prev, next))
    const barSize = Math.abs(step.delta)
    return {
      name: step.name,
      amount: step.delta,
      displayValue: next,
      offset,
      barSize,
      fill: step.fill,
      isSummary: false,
    }
  })

  // Expense breakdown sorted desc (all categories!)
  const expenseBreakdown = [...expenseCatMap.entries()]
    .sort((a, b) => b[1].amount - a[1].amount)
    .map(([category, info], i) => ({
      category,
      amount: Number(info.amount.toFixed(2)),
      count: info.count,
      pct: trueOperatingOutflows > 0 ? (info.amount / trueOperatingOutflows) * 100 : 0,
      fill: PALETTE[i % PALETTE.length],
    }))

  // POS Sales Mix by product category
  const mixBuckets: Record<string, { label: string; amount: number; count: number; fill: string }> = {
    polydex_fabrics: { label: 'Polydex & Fabrics', amount: 0, count: 0, fill: '#4F46E5' },
    apparel: { label: 'Apparel & Jerseys', amount: 0, count: 0, fill: '#10B981' },
    kyo_vinyl_tarps: { label: 'KYO / PPF / Vinyl', amount: 0, count: 0, fill: '#F59E0B' },
    sublimation_supplies: { label: 'Sublimation Supplies', amount: 0, count: 0, fill: '#06B6D4' },
    downpayment_balance: { label: 'Downpayments / DP', amount: 0, count: 0, fill: '#8B5CF6' },
    other: { label: 'Other Sales', amount: 0, count: 0, fill: '#64748B' },
  }
  for (const ord of periodOrders) {
    const labelText = ord.customer_notes || ord.recipient_name || ord.items?.[0]?.item_name || ''
    const cls = classifyPosProductBucket(labelText)
    const key = ord.payment_status === 'Partial' ? 'downpayment_balance' : cls.productBucket
    const amt = Number(ord.amount_paid ?? ord.total_amount) || 0
    mixBuckets[key].amount += amt
    mixBuckets[key].count += 1
  }
  const mixTotal = Object.values(mixBuckets).reduce((s, b) => s + b.amount, 0)
  const salesMixData = Object.values(mixBuckets)
    .filter((b) => b.amount > 0)
    .sort((a, b) => b.amount - a.amount)
    .map((b) => ({
      name: b.label,
      amount: Number(b.amount.toFixed(2)),
      count: b.count,
      pct: mixTotal > 0 ? (b.amount / mixTotal) * 100 : 0,
      fill: b.fill,
    }))

  // Hourly & Weekday Sales Distribution
  const hourMap = new Map<number, { amount: number; count: number }>()
  for (let h = 8; h <= 20; h++) hourMap.set(h, { amount: 0, count: 0 })
  const weekdayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  const dowOrder = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
  const dowMap = new Map<string, { amount: number; count: number }>(
    dowOrder.map((d) => [d, { amount: 0, count: 0 }])
  )

  for (const ord of periodOrders) {
    const amt = Number(ord.amount_paid ?? ord.total_amount) || 0
    const hr = hourFromIso(ord.created_at)
    const clamped = Math.min(20, Math.max(8, hr))
    const hb = hourMap.get(clamped)!
    hb.amount += amt
    hb.count += 1

    const dt = new Date(ord.created_at)
    if (!isNaN(dt.getTime())) {
      const dow = weekdayNames[dt.getDay()]
      const db = dowMap.get(dow)!
      db.amount += amt
      db.count += 1
    }
  }

  const hourlyData = [...hourMap.entries()].map(([h, v]) => ({
    hour: `${h > 12 ? h - 12 : h}${h >= 12 ? 'PM' : 'AM'}`,
    amount: Number(v.amount.toFixed(2)),
    count: v.count,
  }))

  const weekdayData = dowOrder.map((day) => ({
    day,
    amount: Number(dowMap.get(day)!.amount.toFixed(2)),
    count: dowMap.get(day)!.count,
  }))

  // Container Liquidity by Type & Branch
  const containerGroups: Record<string, { typeLabel: string; dagupan: number; manila: number }> = {
    cash_drawer: { typeLabel: 'POS Drawers', dagupan: 0, manila: 0 },
    manager_safe: { typeLabel: 'Manager Safes', dagupan: 0, manila: 0 },
    vault: { typeLabel: 'Main Vaults', dagupan: 0, manila: 0 },
    bank: { typeLabel: 'Bank Accounts', dagupan: 0, manila: 0 },
    ewallet: { typeLabel: 'GCash / E-Wallet', dagupan: 0, manila: 0 },
    petty_cash: { typeLabel: 'Petty Cash', dagupan: 0, manila: 0 },
  }
  for (const acc of branchAccounts) {
    const bal = Number(acc.current_balance) || 0
    const key =
      acc.account_type === 'bank_checking' || acc.account_type === 'bank_savings'
        ? 'bank'
        : containerGroups[acc.account_type]
        ? acc.account_type
        : 'petty_cash'
    if (acc.branch_id === 'manila_branch') containerGroups[key].manila += bal
    else containerGroups[key].dagupan += bal
  }
  const containerLiquidityData = Object.values(containerGroups).map((g) => ({
    typeLabel: g.typeLabel,
    dagupan: Number(g.dagupan.toFixed(2)),
    manila: Number(g.manila.toFixed(2)),
    total: Number((g.dagupan + g.manila).toFixed(2)),
  }))

  // AR Aging
  const arBuckets = [
    { bucket: '0–7 Days', amount: 0, count: 0, fill: '#10B981' },
    { bucket: '8–14 Days', amount: 0, count: 0, fill: '#F59E0B' },
    { bucket: '15–30 Days', amount: 0, count: 0, fill: '#F97316' },
    { bucket: '30+ Days Overdue', amount: 0, count: 0, fill: '#E11D48' },
  ]
  const nowMs = Date.now()
  for (const ord of unpaidOrders) {
    const due = ord.balance_due !== undefined && ord.balance_due !== null
      ? Number(ord.balance_due)
      : Math.max(0, Number(ord.total_amount) - Number(ord.amount_paid || 0))
    const ageDays = Math.floor((nowMs - new Date(ord.created_at).getTime()) / (1000 * 60 * 60 * 24))
    const idx = ageDays <= 7 ? 0 : ageDays <= 14 ? 1 : ageDays <= 30 ? 2 : 3
    arBuckets[idx].amount += due
    arBuckets[idx].count += 1
  }

  // Shift Variance Series
  const shiftVarianceData = sortedRecs.map((r) => {
    const dk = dateKeyFromIso(r.shift_opened_at)
    const [, m, d] = dk.split('-')
    const exp = Number(r.expected_amount) || 0
    const act = Number(r.actual_amount) || 0
    return {
      date: dk,
      label: `${Number(m)}/${Number(d)}`,
      expected: Number(exp.toFixed(2)),
      actual: Number(act.toFixed(2)),
      variance: Number((act - exp).toFixed(2)),
      status: r.status || 'approved',
    }
  })

  // Payment Channels (operating inflows)
  const chMap: Record<string, { channel: string; amount: number; count: number; fill: string }> = {
    cash: { channel: 'Cash', amount: 0, count: 0, fill: '#10B981' },
    ewallet: { channel: 'GCash / E-Wallet', amount: 0, count: 0, fill: '#2563EB' },
    bank_transfer: { channel: 'Bank Transfer', amount: 0, count: 0, fill: '#4F46E5' },
    check: { channel: 'Check', amount: 0, count: 0, fill: '#F59E0B' },
  }
  for (const tx of periodTxs) {
    if (getBucket(tx) !== 'operating_inflow') continue
    const ch = chMap[tx.payment_method] || chMap.cash
    ch.amount += Number(tx.amount) || 0
    ch.count += 1
  }

  const subcontractorLedger = [...subMap.entries()]
    .sort((a, b) => b[1].amount - a[1].amount)
    .map(([payee, info]) => ({ payee, ...info }))

  const validOrderCount = periodOrders.length || periodTxs.filter((t) => getBucket(t) === 'operating_inflow').length

  return {
    periodLabel:
      filter.periodMode === 'month'
        ? formatMonthLabel(filter.selectedMonth)
        : filter.periodMode === 'all_time'
        ? 'All Time'
        : filter.periodMode === 'last_3_months'
        ? 'Last 3 Months'
        : filter.periodMode === 'last_6_months'
        ? 'Last 6 Months'
        : `${filter.customStart || '...'} to ${filter.customEnd || '...'}`,
    monthOptions,
    kpis: {
      storeRevenue: Number(storeRevenue.toFixed(2)),
      posCashRevenue: Number(posCashRevenue.toFixed(2)),
      arCollections: Number(arCollections.toFixed(2)),
      trueOperatingOutflows: Number(trueOperatingOutflows.toFixed(2)),
      netOperatingProfit: Number(netOperatingProfit.toFixed(2)),
      operatingMarginPct: Number(operatingMarginPct.toFixed(1)),
      bankDepositsOut: Number(bankDepositsOut.toFixed(2)),
      bankWithdrawalsIn: Number(bankWithdrawalsIn.toFixed(2)),
      bankNetOut: Number(bankNetOut.toFixed(2)),
      ownerDraws: Number(ownerDraws.toFixed(2)),
      accountsReceivable: Number(accountsReceivable.toFixed(2)),
      unpaidOrderCount: unpaidOrders.length,
      totalLiquidCash: Number(totalLiquidCash.toFixed(2)),
      dagupanDrawerBalance: Number(dagupanDrawerBalance.toFixed(2)),
      validOrderCount,
      avgTicket: validOrderCount > 0 ? Number((storeRevenue / validOrderCount).toFixed(2)) : 0,
      momRevenueDeltaPct,
      momProfitDeltaPct,
    },
    waterfallData,
    dailySeries,
    monthlyTrendSeries,
    expenseBreakdown,
    salesMixData,
    hourlyData,
    weekdayData,
    containerLiquidityData,
    arAgingData: arBuckets.map((b) => ({ ...b, amount: Number(b.amount.toFixed(2)) })),
    unpaidOrders,
    shiftVarianceData,
    paymentChannelData: Object.values(chMap).filter((c) => c.amount > 0),
    subcontractorLedger,
    filteredTransactions: periodTxs,
    dailyZReadRows,
  }
}
