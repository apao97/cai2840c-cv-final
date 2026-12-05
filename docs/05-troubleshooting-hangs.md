# 05 · Why the app can hang, and how a user fixes it in Chrome DevTools

> Scope: the realistic ways a fully client-side OpenCV.js + IndexedDB app freezes or gets stuck, how the app should defend against each, and the exact Chrome DevTools steps a user (or grader) can take to recover.

---

## 1. Failure modes

| # | Symptom | Likely cause | Prevention in code | User fix |
|---|---|---|---|---|
| 1 | Stuck on "Loading OpenCV…" forever | `opencv.js` download failed/was cut off (10 MB file), `Module` defined after the script ran, or code `await`s the official `cv` object (doc 01) | Load timeout + error UI; define `Module` first; wait on `onRuntimeInitialized` | Reload; DevTools → Network: check `opencv.js` status; *Disable cache* + reload; Clear site data |
| 2 | Spinner never ends after moving a slider / page unresponsive | Heavy filter on the **main thread**, or the worker is busy/looping on a huge image | All OpenCV work in a worker; downscale input; debounce; watchdog `terminate()` + respawn | Wait / Reload; Chrome Task Manager to end the tab if frozen |
| 3 | Processing stops working after many renders; console shows abort / OOM / "Cannot enlarge memory" | **Leaked `cv.Mat`s** filling Wasm memory (it never shrinks) or a very large photo | `try/finally` delete pattern; cap at 2048 px; restart worker on error | Reload the page (kills the worker and its heap) |
| 4 | Gallery never loads / "Saving…" never finishes after an update | **Blocked IndexedDB upgrade**: another tab holds the old DB version open and doesn't close it on `versionchange` | Handle `onblocked` (show "close other tabs") and `onversionchange` → `db.close()` | Close other tabs of the site; or DevTools → IndexedDB → *Delete database* |
| 5 | Save throws `TransactionInactiveError` / saves randomly missing | Awaiting `canvas.toBlob()` or other non-IDB promise **inside** a transaction | Create Blobs before opening the tx | — (code bug) |
| 6 | Save fails: "QuotaExceededError" | Origin over quota / disk full | Catch it; show usage via `navigator.storage.estimate()`; offer delete-oldest | Delete sketches; DevTools → Storage to see usage; Clear site data (loses gallery) |
| 7 | Gallery suddenly empty | Best-effort storage evicted (storage pressure), Safari 7-day rule, private window, or user cleared data | `navigator.storage.persist()`; Export feature | Nothing to recover — explain and re-create |
| 8 | Camera button does nothing | Permission prompt ignored (promise never settles) / denied, or camera used by another app (`NotReadableError`) | Timeout UI + error messages per error name; stop tracks when leaving | Site settings → Camera → Allow; close other apps using the camera |
| 9 | Old version keeps running after a deploy | Browser/service-worker cache of app files | Version folder for vendor files; `max-age=0` for app files; careful SW updates | Hard reload; DevTools → Application → Storage → Clear site data (incl. unregister service workers) |
| 10 | Wasm loads slowly with console warning "streaming compile failed … MIME type" | `.wasm` served without `application/wasm` | `_headers` rule (doc 04) | — (deploy fix) |

### Why the worker matters for "hangs"
If OpenCV runs on the main thread, a long Wasm call blocks rendering and input, and the tab shows "Page unresponsive". In a worker the UI stays alive, and the main thread can **`worker.terminate()`**, which MDN describes as killing the worker immediately, then spawn a fresh one — the cleanest recovery for both infinite loops and a full Wasm heap.

### Why an IndexedDB upgrade "hangs"
Opening version N+1 while any connection to version N is open fires `blocked` on the new request and the upgrade **waits** until the old connection closes (MDN). If the old tab doesn't listen for `versionchange` and call `db.close()`, the new tab's `open()` simply never succeeds — it looks like an infinite "Loading gallery…". Fix in code: `onversionchange → close()` + an `onblocked` message.

## 2. Chrome DevTools recovery guide (for users and graders)

Open DevTools: **F12** or **Ctrl+Shift+I** (Windows/Linux) / **Cmd+Option+I** (macOS). Open the **Application** panel (or Command Menu **Ctrl/Cmd+Shift+P** → "Show Application").

