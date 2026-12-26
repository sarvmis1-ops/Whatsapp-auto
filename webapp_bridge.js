// Injects a clean JS bridge on your running web app so it can trigger the extension
(() => {
  window.WAExtBridge = {
    version: "2.0",
    triggerBulkSend: (payload) => {
      return new Promise((resolve, reject) => {
        chrome.runtime.sendMessage({ type: "WA_EXT_TRIGGER", payload }, (response) => {
          if (chrome.runtime.lastError) {
            reject(new Error(chrome.runtime.lastError.message));
            return;
          }
          if (!response || !response.ok) {
            reject(new Error(response?.error || "Extension trigger failed"));
            return;
          }
          resolve(response.result);
        });
      });
    }
  };

  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || data.source !== "WA_WEB_APP" || data.type !== "TRIGGER_BULK_SEND") return;

    chrome.runtime.sendMessage({ type: "WA_EXT_TRIGGER", payload: data.payload }, (response) => {
      window.postMessage(
        {
          source: "WA_EXT_BRIDGE",
          requestId: data.requestId || null,
          ok: Boolean(response && response.ok),
          result: response?.result || null,
          error: response?.error || chrome.runtime.lastError?.message || null
        },
        "*"
      );
    });
  });
})();
