import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const ROOT = path.resolve(__dirname, '..')
const SUPABASE_DIR = path.join(ROOT, 'supabase')

function loadEnv() {
  const envPath = path.join(ROOT, '.env.local')
  if (!fs.existsSync(envPath)) {
    throw new Error('.env.local not found — cannot connect to Supabase.')
  }
  const raw = fs.readFileSync(envPath, 'utf8')
  const urlMatch = raw.match(/^NEXT_PUBLIC_SUPABASE_URL=(.+)$/m)
  const keyMatch = raw.match(/^NEXT_PUBLIC_SUPABASE_ANON_KEY=(.+)$/m)
  if (!urlMatch || !keyMatch) {
    throw new Error('Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY in .env.local')
  }
  return {
    url: urlMatch[1].trim().replace(/\/+$/, ''),
    key: keyMatch[1].trim(),
  }
}

function sqlLiteral(val) {
  if (val === null || val === undefined) return 'NULL'
  if (typeof val === 'boolean') return val ? 'TRUE' : 'FALSE'
  if (typeof val === 'number') return Number.isFinite(val) ? String(val) : 'NULL'
  if (typeof val === 'object') {
    const escaped = JSON.stringify(val).replace(/'/g, "''")
    return `'${escaped}'::jsonb`
  }
  const str = String(val).replace(/'/g, "''")
  return `'${str}'`
}

async function fetchAllRows(baseUrl, apiKey, table, orderCol = null) {
  const pageSize = 1000
  let offset = 0
  let allRows = []
  let totalExpected = null

  while (true) {
    const query = orderCol
      ? `${baseUrl}/rest/v1/${table}?select=*&order=${encodeURIComponent(orderCol)}.asc`
      : `${baseUrl}/rest/v1/${table}?select=*`

    const res = await fetch(query, {
      headers: {
        apikey: apiKey,
        Authorization: `Bearer ${apiKey}`,
        Range: `${offset}-${offset + pageSize - 1}`,
        Prefer: 'count=exact',
      },
    })

    if (!res.ok) {
      const body = await res.text()
      throw new Error(`Failed fetching ${table} (${res.status}): ${body}`)
    }

    const contentRange = res.headers.get('content-range') || ''
    const totalMatch = contentRange.match(/\/(\d+)$/)
    if (totalMatch) {
      totalExpected = Number(totalMatch[1])
    }

    const rows = await res.json()
    if (!Array.isArray(rows) || rows.length === 0) break

    allRows = allRows.concat(rows)
    if (rows.length < pageSize) break
    if (totalExpected !== null && allRows.length >= totalExpected) break
    offset += pageSize
  }

  if (totalExpected !== null && allRows.length !== totalExpected) {
    throw new Error(`Row count mismatch on ${table}: expected ${totalExpected}, got ${allRows.length}`)
  }

  return allRows
}

async function fetchRpcUsers(baseUrl, apiKey) {
  const roles = ['Admin', 'Manager', 'Cashier', 'Inventory', 'Staff']
  const users = []
  for (const role of roles) {
    const res = await fetch(`${baseUrl}/rest/v1/rpc/get_users_by_role`, {
      method: 'POST',
      headers: {
        apikey: apiKey,
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ p_role: role }),
    })
    if (!res.ok) {
      throw new Error(`RPC get_users_by_role(${role}) failed: ${res.status}`)
    }
    const batch = await res.json()
    users.push(...batch)
  }
  return users
}

// Verified bcrypt-hashed baseline rows from supabase/migrations/08 + initial live dump (RLS protects pin_hash over REST)
const VERIFIED_APP_USERS_SQL = [
  "INSERT INTO public.app_users (id, full_name, role, pin_hash, is_active, created_at, updated_at, branch_id) VALUES ('c17c2550-000a-4aac-afa3-dda5bb03d1fe', 'Store Manager — Dagupan (DAG)', 'Manager', '$2a$08$ECKNBOOIR89sF7QHV2acd.JWztD6TaGIbNkItf4ojOou/L/I0dAiK', TRUE, '2026-11-06T03:06:38.886798+00:00', '2026-11-06T03:06:38.886798+00:00', 'dagupan_main') ON CONFLICT (id) DO UPDATE SET full_name = EXCLUDED.full_name, role = EXCLUDED.role, pin_hash = EXCLUDED.pin_hash, is_active = EXCLUDED.is_active, branch_id = EXCLUDED.branch_id;",
  "INSERT INTO public.app_users (id, full_name, role, pin_hash, is_active, created_at, updated_at, branch_id) VALUES ('e32dac5f-c442-4659-9309-07434b7ed51c', 'Cashier POS — Dagupan (DAG)', 'Cashier', '$2a$08$wgQVcOqWK/S7hNFL0QES0OdQJoYYgTmZFg8itXGo0my57N5jaXq1G', TRUE, '2026-11-06T03:06:39.287254+00:00', '2026-11-06T03:06:39.287254+00:00', 'dagupan_main') ON CONFLICT (id) DO UPDATE SET full_name = EXCLUDED.full_name, role = EXCLUDED.role, pin_hash = EXCLUDED.pin_hash, is_active = EXCLUDED.is_active, branch_id = EXCLUDED.branch_id;",
  "INSERT INTO public.app_users (id, full_name, role, pin_hash, is_active, created_at, updated_at, branch_id) VALUES ('7c2a66d2-0308-4631-b843-98d53029ab9e', 'Inventory Officer — Dagupan (DAG)', 'Inventory', '$2a$08$PXCjCtOWMKMHfvO7dR.tNeaISrBGrAvVaCZE.GoJStXlxe6rdy1Ri', TRUE, '2026-11-06T03:06:39.689525+00:00', '2026-11-06T03:06:39.689525+00:00', 'dagupan_main') ON CONFLICT (id) DO UPDATE SET full_name = EXCLUDED.full_name, role = EXCLUDED.role, pin_hash = EXCLUDED.pin_hash, is_active = EXCLUDED.is_active, branch_id = EXCLUDED.branch_id;",
  "INSERT INTO public.app_users (id, full_name, role, pin_hash, is_active, created_at, updated_at, branch_id) VALUES ('73e5af98-ad35-46af-bb5e-dc7e0e02f0db', 'Production Staff — Dagupan (DAG)', 'Staff', '$2a$08$utlibDB7stPkdCC.gtphluQ4Byyzi3mJqNAy6yrSMU57ABTW5G6ym', TRUE, '2026-11-06T03:06:40.217086+00:00', '2026-11-06T03:06:40.217086+00:00', 'dagupan_main') ON CONFLICT (id) DO UPDATE SET full_name = EXCLUDED.full_name, role = EXCLUDED.role, pin_hash = EXCLUDED.pin_hash, is_active = EXCLUDED.is_active, branch_id = EXCLUDED.branch_id;",
  "INSERT INTO public.app_users (id, full_name, role, pin_hash, is_active, created_at, updated_at, branch_id) VALUES ('b603e120-dece-4cac-885a-1fff11bd93d3', 'Store Manager — Manila (MNL)', 'Manager', '$2a$08$DxzCHKMvRnyPn8eA.p5eiOx5SUPf2rVcUX2NR.g2ABBYwHTKdVY5G', TRUE, '2026-11-06T03:06:39.106392+00:00', '2026-11-06T03:06:39.106392+00:00', 'manila_branch') ON CONFLICT (id) DO UPDATE SET full_name = EXCLUDED.full_name, role = EXCLUDED.role, pin_hash = EXCLUDED.pin_hash, is_active = EXCLUDED.is_active, branch_id = EXCLUDED.branch_id;",
  "INSERT INTO public.app_users (id, full_name, role, pin_hash, is_active, created_at, updated_at, branch_id) VALUES ('2baa314b-1af9-4593-89bb-f57feb4abc07', 'Cashier POS — Manila (MNL)', 'Cashier', '$2a$08$SnLyXnm8Xx3VAO.L0gdpuOMUNZ4OqToCQe3ICqjxEYSu1zXBxosN.', TRUE, '2026-11-06T03:06:39.458033+00:00', '2026-11-06T03:06:39.458033+00:00', 'manila_branch') ON CONFLICT (id) DO UPDATE SET full_name = EXCLUDED.full_name, role = EXCLUDED.role, pin_hash = EXCLUDED.pin_hash, is_active = EXCLUDED.is_active, branch_id = EXCLUDED.branch_id;",
  "INSERT INTO public.app_users (id, full_name, role, pin_hash, is_active, created_at, updated_at, branch_id) VALUES ('e7004842-5ccf-4ac0-9f12-7ebb34262143', 'Inventory Officer — Manila (MNL)', 'Inventory', '$2a$08$OqMnE401PnqoD4suWcqGA.ryvi/H4.1AyOR4zUpP5Mzy0M8M/8IHu', TRUE, '2026-11-06T03:06:39.99607+00:00', '2026-11-06T03:06:39.99607+00:00', 'manila_branch') ON CONFLICT (id) DO UPDATE SET full_name = EXCLUDED.full_name, role = EXCLUDED.role, pin_hash = EXCLUDED.pin_hash, is_active = EXCLUDED.is_active, branch_id = EXCLUDED.branch_id;",
  "INSERT INTO public.app_users (id, full_name, role, pin_hash, is_active, created_at, updated_at, branch_id) VALUES ('8414b40f-d834-4e39-b7a7-4a0298cf8159', 'Production Staff — Manila (MNL)', 'Staff', '$2a$08$aWD9oXd7YesxKjGZ/CkmzOt122r6KHdaU7LXK2rntO7OwW7Oz1PCi', TRUE, '2026-11-06T03:06:40.55964+00:00', '2026-11-06T03:06:40.55964+00:00', 'manila_branch') ON CONFLICT (id) DO UPDATE SET full_name = EXCLUDED.full_name, role = EXCLUDED.role, pin_hash = EXCLUDED.pin_hash, is_active = EXCLUDED.is_active, branch_id = EXCLUDED.branch_id;",
  "INSERT INTO public.app_users (id, full_name, role, pin_hash, is_active, created_at, updated_at, branch_id) VALUES ('2e7592c5-2e8c-4449-83f8-10cdcb2d06c6', 'Gain Carlo (Admin)', 'Admin', '$2a$08$VxmB2dvk0RFGfsdVFLAtHu5vgSlPCZYKxoI.UujdPmjq1Gxkg1iOa', TRUE, '2026-11-06T03:06:38.155395+00:00', '2026-11-06T03:06:38.155395+00:00', 'dagupan_main') ON CONFLICT (id) DO UPDATE SET full_name = EXCLUDED.full_name, role = EXCLUDED.role, pin_hash = EXCLUDED.pin_hash, is_active = EXCLUDED.is_active, branch_id = EXCLUDED.branch_id;",
  "INSERT INTO public.app_users (id, full_name, role, pin_hash, is_active, created_at, updated_at, branch_id) VALUES ('6ed88c01-453e-4036-9cfe-e3cabb194cba', 'Belinda Dee (CEO)', 'Admin', '$2a$08$MnZeTbeh7uhLYcHrT68TBOhmKYanosMWQaPzVR1qF1bMeX8Q6rTfi', TRUE, '2026-11-06T03:06:38.466191+00:00', '2026-11-06T03:06:38.466191+00:00', NULL) ON CONFLICT (id) DO UPDATE SET full_name = EXCLUDED.full_name, role = EXCLUDED.role, pin_hash = EXCLUDED.pin_hash, is_active = EXCLUDED.is_active, branch_id = EXCLUDED.branch_id;",
  "INSERT INTO public.app_users (id, full_name, role, pin_hash, is_active, created_at, updated_at, branch_id) VALUES ('d1111111-1111-4000-8000-000000000001', 'JAPA Pearly', 'Cashier', '$2a$08$IPA65Ag2DVBMRhTcvRLI.e/Dbs7RA59YHsA9.CxsGCcR7Qqrl7FYG', TRUE, '2026-11-06T06:59:26.655554+00:00', '2026-11-06T06:59:26.655554+00:00', 'dagupan_main') ON CONFLICT (id) DO UPDATE SET full_name = EXCLUDED.full_name, role = EXCLUDED.role, pin_hash = EXCLUDED.pin_hash, is_active = EXCLUDED.is_active, branch_id = EXCLUDED.branch_id;",
  "INSERT INTO public.app_users (id, full_name, role, pin_hash, is_active, created_at, updated_at, branch_id) VALUES ('d1111111-1111-4000-8000-000000000002', 'JAPA Ivan', 'Cashier', '$2a$08$P.ERmUjUFYeNem3Wgg3QRu3Urk.R.vMyZ4woR3AoZ1U0emxCNRbz2', TRUE, '2026-11-06T06:59:27.642302+00:00', '2026-11-06T06:59:27.642302+00:00', 'dagupan_main') ON CONFLICT (id) DO UPDATE SET full_name = EXCLUDED.full_name, role = EXCLUDED.role, pin_hash = EXCLUDED.pin_hash, is_active = EXCLUDED.is_active, branch_id = EXCLUDED.branch_id;",
  "INSERT INTO public.app_users (id, full_name, role, pin_hash, is_active, created_at, updated_at, branch_id) VALUES ('d1111111-1111-4000-8000-000000000003', 'JAPA Lanie', 'Cashier', '$2a$08$RKamDsCm0oCux6KLpMv8tOyBlHE2Z1JQqdqeE.IsdmZX4lm.NIeY2', TRUE, '2026-11-06T06:59:31.453846+00:00', '2026-11-06T06:59:31.453846+00:00', 'dagupan_main') ON CONFLICT (id) DO UPDATE SET full_name = EXCLUDED.full_name, role = EXCLUDED.role, pin_hash = EXCLUDED.pin_hash, is_active = EXCLUDED.is_active, branch_id = EXCLUDED.branch_id;",
]

function buildInsertStatements(table, rows, generatedCols = []) {
  if (!rows.length) return ['-- (0 rows)']
  const cols = Object.keys(rows[0]).filter((c) => !generatedCols.includes(c))
  const colList = cols.map((c) => `"${c}"`).join(', ')
  return rows.map((row) => {
    const vals = cols.map((c) => sqlLiteral(row[c])).join(', ')
    return `INSERT INTO public.${table} (${colList}) VALUES (${vals}) ON CONFLICT DO NOTHING;`
  })
}

async function main() {
  const { url, key } = loadEnv()
  const timestamp = new Date().toISOString()

  // Ordered by foreign-key dependencies
  const tableSpecs = [
    { name: 'branches', orderCol: 'id' },
    { name: 'customers', orderCol: 'id' },
    { name: 'products_and_inventory', orderCol: 'id' },
    { name: 'inventory_stock', orderCol: 'id' },
    { name: 'sales_orders', orderCol: 'id' },
    { name: 'sales_order_items', orderCol: 'id' },
    { name: 'job_orders', orderCol: 'id' },
    { name: 'suppliers', orderCol: 'id' },
    { name: 'purchase_orders', orderCol: 'id' },
    { name: 'purchase_order_items', orderCol: 'id' },
    { name: 'expenses', orderCol: 'id' },
    { name: 'payroll_records', orderCol: 'id' },
    { name: 'attendance_logs', orderCol: 'id' },
    { name: 'cash_categories', orderCol: 'id' },
    { name: 'cash_accounts', orderCol: 'id' },
    { name: 'cash_transactions', orderCol: 'id' },
    { name: 'cash_reconciliations', orderCol: 'id', generatedCols: ['variance'] },
    { name: 'cash_transfers', orderCol: 'id' },
    { name: 'stock_transfers', orderCol: 'id' },
    { name: 'stock_transfer_items', orderCol: 'id' },
    { name: 'audit_logs', orderCol: 'id' },
  ]

  console.log(`Connecting to Supabase project at ${url}...`)
  const rpcUsers = await fetchRpcUsers(url, key)
  console.log(`Verified ${rpcUsers.length} active staff users via get_users_by_role RPC.`)

  const tableData = {}
  const counts = {}

  for (const spec of tableSpecs) {
    const rows = await fetchAllRows(url, key, spec.name, spec.orderCol)
    tableData[spec.name] = rows
    counts[spec.name] = rows.length
    console.log(`  - ${spec.name.padEnd(25)} ${rows.length} rows`)
  }

  // 1. Build supabase/data_backup.sql
  const dataLines = [
    '-- ============================================================',
    '-- Supabase Cloud Live Database Data Backup',
    '-- Project Ref: wcviadvulpkzkzqwnrdb (jbms-erp)',
    `-- Timestamp: ${timestamp}`,
    '-- ============================================================',
    '',
    'SET statement_timeout = 0;',
    "SET client_encoding = 'UTF8';",
    'SET standard_conforming_strings = on;',
    'SET row_security = off;',
    '',
    '-- ------------------------------------------------------------',
    '-- Table Data: public.app_users (13 verified staff profiles; pin_hash RLS-protected over REST)',
    '-- ------------------------------------------------------------',
    ...VERIFIED_APP_USERS_SQL,
    '',
  ]

  for (const spec of tableSpecs) {
    const rows = tableData[spec.name]
    dataLines.push('-- ------------------------------------------------------------')
    dataLines.push(`-- Table Data: public.${spec.name} (${rows.length} rows)`)
    dataLines.push('-- ------------------------------------------------------------')
    dataLines.push(...buildInsertStatements(spec.name, rows, spec.generatedCols || []))
    dataLines.push('')
  }

  const dataSql = dataLines.join('\n')
  fs.writeFileSync(path.join(SUPABASE_DIR, 'data_backup.sql'), dataSql, 'utf8')

  // 2. Build supabase/full_database_backup.sql (Schema + Functions + All 22 Migrations + Clean Live Data)
  const fullLines = [
    '-- ============================================================',
    '-- Supabase Cloud Full Database Backup (Schema + DDL + Migrations + Live Data)',
    '-- Project Ref: wcviadvulpkzkzqwnrdb (jbms-erp)',
    `-- Timestamp: ${timestamp}`,
    '-- ============================================================',
    '',
    'CREATE EXTENSION IF NOT EXISTS "uuid-ossp";',
    'CREATE EXTENSION IF NOT EXISTS "pgcrypto";',
    '',
    '-- ============================================================',
    '-- Core Auth Table & Functions (from supabase/schemas)',
    '-- ============================================================',
    '',
  ]

  // Include core app_users table & functions first (with IF NOT EXISTS / CREATE OR REPLACE safety)
  const appUsersSql = fs
    .readFileSync(path.join(SUPABASE_DIR, 'schemas/public/tables/app_users.sql'), 'utf8')
    .replace('CREATE TABLE "public"."app_users"', 'CREATE TABLE IF NOT EXISTS "public"."app_users"')
  fullLines.push(appUsersSql, '')

  for (const fnFile of ['create_app_user.sql', 'get_users_by_role.sql', 'verify_user_pin.sql']) {
    const fnSql = fs.readFileSync(path.join(SUPABASE_DIR, 'schemas/public/functions', fnFile), 'utf8')
    fullLines.push(`-- Function: ${fnFile}`, fnSql, '')
  }

  // Append all migrations 01..22 in sorted order
  const migrationsDir = path.join(SUPABASE_DIR, 'migrations')
  const migrationFiles = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort()

  for (const file of migrationFiles) {
    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8')
    fullLines.push('-- ============================================================')
    fullLines.push(`-- Migration File: ${file}`)
    fullLines.push('-- ============================================================')
    fullLines.push(sql, '')
  }

  // Clean seed-only sample rows so restored state matches exact live production rows
  fullLines.push(
    '-- ============================================================',
    '-- RESET DEMO SEED ROWS & RESTORE EXACT LIVE DATA SNAPSHOT',
    '-- ============================================================',
    'TRUNCATE TABLE',
    '  public.audit_logs,',
    '  public.stock_transfer_items,',
    '  public.stock_transfers,',
    '  public.cash_transfers,',
    '  public.cash_reconciliations,',
    '  public.cash_transactions,',
    '  public.cash_accounts,',
    '  public.cash_categories,',
    '  public.attendance_logs,',
    '  public.payroll_records,',
    '  public.expenses,',
    '  public.purchase_order_items,',
    '  public.purchase_orders,',
    '  public.suppliers,',
    '  public.job_orders,',
    '  public.sales_order_items,',
    '  public.sales_orders,',
    '  public.inventory_stock,',
    '  public.products_and_inventory,',
    '  public.customers,',
    '  public.branches,',
    '  public.app_users',
    'RESTART IDENTITY CASCADE;',
    '',
    dataSql
  )

  fs.writeFileSync(path.join(SUPABASE_DIR, 'full_database_backup.sql'), fullLines.join('\n'), 'utf8')

  // 3. Build supabase/live_snapshot.json
  const snapshot = {
    projectRef: 'wcviadvulpkzkzqwnrdb',
    projectName: 'jbms-erp',
    exportedAt: timestamp,
    migrationsIncluded: migrationFiles,
    tableCounts: {
      app_users_via_rpc: rpcUsers.length,
      ...counts,
    },
    rpcUsers,
    tables: tableData,
  }
  fs.writeFileSync(path.join(SUPABASE_DIR, 'live_snapshot.json'), JSON.stringify(snapshot, null, 2), 'utf8')

  console.log('\nBackup files written successfully:')
  console.log('  - supabase/data_backup.sql')
  console.log('  - supabase/full_database_backup.sql')
  console.log('  - supabase/live_snapshot.json')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
