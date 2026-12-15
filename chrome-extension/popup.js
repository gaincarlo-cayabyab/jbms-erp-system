let currentBridge = null
let currentInspector = null

function formatTimeAgo(iso) {
  if (!iso) return 'Never'
  const diffSec = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000))
  if (diffSec < 60) return `${diffSec}s ago`
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

function render(bridge, inspector) {
  currentBridge = bridge
  currentInspector = inspector

  const status = bridge.status || {}
  const cfg = bridge.config || {}
  const counts = status.lastCounts || {}

  const pill = document.getElementById('statusPill')
  pill.className = 'status-pill'
  if (status.state === 'ACTIVE') {
    pill.classList.add('active')
    pill.textContent = 'Auto-Sync 2m'
  } else if (status.state === 'SYNCING') {
    pill.classList.add('syncing')
    pill.textContent = 'Syncing...'
  } else if (status.state === 'AUTH_EXPIRED') {
    pill.classList.add('auth')
    pill.textContent = 'Session Expired'
  } else if (status.state === 'RATE_LIMITED') {
    pill.classList.add('error')
    pill.textContent = 'Rate Limited (429)'
  } else if (status.state === 'ERROR') {
    pill.classList.add('error')
    pill.textContent = 'Attention'
  } else {
    pill.textContent = 'Ready'
  }

  document.getElementById('lastSyncText').textContent = status.lastSuccessAt
    ? `Last OK: ${formatTimeAgo(status.lastSuccessAt)}`
    : status.lastSyncAt
      ? `Last attempt: ${formatTimeAgo(status.lastSyncAt)}`
      : 'Never'

  const msgEl = document.getElementById('statusMessage')
  msgEl.textContent = status.message || 'Ready.'
  msgEl.className = `status-banner ${status.state === 'ERROR' || status.state === 'AUTH_EXPIRED' || status.state === 'RATE_LIMITED' ? 'err' : ''}`

  document.getElementById('cntCash').textContent = String(counts.cashLogs || 0)
  document.getElementById('cntSales').textContent = String(counts.sales || 0)
  document.getElementById('cntReports').textContent = String(counts.dailyReports || 0)
  document.getElementById('cntCustomers').textContent = String(counts.customers || 0)

  const isSyncing = status.state === 'SYNCING'
  setButtonsBusy(isSyncing)

  const qLen = (bridge.retryQueue || []).length
  document.getElementById('queueBadge').textContent = qLen > 0 ? `${qLen} queued` : ''

  document.getElementById('chkAutoSync').checked = Boolean(cfg.autoSyncEnabled)
  document.getElementById('chkDagupan').checked = cfg.enabledBranches?.dagupan_main !== false
  document.getElementById('chkManila').checked = cfg.enabledBranches?.manila_branch !== false

  const urlInput = document.getElementById('inpErpUrl')
  const secInput = document.getElementById('inpSecret')
  const bypassInput = document.getElementById('inpBypass')
  if (document.activeElement !== urlInput) urlInput.value = cfg.erpBaseUrl || 'http://localhost:3000'
  if (document.activeElement !== secInput) secInput.value = cfg.syncSecret || ''
  if (document.activeElement !== bypassInput) bypassInput.value = cfg.vercelBypassSecret || ''

  if (!cfg.syncSecret) {
    document.getElementById('settingsDrawer').open = true
  }

  const epCount = (inspector?.captures || []).length
  document.getElementById('diagEndpoints').textContent = String(epCount)
  document.getElementById('btnDownloadSchemas').disabled = epCount === 0
}

function loadAllState() {
  chrome.runtime.sendMessage({ type: 'GET_ALL_STATE' }, (resp) => {
    if (chrome.runtime.lastError || !resp?.ok) return
    render(resp.bridge, resp.inspector)
  })
}

function saveConfigFromUi(extra = {}) {
  const erpBaseUrl = document.getElementById('inpErpUrl').value.trim() || 'http://localhost:3000'
  const syncSecret = document.getElementById('inpSecret').value.trim()
  const vercelBypassSecret = document.getElementById('inpBypass').value.trim()
  const config = {
    erpBaseUrl,
    syncSecret,
    vercelBypassSecret,
    autoSyncEnabled: document.getElementById('chkAutoSync').checked,
    enabledBranches: {
      dagupan_main: document.getElementById('chkDagupan').checked,
      manila_branch: document.getElementById('chkManila').checked,
    },
    ...extra,
  }
  chrome.runtime.sendMessage({ type: 'SAVE_CONFIG', config }, (resp) => {
    if (resp?.ok) render(resp.bridge, currentInspector)
  })
}

