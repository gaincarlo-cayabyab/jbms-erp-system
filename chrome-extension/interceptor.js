(function installJbmsQashierInspector() {
  if (window.__JBMS_QASHIER_INSPECTOR_INSTALLED__) return
  window.__JBMS_QASHIER_INSPECTOR_INSTALLED__ = true

  const MESSAGE_SOURCE = 'JBMS_QASHIER_INSPECTOR'
  const MAX_TEXT_LENGTH = 5_000_000
  const MAX_ARRAY_SAMPLE = 8
  const MAX_DEPTH = 12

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
      // Check URL-form encoded payload (including Firestore WebChannel req0___data__ queries)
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
                // fall through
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

    // Strip Google anti-XSSI prefix if present & scan top-level JSON blocks / WebChannel length-prefixed arrays
    const text = rawText.replace(/^\)\]\}'\s*\n?/, '')
    let idx = 0
    while (idx < text.length && parsedFrames.length < 40) {
      const arrStart = text.indexOf('[', idx)
      if (arrStart === -1) break
      // Balance brackets accounting for strings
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
      const candidate = text.slice(arrStart, endPos + 1)
      try {
        const parsed = JSON.parse(candidate)
        parsedFrames.push(parsed)
      } catch {
        // ignore incomplete partial trailing chunk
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

  function emitCapture(record) {
    try {
      window.postMessage(
        {
          source: MESSAGE_SOURCE,
          type: 'API_CAPTURE',
          payload: record,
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
              // Preserve sample rows of official CSV exports if Qashier returns CSV over fetch/XHR
              textPreview = trimmed.slice(0, 12_000)
            } else if (/firestore|googleapis\.com|qashier\.com/i.test(parsedUrl.hostname)) {
              textPreview = trimmed.slice(0, 8000)
            }
          } else if (trimmed.length > MAX_TEXT_LENGTH) {
            textPreview = `[Large response len=${rawResponseData.length}]`
          }
        }
      }

      // Skip HTML pages or non-JSON asset fetches unless status >= 400 or API/Export path
      const looksLikeApiPath =
        /\/(api|v\d+|graphql|cash|sale|order|transact|report|customer|store|branch|auth|pos|documents|listen|export|download|csv|xlsx|sheet|summary|statement)/i.test(
          parsedUrl.pathname
        )
      const isJson = Boolean(parsedJson) || /json|csv|spreadsheetml|excel/i.test(contentType || '')
      if (!isJson && !looksLikeApiPath && status < 400) return

      emitCapture({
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
    } catch {
      // Passive failure safety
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
