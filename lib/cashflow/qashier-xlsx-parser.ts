import type { PaymentSplit } from './pos-reconciler'

export interface ParsedXlsxLineItem {
  itemName: string
  sku: string | null
  quantity: number
  unitPrice: number
  discountAmount: number
  subtotal: number
}

export interface ParsedXlsxReceipt {
  receiptNo: string
  date: string // YYYY-MM-DD (Asia/Manila)
  time: string // HH:mm:ss
  isoTimestamp: string // +08:00 ISO
  receiptTotal: number
  subtotalBeforeDiscount: number
  discountAmount: number
  paymentMethodRaw: string
  paymentSplits: PaymentSplit[]
  staffName: string
  customerName: string
  customerPhone: string
  voided: boolean
  voidReason: string | null
  transactionNote: string | null
  dollarDiscountNote: string | null
  storeName: string | null
  items: ParsedXlsxLineItem[]
}

export interface ParsedXlsxResult {
  dateRangeLabel: string
  storeName: string | null
  receipts: ParsedXlsxReceipt[]
  totalRowCount: number
  validReceiptCount: number
  voidedReceiptCount: number
  totals: {
    cash: number
    gcash: number
    bdo: number
    cheque: number
    other: number
    gross: number
  }
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100
}

function colRefToIndex(ref: string): number {
  const letters = ref.replace(/\d+/g, '').toUpperCase()
  let idx = 0
  for (let i = 0; i < letters.length; i++) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64)
  }
  return Math.max(0, idx - 1)
}

function decodeXmlEntities(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&amp;/g, '&')
}

function extractTagText(xmlFragment: string, tagName: string): string {
  const re = new RegExp(`<${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)</${tagName}>`, 'g')
  let out = ''
  let m: RegExpExecArray | null
  while ((m = re.exec(xmlFragment)) !== null) {
    out += decodeXmlEntities(m[1])
  }
  return out
}

function parseSharedStringsXml(xml: string): string[] {
  const strings: string[] = []
  const siRe = /<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/g
  let m: RegExpExecArray | null
  while ((m = siRe.exec(xml)) !== null) {
    // Handles both plain <si><t>...</t></si> and rich text <si><r><t>...</t></r></si>
    const withoutPhonetic = m[1].replace(/<rPh[\s\S]*?<\/rPh>/g, '')
    strings.push(extractTagText(withoutPhonetic, 't'))
  }
  return strings
}

function parseWorksheetXml(xml: string, sharedStrings: string[]): string[][] {
  const rows: string[][] = []
  // Match self-closing <row .../> separately from <row ...>...</row> so greedy attributes never swallow the next element
  const rowRe = /<row\b([^>]*?)\/>|<row\b([^>]*)>([\s\S]*?)<\/row>/g
  let rm: RegExpExecArray | null
  while ((rm = rowRe.exec(xml)) !== null) {
    const rowContent = rm[3] || ''
    if (!rowContent) continue
    const cells: string[] = []
    // Critical fix: match self-closing <c r="R4" s="0"/> separately so empty cells never swallow adjacent cells like S4 (Transaction Item)
    const cellRe = /<c\b([^>]*?)\/>|<c\b([^>]*)>([\s\S]*?)<\/c>/g
    let cm: RegExpExecArray | null
    let fallbackCol = 0

    while ((cm = cellRe.exec(rowContent)) !== null) {
      const attrs = cm[1] ?? cm[2] ?? ''
      const inner = cm[3] || ''
      const rMatch = attrs.match(/\br="([A-Z]+\d+)"/i)
      const colIdx = rMatch ? colRefToIndex(rMatch[1]) : fallbackCol
      fallbackCol = colIdx + 1

      if (!inner) {
        while (cells.length < colIdx) cells.push('')
        cells[colIdx] = ''
        continue
      }

      const tMatch = attrs.match(/\bt="([^"]+)"/)
      const cellType = tMatch ? tMatch[1] : ''
      let val = ''

      if (cellType === 'inlineStr') {
        val = extractTagText(inner, 't')
      } else {
        const vMatch = inner.match(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/)
        const rawVal = vMatch ? decodeXmlEntities(vMatch[1]) : ''
        if (cellType === 's') {
          const sIdx = Number(rawVal)
          val = Number.isInteger(sIdx) && sIdx >= 0 && sIdx < sharedStrings.length ? sharedStrings[sIdx] : ''
        } else if (cellType === 'b') {
          val = rawVal === '1' ? 'true' : 'false'
        } else {
          val = rawVal
        }
      }

      while (cells.length < colIdx) cells.push('')
      cells[colIdx] = val
    }
    if (cells.some((c) => c.trim() !== '')) {
      rows.push(cells)
    }
  }
  return rows
}

