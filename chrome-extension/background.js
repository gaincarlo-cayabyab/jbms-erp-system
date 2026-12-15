const INSPECTOR_STORAGE_KEY = 'jbms_qashier_inspector_v1'
const BRIDGE_STORAGE_KEY = 'jbms_qashier_bridge_v1'
const POLL_ALARM_NAME = 'jbms_qashier_auto_poll'
const MIN_POLL_INTERVAL_MINUTES = 1
const MAX_RETRY_QUEUE = 50
const MAX_ENDPOINTS = 80

const VERIFIED_STORES = {
  dagupan_main: { storeId: 'Rpx3vSc4eveZLOmEH6je', branchCode: 'dagupan_main', storeName: 'JAPA GLOBAL DAGUPAN' },
  manila_branch: { storeId: 'v6ChceZvUgXbQ6xQqJxZ', branchCode: 'manila_branch', storeName: 'JAPA GLOBAL MANILA' },
}

let writeQueue = Promise.resolve()
let activeSyncPromise = null

function enqueueStorageTask(taskFn) {
  writeQueue = writeQueue.then(taskFn).catch((err) => {
    console.error('[JBMS Qashier Bridge] storage task error:', err)
  })
  return writeQueue
}

function emptyInspectorState() {
  return {
    version: '1.0.0',
    startedAt: new Date().toISOString(),
    lastCapturedAt: null,
    totalHits: 0,
    discoveredStores: {},
    captures: [],
  }
}

function defaultBridgeState() {
  return {
    config: {
      erpBaseUrl: 'http://localhost:3000',
      syncSecret: '',
      vercelBypassSecret: '',
      qashierClientId: 'SA0UpMfUUMYBereWjWtf',
      enabledBranches: {
        dagupan_main: true,
        manila_branch: true,
      },
      autoSyncEnabled: false,
      pollIntervalMinutes: 2,
    },
    status: {
      state: 'IDLE', // 'IDLE' | 'SYNCING' | 'ACTIVE' | 'AUTH_EXPIRED' | 'RATE_LIMITED' | 'ERROR'
      message: 'Configure JBMS ERP URL & Sync Secret, then click Sync Now.',
      lastSyncAt: null,
      lastSuccessAt: null,
      lastCounts: {
        cashLogs: 0,
        sales: 0,
        dailyReports: 0,
        customers: 0,
      },
      authPausedAt: null,
    },
    retryQueue: [],
  }
}

async function getBridgeState() {
  const stored = await chrome.storage.local.get(BRIDGE_STORAGE_KEY)
  const def = defaultBridgeState()
  const raw = stored[BRIDGE_STORAGE_KEY] || {}
  return {
    config: {
      ...def.config,
      ...(raw.config || {}),
      enabledBranches: {
        ...def.config.enabledBranches,
        ...(raw.config?.enabledBranches || {}),
      },
    },
    status: {
      ...def.status,
      ...(raw.status || {}),
      lastCounts: {
        ...def.status.lastCounts,
        ...(raw.status?.lastCounts || {}),
      },
    },
    retryQueue: Array.isArray(raw.retryQueue) ? raw.retryQueue : [],
  }
}

async function saveBridgeState(updater) {
  return enqueueStorageTask(async () => {
    const current = await getBridgeState()
    const next = typeof updater === 'function' ? updater(current) : { ...current, ...updater }
    await chrome.storage.local.set({ [BRIDGE_STORAGE_KEY]: next })
    return next
  })
}

