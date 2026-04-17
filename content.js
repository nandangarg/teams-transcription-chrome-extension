// Teams Captions Capture — content script (Teams v2 / new Teams)
//
// Confirmed DOM structure (teams.microsoft.com/v2/):
//   [data-tid="closed-caption-v2-virtual-list-content"]   ← container
//     [data-tid="closed-captions-v2-items-renderer"]      ← per-caption row wrapper
//       (speaker name span — no data-tid)
//       [data-tid="closed-caption-text"]                  ← caption text span

const CONTAINER_SELECTOR = '[data-tid="closed-caption-v2-virtual-list-content"]';

// Fallbacks in order for older / future Teams versions
const CONTAINER_FALLBACKS = [
  '[data-tid="closed-caption-renderer-wrapper"]',
  '[data-tid="closed-caption-v2-window-wrapper"]',
  '[data-tid="closed-captions-renderer"]',
  '[data-tid="closed-captions"]',
];

const CAPTION_TEXT_SELECTOR = '[data-tid="closed-caption-text"]';
const CAPTION_ITEM_SELECTOR = '[data-tid="closed-captions-v2-items-renderer"]';

let observer = null;
let captionContainer = null;
let isCapturing = false;
let lastEntry = null;

// Per-element last-seen text — avoids re-storing unchanged captions
const seenText = new WeakMap();

// ── Container discovery ───────────────────────────────────────────────────────

function findCaptionContainer() {
  const primary = document.querySelector(CONTAINER_SELECTOR);
  if (primary) return primary;
  for (const sel of CONTAINER_FALLBACKS) {
    const el = document.querySelector(sel);
    if (el) return el;
  }
  return null;
}

// ── Speaker extraction ────────────────────────────────────────────────────────

// DOM structure (Teams v2, confirmed):
//   div[data-is-focusable]               ← caption entry
//     └── div
//         ├── div > span[data-tid="author"]           ← speaker name
//         └── div > span[data-tid="closed-caption-text"]  ← caption text
function findSpeaker(textEl) {
  // Walk up to find [data-tid="author"] within the same caption entry
  let el = textEl.parentElement;
  for (let i = 0; i < 6 && el && el !== captionContainer; i++) {
    const author = el.querySelector('[data-tid="author"]');
    if (author) return author.textContent.trim() || null;
    el = el.parentElement;
  }
  return null;
}

// ── Storage ───────────────────────────────────────────────────────────────────

// Strip punctuation + extra whitespace for fuzzy text comparison.
function normText(s) {
  return s.toLowerCase().replace(/[^\w\s]/g, '').replace(/\s+/g, ' ').trim();
}

// A rolling caption means Teams is streaming the same utterance in-place.
// We compare normalized (punctuation-stripped) text at the character level so
// partial words are handled: "require" is a prefix of "requirement" ✓
// Two truly different utterances will diverge early in their normalized forms.
function isRollingUpdate(prevText, newText) {
  if (prevText === newText) return true;
  const a = normText(prevText);
  const b = normText(newText);
  if (!a || !b) return false;
  return b.startsWith(a) || a.startsWith(b);
}

async function appendEntry(speaker, text) {
  if (!text) return;
  const key = `${speaker}||${text}`;
  if (lastEntry === key) return;
  lastEntry = key;

  const entry = { ts: new Date().toISOString(), speaker: speaker || 'Unknown', text };
  try {
    const { transcript = [] } = await chrome.storage.local.get('transcript');
    const prev = transcript[transcript.length - 1];
    // Only replace the previous entry if it looks like a rolling in-place update,
    // not just because the same speaker spoke again quickly.
    if (prev && prev.speaker === entry.speaker &&
        new Date(entry.ts) - new Date(prev.ts) < 8000 &&
        isRollingUpdate(prev.text, entry.text)) {
      transcript[transcript.length - 1] = entry;
    } else {
      transcript.push(entry);
    }
    await chrome.storage.local.set({ transcript });
  } catch (err) {
    if (err.message?.includes('Extension context invalidated')) {
      // Extension was reloaded — this stale content script must stop itself
      stopCapturing();
    }
  }
}

// ── Scanning ──────────────────────────────────────────────────────────────────

// On every mutation we do a full scan of all visible caption text spans.
// The WeakMap ensures we only call appendEntry when text actually changes.
function scanForCaptions() {
  if (!isCapturing || !captionContainer) return;

  const textEls = captionContainer.querySelectorAll(CAPTION_TEXT_SELECTOR);
  for (const textEl of textEls) {
    const text = textEl.textContent.trim();
    if (!text) continue;
    if (seenText.get(textEl) === text) continue;
    seenText.set(textEl, text);

    const speaker = findSpeaker(textEl);
    console.debug('[TeamsCapture]', speaker || 'Unknown', '→', text);
    appendEntry(speaker, text);
  }
}

// ── Observer lifecycle ────────────────────────────────────────────────────────

function captureNode(node) {
  if (node.nodeType !== Node.ELEMENT_NODE) return;
  const textEls = node.matches(CAPTION_TEXT_SELECTOR)
    ? [node]
    : [...node.querySelectorAll(CAPTION_TEXT_SELECTOR)];
  for (const textEl of textEls) {
    const text = textEl.textContent.trim();
    if (!text || seenText.get(textEl) === text) continue;
    seenText.set(textEl, text);
    appendEntry(findSpeaker(textEl), text);
  }
}

function processMutation(mutations) {
  // Capture items being REMOVED by the virtual list before they're gone
  for (const m of mutations) {
    for (const node of m.removedNodes) captureNode(node);
  }
  scanForCaptions();
}

function startObserver(container) {
  captionContainer = container;
  if (observer) observer.disconnect();
  observer = new MutationObserver(processMutation);
  observer.observe(container, { childList: true, subtree: true, characterData: true });
  console.log('[TeamsCapture] Observing:', container.dataset?.tid || container);
  scanForCaptions(); // capture anything already visible
}

let pollTimer = null;
function pollForContainer() {
  if (pollTimer) return;
  pollTimer = setInterval(() => {
    if (!isCapturing) { clearInterval(pollTimer); pollTimer = null; return; }
    const c = findCaptionContainer();
    if (c) { clearInterval(pollTimer); pollTimer = null; startObserver(c); }
  }, 2000);
}

function startCapturing() {
  isCapturing = true;
  lastEntry = null;
  const container = findCaptionContainer();
  if (container) {
    startObserver(container);
  } else {
    console.log('[TeamsCapture] Container not found — polling...');
    pollForContainer();
  }
  chrome.storage.local.set({ capturing: true });
}

function stopCapturing() {
  isCapturing = false;
  captionContainer = null;
  if (observer) { observer.disconnect(); observer = null; }
  if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
  chrome.storage.local.set({ capturing: false });
}

// ── Messaging ─────────────────────────────────────────────────────────────────

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  switch (msg.action) {
    case 'start':  startCapturing();  sendResponse({ ok: true, status: 'capturing' }); break;
    case 'stop':   stopCapturing();   sendResponse({ ok: true, status: 'stopped' });   break;
    case 'ping':   sendResponse({ ok: true, capturing: isCapturing });                  break;
    default:       sendResponse({ ok: false, error: 'unknown action' });
  }
  return true;
});

chrome.storage.local.get('capturing', ({ capturing }) => {
  if (capturing) startCapturing();
});
