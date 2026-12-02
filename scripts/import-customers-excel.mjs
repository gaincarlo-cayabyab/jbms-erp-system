import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const ROOT = path.resolve(__dirname, '..')

function loadEnv() {
  const envPath = path.join(ROOT, '.env.local')
  const raw = fs.readFileSync(envPath, 'utf8')
  const url = raw.match(/^NEXT_PUBLIC_SUPABASE_URL=(.+)$/m)?.[1]?.trim().replace(/\/+$/, '')
  const key = raw.match(/^NEXT_PUBLIC_SUPABASE_ANON_KEY=(.+)$/m)?.[1]?.trim()
  if (!url || !key) throw new Error('Missing Supabase env vars in .env.local')
  return { url, key }
}

function parseDdMmYyyy(val) {
  if (!val) return null
  const m = String(val).trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)
  if (!m) return null
  const dd = Number(m[1])
  const mm = Number(m[2])
  const yyyy = Number(m[3])
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31 || yyyy < 1900 || yyyy > 2035) return null
  const iso = `${yyyy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`
  const d = new Date(`${iso}T00:00:00Z`)
  if (Number.isNaN(d.getTime())) return null
  return iso
}

function classifyCustomer(name, points) {
  const u = (name || '').toUpperCase()
  let customerType = 'Individual'
  if (/\b(PNP|BRGY|BARANGAY|LGU|DEPED|SCHOOL|ELEMENTARY|UNIVERSITY|COLLEGE|MUNICIPAL|PROVINCE|HOSPITAL)\b/.test(u)) {
    customerType = 'Government'
  } else if (/\b(PRINT|PRINTS|PRINTING|HUB|STUDIO|SHOP|TEAM|BROTHERHOOD|ENTERPRISE|TRADING|APPAREL|SPORTSWEAR|GARMENT|INC|CORP)\b/.test(u)) {
    customerType = 'Corporate'
  }

  let loyaltyTier = 'New Customer'
  if (points >= 1000) loyaltyTier = 'VIP Loyal'
  else if (points > 0) loyaltyTier = 'Repeat Buyer'
  else if (customerType !== 'Individual') loyaltyTier = 'Corporate'

  return { customerType, loyaltyTier }
}

function parseExcelViaPython(xlsxPath) {
  const pyCode = `
import zipfile, xml.etree.ElementTree as ET, re, json, sys
path = sys.argv[1]
with zipfile.ZipFile(path, 'r') as z:
    ns = {'s': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
    shared = []
    if 'xl/sharedStrings.xml' in z.namelist():
        root = ET.fromstring(z.read('xl/sharedStrings.xml'))
        for si in root.findall('s:si', ns):
            shared.append(''.join(t.text or '' for t in si.iter('{http://schemas.openxmlformats.org/spreadsheetml/2006/main}t')))
    root = ET.fromstring(z.read('xl/worksheets/sheet1.xml'))
    rows = root.findall('.//s:sheetData/s:row', ns)
    out = []
    for r in rows[1:]:
        d = {}
        for c in r.findall('s:c', ns):
            col = re.match(r'([A-Z]+)', c.attrib.get('r','')).group(1)
            t = c.attrib.get('t')
            v = c.find('s:v', ns)
            is_el = c.find('s:is', ns)
            val = shared[int(v.text)] if (t=='s' and v is not None) else (''.join(x.text or '' for x in is_el.iter('{http://schemas.openxmlformats.org/spreadsheetml/2006/main}t')) if (t=='inlineStr' and is_el is not None) else (v.text if v is not None else ''))
            d[col] = (val or '').strip()
        if d.get('B'):
            out.append(d)
    print(json.dumps(out))
`
  const stdout = execFileSync('python', ['-c', pyCode, xlsxPath], { maxBuffer: 50 * 1024 * 1024 })
  return JSON.parse(stdout.toString('utf8'))
}

