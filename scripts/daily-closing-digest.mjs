import fs from 'node:fs'
import path from 'node:path'

const args = process.argv.slice(2)
const dateArg = args.find((a) => a.startsWith('--date='))
const TARGET_DATE = dateArg ? dateArg.split('=')[1] : new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10)
const branchArg = args.find((a) => a.startsWith('--branch='))
const BRANCH_ID = branchArg ? branchArg.split('=')[1] : 'dagupan_main'
const BRANCH_LABEL = BRANCH_ID === 'manila_branch' ? 'JAPA Manila' : 'JAPA Dagupan (Main Branch)'
const PHP = (n) => new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', minimumFractionDigits: 2 }).format(Number(n) || 0)

function loadEnv() {
  const envPath = path.join(process.cwd(), '.env.local')
  if (!fs.existsSync(envPath)) return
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

async function sbGet(relPath) {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL.replace(/\/+$/, '')
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  const res = await fetch(`${base}/rest/v1/${relPath}`, { headers: { apikey: key, Authorization: `Bearer ${key}` } })
  if (!res.ok) throw new Error(`HTTP ${res.status} on ${relPath}`)
  return res.json()
}

async function main() {
  loadEnv()
  const startIso = encodeURIComponent(`${TARGET_DATE}T00:00:00+08:00`)
  const endIso = encodeURIComponent(`${TARGET_DATE}T23:59:59+08:00`)
  const [cats, txs, orders, recons] = await Promise.all([
    sbGet('cash_categories?select=id,category_name'),
    sbGet(`cash_transactions?select=flow_type,accounting_bucket,amount,payment_method,category_id,source_module,notes&branch_id=eq.${BRANCH_ID}&status=eq.completed&created_at=gte.${startIso}&created_at=lte.${endIso}&limit=2000`),
    sbGet(`sales_orders?select=total_amount,order_status&branch=eq.${encodeURIComponent(BRANCH_LABEL)}&order_status=neq.Cancelled&created_at=gte.${startIso}&created_at=lte.${endIso}&limit=1000`),
    sbGet(`cash_reconciliations?select=opening_balance,actual_amount,variance&branch_id=eq.${BRANCH_ID}&shift_opened_at=gte.${startIso}&shift_opened_at=lte.${endIso}&limit=1`),
  ])
  const catMap = new Map(cats.map((c) => [c.id, c.category_name]))
  let cash = 0, gcash = 0, bdo = 0, chq = 0, opsIn = 0, opsOut = 0, deposits = 0, draws = 0
  for (const t of txs) {
    const a = Number(t.amount || 0)
    const cn = catMap.get(t.category_id) || 'Other'
    if (t.source_module === 'pos' && t.flow_type === 'inflow') {
      if (t.payment_method === 'cash') cash += a
      else if (t.payment_method === 'ewallet') gcash += a
      else if (t.payment_method === 'check') chq += a
      else bdo += a
    } else if (t.flow_type === 'inflow') {
      if (!/^ADJ-/i.test(t.notes || '')) opsIn += a
    } else {
      if (t.accounting_bucket === 'owner_draw') draws += a
      else if (cn === 'BDO Bank Deposit Out') deposits += a
      else opsOut += a
    }
  }
  const rec = recons[0]
  console.log(`\nJAPA ERP — DAILY CLOSING DIGEST (${BRANCH_LABEL} | ${TARGET_DATE})`)
  console.log(`Sales (${orders.length} orders): Cash=${PHP(cash)} | GCash=${PHP(gcash)} | BDO=${PHP(bdo)} | Chq=${PHP(chq)} | TOTAL=${PHP(cash + gcash + bdo + chq)}`)
  console.log(`Drawer: Open=${rec ? PHP(rec.opening_balance) : 'N/A'} | OpsIn=+${PHP(opsIn)} | OpEx=-${PHP(opsOut)} | BDO Dep=-${PHP(deposits)} | Draws=-${PHP(draws)} | Close=${rec ? PHP(rec.actual_amount) : 'OPEN'} | Var=${rec ? PHP(rec.variance) : 'Pending'}\n`)
}

main().catch((e) => { console.error(e.message); process.exit(1) })
