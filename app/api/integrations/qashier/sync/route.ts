import crypto from 'node:crypto'
import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import {
  createServiceClient,
  getSupabaseServiceStatus,
  SupabaseServiceConfigError,
} from '@/lib/supabase/service'
import {
  DEFAULT_QASHIER_STORE_MAP,
  dedupeByKey,
  normalizeCashLogRecord,
  normalizeCustomerRecord,
  normalizeDailyReportRecord,
  normalizeSalesRecord,
  resolveJbmsBranchId,
  type JbmsBranchId,
} from '@/lib/qashier/normalizers'
import { qashierSyncPayloadSchema } from '@/lib/qashier/sync-schema'

const UPSERT_CHUNK_SIZE = 400

function isAllowedCorsOrigin(origin: string | null): boolean {
  if (!origin) return false
  const allowedExtId = process.env.JBMS_QASHIER_EXTENSION_ID?.trim()
  if (allowedExtId) {
    if (origin === `chrome-extension://${allowedExtId}`) return true
  } else if (origin.startsWith('chrome-extension://')) {
    return true
  }
  return origin === 'https://hq.qashier.com'
}

function buildCorsHeaders(request: NextRequest): HeadersInit {
  const origin = request.headers.get('origin')
  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, x-jbms-sync-secret, x-vercel-protection-bypass',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  }
  if (isAllowedCorsOrigin(origin)) {
    headers['Access-Control-Allow-Origin'] = origin!
  }
  return headers
}

function jsonWithCors(request: NextRequest, body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: buildCorsHeaders(request),
  })
}

function timingSafeSecretEqual(provided: string | null, expected: string | undefined): boolean {
  if (!provided || !expected) return false
  const digestA = crypto.createHash('sha256').update(provided).digest()
  const digestB = crypto.createHash('sha256').update(expected).digest()
  return crypto.timingSafeEqual(digestA, digestB)
}

async function loadStoreMap(supabase: ReturnType<typeof createServiceClient>) {
  const storeMap = { ...DEFAULT_QASHIER_STORE_MAP }
  const { data, error } = await supabase
    .from('qashier_stores')
    .select('qashier_store_id, branch_id, store_name, is_active')
    .eq('is_active', true)

  if (!error && Array.isArray(data)) {
    for (const row of data) {
      if (row.qashier_store_id && (row.branch_id === 'dagupan_main' || row.branch_id === 'manila_branch')) {
        storeMap[row.qashier_store_id] = {
          branchId: row.branch_id as JbmsBranchId,
          storeName: String(row.store_name || row.qashier_store_id),
        }
      }
    }
  }
  return storeMap
}

async function upsertInChunks(
  supabase: ReturnType<typeof createServiceClient>,
  table: string,
  rows: Array<Record<string, unknown>>,
  onConflict: string
) {
  let total = 0
  for (let i = 0; i < rows.length; i += UPSERT_CHUNK_SIZE) {
    const chunk = rows.slice(i, i + UPSERT_CHUNK_SIZE)
    const { error } = await supabase.from(table).upsert(chunk, { onConflict })
    if (error) {
      throw new Error(`Supabase upsert error on ${table} (${error.code || 'unknown'}): ${error.message}`)
    }
    total += chunk.length
  }
  return total
}

export async function OPTIONS(request: NextRequest) {
  return new NextResponse(null, {
    status: 204,
    headers: buildCorsHeaders(request),
  })
}

export async function GET(request: NextRequest) {
  const expectedSecret = process.env.JBMS_QASHIER_SYNC_SECRET?.trim()
  const providedSecret = request.headers.get('x-jbms-sync-secret')
  const config = getSupabaseServiceStatus()

  if (!expectedSecret) {
    return jsonWithCors(
      request,
      {
        ok: false,
        error: 'JBMS_QASHIER_SYNC_SECRET is not configured on the JBMS ERP server.',
        config,
      },
      503
    )
  }

  if (!timingSafeSecretEqual(providedSecret, expectedSecret)) {
    return jsonWithCors(request, { ok: false, error: 'Unauthorized sync secret' }, 401)
  }

  if (!config.hasServiceRoleKey || !config.hasUrl) {
    return jsonWithCors(
      request,
      {
        ok: true,
        ready: false,
        config,
        tablesReady: false,
        message: 'Sync secret verified, but SUPABASE_SERVICE_ROLE_KEY is not set yet.',
      },
      200
    )
  }

  try {
    const supabase = createServiceClient()
    const { data: recentRuns, error } = await supabase
      .from('qashier_sync_runs')
      .select('id, dataset_type, branch_id, status, records_received, records_upserted, created_at')
      .order('created_at', { ascending: false })
      .limit(8)

    if (error) {
      return jsonWithCors(request, {
        ok: true,
        ready: false,
        config,
        tablesReady: false,
        tableError: error.message,
      })
    }

    return jsonWithCors(request, {
      ok: true,
      ready: true,
      config,
      tablesReady: true,
      recentRuns: recentRuns || [],
    })
  } catch (err) {
    return jsonWithCors(
      request,
      {
        ok: false,
        error: err instanceof Error ? err.message : 'Health check failed',
      },
      500
    )
  }
}

