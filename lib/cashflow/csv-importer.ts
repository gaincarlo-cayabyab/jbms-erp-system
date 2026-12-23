import type { AccountingBucket } from '@/types/cash'

export interface ParsedDrawerEntry {
  rowIndex: number
  date: string        // YYYY-MM-DD
  rawDate: string     // DD/MM/YYYY
  time: string        // HH:mm:ss
  isoTimestamp: string
  amount: number      // signed amount from CSV
  summary: string     // 'Cash In' | 'Cash Out'
  notes: string
  staff: string
  entryKind: 'opening_balance' | 'closing_balance' | 'transaction'
  categoryName: string
  accountingBucket: AccountingBucket
  flowType: 'inflow' | 'outflow'
  dispatchVehicle?: string | null
  extractedStaff?: string | null
  ownerPersonLabel?: string | null
  signCorrected?: boolean
  sourceModule: 'pos' | 'payroll' | 'procurement' | 'opex' | 'transfer' | 'manual' | 'sales'
}

export interface ParsedPosReceipt {
  rowIndex: number
  date: string        // YYYY-MM-DD
  rawDate: string     // DD/MM/YYYY
  time: string
  isoTimestamp: string
  receiptNo: string
  cashAmount: number
  summary: string
  voided: boolean
  isDownpayment: boolean
  productBucket:
    | 'polydex_fabrics'
    | 'apparel'
    | 'kyo_vinyl_tarps'
    | 'sublimation_supplies'
    | 'downpayment_balance'
    | 'other'
}

export interface DailyZReadSummary {
  date: string
  rawDate: string
  receiptCount: number
  voidedCount: number
  openingBalance: number
  hasOpening?: boolean
  hasClosing?: boolean
  posSales: number
  otherCashIn: number
  bankTransfersIn: number
  bankDepositsOut: number
  operatingOutflows: number
  ownerDraws: number
  reversalsAndVariance: number
  expectedEnding: number
  actualEnding: number
  variance: number
  staffLabel: string
}

export interface CancelledReversalPair {
  date: string
  firstNotes: string
  reverseNotes: string
  amount: number
  firstIsoTimestamp?: string
  firstFlowType?: 'inflow' | 'outflow'
  reverseIsoTimestamp?: string
  reverseFlowType?: 'inflow' | 'outflow'
  staff?: string
}

export interface ParsedCashCsvResult {
  dateRangeLabel: string
  drawerEntries: ParsedDrawerEntry[]
  posReceipts: ParsedPosReceipt[]
  dailySummaries: DailyZReadSummary[]
  cancelledReversals: CancelledReversalPair[]
  totals: {
    validReceiptsCount: number
    voidedReceiptsCount: number
    cancelledReversalPairsCount: number
    posSalesTotal: number
    otherCashInTotal: number
    operatingOutflowsTotal: number
    bankDepositsOutTotal: number
    bankWithdrawalsInTotal: number
    bankNetOutTotal: number
    ownerDrawsTotal: number
    netOperatingCashflow: number
    latestClosingBalance: number
  }
}

function parseCSVLine(line: string): string[] {
  const res: string[] = []
  let cur = ''
  let inQ = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (ch === '"') {
      if (inQ && line[i + 1] === '"') {
        cur += '"'
        i++
      } else {
        inQ = !inQ
      }
    } else if (ch === ',' && !inQ) {
      res.push(cur.trim())
      cur = ''
    } else {
      cur += ch
    }
  }
  res.push(cur.trim())
  return res
}

function toIsoDateAndTimestamp(datePart: string, timeStr: string): { date: string; time: string; isoTimestamp: string } {
  const segs = datePart.split('/').map((x) => x.padStart(2, '0'))
  let date: string
  if (segs[0]?.length === 4) {
    // YYYY/MM/DD
    const [yyyy, mm, dd] = segs
    date = `${yyyy}-${mm}-${dd}`
  } else {
    // DD/MM/YYYY
    const [dd, mm, yyyy] = segs
    date = `${yyyy}-${mm}-${dd}`
  }
  const parts = (timeStr || '08:00:00').split(':')
  const hh = (parts[0] || '08').padStart(2, '0')
  const mi = (parts[1] || '00').padStart(2, '0')
  const ss = (parts[2] || '00').padStart(2, '0')
  const time = `${hh}:${mi}:${ss}`
  return {
    date,
    time,
    isoTimestamp: `${date}T${time}+08:00`,
  }
}