async function updateActionBadge(bridgeState) {
  try {
    const s = bridgeState.status.state
    if (s === 'AUTH_EXPIRED') {
      await chrome.action.setBadgeBackgroundColor({ color: '#E11D48' })
      await chrome.action.setBadgeText({ text: 'AUTH' })
      return
    }
    if (s === 'RATE_LIMITED') {
      await chrome.action.setBadgeBackgroundColor({ color: '#D97706' })
      await chrome.action.setBadgeText({ text: '429' })
      return
    }
    if (s === 'SYNCING') {
      await chrome.action.setBadgeBackgroundColor({ color: '#0284C7' })
      await chrome.action.setBadgeText({ text: '...' })
      return
    }
    if (bridgeState.retryQueue.length > 0) {
      await chrome.action.setBadgeBackgroundColor({ color: '#D97706' })
      await chrome.action.setBadgeText({ text: `Q${bridgeState.retryQueue.length}` })
      return
    }
    if (bridgeState.config.autoSyncEnabled) {
      await chrome.action.setBadgeBackgroundColor({ color: '#059669' })
      await chrome.action.setBadgeText({ text: 'ON' })
      return
    }
    await chrome.action.setBadgeText({ text: '' })
  } catch {
    // ignore badge errors
  }
}

async function configureAlarm(bridgeState) {
  await chrome.alarms.clear(POLL_ALARM_NAME)
  if (bridgeState.config.autoSyncEnabled) {
    const mins = Math.max(MIN_POLL_INTERVAL_MINUTES, Number(bridgeState.config.pollIntervalMinutes) || 2)
    await chrome.alarms.create(POLL_ALARM_NAME, { periodInMinutes: mins })
  }
}

function buildErpEndpoint(erpBaseUrl) {
  return `${String(erpBaseUrl || 'http://localhost:3000').trim().replace(/\/+$/, '')}/api/integrations/qashier/sync`
}

function buildErpHeaders(syncSecret, vercelBypassSecret, includeJson = false) {
  const headers = {
    'x-jbms-sync-secret': syncSecret || '',
  }
  if (includeJson) headers['Content-Type'] = 'application/json'
  if (vercelBypassSecret) headers['x-vercel-protection-bypass'] = vercelBypassSecret
  return headers
}

async function postBatchToErp(erpBaseUrl, syncSecret, batchPayload, vercelBypassSecret = '') {
  const endpoint = buildErpEndpoint(erpBaseUrl)
  const res = await fetch(endpoint, {
    method: 'POST',
    credentials: 'include',
    headers: buildErpHeaders(syncSecret, vercelBypassSecret, true),
    body: JSON.stringify(batchPayload),
  })
  const text = await res.text()
  let parsed = null
  try {
    parsed = JSON.parse(text)
  } catch {
    parsed = null
  }
  if (!res.ok || !parsed?.ok) {
    const errMsg = parsed?.error || `HTTP ${res.status} from JBMS ERP (${text.slice(0, 140)})`
    const err = new Error(errMsg)
    err.httpStatus = res.status
    throw err
  }
  return parsed
}

async function flushRetryQueue(state) {
  if (!state.retryQueue.length || !state.config.syncSecret) return { state, flushed: 0 }
  const remaining = []
  let flushed = 0
  let stoppedDueToNetwork = false

  for (const item of state.retryQueue) {
    if (stoppedDueToNetwork) {
      remaining.push(item)
      continue
    }
    try {
      await postBatchToErp(state.config.erpBaseUrl, state.config.syncSecret, item, state.config.vercelBypassSecret)
      flushed++
    } catch (err) {
      if (err?.httpStatus && err.httpStatus >= 400 && err.httpStatus < 500 && err.httpStatus !== 429) {
        // Drop invalid 4xx payload so queue doesn't poison forever
        console.warn('[JBMS Qashier Bridge] Dropping rejected queue batch:', err.message)
      } else {
        remaining.push(item)
        stoppedDueToNetwork = true
      }
    }
  }

  const next = await saveBridgeState((cur) => ({
    ...cur,
    retryQueue: remaining.slice(-MAX_RETRY_QUEUE),
  }))
  return { state: next, flushed }
}

async function findActiveQashierTab() {
  const tabs = await chrome.tabs.query({ url: 'https://hq.qashier.com/*' })
  if (!tabs || tabs.length === 0) return null
  const active = tabs.find((t) => t.active)
  return active || tabs[0]
}

