// Segmented iOS tabs
document.querySelectorAll(".seg-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".seg-btn").forEach((b) => b.classList.remove("active"));
    document.querySelectorAll(".panel").forEach((p) => p.classList.remove("active"));
    btn.classList.add("active");
    document.getElementById(`panel-${btn.dataset.tab}`).classList.add("active");
  });
});

const contactsEl = document.getElementById("contacts");
const varsPreviewEl = document.getElementById("varsPreview");
const filesPreviewEl = document.getElementById("filesPreview");
const statusEl = document.getElementById("status");
const multiFilesEl = document.getElementById("multiFiles");
const folderInputEl = document.getElementById("folderInput");

let selectedFiles = [];

chrome.storage.local.get(["lastJobAt", "lastWebAppJob"], (data) => {
  if (data && data.lastJobAt && data.lastWebAppJob) {
    const count = (data.lastWebAppJob.rows || []).length;
    document.getElementById("lastJobInfo").textContent =
      `Last web app job: ${count} rows at ${new Date(data.lastJobAt).toLocaleTimeString()}`;
  }
});

function refreshSelectedFiles() {
  const list = [];
  for (const f of multiFilesEl.files) {
    list.push({ file: f, label: f.name, relPath: f.name.toLowerCase() });
  }
  for (const f of folderInputEl.files) {
    const rel = (f.webkitRelativePath || f.name).toLowerCase();
    list.push({ file: f, label: f.webkitRelativePath || f.name, relPath: rel });
  }
  selectedFiles = list;

  if (selectedFiles.length === 0) {
    filesPreviewEl.textContent = "No files selected.";
  } else {
    const names = selectedFiles.slice(0, 5).map((x) => x.label).join(", ");
    const extra = selectedFiles.length > 5 ? ` (+${selectedFiles.length - 5})` : "";
    filesPreviewEl.textContent = `Selected (${selectedFiles.length}): ${names}${extra}`;
  }
}

multiFilesEl.addEventListener("change", refreshSelectedFiles);
folderInputEl.addEventListener("change", refreshSelectedFiles);

function detectDelimiter(line) {
  return line.includes("\t") ? "\t" : ",";
}

function splitDelimitedLine(line, delimiter) {
  if (delimiter === "\t") {
    return line.split("\t").map((s) => s.replace(/^"|"$/g, "").trim());
  }
  const result = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      result.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function parseDynamicSheet(rawText) {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length === 0) return { headers: [], rows: [] };

  const delimiter = detectDelimiter(lines[0]);
  const firstCells = splitDelimitedLine(lines[0], delimiter);
  const firstDigits = (firstCells[0] || "").replace(/[^0-9]/g, "");
  const hasHeader = firstDigits.length < 10 && firstCells.some((c) => /[a-zA-Z]/.test(c));

  const headers = hasHeader
    ? firstCells.map((h, idx) => (h || `col${idx + 1}`).toLowerCase().replace(/[^a-z0-9_]/g, ""))
    : ["phone", "name", "invoice", "amount", "group", "filename"];

  const startIndex = hasHeader ? 1 : 0;
  const rows = [];

  for (let i = startIndex; i < lines.length; i++) {
    const lineDelim = detectDelimiter(lines[i]);
    const cells = splitDelimitedLine(lines[i], lineDelim);
    const record = {};
    headers.forEach((h, idx) => {
      record[h] = (cells[idx] || "").trim();
    });
    const phone = (record.phone || cells[0] || "").replace(/[^0-9]/g, "");
    const group = (record.group || record.groupname || "").trim();
    const fileName = (record.filename || record.file || record.attachment || "").trim();
    if (phone.length >= 10 || group.length > 0) {
      record._phone = phone;
      record._group = group;
      record._fileName = fileName;
      rows.push(record);
    }
  }
  return { headers, rows };
}

function updateVarsPreview() {
  const { headers } = parseDynamicSheet(contactsEl.value);
  varsPreviewEl.textContent = headers.length
    ? `Variables: ${headers.map((h) => `{${h}}`).join(", ")}`
    : "Variables: {phone}, {name}";
}

