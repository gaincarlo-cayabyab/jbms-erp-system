(function initJbmsQashierBridge() {
  const MESSAGE_SOURCE = 'JBMS_QASHIER_INSPECTOR'

  window.addEventListener('message', (event) => {
    if (event.source !== window) return
    if (event.origin !== 'https://hq.qashier.com') return
    if (!event.data || event.data.source !== MESSAGE_SOURCE) return
    if (event.data.type !== 'API_CAPTURE' || !event.data.payload) return

    try {
      chrome.runtime.sendMessage(
        {
          type: 'QASHIER_API_CAPTURE',
          payload: event.data.payload,
        },
        () => {
          // Read lastError cleanly to prevent unchecked runtime.lastError console warnings
          void chrome.runtime.lastError
        }
      )
    } catch {
      // Extension reloaded or context invalidated — safe to ignore
    }
  })
})()
