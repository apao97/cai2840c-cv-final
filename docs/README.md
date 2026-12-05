# Photo-to-Sketch Studio — Research Docs

Research context for the CAI2840C computer vision final project, written to brief the team of expert agents that will build the app.

**The app:** a 100% in-browser studio. The user uploads a photo or takes one with the webcam; **OpenCV.js** (OpenCV compiled to WebAssembly) turns it into a **pencil sketch, ink outline, or charcoal drawing** with **detail/contrast sliders**; every finished sketch is saved to a **gallery in IndexedDB** that survives a page refresh. Deployed as a **static site on Netlify**. No server-side processing, no uploads leave the device.

## Index

| # | File | Answers |
|---|---|---|
| 1 | [01-opencv-js-functions-and-loading.md](01-opencv-js-functions-and-loading.md) | Which OpenCV.js functions are needed (`imread`, `cvtColor`, `GaussianBlur`, `bitwise_not`, `divide`, `Canny`, `adaptiveThreshold`, `imshow`), their signatures, the three style recipes, how to load `opencv.js` and detect readiness, upload + webcam input |
| 2 | [02-webassembly-memory-and-web-workers.md](02-webassembly-memory-and-web-workers.md) | Why Wasm makes OpenCV.js fast, why every `cv.Mat` must be `delete()`d, and how to run all processing in a Web Worker so the page never freezes |
| 3 | [03-indexeddb-storage.md](03-indexeddb-storage.md) | Database schema for sketches (original + sketch Blobs), settings, and history; versions/migrations, transactions, storage quotas, persistence, eviction |
| 4 | [04-netlify-deployment.md](04-netlify-deployment.md) | Serving `opencv.js`/`.wasm` on Netlify: measured file size vs. Netlify's 10 MB guidance, MIME types, compression, `_headers` caching rules, deploy checklist |
| 5 | [05-troubleshooting-hangs.md](05-troubleshooting-hangs.md) | Why the app can hang (stuck worker, blocked DB upgrade, memory) and how a user recovers with Chrome DevTools (Application → IndexedDB, Storage, Clear site data) |
| 6 | [expert-roster.md](expert-roster.md) | The 10-agent team that designs, builds, tests and deploys the app (orchestrator, meta-agent, OpenCV.js, WebAssembly, IndexedDB, Sable, Wren, web platform, Netlify, QA), with a skills matrix showing who shares each skill |

## Architecture at a glance

```mermaid
flowchart LR
  subgraph Main["Main thread (UI)"]
    In["Upload / Webcam"] --> Pre["Downscale to ≤2048px<br/>ImageData"]
    Sl["Style + Detail/Contrast sliders<br/>(debounced)"] --> Eng
    Pre --> Eng["SketchEngine<br/>watchdog + respawn"]
    Eng --> Cv["Canvas preview"]
    Cv --> Save["toBlob: original JPEG,<br/>sketch PNG, thumb"]
    Save --> DB[("IndexedDB<br/>sketch-studio")]
    DB --> Gal["Gallery"]
  end
  subgraph W["sketch.worker.js"]
    OCV["opencv.js 4.13.0<br/>Wasm heap"] --> P["pencil / ink / charcoal<br/>all Mats deleted"]
  end
  Eng <-->|"postMessage + transfer"| P
  N["Netlify static hosting<br/>/vendor/opencv-4.13.0/* immutable"] -.->|importScripts| OCV
```

## Key decisions (the short version for every agent)

1. **Pin OpenCV.js 4.13.0** by version number; never reference `4.x`. (4.14.0 and 5.x exist; upgrading is a deliberate, separate change.)
2. **All OpenCV work runs in one classic Web Worker** loaded via `importScripts`. `cv.imread`/`cv.imshow` are DOM-only; the worker uses `cv.matFromImageData` in and returns an `ImageData` out (transferred, zero-copy).
3. **Readiness = `Module.onRuntimeInitialized`**, wrapped in a promise with a timeout. Don't `await` the official `cv` object.
4. **Every `cv.Mat` / `cv.Size` / `MatVector` is deleted in a `finally`** block. Copy pixel data out before deleting. Downscale inputs to ≤ 2048 px.
5. **Watchdog:** if the worker doesn't answer in ~15 s, `terminate()` and respawn it.
6. **IndexedDB `sketch-studio` v1** with stores `sketches` (metadata), `images` (Blobs keyed `[sketchId, kind]`), `settings`, `history`. One `readwrite` transaction per save, **Blobs created before the transaction opens**. Handle `onblocked`, `onversionchange`, `VersionError`, `QuotaExceededError`. Call `navigator.storage.persist()`.
7. **Netlify:** the stock single-file `opencv.js` measured ~10.4 MiB (4.12.0), right at Netlify's 10 MB guideline. Prefer a **slim split build** (`--disable_single_file`, `core`+`imgproc` only); otherwise verify the stock file deploys. Serve from a **versioned `/vendor/opencv-4.13.0/` folder with `Cache-Control: public, max-age=31536000, immutable`**, `.wasm` as `application/wasm`. No COOP/COEP unless using the threads build.
8. **Ship a "Repair" panel** (restart engine, storage usage, export, reset data) so users rarely need DevTools.

## Suggested agent roles (for the next phase)
- **CV/OpenCV agent** — style pipelines and slider mapping (doc 01, 02).
- **Worker/performance agent** — worker protocol, watchdog, memory discipline (doc 02, 05).
- **Storage agent** — IndexedDB layer, migrations, quota UX, export (doc 03).
- **Deploy agent** — OpenCV slim build, `_headers`, Netlify checks (doc 04).
- **QA/troubleshooting agent** — failure-mode tests from doc 05 using DevTools (custom quota, blocked upgrade with two tabs, 12-MP photo, rapid slider drags).

## Research notes and limits
- Research date: **2026-12-05**.
- Pages that **could not be fetched** from the research environment (site errors): the OpenCV.js 4.13.0 tutorial root page, the 4.x Canny JS page, and Chrome's "Application → Storage" page. Equivalent `docs.opencv.org/4.x/` pages (which render as 4.13.0), the 5.x Canny JS page, the Chrome Application overview, and Chromium DevTools source were used instead; each doc lists its exact sources.
- File sizes in doc 04 were **measured** from npm tarballs (4.12.0 and 5.0.0 builds). The 4.13.0 file itself still needs measuring when it's vendored.
- Running OpenCV.js in the research sandbox to benchmark the pipelines was **not permitted**, so the style recipes, constants, and leak figures are from documentation plus arithmetic, not local benchmarks. Treat slider ranges as starting points.
- Claims from secondary (non-official) sources are labelled "secondary" in the docs.