async function handleTabPullError(pullResult) {
  if (pullResult?.authError) {
    const isRate = pullResult.status === 429
    await chrome.alarms.clear(POLL_ALARM_NAME)
    const state = await saveBridgeState((cur) => ({
      ...cur,
      config: {
        ...cur.config,
        autoSyncEnabled: false,
      },
      status: {
        ...cur.status,
        state: isRate ? 'RATE_LIMITED' : 'AUTH_EXPIRED',
        message: isRate
          ? 'Paused (HTTP 429 rate limit) — wait a few minutes before retrying.'
          : 'Session Expired — please log in or refresh hq.qashier.com.',
        authPausedAt: new Date().toISOString(),
      },
    }))
    await updateActionBadge(state)
    return { ok: false, error: state.status.message, state }
  }

  const state = await saveBridgeState((cur) => ({
    ...cur,
    status: {
      ...cur.status,
      state: 'ERROR',
      message: pullResult?.error || 'Failed reading QashierHQ data.',
    },
  }))
  await updateActionBadge(state)
  return { ok: false, error: state.status.message, state }
}

async function runSyncCycle(options = {}) {
  if (activeSyncPromise) {
    if (options?.sourceMode === 'ACTIVE_POLL') {
      return { ok: false, skipped: true, error: 'Sync already in progress.' }
    }
    const curState = await getBridgeState()
    return { ok: false, error: 'A sync is already running — wait a few seconds and retry.', state: curState }
  }
  activeSyncPromise = executeSyncCycleInternal(options).finally(() => {
    activeSyncPromise = null
  })
  return activeSyncPromise
}

