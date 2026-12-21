import fs from 'node:fs'
import path from 'node:path'

const DRY_RUN = process.argv.includes('--dry-run')

function loadEnv() {
  const envPath = path.join(process.cwd(), '.env.local')
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq === -1) continue
    const key = trimmed.slice(0, eq).trim()
    const val = trimmed.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '')
    if (!process.env[key]) process.env[key] = val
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

async function main() {
  loadEnv()
  console.log(`\n=== Historical Data Anomaly Cleanup [${DRY_RUN ? 'DRY-RUN' : 'LIVE'}] ===`)
  const [txs, cats] = await Promise.all([
    sbFetchAll('cash_transactions', 'id,transaction_no,category_id,dispatch_vehicle,notes,accounting_bucket'),
    sbFetchAll('cash_categories', 'id,category_name'),
  ])
  const catById = new Map(cats.map((c) => [c.id, c.category_name]))
  const mealCat = cats.find((c) => c.category_name === 'Staff Meal & Emergency Allowance')

  const fivestarRows = txs.filter((t) => /FIVESTAR|FIVE\s*STAR/i.test(t.notes || '') && t.dispatch_vehicle !== 'bus')
  const eggRows = txs.filter((t) => /\bEGG\b/i.test(t.notes || '') && catById.get(t.category_id) === 'Other Store Expenses')

  console.log(`  FIVESTAR rows missing dispatch_vehicle='bus': ${fivestarRows.length}`)
  console.log(`  EGG rows in Other Store Expenses: ${eggRows.length}`, eggRows.map((r) => `${r.transaction_no} "${r.notes}"`))

  if (DRY_RUN) {
    console.log('[DRY-RUN] Zero database writes performed.')
    return
  }

  for (const r of fivestarRows) {
    await sbFetch(`cash_transactions?id=eq.${r.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ dispatch_vehicle: 'bus' }),
    })
  }
  if (mealCat) {
    for (const r of eggRows) {
      await sbFetch(`cash_transactions?id=eq.${r.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ category_id: mealCat.id, accounting_bucket: 'operating_outflow', source_module: 'opex' }),
      })
    }
  }
  console.log(`  [UPDATED] ${fivestarRows.length} FIVESTAR rows -> dispatch_vehicle='bus'`)
  console.log(`  [UPDATED] ${eggRows.length} EGG rows -> Staff Meal & Emergency Allowance`)
}

main().catch((e) => {
  console.error('[ERROR]', e.message)
  process.exit(1)
})
