# Engineering Challenges & Solutions

This document records the non-obvious problems encountered while building the Teams Captions Capture extension, and how each was resolved.

---

## 1. Content script not injecting into already-open tabs

**Problem**  
Chrome only auto-injects content scripts declared in `manifest.json` into pages that load *after* the extension is installed. If the user already had Teams open when they loaded the extension, the content script was absent and the popup showed "Could not reach Teams tab".

**Solution**  
Added the `scripting` and `tabs` permissions. The background service worker now pings the target tab before forwarding any message. If the ping fails (no content script), it calls `chrome.scripting.executeScript` to inject `content.js` programmatically before retrying the message.

---

## 2. Finding the correct DOM container (Teams v2 uses different selectors)

**Problem**  
The original selectors (`[data-tid="closed-captions-renderer"]`, `.ts-caption-renderer`, etc.) were based on the old Teams web app. Teams v2 (`/v2/`) uses a completely different React + Fluent UI component tree with new `data-tid` values that do not match any common documentation or prior art.

**Discovery process**  
A diagnostic snippet was run in DevTools to enumerate all elements with `data-tid` containing "caption" or "closed". This revealed the actual container:
```
data-tid="closed-caption-v2-virtual-list-content"
```
and the caption text element:
```
data-tid="closed-caption-text"
```

**Solution**  
Updated `CONTAINER_SELECTOR` and `CAPTION_TEXT_SELECTOR` to the confirmed Teams v2 values, with the old selectors kept as fallbacks for older or future Teams versions.

---

## 3. Speaker name not in a predictable sibling element

**Problem**  
Initial assumptions placed the speaker name as a sibling of the caption text span inside a `[data-tid="closed-captions-v2-items-renderer"]` wrapper. In practice, the items-renderer elements appeared in the DOM with **empty `textContent`**, and the speaker name was nowhere near where expected.

**Discovery process**  
A targeted DevTools query fetched the `outerHTML` of the caption text span's parent and grandparent, revealing:

```html
<div data-is-focusable="false" ...>
  <div>
    <div>
      <span data-tid="author">Nandan Garg</span>   ← speaker
    </div>
    <div class="fui-Flex ...">
      <span data-tid="closed-caption-text">OK.</span>  ← text
    </div>
  </div>
</div>
```

**Solution**  
`findSpeaker()` now walks up at most 6 ancestor levels from the caption text span, querying each for `[data-tid="author"]` — the confirmed Teams v2 attribute for the speaker name.

---

## 4. Entire caption container text was being stored as one blob

**Problem**  
The original `processMutation` handler called `target.closest(CAPTION_SELECTORS)` to find the caption item to process. However, `.closest()` walks *up* the DOM, and the first ancestor matching any caption selector was the **top-level container** itself (containing all visible captions). `extractText()` on the container returned every caption concatenated into a single string.

**Solution**  
Replaced the mutation-target approach with a **scan-on-mutation** pattern: on every mutation batch, query all `[data-tid="closed-caption-text"]` spans inside the container and process only those whose text has changed (tracked via `WeakMap<Element, string>`). This avoids any dependency on knowing exactly which ancestor level constitutes an "item".

---

## 5. Virtual list unmounting caption elements before capture

**Problem**  
Teams uses a virtualized list for the captions panel — DOM elements are removed as new captions scroll into view. When elements were removed, any captions not yet stored were lost.

**Solution**  
`processMutation` now iterates `m.removedNodes` *before* running the regular scan. Removed nodes (and their subtrees) are searched for `[data-tid="closed-caption-text"]` spans. Because JavaScript objects remain accessible even after DOM removal, `textContent` and parent-traversal still work on detached nodes, so speaker extraction succeeds on the way out.

---

## 6. Rolling captions creating duplicate entries (word-level)

**Problem**  
Teams streams speech recognition results in real time, updating the same DOM element's text progressively:

```
"Let's see keep saying"
"Let's see. Keep saying."
```

The merge guard compared the first 25 characters, but punctuation differences (`keep` vs `. Keep`) caused a mismatch, resulting in both versions being stored as separate entries.

**Solution**  
Switched to a **word-level prefix comparison**: both strings are normalised (lowercase, punctuation stripped, whitespace collapsed), split into word arrays, and the first `min(len_a, len_b, 8)` words are compared. Punctuation differences no longer cause false negatives.

---

## 7. Rolling captions creating duplicate entries (partial-word level)

**Problem**  
Even after the word-level fix, partial words at the end of an in-progress caption caused mismatches:

```
"A functional require"        → words: [a, functional, require]
"A functional requirement doc"→ words: [a, functional, requirement, doc]
```

`"require" ≠ "requirement"` even though the second is simply the completion of the first.

**Solution**  
Changed comparison from word-level to **character-level on normalised text**: after stripping punctuation, check whether one string is a *character prefix* of the other. `"a functional requirement doc".startsWith("a functional require")` → `true`, so the entries correctly merge. The merge window was also extended from 4 s to 8 s to accommodate long sentences that take time to fully appear.

---

## 8. "Extension context invalidated" errors after reload

**Problem**  
When the extension was reloaded during development (or auto-updated), the old content script remained attached to the `MutationObserver` in the Teams tab. Every caption mutation then triggered a `chrome.storage.local` call from a stale context, producing `Error: Extension context invalidated` spam in the console.

**Solution**  
Wrapped all `chrome.storage` calls in `try/catch`. When `Extension context invalidated` is detected, `stopCapturing()` is called to disconnect the observer and clear all timers, silencing the stale script gracefully.

---

## 9. Popup transcript rendering as a single concatenated block

**Problem**  
The initial popup rendered each transcript entry as an HTML `<div>` via `innerHTML`. Despite correct CSS (block-level elements, `margin-bottom`), the rendered output appeared as one continuous run of text in the extension popup.

**Solution**  
Switched to `element.textContent` with a plain-text format string (`\n\n` between entries) and `white-space: pre-wrap` on the container. This guarantees line breaks regardless of any CSS scoping or popup rendering quirks, and also eliminates any XSS risk from caption content.