async function executeSyncCycleInternal({ daysBack = 0, customerPagesLimit = 1, skipStorePull = false, sourceMode = 'ACTIVE_POLL' } = {}) {
  const CUSTOMER_CHUNK_PAGES = 8
  let state = await getBridgeState()

  if (!state.config.erpBaseUrl || !state.config.syncSecret) {
    state = await saveBridgeState((cur) => ({
      ...cur,
      status: {
        ...cur.status,
        state: 'ERROR',
        message: 'Set JBMS ERP URL & Sync Secret under ERP Server Settings first.',
      },
    }))
    await updateActionBadge(state)
    return { ok: false, error: state.status.message }
  }

  state = await saveBridgeState((cur) => ({
    ...cur,
    status: {
      ...cur.status,
      state: 'SYNCING',
      message: skipStorePull
        ? 'Syncing full Qashier customer directory...'
        : daysBack > 0
          ? `Running ${daysBack + 1}-day backfill from QashierHQ...`
          : 'Syncing QashierHQ → JBMS ERP...',
    },
  }))
  await updateActionBadge(state)

  // Flush queued payloads first
  const flushRes = await flushRetryQueue(state)
  state = flushRes.state

  const tab = await findActiveQashierTab()
  if (!tab?.id) {
    state = await saveBridgeState((cur) => ({
      ...cur,
      status: {
        ...cur.status,
        state: cur.config.autoSyncEnabled ? 'ACTIVE' : 'IDLE',
        message: 'Waiting for open https://hq.qashier.com tab to read session.',
      },
    }))
    await updateActionBadge(state)
    return { ok: false, error: state.status.message }
  }

  const enabledStores = Object.values(VERIFIED_STORES).filter((s) => state.config.enabledBranches[s.branchCode] !== false)
  if (!skipStorePull && enabledStores.length === 0) {
    state = await saveBridgeState((cur) => ({
      ...cur,
      status: {
        ...cur.status,
        state: 'ERROR',
        message: 'Enable at least one branch (Dagupan or Manila).',
      },
    }))
    await updateActionBadge(state)
    return { ok: false, error: state.status.message }
  }

  const counts = { cashLogs: 0, sales: 0, dailyReports: 0, customers: 0 }
  const queuedBatches = []
  let fatalErpError = null
  let pagesRemaining = Math.max(0, Number(customerPagesLimit ?? 0))
  let nextCustomerToken = null
  let iteration = 0

  while (iteration === 0 || (nextCustomerToken && pagesRemaining > 0)) {
    const chunkPages = pagesRemaining > 0 ? Math.min(CUSTOMER_CHUNK_PAGES, pagesRemaining) : 0
    const isFollowUpCustomerChunk = iteration > 0
    if (isFollowUpCustomerChunk) {
      state = await saveBridgeState((cur) => ({
        ...cur,
        status: {
          ...cur.status,
          state: 'SYNCING',
          lastCounts: { ...counts },
          message: `Syncing customers... (${counts.customers} synced so far)`,
        },
      }))
    }

    let pullResult
    try {
      pullResult = await chrome.tabs.sendMessage(tab.id, {
        type: 'RUN_QASHIER_PULL',
        payload: {
          clientId: state.config.qashierClientId || 'SA0UpMfUUMYBereWjWtf',
          stores: enabledStores,
          daysBack: isFollowUpCustomerChunk ? 0 : daysBack,
          skipStorePull: isFollowUpCustomerChunk ? true : Boolean(skipStorePull),
          customerPagesLimit: chunkPages,
          customerStartToken: nextCustomerToken,
          timeoutMs: daysBack > 0 ? 120_000 : 90_000,
        },
      })
    } catch {
      if (isFollowUpCustomerChunk) {
        fatalErpError = `Interrupted after saving ${counts.customers} customers — refresh hq.qashier.com and retry.`
        break
      }
      state = await saveBridgeState((cur) => ({
        ...cur,
        status: {
          ...cur.status,
          state: 'ERROR',
          message: 'Could not reach QashierHQ tab script — refresh hq.qashier.com (F5) once.',
        },
      }))
      await updateActionBadge(state)
      return { ok: false, error: state.status.message }
    }

    if (!pullResult?.ok) {
      if (isFollowUpCustomerChunk && !pullResult?.authError) {
        fatalErpError = `Partial customer sync (${counts.customers} saved): ${pullResult?.error || 'Chunk failed'}`
        break
      }
      const errOut = await handleTabPullError(pullResult)
      return { ok: false, error: errOut.error, state: errOut.state }
    }

    const batches = Array.isArray(pullResult.batches) ? pullResult.batches : []
    for (const batch of batches) {
      const payload = { ...batch, sourceMode }
      try {
        const res = await postBatchToErp(state.config.erpBaseUrl, state.config.syncSecret, payload, state.config.vercelBypassSecret)
        if (batch.dataset === 'CASH_MANAGEMENT') counts.cashLogs += Number(res.recordsUpserted || 0)
        if (batch.dataset === 'SALES') counts.sales += Number(res.recordsUpserted || 0)
        if (batch.dataset === 'DAILY_REPORT') counts.dailyReports += Number(res.recordsUpserted || 0)
        if (batch.dataset === 'CUSTOMERS') counts.customers += Number(res.recordsUpserted || 0)
      } catch (err) {
        if (err?.httpStatus === 401 || err?.httpStatus === 400) {
          fatalErpError = err.message
          break
        }
        queuedBatches.push(payload)
      }
    }

    if (fatalErpError) break
    const fetchedPages = Math.max(chunkPages > 0 ? Number(pullResult.customerPagesFetched || chunkPages) : 0, 0)
    pagesRemaining = Math.max(0, pagesRemaining - fetchedPages)
    nextCustomerToken = pullResult.nextCustomerToken || null
    iteration++
  }

  const nowIso = new Date().toISOString()
  state = await saveBridgeState((cur) => {
    const combinedQueue = [...cur.retryQueue, ...queuedBatches].slice(-MAX_RETRY_QUEUE)
    if (fatalErpError) {
      return {
        ...cur,
        status: {
          ...cur.status,
          state: 'ERROR',
          lastSyncAt: nowIso,
          lastCounts: counts,
          message: `JBMS ERP sync note: ${fatalErpError}`,
        },
      }
    }
    const okMsg =
      queuedBatches.length > 0
        ? `ERP offline — queued ${queuedBatches.length} batch(es) in retry buffer.`
        : `Synced ${counts.cashLogs} cash · ${counts.sales} sales · ${counts.dailyReports} reports · ${counts.customers} customers.`

    return {
      ...cur,
      retryQueue: combinedQueue,
      status: {
        ...cur.status,
        state: cur.config.autoSyncEnabled ? 'ACTIVE' : 'IDLE',
        lastSyncAt: nowIso,
        lastSuccessAt: queuedBatches.length === 0 ? nowIso : cur.status.lastSuccessAt,
        lastCounts: counts,
        message: okMsg,
        authPausedAt: null,
      },
    }
  })

  await updateActionBadge(state)
  return { ok: !fatalErpError, state }
}

