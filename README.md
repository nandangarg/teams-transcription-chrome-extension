# Teams Captions Capture

A Chrome extension (Manifest V3) that captures Microsoft Teams live captions in real time and exports them as a structured transcript.

---

## Prerequisites

- Google Chrome (or any Chromium-based browser)
- A Microsoft Teams account with access to meetings on `teams.microsoft.com/v2/`
- Live Captions enabled in your Teams meeting

---

## Installation

1. **Download / clone this repository** to a folder on your computer.

2. **Open Chrome Extensions**
   - Navigate to `chrome://extensions` in the address bar, or
   - Go to **Menu → More Tools → Extensions**

3. **Enable Developer Mode**
   - Toggle **Developer mode** on (top-right corner of the Extensions page)

4. **Load the extension**
   - Click **Load unpacked**
   - Select the root folder of this project (the one containing `manifest.json`)
   - The extension icon (🎙) will appear in the Chrome toolbar

> **Tip:** Pin the extension by clicking the puzzle-piece icon in the toolbar and pinning "Teams Captions Capture".

---

## How to Use

### Step 1 — Join a Teams meeting

Open `https://teams.microsoft.com/v2/` and join or start a meeting.

### Step 2 — Enable Live Captions in Teams

Inside the meeting, turn on live captions:
- Click the **three-dot menu (…)** in the meeting toolbar
- Select **Language and speech → Turn on live captions**

You should see the captions panel appear at the bottom of the meeting window.

### Step 3 — Start capturing

- Click the extension icon (🎙) in the Chrome toolbar to open the popup
- Click **▶ Start Capturing**
- The status indicator turns green and shows **Recording captions…**

### Step 4 — Monitor the live transcript

The **Live Transcript** panel in the popup updates in real time as captions are captured. Each entry shows:
```
Speaker Name  ·  HH:MM:SS
Caption text
```

### Step 5 — Export or copy the transcript

When you are done (or at any point during the meeting):

| Button | Action |
|---|---|
| **⧉ Copy** | Copies the full transcript to clipboard as plain text |
| **⬇ Download .txt** | Downloads a `.txt` file with `[HH:MM:SS] Speaker` headers |
| **⬇ Download .md** | Downloads a Markdown file suitable for notes / wikis |
| **✕ Clear** | Wipes the stored transcript (asks for confirmation) |
| **⏹ Stop Capturing** | Stops the observer; transcript is preserved in storage |

### Step 6 — Reloading / rejoining

- If you reload the Teams tab, click **Stop → Start** again to re-attach the observer.
- If you reload the extension itself (`chrome://extensions` → ↺), click **Start** once — the fresh content script will inject automatically.

---

## File Structure

```
meeting-transcription-tool/
├── manifest.json        Chrome MV3 manifest
├── content.js           MutationObserver + caption extraction (Teams tab)
├── background.js        Service worker — relays popup ↔ content messages
├── popup.html           Extension popup UI
├── popup.js             Popup logic (state, rendering, export)
├── icons/
│   ├── icon16.png
│   ├── icon48.png
│   └── icon128.png
├── docs/
│   ├── architecture.md  How the extension works internally
│   └── challenges.md    Engineering challenges & solutions
└── README.md
```

---

## Permissions Used

| Permission | Why |
|---|---|
| `storage` | Persist transcript across popup open/close |
| `activeTab` | Access the currently active Teams tab |
| `scripting` | Inject content script into tabs already open at install time |
| `tabs` | Find Teams tabs when the active tab is not Teams |
| `clipboardWrite` | Copy transcript to clipboard |

---

## Troubleshooting

| Symptom | Fix |
|---|---|
| "Could not reach Teams tab" | Make sure you are on `teams.microsoft.com/v2/` and captions are enabled |
| No captions captured | Confirm live captions panel is visible in Teams, then Stop → Clear → Start |
| Transcript stops updating | Reload the extension (`chrome://extensions` → ↺), then click Start |
| Duplicate entries | Upgrade to the latest version of this extension |

---

## Supported URLs

The extension activates on any of these domains:

| URL pattern | Scenario |
|---|---|
| `teams.microsoft.com` | Standard Teams web |
| `teams.live.com` | Personal Microsoft account Teams |
| `teams.cloud.microsoft.com` | Microsoft 365 cloud variant |
| `*.mcas.ms` | MCAS / Defender for Cloud Apps proxy (e.g. `teams.cloud.microsoft.mcas.ms`) |
| `*.teams.microsoft.com` | Teams subdomains |

## Limitations

- Works only on the Teams **web app** — the desktop Teams app is not supported.
- Relies on Teams' internal `data-tid` DOM attributes (`closed-caption-v2-virtual-list-content`, `closed-caption-text`, `author`), which may change with Teams updates.
- Live captions must be enabled **before** or shortly after clicking Start — captions that appeared before the observer attached are not back-filled.
