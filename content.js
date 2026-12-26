chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "CLICK_SEND") {
    fastClickSend(18000, false).then((ok) => sendResponse?.({ ok }));
    return true;
  } else if (request.action === "SEND_FILES" && Array.isArray(request.files)) {
    fastFilesUpload(request.files, request.caption || "").then((res) => sendResponse?.(res));
    return true;
  } else if (request.action === "SEND_TEXT_ONLY") {
    sendStandaloneText(request.message || "").then((res) => sendResponse?.(res));
    return true;
  } else if (request.action === "SEND_TO_GROUP") {
    fastGroupSend(request.groupName, request.message, request.files || []).then((res) => sendResponse?.(res));
    return true;
  } else if (request.action === "FORCE_SEND_MODAL") {
    forceClickModalSend().then((res) => sendResponse?.(res));
    return true;
  }
});

function isVisible(el) {
  if (!el) return false;
  const r = el.getBoundingClientRect();
  const s = window.getComputedStyle(el);
  return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none" && parseFloat(s.opacity || "1") > 0.05;
}

function isDisabled(el) {
  if (!el) return true;
  if (el.disabled || el.getAttribute("aria-disabled") === "true") return true;
  const host = el.closest("button,[aria-disabled]");
  if (host && (host.disabled || host.getAttribute("aria-disabled") === "true")) return true;
  return false;
}

function getPreviewContainer() {
  const selectors = [
    '[data-animate-modal-popup="true"]',
    '[role="dialog"]',
    'div[aria-label*="preview" i]',
    'div[class*="media-viewer"]',
    'div[class*="drawer-right"]'
  ];
  for (const sel of selectors) {
    const nodes = [...document.querySelectorAll(sel)].filter(isVisible);
    for (let i = nodes.length - 1; i >= 0; i--) {
      const n = nodes[i];
      if (n.querySelector('span[data-icon="x-alt"], span[data-icon="send"], span[data-icon="send-light"], button[aria-label*="Discard" i], div[contenteditable="true"]')) {
        return n;
      }
    }
  }
  return null;
}

function hasPreviewModal() {
  return Boolean(getPreviewContainer() || document.querySelector('span[data-icon="x-alt"]')?.closest("button,div[role='button']"));
}

function findSendButtons(scope = document) {
  const raw = [
    ...scope.querySelectorAll('button[aria-label="Send"]'),
    ...scope.querySelectorAll('div[aria-label="Send"][role="button"]'),
    ...scope.querySelectorAll('button[aria-label*="send" i]'),
    ...scope.querySelectorAll('div[role="button"][aria-label*="send" i]'),
    ...scope.querySelectorAll('span[data-icon="send"]'),
    ...scope.querySelectorAll('span[data-icon="send-light"]'),
    ...scope.querySelectorAll('[data-testid="send"]'),
    ...scope.querySelectorAll('[data-testid="compose-btn-send"]')
  ];
  const out = [];
  for (const el of raw) {
    const target = el.closest('button, div[role="button"]') || el;
    if (isVisible(target) && !out.includes(target)) out.push(target);
  }
  // In preview modal, the green circular Send button is usually bottom-right (largest bottom/right)
  out.sort((a, b) => {
    const ra = a.getBoundingClientRect();
    const rb = b.getBoundingClientRect();
    return (rb.bottom + rb.right) - (ra.bottom + ra.right);
  });
  return out;
}

function triggerRealClick(el) {
  el.scrollIntoView({ block: "center", inline: "center" });
  const r = el.getBoundingClientRect();
  const cx = r.left + r.width / 2;
  const cy = r.top + r.height / 2;
  const opts = { bubbles: true, cancelable: true, view: window, clientX: cx, clientY: cy, buttons: 1 };
  try { el.dispatchEvent(new PointerEvent("pointerover", opts)); } catch (_) {}
  try { el.dispatchEvent(new PointerEvent("pointerenter", opts)); } catch (_) {}
  try { el.dispatchEvent(new PointerEvent("pointerdown", opts)); } catch (_) {}
  el.dispatchEvent(new MouseEvent("mousedown", opts));
  el.focus?.();
  el.click();
  el.dispatchEvent(new MouseEvent("mouseup", opts));
  try { el.dispatchEvent(new PointerEvent("pointerup", opts)); } catch (_) {}
}

function dispatchEnter(scope = document) {
  const box =
    scope.querySelector?.('div[contenteditable="true"]') ||
    document.querySelector('[data-animate-modal-popup="true"] div[contenteditable="true"]') ||
    document.activeElement;
  if (!box) return;
  box.focus();
  for (const type of ["keydown", "keypress", "keyup"]) {
    box.dispatchEvent(new KeyboardEvent(type, {
      key: "Enter",
      code: "Enter",
      keyCode: 13,
      which: 13,
      bubbles: true,
      cancelable: true
    }));
  }
}

