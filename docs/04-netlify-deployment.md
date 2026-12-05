# 04 · Deploying on Netlify as a static site (opencv.js, WebAssembly, MIME types, caching)

> Scope: how to serve `opencv.js` (and a `.wasm` file, if split) from Netlify: file size, MIME types, compression, and caching headers. Hard requirement: **static site on Netlify.**

---

## 1. The size problem (measured)

| Artifact | Raw | gzip -9 | Notes |
|---|---|---|---|
| `opencv.js` **4.12.0** official single-file build (repackaged in `@techstark/opencv-js@4.12.0-release.1`) | **10,872,779 B ≈ 10.4 MiB** | 3,523,132 B ≈ 3.4 MiB | Wasm embedded as base64 (confirmed: contains a `data:application/octet-stream;base64` payload) |
| `opencv.js` 5.0.0 (same package, `5.0.0-release.1`) | 13,298,869 B ≈ 12.7 MiB | 3,749,551 B ≈ 3.6 MiB | for comparison |

*Measured in the research environment on 2026-12-05 by downloading the npm tarballs and checking file sizes. The 4.13.0 file at `docs.opencv.org/4.13.0/opencv.js` could not be downloaded from the research environment; expect it to be similar (~10–11 MB). **Measure it yourself** when vendoring (`ls -l`, `gzip -9 -c opencv.js | wc -c`).*

**Netlify's guidance:** files over **10 MB** are not well supported by its CDN and **may fail to upload, failing the whole deploy** (Netlify build troubleshooting, "Large files or sites"). The stock single-file `opencv.js` sits right at/above that line.

### Options, in order of preference
1. **Custom slim build, split JS + Wasm (recommended).** Build with Emscripten using `build_js.py … --disable_single_file` (the OpenCV docs recommend it for production because it reduces total size: base64 inflates the Wasm by ~33%), and restrict exported modules to what we use (`core`, `imgproc`) via the whitelist config (`platforms/js/opencv_js.config.py`). Community reports show trimming modules roughly halves size (≈ 8.4 → 4.2 MB; ≈ 6 MB wasm → ~2 MB with only core + features2d). Result: `opencv.js` (small glue) + `opencv_js.wasm` (few MB), both comfortably under 10 MB. Commit the built files to the repo under a versioned folder so Netlify needs no build step.
2. **Stock single-file build, verified deploy.** Vendor the official 4.13.0 `opencv.js` unchanged and confirm a Netlify deploy succeeds and serves it. Acceptable for a class project if it uploads; keep option 1 as the fallback if the deploy fails or is flaky.
3. *Not allowed by the brief:* loading from a third-party CDN (`docs.opencv.org`, jsDelivr). Mention only as a last-resort dev convenience; the graded app must serve OpenCV from Netlify.

## 2. Suggested repo / publish layout
```
/ (publish directory, no build command needed)
├── index.html
├── app.js, db.js, engine.js, styles.css
├── sketch.worker.js
├── vendor/
│   └── opencv-4.13.0/          ← version in the path = safe to cache forever
│       ├── opencv.js
│       └── opencv_js.wasm      ← only with option 1
├── _headers
└── netlify.toml                (optional; publish = ".")
```

## 3. Headers

Netlify custom headers come from a `_headers` file in the publish directory or `[[headers]]` in `netlify.toml`. They apply **only to static files Netlify serves itself** (not proxied content or Functions). Some headers are Netlify-managed and ignored if you set them — including `Content-Length` and **`Content-Encoding`** — so you cannot hand-serve pre-compressed `.br`/`.gz` files this way.

### `_headers`
```
# OpenCV runtime: versioned path → cache for a year, never revalidate
/vendor/*
  Cache-Control: public, max-age=31536000, immutable
  X-Content-Type-Options: nosniff

# Explicit MIME type for WebAssembly (required for streaming compilation)
/*.wasm
  Content-Type: application/wasm

# App shell & worker: always revalidate so a new deploy is picked up
/
  Cache-Control: public, max-age=0, must-revalidate
/*.js
  Cache-Control: public, max-age=0, must-revalidate

# Camera only for our own origin; good default hardening
/*
  Permissions-Policy: camera=(self), microphone=()
  Referrer-Policy: strict-origin-when-cross-origin
```
Order note: when several rules match (e.g. `/*.js` and `/vendor/*` for `vendor/opencv.js`), check the served headers in DevTools → Network after the first deploy; if the generic `/*.js` rule wins, drop it and rely on Netlify's default (which is already `max-age=0, must-revalidate`).