// --- Phase 1 Diagnostics Inspector Helpers (retained in collapsible drawer) ---
function extractQueryHint(record) {
  try {
    const sample = record.requestBody?.sample
    if (sample && typeof sample === 'object') {
      const col = sample?.structuredQuery?.from?.[0]?.collectionId
      if (col) return `fs:${col}`
      if (Array.isArray(sample?.documents) && sample.documents[0]) {
        const parts = String(sample.documents[0]).split('/documents/')
        if (parts[1]) return `fs:${parts[1].split('/').slice(0, 2).join('/')}`
      }
    }
    const decodedTargets = record.requestBody?.decodedTargets
    if (Array.isArray(decodedTargets) && decodedTargets.length > 0) {
      const cols = decodedTargets
        .map((t) => {
          const sq = t?.addTarget?.query?.structuredQuery
          if (sq?.from?.[0]?.collectionId) return sq.from[0].collectionId
          const doc = t?.addTarget?.documents?.documents?.[0]
          if (doc) return String(doc).split('/documents/')[1] || doc
          return null
        })
        .filter(Boolean)
      if (cols.length > 0) return `fs-sub:${cols.slice(0, 3).join(',')}`
    }
    if (record.responseSample?.format === 'firestore-webchannel' && Array.isArray(record.responseSample.collections) && record.responseSample.collections.length > 0) {
      return `fs-doc:${record.responseSample.collections.slice(0, 3).join(',')}`
    }
    const route = String(record.pageRoute || '').split('?')[0].replace(/^\//, '')
    if (/firestore\.googleapis\.com/i.test(record.origin || '')) {
      return `fs-route:${route || 'root'}`
    }
  } catch {
    // ignore
  }
  return null
}

function classifyDatasetCategory(record) {
  const path = String(record.pathname || '').toLowerCase()
  const queryHint = String(extractQueryHint(record) || '').toLowerCase()
  const sampleStr = `${path} ${queryHint} ${JSON.stringify(record.queryParams || {})}`.toLowerCase()

  if (/(\/flags|\/events|accounts:lookup|effective-banners|gn-mail|chat\/hq|rbac\/check|loan\/facility|getentitlements)/i.test(path)) {
    return 'AUTH_OR_UI'
  }
  if (/(cash[_-]?manage|drawer|tally|float|reconcil|payout|cash[_-]?(in|out)|shift)/i.test(sampleStr)) {
    return 'CASH_MANAGEMENT'
  }
  if (/(customer|member|client|loyalty|crm)/i.test(sampleStr)) {
    return 'CUSTOMERS'
  }
  if (/(sale|order|receipt|transact|report|payment|invoice|full[_-]?report)/i.test(sampleStr)) {
    return 'SALES_TRANSACTIONS'
  }
  if (/(store|branch|outlet|merchant|shop|location)/i.test(sampleStr)) {
    return 'STORES'
  }
  const page = String(record.pageRoute || '').toLowerCase()
  if (/cash-management/i.test(page) && /firestore|api|v\d/i.test(`${record.origin} ${path}`)) return 'CASH_MANAGEMENT'
  if (/(transaction|report|sale|order)/i.test(page)) return 'SALES_TRANSACTIONS'
  if (/customer/i.test(page)) return 'CUSTOMERS'
  return 'OTHER'
}

function extractStoreHints(record, targetMap) {
  const qp = record.queryParams || {}
  const storeIdParam = qp.storeId || qp.store_id || qp.outletId || qp.outlet_id || qp.branchId || qp.merchantId || null

  function unwrapFs(v) {
    if (v && typeof v === 'object' && 'stringValue' in v) return v.stringValue
    return v
  }

  function scanObject(obj, depth) {
    if (!obj || typeof obj !== 'object' || depth > 8) return
    if (Array.isArray(obj)) {
      for (const item of obj.slice(0, 15)) scanObject(item, depth + 1)
      return
    }
    const rawId =
      unwrapFs(obj.storeId) || unwrapFs(obj.store_id) || unwrapFs(obj.outletId) || unwrapFs(obj.branchId) || (obj.storeName || obj.branchName ? unwrapFs(obj.id) : null)
    const rawName = unwrapFs(obj.storeName) || unwrapFs(obj.store_name) || unwrapFs(obj.branchName) || unwrapFs(obj.outletName) || unwrapFs(obj.shopName) || unwrapFs(obj.name)
    if (rawId && typeof rawName === 'string' && /(dagupan|manila|japa|branch|store|hub|main)/i.test(rawName)) {
      const key = String(rawId)
      targetMap[key] = { storeId: key, name: rawName, sourcePath: record.pathname, lastSeenAt: record.capturedAt }
    }
    for (const val of Object.values(obj)) {
      if (val && typeof val === 'object') scanObject(val, depth + 1)
    }
  }

  scanObject(record.responseSample, 0)
  return storeIdParam ? String(storeIdParam) : null
}

function buildSignatureKey(record, storeHint) {
  const host = (() => {
    try {
      return new URL(record.url).host
    } catch {
      return 'unknown-host'
    }
  })()
  const queryHint = extractQueryHint(record)
  return `${record.method}:${host}${record.pathname}:${queryHint || 'plain'}:${storeHint || 'all'}`
}

async function recordCapture(payload) {
  return enqueueStorageTask(async () => {
    const stored = await chrome.storage.local.get(INSPECTOR_STORAGE_KEY)
    const state = stored[INSPECTOR_STORAGE_KEY] || emptyInspectorState()

    const category = classifyDatasetCategory(payload)
    const storeHint = extractStoreHints(payload, state.discoveredStores)
    const signatureKey = buildSignatureKey(payload, storeHint)

    const existingIdx = state.captures.findIndex((c) => c.signatureKey === signatureKey)
    const prevEntry = existingIdx >= 0 ? state.captures[existingIdx] : null

    let resolvedSample = payload.responseSample
    let resolvedSchema = payload.responseSchema
    if (
      prevEntry?.responseSample?.format === 'firestore-webchannel' &&
      (prevEntry.responseSample.documents?.length || 0) > 0 &&
      (!resolvedSample || (resolvedSample.format === 'firestore-webchannel' && (resolvedSample.documents?.length || 0) === 0))
    ) {
      resolvedSample = prevEntry.responseSample
      resolvedSchema = prevEntry.responseSchema
    }

    const entry = {
      signatureKey,
      category,
      storeHint,
      hitCount: prevEntry ? prevEntry.hitCount + 1 : 1,
      firstCapturedAt: prevEntry ? prevEntry.firstCapturedAt : payload.capturedAt,
      lastCapturedAt: payload.capturedAt,
      pageRoute: payload.pageRoute,
      method: payload.method,
      url: payload.url,
      origin: payload.origin,
      pathname: payload.pathname,
      queryParams: payload.queryParams,
      credentials: payload.credentials,
      requestHeaderNames: payload.requestHeaderNames,
      authHints: payload.authHints,
      requestBody: payload.requestBody,
      status: payload.status,
      contentType: payload.contentType,
      contentDisposition: payload.contentDisposition || '',
      responseSchema: resolvedSchema,
      responseSample: resolvedSample,
    }

    if (existingIdx >= 0) state.captures.splice(existingIdx, 1)
    state.captures.unshift(entry)
    if (state.captures.length > MAX_ENDPOINTS) state.captures = state.captures.slice(0, MAX_ENDPOINTS)
    state.lastCapturedAt = payload.capturedAt
    state.totalHits = (state.totalHits || 0) + 1

    await chrome.storage.local.set({ [INSPECTOR_STORAGE_KEY]: state })
  })
}

// --- Lifecycle & Listeners ---
chrome.runtime.onInstalled.addListener(() => {
  enqueueStorageTask(async () => {
    const bridge = await getBridgeState()
    await chrome.storage.local.set({ [BRIDGE_STORAGE_KEY]: bridge })
    await configureAlarm(bridge)
    await updateActionBadge(bridge)
  })
})

chrome.runtime.onStartup.addListener(async () => {
  const bridge = await getBridgeState()
  await configureAlarm(bridge)
  await updateActionBadge(bridge)
})

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === POLL_ALARM_NAME) {
    void runSyncCycle({ daysBack: 0, customerPagesLimit: 1, sourceMode: 'ACTIVE_POLL' })
  }
})

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || !message.type) return false

  if (message.type === 'QASHIER_API_CAPTURE' && message.payload) {
    recordCapture(message.payload).then(() => sendResponse({ ok: true }))
    return true
  }

  if (message.type === 'QASHIER_PASSIVE_DATASET' && message.payload) {
    ;(async () => {
      const state = await getBridgeState()
      if (!state.config.autoSyncEnabled || !state.config.syncSecret) return
      try {
        await postBatchToErp(state.config.erpBaseUrl, state.config.syncSecret, {
          dataset: message.payload.dataset,
          qashierClientId: state.config.qashierClientId,
          sourceMode: 'PASSIVE_CAPTURE',
          records: message.payload.records || [],
        }, state.config.vercelBypassSecret)
      } catch {
        // Silent fallback on passive forward
      }
    })().then(() => sendResponse({ ok: true }))
    return true
  }

  if (message.type === 'GET_ALL_STATE') {
    ;(async () => {
      const [bridge, stored] = await Promise.all([getBridgeState(), chrome.storage.local.get(INSPECTOR_STORAGE_KEY)])
      sendResponse({ ok: true, bridge, inspector: stored[INSPECTOR_STORAGE_KEY] || emptyInspectorState() })
    })()
    return true
  }

  if (message.type === 'SAVE_CONFIG') {
    ;(async () => {
      const next = await saveBridgeState((cur) => ({
        ...cur,
        config: {
          ...cur.config,
          ...(message.config || {}),
          pollIntervalMinutes: Math.max(MIN_POLL_INTERVAL_MINUTES, Number(message.config?.pollIntervalMinutes ?? cur.config.pollIntervalMinutes) || 2),
        },
        status: {
          ...cur.status,
          state: message.config?.autoSyncEnabled ? 'ACTIVE' : 'IDLE',
        },
      }))
      await configureAlarm(next)
      await updateActionBadge(next)
      sendResponse({ ok: true, bridge: next })
    })()
    return true
  }

  if (message.type === 'TEST_ERP_CONNECTION') {
    ;(async () => {
      const state = await getBridgeState()
      const baseUrl = message.erpBaseUrl ?? state.config.erpBaseUrl
      const secret = message.syncSecret ?? state.config.syncSecret
      const bypass = message.vercelBypassSecret ?? state.config.vercelBypassSecret
      try {
        const res = await fetch(buildErpEndpoint(baseUrl), {
          method: 'GET',
          credentials: 'include',
          headers: buildErpHeaders(secret, bypass, false),
        })
        const data = await res.json().catch(() => null)
        if (!res.ok) {
          sendResponse({ ok: false, error: data?.error || `HTTP ${res.status}` })
          return
        }
        sendResponse({ ok: true, health: data })
      } catch (err) {
        sendResponse({ ok: false, error: err instanceof Error ? err.message : 'Network error reaching JBMS ERP' })
      }
    })()
    return true
  }

  if (message.type === 'TRIGGER_SYNC') {
    runSyncCycle({
      daysBack: Number(message.daysBack || 0),
      customerPagesLimit: Number(message.customerPagesLimit ?? 1),
      skipStorePull: Boolean(message.skipStorePull),
      sourceMode: 'MANUAL_SYNC',
    }).then((res) => sendResponse(res))
    return true
  }

  if (message.type === 'CLEAR_CAPTURES') {
    enqueueStorageTask(async () => {
      const fresh = emptyInspectorState()
      await chrome.storage.local.set({ [INSPECTOR_STORAGE_KEY]: fresh })
      sendResponse({ ok: true, inspector: fresh })
    })
    return true
  }

  return false
})
