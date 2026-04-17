// Popup script — manages UI state and communicates with content script

const btnToggle = document.getElementById('btn-toggle');
const btnCopy = document.getElementById('btn-copy');
const btnClear = document.getElementById('btn-clear');
const btnDlTxt = document.getElementById('btn-dl-txt');
const btnDlMd = document.getElementById('btn-dl-md');
const preview = document.getElementById('preview');
const statusDot = document.getElementById('status-dot');
const statusText = document.getElementById('status-text');
const entryCount = document.getElementById('entry-count');
const wordCount = document.getElementById('word-count');
const toast = document.getElementById('toast');

let capturing = false;
let transcript = [];
let refreshTimer = null;

// --- Helpers ---

function showToast(msg, color = '#22c55e') {
  toast.textContent = msg;
  toast.style.background = color;
  toast.classList.add('show');
  setTimeout(() => toast.classList.remove('show'), 2000);
}

function formatTime(iso) {
  const d = new Date(iso);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function setStatus(active) {
  capturing = active;
  statusDot.className = active ? 'active' : '';
  statusText.textContent = active ? 'Recording captions…' : 'Idle — press Start to begin';
  btnToggle.textContent = active ? '⏹ Stop Capturing' : '▶ Start Capturing';
  btnToggle.className = active ? 'recording' : '';
}

function renderPreview(entries) {
  transcript = entries;

  if (!entries.length) {
    preview.innerHTML = `
      <div class="empty-state">
        <div class="icon">📝</div>
        No captions captured yet.<br>Enable captions in Teams, then press Start.
      </div>`;
    entryCount.textContent = '';
    wordCount.textContent = '';
    return;
  }

  entryCount.textContent = `${entries.length} lines`;
  const words = entries.reduce((n, e) => n + e.text.split(/\s+/).length, 0);
  wordCount.textContent = `~${words} words`;

  const lines = entries.map(e =>
    `${e.speaker}  ·  ${formatTime(e.ts)}\n${e.text}`
  ).join('\n\n');
  preview.textContent = lines;

  // Auto-scroll to bottom
  preview.scrollTop = preview.scrollHeight;
}

// --- Formatting for export ---

function toPlainText(entries) {
  return entries.map(e =>
    `[${formatTime(e.ts)}] ${e.speaker}\n${e.text}`
  ).join('\n\n');
}

function toMarkdown(entries) {
  const header = `# Meeting Transcript\n_Captured ${new Date().toLocaleString()}_\n\n---\n\n`;
  const body = entries.map(e =>
    `**${e.speaker}** _(${formatTime(e.ts)})_\n\n${e.text}`
  ).join('\n\n---\n\n');
  return header + body;
}

function download(content, filename, mime) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function filenameBase() {
  const now = new Date();
  const pad = n => String(n).padStart(2, '0');
  return `teams-transcript-${now.getFullYear()}${pad(now.getMonth()+1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
}

// --- Storage polling ---

function loadState() {
  chrome.storage.local.get(['transcript', 'capturing'], ({ transcript: t = [], capturing: c = false }) => {
    renderPreview(t);
    setStatus(c);
  });
}

function startPolling() {
  if (refreshTimer) return;
  refreshTimer = setInterval(() => {
    chrome.storage.local.get(['transcript', 'capturing'], ({ transcript: t = [], capturing: c = false }) => {
      renderPreview(t);
      if (capturing !== c) setStatus(c);
    });
  }, 1000);
}

function stopPolling() {
  if (refreshTimer) {
    clearInterval(refreshTimer);
    refreshTimer = null;
  }
}

// --- Messaging content script ---

function sendToContent(action) {
  return new Promise(resolve => {
    chrome.runtime.sendMessage({ target: 'content', action }, response => {
      if (chrome.runtime.lastError) {
        resolve({ ok: false, error: chrome.runtime.lastError.message });
      } else {
        resolve(response || { ok: false });
      }
    });
  });
}

// --- Event listeners ---

btnToggle.addEventListener('click', async () => {
  btnToggle.disabled = true;
  if (!capturing) {
    const res = await sendToContent('start');
    if (res.ok) {
      setStatus(true);
    } else {
      showToast('Could not reach Teams tab — is Teams open?', '#ef4444');
    }
  } else {
    const res = await sendToContent('stop');
    if (res.ok) {
      setStatus(false);
    } else {
      // Force-stop via storage even if message fails
      chrome.storage.local.set({ capturing: false });
      setStatus(false);
    }
  }
  btnToggle.disabled = false;
});

btnCopy.addEventListener('click', async () => {
  if (!transcript.length) { showToast('Nothing to copy yet', '#f59e0b'); return; }
  try {
    await navigator.clipboard.writeText(toPlainText(transcript));
    showToast('Copied to clipboard!');
  } catch {
    showToast('Clipboard write failed', '#ef4444');
  }
});

btnClear.addEventListener('click', () => {
  if (!confirm('Clear the entire transcript?')) return;
  chrome.storage.local.set({ transcript: [] }, () => {
    renderPreview([]);
    showToast('Transcript cleared');
  });
});

btnDlTxt.addEventListener('click', () => {
  if (!transcript.length) { showToast('Nothing to download yet', '#f59e0b'); return; }
  download(toPlainText(transcript), `${filenameBase()}.txt`, 'text/plain');
  showToast('Downloading .txt…');
});

btnDlMd.addEventListener('click', () => {
  if (!transcript.length) { showToast('Nothing to download yet', '#f59e0b'); return; }
  download(toMarkdown(transcript), `${filenameBase()}.md`, 'text/markdown');
  showToast('Downloading .md…');
});

// --- Init ---

loadState();
startPolling();
window.addEventListener('unload', stopPolling);
