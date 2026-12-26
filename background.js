// Background service worker: bridges triggers from running web apps to WhatsApp Web tab
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request && request.type === "WA_EXT_TRIGGER") {
    handleWebAppTrigger(request.payload)
      .then((res) => sendResponse({ ok: true, result: res }))
      .catch((err) => sendResponse({ ok: false, error: err.message || String(err) }));
    return true;
  }
});

async function handleWebAppTrigger(payload) {
  if (!payload || !Array.isArray(payload.rows) || payload.rows.length === 0) {
    throw new Error("Payload me valid rows nahi hain.");
  }

  // Save latest job to storage so popup can also display it
  await chrome.storage.local.set({ lastWebAppJob: payload, lastJobAt: Date.now() });

  const tabs = await chrome.tabs.query({ url: "https://web.whatsapp.com/*" });
  let waTab = tabs[0];
  if (!waTab) {
    waTab = await chrome.tabs.create({ url: "https://web.whatsapp.com", active: true });
    await sleep(8000);
  }

  const minDelay = Math.max(2, Number(payload.minDelay) || 5);
  const maxDelay = Math.max(minDelay, Number(payload.maxDelay) || 10);
  const template = payload.message || "";
  const groupRefTemplate = payload.groupRef || "";

  for (let i = 0; i < payload.rows.length; i++) {
    const row = payload.rows[i];
    let msg = renderTemplate(template, row);
    const groupName = (row.group || row.groupname || "").trim();
    const phone = String(row.phone || "").replace(/[^0-9]/g, "");

    if (groupName && groupRefTemplate) {
      const refText = renderTemplate(groupRefTemplate, row);
      msg = msg ? `${msg}\n${refText}` : refText;
    }

    if (groupName) {
      if (!waTab.url || !waTab.url.includes("web.whatsapp.com")) {
        await chrome.tabs.update(waTab.id, { url: "https://web.whatsapp.com" });
        await waitTabComplete(waTab.id, 15000);
      }
      await sendToContent(waTab.id, {
        action: "SEND_TO_GROUP",
        groupName,
        message: msg,
        files: row.files || []
      });
    } else if (phone) {
      const url = `https://web.whatsapp.com/send?phone=${phone}&text=${encodeURIComponent(msg)}`;
      await chrome.tabs.update(waTab.id, { url });
      await waitTabComplete(waTab.id, 15000);
      await sendToContent(waTab.id, {
        action: (row.files && row.files.length > 0) ? "SEND_FILES" : "CLICK_SEND",
        files: row.files || [],
        caption: msg
      });
    }

    if (i < payload.rows.length - 1) {
      const delaySec = Math.floor(Math.random() * (maxDelay - minDelay + 1)) + minDelay;
      await sleep(delaySec * 1000);
    }
  }

  return { processed: payload.rows.length };
}

function renderTemplate(template, record) {
  let out = template || "";
  for (const [key, val] of Object.entries(record || {})) {
    const regex = new RegExp(`\{${key}\}`, "gi");
    out = out.replace(regex, val == null ? "" : String(val));
  }
  return out;
}

function sendToContent(tabId, message) {
  return new Promise((resolve) => {
    chrome.tabs.sendMessage(tabId, message, () => resolve());
  });
}

function waitTabComplete(tabId, timeoutMs = 15000) {
  return new Promise((resolve) => {
    const start = Date.now();
    const check = async () => {
      try {
        const t = await chrome.tabs.get(tabId);
        if (t && t.status === "complete") {
          setTimeout(resolve, 2500);
          return;
        }
      } catch (e) {}
      if (Date.now() - start >= timeoutMs) {
        resolve();
        return;
      }
      setTimeout(check, 500);
    };
    check();
  });
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}