### 2.1 Inspect the gallery data (IndexedDB)
1. Application → expand **IndexedDB**. Each database is listed with its name and origin (`sketch-studio`).
2. Click the database to see its **origin and version number** — useful to confirm whether an upgrade happened.
3. Click an object store (`sketches`, `images`, `settings`, `history`) to see key–value pairs and the total entry count. Click a cell in **Value** to expand it.
4. The view is **not live**: click the **Refresh** icon (store) or **Refresh database** (database) after the app changes data.
5. Values can't be edited here; to change data, run JavaScript in a **Snippet** (Sources → Snippets) and check the Console.

### 2.2 Delete data
- **One record:** open the store, click the row (it turns blue), press **Delete** or click **Delete Selected**.
- **Whole store:** open the store → **Clear object store**.
- **Whole database (fixes a stuck/blocked/corrupt schema):** select the database → **Delete database**. Close other tabs of the site first; then reload — the app recreates the DB at the current version.

### 2.3 Storage pane: usage, quota, Clear site data
1. Application → **Storage** (called *Clear storage* in older Chrome versions).
2. **Usage**: a breakdown (pie chart) of what this origin stores (IndexedDB, Cache storage, service workers…) against its quota.
3. **Simulate custom storage quota** (checkbox): set a small quota (e.g. 20 MB) to test the app's `QuotaExceededError` handling without filling a disk.
4. **Clear site data**: with the **IndexedDB** checkbox enabled (plus *Unregister service workers*, *Cache storage*, *Local and session storage* as needed), click **Clear site data**. This wipes the gallery — export first if possible — but resets every stuck state (DB version, caches, service worker).

### 2.4 Other panels that help with hangs *(general Chrome DevTools knowledge, not from the IndexedDB page)*
- **Network:** confirm `opencv.js` / `.wasm` loaded (status 200, size, `content-type`), tick **Disable cache** and reload to rule out a stale or truncated cached copy.
- **Console:** OpenCV exceptions, Wasm MIME warnings, IndexedDB errors (`VersionError`, `QuotaExceededError`).
- **Sources → Threads:** select `sketch.worker.js` to pause it and see where it's stuck.
- **Performance:** record while dragging a slider; long tasks on the Main thread mean OpenCV (or big `getImageData`/`toBlob` work) is running on the UI thread.
- **Memory:** heap snapshots for JS leaks such as un-revoked object URLs. The Wasm heap appears as one large `ArrayBuffer`; leaking Mats shows up as that buffer growing between jobs.
- **Chrome Task Manager** (⋮ → More tools → Task manager, or **Shift+Esc** on Windows/Linux): see the tab's memory and **End process** if the tab is completely frozen.
- **Site settings** (lock icon in the address bar): reset Camera permission.

### 2.5 Caveats from the DevTools IndexedDB docs
- Data shown is a snapshot; refresh after changes.
- IndexedDB databases created by third-party frames (e.g. an `<iframe>` ad) are not shown.
- The IndexedDB page was last updated in 2019, so button names may differ slightly in current Chrome.

## 3. Built-in "Repair" panel (recommended app feature)
Give users an in-app equivalent so they never need DevTools:
- **Restart engine** → `engine.spawn()` (new worker, fresh Wasm heap).
- **Storage used: X MB of Y MB** (`navigator.storage.estimate()`), **Request persistent storage**.
- **Export gallery** → downloads every sketch.
- **Reset app data** → close the DB, `indexedDB.deleteDatabase('sketch-studio')` (handle its `blocked` event too), then reload.

## Sources
- Chrome DevTools — View and change IndexedDB data: https://developer.chrome.com/docs/devtools/storage/indexeddb
- Chrome DevTools — Application panel overview (Storage tab: usage chart, clear site data, simulate custom quota): https://developer.chrome.com/docs/devtools/application
- Chromium DevTools front-end source for the Storage view (button/checkbox labels): https://chromium.googlesource.com/devtools/devtools-frontend/+/main/front_end/panels/application/StorageView.ts
- MDN Using IndexedDB (blocked / versionchange / transaction lifetime): https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API/Using_IndexedDB
- MDN `blocked` event: https://developer.mozilla.org/en-US/docs/Web/API/IDBOpenDBRequest/blocked_event
- MDN Storage quotas and eviction criteria: https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria
- MDN Using Web Workers (`terminate()`): https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Using_web_workers
- MDN `getUserMedia()`: https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia
- MDN `instantiateStreaming()`: https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface/instantiateStreaming_static
- Note: https://developer.chrome.com/docs/devtools/storage/application could not be fetched from the research environment; the Storage-pane details come from the Application overview page and Chromium source labels above.