function excelSerialToPht(serial: number): { date: string; time: string; isoTimestamp: string } | null {
  if (!Number.isFinite(serial) || serial < 25569 || serial > 80000) return null
  // Excel epoch 1899-12-30; Qashier stores PHT wall clock in serial without TZ offset
  const ms = Math.round((serial - 25569) * 86400 * 1000)
  const d = new Date(ms)
  if (Number.isNaN(d.getTime())) return null
  const date = d.toISOString().slice(0, 10)
  const time = d.toISOString().slice(11, 19)
  return { date, time, isoTimestamp: `${date}T${time}+08:00` }
}

function parseQashierDateTime(raw: string): { date: string; time: string; isoTimestamp: string } | null {
  const s = (raw || '').trim()
  if (!s) return null

  // DD/MM/YYYY HH:mm:ss (standard QashierHQ Transactions export)
  const dmy = s.match(/^(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2}:\d{2}:\d{2})$/)
  if (dmy) {
    const date = `${dmy[3]}-${dmy[2]}-${dmy[1]}`
    return { date, time: dmy[4], isoTimestamp: `${date}T${dmy[4]}+08:00` }
  }
  // YYYY-MM-DD or YYYY/MM/DD HH:mm:ss
  const ymd = s.match(/^(\d{4})[/-](\d{2})[/-](\d{2})\s+(\d{2}:\d{2}:\d{2})$/)
  if (ymd) {
    const date = `${ymd[1]}-${ymd[2]}-${ymd[3]}`
    return { date, time: ymd[4], isoTimestamp: `${date}T${ymd[4]}+08:00` }
  }
  // Excel serial number fallback
  if (/^\d{5}(?:\.\d+)?$/.test(s)) {
    return excelSerialToPht(Number(s))
  }
  const parsed = Date.parse(s)
  if (!Number.isNaN(parsed)) {
    const pht = new Date(parsed + 8 * 3600 * 1000).toISOString()
    const date = pht.slice(0, 10)
    const time = pht.slice(11, 19)
    return { date, time, isoTimestamp: `${date}T${time}+08:00` }
  }
  return null
}

function cleanStaffLabel(raw: string): string {
  const s = (raw || '').trim().toUpperCase()
  if (s.includes('PEARLY')) return 'JAPA Pearly'
  if (s.includes('LANIE')) return 'JAPA Lanie'
  if (s.includes('ROSE')) return 'JAPA Rose'
  if (s.includes('JOCEL')) return 'JAPA Jocel'
  return raw ? raw.trim() : 'JAPA Staff'
}