### Equivalent `netlify.toml`
```toml
[build]
  publish = "."

[[headers]]
  for = "/vendor/*"
  [headers.values]
    Cache-Control = "public, max-age=31536000, immutable"

[[headers]]
  for = "/*.wasm"
  [headers.values]
    Content-Type = "application/wasm"
```

### Why each header
- **`Content-Type: application/wasm`:** `WebAssembly.instantiateStreaming()` (what Emscripten tries first) requires the response to be `application/wasm`; otherwise the promise rejects with a `TypeError` (MDN). Emscripten then usually falls back to the slower `ArrayBuffer` path with a console warning ("wasm streaming compile failed … unsupported MIME type"). Netlify's docs don't state its default type for `.wasm`, so set it explicitly. Not needed for the single-file build (no `.wasm` request).
- **Caching:** Netlify's default for static assets is `Cache-Control: public, max-age=0, must-revalidate` to browsers (while its own CDN keeps them up to a year and **invalidates automatically on every deploy**). That means every page load re-checks the 10 MB file. Since the file lives under a version-named folder that never changes content, `max-age=31536000, immutable` is safe and lets repeat visits start instantly. **If you ever change the OpenCV build, change the folder name** (`opencv-4.13.0-slim2/`) — never overwrite in place.
- **Compression:** Netlify automatically compresses text assets (HTML/CSS/JS) with Brotli, falling back to gzip, at request time — `opencv.js` (base64 inside JS) shrinks from ~10.4 MiB to ~3.4 MiB with gzip. Whether Netlify compresses `.wasm` responses was **not confirmed** in the docs read; check `content-encoding` on the `.wasm` response in DevTools after deploy.
- **Cross-origin isolation (`COOP`/`COEP`) — do NOT add** unless you deliberately ship the threads build (doc 02). With `Cross-Origin-Embedder-Policy: require-corp`, any cross-origin image/font without CORP/CORS headers stops loading.

## 4. HTTPS and the webcam
`getUserMedia` only works in secure contexts (HTTPS or localhost). Netlify sites are served over HTTPS, so the camera works on the deployed URL; for local dev use `npx netlify dev` or any `localhost` server — **not** `file://` (the OpenCV tutorial also recommends a local web server).

## 5. Optional: offline / instant reloads
A service worker that pre-caches `/vendor/opencv-4.13.0/*` makes the app work offline after the first visit. It adds a new failure mode (stale caches; doc 05) — only add it after the core app works.

## 6. Deploy checklist
- [ ] `opencv.js` (and `.wasm`) are each < 10 MB, or a test deploy of the stock file succeeded.
- [ ] Network tab: `opencv.js` 200, `content-encoding: br` or `gzip`, `cache-control: …immutable`.
- [ ] `.wasm` (if any): `content-type: application/wasm`; no "streaming compile failed" warning in Console.
- [ ] Hard-reload a second time: OpenCV comes from disk cache.
- [ ] Camera prompt appears on the `https://*.netlify.app` URL.
- [ ] After a new deploy, `index.html`/`app.js` changes are visible without clearing cache.

## Sources
- Netlify custom headers: https://docs.netlify.com/manage/routing/headers/
- Netlify caching overview: https://docs.netlify.com/build/caching/caching-overview/
- Netlify build troubleshooting (large files): https://docs.netlify.com/build/configure-builds/troubleshooting-tips/
- Netlify Brotli announcement: https://www.netlify.com/blog/2020/05/20/gain-instant-performance-boosts-as-brotli-comes-to-netlify-edge
- Netlify support forum on automatic compression: https://answers.netlify.com/t/how-can-i-gzip-my-index-main-js-for-flutter-web/40032
- MDN `WebAssembly.instantiateStreaming()`: https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface/instantiateStreaming_static
- MDN `SharedArrayBuffer` (COOP/COEP): https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/SharedArrayBuffer
- Build OpenCV.js (`--disable_single_file`): https://docs.opencv.org/4.x/d4/da1/tutorial_js_setup.html
- Community size reports: https://answers.opencv.org/question/209264/opencvjs-smaller-package , https://answers.opencv.org/question/229032/opencv_jswasm-is-too-large
- npm package measured: https://www.npmjs.com/package/@techstark/opencv-js
