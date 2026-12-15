let currentState = null

function updateCoveragePill(elId, count) {
  const el = document.getElementById(elId)
  if (!el) return
  const badge = el.querySelector('.cov-badge')
  if (badge) badge.textContent = String(count)
  el.classList.toggle('done', count > 0)
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function render(state) {
  currentState = state
  const captures = state?.captures || []
  const stores = Object.values(state?.discoveredStores || {})

  document.getElementById('statEndpoints').textContent = String(captures.length)
  document.getElementById('statHits').textContent = String(state?.totalHits || 0)
  document.getElementById('statStores').textContent = String(stores.length)

  const counts = {
    STORES: 0,
    CASH_MANAGEMENT: 0,
    SALES_TRANSACTIONS: 0,
    CUSTOMERS: 0,
  }
  for (const c of captures) {
    if (counts[c.category] !== undefined) counts[c.category]++
  }

  updateCoveragePill('covStores', counts.STORES + (stores.length > 0 ? 1 : 0))
  updateCoveragePill('covCash', counts.CASH_MANAGEMENT)
  updateCoveragePill('covSales', counts.SALES_TRANSACTIONS)
  updateCoveragePill('covCustomers', counts.CUSTOMERS)

  const storesCard = document.getElementById('storesCard')
  const storesList = document.getElementById('storesList')
  if (stores.length > 0) {
    storesCard.style.display = 'block'
    storesList.innerHTML = stores
      .map((s) => `<span class="store-chip">${escapeHtml(s.storeId)} · ${escapeHtml(s.name)}</span>`)
      .join('')
  } else {
    storesCard.style.display = 'none'
    storesList.innerHTML = ''
  }

  const listEl = document.getElementById('endpointsList')
  if (captures.length === 0) {
    listEl.innerHTML =
      '<div class="empty">Open https://hq.qashier.com and browse Cash Management, Transactions, and Customers to capture schemas.</div>'
  } else {
    listEl.innerHTML = captures
      .map((c) => {
        const isPost = c.method !== 'GET'
        const isErr = c.status >= 400 || c.status === 0
        const authLabel =
          c.authHints && c.authHints.length > 0
            ? c.authHints.map((a) => `${a.header}${a.scheme ? ` (${a.scheme})` : ''}`).join(', ')
            : `credentials: ${c.credentials}`
        return `
          <div class="ep-row">
            <div class="ep-top">
              <span class="ep-method ${isPost ? 'post' : ''}">${escapeHtml(c.method)}</span>
              <span class="ep-path" title="${escapeHtml(c.url)}">${escapeHtml(c.pathname)}</span>
              <span class="ep-status ${isErr ? 'err' : ''}">${escapeHtml(c.status)}</span>
            </div>
            <div class="ep-meta">
              <span>${escapeHtml(c.category)}</span>
              <span>• hits: ${c.hitCount}</span>
              ${c.storeHint ? `<span>• store: ${escapeHtml(c.storeHint)}</span>` : ''}
              <span>• ${escapeHtml(authLabel)}</span>
            </div>
          </div>
        `
      })
      .join('')
  }

  document.getElementById('btnDownload').disabled = captures.length === 0
}

function loadState() {
  chrome.runtime.sendMessage({ type: 'GET_STATE' }, (resp) => {
    if (chrome.runtime.lastError || !resp?.ok) return
    render(resp.state)
  })
}

document.getElementById('btnDownload').addEventListener('click', () => {
  if (!currentState) return
  const exportPayload = {
    exportedAt: new Date().toISOString(),
    inspectorVersion: currentState.version || '0.1.0',
    note: 'Captured passively in read-only mode on https://hq.qashier.com. Tokens and secret keys redacted.',
    discoveredStores: Object.values(currentState.discoveredStores || {}),
    totalEndpoints: (currentState.captures || []).length,
    totalHits: currentState.totalHits || 0,
    endpoints: currentState.captures || [],
  }

  const blob = new Blob([JSON.stringify(exportPayload, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const datePart = new Date().toISOString().slice(0, 10)
  const a = document.createElement('a')
  a.href = url
  a.download = `qashier-inspector-capture-${datePart}.json`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  setTimeout(() => URL.revokeObjectURL(url), 1000)
})

document.getElementById('btnClear').addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'CLEAR_CAPTURES' }, (resp) => {
    if (chrome.runtime.lastError || !resp?.ok) return
    render(resp.state)
  })
})

loadState()