export function parsePaymentMethodSplits(paymentType: string, totalAmount: number): PaymentSplit[] {
  const pt = (paymentType || '').trim()
  const splits: PaymentSplit[] = []

  if (/^cash$/i.test(pt)) {
    splits.push({ methodKey: 'cash', label: 'Cash', amount: round2(totalAmount) })
  } else if (/^gcash$/i.test(pt)) {
    splits.push({ methodKey: 'gcash', label: 'Gcash', amount: round2(totalAmount) })
  } else if (/^bdo$/i.test(pt)) {
    splits.push({ methodKey: 'bdo', label: 'BDO', amount: round2(totalAmount) })
  } else if (/^(?:cheque|check)$/i.test(pt)) {
    splits.push({ methodKey: 'cheque', label: 'Cheque', amount: round2(totalAmount) })
  } else if (pt.includes(';') || pt.includes(':')) {
    for (const seg of pt.split(/[;|]/)) {
      const m = seg.match(/(Cash|Gcash|GCash|BDO|BPI|Maya|PayMaya|QR\s*Ph|Card|Cheque|Check)\s*:\s*[₱P]?\s*([\d.,]+)/i)
      if (!m) continue
      const keyRaw = m[1].toLowerCase().replace(/\s+/g, '')
      const val = round2(Number(m[2].replace(/,/g, '')))
      if (val <= 0) continue
      if (keyRaw === 'cash') splits.push({ methodKey: 'cash', label: 'Cash', amount: val })
      else if (keyRaw === 'gcash' || keyRaw === 'maya' || keyRaw === 'paymaya' || keyRaw === 'qrph') {
        splits.push({ methodKey: 'gcash', label: m[1].trim(), amount: val })
      } else if (keyRaw === 'bdo' || keyRaw === 'bpi' || keyRaw === 'card') {
        splits.push({ methodKey: 'bdo', label: m[1].trim(), amount: val })
      } else if (keyRaw === 'cheque' || keyRaw === 'check') {
        splits.push({ methodKey: 'cheque', label: 'Cheque', amount: val })
      }
    }
  } else if (/maya|qr\s*ph/i.test(pt)) {
    splits.push({ methodKey: 'gcash', label: pt, amount: round2(totalAmount) })
  } else if (/bpi|bank|card|metrobank|unionbank/i.test(pt)) {
    splits.push({ methodKey: 'bdo', label: pt, amount: round2(totalAmount) })
  }

  if (splits.length === 0 && totalAmount > 0) {
    splits.push({ methodKey: 'other', label: pt || 'Unknown', amount: round2(totalAmount) })
  }
  return splits
}

function parseNumeric(raw: string | undefined, fallback = 0): number {
  const cleaned = String(raw || '').replace(/[₱P,\s]/g, '').trim()
  if (!cleaned || cleaned === '-') return fallback
  const n = Number(cleaned)
  return Number.isFinite(n) ? n : fallback
}

