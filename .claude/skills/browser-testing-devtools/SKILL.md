---
name: browser-testing-devtools
description: Test the browser-only app and debug it in Chrome DevTools — Playwright end-to-end tests, leak and hang tests, two-tab IndexedDB upgrade test, simulated storage quota, and the Application panel (IndexedDB, Storage, Clear site data). Use when writing tests, verifying a fix, or guiding a user through recovery.
---

# Browser testing & Chrome DevTools (S22)

Owner: qa-test-engineer · Also used by: opencv-js-expert, webassembly-expert, indexeddb-expert, web-platform-engineer, netlify-static-deploy-expert
Full research: `docs/05-troubleshooting-hangs.md`

## Automated (tests/, Playwright, run against a local static server)
- `load.spec`: OpenCV ready within 30 s; buttons enabled after ready.
- `styles.spec`: each style renders a fixture photo; output not blank; changing Detail changes pixels.
- `save-gallery.spec`: save → reload → sketch still in gallery with original + sketch Blobs.
- `leak.spec`: 50 renders, heap size (exposed in dev via `engine.debugHeap()`) plateaus.
- `watchdog.spec`: dev-only hanging style → reset message → next render works.
- `db-upgrade.spec`: two pages, bump version in one → `blocked` banner, then success after the other closes.
- `quota.spec`: CDP `Storage.overrideQuotaForOrigin` (or manual DevTools custom quota) → friendly quota error.
Fixtures in `tests/fixtures/` (small, license-free or self-made photos).

## Manual DevTools recipes
- **Inspect gallery:** Application → IndexedDB → `sketch-studio` (shows origin + version) → store → rows; click a Value to expand. Not live: click **Refresh**.
- **Delete data:** select row → Delete Selected · **Clear object store** · select DB → **Delete database** (close other tabs first).
- **Storage pane:** usage chart; **Simulate custom storage quota**; **Clear site data** with IndexedDB (+ service workers, cache) checked — wipes the gallery.
- **Network:** opencv.js status/size/headers; **Disable cache** + reload; request blocking to simulate a failed load.
- **Sources → Threads:** pause `sketch.worker.js` to see where it's stuck.
- **Performance / Memory:** long tasks on Main; Wasm heap as one big ArrayBuffer growing between jobs = leak.
- **Task Manager** (Shift+Esc on Windows/Linux): end a frozen tab.

## Bug report format
`BUG <id>: steps · expected · actual · browser/version · evidence (console, screenshot) · suspected owner`
