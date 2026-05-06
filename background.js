// Background service worker — relays messages from popup to active tab,
// injecting the content script first if the tab was already open when
// the extension was loaded.

const TEAMS_ORIGINS = [
  'https://teams.microsoft.com',
  'https://teams.live.com',
  'https://teams.cloud.microsoft.com',
  'https://teams.cloud.microsoft',
];

// Also matches MCAS proxy URLs (*.mcas.ms) and Teams subdomains
function isTeamsTab(tab) {
  if (!tab || !tab.url) return false;
  if (TEAMS_ORIGINS.some(o => tab.url.startsWith(o))) return true;
  try {
    const host = new URL(tab.url).hostname;
    return host.endsWith('.mcas.ms') || host.endsWith('.teams.microsoft.com');
  } catch {
    return false;
  }
}

async function ensureContentScript(tabId) {
  // Ping first — if the script is already running, we're done.
  try {
    await chrome.tabs.sendMessage(tabId, { action: 'ping' });
    return; // already injected
  } catch (_) {
    // Not injected yet — fall through to programmatic injection
  }
  await chrome.scripting.executeScript({
    target: { tabId },
    files: ['content.js'],
  });
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.target !== 'content') {
    sendResponse({ ok: false, error: 'not for background' });
    return true;
  }

  (async () => {
    // Find the Teams tab — prefer the active tab, fall back to any Teams tab
    let [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

    if (!isTeamsTab(tab)) {
      const teamsTabs = await chrome.tabs.query({ url: [
        ...TEAMS_ORIGINS.map(o => o + '/*'),
        'https://*.mcas.ms/*',
        'https://*.teams.microsoft.com/*',
        'https://*.cloud.microsoft/*',
      ]});
      tab = teamsTabs[0] || null;
    }

    if (!tab) {
      sendResponse({ ok: false, error: 'No Teams tab found — is Teams open?' });
      return;
    }

    try {
      await ensureContentScript(tab.id);
      const response = await chrome.tabs.sendMessage(tab.id, msg);
      sendResponse(response);
    } catch (err) {
      sendResponse({ ok: false, error: err.message });
    }
  })();

  return true; // keep channel open for async
});