export function parseQashierTransactionsRows(rows: string[][]): ParsedXlsxResult {
  if (rows.length === 0) {
    return {
      dateRangeLabel: 'Transactions Export',
      storeName: null,
      receipts: [],
      totalRowCount: 0,
      validReceiptCount: 0,
      voidedReceiptCount: 0,
      totals: { cash: 0, gcash: 0, bdo: 0, cheque: 0, other: 0, gross: 0 },
    }
  }

  const dateRangeLabel = /\d{2}\/\d{2}\/\d{4}|\d{4}[/-]\d{2}[/-]\d{2}/.test(rows[0]?.[0] || '')
    ? String(rows[0][0]).trim()
    : 'Transactions Export'

  // Locate header row dynamically ("Date" + "Receipt No.")
  let headerIdx = -1
  for (let i = 0; i < Math.min(rows.length, 10); i++) {
    const joined = rows[i].map((c) => c.trim().toLowerCase())
    if (joined.includes('date') && joined.some((c) => c.includes('receipt no'))) {
      headerIdx = i
      break
    }
  }

  const headerRow = headerIdx >= 0 ? rows[headerIdx].map((c) => c.trim().toLowerCase()) : []
  const colOf = (predicate: (h: string) => boolean, fallbackIdx: number): number => {
    if (headerRow.length === 0) return fallbackIdx
    const found = headerRow.findIndex(predicate)
    return found >= 0 ? found : fallbackIdx
  }

  const idxDate = colOf((h) => h === 'date', 0)
  const idxReceipt = colOf((h) => h.includes('receipt no'), 1)
  const idxTotal = colOf((h) => h.includes('transaction total amount'), 6)
  const idxDollarDisc = colOf((h) => h.includes('dollar discount'), 8)
  const idxPayment = colOf((h) => h.includes('transaction payment method'), 9)
  const idxTxNote = colOf((h) => h === 'transaction note', 11)
  const idxStaff = colOf((h) => h === 'staff name', 12)
  const idxCustName = colOf((h) => h === 'customer name', 13)
  const idxCustPhone = colOf((h) => h.includes('phone'), 14)
  const idxVoided = colOf((h) => h === 'voided', 15)
  const idxVoidReason = colOf((h) => h.includes('void reason'), 16)
  const idxItem = colOf((h) => h === 'transaction item', 18)
  const idxSku = colOf((h) => h.includes('sku'), 19)
  const idxQty = colOf((h) => h.includes('item quantity'), 20)
  const idxItemDisc = colOf((h) => h.includes('item discount'), 22)
  const idxUnitPrice = colOf((h) => h.includes('amount before subsidy'), 23)
  const idxItemFinal = colOf((h) => h.includes('final amount'), 25)
  const idxStore = colOf((h) => h === 'store name', 27)

  const receiptMap = new Map<string, ParsedXlsxReceipt>()
  let detectedStore: string | null = null
  let totalRowCount = 0

  for (let i = Math.max(headerIdx + 1, 0); i < rows.length; i++) {
    const r = rows[i]
    const dt = parseQashierDateTime(r[idxDate] || '')
    if (!dt) continue

    const rawTxNo = String(r[idxReceipt] || '').trim()
    const receiptNo = rawTxNo.replace(/\s*\(.*?\)\s*$/, '').trim()
    if (!receiptNo) continue
    totalRowCount++

    const storeName = String(r[idxStore] || '').trim() || null
    if (storeName && !detectedStore) detectedStore = storeName

    const key = `${receiptNo}|${dt.isoTimestamp}`
    if (!receiptMap.has(key)) {
      const total = round2(parseNumeric(r[idxTotal], 0))
      const payRaw = String(r[idxPayment] || '').trim()
      const voided = String(r[idxVoided] || '').trim().toLowerCase() === 'true'
      receiptMap.set(key, {
        receiptNo,
        date: dt.date,
        time: dt.time,
        isoTimestamp: dt.isoTimestamp,
        receiptTotal: total,
        subtotalBeforeDiscount: 0,
        discountAmount: 0,
        paymentMethodRaw: payRaw,
        paymentSplits: voided ? [] : parsePaymentMethodSplits(payRaw, total),
        staffName: cleanStaffLabel(r[idxStaff] || ''),
        customerName: String(r[idxCustName] || '').trim(),
        customerPhone: String(r[idxCustPhone] || '').trim(),
        voided,
        voidReason: String(r[idxVoidReason] || '').trim() || null,
        transactionNote: String(r[idxTxNote] || '').trim() || null,
        dollarDiscountNote: String(r[idxDollarDisc] || '').trim() || null,
        storeName,
        items: [],
      })
    }

    const rec = receiptMap.get(key)!
    const product = String(r[idxItem] || '').trim()
    const rawSku = String(r[idxSku] || '').trim()
    const sku = rawSku && rawSku !== '-' ? rawSku : null
    const qty = parseNumeric(r[idxQty], 1) || 1
    const unitPrice = round2(parseNumeric(r[idxUnitPrice], 0))
    const itemDiscount = round2(parseNumeric(r[idxItemDisc], 0))
    const subtotal = round2(parseNumeric(r[idxItemFinal], unitPrice * qty - itemDiscount))
    const itemName = sku && sku !== product && !product.includes(sku) ? `${product} (${sku})` : product || 'POS Item'

    rec.items.push({ itemName, sku, quantity: qty, unitPrice, discountAmount: itemDiscount, subtotal })
  }

  const receipts = Array.from(receiptMap.values()).sort(
    (a, b) => Date.parse(a.isoTimestamp) - Date.parse(b.isoTimestamp)
  )

  const totals = { cash: 0, gcash: 0, bdo: 0, cheque: 0, other: 0, gross: 0 }
  let validReceiptCount = 0
  let voidedReceiptCount = 0

  for (const rec of receipts) {
    const rawGrossSum = round2(rec.items.reduce((s, it) => s + Math.max(it.unitPrice * it.quantity, it.subtotal), 0))
    rec.subtotalBeforeDiscount = rawGrossSum || rec.receiptTotal
    rec.discountAmount = round2(Math.max(0, rec.subtotalBeforeDiscount - rec.receiptTotal))

    if (rec.voided) {
      voidedReceiptCount++
      continue
    }
    validReceiptCount++
    totals.gross = round2(totals.gross + rec.receiptTotal)
    for (const sp of rec.paymentSplits) {
      totals[sp.methodKey] = round2(totals[sp.methodKey] + sp.amount)
    }
  }

  return {
    dateRangeLabel,
    storeName: detectedStore,
    receipts,
    totalRowCount,
    validReceiptCount,
    voidedReceiptCount,
    totals,
  }
}