contactsEl.addEventListener("input", updateVarsPreview);

document.getElementById("pasteBtn").addEventListener("click", async () => {
  try {
    const text = await navigator.clipboard.readText();
    if (!text) return (statusEl.textContent = "Clipboard khali hai.");
    contactsEl.value = text.trim();
    updateVarsPreview();
    statusEl.textContent = "Sheet data pasted.";
  } catch (e) {
    statusEl.textContent = "Clipboard access nahi mila. Ctrl+V karein.";
  }
});

document.getElementById("sampleCsvBtn").addEventListener("click", () => {
  const sampleCsv = [
    "Phone,Name,Invoice,Amount,Group,FileName",
    "919876543210,Rahul,INV-101,500,,INV-101.pdf",
    "919876543211,Amit,INV-102,900,,receipt_amit.jpg",
    ",Team Accounts,INV-101-102,1400,Accounts Broadcast,"
  ].join("\n");
  const blob = new Blob([sampleCsv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "sample_whatsapp_v8.csv";
  a.click();
  URL.revokeObjectURL(url);
  statusEl.textContent = "sample_whatsapp_v8.csv downloaded.";
});

document.getElementById("csvFile").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  contactsEl.value = (await file.text()).trim();
  updateVarsPreview();
  statusEl.textContent = `Loaded ${file.name}`;
});

function renderTemplate(template, record) {
  let out = template;
  for (const [key, val] of Object.entries(record)) {
    if (key.startsWith("_")) continue;
    out = out.replace(new RegExp(`\{${key}\}`, "gi"), val || "");
  }
  return out;
}

function getFilesForRow(fileNameHint) {
  if (selectedFiles.length === 0) return [];
  if (!fileNameHint) return selectedFiles.map((x) => x.file);
  const tokens = fileNameHint.split(/[;|]/).map((t) => t.trim().toLowerCase()).filter(Boolean);
  const matched = selectedFiles.filter((item) =>
    tokens.some((tok) => item.relPath.endsWith(tok) || item.relPath.includes(tok))
  );
  return matched.length > 0 ? matched.map((x) => x.file) : selectedFiles.map((x) => x.file);
}

async function filesToPayloads(files) {
  const out = [];
  for (const f of files) {
    const base64 = await new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = reject;
      r.readAsDataURL(f);
    });
    out.push({ name: f.name, type: f.type || "application/octet-stream", base64 });
  }
  return out;
}