function setButtonsBusy(busy) {
  document.getElementById('btnSyncNow').disabled = busy
  document.getElementById('btnBackfill7').disabled = busy
  document.getElementById('btnCustomersFull').disabled = busy
}

async function ensureErpOriginPermission(rawUrl) {
  try {
    const parsed = new URL(rawUrl)
    const originPattern = `${parsed.origin}/*`
    const has = await chrome.permissions.contains({ origins: [originPattern] })
    if (!has) {
      await chrome.permissions.request({ origins: [originPattern] })
    }
  } catch {
    // ignore malformed or pre-granted origin
  }
}

document.getElementById('chkAutoSync').addEventListener('change', () => saveConfigFromUi())
document.getElementById('chkDagupan').addEventListener('change', () => saveConfigFromUi())
document.getElementById('chkManila').addEventListener('change', () => saveConfigFromUi())

document.getElementById('btnSaveSettings').addEventListener('click', async () => {
  const erpBaseUrl = document.getElementById('inpErpUrl').value.trim() || 'http://localhost:3000'
  await ensureErpOriginPermission(erpBaseUrl)
  saveConfigFromUi()
  document.getElementById('testResult').textContent = 'Settings saved.'
})

document.getElementById('btnTestConn').addEventListener('click', async () => {
  const erpBaseUrl = document.getElementById('inpErpUrl').value.trim() || 'http://localhost:3000'
  await ensureErpOriginPermission(erpBaseUrl)
  const syncSecret = document.getElementById('inpSecret').value.trim()
  const vercelBypassSecret = document.getElementById('inpBypass').value.trim()
  const resEl = document.getElementById('testResult')
  resEl.textContent = 'Testing connection...'
  chrome.runtime.sendMessage({ type: 'TEST_ERP_CONNECTION', erpBaseUrl, syncSecret, vercelBypassSecret }, (resp) => {
    if (!resp?.ok) {
      resEl.textContent = `Error: ${resp?.error || 'Failed to connect'}`
      return
    }
    const h = resp.health || {}
    resEl.textContent = h.ready
      ? `Connected! SQL tables ready (${(h.recentRuns || []).length} recent runs).`
      : `Connected to secret, but pending server setup: ServiceKey=${Boolean(h.config?.hasServiceRoleKey)}, TablesReady=${Boolean(h.tablesReady)} ${h.tableError ? `(${h.tableError})` : ''}`
  })
})

function triggerSync(daysBack, customerPagesLimit, skipStorePull = false) {
  setButtonsBusy(true)
  if (currentBridge) {
    render(
      {
        ...currentBridge,
        status: {
          ...(currentBridge.status || {}),
          state: 'SYNCING',
          message: skipStorePull
            ? 'Syncing full customer directory in safe chunks...'
            : daysBack > 0
              ? `Running ${daysBack + 1}-day backfill...`
              : 'Syncing QashierHQ → JBMS ERP...',
        },
      },
      currentInspector
    )
  }
  chrome.runtime.sendMessage({ type: 'TRIGGER_SYNC', daysBack, customerPagesLimit, skipStorePull }, (resp) => {
    setButtonsBusy(false)
    if (resp?.state) {
      render(resp.state, currentInspector)
    } else {
      loadAllState()
    }
  })
}

document.getElementById('btnSyncNow').addEventListener('click', () => triggerSync(0, 1, false))
document.getElementById('btnBackfill7').addEventListener('click', () => triggerSync(6, 1, false))
document.getElementById('btnCustomersFull').addEventListener('click', () => triggerSync(0, 150, true))

document.getElementById('btnDownloadSchemas').addEventListener('click', () => {
  if (!currentInspector) return
  const payload = {
    exportedAt: new Date().toISOString(),
    inspectorVersion: currentInspector.version || '1.0.0',
    discoveredStores: Object.values(currentInspector.discoveredStores || {}),
    totalEndpoints: (currentInspector.captures || []).length,
    endpoints: currentInspector.captures || [],
  }
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `qashier-inspector-capture-${new Date().toISOString().slice(0, 10)}.json`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  setTimeout(() => URL.revokeObjectURL(url), 1000)
})

document.getElementById('btnClearSchemas').addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'CLEAR_CAPTURES' }, (resp) => {
    if (resp?.ok) render(currentBridge, resp.inspector)
  })
})

loadAllState()
setInterval(() => {
  if (currentBridge?.status?.state === 'SYNCING') loadAllState()
}, 1500)
