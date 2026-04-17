# Architecture

## Overview

The extension is split into three execution contexts that communicate via Chrome's messaging APIs and `chrome.storage.local`.

```
┌─────────────────────────────────────┐
│          Teams Tab (page)           │
│                                     │
│  content.js                         │
│  ├── MutationObserver               │
│  │   └── watches caption container  │
│  ├── scanForCaptions()              │
│  │   └── queries [data-tid=         │
│  │       "closed-caption-text"]     │
│  └── appendEntry()                  │
│      └── chrome.storage.local       │
└──────────────┬──────────────────────┘
               │ chrome.runtime.sendMessage
               ▼
┌─────────────────────────────────────┐
│       background.js (SW)            │
│  Relays popup ↔ content messages    │
│  Injects content script on demand   │
└──────────────┬──────────────────────┘
               │ chrome.tabs.sendMessage
               ▼
┌─────────────────────────────────────┐
│     popup.html / popup.js           │
│  ├── Start / Stop toggle            │
│  ├── Polls storage every 1 s        │
│  ├── Renders live transcript        │
│  └── Copy / Download / Clear        │
└─────────────────────────────────────┘
```

---

## Content Script (`content.js`)

### Container discovery

Teams v2 renders captions inside:
```
[data-tid="closed-caption-v2-virtual-list-content"]
```
The script polls every 2 seconds until this element appears (it only exists when captions are active).

### DOM structure (Teams v2, confirmed)

```html
<div data-tid="closed-caption-v2-virtual-list-content">  <!-- container -->
  <div data-is-focusable="false" ...>                    <!-- caption entry -->
    <div>
      <div>
        <span data-tid="author">Nandan Garg</span>       <!-- speaker -->
      </div>
      <div class="fui-Flex ...">
        <span data-tid="closed-caption-text">OK.</span>  <!-- caption text -->
      </div>
    </div>
  </div>
  ...
</div>
```

### Observation strategy

A single `MutationObserver` watches the container with `{ childList, subtree, characterData }`. On every mutation batch:

1. **Removed nodes** — captured immediately before the virtual list unmounts them.
2. `scanForCaptions()` — queries all current `[data-tid="closed-caption-text"]` spans and processes any whose text has changed since the last scan.

A `WeakMap<Element, string>` tracks the last-seen text per DOM element to avoid re-storing unchanged captions.

### Rolling caption deduplication

Teams streams speech character-by-character, producing intermediate states:

```
"A functional require"
"A functional requirement doc"
"A functional requirement document and I want to create..."
```

`isRollingUpdate(prev, next)` normalises both strings (lowercase, strip punctuation) and checks whether one is a character-level prefix of the other. If yes, the storage entry is replaced in-place rather than appended. The merge window is 8 seconds to cover long utterances.

### Storage format

Each transcript entry is a plain object stored in an array under `chrome.storage.local`:

```json
{
  "transcript": [
    { "ts": "2024-04-17T10:30:01.000Z", "speaker": "Nandan Garg",     "text": "OK." },
    { "ts": "2024-04-17T10:30:04.000Z", "speaker": "Bhavesh Mandwani","text": "Sounds good." }
  ],
  "capturing": true
}
```

---

## Background Service Worker (`background.js`)

Handles two tasks:

1. **Message relay** — the popup cannot message a content script directly; all `{ target: "content" }` messages are routed through the SW which finds the correct tab.
2. **On-demand injection** — if the content script isn't running (tab was open before the extension was installed/reloaded), the SW pings the tab first, and if there's no response it calls `chrome.scripting.executeScript` to inject `content.js` before forwarding the message.

---

## Popup (`popup.js`)

- Polls `chrome.storage.local` every **1 second** to refresh the transcript view.
- Renders using `element.textContent` (not `innerHTML`) with `white-space: pre-wrap` to guarantee line breaks without any HTML injection risk.
- Export formats:
  - **Plain text** — `[HH:MM:SS] Speaker\nText\n\n`
  - **Markdown** — `**Speaker** _(HH:MM:SS)_\n\nText\n\n---\n\n`
- Downloads are created via `URL.createObjectURL(Blob)` and a synthetic `<a>` click.