async function fetchExistingKeys(url, key) {
  const existing = new Set()
  let offset = 0
  while (true) {
    const res = await fetch(`${url}/rest/v1/customers?select=branch_id,name,contact_number`, {
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        Range: `${offset}-${offset + 999}`,
      },
    })
    if (!res.ok) throw new Error(`Failed reading customers (${res.status}): ${await res.text()}`)
    const rows = await res.json()
    if (!rows.length) break
    for (const r of rows) {
      existing.add(`${r.branch_id || 'dagupan_main'}||${(r.name || '').toLowerCase()}||${r.contact_number || ''}`)
    }
    if (rows.length < 1000) break
    offset += 1000
  }
  return existing
}

async function main() {
  const { url, key } = loadEnv()
  const xlsxPath = path.join(ROOT, 'Customer Management.xlsx')
  console.log('Parsing Customer Management.xlsx...')
  const excelRows = parseExcelViaPython(xlsxPath)
  console.log(`Parsed ${excelRows.length} rows from Excel.`)

  const existingKeys = await fetchExistingKeys(url, key)
  console.log(`Found ${existingKeys.size} existing customers in Supabase.`)

  const toInsert = []
  let skippedDup = 0
  for (const r of excelRows) {
    const branchId = (r.A || '').toUpperCase().includes('MANILA') ? 'manila_branch' : 'dagupan_main'
    const name = (r.B || '').trim()
    if (!name) continue
    const phone = (r.C || '').trim() || null
    const dedupKey = `${branchId}||${name.toLowerCase()}||${phone || ''}`
    if (existingKeys.has(dedupKey)) {
      skippedDup++
      continue
    }
    existingKeys.add(dedupKey)

    const address = (r.D || '').trim() || null
    const rawEmail = (r.E || '').trim()
    const email = rawEmail && rawEmail.toLowerCase() !== 'n/a' && rawEmail !== '-' ? rawEmail : null
    const dob = parseDdMmYyyy(r.F)
    const joinedDate = parseDdMmYyyy(r.G)
    const credit = Math.max(0, Number(r.H) || 0)
    const points = Math.max(0, Number(r.I) || 0)
    const source = (r.J || 'Walk In').trim() || 'Walk In'
    const smsOpt = (r.K || 'Yes').toLowerCase() !== 'no'
    const emailOpt = (r.L || 'Yes').toLowerCase() !== 'no'
    const { customerType, loyaltyTier } = classifyCustomer(name, points)

    toInsert.push({
      branch_id: branchId,
      name,
      contact_number: phone,
      email,
      address,
      date_of_birth: dob,
      created_at: joinedDate ? `${joinedDate}T09:00:00+08:00` : new Date().toISOString(),
      credit_limit: credit,
      balance: 0,
      loyalty_points: points,
      source,
      sms_opt_in: smsOpt,
      email_opt_in: emailOpt,
      customer_type: customerType,
      loyalty_tier: loyaltyTier,
      total_orders: points > 0 ? Math.max(1, Math.round(points / 100)) : 0,
      total_spent: points > 0 ? Number((points * 10).toFixed(2)) : 0,
      last_order_date: joinedDate ? `${joinedDate}T09:00:00+08:00` : null,
      allow_credit_terms: credit > 0,
    })
  }

  console.log(`Prepared ${toInsert.length} unique customers to insert (skipped ${skippedDup} existing/dup rows).`)

  const batchSize = 250
  let inserted = 0
  for (let i = 0; i < toInsert.length; i += batchSize) {
    const chunk = toInsert.slice(i, i + batchSize)
    const res = await fetch(`${url}/rest/v1/customers`, {
      method: 'POST',
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
        Prefer: 'return=minimal',
      },
      body: JSON.stringify(chunk),
    })
    if (!res.ok) {
      throw new Error(`Batch ${i} failed (${res.status}): ${await res.text()}`)
    }
    inserted += chunk.length
    if (inserted % 1500 === 0 || inserted === toInsert.length) {
      console.log(`  Inserted ${inserted}/${toInsert.length}...`)
    }
  }

  // Verify via get_customer_summary RPC
  const sumRes = await fetch(`${url}/rest/v1/rpc/get_customer_summary`, {
    method: 'POST',
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ p_branch_id: 'all' }),
  })
  const summary = await sumRes.json()
  console.log('Verified get_customer_summary:', summary)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
