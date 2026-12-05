# Sketch Studio — Photo-to-Sketch (CAI2840C final project)

Turn a photo into a **pencil sketch, ink outline or charcoal drawing** in your browser. Upload a photo or take one with your webcam, pick a style, and adjust **Detail** and **Contrast**. Every sketch you save goes into a gallery that survives a page refresh.

- **Computer vision:** [OpenCV.js](https://docs.opencv.org/4.13.0/) **4.13.0** (OpenCV compiled to WebAssembly), running in a Web Worker so the page never freezes.
- **Storage:** IndexedDB database `sketch-studio` (original photo, sketch and thumbnail Blobs, plus settings and history).
- **Hosting:** a static site on Netlify. No servers, no functions, no API keys. **Your photos never leave your device.**
- Plain HTML, CSS and JavaScript (ES modules); no framework and no bundler.

Design and research: [`docs/README.md`](docs/README.md) · flows [`docs/design/flows.md`](docs/design/flows.md) · visual spec [`docs/design/visual-spec.md`](docs/design/visual-spec.md) · decisions [`docs/handoffs/decisions.md`](docs/handoffs/decisions.md) · tests [`docs/test-report.md`](docs/test-report.md).

## How it works
```
Upload / webcam ─► downscale (≤ 2048 px save, ≤ 800 px preview) ─► engine.js ─postMessage─► sketch.worker.js
                                                                     ▲  watchdog 15 s          │ opencv.js 4.13.0 (Wasm)
Canvas preview ◄─────────────────── ImageData (transferred) ─────────┘                         │ styles.js: pencil/ink/charcoal
Save ─► toBlob (JPEG original, PNG sketch, JPEG thumb) ─► db.js: one IndexedDB transaction ─► Gallery
```

| File | What it does |
|---|---|
| `index.html`, `src/app.js` | Page and UI wiring (upload, camera, sliders, gallery, Repair panel) |
| `src/image-input.js`, `src/camera.js`, `src/zip.js` | Decode and downscale photos, webcam capture, `.zip` export |
| `src/engine.js`, `src/sketch.worker.js` | Loads OpenCV in a classic worker; render queue, watchdog, restart |
| `src/styles.js` | The three sketch pipelines (every `cv.Mat` deleted in `finally`) |
| `src/db.js` | IndexedDB schema v1, save/list/delete, quota, export, reset |
| `src/styles.css` | Liquid-Glass-style design tokens and components (light and dark) |
| `netlify.toml`, `_headers`, `scripts/fetch-opencv.sh` | Netlify build and headers |
| `tests/` | Unit, contract and Playwright end-to-end tests |

## Run it locally
You need a local web server. Opening `index.html` from disk (`file://`) won't work, because workers and the camera need a real origin.

1. Download OpenCV.js once. The file is about 10–11 MB, is not committed to Git, and lands in `vendor/`:
   ```sh
   sh scripts/fetch-opencv.sh
   ```
2. Start a server from the repo root. Either of these works:
   ```sh
   node tests/serve.mjs            # http://localhost:8080 (applies the same headers as Netlify)
   npx netlify dev                 # Netlify CLI (run the fetch script first)
   ```
3. Open <http://localhost:8080>. The camera works on `localhost` and on HTTPS sites.

### Run the tests
```sh
cd tests
npm install
npm run test:unit                  # 47 unit + contract tests (Node only, no browser)
npx playwright install             # one-time browser download
npm run test:e2e                   # end-to-end tests with real OpenCV (Chromium, Firefox, WebKit)
```
See [`docs/test-report.md`](docs/test-report.md) for what has been verified and what still needs a run with the real OpenCV file.

## Deploy on Netlify
The repo is ready to import. Each push to `main` deploys, and pull requests get deploy previews.

1. Sign in at <https://app.netlify.com> → **Add new site → Import an existing project → GitHub**, then pick `apao97/cai2840c-cv-final`.
2. Use these build settings. `netlify.toml` already sets them, so the form should fill itself in:

   | Setting | Value |
   |---|---|
   | Branch to deploy | `main` |
   | Base directory | *(leave empty: repo root)* |
   | Build command | `sh scripts/fetch-opencv.sh` |
   | Publish directory | `.` |
   | Functions directory | *(none)* |
   | Environment variables | none needed (`OPENCV_VERSION=4.13.0` is set in `netlify.toml`) |
3. Deploy. The build log should show a line like `[fetch-opencv] opencv.js 4.13.0: 10xxxxxx bytes`. The build **fails on purpose** if the download is missing or smaller than 1 MB.
4. Check the live site at `https://<name>.netlify.app`:
   - The camera permission prompt appears (HTTPS).
   - DevTools → Network → `opencv.js` shows status 200, `content-encoding: br` (or gzip) and `cache-control: public, max-age=31536000, immutable`.
   - A second visit loads OpenCV from disk cache, and app changes from a new deploy show without clearing the cache.

**If the deploy fails on file size:** Netlify notes that files over 10 MB may fail to upload, and `opencv.js` is close to that. If the upload fails, switch to a slim split build (`core` + `imgproc`, separate `.wasm`) in a **new** folder such as `vendor/opencv-4.13.0-slim/`. See `.claude/skills/asset-delivery/SKILL.md`.

## If something goes wrong: the Repair panel
Click **Repair** (wrench, top right). Each tool works on its own:

| Problem | Use |
|---|---|
| Stuck on "Updating…", or sketches stopped working | **Restart Engine**. This starts a fresh worker with fresh memory. |
| "Storage is full" | **Delete Oldest 10**, or **Export Gallery** and then delete |
| Worried the browser will clear the gallery | **Protect My Gallery** (asks for persistent storage) and **Export Gallery** (downloads a `.zip` of every original, sketch and a `sketches.json`) |
| Gallery won't load, or a banner asks you to close other tabs | Close other Sketch Studio tabs, then reload |
| Everything is broken | **Reset App Data** deletes the database and reloads. Export first if you can. |

The app recovers by itself in several cases. A render that takes longer than 15 s is stopped and the engine restarts. If OpenCV doesn't load within 30 s, you see a message with Reload. A database upgrade blocked by another tab shows a banner instead of an endless spinner.

## Recovery with Chrome DevTools
Open DevTools with **F12**, **Ctrl+Shift+I** (Windows/Linux) or **Cmd+Option+I** (macOS), then open the **Application** panel.

1. **Look at the gallery data:** Application → **IndexedDB** → `sketch-studio`. Selecting it shows the version (1). Click a store (`sketches`, `images`, `settings`, `history`) to see its rows. The view isn't live, so click **Refresh** after the app changes data.
2. **Delete one bad record:** select the row → **Delete selected**. To empty a store, use **Clear object store**.
3. **Fix a stuck or corrupted database:** close every other Sketch Studio tab, select `sketch-studio` → **Delete database**, then reload. The app recreates it empty.
4. **See storage use or test a full disk:** Application → **Storage** shows usage against the quota. Tick **Simulate custom storage quota** to try the "Storage is full" message.
5. **Reset everything:** Application → **Storage** → tick IndexedDB (plus Cache storage and Unregister service workers) → **Clear site data**. This deletes the gallery.
6. **OpenCV won't load:** Network tab → find `opencv.js` and check that it returned 200 at full size. Tick **Disable cache** and reload.
7. **Tab frozen:** Chrome Task Manager (**Shift+Esc** on Windows/Linux, or ⋮ → More tools → Task manager) → End process.
8. **Camera blocked:** click the site-settings icon left of the address → Camera → Allow → reload.

More detail: [`docs/05-troubleshooting-hangs.md`](docs/05-troubleshooting-hangs.md). Sources: [Chrome DevTools: IndexedDB](https://developer.chrome.com/docs/devtools/storage/indexeddb), [Application panel](https://developer.chrome.com/docs/devtools/application).

## Privacy
Images are processed and stored only in your browser (IndexedDB on this device). The site makes no requests to other origins: OpenCV.js is served from the site itself. Browsers may clear stored data under storage pressure, and Safari may clear it after 7 days without a visit, so use **Export Gallery** to keep copies.