async function forceClickModalSend() {
  const modal = getPreviewContainer();
  const btns = modal ? findSendButtons(modal) : findSendButtons(document);
  const target = btns.find((b) => !isDisabled(b)) || btns[0];
  if (!target) {
    return { ok: false, reason: "NO_SEND_BTN_FOUND", modalFound: Boolean(modal) };
  }
  triggerRealClick(target);
  await sleep(300);
  dispatchEnter(modal || document);
  await sleep(500);
  return {
    ok: !hasPreviewModal(),
    modalFound: Boolean(modal),
    stillOpen: hasPreviewModal(),
    tag: target.tagName,
    ariaLabel: target.getAttribute("aria-label") || ""
  };
}

async function fastClickSend(maxMs = 18000, requireModalClear = false) {
  const start = Date.now();
  let clicks = 0;
  let lastTarget = null;

  while (Date.now() - start < maxMs) {
    const modal = getPreviewContainer();
    const btns = modal ? findSendButtons(modal) : findSendButtons(document);
    const enabledBtn = btns.find((b) => !isDisabled(b));

    if (enabledBtn) {
      lastTarget = enabledBtn;
      triggerRealClick(enabledBtn);
      clicks++;
      await sleep(600);

      if (!requireModalClear || !hasPreviewModal()) {
        return true;
      }
      if (clicks % 2 === 0) {
        dispatchEnter(modal || document);
        await sleep(500);
        if (!hasPreviewModal()) return true;
      }
    } else if (requireModalClear && hasPreviewModal() && Date.now() - start > 2500) {
      dispatchEnter(modal || document);
      await sleep(500);
      if (!hasPreviewModal()) return true;
    }

    await sleep(220);
  }

  const stillOpen = requireModalClear && hasPreviewModal();
  const btnsAfter = findSendButtons(getPreviewContainer() || document);
  window.__WA_DEBUG = {
    clicks,
    stillOpen,
    modalFound: Boolean(getPreviewContainer()),
    sendBtnsCount: btnsAfter.length,
    lastTag: lastTarget?.tagName || "",
    lastAria: lastTarget?.getAttribute("aria-label") || "",
    at: Date.now()
  };
  return !stillOpen && clicks > 0;
}

function base64ToFile(dataUrl, filename, mimeType) {
  const arr = dataUrl.split(",");
  const bstr = atob(arr[1]);
  let n = bstr.length;
  const u8arr = new Uint8Array(n);
  while (n--) u8arr[n] = bstr.charCodeAt(n);
  return new File([u8arr], filename, { type: mimeType });
}


function findCaptionBox(scope = document) {
  const candidates = [
    ...scope.querySelectorAll('div[contenteditable="true"][aria-label*="caption" i]'),
    ...scope.querySelectorAll('div[contenteditable="true"][data-lexical-editor="true"]'),
    ...scope.querySelectorAll('div[contenteditable="true"][role="textbox"]')
  ].filter(isVisible);
  // In preview modal, caption box is usually inside the modal and NOT data-tab="3" (search)
  const modalBox = candidates.find((el) =>
    el.closest('[data-animate-modal-popup="true"], [role="dialog"], div[class*="media-viewer"]') &&
    el.getAttribute("data-tab") !== "3"
  );
  if (modalBox) return modalBox;
  return candidates.find((el) => el.getAttribute("data-tab") === "10") || null;
}

function setEditorText(el, text) {
  if (!el || !text) return;
  el.focus();
  try {
    document.execCommand("selectAll", false, null);
    document.execCommand("insertText", false, text);
  } catch (_) {}
  if ((el.textContent || "").trim() !== text.trim()) {
    try {
      el.dispatchEvent(new InputEvent("beforeinput", { data: text, inputType: "insertText", bubbles: true, cancelable: true }));
    } catch (_) {}
    el.textContent = text;
    el.dispatchEvent(new InputEvent("input", { data: text, inputType: "insertCompositionText", bubbles: true }));
  }
}

async function sendStandaloneText(message) {
  if (!message || !message.trim()) return { ok: true, reason: "EMPTY_MSG" };
  const box = await waitForSelector('div[contenteditable="true"][data-tab="10"], div[contenteditable="true"][role="textbox"]', 8000);
  if (!box) return { ok: false, reason: "TEXT_BOX_NOT_FOUND" };
  setEditorText(box, message);
  await sleep(350);
  const ok = await fastClickSend(8000, false);
  return { ok, reason: ok ? "TEXT_SENT" : "TEXT_CLICK_FAILED" };
}