document.getElementById("sendBtn").addEventListener("click", async () => {
  const rawContacts = contactsEl.value.trim();
  const template = document.getElementById("message").value.trim();
  const groupRef = document.getElementById("groupRef").value.trim();
  const minDelay = Math.max(2, parseInt(document.getElementById("minDelay").value, 10) || 4);
  const maxDelay = Math.max(minDelay, parseInt(document.getElementById("maxDelay").value, 10) || 8);
  const sendBtn = document.getElementById("sendBtn");

  const { rows } = parseDynamicSheet(rawContacts);
  if (!rows.length) return alert("Valid Phone ya Group rows nahi mile.");

  const tabs = await chrome.tabs.query({ url: "https://web.whatsapp.com/*" });
  let waTab = tabs[0];
  if (!waTab) {
    const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
    waTab = active;
  }

  sendBtn.disabled = true;

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    let msg = renderTemplate(template, row);
    const isGroup = Boolean(row._group);
    if (isGroup && groupRef) {
      const refText = renderTemplate(groupRef, row);
      msg = msg ? `${msg}\n${refText}` : refText;
    }

    const rowFiles = getFilesForRow(row._fileName);
    const filePayloads = await filesToPayloads(rowFiles);
    statusEl.textContent = `Sending ${i + 1}/${rows.length} to ${isGroup ? row._group : (row.name || row._phone)}...`;

    if (isGroup) {
      if (!waTab.url || !waTab.url.includes("web.whatsapp.com")) {
        await chrome.tabs.update(waTab.id, { url: "https://web.whatsapp.com" });
        await sleep(5000);
      }
      await sendMessageToTab(waTab.id, { action: "SEND_TO_GROUP", groupName: row._group, message: msg, files: filePayloads });
    } else {
      const waUrl = `https://web.whatsapp.com/send?phone=${row._phone}&text=${encodeURIComponent(msg)}`;
      await chrome.tabs.update(waTab.id, { url: waUrl });
      await waitForChatReady(waTab.id, 12000);
      const sendRes = await sendMessageToTab(waTab.id, {
        action: filePayloads.length ? "SEND_FILES" : "CLICK_SEND",
        files: filePayloads,
        caption: msg
      });
      if (filePayloads.length === 0 && msg) {
        await sendMessageToTab(waTab.id, { action: "SEND_TEXT_ONLY", message: msg });
      }
      if (sendRes && sendRes.ok === false) {
        const dbg = sendRes.debug ? ` [clicks=${sendRes.debug.clicks}, btns=${sendRes.debug.sendBtnsCount}]` : "";
        statusEl.textContent = `Modal stuck (${sendRes.reason || "not sent"})${dbg} on ${row.name || row._phone}`;
      }
    }

    if (i < rows.length - 1) {
      const delay = Math.floor(Math.random() * (maxDelay - minDelay + 1)) + minDelay;
      statusEl.textContent = `Sent ${i + 1}/${rows.length}. Next in ${delay}s...`;
      await sleep(delay * 1000);
    }
  }

  statusEl.textContent = `Finished ${rows.length} row(s). Check WhatsApp chat & modal.`;
  sendBtn.disabled = false;
});

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

function sendMessageToTab(tabId, message) {
  return new Promise((resolve) => {
    chrome.tabs.sendMessage(tabId, message, (res) => {
      if (chrome.runtime.lastError) {
        resolve({ ok: false, error: chrome.runtime.lastError.message });
        return;
      }
      resolve(res || { ok: true });
    });
  });
}

async function waitForChatReady(tabId, timeoutMs) {
  const start = Date.now();
  await sleep(2500);
  while (Date.now() - start < timeoutMs) {
    const res = await new Promise((resolve) => {
      chrome.scripting.executeScript(
        {
          target: { tabId },
          func: () => Boolean(document.querySelector('div[contenteditable="true"][data-tab="10"]') || document.querySelector('button[aria-label="Send"]'))
        },
        (results) => resolve(results && results[0] && results[0].result)
      );
    });
    if (res) return;
    await sleep(300);
  }
}

updateVarsPreview();


document.getElementById("forceSendBtn")?.addEventListener("click", async () => {
  const tabs = await chrome.tabs.query({ url: "https://web.whatsapp.com/*" });
  const waTab = tabs[0] || (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
  if (!waTab) return;
  const res = await sendMessageToTab(waTab.id, { action: "FORCE_SEND_MODAL" });
  if (res && res.ok) {
    statusEl.textContent = "Force Send: Modal cleared & sent.";
    return;
  }
  // Fallback MAIN-world click on bottom-right/send icon
  const [execRes] = await chrome.scripting.executeScript({
    target: { tabId: waTab.id },
    world: "MAIN",
    func: () => {
      const spans = [...document.querySelectorAll('span[data-icon="send"], span[data-icon="send-light"], button[aria-label*="send" i]')];
      const targets = spans.map((s) => s.closest("button,div[role='button']") || s).filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      });
      targets.sort((a, b) => (b.getBoundingClientRect().bottom + b.getBoundingClientRect().right) - (a.getBoundingClientRect().bottom + a.getBoundingClientRect().right));
      if (!targets[0]) return { clicked: false };
      targets[0].click();
      return { clicked: true, tag: targets[0].tagName };
    }
  });
  statusEl.textContent = execRes?.result?.clicked
    ? `MAIN-world clicked (${execRes.result.tag}). Check chat.`
    : "Force Send: No send button found.";
});
