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

  function safeParseRequestBody(body) {
    if (!body) return null
    if (typeof body !== 'string') {
      return `[Non-string body: ${Object.prototype.toString.call(body)}]`
    }
    if (body.length > 20_000) {
      return `[Large body len=${body.length}]`
    }
    try {
      const json = JSON.parse(body)
      return {
        format: 'json',
        schema: extractTypeSchema(json, 0),
        sample: buildBoundedSample(json, 0, ''),
      }
    } catch {
      return {
        format: 'text',
        preview: redactStringPreview('body', body),
      }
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

  function buildAndEmit(meta, status, contentType, rawResponseData) {
    try {
      const parsedUrl = new URL(meta.url, window.location.origin)
      let parsedJson = null
      let textPreview = null

      if (rawResponseData !== undefined && rawResponseData !== null) {
        if (typeof rawResponseData === 'object') {
          parsedJson = rawResponseData
        } else if (typeof rawResponseData === 'string') {
          const trimmed = rawResponseData.trim()
          if (trimmed.length > 0 && trimmed.length <= MAX_TEXT_LENGTH) {
            if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
              try {
                parsedJson = JSON.parse(trimmed)
              } catch {
                textPreview = trimmed.slice(0, 6000)
              }
            } else if (/firestore|googleapis\.com|qashier\.com/i.test(parsedUrl.hostname)) {
              // Capture Google Firestore Listen/channel or length-prefixed framing preview
              textPreview = trimmed.slice(0, 8000)
            }
          } else if (trimmed.length > MAX_TEXT_LENGTH) {
            textPreview = `[Large response len=${rawResponseData.length}]`
          }
        }
      }

      // Skip HTML pages or non-JSON asset fetches unless status >= 400 or API path
      const looksLikeApiPath = /\/(api|v\d+|graphql|cash|sale|order|transact|report|customer|store|branch|auth|pos|documents|listen)/i.test(
        parsedUrl.pathname
      )
      const isJson = Boolean(parsedJson) || /json/i.test(contentType || '')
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
        responseSchema: parsedJson ? extractTypeSchema(parsedJson, 0) : null,
        responseSample: parsedJson ? buildBoundedSample(parsedJson, 0, '') : textPreview,
      })
    } catch {
      // Passive failure safety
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
      if (inspect) {
        try {
          const mergedHeaders = new Headers(resource instanceof Request ? resource.headers : undefined)
          if (init?.headers) {
            new Headers(init.headers).forEach((v, k) => mergedHeaders.set(k, v))
          }
          const method = (init?.method || (resource instanceof Request ? resource.method : 'GET') || 'GET').toUpperCase()
          const credentials = init?.credentials || (resource instanceof Request ? resource.credentials : 'same-origin')
          meta = {
            url: rawUrl,
            method,
            credentials,
            headerInfo: classifyHeaders(mergedHeaders),
            requestBodySummary: safeParseRequestBody(init?.body),
          }
        } catch {
          meta = null
        }
      }

      const response = await originalFetch.apply(this, args)

      if (meta && response) {
        try {
          const contentType = response.headers.get('content-type') || ''
          const shouldReadBody =
            response.status !== 204 &&
            (!contentType || /json|text|javascript/i.test(contentType)) &&
            !/excel|spreadsheetml|octet-stream|pdf|zip/i.test(contentType)

          if (shouldReadBody) {
            const clone = response.clone()
            clone
              .text()
              .then((text) => buildAndEmit(meta, response.status, contentType, text))
              .catch(() => buildAndEmit(meta, response.status, contentType, null))
          } else {
            buildAndEmit(meta, response.status, contentType, null)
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

        this.addEventListener('loadend', function onLoadEnd() {
          try {
            const contentType = this.getResponseHeader('content-type') || ''
            let payloadData = null
            if (this.responseType === 'json') {
              payloadData = this.response
            } else if (this.responseType === '' || this.responseType === 'text') {
              if (!/excel|spreadsheetml|octet-stream|pdf|zip/i.test(contentType)) {
                payloadData = this.responseText
              }
            }
            buildAndEmit(meta, this.status, contentType, payloadData)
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