function cleanStaffName(raw: string): string | null {
  const cleaned = raw
    .replace(/\(.*?\)/g, '')
    .replace(/13TH\s*MONTH(\s*PAY)?|FULL SALARY|PARTIAL SALARY|PARTIZL SALARY|PARTIAL PAYMENT TO|PAYMENT TO|SALARY|OVERTIME|PAYROLL|SAHOD|BONUS|ADVANCE|BUDGET|INCENTIVES?|LABOR|\bCA\b|\bOT\b|PAYMENT|SEWER/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  return cleaned || null
}

function resolveOwnerPersonLabel(n: string): string {
  if (/JYZXR/.test(n)) return 'JYZXR'
  if (/YAN\s*YAN|YANYZN|YANYAN/.test(n)) return 'Yanyan'
  if (/SIR\s*PAT(RICK)?/.test(n)) return 'Sir Patrick'
  if (/SIR\s*ARNE[LK]/.test(n)) return 'Sir Arnel'
  return 'Belinda Dee'
}

export function classifyDrawerEntry(notes: string, amount: number): {
  entryKind: ParsedDrawerEntry['entryKind']
  categoryName: string
  accountingBucket: AccountingBucket
  flowType: 'inflow' | 'outflow'
  dispatchVehicle?: string | null
  extractedStaff?: string | null
  ownerPersonLabel?: string | null
  signCorrected?: boolean
  sourceModule: ParsedDrawerEntry['sourceModule']
} {
  const n = (notes || '').toUpperCase().trim()
  const flowType: 'inflow' | 'outflow' = amount >= 0 ? 'inflow' : 'outflow'

  // Detect OPENING / BEGINNING BALANCE regardless of sign (cashiers occasionally click Cash Out by mistake!)
  if (
    /BEG[A-Z]*\s*(BAL|BZL|BAP|BL)|^BEGG?IN(N|J)?|^BEGINJ|OPENING\s*(BAL|FLOAT)?/.test(n) ||
    n === 'BEG BALANCE'
  ) {
    return {
      entryKind: 'opening_balance',
      categoryName: 'Register Change Float Addition',
      accountingBucket: 'treasury_transfer',
      flowType: 'inflow',
      signCorrected: amount < 0,
      sourceModule: 'manual',
    }
  }

  // Detect ENDING / CLOSING BALANCE regardless of sign (safety against clicking Cash In by mistake)
  if (/ENDING|END\s*BAL|BALACE|BALNCE|BALANCD|BAPANCE/.test(n) && !/GALANCE/.test(n)) {
    return {
      entryKind: 'closing_balance',
      categoryName: 'POS Cash Drawer Float Return',
      accountingBucket: 'treasury_transfer',
      flowType: 'outflow',
      signCorrected: amount > 0,
      sourceModule: 'manual',
    }
  }

  if (/^OVER\b|\bOVER\b|\bSHORT\b|SHORTAGE|ENDING\s*GALANCE/.test(n)) {
    return {
      entryKind: 'transaction',
      categoryName: amount >= 0 ? 'Cash Count Overage' : 'Cash Count Shortage / Reversal',
      accountingBucket: 'treasury_transfer',
      flowType,
      sourceModule: 'manual',
    }
  }

  if (/REVERS|WRONG\s*(INPUT|NAME|NMAE|ENTRY|AMOUNT)|^WRONG/.test(n)) {
    return {
      entryKind: 'transaction',
      categoryName: amount >= 0 ? 'Cash Count Overage' : 'Cash Count Shortage / Reversal',
      accountingBucket: 'treasury_transfer',
      flowType,
      sourceModule: 'manual',
    }
  }

  // Typo-tolerant bank deposit matching (handles DEPOSOIT, DEPO BDO, DEPOSITBDO, etc.)
  if (/(DEPOS[IO]+T|DEPO\s*BDO|BDO\s*DEP|DEPOSITBDO|DEPOSIT.*BPI|BANK\s*DEP)/.test(n) && amount < 0) {
    return {
      entryKind: 'transaction',
      categoryName: 'BDO Bank Deposit Out',
      accountingBucket: 'treasury_transfer',
      flowType: 'outflow',
      sourceModule: 'transfer',
    }
  }

  // Inter-branch transfers (Dagupan -> Manila) — treasury transfer, NOT Dagupan store loss
  if (/BUDGET\s*(TO\s*)?MANILA|PADALA\s*(SA\s*)?MANILA|MANILA\s*BUDGET/.test(n) && amount < 0) {
    return {
      entryKind: 'transaction',
      categoryName: 'Inter-Branch Transfer Out',
      accountingBucket: 'treasury_transfer',
      flowType: 'outflow',
      sourceModule: 'transfer',
    }
  }

  if (/WITHDRAW|WITHRAW|DOLLAR|FLOAT|ADD.*CASH|CASH.*ADD|CASH\s*FROM/.test(n) && amount > 0) {
    return {
      entryKind: 'transaction',
      categoryName: 'Bank / Vault Withdrawal In',
      accountingBucket: 'treasury_transfer',
      flowType: 'inflow',
      sourceModule: 'transfer',
    }
  }

  // Check sewer / subcontractor & incentives BEFORE executive/family name checks (e.g., "CA SEWER C/O SIR JERWIN", "PARTIAL SALARY SEWER C/O MAM BEL")
  if (/SUBCONTR|SEWER|PAYMENT TO (?!.*BDO)/.test(n) && amount < 0) {
    return {
      entryKind: 'transaction',
      categoryName: 'Subcontractor / Sewer Payout',
      accountingBucket: 'operating_outflow',
      flowType: 'outflow',
      extractedStaff: cleanStaffName(n),
      sourceModule: 'procurement',
    }
  }

  if (/INCENTIVE/.test(n) && amount < 0) {
    return {
      entryKind: 'transaction',
      categoryName: 'Staff Performance Incentive',
      accountingBucket: 'operating_outflow',
      flowType: 'outflow',
      extractedStaff: cleanStaffName(n),
      sourceModule: 'payroll',
    }
  }

  if (/SALARY|SALARIES|WAGE|LABOR|ADVANCE|\bCA\b|C\.A\.|\bOT\b|OVERTIME|13TH|BONUS|PAYROLL|SAHOD/.test(n) && amount < 0) {
    return {
      entryKind: 'transaction',
      categoryName: 'Staff Cash Advance / Payroll',
      accountingBucket: 'operating_outflow',
      flowType: 'outflow',
      extractedStaff: cleanStaffName(n),
      sourceModule: 'payroll',
    }
  }

  // Staff housing, tuition, bereavement aid & welfare (before owner/family names so e.g. "BOARDING LYCA C/O SIR JERWIN" stays OpEx)
  if (/BOARDING|TUITION|ABULOY|BEREAVE|TULONG/.test(n) && amount < 0) {
    return {
      entryKind: 'transaction',
      categoryName: 'Staff Housing & Benefits',
      accountingBucket: 'operating_outflow',
      flowType: 'outflow',
      sourceModule: 'opex',
    }
  }

  // Utilities (before family names when paid C/O family member)
  if (/ELECTRIC\s*BILL|WATER\s*BILL|PLDT|CONVERGE|WIFI|INTERNET|MERALCO|CENPELCO/.test(n) && amount < 0 && !/CASH\s*TO\s*SIR\s*ARNEL/.test(n)) {
    return {
      entryKind: 'transaction',
      categoryName: 'Utilities & OpEx',
      accountingBucket: 'operating_outflow',
      flowType: 'outflow',
      sourceModule: 'opex',
    }
  }

  // Vehicle & equipment loans / Tagalog "hulog"
  if (/TOYOTA\s*PAYMENT|GUANZON|\bHULOG\b|AMORT|INSTALLMENT|\bLOAN\b/.test(n) && amount < 0) {
    return {
      entryKind: 'transaction',
      categoryName: 'Vehicle & Loan Installments',
      accountingBucket: 'operating_outflow',
      flowType: 'outflow',
      sourceModule: 'opex',
    }
  }

  // Permits, taxes & government clearances
  if (/BARANGAY|\bBRGY\b|CLEARANCE|SKYCRANE|\bRPT\b|TAX\s*DEC|PERMIT|MAYOR|CEDULA|\bBIR\b|\bDTI\b/.test(n) && amount < 0) {
    return {
      entryKind: 'transaction',
      categoryName: 'Permits, Taxes & Fees',
      accountingBucket: 'operating_outflow',
      flowType: 'outflow',
      sourceModule: 'opex',
    }
  }

  // Reimbursements to Sir Jerwin (Production Manager — employee, NOT owner draw)
  if (/REIMBURSE\s*SIR\s*JERWIN/.test(n) && amount < 0) {
    return {
      entryKind: 'transaction',
      categoryName: 'Other Store Expenses',
      accountingBucket: 'operating_outflow',
      flowType: 'outflow',
      sourceModule: 'opex',
    }
  }

  // Check courier/shipping & fuel BEFORE owner/family names so e.g. "SF LBC ... C/O JYZXR" or "DIESEL YANYAN HILUX" stay OpEx
  if (/\bSF\b|\bSR\b|BUDGET\s*DELIVER|JNT|J&T|LALAMOVE|VICTORY|FIVESTAR|FIVE\s*STAR|LBC|RIDER|SHIPPING|GRAB|FLASH|NINJA|SOLID|BUS\s|TERMINAL|CARGO|PANDAS/.test(n) && amount < 0 && !/GAS/.test(n)) {
    let vehicle: string = 'courier'
    if (/VICTORY|FIVESTAR|FIVE\s*STAR|SOLID|BUS|TERMINAL/.test(n)) vehicle = 'bus'
    else if (/LALAMOVE|GRAB|RIDER|PANDAS/.test(n)) vehicle = 'motorcycle'
    else if (/CARGO|TRUCK/.test(n)) vehicle = 'truck'
    return {
      entryKind: 'transaction',
      categoryName: 'Courier & Shipping Dispatch',
      accountingBucket: 'operating_outflow',
      flowType: 'outflow',
      dispatchVehicle: vehicle,
      sourceModule: 'opex',
    }
  }

  if (/GAS|DIESEL|FUEL|TRICYCLE|CLICK|MOTOR|FARE|PAMASAHE|TOLL|PARKING/.test(n) && amount < 0) {
    const vehicle = /CLICK|MOTOR|GAS/.test(n) ? 'motorcycle' : null
    return {
      entryKind: 'transaction',
      categoryName: 'Transportation & Store Errands',
      accountingBucket: 'operating_outflow',
      flowType: 'outflow',
      dispatchVehicle: vehicle,
      sourceModule: 'opex',
    }
  }

  // Customer refunds / credit note payouts
  if (/REFUND|CREDIT\s*NOTE|PAYMENT\s*MILSON\s*TSOG/.test(n) && amount < 0) {
    return {
      entryKind: 'transaction',
      categoryName: 'Customer Refunds & Credits',
      accountingBucket: 'operating_outflow',
      flowType: 'outflow',
      sourceModule: 'sales',
    }
  }

  // Owner & related personal draws (Belinda Dee, Yanyan, JYZXR, Sir Patrick, Sir Arnel)
  // NOTE: Sir Jerwin is Production Manager and JYJY is unidentified — both excluded from Owner Draw.
  if (
    amount < 0 &&
    (/^BD$|MAM\s*(B?EL|BDL|EL)|MAAM\s*BEL|MA\'AM\s*BEL|MAMM\s*BEL|BELINDA|SIR\s*ARNE[LK]|SIR\s*PAT(RICK)?|JYZXR|PARCEL|TUBOS\s*ALAHAS|CASH\s*TO\s*(?:.*?\bAND\s+)?(YAN\s*YAN|YANYZN|YANYAN|JYZXR)|(?:LOAD|CREDIT|GROOMING|GROOM|MEDICAL\s*EQUIPMENT).*(YAN\s*YAN|YANYZN|YANYAN|JYZXR|MOOSE|CARAMEL|CRYSTAL)/.test(n))
  ) {
    return {
      entryKind: 'transaction',
      categoryName: 'Owner / Executive Draw',
      accountingBucket: 'owner_draw',
      flowType: 'outflow',
      ownerPersonLabel: resolveOwnerPersonLabel(n),
      sourceModule: 'manual',
    }
  }

  // Tagalog + English food, groceries & staff meals
  if (/MEAL|FOOD|MERIENDA|LUNCH|DINNER|SNACK|WATER|COFFEE|DRINK|ICE|ALMU|KAPE|PANCIT|PANSIT|JOLLIBEE|MCDO|PANDESAL|BREAD|TINAPAY|PALAMAN|PORK|BABOY|BAKA|ISDA|KAMATIS|WILKINS|MINERAL|ALLOWANCE|TUYO|GULAY|LIEMPO|MANOK|CHICKEN|KARE|CHEESE|\bEGG\b|BIGAS|RICE|ULAM|MANTIKA|PAMALENGKE|PALENGKE|REKADO|GINILING|EGADO|KALDERETA|LITSON|SPAGHETTI|COKE|CAKE|\bMEAT\b|PRITONG/.test(n) && amount < 0) {
    return {
      entryKind: 'transaction',
      categoryName: 'Staff Meal & Emergency Allowance',
      accountingBucket: 'operating_outflow',
      flowType: 'outflow',
      sourceModule: 'opex',
    }
  }

  // Direct raw materials & resell stock
  if (/GARTER|POLOSHIRT|TROLLY\s*BAG|POLYDEX|FABRIC\s*ROLL/.test(n) && amount < 0) {
    return {
      entryKind: 'transaction',
      categoryName: 'Raw Materials & Direct Stock',
      accountingBucket: 'operating_outflow',
      flowType: 'outflow',
      sourceModule: 'procurement',
    }
  }

  // Repairs, tools, hardware & equipment (incl. Tagalog "gunting", "pa-ayos", "bombilya")
  if (/SCISSOR|GUNTING|TOLDA|CAPACITOR|SOLAR\s*LIGHT|KEYBOARD|REPAIR|PRINTER\s*PART|PA-?AYOS|BULB|BOMBILYA|WIRE|SWITCH|SOCKET/.test(n) && amount < 0) {
    return {
      entryKind: 'transaction',
      categoryName: 'Repairs, Tools & Equipment',
      accountingBucket: 'operating_outflow',
      flowType: 'outflow',
      sourceModule: 'opex',
    }
  }

  if (amount > 0) {
    return {
      entryKind: 'transaction',
      categoryName: 'Miscellaneous Inflow',
      accountingBucket: 'operating_inflow',
      flowType: 'inflow',
      sourceModule: 'manual',
    }
  }

  return {
    entryKind: 'transaction',
    categoryName: /TAPE|DOUBLE\s*SIDED|CLIPBOARD|OIL|NEEDLE|THREAD|BAG|BOOKLET|RESIBO|CLEAN|PAPER|FUSE|PRESSURE FOOT|DESPENSER|ZIPPER|PLASTIC|P!ASTIC|FILON|FABRIC|DECOR/.test(n)
      ? 'Store & Office Supplies'
      : 'Other Store Expenses',
    accountingBucket: 'operating_outflow',
    flowType: 'outflow',
    sourceModule: 'opex',
  }
}

export function classifyPosProductBucket(summary: string): {
  isDownpayment: boolean
  productBucket: ParsedPosReceipt['productBucket']
} {
  const t = (summary || '').toUpperCase()
  const isDownpayment = /\bDP\b|DOWN|BAL\b|BALANCE|PARTIAL/.test(t)
  if (isDownpayment) return { isDownpayment: true, productBucket: 'downpayment_balance' }
  if (/POLYDEX|JPOLYDEX|YONEX|LINING|TZFFETTA|TAFFETA|MESH|COTTON|FAB|CANVAS|LACOS|ROLL|KG/.test(t)) {
    return { isDownpayment: false, productBucket: 'polydex_fabrics' }
  }
  if (/KYO|PPF|VINYL|TARP|STICKER/.test(t)) {
    return { isDownpayment: false, productBucket: 'kyo_vinyl_tarps' }
  }
  if (/SUBLI|MUG|PAPER|INK|HEAT|TAPE|QUAFF/.test(t)) {
    return { isDownpayment: false, productBucket: 'sublimation_supplies' }
  }
  if (/SHIRT|TSHIRT|SANDO|SHORT|UPPER|JERSEY|CAP|JACKET|HOODIE|UNIFORM|DRIFIT/.test(t)) {
    return { isDownpayment: false, productBucket: 'apparel' }
  }
  return { isDownpayment: false, productBucket: 'other' }
}

export function parsePosCashCsv(rawCsv: string): ParsedCashCsvResult {
  const clean = rawCsv.replace(/^\uFEFF/, '')
  const lines = clean.split(/\r?\n/).filter((l) => l.trim().length > 0)
  const firstCols = lines.length > 0 ? parseCSVLine(lines[0]) : []
  const firstLine = (firstCols[0] || '').trim()
  const dateRangeLabel = /\d{2}\/\d{2}\/\d{4}/.test(firstLine) ? firstLine : 'CSV Export'

  // Extract single-day fallback date (e.g., "Thursday 17/12/2026" or "17/12/2026 ~ 17/12/2026")
  const singleDateMatch = firstLine.match(/(\d{2}\/\d{2}\/\d{4})/)
  const fallbackSingleRawDate = singleDateMatch ? singleDateMatch[1] : null

  const drawerEntries: ParsedDrawerEntry[] = []
  const posReceipts: ParsedPosReceipt[] = []
  let mode: 0 | 1 | 2 = 0
  let hasDateCol = true

  for (let i = 0; i < lines.length; i++) {
    const cols = parseCSVLine(lines[i])
    const c0 = (cols[0] || '').trim()
    const c1 = (cols[1] || '').trim()
    const c2 = (cols[2] || '').trim()

    if (c0 === 'Date' && c2 === 'Amount') {
      mode = 1
      hasDateCol = true
      continue
    }
    if (c0 === 'Time' && c1 === 'Amount') {
      mode = 1
      hasDateCol = false
      continue
    }
    if (c0 === 'Date' && c2 === 'Receipt No.') {
      mode = 2
      hasDateCol = true
      continue
    }
    if (c0 === 'Time' && c1 === 'Receipt No.') {
      mode = 2
      hasDateCol = false
      continue
    }

    let rawDate = ''
    let rawTime = ''
    let offset = 0

    if (hasDateCol) {
      if (!c0 || !/^(\d{2}\/\d{2}\/\d{4}|\d{4}\/\d{2}\/\d{2})$/.test(c0)) continue
      rawDate = c0
      rawTime = c1
      offset = 0
    } else {
      if (!fallbackSingleRawDate || !/^\d{2}:\d{2}:\d{2}$/.test(c0)) continue
      rawDate = fallbackSingleRawDate
      rawTime = c0
      offset = -1
    }

    if (mode === 1) {
      const { date, time, isoTimestamp } = toIsoDateAndTimestamp(rawDate, rawTime)
      const amount = parseFloat((cols[2 + offset] || '0').replace(/[₱,\s"]/g, '')) || 0
      const summary = cols[3 + offset] || (amount >= 0 ? 'Cash In' : 'Cash Out')
      const notes = cols[4 + offset] || ''
      const staff = cols[5 + offset] || 'Cashier'
      const cls = classifyDrawerEntry(notes, amount)
      drawerEntries.push({
        rowIndex: i + 1,
        date,
        rawDate,
        time,
        isoTimestamp,
        amount,
        summary,
        notes,
        staff,
        ...cls,
      })
    } else if (mode === 2) {
      const { date, time, isoTimestamp } = toIsoDateAndTimestamp(rawDate, rawTime)
      const receiptNo = cols[2 + offset] || `RCPT-${i + 1}`
      const cashAmount = parseFloat((cols[3 + offset] || '0').replace(/[₱,\s"]/g, '')) || 0
      const summary = cols[4 + offset] || 'Counter Sale'
      const voided = (cols[5 + offset] || '').toUpperCase() === 'TRUE'
      const cls = classifyPosProductBucket(summary)
      posReceipts.push({
        rowIndex: i + 1,
        date,
        rawDate,
        time,
        isoTimestamp,
        receiptNo,
        cashAmount,
        summary,
        voided,
        ...cls,
      })
    }
  }

  // Sort drawer entries chronologically & cancel same-day REVERSE pairs (e.g., Dec 1 dup openings & Dec 10 ending balance reversal)
  drawerEntries.sort((a, b) => Date.parse(a.isoTimestamp) - Date.parse(b.isoTimestamp))
  const droppedDrawerIndices = new Set<number>()
  const cancelledReversals: CancelledReversalPair[] = []
  for (let i = 0; i < drawerEntries.length; i++) {
    if (droppedDrawerIndices.has(i)) continue
    const r = drawerEntries[i]
    if (!/\bREVERSE\b|\bREVERSAL\b/i.test(r.notes || '')) continue
    for (let j = i - 1; j >= 0; j--) {
      if (droppedDrawerIndices.has(j)) continue
      const prev = drawerEntries[j]
      if (prev.date !== r.date) break
      if (Math.round((prev.amount + r.amount) * 100) === 0) {
        droppedDrawerIndices.add(i)
        droppedDrawerIndices.add(j)
        cancelledReversals.push({
          date: r.date,
          firstNotes: prev.notes,
          reverseNotes: r.notes,
          amount: Math.abs(r.amount),
          firstIsoTimestamp: prev.isoTimestamp,
          firstFlowType: prev.flowType,
          reverseIsoTimestamp: r.isoTimestamp,
          reverseFlowType: r.flowType,
          staff: r.staff || prev.staff,
        })
        break
      }
    }
  }
  const activeDrawerEntries = drawerEntries.filter((_, idx) => !droppedDrawerIndices.has(idx))

  // Pair same-day WRONG INPUT reversals with matching blank-note opposite-sign rows so typos don't inflate OpEx
  const pairedWrongInputIndices = new Set<number>()
  for (let i = 0; i < activeDrawerEntries.length; i++) {
    const r = activeDrawerEntries[i]
    if (!/\bWRONG\s*(INPUT|ENTRY|AMOUNT)\b/i.test(r.notes || '')) continue
    for (let j = i - 1; j >= 0; j--) {
      if (pairedWrongInputIndices.has(j)) continue
      const prev = activeDrawerEntries[j]
      if (prev.date !== r.date) break
      if (!prev.notes.trim() && Math.round((prev.amount + r.amount) * 100) === 0) {
        pairedWrongInputIndices.add(j)
        prev.categoryName = prev.amount >= 0 ? 'Cash Count Overage' : 'Cash Count Shortage / Reversal'
        prev.accountingBucket = 'treasury_transfer'
        prev.sourceModule = 'manual'
        prev.notes = `Reversed wrong input (paired with ${r.time} ${r.notes.trim()})`
        break
      }
    }
  }

  // Build daily Z-Read reconciliation summaries
  const dateSet = new Set<string>([
    ...activeDrawerEntries.map((d) => d.date),
    ...posReceipts.map((r) => r.date),
  ])
  const sortedDates = [...dateSet].sort()

  const dailySummaries: DailyZReadSummary[] = []
  let posSalesTotal = 0
  let otherCashInTotal = 0
  let operatingOutflowsTotal = 0
  let bankDepositsOutTotal = 0
  let bankWithdrawalsInTotal = 0
  let ownerDrawsTotal = 0
  let latestClosingBalance = 0

  for (const d of sortedDates) {
    const s1 = activeDrawerEntries.filter((x) => x.date === d)
    const s2 = posReceipts.filter((x) => x.date === d)
    const validS2 = s2.filter((x) => !x.voided)

    let openingBalance = 0
    let hasOpening = false
    let actualEnding = 0
    let hasClosing = false
    let otherCashIn = 0
    let bankTransfersIn = 0
    let bankDepositsOut = 0
    let operatingOutflows = 0
    let ownerDraws = 0
    let reversalsAndVariance = 0
    const rawDate = s1[0]?.rawDate || s2[0]?.rawDate || d

    const posSales = validS2.reduce((sum, r) => sum + r.cashAmount, 0)

    for (const r of s1) {
      if (r.entryKind === 'opening_balance') {
        if (!hasOpening) {
          openingBalance = Math.abs(r.amount)
          hasOpening = true
        }
      } else if (r.entryKind === 'closing_balance') {
        actualEnding = Math.abs(r.amount)
        hasClosing = true
      } else if (r.accountingBucket === 'owner_draw') {
        ownerDraws += Math.abs(r.amount)
      } else if (r.categoryName === 'BDO Bank Deposit Out') {
        bankDepositsOut += Math.abs(r.amount)
      } else if (r.categoryName === 'Bank / Vault Withdrawal In') {
        bankTransfersIn += r.amount
      } else if (r.categoryName === 'Cash Count Overage' || r.categoryName === 'Cash Count Shortage / Reversal') {
        reversalsAndVariance += r.amount
      } else if (r.accountingBucket === 'operating_inflow') {
        otherCashIn += r.amount
      } else {
        operatingOutflows += Math.abs(r.amount)
      }
    }

    const expectedEnding =
      openingBalance +
      posSales +
      otherCashIn +
      bankTransfersIn +
      reversalsAndVariance -
      operatingOutflows -
      bankDepositsOut -
      ownerDraws

    const variance = hasClosing ? actualEnding - expectedEnding : 0

    posSalesTotal += posSales
    otherCashInTotal += otherCashIn
    operatingOutflowsTotal += operatingOutflows
    bankDepositsOutTotal += bankDepositsOut
    bankWithdrawalsInTotal += bankTransfersIn
    ownerDrawsTotal += ownerDraws
    if (actualEnding > 0) latestClosingBalance = actualEnding

    dailySummaries.push({
      date: d,
      rawDate,
      receiptCount: validS2.length,
      voidedCount: s2.length - validS2.length,
      openingBalance,
      hasOpening,
      hasClosing,
      posSales,
      otherCashIn,
      bankTransfersIn,
      bankDepositsOut,
      operatingOutflows,
      ownerDraws,
      reversalsAndVariance,
      expectedEnding,
      actualEnding,
      variance,
      staffLabel: s1.find((x) => x.staff)?.staff || 'JAPA SALES DAGUPAN',
    })
  }

  return {
    dateRangeLabel,
    drawerEntries: activeDrawerEntries,
    posReceipts,
    dailySummaries,
    cancelledReversals,
    totals: {
      validReceiptsCount: posReceipts.filter((r) => !r.voided).length,
      voidedReceiptsCount: posReceipts.filter((r) => r.voided).length,
      cancelledReversalPairsCount: cancelledReversals.length,
      posSalesTotal,
      otherCashInTotal,
      operatingOutflowsTotal,
      bankDepositsOutTotal,
      bankWithdrawalsInTotal,
      bankNetOutTotal: bankDepositsOutTotal - bankWithdrawalsInTotal,
      ownerDrawsTotal,
      netOperatingCashflow: posSalesTotal + otherCashInTotal - operatingOutflowsTotal,
      latestClosingBalance,
    },
  }
}