async function fastFilesUpload(filePayloads, caption = "") {
  const ready = await waitForSelector('div[contenteditable="true"][data-tab="10"]', 12000);
  if (!ready) return { ok: false, reason: "CHAT_NOT_READY" };

  if (!filePayloads || filePayloads.length === 0) {
    const ok = await fastClickSend(10000, false);
    return { ok, reason: ok ? "SENT" : "NO_SEND_BTN" };
  }

  const images = filePayloads.filter((f) => (f.type || "").startsWith("image/") || /\.(jpe?g|png|webp)$/i.test(f.name));
  const docs = filePayloads.filter((f) => !images.includes(f));

  let captionUsed = false;
  if (images.length > 0) {
    const res = await uploadBatchFast(images, 'input[accept*="image"][type="file"], input[type="file"]', caption);
    if (!res.ok) return { ok: false, reason: "MODAL_STILL_OPEN_IMAGES", debug: window.__WA_DEBUG };
    captionUsed = captionUsed || res.captionUsed;
    await sleep(700);
  }
  if (docs.length > 0) {
    const docCaption = captionUsed ? "" : caption;
    const res = await uploadBatchFast(docs, 'input[accept="*"][type="file"], input[type="file"]', docCaption);
    if (!res.ok) return { ok: false, reason: "MODAL_STILL_OPEN_DOCS", debug: window.__WA_DEBUG };
    captionUsed = captionUsed || res.captionUsed;
  }
  if (caption && !captionUsed) {
    await sleep(500);
    const txtRes = await sendStandaloneText(caption);
    return { ok: true, reason: txtRes.ok ? "SENT_WITH_TEXT" : "FILE_SENT_TEXT_PENDING" };
  }
  return { ok: true, reason: "SENT" };
}

async function uploadBatchFast(batch, selector, caption = "") {
  const attachBtn =
    document.querySelector('button[aria-label="Attach"]') ||
    document.querySelector('div[aria-label="Attach"][role="button"]') ||
    document.querySelector('span[data-icon="plus"]')?.closest("button,div[role='button']") ||
    document.querySelector('span[data-icon="clip"]')?.closest("button,div[role='button']");

  if (!attachBtn) return false;
  triggerRealClick(attachBtn);

  const input = await waitForSelector(selector, 4500);
  if (!input) return false;

  const dt = new DataTransfer();
  for (const p of batch) dt.items.add(base64ToFile(p.base64, p.name, p.type));
  input.files = dt.files;
  input.dispatchEvent(new Event("change", { bubbles: true }));
  input.dispatchEvent(new InputEvent("input", { bubbles: true }));

  const modalStart = Date.now();
  while (Date.now() - modalStart < 12000) {
    if (hasPreviewModal()) break;
    await sleep(200);
  }

  await sleep(650);
  let captionUsed = false;
  if (caption) {
    const capBox = findCaptionBox(getPreviewContainer() || document);
    if (capBox) {
      setEditorText(capBox, caption);
      captionUsed = true;
      await sleep(300);
    }
  }
  const ok = await fastClickSend(18000, true);
  return { ok, captionUsed };
}

async function fastGroupSend(groupName, message, files) {
  const searchBox = await waitForSelector('div[contenteditable="true"][data-tab="3"], div[role="textbox"][contenteditable="true"]', 10000);
  if (!searchBox) return { ok: false, reason: "SEARCH_NOT_FOUND" };

  searchBox.focus();
  document.execCommand("selectAll", false, null);
  document.execCommand("insertText", false, groupName);
  searchBox.dispatchEvent(new InputEvent("input", { bubbles: true }));

  await sleep(800);
  const match = Array.from(document.querySelectorAll("span[title]")).find(
    (el) => el.getAttribute("title").trim().toLowerCase() === groupName.trim().toLowerCase()
  );
  if (!match) return { ok: false, reason: "GROUP_NOT_FOUND" };

  triggerRealClick(match);
  const msgBox = await waitForSelector('div[contenteditable="true"][data-tab="10"]', 10000);

  if (msgBox && message) {
    msgBox.focus();
    document.execCommand("insertText", false, message);
    msgBox.dispatchEvent(new InputEvent("input", { bubbles: true }));
    await fastClickSend(7000, false);
  }

  if (files && files.length > 0) {
    await sleep(500);
    return await fastFilesUpload(files);
  }
  return { ok: true, reason: "SENT" };
}

function waitForSelector(selector, timeoutMs) {
  return new Promise((resolve) => {
    const start = Date.now();
    const t = setInterval(() => {
      const el = document.querySelector(selector);
      if (el) {
        clearInterval(t);
        resolve(el);
        return;
      }
      if (Date.now() - start >= timeoutMs) {
        clearInterval(t);
        resolve(null);
      }
    }, 200);
  });
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
