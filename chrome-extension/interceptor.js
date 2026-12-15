(function installJbmsQashierBridge() {
  if (window.__JBMS_QASHIER_INSPECTOR_INSTALLED__) return
  window.__JBMS_QASHIER_INSPECTOR_INSTALLED__ = true

  const MESSAGE_SOURCE = 'JBMS_QASHIER_INSPECTOR'
  const DEFAULT_FIREBASE_API_KEY = 'AIzaSyDZ-DBPKLhKD-9XA3cxTAqO12RqxVPgZ_I'
  const DEFAULT_FIREBASE_GMPID = '1:330838799777:web:68a4246664a16471'
  const MAX_TEXT_LENGTH = 5_000_000
  const MAX_ARRAY_SAMPLE = 8
  const MAX_DEPTH = 12

  // Kept strictly inside page closure memory — never logged, persisted to disk, or exported.
  const liveSession = {
    bearerToken: null,
    firebaseApiKey: DEFAULT_FIREBASE_API_KEY,
    firebaseGmpId: DEFAULT_FIREBASE_GMPID,
    lastTokenSeenAt: null,
  }

  const IGNORED_EXTENSIONS = /\.(js|mjs|css|map|png|jpe?g|gif|svg|webp|ico|woff2?|ttf|eot)(\?|$)/i
  const IGNORED_HOSTS = [
    'google-analytics.com',
    'googletagmanager.com',
    'analytics.google.com',
    'sentry.io',
    'hotjar.com',
    'intercom.io',
    'intercomcdn.com',
    'doubleclick.net',
    'connect.facebook.net',
    'mixpanel.com',
    'amplitude.com',
    'segment.io',
    'segment.com',
    'fonts.googleapis.com',
    'fonts.gstatic.com',
    'datadoghq.com',
    'clarity.ms',
  ]

  const SENSITIVE_KEY_RE =
    /(password|passcode|pin_?hash|refresh_?token|access_?token|id_?token|session_?token|client_?secret|api_?key|authorization|cookie|private_?key|signature)/i

  function isJwtNearExpiry(jwt) {
    if (!jwt || typeof jwt !== 'string') return true
    try {
      const parts = jwt.split('.')
      if (parts.length < 2) return false
      const payloadJson = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/')))
      if (!payloadJson?.exp) return false
      return Date.now() >= Number(payloadJson.exp) * 1000 - 20_000
    } catch {
      return false
    }
  }

  function updateSessionHintsFromHeaders(headers, rawUrl) {
    try {
      if (!headers) return
      const authVal = headers.get('authorization') || ''
      if (/^Bearer\s+\S+/i.test(authVal)) {
        const token = authVal.replace(/^Bearer\s+/i, '').trim()
        if (token && !isJwtNearExpiry(token)) {
          liveSession.bearerToken = token
          liveSession.lastTokenSeenAt = Date.now()
        }
      }
      const apiKey = headers.get('x-goog-api-key') || (rawUrl ? new URL(rawUrl, window.location.origin).searchParams.get('key') : null)
      if (apiKey && apiKey.startsWith('AIza')) {
        liveSession.firebaseApiKey = apiKey
      }
      const gmpId = headers.get('x-firebase-gmpid')
      if (gmpId) {
        liveSession.firebaseGmpId = gmpId
      }
    } catch {
      // ignore
    }
  }

  function readTokenFromIndexedDb() {
    return new Promise((resolve) => {
      let settled = false
      const finish = (val) => {
        if (settled) return
        settled = true
        resolve(val)
      }
      const guard = setTimeout(() => finish(null), 3000)
      try {
        if (typeof indexedDB === 'undefined') {
          clearTimeout(guard)
          return finish(null)
        }
        const req = indexedDB.open('firebaseLocalStorageDb')
        req.onerror = () => {
          clearTimeout(guard)
          finish(null)
        }
        req.onblocked = () => {
          clearTimeout(guard)
          finish(null)
        }
        req.onupgradeneeded = () => {
          // Do not create empty DB if Qashier didn't create it
          try {
            req.transaction?.abort()
          } catch {
            // ignore
          }
          clearTimeout(guard)
          finish(null)
        }
        req.onsuccess = () => {
          try {
            const db = req.result
            if (!db.objectStoreNames.contains('firebaseLocalStorage')) {
              db.close()
              clearTimeout(guard)
              return finish(null)
            }
            const tx = db.transaction('firebaseLocalStorage', 'readonly')
            const store = tx.objectStore('firebaseLocalStorage')
            const allReq = store.getAll()
            allReq.onerror = () => {
              db.close()
              clearTimeout(guard)
              finish(null)
            }
            allReq.onsuccess = () => {
              const items = allReq.result || []
              for (const row of items) {
                const token = row?.value?.stsTokenManager?.accessToken
                const exp = Number(row?.value?.stsTokenManager?.expirationTime || 0)
                const apiKey = row?.value?.apiKey
                if (apiKey && typeof apiKey === 'string' && apiKey.startsWith('AIza')) {
                  liveSession.firebaseApiKey = apiKey
                }
                if (typeof token === 'string' && token.length > 50 && (!exp || exp > Date.now() + 15_000)) {
                  db.close()
                  clearTimeout(guard)
                  return finish(token)
                }
              }
              db.close()
              clearTimeout(guard)
              finish(null)
            }
          } catch {
            clearTimeout(guard)
            finish(null)
          }
        }
      } catch {
        clearTimeout(guard)
        finish(null)
      }
    })
  }

  async function resolveFreshBearerToken() {
    if (liveSession.bearerToken && !isJwtNearExpiry(liveSession.bearerToken)) {
      return liveSession.bearerToken
    }
    const idbToken = await readTokenFromIndexedDb()
    if (idbToken) {
      liveSession.bearerToken = idbToken
      liveSession.lastTokenSeenAt = Date.now()
      return idbToken
    }
    return liveSession.bearerToken
  }

  function getManilaDateParts(offsetDays = 0) {
    const nowMs = Date.now() + 8 * 3600 * 1000 + offsetDays * 86_400_000
    const d = new Date(nowMs)
    const yyyy = d.getUTCFullYear()
    const mm = String(d.getUTCMonth() + 1).padStart(2, '0')
    const dd = String(d.getUTCDate()).padStart(2, '0')
    return {
      dateStr: `${yyyy}-${mm}-${dd}`,
      startMs: Date.UTC(yyyy, d.getUTCMonth(), d.getUTCDate(), 0, 0, 0, 0) - 8 * 3600 * 1000,
      endMs: Date.UTC(yyyy, d.getUTCMonth(), d.getUTCDate(), 23, 59, 59, 999) - 8 * 3600 * 1000,
      nextMidnightIso: new Date(Date.UTC(yyyy, d.getUTCMonth(), d.getUTCDate() + 1, 0, 0, 0, 0) - 8 * 3600 * 1000).toISOString(),
    }
  }

  function buildWindowRange(daysBack = 0) {
    const startPart = getManilaDateParts(-Math.max(0, daysBack))
    const todayPart = getManilaDateParts(0)
    return {
      reportDate: todayPart.dateStr,
      startDateStr: startPart.dateStr,
      startIso: new Date(startPart.startMs).toISOString(),
      endIso: todayPart.nextMidnightIso,
      startMs: startPart.startMs,
      endMs: todayPart.endMs,
      todayStartMs: todayPart.startMs,
      todayEndMs: todayPart.endMs,
      todayStartIso: new Date(todayPart.startMs).toISOString(),
      todayEndIso: new Date(todayPart.endMs).toISOString(),
    }
  }

  async function readOnlyJsonRequest(nativeFetch, url, options) {
    const reqOptions = { ...(options || {}) }
    if (!reqOptions.signal && typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
      reqOptions.signal = AbortSignal.timeout(20_000)
    }
    const res = await nativeFetch(url, reqOptions)
    if (res.status === 401 || res.status === 403 || res.status === 429) {
      return { authError: true, status: res.status, data: null }
    }
    if (!res.ok) {
      const txt = await res.text().catch(() => '')
      throw new Error(`HTTP ${res.status} on ${url}: ${txt.slice(0, 240)}`)
    }
    const data = await res.json()
    return { authError: false, status: res.status, data }
  }

  function shouldInspectUrl(rawUrl) {
    if (!rawUrl || typeof rawUrl !== 'string') return false
    if (rawUrl.startsWith('data:') || rawUrl.startsWith('blob:') || rawUrl.startsWith('chrome-extension:')) {
      return false
    }
    try {
      const parsed = new URL(rawUrl, window.location.origin)
      if (!/^https?:$/i.test(parsed.protocol)) return false
      if (IGNORED_EXTENSIONS.test(parsed.pathname)) return false
      const host = parsed.hostname.toLowerCase()
      if (IGNORED_HOSTS.some((h) => host === h || host.endsWith('.' + h))) return false
      return true
    } catch {
      return false
    }
  }

  function redactStringPreview(key, val) {
    if (typeof val !== 'string') return val
    if (SENSITIVE_KEY_RE.test(key || '')) {
      return `[REDACTED len=${val.length}]`
    }
    if (/^Bearer\s+eyJ/i.test(val)) {
      return `[REDACTED Bearer JWT len=${val.length}]`
    }
    if (val.length > 500) {
      return val.slice(0, 500) + `... [truncated total=${val.length}]`
    }
    return val
  }

  function extractTypeSchema(val, depth) {
    if (val === null) return 'null'
    if (val === undefined) return 'undefined'
    if (Array.isArray(val)) {
      if (val.length === 0) return { type: 'array(empty)', length: 0 }
      if (depth >= MAX_DEPTH) return { type: 'array', length: val.length }
      return {
        type: 'array',
        length: val.length,
        itemSampleSchema: extractTypeSchema(val[0], depth + 1),
      }
    }
    const t = typeof val
    if (t !== 'object') return t
    if (depth >= MAX_DEPTH) return 'object'
    const out = {}
    const keys = Object.keys(val).slice(0, 60)
    for (const k of keys) {
      out[k] = extractTypeSchema(val[k], depth + 1)
    }
    if (Object.keys(val).length > 60) {
      out.__moreKeysCount = Object.keys(val).length - 60
    }
    return out
  }

  function buildBoundedSample(val, depth, parentKey) {
    if (val === null || val === undefined) return val
    if (typeof val === 'string') return redactStringPreview(parentKey, val)
    if (typeof val === 'number' || typeof val === 'boolean') return val
    if (depth >= MAX_DEPTH) return Array.isArray(val) ? `[Array(${val.length})]` : '[Object]'

    if (Array.isArray(val)) {
      const sliced = val.slice(0, MAX_ARRAY_SAMPLE).map((item) => buildBoundedSample(item, depth + 1, parentKey))
      if (val.length > MAX_ARRAY_SAMPLE) {
        sliced.push(`... (+${val.length - MAX_ARRAY_SAMPLE} more rows omitted)`)
      }
      return sliced
    }

    const out = {}
    const keys = Object.keys(val).slice(0, 60)
    for (const k of keys) {
      out[k] = SENSITIVE_KEY_RE.test(k)
        ? `[REDACTED type=${typeof val[k]}]`
        : buildBoundedSample(val[k], depth + 1, k)
    }
    if (Object.keys(val).length > 60) {
      out.__omittedKeys = Object.keys(val).length - 60
    }
    return out
  }

  function classifyHeaders(rawHeaders) {
    const names = []
    const authHints = []

    const entries =
      rawHeaders instanceof Headers
        ? Array.from(rawHeaders.entries())
        : Array.isArray(rawHeaders)
          ? rawHeaders
          : rawHeaders && typeof rawHeaders === 'object'
            ? Object.entries(rawHeaders)
            : []

    for (const [rawName, rawVal] of entries) {
      const name = String(rawName).toLowerCase()
      if (!names.includes(name)) names.push(name)
      const strVal = String(rawVal || '')

      if (name === 'authorization' || name.includes('token') || name.includes('api-key') || name.includes('auth')) {
        const parts = strVal.split(/\s+/)
        const scheme = parts.length > 1 ? parts[0] : 'raw'
        const tokenPart = parts.length > 1 ? parts.slice(1).join(' ') : strVal
        authHints.push({
          header: name,
          scheme,
          looksLikeJwt: /^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/.test(tokenPart),
          length: strVal.length,
        })
      } else if (name.startsWith('x-') && strVal.length <= 80 && !SENSITIVE_KEY_RE.test(name)) {
        authHints.push({
          header: name,
          sampleValue: strVal,
        })
      }
    }

    names.sort()
    return { headerNames: names, authHints }
  }

  function parseQuery(parsedUrl) {
    const params = {}
    parsedUrl.searchParams.forEach((v, k) => {
      params[k] = SENSITIVE_KEY_RE.test(k) ? `[REDACTED len=${v.length}]` : v
    })
    return params
  }

  function decodeBodyToString(body) {
    if (!body) return null
    if (typeof body === 'string') return body
    try {
      if (typeof URLSearchParams !== 'undefined' && body instanceof URLSearchParams) {
        return body.toString()
      }
      if (typeof ArrayBuffer !== 'undefined' && (body instanceof ArrayBuffer || ArrayBuffer.isView(body))) {
        return new TextDecoder().decode(body)
      }
      if (typeof FormData !== 'undefined' && body instanceof FormData) {
        const pairs = []
        body.forEach((v, k) => pairs.push(`${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`))
        return pairs.join('&')
      }
    } catch {
      return null
    }
    return null
  }

  function safeParseRequestBody(body) {
    if (!body) return null
    const str = decodeBodyToString(body)
    if (str === null) {
      return `[Non-string body: ${Object.prototype.toString.call(body)}]`
    }
    if (str.length > 50_000) {
      return `[Large body len=${str.length}]`
    }
    try {
      const json = JSON.parse(str)
      return {
        format: 'json',
        schema: extractTypeSchema(json, 0),
        sample: buildBoundedSample(json, 0, ''),
      }
    } catch {
      if (str.includes('=') && (str.includes('req0___data__') || str.includes('&') || str.includes('%'))) {
        try {
          const sp = new URLSearchParams(str)
          const params = {}
          const decodedTargets = []
          sp.forEach((v, k) => {
            if (/^req\d+___data__$/.test(k)) {
              try {
                const parsedTarget = JSON.parse(v)
                decodedTargets.push(buildBoundedSample(parsedTarget, 0, ''))
                params[k] = '[parsed into decodedTargets]'
                return
              } catch {
                // ignore
              }
            }
            params[k] = SENSITIVE_KEY_RE.test(k) ? `[REDACTED len=${v.length}]` : v.slice(0, 600)
          })
          return {
            format: 'form-urlencoded',
            params,
            decodedTargets: decodedTargets.length > 0 ? decodedTargets.slice(0, 10) : undefined,
          }
        } catch {
          // ignore
        }
      }
      return {
        format: 'text',
        preview: redactStringPreview('body', str),
      }
    }
  }

  function extractWebChannelEvents(rawText) {
    if (!rawText || typeof rawText !== 'string') return null
    const parsedFrames = []
    const documents = []
    const collections = new Set()

    const text = rawText.replace(/^\)\]\}'\s*\n?/, '')
    let idx = 0
    while (idx < text.length && parsedFrames.length < 40) {
      const arrStart = text.indexOf('[', idx)
      if (arrStart === -1) break
      let depth = 0
      let inStr = false
      let esc = false
      let endPos = -1
      for (let i = arrStart; i < text.length; i++) {
        const ch = text[i]
        if (esc) {
          esc = false
          continue
        }
        if (ch === '\\' && inStr) {
          esc = true
          continue
        }
        if (ch === '"') {
          inStr = !inStr
          continue
        }
        if (inStr) continue
        if (ch === '[' || ch === '{') depth++
        else if (ch === ']' || ch === '}') {
          depth--
          if (depth === 0) {
            endPos = i
            break
          }
        }
      }
      if (endPos === -1) break
      try {
        parsedFrames.push(JSON.parse(text.slice(arrStart, endPos + 1)))
      } catch {
        // ignore partial chunk
      }
      idx = endPos + 1
    }

    function walkFrames(node) {
      if (!node || typeof node !== 'object') return
      if (Array.isArray(node)) {
        for (const el of node) walkFrames(el)
        return
      }
      if (node.documentChange?.document?.name || node.document?.name) {
        const doc = node.documentChange?.document || node.document
        const docName = String(doc.name || '')
        const relPath = docName.split('/documents/')[1] || docName
        const segs = relPath.split('/').filter(Boolean)
        const collectionPath = segs.filter((_, i) => i % 2 === 0).join('/') || relPath
        if (collectionPath) collections.add(collectionPath)
        if (documents.length < 12) {
          documents.push({
            path: relPath,
            collection: collectionPath,
            fieldsSchema: doc.fields ? extractTypeSchema(doc.fields, 0) : null,
            fieldsSample: doc.fields ? buildBoundedSample(doc.fields, 0, '') : null,
          })
        }
        return
      }
      for (const v of Object.values(node)) {
        if (v && typeof v === 'object') walkFrames(v)
      }
    }

    walkFrames(parsedFrames)

    if (documents.length === 0 && parsedFrames.length === 0) return null
    return {
      format: 'firestore-webchannel',
      collections: Array.from(collections),
      documentCountCaptured: documents.length,
      documents,
      frameCount: parsedFrames.length,
      rawPreview: documents.length === 0 ? text.slice(0, 2500) : undefined,
    }
  }

  function postToBridge(type, payload) {
    try {
      window.postMessage(
        {
          source: MESSAGE_SOURCE,
          type,
          payload,
        },
        window.location.origin
      )
    } catch {
      // Never impact host SPA
    }
  }

  function buildAndEmit(meta, status, contentType, rawResponseData, extraHeaders = {}) {
    try {
      const parsedUrl = new URL(meta.url, window.location.origin)
      let parsedJson = null
      let textPreview = null
      const isWebChannel = /\/google\.firestore\.v1\.Firestore\/Listen/i.test(parsedUrl.pathname)

      if (rawResponseData !== undefined && rawResponseData !== null) {
        if (typeof rawResponseData === 'object') {
          parsedJson = rawResponseData
        } else if (typeof rawResponseData === 'string') {
          const trimmed = rawResponseData.trim()
          if (trimmed.length > 0 && trimmed.length <= MAX_TEXT_LENGTH) {
            if (isWebChannel) {
              const wc = extractWebChannelEvents(trimmed)
              if (wc) {
                parsedJson = wc
              } else {
                textPreview = trimmed.slice(0, 6000)
              }
            } else if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
              try {
                parsedJson = JSON.parse(trimmed)
              } catch {
                textPreview = trimmed.slice(0, 6000)
              }
            } else if (/csv/i.test(contentType || '') || /export|download|csv/i.test(parsedUrl.pathname)) {
              textPreview = trimmed.slice(0, 12_000)
            } else if (/firestore|googleapis\.com|qashier\.com/i.test(parsedUrl.hostname)) {
              textPreview = trimmed.slice(0, 8000)
            }
          } else if (trimmed.length > MAX_TEXT_LENGTH) {
            textPreview = `[Large response len=${rawResponseData.length}]`
          }
        }
      }

      const looksLikeApiPath =
        /\/(api|v\d+|graphql|cash|sale|order|transact|report|customer|store|branch|auth|pos|documents|listen|export|download|csv|xlsx|sheet|summary|statement)/i.test(
          parsedUrl.pathname
        )
      const isJson = Boolean(parsedJson) || /json|csv|spreadsheetml|excel/i.test(contentType || '')
      if (!isJson && !looksLikeApiPath && status < 400) return

      postToBridge('API_CAPTURE', {
        capturedAt: new Date().toISOString(),
        pageRoute: window.location.pathname + window.location.search + window.location.hash,
        method: (meta.method || 'GET').toUpperCase(),
        url: parsedUrl.href,
        origin: parsedUrl.origin,
        pathname: parsedUrl.pathname,
        queryParams: parseQuery(parsedUrl),
        credentials: meta.credentials || 'unknown',
        requestHeaderNames: meta.headerInfo.headerNames,
        authHints: meta.headerInfo.authHints,
        requestBody: meta.requestBodySummary,
        status: Number(status) || 0,
        contentType: contentType || '',
        contentDisposition: extraHeaders.contentDisposition || '',
        responseSchema: parsedJson ? extractTypeSchema(parsedJson, 0) : null,
        responseSample: parsedJson ? buildBoundedSample(parsedJson, 0, '') : textPreview,
      })

      // Notify background if Qashier returns a natural customer list load so passive browsing also helps
      if (status === 200 && parsedJson && /\/v3\/loyalty\/hq\/[^/]+\/customers$/.test(parsedUrl.pathname)) {
        if (Array.isArray(parsedJson.customers) && parsedJson.customers.length > 0) {
          postToBridge('PASSIVE_DATASET', {
            dataset: 'CUSTOMERS',
            records: parsedJson.customers,
          })
        }
      }
    } catch {
      // Passive safety
    }
  }

  function pumpStreamingFetch(meta, response, contentType) {
    try {
      const clone = response.clone()
      if (!clone.body || typeof clone.body.getReader !== 'function') return false
      const reader = clone.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      let docEmissions = 0
      let metaEmissions = 0
      let lastEmitAt = 0

      function flush(force) {
        const now = Date.now()
        if (!force && now - lastEmitAt < 900) return
        if (!buffer.trim()) return
        const hasDocs = buffer.includes('documentChange')
        if (hasDocs) {
          if (docEmissions >= 25) return
          docEmissions++
        } else {
          if (!force && metaEmissions >= 3) return
          metaEmissions++
        }
        lastEmitAt = now
        buildAndEmit(meta, response.status, contentType, buffer)
      }

      ;(async () => {
        try {
          while (docEmissions < 25 && buffer.length < 2_000_000) {
            const { value, done } = await reader.read()
            if (value) {
              buffer += decoder.decode(value, { stream: !done })
              if (buffer.includes('documentChange') || buffer.includes('targetChange') || buffer.length > 500) {
                flush(false)
              }
            }
            if (done) break
          }
          flush(true)
        } catch {
          flush(true)
        }
      })()
      return true
    } catch {
      return false
    }
  }

  // --- Keep unpatched reference for read-only sync pulls ---
  const nativeFetch = window.fetch.bind(window)

  // --- Listen for Read-Only Sync Commands from background.js -> content.js ---
  async function executeReadOnlySync(params) {
    const token = await resolveFreshBearerToken()
    if (!token) {
      return {
        ok: false,
        authError: true,
        status: 401,
        error: 'No active QashierHQ login session token detected. Refresh hq.qashier.com or log in again.',
      }
    }

    const clientId = params.clientId || 'SA0UpMfUUMYBereWjWtf'
    const stores = Array.isArray(params.stores) ? params.stores : []
    const daysBack = Number(params.daysBack || 0)
    const skipStorePull = Boolean(params.skipStorePull)
    const customerPagesLimit = Number(params.customerPagesLimit ?? 0)
    const customerStartToken = typeof params.customerStartToken === 'string' && params.customerStartToken ? params.customerStartToken : null
    const win = buildWindowRange(daysBack)
    const apiKey = liveSession.firebaseApiKey || DEFAULT_FIREBASE_API_KEY

    const firestoreHeaders = {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      'x-goog-api-key': apiKey,
      'x-firebase-gmpid': liveSession.firebaseGmpId || DEFAULT_FIREBASE_GMPID,
      'x-goog-request-params': 'project_id=qashier',
    }

    const qashierHeaders = {
      accept: 'application/json',
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
    }

    const batches = []

    if (!skipStorePull) {
      for (const store of stores) {
      const storeId = store.storeId
      if (!storeId) continue

      // 1. Read-only CashTransaction query from Firestore
      const cashQueryUrl = `https://firestore.googleapis.com/v1/projects/qashier/databases/(default)/documents/Client/${encodeURIComponent(
        clientId
      )}/Store/${encodeURIComponent(storeId)}:runQuery?key=${encodeURIComponent(apiKey)}`

      const cashRes = await readOnlyJsonRequest(nativeFetch, cashQueryUrl, {
        method: 'POST',
        headers: firestoreHeaders,
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: 'CashTransaction' }],
            where: {
              compositeFilter: {
                op: 'AND',
                filters: [
                  { fieldFilter: { field: { fieldPath: 'stillValid' }, op: 'EQUAL', value: { booleanValue: true } } },
                  {
                    fieldFilter: {
                      field: { fieldPath: 'cashTransactionDate' },
                      op: 'GREATER_THAN_OR_EQUAL',
                      value: { timestampValue: win.startIso },
                    },
                  },
                  {
                    fieldFilter: {
                      field: { fieldPath: 'cashTransactionDate' },
                      op: 'LESS_THAN',
                      value: { timestampValue: win.endIso },
                    },
                  },
                ],
              },
            },
            orderBy: [
              { field: { fieldPath: 'cashTransactionDate' }, direction: 'ASCENDING' },
              { field: { fieldPath: '__name__' }, direction: 'ASCENDING' },
            ],
            limit: 2000,
          },
        }),
      })

      if (cashRes.authError) {
        return { ok: false, authError: true, status: cashRes.status, error: `Qashier auth/rate check returned HTTP ${cashRes.status}` }
      }

      const cashDocs = Array.isArray(cashRes.data) ? cashRes.data.filter((row) => row && row.document) : []
      batches.push({
        dataset: 'CASH_MANAGEMENT',
        qashierClientId: clientId,
        qashierStoreId: storeId,
        windowStart: win.startIso,
        windowEnd: win.endIso,
        records: cashDocs,
      })

      // 2. Read-only Transaction query from Firestore
      const txQueryUrl = `https://firestore.googleapis.com/v1/projects/qashier/databases/(default)/documents/Client/${encodeURIComponent(
        clientId
      )}:runQuery?key=${encodeURIComponent(apiKey)}`

      const txRes = await readOnlyJsonRequest(nativeFetch, txQueryUrl, {
        method: 'POST',
        headers: firestoreHeaders,
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: 'Transaction' }],
            where: {
              compositeFilter: {
                op: 'AND',
                filters: [
                  { fieldFilter: { field: { fieldPath: 'stillValid' }, op: 'EQUAL', value: { booleanValue: true } } },
                  { fieldFilter: { field: { fieldPath: 'storeId' }, op: 'EQUAL', value: { stringValue: storeId } } },
                  {
                    fieldFilter: {
                      field: { fieldPath: 'transactionDate' },
                      op: 'GREATER_THAN_OR_EQUAL',
                      value: { timestampValue: win.startIso },
                    },
                  },
                  {
                    fieldFilter: {
                      field: { fieldPath: 'transactionDate' },
                      op: 'LESS_THAN',
                      value: { timestampValue: win.endIso },
                    },
                  },
                ],
              },
            },
            orderBy: [
              { field: { fieldPath: 'transactionDate' }, direction: 'DESCENDING' },
              { field: { fieldPath: '__name__' }, direction: 'DESCENDING' },
            ],
            limit: 2000,
          },
        }),
      })

      if (txRes.authError) {
        return { ok: false, authError: true, status: txRes.status, error: `Qashier auth/rate check returned HTTP ${txRes.status}` }
      }

      const txDocs = Array.isArray(txRes.data) ? txRes.data.filter((row) => row && row.document) : []
      batches.push({
        dataset: 'SALES',
        qashierClientId: clientId,
        qashierStoreId: storeId,
        windowStart: win.startIso,
        windowEnd: win.endIso,
        records: txDocs,
      })

      // 3. Official Today's Reconciled Full Report Snapshot (api1.qashier.com read-only report endpoints)
      const [salesInfoRes, salesChartRes, latestTimeRes] = await Promise.all([
        readOnlyJsonRequest(nativeFetch, 'https://api1.qashier.com/v2/private/core/report/full-report/sales-info', {
          method: 'POST',
          headers: qashierHeaders,
          body: JSON.stringify({
            clientId,
            storeId,
            dateFrom: win.todayStartMs,
            dateTo: win.todayEndMs,
            reportType: 'Offline',
            source: 'hq',
          }),
        }),
        readOnlyJsonRequest(nativeFetch, 'https://api1.qashier.com/v2/private/core/report/full-report/sales-chart', {
          method: 'POST',
          headers: qashierHeaders,
          body: JSON.stringify({
            clientId,
            storeId,
            dateFrom: win.todayStartIso,
            dateTo: win.todayEndIso,
            interval: 'hourly',
            timezone: 'Asia/Manila',
          }),
        }),
        readOnlyJsonRequest(nativeFetch, 'https://api1.qashier.com/v2/private/core/report/full-report/latest-transaction-time', {
          method: 'POST',
          headers: qashierHeaders,
          body: JSON.stringify({
            clientId,
            storeId,
            dateFrom: win.todayStartMs,
            dateTo: win.todayEndMs,
            reportType: 'Offline',
            source: 'hq',
          }),
        }),
      ])

      if (salesInfoRes.authError || salesChartRes.authError || latestTimeRes.authError) {
        const st = salesInfoRes.status || salesChartRes.status || latestTimeRes.status
        return { ok: false, authError: true, status: st, error: `Qashier auth/rate check returned HTTP ${st}` }
      }

      batches.push({
        dataset: 'DAILY_REPORT',
        qashierClientId: clientId,
        qashierStoreId: storeId,
        windowStart: win.todayStartIso,
        windowEnd: win.todayEndIso,
        report: {
          reportDate: win.reportDate,
          salesInfo: salesInfoRes.data || {},
          salesChart: salesChartRes.data || null,
          latestTransactionTime: latestTimeRes.data?.data?.latestTransactionTime ?? null,
        },
      })
      }
    }

    // 4. Optional Paginated Read-Only Customer Directory Pull (GET)
    let nextCustomerToken = null
    let customerPagesFetched = 0
    if (customerPagesLimit > 0) {
      let nextToken = customerStartToken
      const allCustomers = []

      while (customerPagesFetched < customerPagesLimit) {
        const qs = new URLSearchParams({ pageSize: '100' })
        if (nextToken) qs.set('pageToken', nextToken)
        const custUrl = `https://api1.qashier.com/v3/loyalty/hq/${encodeURIComponent(clientId)}/customers?${qs.toString()}`
        const custRes = await readOnlyJsonRequest(nativeFetch, custUrl, {
          method: 'GET',
          headers: {
            accept: 'application/json',
            authorization: `Bearer ${token}`,
          },
        })
        if (custRes.authError) {
          return { ok: false, authError: true, status: custRes.status, error: `Qashier auth/rate check returned HTTP ${custRes.status}` }
        }
        const rows = Array.isArray(custRes.data?.customers) ? custRes.data.customers : []
        allCustomers.push(...rows)
        nextToken = custRes.data?.nextPageToken || null
        customerPagesFetched++
        if (!nextToken || rows.length === 0) {
          nextToken = null
          break
        }
      }

      nextCustomerToken = nextToken
      if (allCustomers.length > 0) {
        batches.push({
          dataset: 'CUSTOMERS',
          qashierClientId: clientId,
          records: allCustomers,
        })
      }
    }

    return {
      ok: true,
      batches,
      nextCustomerToken,
      customerPagesFetched,
      hasMoreMeta: { reportDate: win.reportDate, startDateStr: win.startDateStr },
    }
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window || event.origin !== window.location.origin) return
    const msg = event.data
    if (!msg || msg.source !== MESSAGE_SOURCE || msg.type !== 'EXEC_READ_ONLY_PULL') return

    const requestId = msg.requestId
    executeReadOnlySync(msg.payload || {})
      .then((result) => {
        window.postMessage(
          {
            source: MESSAGE_SOURCE,
            type: 'EXEC_READ_ONLY_PULL_RESULT',
            requestId,
            result,
          },
          window.location.origin
        )
      })
      .catch((err) => {
        window.postMessage(
          {
            source: MESSAGE_SOURCE,
            type: 'EXEC_READ_ONLY_PULL_RESULT',
            requestId,
            result: {
              ok: false,
              authError: false,
              error: err instanceof Error ? err.message : 'Unexpected pull error in QashierHQ tab',
            },
          },
          window.location.origin
        )
      })
  })

  // --- 1. Wrap window.fetch passively ---
  const originalFetch = window.fetch
  if (typeof originalFetch === 'function') {
    window.fetch = async function patchedFetch(...args) {
      const [resource, init] = args
      const rawUrl = typeof resource === 'string' ? resource : resource instanceof URL ? resource.href : resource?.url
      const inspect = shouldInspectUrl(rawUrl)

      let meta = null
      let reqBodyPromise = null
      if (inspect) {
        try {
          const mergedHeaders = new Headers(resource instanceof Request ? resource.headers : undefined)
          if (init?.headers) {
            new Headers(init.headers).forEach((v, k) => mergedHeaders.set(k, v))
          }
          updateSessionHintsFromHeaders(mergedHeaders, rawUrl)

          const method = (init?.method || (resource instanceof Request ? resource.method : 'GET') || 'GET').toUpperCase()
          const credentials = init?.credentials || (resource instanceof Request ? resource.credentials : 'same-origin')
          let reqSummary = safeParseRequestBody(init?.body)
          if (!reqSummary && resource instanceof Request && resource.body && !resource.bodyUsed && method !== 'GET' && method !== 'HEAD') {
            reqBodyPromise = resource
              .clone()
              .text()
              .then((t) => {
                if (meta && t) meta.requestBodySummary = safeParseRequestBody(t)
              })
              .catch(() => {})
          }
          meta = {
            url: rawUrl,
            method,
            credentials,
            headerInfo: classifyHeaders(mergedHeaders),
            requestBodySummary: reqSummary,
          }
        } catch {
          meta = null
        }
      }

      const response = await originalFetch.apply(this, args)

      if (meta && response) {
        try {
          if (reqBodyPromise) await reqBodyPromise
          const contentType = response.headers.get('content-type') || ''
          const contentDisposition = response.headers.get('content-disposition') || ''
          const isWebChannel = /\/google\.firestore\.v1\.Firestore\/Listen/i.test(meta.url)

          if (isWebChannel && response.body) {
            pumpStreamingFetch(meta, response, contentType)
          } else {
            const shouldReadBody =
              response.status !== 204 &&
              (!contentType || /json|text|csv|javascript/i.test(contentType)) &&
              !/excel|spreadsheetml|octet-stream|pdf|zip/i.test(contentType)

            if (shouldReadBody) {
              const clone = response.clone()
              clone
                .text()
                .then((text) => buildAndEmit(meta, response.status, contentType, text, { contentDisposition }))
                .catch(() => buildAndEmit(meta, response.status, contentType, null, { contentDisposition }))
            } else {
              buildAndEmit(meta, response.status, contentType, null, { contentDisposition })
            }
          }
        } catch {
          // Never interfere with host fetch resolution
        }
      }

      return response
    }
  }

  // --- 2. Wrap XMLHttpRequest passively ---
  const origOpen = XMLHttpRequest.prototype.open
  const origSetHeader = XMLHttpRequest.prototype.setRequestHeader
  const origSend = XMLHttpRequest.prototype.send

  XMLHttpRequest.prototype.open = function patchedOpen(method, url) {
    try {
      this.__jbmsMeta = {
        method: String(method || 'GET').toUpperCase(),
        url: typeof url === 'string' ? url : String(url || ''),
        headers: {},
      }
    } catch {
      this.__jbmsMeta = null
    }
    return origOpen.apply(this, arguments)
  }

  XMLHttpRequest.prototype.setRequestHeader = function patchedSetHeader(name, value) {
    try {
      if (this.__jbmsMeta && name) {
        this.__jbmsMeta.headers[String(name)] = String(value || '')
        if (String(name).toLowerCase() === 'authorization') {
          const authVal = String(value || '')
          if (/^Bearer\s+\S+/i.test(authVal)) {
            const token = authVal.replace(/^Bearer\s+/i, '').trim()
            if (token && !isJwtNearExpiry(token)) {
              liveSession.bearerToken = token
              liveSession.lastTokenSeenAt = Date.now()
            }
          }
        }
      }
    } catch {
      // ignore
    }
    return origSetHeader.apply(this, arguments)
  }

  XMLHttpRequest.prototype.send = function patchedSend(body) {
    try {
      const rawMeta = this.__jbmsMeta
      if (rawMeta && shouldInspectUrl(rawMeta.url)) {
        const meta = {
          url: rawMeta.url,
          method: rawMeta.method,
          credentials: this.withCredentials ? 'include' : 'same-origin',
          headerInfo: classifyHeaders(rawMeta.headers),
          requestBodySummary: safeParseRequestBody(body),
        }

        const isWebChannel = /\/google\.firestore\.v1\.Firestore\/Listen/i.test(rawMeta.url)
        let lastStreamEmit = 0
        let streamDocCount = 0
        let streamMetaCount = 0

        if (isWebChannel) {
          this.addEventListener('progress', function onStreamProgress() {
            try {
              if (streamDocCount >= 25) return
              const now = Date.now()
              if (now - lastStreamEmit < 850) return
              if (this.responseType !== '' && this.responseType !== 'text') return
              const text = this.responseText || ''
              if (!text) return
              const hasDocs = text.includes('documentChange')
              if (hasDocs) {
                streamDocCount++
              } else {
                if (streamMetaCount >= 3 || (!text.includes('targetChange') && text.length < 200)) return
                streamMetaCount++
              }
              lastStreamEmit = now
              const contentType = this.getResponseHeader('content-type') || ''
              buildAndEmit(meta, this.status || 200, contentType, text.slice(0, 2_000_000))
            } catch {
              // ignore
            }
          })
        }

        this.addEventListener('loadend', function onLoadEnd() {
          try {
            const contentType = this.getResponseHeader('content-type') || ''
            const contentDisposition = this.getResponseHeader('content-disposition') || ''
            let payloadData = null
            if (this.responseType === 'json') {
              payloadData = this.response
            } else if (this.responseType === '' || this.responseType === 'text') {
              if (!/excel|spreadsheetml|octet-stream|pdf|zip/i.test(contentType)) {
                payloadData = this.responseText
              }
            }
            buildAndEmit(meta, this.status, contentType, payloadData, { contentDisposition })
          } catch {
            // ignore
          }
        })
      }
    } catch {
      // ignore
    }
    return origSend.apply(this, arguments)
  }
})()
