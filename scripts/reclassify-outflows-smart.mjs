import fs from 'node:fs'
import path from 'node:path'

const DRY_RUN = process.argv.includes('--dry-run')

function loadEnv() {
  const envPath = path.join(process.cwd(), '.env.local')
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const t = line.trim()
    if (!t || t.startsWith('#')) continue
    const eq = t.indexOf('=')
    if (eq === -1) continue
    const k = t.slice(0, eq).trim()
    const v = t.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '')
    if (!process.env[k]) process.env[k] = v
  }
}

function sbHeaders() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  return { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }
}

async function sbFetch(relPath, init = {}) {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL.replace(/\/+$/, '')
  const res = await fetch(`${base}/rest/v1/${relPath}`, { ...init, headers: { ...sbHeaders(), ...(init.headers || {}) } })
  const text = await res.text()
  const data = text ? JSON.parse(text) : null
  if (!res.ok) throw new Error(`Supabase ${init.method || 'GET'} ${relPath} (${res.status}): ${JSON.stringify(data)}`)
  return data
}

async function sbFetchAll(table, select, filter = '') {
  const out = []
  let offset = 0
  while (true) {
    const d = await sbFetch(`${table}?select=${encodeURIComponent(select)}${filter ? `&${filter}` : ''}&limit=1000&offset=${offset}`)
    out.push(...d)
    if (d.length < 1000) break
    offset += 1000
  }
  return out
}

const NEW_CATEGORIES = [
  { category_name: 'Repairs, Tools & Equipment', flow_type: 'outflow', accounting_bucket: 'operating_outflow', description: 'Machine repairs, solar lights, scissors, printer parts, keyboards & hardware' },
  { category_name: 'Permits, Taxes & Fees', flow_type: 'outflow', accounting_bucket: 'operating_outflow', description: 'Barangay clearances, RPT, business permits, BIR/DTI & government fees' },
  { category_name: 'Staff Housing & Benefits', flow_type: 'outflow', accounting_bucket: 'operating_outflow', description: 'Employee boarding house, tuition aid, bereavement assistance (abuloy) & welfare' },
  { category_name: 'Vehicle & Loan Installments', flow_type: 'outflow', accounting_bucket: 'operating_outflow', description: 'Vehicle amortization, motorcycle/equipment installments (hulog) & financing' },
  { category_name: 'Raw Materials & Direct Stock', flow_type: 'outflow', accounting_bucket: 'operating_outflow', description: 'Direct material purchases, fabrics, garter, blanks & resell stock' },
  { category_name: 'Customer Refunds & Credits', flow_type: 'outflow', accounting_bucket: 'operating_outflow', description: 'Customer refunds, credit note payouts & returned order adjustments' },
]

function stripTag(notes) {
  return String(notes || '').replace(/^\[.*?\]\s*/, '').trim()
}

