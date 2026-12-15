(function initJbmsQashierBridge() {
  const MESSAGE_SOURCE = 'JBMS_QASHIER_INSPECTOR'
  const pendingPulls = new Map()

  window.addEventListener('message', (event) => {
    if (event.source !== window) return
    if (event.origin !== 'https://hq.qashier.com') return
    const data = event.data
    if (!data || data.source !== MESSAGE_SOURCE) return

    if (data.type === 'API_CAPTURE' && data.payload) {
      try {
        chrome.runtime.sendMessage({ type: 'QASHIER_API_CAPTURE', payload: data.payload }, () => {
          void chrome.runtime.lastError
        })
      } catch {
        // ignore invalidated context
      }
      return
    }

    if (data.type === 'PASSIVE_DATASET' && data.payload) {
      try {
        chrome.runtime.sendMessage({ type: 'QASHIER_PASSIVE_DATASET', payload: data.payload }, () => {
          void chrome.runtime.lastError
        })
      } catch {
        // ignore
      }
      return
    }

    if (data.type === 'EXEC_READ_ONLY_PULL_RESULT' && data.requestId) {
      const resolver = pendingPulls.get(data.requestId)
      if (resolver) {
        pendingPulls.delete(data.requestId)
        resolver(data.result)
      }
    }
  })

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || message.type !== 'RUN_QASHIER_PULL') return false

    const requestId = `pull_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
    const rawTimeout = Number(message?.payload?.timeoutMs)
    const timeoutMs = Number.isFinite(rawTimeout) ? Math.min(180_000, Math.max(30_000, rawTimeout)) : 90_000
    const timer = setTimeout(() => {
      if (pendingPulls.has(requestId)) {
        pendingPulls.delete(requestId)
        sendResponse({
          ok: false,
          authError: false,
          error: `Timed out after ${Math.round(timeoutMs / 1000)}s waiting for hq.qashier.com tab response (try refreshing QashierHQ tab).`,
        })
      }
    }, timeoutMs)

    pendingPulls.set(requestId, (result) => {
      clearTimeout(timer)
      sendResponse(result)
    })

    window.postMessage(
      {
        source: MESSAGE_SOURCE,
        type: 'EXEC_READ_ONLY_PULL',
        requestId,
        payload: message.payload || {},
      },
      'https://hq.qashier.com'
    )

    return true
  })
})()
