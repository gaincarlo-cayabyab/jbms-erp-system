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

function classifyDatasetCategory(record) {
  const haystack = `${record.pathname} ${record.pageRoute} ${JSON.stringify(record.queryParams || {})}`.toLowerCase()
  if (/(cash[_-]?manage|drawer|tally|float|reconcil|payout|cash[_-]?(in|out)|shift)/i.test(haystack)) {
    return 'CASH_MANAGEMENT'
  }
  if (/(customer|member|client|loyalty|crm)/i.test(haystack)) {
    return 'CUSTOMERS'
  }
  if (/(sale|order|receipt|transact|report|payment|invoice|full[_-]?report)/i.test(haystack)) {
    return 'SALES_TRANSACTIONS'
  }
  if (/(store|branch|outlet|merchant|shop|location)/i.test(haystack)) {
    return 'STORES'
  }
  return 'OTHER'
}

function extractStoreHints(record, targetMap) {
  const qp = record.queryParams || {}
  const storeIdParam = qp.storeId || qp.store_id || qp.outletId || qp.outlet_id || qp.branchId || qp.merchantId || null

  function scanObject(obj, depth) {
    if (!obj || typeof obj !== 'object' || depth > 4) return
    if (Array.isArray(obj)) {
      for (const item of obj.slice(0, 15)) {
        scanObject(item, depth + 1)
      }
      return
    }
    const candidateId = obj.storeId || obj.store_id || obj.outletId || obj.branchId || (obj.storeName || obj.branchName ? obj.id : null)
    const candidateName = obj.storeName || obj.store_name || obj.branchName || obj.outletName || obj.shopName || obj.name
    if (candidateId && typeof candidateName === 'string' && /(dagupan|manila|japa|branch|store|hub|main)/i.test(candidateName)) {
      const key = String(candidateId)
      targetMap[key] = {
        storeId: key,
        name: candidateName,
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
  return `${record.method}:${host}${record.pathname}:${storeHint || 'all'}`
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
    const entry = {
      signatureKey,
      category,
      storeHint,
      hitCount: existingIdx >= 0 ? state.captures[existingIdx].hitCount + 1 : 1,
      firstCapturedAt: existingIdx >= 0 ? state.captures[existingIdx].firstCapturedAt : payload.capturedAt,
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
      responseSchema: payload.responseSchema,
      responseSample: payload.responseSample,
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