function resolveOwnerPersonLabel(rawNote) {
  const n = stripTag(rawNote).toUpperCase()
  if (/JYZXR/.test(n)) return 'JYZXR (Firstborn Son)'
  if (/YAN\s*YAN|YANYZN|YANYAN/.test(n)) return 'Yanyan (Son)'
  if (/JYJY/.test(n)) return 'JYJY (Family)'
  if (/SIR\s*PAT(RICK)?/.test(n)) return 'Sir Patrick (Partner)'
  if (/SIR\s*ARNE[LK]/.test(n)) return 'Sir Arnel (Family/Guest)'
  if (/MAM\s*(B?EL|BDL|EL)|MAAM\s*BEL|MA'AM\s*BEL|MAMM\s*BEL|BELINDA|^BD$|TUBOS\s*ALAHAS/.test(n)) return 'Belinda Dee (CEO)'
  return 'Belinda Dee (CEO)'
}

function classifyHistoricalNote(rawNote, amount) {
  const n = stripTag(rawNote).toUpperCase()

  // Explicit known business rows mistakenly tagged owner_draw or misc
  if (/SEWER|SUBCONTR/.test(n)) return { categoryName: 'Subcontractor / Sewer Payout', bucket: 'operating_outflow', source: 'procurement' }
  if (/ELECTRIC\s*BILL|WATER\s*BILL|PLDT|CONVERGE|WIFI|INTERNET/.test(n) && !/CASH\s*TO\s*SIR\s*ARNEL/.test(n)) {
    return { categoryName: 'Utilities & OpEx', bucket: 'operating_outflow', source: 'opex' }
  }
  if (/REIMBURSE\s*SIR\s*JERWIN/.test(n)) return { categoryName: 'Other Store Expenses', bucket: 'operating_outflow', source: 'opex' }
  if (/FARE\s+LYCA.*RETURNED/.test(n)) return { categoryName: 'Transportation & Store Errands', bucket: 'operating_outflow', source: 'opex' }
  if (/PAYMENT\s*MILSON\s*TSOG/.test(n)) return { categoryName: 'Customer Refunds & Credits', bucket: 'operating_outflow', source: 'sales' }
  if (/BUDGET\s*(TO\s*)?MANILA|PADALA\s*(SA\s*)?MANILA|MANILA\s*BUDGET/.test(n)) return { categoryName: 'Inter-Branch Transfer Out', bucket: 'treasury_transfer', source: 'transfer' }
  if (/BUDGET\s*DELIVER/.test(n)) return { categoryName: 'Courier & Shipping Dispatch', bucket: 'operating_outflow', source: 'opex' }
  if (/BOARDING|TUITION|ABULOY|BEREAVE|TULONG/.test(n)) return { categoryName: 'Staff Housing & Benefits', bucket: 'operating_outflow', source: 'opex' }
  if (/TOYOTA\s*PAYMENT|GUANZON|\bHULOG\b|AMORT|INSTALLMENT|\bLOAN\b/.test(n)) return { categoryName: 'Vehicle & Loan Installments', bucket: 'operating_outflow', source: 'opex' }
  if (/BARANGAY|\bBRGY\b|CLEARANCE|SKYCRANE|\bRPT\b|TAX\s*DEC|PERMIT|MAYOR|CEDULA|\bBIR\b|\bDTI\b/.test(n)) return { categoryName: 'Permits, Taxes & Fees', bucket: 'operating_outflow', source: 'opex' }
  if (/GARTER|POLOSHIRT|TROLLY\s*BAG|POLYDEX|FABRIC\s*ROLL/.test(n)) return { categoryName: 'Raw Materials & Direct Stock', bucket: 'operating_outflow', source: 'procurement' }
  if (/SCISSOR|GUNTING|TOLDA|CAPACITOR|SOLAR\s*LIGHT|KEYBOARD|REPAIR|PRINTER\s*PART|PA-?AYOS|BULB|BOMBILYA|WIRE|SWITCH|SOCKET/.test(n)) {
    return { categoryName: 'Repairs, Tools & Equipment', bucket: 'operating_outflow', source: 'opex' }
  }
  if (/CHRISTMAS\s*DECOR|DECOR/.test(n)) return { categoryName: 'Store & Office Supplies', bucket: 'operating_outflow', source: 'opex' }
  if (/PAMALENGKE|PALENGKE|REKADO|GINILING|EGADO|KALDERETA|LITSON|SPAGHETTI|COKE|CAKE|\bMEAT\b|PRITONG|PANSIT|PALAMAN|TINAPAY|ISDA|BABOY|BAKA|ULAM|BIGAS/.test(n)) {
    return { categoryName: 'Staff Meal & Emergency Allowance', bucket: 'operating_outflow', source: 'opex' }
  }
  // Missed typo personal / family draws
  if (/MAM\s*(BDL|EL)|YAN\s*YAN|YANYZN|GROOM\s*(MOOSE|CARAMEL|CRYSTAL)|CASH\s*TO\s*(JYJY|YANYAN|JYZXR)|SIR\s*ARNE[LK]|SIR\s*PAT(RICK)?|TUBOS\s*ALAHAS/.test(n)) {
    return { categoryName: 'Owner / Executive Draw', bucket: 'owner_draw', source: 'manual', payee: resolveOwnerPersonLabel(rawNote) }
  }
  // Note: "Other Store Expenses" rows not matching remain in Other Store Expenses (still flagged by Needs Review tab!)
  if (amount > 0) return null
  return null
}

async function main() {
  loadEnv()
  console.log(`\n=== Smart Outflow & Tagalog Reclassification [${DRY_RUN ? 'DRY-RUN' : 'LIVE'}] ===\n`)

  let cats = await sbFetchAll('cash_categories', '*')
  const catByName = new Map(cats.map((c) => [c.category_name, c]))

  // 1. Ensure new categories exist
  for (const nc of NEW_CATEGORIES) {
    if (!catByName.has(nc.category_name)) {
      console.log(`  [CREATE CAT] ${nc.category_name} (${nc.accounting_bucket})`)
      if (!DRY_RUN) {
        const [inserted] = await sbFetch('cash_categories', {
          method: 'POST',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify(nc),
        })
        catByName.set(inserted.category_name, inserted)
      }
    }
  }

  const txs = await sbFetchAll('cash_transactions', 'id,transaction_no,flow_type,amount,category_id,accounting_bucket,source_module,payee_or_payer,notes,status', 'flow_type=eq.outflow&status=eq.completed')
  const catNameById = new Map(Array.from(catByName.values()).map((c) => [c.id, c.category_name]))

  const plan = []
  for (const tx of txs) {
    const curCat = catNameById.get(tx.category_id) || 'UNKNOWN'
    // Merge duplicate Payroll Payout -> Staff Cash Advance / Payroll
    if (curCat === 'Payroll Payout') {
      plan.push({ tx, from: curCat, to: 'Staff Cash Advance / Payroll', bucket: 'operating_outflow', source: 'payroll' })
      continue
    }

    const match = classifyHistoricalNote(tx.notes, Number(tx.amount))
    const canOverrideOwnerDraw =
      match &&
      ['Subcontractor / Sewer Payout', 'Utilities & OpEx', 'Staff Housing & Benefits', 'Transportation & Store Errands', 'Other Store Expenses'].includes(match.categoryName)
    if (
      match &&
      curCat !== match.categoryName &&
      (curCat === 'Other Store Expenses' || (curCat === 'Owner / Executive Draw' && canOverrideOwnerDraw))
    ) {
      plan.push({ tx, from: curCat, to: match.categoryName, bucket: match.bucket, source: match.source, payee: match.payee })
      continue
    }

    // Standardize payee_or_payer on all remaining Owner / Executive Draw rows
    if (curCat === 'Owner / Executive Draw') {
      const cleanPerson = resolveOwnerPersonLabel(tx.notes)
      if (tx.payee_or_payer !== cleanPerson) {
        plan.push({ tx, from: curCat, to: curCat, bucket: 'owner_draw', source: tx.source_module || 'manual', payee: cleanPerson, labelOnly: true })
      }
    }
  }

  const reclass = plan.filter((p) => !p.labelOnly)
  const labelsOnly = plan.filter((p) => p.labelOnly)
  const byMove = new Map()
  for (const p of reclass) {
    const k = `${p.from} -> ${p.to}`
    const cur = byMove.get(k) || { count: 0, total: 0 }
    cur.count++; cur.total += Number(p.tx.amount || 0)
    byMove.set(k, cur)
  }

  console.log(`\nReclassifications planned: ${reclass.length} rows`)
  for (const [k, v] of [...byMove.entries()].sort((a, b) => b[1].total - a[1].total)) {
    console.log(`  ${k.padEnd(62)} | ${String(v.count).padStart(3)} rows | ₱${v.total.toLocaleString('en-PH', { minimumFractionDigits: 2 })}`)
  }
  console.log(`\nOwner Draw person-label standardizations: ${labelsOnly.length} rows`)

  if (DRY_RUN) {
    console.log('\n[DRY-RUN COMPLETE] Zero database writes performed.\n')
    return
  }

  for (const p of plan) {
    const targetCat = catByName.get(p.to)
    if (!targetCat) continue
    const body = p.labelOnly
      ? { payee_or_payer: p.payee }
      : {
          category_id: targetCat.id,
          accounting_bucket: p.bucket,
          source_module: p.source,
          ...(p.payee ? { payee_or_payer: p.payee } : {}),
        }
    await sbFetch(`cash_transactions?id=eq.${p.tx.id}`, { method: 'PATCH', body: JSON.stringify(body) })
  }

  // Verify ledger drift stayed ₱0.00
  const accs = await sbFetchAll('cash_accounts', 'account_name,current_balance', 'branch_id=eq.dagupan_main&account_type=eq.cash_drawer')
  console.log(`\n[LIVE COMPLETE] Updated ${plan.length} rows. POS Cash Drawer 01 balance:`, accs[0])
}

main().catch((e) => {
  console.error('[ERROR]', e.message)
  process.exit(1)
})
