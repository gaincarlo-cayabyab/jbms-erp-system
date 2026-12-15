const STORAGE_KEY = 'jbms_qashier_inspector_v1'
const MAX_ENDPOINTS = 80

let writeQueue = Promise.resolve()

function enqueueStorageTask(taskFn) {
  writeQueue = writeQueue.then(taskFn).catch((err) => {
    console.error('[JBMS Qashier Inspector] storage task error:', err)
  })
  return writeQueue
}

function emptyState() {
  return {
    version: '0.1.0',
    startedAt: new Date().toISOString(),
    lastCapturedAt: null,
    totalHits: 0,
    discoveredStores: {},
    captures: [],
  }
}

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

  // Do not mislabel generic auth/flags/analytics/chat chrome endpoints as Cash Management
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
  // Fallback to active page route for Firestore/generic data queries
  const page = String(record.pageRoute || '').toLowerCase()
  if (/cash-management/i.test(page) && /firestore|api|v\d/i.test(`${record.origin} ${path}`)) {
    return 'CASH_MANAGEMENT'
  }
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
      for (const item of obj.slice(0, 15)) {
        scanObject(item, depth + 1)
      }
      return
    }
    const rawId =
      unwrapFs(obj.storeId) ||
      unwrapFs(obj.store_id) ||
      unwrapFs(obj.outletId) ||
      unwrapFs(obj.branchId) ||
      (obj.storeName || obj.branchName ? unwrapFs(obj.id) : null)
    const rawName =
      unwrapFs(obj.storeName) ||
      unwrapFs(obj.store_name) ||
      unwrapFs(obj.branchName) ||
      unwrapFs(obj.outletName) ||
      unwrapFs(obj.shopName) ||
      unwrapFs(obj.name)
    if (rawId && typeof rawName === 'string' && /(dagupan|manila|japa|branch|store|hub|main)/i.test(rawName)) {
      const key = String(rawId)
      targetMap[key] = {
        storeId: key,
        name: rawName,
        sourcePath: record.pathname,
        lastSeenAt: record.capturedAt,
      }
    }
    for (const val of Object.values(obj)) {
      if (val && typeof val === 'object') {
        scanObject(val, depth + 1)
      }
    }
  }

  scanObject(record.responseSample, 0)

  if (storeIdParam && !targetMap[String(storeIdParam)]) {
    targetMap[String(storeIdParam)] = {
      storeId: String(storeIdParam),
      name: '(discovered via query param — inspect sample rows)',
      sourcePath: record.pathname,
      lastSeenAt: record.capturedAt,
    }
  }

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

async function updateBadge(count) {
  try {
    await chrome.action.setBadgeBackgroundColor({ color: '#4F46E5' })
    await chrome.action.setBadgeText({ text: count > 0 ? String(count) : '' })
  } catch {
    // ignore badge errors
  }
}

async function recordCapture(payload) {
  return enqueueStorageTask(async () => {
    const stored = await chrome.storage.local.get(STORAGE_KEY)
    const state = stored[STORAGE_KEY] || emptyState()

    const category = classifyDatasetCategory(payload)
    const storeHint = extractStoreHints(payload, state.discoveredStores)
    const signatureKey = buildSignatureKey(payload, storeHint)

    const existingIdx = state.captures.findIndex((c) => c.signatureKey === signatureKey)
    const prevEntry = existingIdx >= 0 ? state.captures[existingIdx] : null

    // Keep rich decoded sample instead of letting an empty final WebChannel ping overwrite captured documents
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

    if (existingIdx >= 0) {
      state.captures.splice(existingIdx, 1)
    }
    state.captures.unshift(entry)
    if (state.captures.length > MAX_ENDPOINTS) {
      state.captures = state.captures.slice(0, MAX_ENDPOINTS)
    }

    state.lastCapturedAt = payload.capturedAt
    state.totalHits = (state.totalHits || 0) + 1

    await chrome.storage.local.set({ [STORAGE_KEY]: state })
    await updateBadge(state.captures.length)
  })
}

chrome.runtime.onInstalled.addListener(() => {
  enqueueStorageTask(async () => {
    const stored = await chrome.storage.local.get(STORAGE_KEY)
    if (!stored[STORAGE_KEY]) {
      await chrome.storage.local.set({ [STORAGE_KEY]: emptyState() })
    } else {
      await updateBadge((stored[STORAGE_KEY].captures || []).length)
    }
  })
})

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || !message.type) return false

  if (message.type === 'QASHIER_API_CAPTURE' && message.payload) {
    recordCapture(message.payload).then(() => sendResponse({ ok: true }))
    return true
  }

  if (message.type === 'GET_STATE') {
    enqueueStorageTask(async () => {
      const stored = await chrome.storage.local.get(STORAGE_KEY)
      sendResponse({ ok: true, state: stored[STORAGE_KEY] || emptyState() })
    })
    return true
  }

  if (message.type === 'CLEAR_CAPTURES') {
    enqueueStorageTask(async () => {
      const fresh = emptyState()
      await chrome.storage.local.set({ [STORAGE_KEY]: fresh })
      await updateBadge(0)
      sendResponse({ ok: true, state: fresh })
    })
    return true
  }

  return false
})