function resolveFirstSheetPath(workbookXml: string | null, relsXml: string | null, fileNames: string[]): string | null {
  if (workbookXml && relsXml) {
    const sheets: Array<{ name: string; rId: string }> = []
    const sRe = /<sheet\b([^>]*?)\/>|<sheet\b([^>]*)>/g
    let sm: RegExpExecArray | null
    while ((sm = sRe.exec(workbookXml)) !== null) {
      const attrs = sm[1] ?? sm[2] ?? ''
      const nameM = attrs.match(/\bname="([^"]+)"/)
      const ridM = attrs.match(/\br:id="([^"]+)"/)
      if (ridM) sheets.push({ name: nameM ? nameM[1] : '', rId: ridM[1] })
    }
    const targetSheet = sheets.find((s) => /transactions/i.test(s.name)) || sheets[0]
    if (targetSheet) {
      const rRe = new RegExp(`<Relationship\\b[^>]*\\bId="${targetSheet.rId}"[^>]*\\bTarget="([^"]+)"`, 'i')
      const rReAlt = new RegExp(`<Relationship\\b[^>]*\\bTarget="([^"]+)"[^>]*\\bId="${targetSheet.rId}"`, 'i')
      const m = relsXml.match(rRe) || relsXml.match(rReAlt)
      if (m) {
        const clean = m[1].replace(/^\/+/, '')
        const candidate = clean.startsWith('xl/') ? clean : `xl/${clean}`
        if (fileNames.includes(candidate)) return candidate
      }
    }
  }
  return fileNames.find((f) => /^xl\/worksheets\/sheet1\.xml$/i.test(f)) || fileNames.find((f) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(f)) || null
}

/**
 * Parse a QashierHQ Transaction Details .xlsx file safely in browser or Node using jszip.
 */
export async function parseQashierTransactionsXlsx(buffer: ArrayBuffer | Uint8Array): Promise<ParsedXlsxResult> {
  const JSZip = (await import('jszip')).default
  const zip = await JSZip.loadAsync(buffer)
  const fileNames = Object.keys(zip.files)

  const sharedStringsFile = zip.file('xl/sharedStrings.xml')
  const sharedStrings = sharedStringsFile ? parseSharedStringsXml(await sharedStringsFile.async('string')) : []

  const workbookXml = (await zip.file('xl/workbook.xml')?.async('string')) || null
  const relsXml = (await zip.file('xl/_rels/workbook.xml.rels')?.async('string')) || null
  const sheetPath = resolveFirstSheetPath(workbookXml, relsXml, fileNames)

  if (!sheetPath) {
    throw new Error('Could not find worksheet XML inside that .xlsx file.')
  }

  const sheetXml = await zip.file(sheetPath)!.async('string')
  const rows = parseWorksheetXml(sheetXml, sharedStrings)
  return parseQashierTransactionsRows(rows)
}