export async function POST(request: NextRequest) {
  const expectedSecret = process.env.JBMS_QASHIER_SYNC_SECRET?.trim()
  if (!expectedSecret) {
    return jsonWithCors(
      request,
      { ok: false, error: 'JBMS_QASHIER_SYNC_SECRET is not configured on server.' },
      503
    )
  }

  const providedSecret = request.headers.get('x-jbms-sync-secret')
  if (!timingSafeSecretEqual(providedSecret, expectedSecret)) {
    return jsonWithCors(request, { ok: false, error: 'Unauthorized: invalid x-jbms-sync-secret' }, 401)
  }

  let bodyJson: unknown
  try {
    bodyJson = await request.json()
  } catch {
    return jsonWithCors(request, { ok: false, error: 'Invalid JSON request body' }, 400)
  }

  const parsed = qashierSyncPayloadSchema.safeParse(bodyJson)
  if (!parsed.success) {
    return jsonWithCors(
      request,
      {
        ok: false,
        error: 'Validation failed',
        issues: parsed.error.issues,
      },
      400
    )
  }

  const payload = parsed.data
  let supabase: ReturnType<typeof createServiceClient>
  try {
    supabase = createServiceClient()
  } catch (err) {
    const status = err instanceof SupabaseServiceConfigError ? 503 : 500
    return jsonWithCors(
      request,
      { ok: false, error: err instanceof Error ? err.message : 'Supabase service error' },
      status
    )
  }

  const storeMap = await loadStoreMap(supabase)
  const branchId = payload.qashierStoreId ? resolveJbmsBranchId(payload.qashierStoreId, storeMap) : null

  if ((payload.dataset === 'CASH_MANAGEMENT' || payload.dataset === 'SALES' || payload.dataset === 'DAILY_REPORT') && !branchId) {
    return jsonWithCors(
      request,
      {
        ok: false,
        error: `Unknown qashierStoreId "${payload.qashierStoreId}" — register it in public.qashier_stores first.`,
      },
      400
    )
  }

  let received = 0
  let upserted = 0

  try {
    if (payload.dataset === 'CASH_MANAGEMENT' && branchId && payload.qashierStoreId) {
      const rawRecords = payload.records || []
      received = rawRecords.length
      const normalized = dedupeByKey(
        rawRecords.map((rec, idx) => normalizeCashLogRecord(rec, branchId, payload.qashierStoreId!, idx)),
        (r) => r.deterministic_hash
      )
      upserted = await upsertInChunks(supabase, 'qashier_cash_logs', normalized, 'deterministic_hash')
    } else if (payload.dataset === 'SALES' && branchId && payload.qashierStoreId) {
      const rawRecords = payload.records || []
      received = rawRecords.length
      const normalized = dedupeByKey(
        rawRecords.map((rec, idx) => normalizeSalesRecord(rec, branchId, payload.qashierStoreId!, idx)),
        (r) => `${r.branch_id}::${r.receipt_no}`
      )
      upserted = await upsertInChunks(supabase, 'qashier_sales', normalized, 'branch_id,receipt_no')
    } else if (payload.dataset === 'DAILY_REPORT' && branchId && payload.qashierStoreId && payload.report) {
      received = 1
      const row = normalizeDailyReportRecord(
        payload.report.salesInfo,
        payload.report.salesChart ?? null,
        payload.report.latestTransactionTime ?? null,
        branchId,
        payload.qashierStoreId,
        payload.report.reportDate
      )
      upserted = await upsertInChunks(supabase, 'qashier_daily_reports', [row], 'branch_id,report_date')
    } else if (payload.dataset === 'CUSTOMERS') {
      const rawRecords = payload.records || []
      received = rawRecords.length
      const normalized = dedupeByKey(
        rawRecords
          .map((rec) => normalizeCustomerRecord(rec, storeMap))
          .filter((r): r is NonNullable<typeof r> => r !== null),
        (r) => r.qashier_customer_id
      )
      upserted = await upsertInChunks(supabase, 'qashier_customers', normalized, 'qashier_customer_id')
    }

    const { data: runRow } = await supabase
      .from('qashier_sync_runs')
      .insert({
        dataset_type: payload.dataset,
        branch_id: branchId,
        qashier_store_id: payload.qashierStoreId || null,
        source_mode: payload.sourceMode,
        records_received: received,
        records_upserted: upserted,
        status: 'SUCCESS',
        metadata: {
          windowStart: payload.windowStart || null,
          windowEnd: payload.windowEnd || null,
          reportDate: payload.report?.reportDate || null,
        },
      })
      .select('id')
      .single()

    return jsonWithCors(request, {
      ok: true,
      dataset: payload.dataset,
      branchId,
      qashierStoreId: payload.qashierStoreId || null,
      recordsReceived: received,
      recordsUpserted: upserted,
      syncRunId: runRow?.id || null,
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unexpected sync failure'
    await supabase
      .from('qashier_sync_runs')
      .insert({
        dataset_type: payload.dataset,
        branch_id: branchId,
        qashier_store_id: payload.qashierStoreId || null,
        source_mode: payload.sourceMode,
        records_received: received,
        records_upserted: upserted,
        status: 'ERROR',
        error_message: message,
      })
      .then(() => {})

    return jsonWithCors(request, { ok: false, error: message }, 500)
  }
}
