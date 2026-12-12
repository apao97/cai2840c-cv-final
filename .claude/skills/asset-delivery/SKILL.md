---
name: asset-delivery
description: Deliver opencv.js and any .wasm correctly from Netlify — file size vs the 10 MB guidance, application/wasm MIME type, versioned vendor folder with immutable caching, compression, and why not to add COOP/COEP. Use when writing _headers, vendoring OpenCV, or debugging slow or failed OpenCV downloads.
---

# Asset delivery (S21)

Owner: netlify-static-deploy-expert · Also used by: webassembly-expert, qa-test-engineer

## Size facts (measured 2026-12-05)
| File | Raw | gzip -9 |
|---|---|---|
| opencv.js 4.12.0 single-file (Wasm embedded as base64) | 10,872,779 B | 3,523,132 B |
| opencv.js 5.0.0 single-file | 13,298,869 B | 3,749,551 B |
Expect 4.13.0 ≈ 10–11 MB: **measure it in the build script and log it.**

## Options
1. **Default:** fetch the official 4.13.0 single file at build time (no `.wasm` request).
2. **Fallback:** slim split build (`--disable_single_file`, only `core` + `imgproc`) → small `opencv.js` + `opencv_js.wasm`, each well under 10 MB; commit to `vendor/opencv-4.13.0-slim/`.
3. Not allowed for the graded app: loading OpenCV from a third-party CDN.

## _headers (contract)
```
/vendor/*
  Cache-Control: public, max-age=31536000, immutable
  X-Content-Type-Options: nosniff

/*.wasm
  Content-Type: application/wasm

/*
  Permissions-Policy: camera=(self), microphone=(self), geolocation=()
  Referrer-Policy: strict-origin-when-cross-origin
  X-Content-Type-Options: nosniff
```
- `camera=(self)` covers the photo camera and Live mode. `microphone=(self)` is required because Live video recording has an optional **Sound** toggle that calls `getUserMedia({audio:true})` (`docs/handoffs/G-contract.md` §8). With `microphone=()` the browser denies the mic outright. Keep it `(self)`, never `*`.
- The page CSP on `/` and `/index.html` (decision D-10) also allows `media-src 'self' blob: mediastream:` so the Live preview and recorded clips can play.
- `application/wasm` is required for `WebAssembly.instantiateStreaming`; otherwise it rejects with a `TypeError` and Emscripten falls back to a slower path with a console warning.
- Immutable caching is safe **only** because the folder name contains the version. Never overwrite a vendor folder in place.
- App files (`/`, `/src/*`) keep Netlify's default `max-age=0, must-revalidate` so new deploys show at once.
- **Do not add COOP/COEP** (only needed for threaded builds, and they block cross-origin resources).

## Verify
DevTools → Network on the live site: opencv.js `200`, `content-encoding: br` (or gzip), `cache-control … immutable`; second load "(disk cache)".
